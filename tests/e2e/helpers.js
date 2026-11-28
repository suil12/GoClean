'use strict';

const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');

const PROJECT_ROOT = path.resolve(__dirname, '../..');

const ALL_TIME_SLOTS = [
  '09:00 - 12:00',
  '10:00 - 13:00',
  '11:00 - 14:00',
  '12:00 - 15:00',
  '13:00 - 16:00',
  '14:00 - 17:00',
  '15:00 - 18:00',
  '16:00 - 19:00',
];

const FORBIDDEN_COPY = [
  '€39',
  '€59',
  '€79',
  '€299',
  'Berlina',
  'on Telegram',
  'Home & Office',
  'Sofa & Upholstery',
  'Garden & Outdoor',
  '2026-07',
  'July 2026',
  '28 juillet',
  '20 - 27 July',
  '20 au 27 juillet',
];

const ISOLATED_ENV_KEYS = [
  'TELEGRAM_BOT_TOKEN',
  'TELEGRAM_CHAT_ID',
  'RESEND_API_KEY',
  'SMTP_HOST',
  'SMTP_PORT',
  'SMTP_SECURE',
  'SMTP_USER',
  'SMTP_PASS',
  'SMTP_FROM',
  'EMAIL_FROM',
  'BOOKING_RECEIVER_EMAIL',
  'WHATSAPP_ACCESS_TOKEN',
  'WHATSAPP_PHONE_NUMBER_ID',
  'WHATSAPP_RECIPIENT',
  'WHATSAPP_TEMPLATE_NAME',
  'BOOKING_WEBHOOK_URL',
  'BOOKING_WEBHOOK_SECRET',
  'NETLIFY_BLOBS_CONTEXT',
  'NETLIFY_BLOBS_TOKEN',
];

const activeServers = new Set();

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.unref();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address();
      const port = address && typeof address === 'object' ? address.port : 0;
      probe.close((closeErr) => {
        if (closeErr) reject(closeErr);
        else resolve(port);
      });
    });
  });
}

function luxNow(referenceDate = new Date()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Europe/Luxembourg',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(referenceDate)
      .filter((part) => part.type !== 'literal')
      .map((part) => [part.type, part.value])
  );

  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    hour: Number(parts.hour),
    minute: Number(parts.minute),
  };
}

function addIsoDays(isoDate, days) {
  const [year, month, day] = isoDate.split('-').map(Number);
  const utc = new Date(Date.UTC(year, month - 1, day + days));
  return utc.toISOString().slice(0, 10);
}

function luxDateOffset(days = 0) {
  return addIsoDays(luxNow().date, days);
}

async function waitForHealthz(baseUrl, child, logs, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      const output = `${logs.stdout}\n${logs.stderr}`.trim();
      const err = new Error(`server.js exited prematurely with code ${child.exitCode}: ${output}`);
      err.isAddrInUse = /EADDRINUSE/i.test(output);
      throw err;
    }

    try {
      const response = await fetch(`${baseUrl}/healthz`, {
        signal: AbortSignal.timeout(Math.min(timeoutMs, 2000)),
      });
      if (response.status === 200) {
        const body = await response.json().catch(() => null);
        if (body && body.ok === true) {
          return;
        }
      }
    } catch {
      // Server still booting; retry until deadline.
    }
    await sleep(50);
  }

  throw new Error(`Timed out waiting for ${baseUrl}/healthz. Logs: ${logs.stdout}\n${logs.stderr}`);
}

async function stopChildProcess(child) {
  if (!child || child.exitCode !== null) return;

  await new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (!settled) {
        settled = true;
        resolve();
      }
    };

    child.once('exit', finish);
    try {
      child.kill('SIGTERM');
    } catch {
      finish();
      return;
    }

    const killTimer = setTimeout(() => {
      if (child.exitCode === null) {
        try {
          child.kill('SIGKILL');
        } catch {
          // ignore
        }
      }
      setTimeout(finish, 150);
    }, 1000);
    killTimer.unref();
  });
}

async function startTestServer(options = {}) {
  const {
    adminPassword = 'e2e-admin-password-secret',
    webhookUrl = '',
    envOverrides = {},
  } = options;

  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'goclean-e2e-'));
  let lastError = null;

  for (let attempt = 1; attempt <= 3; attempt += 1) {
    const port = await getFreePort();
    const baseUrl = `http://127.0.0.1:${port}`;
    const logs = { stdout: '', stderr: '' };

    const env = { ...process.env };
    for (const key of ISOLATED_ENV_KEYS) {
      env[key] = '';
    }
    env.HOST = '127.0.0.1';
    env.PORT = String(port);
    env.LOCAL_DATA_DIR = dataDir;
    env.ADMIN_PASSWORD = adminPassword === undefined || adminPassword === null ? '' : String(adminPassword);
    if (webhookUrl) {
      env.BOOKING_WEBHOOK_URL = webhookUrl;
    }
    for (const [key, value] of Object.entries(envOverrides)) {
      env[key] = value === undefined || value === null ? '' : String(value);
    }

    const child = spawn(process.execPath, [path.join(PROJECT_ROOT, 'server.js')], {
      cwd: PROJECT_ROOT,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    child.stdout.on('data', (chunk) => {
      logs.stdout += chunk.toString('utf8');
    });
    child.stderr.on('data', (chunk) => {
      logs.stderr += chunk.toString('utf8');
    });

    try {
      await waitForHealthz(baseUrl, child, logs, 5000);
      let stopped = false;

      const handle = {
        port,
        baseUrl,
        dataDir,
        adminPassword: env.ADMIN_PASSWORD,
        logs,
        async request(pathname, reqOptions = {}) {
          const { method = 'GET', headers = {}, body, rawBody, timeoutMs = 5000 } = reqOptions;
          const finalHeaders = { ...headers };
          let payloadBody = rawBody;
          if (body !== undefined && rawBody === undefined) {
            payloadBody = typeof body === 'string' ? body : JSON.stringify(body);
            if (!Object.keys(finalHeaders).some((k) => k.toLowerCase() === 'content-type')) {
              finalHeaders['Content-Type'] = 'application/json';
            }
          }
          const response = await fetch(`${baseUrl}${pathname}`, {
            method,
            headers: finalHeaders,
            body: payloadBody,
            signal: AbortSignal.timeout(timeoutMs),
          });
          const buffer = Buffer.from(await response.arrayBuffer());
          const text = buffer.toString('utf8');
          let json = null;
          try {
            json = JSON.parse(text);
          } catch {
            json = null;
          }
          return {
            status: response.status,
            headers: Object.fromEntries(response.headers.entries()),
            buffer,
            text,
            json,
          };
        },
        rawRequest(method, rawPath, headers = {}) {
          return rawTcpRequest(port, method, rawPath, headers);
        },
        adminRequest(method = 'GET', body, password) {
          const authPassword = arguments.length >= 3 ? password : env.ADMIN_PASSWORD;
          const headers = {};
          if (authPassword !== undefined && authPassword !== null) {
            headers['X-Admin-Password'] = authPassword;
          }
          return handle.request('/api/admin', {
            method,
            headers,
            body,
          });
        },
        getSlots(date) {
          const query = date ? `?date=${encodeURIComponent(date)}` : '';
          return handle.request(`/api/slots${query}`);
        },
        submitBooking(payload) {
          return handle.request('/api/bookings', {
            method: 'POST',
            body: payload,
          });
        },
        async stop() {
          if (stopped) return;
          stopped = true;
          activeServers.delete(handle);
          await stopChildProcess(child);
          fs.rmSync(dataDir, { recursive: true, force: true });
        },
      };

      activeServers.add(handle);
      return handle;
    } catch (err) {
      lastError = err;
      await stopChildProcess(child);
      if (!err.isAddrInUse || attempt === 3) {
        fs.rmSync(dataDir, { recursive: true, force: true });
        throw err;
      }
    }
  }

  fs.rmSync(dataDir, { recursive: true, force: true });
  throw lastError || new Error('Failed to start test server');
}

function decodeChunkedBody(buffer) {
  let offset = 0;
  const chunks = [];
  while (offset < buffer.length) {
    const lineEnd = buffer.indexOf('\r\n', offset);
    if (lineEnd === -1) break;
    const sizeHex = buffer.slice(offset, lineEnd).toString('ascii').split(';')[0].trim();
    const size = Number.parseInt(sizeHex, 16);
    if (!Number.isFinite(size) || size === 0) break;
    const dataStart = lineEnd + 2;
    chunks.push(buffer.slice(dataStart, dataStart + size));
    offset = dataStart + size + 2;
  }
  return Buffer.concat(chunks);
}

function rawTcpRequest(port, method, rawPath, extraHeaders = {}) {
  return new Promise((resolve, reject) => {
    const socket = net.createConnection({ host: '127.0.0.1', port });
    const chunks = [];
    socket.setTimeout(4000);

    socket.on('connect', () => {
      const headerLines = [
        `${method} ${rawPath} HTTP/1.1`,
        `Host: 127.0.0.1:${port}`,
        'Connection: close',
        ...Object.entries(extraHeaders).map(([k, v]) => `${k}: ${v}`),
        '',
        '',
      ];
      socket.write(headerLines.join('\r\n'));
    });

    socket.on('data', (chunk) => chunks.push(chunk));
    socket.on('timeout', () => {
      socket.destroy();
      reject(new Error(`rawTcpRequest timed out for ${method} ${rawPath}`));
    });
    socket.on('error', reject);
    socket.on('end', () => {
      const full = Buffer.concat(chunks);
      const separator = full.indexOf('\r\n\r\n');
      if (separator === -1) {
        resolve({ status: 0, headers: {}, text: full.toString('utf8'), buffer: full });
        return;
      }
      const head = full.slice(0, separator).toString('latin1');
      let bodyBuf = full.slice(separator + 4);
      const lines = head.split('\r\n');
      const statusMatch = /^HTTP\/\d+\.\d+\s+(\d+)/.exec(lines[0] || '');
      const status = statusMatch ? Number(statusMatch[1]) : 0;
      const headers = {};
      for (const line of lines.slice(1)) {
        const idx = line.indexOf(':');
        if (idx !== -1) {
          headers[line.slice(0, idx).trim().toLowerCase()] = line.slice(idx + 1).trim();
        }
      }
      if ((headers['transfer-encoding'] || '').toLowerCase().includes('chunked')) {
        bodyBuf = decodeChunkedBody(bodyBuf);
      }
      resolve({
        status,
        headers,
        buffer: bodyBuf,
        text: bodyBuf.toString('utf8'),
      });
    });
  });
}

async function startMockWebhookServer() {
  const events = [];
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const rawBody = Buffer.concat(chunks).toString('utf8');
      let json = null;
      try {
        json = JSON.parse(rawBody);
      } catch {
        json = null;
      }
      events.push({
        method: req.method,
        url: req.url,
        headers: { ...req.headers },
        rawBody,
        json,
      });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
    });
  });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });

  const addr = server.address();
  const url = `http://127.0.0.1:${addr.port}/hook`;
  activeServers.add({ stop: () => new Promise((r) => server.close(() => r())) });

  return {
    url,
    events,
    clear() {
      events.length = 0;
    },
    stop() {
      return new Promise((resolve) => server.close(() => resolve()));
    },
  };
}

function createStorageStub() {
  const map = new Map();
  return {
    getItem(k) { return map.has(String(k)) ? map.get(String(k)) : null; },
    setItem(k, v) { map.set(String(k), String(v)); },
    removeItem(k) { map.delete(String(k)); },
    clear() { map.clear(); },
  };
}

class MockDomEvent {
  constructor(type, options = {}) {
    this.type = String(type);
    this.bubbles = Boolean(options.bubbles);
    this.cancelable = Boolean(options.cancelable);
    this.defaultPrevented = false;
    this.target = options.target || null;
  }

  preventDefault() {
    this.defaultPrevented = true;
  }

  stopPropagation() {}
}

class MockCustomEvent extends MockDomEvent {
  constructor(type, options = {}) {
    super(type, options);
    this.detail = options.detail !== undefined ? options.detail : null;
  }
}

function createNoopClassList() {
  const set = new Set();
  return {
    add(...tokens) { tokens.forEach((t) => set.add(t)); },
    remove(...tokens) { tokens.forEach((t) => set.delete(t)); },
    toggle(token, force) {
      if (force === undefined) {
        if (set.has(token)) { set.delete(token); return false; }
        set.add(token);
        return true;
      }
      if (force) { set.add(token); return true; }
      set.delete(token);
      return false;
    },
    contains(token) { return set.has(token); },
  };
}

async function evalServedScript(baseUrl, assetPath, extraGlobals = {}) {
  const timeoutMs = extraGlobals.timeoutMs || 5000;
  const response = await fetch(`${baseUrl}${assetPath}`, {
    signal: AbortSignal.timeout(timeoutMs),
  });
  assert.equal(response.status, 200, `Expected HTTP 200 fetching ${assetPath}, got ${response.status}`);
  const text = await response.text();

  const localStorageStub = extraGlobals.localStorage || createStorageStub();
  const sessionStorageStub = extraGlobals.sessionStorage || createStorageStub();

  const makeElStub = () => ({
    style: {},
    dataset: {},
    classList: createNoopClassList(),
    setAttribute() {},
    getAttribute() { return null; },
    removeAttribute() {},
    hasAttribute() { return false; },
    appendChild(child) { return child; },
    querySelectorAll() { return []; },
    querySelector() { return null; },
    addEventListener() {},
    dispatchEvent() { return true; },
  });

  const documentStub = extraGlobals.document || {
    title: '',
    activeElement: null,
    documentElement: { lang: 'en', style: {}, classList: createNoopClassList(), setAttribute() {}, getAttribute() { return 'en'; } },
    head: makeElStub(),
    body: makeElStub(),
    querySelectorAll() { return []; },
    querySelector() { return null; },
    getElementById() { return null; },
    createElement() { return makeElStub(); },
    createTextNode(v) { return { textContent: String(v || '') }; },
    addEventListener() {},
    dispatchEvent() { return true; },
  };

  const raf = (fn) => setTimeout(() => fn(Date.now()), 0);
  const caf = (id) => clearTimeout(id);

  const windowObj = {
    location: { href: `${baseUrl}/`, pathname: '/', search: '', hash: '', protocol: 'http:' },
    navigator: extraGlobals.navigator || { language: 'en', languages: ['en'] },
    localStorage: localStorageStub,
    sessionStorage: sessionStorageStub,
    document: documentStub,
    Event: MockDomEvent,
    CustomEvent: MockCustomEvent,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    requestAnimationFrame: raf,
    cancelAnimationFrame: caf,
    matchMedia: () => ({ matches: false, media: '', addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }),
    scrollTo() {},
    addEventListener() {},
    dispatchEvent() { return true; },
    ...extraGlobals.window,
  };

  const context = {
    console,
    URL,
    URLSearchParams,
    Intl,
    Math,
    Date,
    JSON,
    Array,
    Object,
    String,
    Number,
    Boolean,
    Map,
    Set,
    RegExp,
    Error,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    requestAnimationFrame: raf,
    cancelAnimationFrame: caf,
    performance: { now: () => Date.now() },
    Event: MockDomEvent,
    CustomEvent: MockCustomEvent,
    navigator: windowObj.navigator,
    localStorage: localStorageStub,
    sessionStorage: sessionStorageStub,
    window: windowObj,
    self: windowObj,
    document: documentStub,
    ...extraGlobals,
  };
  context.globalThis = context;

  vm.createContext(context);
  vm.runInContext(text, context, { filename: assetPath });

  return {
    text,
    context,
    window: windowObj,
    GoCleanCatalog: windowObj.GoCleanCatalog || context.GoCleanCatalog || null,
    GoCleanI18n: windowObj.GoCleanI18n || context.GoCleanI18n || null,
  };
}

function stripTags(html) {
  return String(html || '')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractLocalAssetUrls(html) {
  const urls = new Set();
  const attrPattern = /\b(?:src|href)\s*=\s*["']([^"']+)["']/gi;
  let match;
  while ((match = attrPattern.exec(html)) !== null) {
    const raw = match[1].trim();
    if (
      !raw ||
      raw.startsWith('#') ||
      raw.startsWith('http://') ||
      raw.startsWith('https://') ||
      raw.startsWith('//') ||
      raw.startsWith('mailto:') ||
      raw.startsWith('tel:') ||
      raw.startsWith('data:') ||
      raw.startsWith('javascript:')
    ) {
      continue;
    }
    const cleanPath = raw.startsWith('/') ? raw : `/${raw}`;
    urls.add(cleanPath.split('#')[0]);
  }
  return Array.from(urls);
}

function extractDataI18nKeys(html) {
  const keys = new Set();
  const patterns = [
    /\bdata-i18n(?:-placeholder|-aria-label|-title|-alt)?\s*=\s*["']([^"']+)["']/gi,
    /\bdata-placeholder-key\s*=\s*["']([^"']+)["']/gi,
  ];
  for (const pattern of patterns) {
    let match;
    while ((match = pattern.exec(html)) !== null) {
      const key = match[1].trim();
      if (key) keys.add(key);
    }
  }
  return Array.from(keys);
}

function extractElementSection(html, id) {
  const idRegex = new RegExp(`<([a-z0-9]+)\\b[^>]*\\bid=["']${id}["'][^>]*>`, 'i');
  const startMatch = idRegex.exec(html);
  if (!startMatch) return null;
  const tagName = startMatch[1].toLowerCase();
  const startIndex = startMatch.index;
  const openTag = startMatch[0];

  const tagPattern = new RegExp(`<(\\/)?${tagName}\\b[^>]*>`, 'gi');
  tagPattern.lastIndex = startIndex + openTag.length;
  let depth = 1;
  let tagMatch;
  while ((tagMatch = tagPattern.exec(html)) !== null) {
    if (tagMatch[1]) {
      depth -= 1;
      if (depth === 0) {
        return {
          openTag,
          outerHtml: html.slice(startIndex, tagMatch.index + tagMatch[0].length),
          innerHtml: html.slice(startIndex + openTag.length, tagMatch.index),
        };
      }
    } else if (!tagMatch[0].endsWith('/>')) {
      depth += 1;
    }
  }
  return { openTag, outerHtml: html.slice(startIndex), innerHtml: html.slice(startIndex + openTag.length) };
}

function plain(value) {
  return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
}

function hasLocaleMap(obj) {
  return Boolean(
    obj &&
    typeof obj === 'object' &&
    obj.en && typeof obj.en === 'object' &&
    obj.fr && typeof obj.fr === 'object' &&
    obj.de && typeof obj.de === 'object'
  );
}

function extractDictionaryFromCandidate(candidate) {
  if (!candidate || typeof candidate !== 'object') return null;
  for (const prop of ['translations', 'TRANSLATIONS', 'messages', 'locales', 'dict', 'DICT', 'strings']) {
    if (hasLocaleMap(candidate[prop])) {
      return candidate[prop];
    }
  }
  if (hasLocaleMap(candidate)) {
    return candidate;
  }
  return null;
}

function discoverI18n(evalResult) {
  const win = (evalResult && evalResult.window) || {};
  const ctx = (evalResult && evalResult.context) || {};
  const candidateNames = [
    'GoCleanI18n',
    'I18N',
    'i18n',
    'TRANSLATIONS',
    'translations',
    'LOCALES',
    'locales',
    'DICT',
    'dict',
    'MESSAGES',
    'messages',
  ];

  for (const name of candidateNames) {
    for (const scope of [win, ctx]) {
      const candidate = scope[name];
      const dict = extractDictionaryFromCandidate(candidate);
      if (dict) {
        return { api: candidate, dict };
      }
    }
  }

  for (const scope of [win, ctx]) {
    for (const value of Object.values(scope)) {
      if (value === win || value === ctx) continue;
      const dict = extractDictionaryFromCandidate(value);
      if (dict) {
        return { api: value, dict };
      }
    }
  }

  if (hasLocaleMap(ctx)) {
    return { api: ctx, dict: ctx };
  }
  if (hasLocaleMap(win)) {
    return { api: win, dict: win };
  }

  return { api: null, dict: null };
}

function lookupI18nValue(i18nApi, dict, lang, key) {
  let targetDict = dict;
  let targetLang = lang;
  let targetKey = key;
  if (arguments.length === 3) {
    targetDict = extractDictionaryFromCandidate(i18nApi) || i18nApi;
    targetKey = dict;
    targetLang = lang;
  }

  // Strictly inspect dict[lang] directly; never fall back to i18nApi.t(key, lang)
  // because t() can mask missing FR/DE keys by falling back to EN.
  const langDict = targetDict && targetDict[targetLang];
  if (!langDict || typeof langDict !== 'object') return null;

  let value;
  if (Object.prototype.hasOwnProperty.call(langDict, targetKey)) {
    value = langDict[targetKey];
  } else {
    value = targetKey
      .split('.')
      .reduce((acc, part) => (acc && typeof acc === 'object' ? acc[part] : undefined), langDict);
  }

  return typeof value === 'string' && value.trim().length > 0 && value !== targetKey ? value : null;
}

function extractCssRuleBlocks(css, selectorPattern) {
  const text = String(css || '');
  const blocks = [];
  let stmtStart = 0;
  let i = 0;
  let inSingle = false;
  let inDouble = false;
  let inComment = false;
  const stack = [];

  while (i < text.length) {
    const ch = text[i];
    const next = text[i + 1];

    if (inComment) {
      if (ch === '*' && next === '/') {
        inComment = false;
        i += 2;
        continue;
      }
      i += 1;
      continue;
    }
    if (inSingle) {
      if (ch === '\\') { i += 2; continue; }
      if (ch === "'") inSingle = false;
      i += 1;
      continue;
    }
    if (inDouble) {
      if (ch === '\\') { i += 2; continue; }
      if (ch === '"') inDouble = false;
      i += 1;
      continue;
    }
    if (ch === '/' && next === '*') {
      inComment = true;
      i += 2;
      continue;
    }
    if (ch === "'") { inSingle = true; i += 1; continue; }
    if (ch === '"') { inDouble = true; i += 1; continue; }

    if (ch === '{') {
      const rawPrelude = text.slice(stmtStart, i).replace(/\/\*[\s\S]*?\*\//g, ' ').trim();
      const isAtRule = rawPrelude.startsWith('@');
      stack.push({ isAtRule, selector: rawPrelude, bodyStart: i + 1 });
      stmtStart = i + 1;
    } else if (ch === '}') {
      const top = stack.pop();
      if (top && !top.isAtRule) {
        const body = text.slice(top.bodyStart, i).replace(/\/\*[\s\S]*?\*\//g, ' ');
        const mediaParent = [...stack].reverse().find((s) => s.isAtRule && /^@media\b/i.test(s.selector));
        const selectorParts = top.selector.split(',').map((s) => s.trim()).filter(Boolean);
        const matches = selectorPattern instanceof RegExp
          ? selectorParts.some((part) => selectorPattern.test(part)) || selectorPattern.test(top.selector)
          : top.selector.includes(String(selectorPattern));
        if (matches) {
          blocks.push({
            selector: top.selector,
            body,
            inMedia: Boolean(mediaParent),
            mediaQuery: mediaParent ? mediaParent.selector : '',
          });
        }
      }
      stmtStart = i + 1;
    } else if (ch === ';' && (!stack.length || stack[stack.length - 1].isAtRule)) {
      stmtStart = i + 1;
    }

    i += 1;
  }

  return blocks;
}

function extractRootCustomProperties(css) {
  const rootVars = new Map();
  const rootBlocks = extractCssRuleBlocks(css, /^(?::root|html)$/i);
  for (const block of rootBlocks) {
    const varDecl = /(?:^|;)\s*(--[a-z0-9_-]+)\s*:\s*([^;!]+)/gi;
    let m;
    while ((m = varDecl.exec(block.body)) !== null) {
      rootVars.set(m[1].trim().toLowerCase(), m[2].trim());
    }
  }
  return rootVars;
}

function parseAlphaToken(token) {
  const t = String(token || '').trim();
  if (!t) return NaN;
  if (t.endsWith('%')) {
    return Number.parseFloat(t.slice(0, -1)) / 100;
  }
  return Number(t);
}

function isOpaqueBackgroundValue(val, rootVars = new Map(), seen = new Set()) {
  const v = String(val || '').trim().replace(/!important$/i, '').trim().toLowerCase();
  if (!v || v === 'transparent' || v === 'none' || v === 'inherit' || v === 'initial' || v === 'unset' || v === 'currentcolor') {
    return false;
  }

  const varMatch = /^var\(\s*(--[a-z0-9_-]+)(?:\s*,\s*([\s\S]+))?\s*\)$/i.exec(v);
  if (varMatch) {
    const varName = varMatch[1].toLowerCase();
    const fallback = varMatch[2] ? varMatch[2].trim() : '';
    if (seen.has(varName)) return false;
    const nextSeen = new Set(seen);
    nextSeen.add(varName);
    if (rootVars.has(varName)) {
      return isOpaqueBackgroundValue(rootVars.get(varName), rootVars, nextSeen);
    }
    return fallback ? isOpaqueBackgroundValue(fallback, rootVars, nextSeen) : false;
  }

  if (/^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(v)) return true;
  if (/^#([0-9a-f]{4})$/i.test(v)) {
    return Number.parseInt(v[4] + v[4], 16) / 255 >= 0.95;
  }
  if (/^#([0-9a-f]{8})$/i.test(v)) {
    return Number.parseInt(v.slice(7, 9), 16) / 255 >= 0.95;
  }
  if (/^(?:white|ivory|snow|aliceblue|ghostwhite|whitesmoke|black)\b/i.test(v)) return true;

  // Classic rgba(r, g, b, a) or rgb(r, g, b)
  const rgbaComma = /^rgba?\(\s*\d+(?:\.\d+)?\s*,\s*\d+(?:\.\d+)?\s*,\s*\d+(?:\.\d+)?(?:\s*,\s*([^)]+))?\s*\)$/i.exec(v);
  if (rgbaComma) {
    if (rgbaComma[1] === undefined) return true;
    const alpha = parseAlphaToken(rgbaComma[1]);
    return Number.isFinite(alpha) && alpha >= 0.95;
  }

  // Modern CSS Color 4 rgb(r g b / a) / rgba(r g b / a)
  const rgbSpace = /^rgba?\(\s*\d+(?:\.\d+)?%?\s+\d+(?:\.\d+)?%?\s+\d+(?:\.\d+)?%?(?:\s*\/\s*([^)]+))?\s*\)$/i.exec(v);
  if (rgbSpace) {
    if (rgbSpace[1] === undefined) return true;
    const alpha = parseAlphaToken(rgbSpace[1]);
    return Number.isFinite(alpha) && alpha >= 0.95;
  }

  return false;
}

function hasOpaqueBackground(blocks, rootVars = new Map()) {
  let lastNonMediaDecl = null;
  let lastMediaDecl = null;

  for (const block of blocks || []) {
    const declPattern = /(?:^|;)\s*background(?:-color)?\s*:\s*([^;]+)/gi;
    let match;
    while ((match = declPattern.exec(block.body)) !== null) {
      const value = match[1].trim();
      if (block.inMedia) {
        lastMediaDecl = value;
      } else {
        lastNonMediaDecl = value;
      }
    }
  }

  if (lastMediaDecl !== null) {
    return isOpaqueBackgroundValue(lastMediaDecl, rootVars);
  }
  if (lastNonMediaDecl !== null) {
    return isOpaqueBackgroundValue(lastNonMediaDecl, rootVars);
  }
  return false;
}

function parseAttributes(attrText) {
  const attrs = new Map();
  const attrRegex = /([a-zA-Z0-9_:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;
  let m;
  while ((m = attrRegex.exec(attrText || '')) !== null) {
    const key = m[1].toLowerCase();
    const val = m[2] !== undefined ? m[2] : (m[3] !== undefined ? m[3] : (m[4] !== undefined ? m[4] : ''));
    attrs.set(key, val);
  }
  return attrs;
}

function toCamelCase(str) {
  return String(str).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
}

function createMockDomFromHtml(html = '') {
  const htmlSinks = [];
  const textSinks = [];
  const allElements = [];
  const byId = new Map();
  const docListeners = new Map();
  const VOID_TAGS = new Set([
    'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input',
    'link', 'meta', 'param', 'source', 'track', 'wbr',
  ]);

  class MockElement {
    constructor(tagName = 'div', attrs = new Map()) {
      this.tagName = String(tagName).toUpperCase();
      this.attributes = new Map(attrs);
      this.id = this.attributes.get('id') || '';
      this.className = this.attributes.get('class') || '';
      this.type = this.attributes.get('type') || '';
      this.name = this.attributes.get('name') || '';
      this.value = this.attributes.get('value') || '';
      this.placeholder = this.attributes.get('placeholder') || '';
      this.href = this.attributes.get('href') || '';
      this.src = this.attributes.get('src') || '';
      this.min = this.attributes.get('min') || '';
      this.max = this.attributes.get('max') || '';
      this.hidden = this.attributes.has('hidden');
      this.disabled = this.attributes.has('disabled');
      this.checked = this.attributes.has('checked');
      this.style = {};
      this.children = [];
      this.parentNode = null;
      this.listeners = new Map();
      this._innerHTML = '';
      this._textContent = '';
      this._textContentSet = false;
      this._ownText = '';
      this._parsedInlineChildren = null;

      const classTokens = this.className.split(/\s+/).filter(Boolean);
      const classSet = new Set(classTokens);
      this.classList = {
        add: (...tokens) => {
          tokens.forEach((t) => classSet.add(t));
          this.className = Array.from(classSet).join(' ');
        },
        remove: (...tokens) => {
          tokens.forEach((t) => classSet.delete(t));
          this.className = Array.from(classSet).join(' ');
        },
        toggle: (token, force) => {
          const active = force === undefined ? !classSet.has(token) : Boolean(force);
          if (active) classSet.add(token);
          else classSet.delete(token);
          this.className = Array.from(classSet).join(' ');
          return active;
        },
        contains: (token) => classSet.has(token),
      };

      this.dataset = {};
      for (const [k, v] of this.attributes.entries()) {
        if (k.startsWith('data-')) {
          this.dataset[toCamelCase(k.slice(5))] = v;
        }
      }
      allElements.push(this);
      if (this.id && !byId.has(this.id)) {
        byId.set(this.id, this);
      }
    }

    get innerHTML() {
      return this._innerHTML;
    }

    set innerHTML(val) {
      const str = String(val === undefined || val === null ? '' : val);
      this._innerHTML = str;
      this._parsedInlineChildren = null;
      this._ownText = '';
      this._textContent = '';
      this._textContentSet = false;
      this.children = [];
      if (str.trim()) {
        htmlSinks.push({
          targetId: this.id,
          tagName: this.tagName,
          sink: 'innerHTML',
          html: str,
        });
      }
    }

    get textContent() {
      if (this._textContentSet) return this._textContent;
      if (this.children.length === 0 && !this._innerHTML) return this._ownText;
      const parts = [];
      if (this._ownText) parts.push(this._ownText);
      for (const child of this.children) {
        const ct = child.textContent;
        if (ct) parts.push(ct);
      }
      if (parts.length === 0 && this._innerHTML) {
        return stripTags(this._innerHTML);
      }
      return parts.join(' ').replace(/\s+/g, ' ').trim();
    }

    set textContent(val) {
      const str = String(val === undefined || val === null ? '' : val);
      this._textContent = str;
      this._textContentSet = true;
      this._ownText = '';
      this._innerHTML = '';
      this._parsedInlineChildren = null;
      this.children = [];
      if (str) {
        textSinks.push(str);
      }
    }

    get innerText() {
      return this.textContent;
    }

    set innerText(val) {
      this.textContent = val;
    }

    insertAdjacentHTML(position, val) {
      const str = String(val === undefined || val === null ? '' : val);
      this._innerHTML += str;
      this._parsedInlineChildren = null;
      if (str.trim()) {
        htmlSinks.push({
          targetId: this.id,
          tagName: this.tagName,
          sink: `insertAdjacentHTML(${position})`,
          html: str,
        });
      }
    }

    appendChild(child) {
      if (child && typeof child === 'object') {
        if (child.nodeType === 3) {
          this._ownText += child.textContent || '';
        } else {
          child.parentNode = this;
          this.children.push(child);
        }
      }
      return child;
    }

    append(...nodes) {
      for (const node of nodes) {
        if (typeof node === 'string') {
          this._ownText += node;
          if (node) textSinks.push(node);
        } else {
          this.appendChild(node);
        }
      }
    }

    prepend(...nodes) {
      for (let i = nodes.length - 1; i >= 0; i -= 1) {
        const node = nodes[i];
        if (node && typeof node === 'object') {
          node.parentNode = this;
          this.children.unshift(node);
        }
      }
    }

    replaceChildren(...nodes) {
      this.children = [];
      this._ownText = '';
      this._textContentSet = false;
      this.append(...nodes);
    }

    remove() {
      if (this.parentNode && Array.isArray(this.parentNode.children)) {
        this.parentNode.children = this.parentNode.children.filter((c) => c !== this);
      }
    }

    setAttribute(name, val) {
      const key = String(name).toLowerCase();
      const str = val === undefined ? '' : String(val);
      this.attributes.set(key, str);
      if (key === 'hidden') this.hidden = true;
      if (key === 'disabled') this.disabled = true;
      if (key === 'id') {
        this.id = str;
        if (str) byId.set(str, this);
      }
      if (key === 'class') {
        this.className = str;
        const nextTokens = str.split(/\s+/).filter(Boolean);
        // Sync classList lazily by resetting tokens via add/remove isn't needed if we rebind,
        // so update via classSet isn't stale:
        this.classList.remove(...this.className.split(/\s+/));
        this.classList.add(...nextTokens);
      }
      if (key.startsWith('data-')) this.dataset[toCamelCase(key.slice(5))] = str;
    }

    getAttribute(name) {
      const key = String(name).toLowerCase();
      if (key === 'hidden') return this.hidden ? '' : null;
      if (key === 'aria-hidden' && !this.attributes.has('aria-hidden')) return null;
      return this.attributes.has(key) ? this.attributes.get(key) : null;
    }

    removeAttribute(name) {
      const key = String(name).toLowerCase();
      this.attributes.delete(key);
      if (key === 'hidden') this.hidden = false;
      if (key === 'disabled') this.disabled = false;
    }

    hasAttribute(name) {
      const key = String(name).toLowerCase();
      if (key === 'hidden') return Boolean(this.hidden);
      if (key === 'disabled') return Boolean(this.disabled);
      return this.attributes.has(key);
    }

    toggleAttribute(name, force) {
      const has = this.hasAttribute(name);
      const next = force === undefined ? !has : Boolean(force);
      if (next) this.setAttribute(name, '');
      else this.removeAttribute(name);
      return next;
    }

    addEventListener(type, fn) {
      const list = this.listeners.get(type) || [];
      list.push(fn);
      this.listeners.set(type, list);
    }

    removeEventListener(type, fn) {
      const list = this.listeners.get(type) || [];
      this.listeners.set(type, list.filter((f) => f !== fn));
    }

    dispatchEvent(event) {
      const evt = typeof event === 'string'
        ? new MockDomEvent(event, { bubbles: true, cancelable: true, target: this })
        : event;
      if (evt && !evt.target) evt.target = this;
      let stopped = false;
      const origStop = evt.stopPropagation ? evt.stopPropagation.bind(evt) : () => {};
      evt.stopPropagation = () => {
        stopped = true;
        origStop();
      };

      let cur = this;
      while (cur) {
        const list = cur.listeners ? (cur.listeners.get(evt.type) || []) : [];
        for (const fn of list) {
          fn.call(cur, evt);
        }
        if (!evt.bubbles || stopped) break;
        cur = cur.parentNode;
      }
      return !evt.defaultPrevented;
    }

    click() {
      return this.dispatchEvent(new MockDomEvent('click', { bubbles: true, cancelable: true, target: this }));
    }

    reset() {}
    focus() {}
    blur() {}
    select() {}
    checkValidity() { return true; }
    scrollIntoView() {}
    showPicker() {}

    closest(selector) {
      let cur = this;
      while (cur) {
        if (cur._matchesSelectorChain(selector)) return cur;
        cur = cur.parentNode;
      }
      return null;
    }

    _getInlineParsedChildren() {
      if (!this._parsedInlineChildren) {
        this._parsedInlineChildren = [];
        if (this._innerHTML) {
          const tagRegex = /<([a-z0-9-]+)\b([^>]*)>/gi;
          let m;
          while ((m = tagRegex.exec(this._innerHTML)) !== null) {
            const child = new MockElement(m[1], parseAttributes(m[2]));
            child.parentNode = this;
            this._parsedInlineChildren.push(child);
          }
        }
      }
      return this._parsedInlineChildren;
    }

    _matchesCompound(compound) {
      const part = String(compound || '').trim();
      if (!part) return false;
      if (part.includes(':checked') && !this.checked) return false;
      const clean = part.replace(/:[a-z0-9_-]+(?:\([^)]*\))?/gi, '');
      if (!clean) return false;

      const idMatch = /#([a-z0-9_-]+)/i.exec(clean);
      if (idMatch && this.id !== idMatch[1]) return false;

      const classMatches = Array.from(clean.matchAll(/\.([a-z0-9_-]+)/gi)).map((m) => m[1]);
      for (const cls of classMatches) {
        if (!this.classList.contains(cls)) return false;
      }

      const attrMatches = Array.from(clean.matchAll(/\[([a-z0-9_-]+)(?:=["']?([^"'\]]+)["']?)?\]/gi));
      for (const am of attrMatches) {
        const attrName = am[1].toLowerCase();
        const attrVal = am[2];
        if (!this.hasAttribute(attrName)) return false;
        if (attrVal !== undefined && this.getAttribute(attrName) !== attrVal) return false;
      }

      const stripped = clean
        .replace(/#[a-z0-9_-]+/gi, '')
        .replace(/\.[a-z0-9_-]+/gi, '')
        .replace(/\[[^\]]+\]/g, '');
      const tagMatch = /^([a-z0-9-]+)$/i.exec(stripped);
      if (stripped && !tagMatch) return false;
      if (tagMatch && this.tagName !== tagMatch[1].toUpperCase()) return false;

      return Boolean(idMatch || classMatches.length || attrMatches.length || tagMatch);
    }

    _matchesSelectorChain(sel) {
      const s = String(sel || '').trim();
      if (!s) return false;
      if (s.includes(',')) {
        return s.split(',').some((part) => this._matchesSelectorChain(part));
      }
      const tokens = s.replace(/\s*>\s*/g, ' ').trim().split(/\s+/);
      if (!this._matchesCompound(tokens[tokens.length - 1])) {
        return false;
      }
      if (tokens.length === 1) return true;

      let cur = this.parentNode;
      for (let idx = tokens.length - 2; idx >= 0; idx -= 1) {
        const targetPart = tokens[idx];
        while (cur && !cur._matchesCompound(targetPart)) {
          cur = cur.parentNode;
        }
        if (!cur) return false;
        cur = cur.parentNode;
      }
      return true;
    }

    _matchesSimpleSelector(sel) {
      return this._matchesSelectorChain(sel);
    }

    _collectDescendants() {
      const out = [];
      const visit = (node) => {
        for (const child of node.children || []) {
          out.push(child);
          visit(child);
        }
        for (const inlineEl of node._getInlineParsedChildren()) {
          out.push(inlineEl);
        }
      };
      visit(this);
      return out;
    }

    matches(selector) {
      return this._matchesSelectorChain(selector);
    }

    querySelectorAll(selector) {
      return this._collectDescendants().filter((el) => el._matchesSelectorChain(selector));
    }

    querySelector(selector) {
      return this.querySelectorAll(selector)[0] || null;
    }
  }

  const headEl = new MockElement('head');
  const bodyEl = new MockElement('body');
  const docEl = new MockElement('html');
  docEl.lang = 'en';
  docEl.appendChild(headEl);
  docEl.appendChild(bodyEl);

  // Build parent-child DOM tree from HTML markup so scoped queries & closest() work accurately.
  const sanitizedHtml = String(html || '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '');

  const stack = [bodyEl];
  const tokenRegex = /<(\/?)([a-z0-9-]+)\b([^>]*)>|([^<]+)/gi;
  let tok;
  while ((tok = tokenRegex.exec(sanitizedHtml)) !== null) {
    if (tok[4]) {
      const txt = tok[4].replace(/\s+/g, ' ').trim();
      if (txt && stack.length > 0) {
        const parent = stack[stack.length - 1];
        parent._ownText = parent._ownText ? `${parent._ownText} ${txt}` : txt;
      }
      continue;
    }

    const isClose = tok[1] === '/';
    const tag = tok[2].toLowerCase();
    const attrText = tok[3] || '';

    if (tag === '!doctype') continue;

    if (isClose) {
      for (let i = stack.length - 1; i >= 1; i -= 1) {
        if (stack[i].tagName === tag.toUpperCase()) {
          stack.length = i;
          break;
        }
      }
      continue;
    }

    if (tag === 'html' || tag === 'head' || tag === 'body') {
      continue;
    }

    const el = new MockElement(tag, parseAttributes(attrText));
    stack[stack.length - 1].appendChild(el);
    const selfClosing = /\/\s*$/.test(attrText) || VOID_TAGS.has(tag);
    if (!selfClosing) {
      stack.push(el);
    }
  }

  const documentObj = {
    title: '',
    activeElement: bodyEl,
    documentElement: docEl,
    head: headEl,
    body: bodyEl,
    createElement(tag) {
      return new MockElement(tag);
    },
    createTextNode(val) {
      const str = String(val === undefined || val === null ? '' : val);
      if (str) textSinks.push(str);
      return { nodeType: 3, textContent: str };
    },
    getElementById(id) {
      return byId.get(String(id)) || null;
    },
    querySelectorAll(selector) {
      const seen = new Set();
      const matches = [];
      for (const el of allElements) {
        if (!seen.has(el) && el._matchesSelectorChain(selector)) {
          seen.add(el);
          matches.push(el);
        }
      }
      return matches;
    },
    querySelector(selector) {
      return documentObj.querySelectorAll(selector)[0] || null;
    },
    addEventListener(type, fn) {
      const list = docListeners.get(type) || [];
      list.push(fn);
      docListeners.set(type, list);
    },
    removeEventListener(type, fn) {
      const list = docListeners.get(type) || [];
      docListeners.set(type, list.filter((f) => f !== fn));
    },
    dispatchEvent(event) {
      const evt = typeof event === 'string' ? new MockDomEvent(event) : event;
      const list = docListeners.get(evt.type) || [];
      for (const fn of list) {
        fn.call(documentObj, evt);
      }
      return true;
    },
  };

  return {
    document: documentObj,
    htmlSinks,
    textSinks,
    byId,
    allElements,
    MockElement,
    MockDomEvent,
  };
}

async function flushMicrotasks(ticks = 12) {
  for (let i = 0; i < ticks; i += 1) {
    await new Promise((resolve) => setImmediate(resolve));
  }
}

function splitTopLevelTernary(expr) {
  let depthParen = 0;
  let depthBracket = 0;
  let depthBrace = 0;
  let inSingle = false;
  let inDouble = false;
  let inBack = false;
  let qIdx = -1;
  let cIdx = -1;
  let nestedTernaries = 0;

  for (let i = 0; i < expr.length; i += 1) {
    const ch = expr[i];
    if (inSingle) { if (ch === '\\') { i += 1; continue; } if (ch === "'") inSingle = false; continue; }
    if (inDouble) { if (ch === '\\') { i += 1; continue; } if (ch === '"') inDouble = false; continue; }
    if (inBack) { if (ch === '\\') { i += 1; continue; } if (ch === '`') inBack = false; continue; }
    if (ch === "'") { inSingle = true; continue; }
    if (ch === '"') { inDouble = true; continue; }
    if (ch === '`') { inBack = true; continue; }
    if (ch === '(') depthParen += 1;
    else if (ch === ')') depthParen -= 1;
    else if (ch === '[') depthBracket += 1;
    else if (ch === ']') depthBracket -= 1;
    else if (ch === '{') depthBrace += 1;
    else if (ch === '}') depthBrace -= 1;
    else if (depthParen === 0 && depthBracket === 0 && depthBrace === 0) {
      if (ch === '?') {
        if (expr[i + 1] === '?' || expr[i + 1] === '.') { i += 1; continue; }
        if (qIdx === -1) qIdx = i;
        else nestedTernaries += 1;
      } else if (ch === ':' && qIdx !== -1) {
        if (nestedTernaries === 0) {
          cIdx = i;
          break;
        }
        nestedTernaries -= 1;
      }
    }
  }

  if (qIdx !== -1 && cIdx !== -1) {
    return {
      cond: expr.slice(0, qIdx).trim(),
      whenTrue: expr.slice(qIdx + 1, cIdx).trim(),
      whenFalse: expr.slice(cIdx + 1).trim(),
    };
  }
  return null;
}

function isSafeHtmlExpression(expr) {
  const e = String(expr || '').trim();
  if (!e) return true;
  if (/^(['"])(?:\\.|(?!\1).)*\1$/.test(e)) return true;
  if (/^\d+(?:\.\d+)?$/.test(e)) return true;
  if (/^(?:escapeHtml|escapeHTML|esc|encodeHtml|encodeHTML|sanitizeHtml)\s*\([\s\S]*\)$/.test(e)) return true;

  // Allow safe .map(...escapeHtml...).join(...) expressions
  if (/\.map\s*\([\s\S]*(?:escapeHtml|escapeHTML|esc|encodeHtml|sanitizeHtml)\s*\(/.test(e)) {
    return true;
  }

  // Allow array join of safe expressions (e.g. [escapeHtml(a), escapeHtml(b)].join(' · '))
  if (/^\[[\s\S]*\]\.(?:filter\([^)]*\)\.)?join\([^)]*\)$/.test(e) &&
      /(?:escapeHtml|escapeHTML|esc|encodeHtml|sanitizeHtml)\s*\(/.test(e)) {
    return true;
  }

  const ternary = splitTopLevelTernary(e);
  if (ternary) {
    return isSafeHtmlExpression(ternary.whenTrue) && isSafeHtmlExpression(ternary.whenFalse);
  }

  // Allow logical OR/nullish fallback only if LHS is safe (e.g., escapeHtml(x) || 'default')
  const fallbackMatch = /^([\s\S]+?)\s*(?:\|\||\?\?)\s*(['"][^'"]*['"])$/.exec(e);
  if (fallbackMatch) {
    return isSafeHtmlExpression(fallbackMatch[1]);
  }

  // Flag any unescaped access to customer, booking, availability message, or loop-item fields
  if (/(?:reservation|booking|availability|messages|entry|item|row|res|r)\b\s*(?:\.|\[)/i.test(e)) {
    return false;
  }

  return true;
}

async function verifyAdminXssSafety(server, adminJsText) {
  const adminHtmlRes = await server.request('/admin.html');
  assert.equal(adminHtmlRes.status, 200, 'Expected HTTP 200 for /admin.html');

  const adminDataRes = await server.adminRequest('GET');
  assert.equal(adminDataRes.status, 200, 'Expected HTTP 200 for GET /api/admin');
  assert.ok(Array.isArray(adminDataRes.json.reservations) && adminDataRes.json.reservations.length > 0,
    'Expected at least one XSS test reservation in /api/admin');

  // Layer 1: Runtime VM DOM execution of /admin.js against live /api/admin XSS data
  const harness = createMockDomFromHtml(adminHtmlRes.text);
  const localStorageStub = createStorageStub();
  const sessionStorageStub = createStorageStub();
  sessionStorageStub.setItem('gocleanAdminPassword', server.adminPassword);

  const fetchCalls = [];
  const mockFetch = async (url, opts = {}) => {
    fetchCalls.push({ url: String(url), method: (opts && opts.method) || 'GET' });
    return {
      ok: true,
      status: 200,
      headers: { get: () => 'application/json' },
      async json() {
        return JSON.parse(JSON.stringify(adminDataRes.json));
      },
      async text() {
        return JSON.stringify(adminDataRes.json);
      },
    };
  };

  const raf = (fn) => setTimeout(() => fn(Date.now()), 0);
  const caf = (id) => clearTimeout(id);

  const windowObj = {
    location: { href: `${server.baseUrl}/admin.html`, pathname: '/admin.html', search: '', hash: '', protocol: 'http:' },
    navigator: { language: 'en', languages: ['en'] },
    localStorage: localStorageStub,
    sessionStorage: sessionStorageStub,
    document: harness.document,
    fetch: mockFetch,
    Event: harness.MockDomEvent,
    CustomEvent: MockCustomEvent,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    requestAnimationFrame: raf,
    cancelAnimationFrame: caf,
    addEventListener() {},
    dispatchEvent() { return true; },
  };

  const context = {
    console,
    URL,
    URLSearchParams,
    Intl,
    Math,
    Date,
    JSON,
    Array,
    Object,
    String,
    Number,
    Boolean,
    Map,
    Set,
    RegExp,
    Error,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    requestAnimationFrame: raf,
    cancelAnimationFrame: caf,
    fetch: mockFetch,
    localStorage: localStorageStub,
    sessionStorage: sessionStorageStub,
    navigator: windowObj.navigator,
    Event: harness.MockDomEvent,
    CustomEvent: MockCustomEvent,
    window: windowObj,
    self: windowObj,
    document: harness.document,
  };
  context.globalThis = context;

  vm.createContext(context);
  vm.runInContext(adminJsText, context, { filename: '/admin.js' });
  harness.document.dispatchEvent(new harness.MockDomEvent('DOMContentLoaded'));
  await flushMicrotasks(12);

  // If admin.js didn't auto-login from sessionStorage, submit the login form.
  if (fetchCalls.length === 0) {
    const pwInput = harness.document.getElementById('adminPassword');
    const loginForm = harness.document.getElementById('loginForm');
    if (pwInput) pwInput.value = server.adminPassword;
    if (loginForm) {
      loginForm.dispatchEvent(new harness.MockDomEvent('submit', { cancelable: true, target: loginForm }));
      await flushMicrotasks(12);
    }
  }

  assert.ok(fetchCalls.length >= 1, 'admin.js did not call fetch(/api/admin) in VM harness');

  const combinedRenderedText = [
    ...harness.htmlSinks.map((s) => s.html),
    ...harness.textSinks,
  ].join('\n');
  assert.ok(
    combinedRenderedText.length > 0 && /(?:alert\(1\)|window\.__xss=1)/.test(combinedRenderedText),
    'admin.js did not render reservation data in VM harness'
  );
  const availMessages = Object.values(adminDataRes.json.availability?.messages || {}).filter(Boolean);
  if (availMessages.length > 0) {
    assert.ok(
      availMessages.some((msg) => combinedRenderedText.includes('Closed') || combinedRenderedText.includes(String(msg).replace(/<[^>]+>/g, ''))),
      'admin.js did not render availability message data in VM harness'
    );
  }

  for (const sink of harness.htmlSinks) {
    assert.equal(
      /<(?:img|script|svg|iframe|object|embed)\b/i.test(sink.html),
      false,
      `admin.js wrote raw XSS tag into ${sink.sink} (${sink.targetId || sink.tagName}): ${sink.html}`
    );
    assert.equal(
      /<b\b[^>]*>\s*Closed\s*<\/b>/i.test(sink.html),
      false,
      `admin.js wrote raw <b>Closed</b> tag into ${sink.sink}: ${sink.html}`
    );
    assert.equal(
      /<[^>]+\bon[a-z]+\s*=/i.test(sink.html),
      false,
      `admin.js wrote raw inline event handler into ${sink.sink}: ${sink.html}`
    );
  }

  // Layer 2: Static sink scan for direct unescaped object-property interpolation & string concatenation
  const htmlTemplateRegex = /`[^`]*<[a-z][^`]*`/gi;
  let tplMatch;
  while ((tplMatch = htmlTemplateRegex.exec(adminJsText)) !== null) {
    const block = tplMatch[0];
    const interpRegex = /\$\{([^}]+)\}/g;
    let im;
    while ((im = interpRegex.exec(block)) !== null) {
      assert.ok(
        isSafeHtmlExpression(im[1]),
        `admin.js interpolates potentially unescaped dynamic value into HTML template: \${${im[1]}}`
      );
    }
  }

  const concatSinkRegex = /\.(?:innerHTML\s*[+]?=|insertAdjacentHTML\s*\([^,]+,)\s*([^;\n]+)/g;
  let cm;
  while ((cm = concatSinkRegex.exec(adminJsText)) !== null) {
    const rhs = cm[1].trim();
    if (!rhs.startsWith('`') && rhs.includes('+')) {
      const hasRawQuote = /['"]\s*</.test(rhs) || />\s*['"]/.test(rhs);
      if (hasRawQuote && !/(?:escapeHtml|escapeHTML|esc|encodeHtml|sanitizeHtml)\s*\(/.test(rhs)) {
        assert.fail(`admin.js uses unescaped string concatenation into HTML sink: ${cm[0]}`);
      }
    }
  }
}

function isDomElementHidden(el) {
  if (!el) return true;
  if (el.hidden === true || el.hasAttribute('hidden')) return true;
  if (el.style && String(el.style.display || '').toLowerCase() === 'none') return true;
  if (el.classList && (el.classList.contains('hidden') || el.classList.contains('is-hidden'))) return true;
  return false;
}

async function runScriptVmInstance(server, htmlText, scriptText, i18nRes, catalogMutator = null) {
  const catalogRes = await evalServedScript(server.baseUrl, '/js/catalog.js');
  const catalog = catalogRes.GoCleanCatalog;
  assert.ok(catalog && typeof catalog.calculateEstimate === 'function', 'Catalog missing calculateEstimate');

  if (typeof catalogMutator === 'function') {
    catalogMutator(catalog);
  }

  let estimateCallCount = 0;
  const origCalculateEstimate = catalog.calculateEstimate;
  catalog.calculateEstimate = function (...args) {
    estimateCallCount += 1;
    return origCalculateEstimate.apply(this, args);
  };
  if (typeof catalog.estimate === 'function') {
    const origEstimate = catalog.estimate;
    catalog.estimate = function (...args) {
      estimateCallCount += 1;
      return origEstimate.apply(this, args);
    };
  }

  const harness = createMockDomFromHtml(htmlText);
  const localStorageStub = createStorageStub();
  const sessionStorageStub = createStorageStub();
  const postedBookings = [];

  const mockFetch = async (url, opts = {}) => {
    const u = String(url);
    let payload;
    if (u.includes('/api/results')) {
      payload = { pairs: [] };
    } else if (u.includes('/api/bookings')) {
      const bodyObj = opts && opts.body ? JSON.parse(opts.body) : {};
      postedBookings.push(bodyObj);
      const est = origCalculateEstimate(bodyObj.serviceId, bodyObj.vehicleCategoryId, bodyObj.addons || []);
      payload = {
        message: est.isQuoteOnly ? 'Quote request received.' : 'Booking received.',
        notificationSent: false,
        booking: {
          id: `vm-booking-${postedBookings.length}`,
          ...bodyObj,
          isQuoteOnly: est.isQuoteOnly,
          isQuote: est.isQuoteOnly,
          requestType: est.isQuoteOnly ? 'quote' : 'booking',
          mainServicePrice: est.mainServicePrice,
          addonsTotal: est.addonsTotal,
          totalPrice: est.totalPrice,
          estimate: est.displayEstimate,
          addons: est.itemizedAddons,
        },
      };
    } else {
      payload = { slots: [...ALL_TIME_SLOTS], message: '', reason: null, nextAvailableDate: luxDateOffset(1) };
    }
    return {
      ok: true,
      status: 200,
      headers: { get: () => 'application/json' },
      async json() { return payload; },
      async text() { return JSON.stringify(payload); },
    };
  };

  const raf = (fn) => setTimeout(() => fn(Date.now()), 0);
  const caf = (id) => clearTimeout(id);

  const windowObj = {
    location: { href: `${server.baseUrl}/`, pathname: '/', search: '', hash: '', protocol: 'http:' },
    navigator: { language: 'en', languages: ['en'] },
    localStorage: localStorageStub,
    sessionStorage: sessionStorageStub,
    document: harness.document,
    fetch: mockFetch,
    GoCleanCatalog: catalog,
    Event: harness.MockDomEvent,
    CustomEvent: MockCustomEvent,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    requestAnimationFrame: raf,
    cancelAnimationFrame: caf,
    matchMedia: () => ({ matches: true, media: '(max-width: 780px)', addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }),
    scrollTo() {},
    scrollY: 0,
    IntersectionObserver: class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
    addEventListener() {},
    dispatchEvent() { return true; },
  };

  const context = {
    console,
    URL,
    URLSearchParams,
    Intl,
    Math,
    Date,
    JSON,
    Array,
    Object,
    String,
    Number,
    Boolean,
    Map,
    Set,
    RegExp,
    Error,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    requestAnimationFrame: raf,
    cancelAnimationFrame: caf,
    performance: { now: () => Date.now() },
    fetch: mockFetch,
    localStorage: localStorageStub,
    sessionStorage: sessionStorageStub,
    navigator: windowObj.navigator,
    Event: harness.MockDomEvent,
    CustomEvent: MockCustomEvent,
    GoCleanCatalog: catalog,
    IntersectionObserver: windowObj.IntersectionObserver,
    window: windowObj,
    self: windowObj,
    document: harness.document,
  };
  context.globalThis = context;

  vm.createContext(context);
  if (i18nRes.status === 200 && i18nRes.text.trim()) {
    vm.runInContext(i18nRes.text, context, { filename: '/js/i18n.js' });
  }
  vm.runInContext(scriptText, context, { filename: '/script.js' });
  harness.document.dispatchEvent(new harness.MockDomEvent('DOMContentLoaded'));
  await flushMicrotasks(12);

  return {
    harness,
    catalog,
    postedBookings,
    getEstimateCallCount: () => estimateCallCount,
  };
}

async function verifyScriptVmHarness(server, htmlText, scriptText) {
  const i18nRes = await server.request('/js/i18n.js');

  // 1. Primary instance: SUBSCRIPTIONS = [] + full wizard, add-ons, XL & submission flow
  const run1 = await runScriptVmInstance(server, htmlText, scriptText, i18nRes);
  const { harness, postedBookings, getEstimateCallCount } = run1;
  const doc = harness.document;

  assert.ok(
    getEstimateCallCount() >= 1,
    'script.js must invoke GoCleanCatalog.calculateEstimate/estimate rather than hardcoding client pricing'
  );

  // Verify #subscriptions is visible when SUBSCRIPTIONS has the 3 Maintenance Club plans
  const subsEl = doc.getElementById('subscriptions');
  if (subsEl) {
    assert.equal(isDomElementHidden(subsEl), false, '#subscriptions must be visible when SUBSCRIPTIONS is populated');
  }

  // Locate wizard controls non-brittlely
  const nextBtn = doc.getElementById('bookingNext') || doc.querySelector('.wizard-next, [data-wizard-next], [data-step-next]');
  const summaryPriceEl = doc.getElementById('summaryPrice') ||
    doc.getElementById('step4SummaryPrice') ||
    doc.getElementById('mobileRecapPrice') ||
    doc.querySelector('[data-summary-price]');
  const submitBtn = doc.getElementById('bookingSubmitBtn') ||
    doc.querySelector('#bookingForm button[type="submit"], #bookingForm input[type="submit"]');
  const bookingForm = doc.getElementById('bookingForm') || doc.querySelector('#contact form');

  // Select service 'complete' and category 'large-suv' on Step 1
  const completeBtn = doc.querySelector('[data-service-id="complete"], [data-select-service="complete"]');
  const largeSuvBtn = doc.querySelector('[data-category-id="large-suv"], [data-vehicle-category="large-suv"]');
  if (completeBtn) completeBtn.click();
  if (largeSuvBtn) largeSuvBtn.click();
  await flushMicrotasks(4);

  if (nextBtn) {
    assert.equal(isDomElementHidden(nextBtn), false, 'Next button must be visible on Step 1');
    nextBtn.click(); // Step 1 -> Step 2
    await flushMicrotasks(4);
    assert.equal(isDomElementHidden(nextBtn), false, 'Next button must be visible on Step 2');
  }

  // Step 2: Select Deep Seat Extraction (€30 flat) + Child Seat Cleaning (€15 × qty)
  const dseBtn = doc.querySelector('#addonOptions [data-addon-id="deep-seat-extraction"], [data-addon-option][data-addon-id="deep-seat-extraction"], [data-addon-toggle="deep-seat-extraction"]');
  const childBtn = doc.querySelector('#addonOptions [data-addon-id="child-seat"], [data-addon-option][data-addon-id="child-seat"], [data-addon-toggle="child-seat"]');
  if (dseBtn) dseBtn.click();
  await flushMicrotasks(4);
  if (summaryPriceEl) {
    assert.match(summaryPriceEl.textContent, /169/, `Expected €169 (139 + 30 flat Deep Seat Extraction), got "${summaryPriceEl.textContent}"`);
  }

  if (childBtn) childBtn.click();
  await flushMicrotasks(4);
  if (summaryPriceEl) {
    assert.match(summaryPriceEl.textContent, /184/, `Expected €184 (139 + 30 + 15×1), got "${summaryPriceEl.textContent}"`);
  }

  const childIncBtn = doc.querySelector('[data-child-seat-inc], [data-addon-inc="child-seat"]');
  if (childIncBtn) {
    childIncBtn.click(); // qty = 2 -> 139 + 30 + 30 = 199
    await flushMicrotasks(4);
    if (summaryPriceEl) {
      assert.match(summaryPriceEl.textContent, /199/, `Expected €199 (139 + 30 + 15×2), got "${summaryPriceEl.textContent}"`);
    }
    childIncBtn.click(); // qty = 3 -> 139 + 30 + 45 = 214
    await flushMicrotasks(4);
    if (summaryPriceEl) {
      assert.match(summaryPriceEl.textContent, /214/, `Expected €214 (139 + 30 + 15×3), got "${summaryPriceEl.textContent}"`);
    }
  }

  // Step 2 -> Step 3 -> select slot -> Step 4 & assert Next button hidden
  if (nextBtn) {
    nextBtn.click(); // Step 2 -> Step 3
    await flushMicrotasks(8);
    assert.equal(isDomElementHidden(nextBtn), false, 'Next button must be visible on Step 3');
  }

  const slotBtn = doc.querySelector('#slotContainer [data-slot], #slotContainer .slot-chip, #slotContainer button');
  if (slotBtn) {
    slotBtn.click();
    await flushMicrotasks(4);
  }

  if (nextBtn) {
    nextBtn.click(); // Step 3 -> Step 4
    await flushMicrotasks(4);
    assert.equal(isDomElementHidden(nextBtn), true, 'Next button must be hidden on Step 4');
  }

  // Fill contact details & submit standard booking
  const fillFormFields = () => {
    const nameEl = doc.getElementById('nameInput') || doc.querySelector('#bookingForm [name="name"]');
    const phoneEl = doc.getElementById('phoneInput') || doc.querySelector('#bookingForm [name="phone"]');
    const emailEl = doc.getElementById('emailInput') || doc.querySelector('#bookingForm [name="email"]');
    const addressEl = doc.getElementById('addressInput') || doc.querySelector('#bookingForm [name="address"]');
    const dateEl = doc.getElementById('dateSelect') || doc.querySelector('#bookingForm [name="date"]');
    if (nameEl) nameEl.value = 'VM Test Driver';
    if (phoneEl) phoneEl.value = '+352 621 111 222';
    if (emailEl) emailEl.value = 'vm.driver@example.lu';
    if (addressEl) addressEl.value = '15 Avenue Monterey, Luxembourg';
    if (dateEl && !dateEl.value) dateEl.value = luxDateOffset(1);
  };

  if (bookingForm) {
    fillFormFields();
    bookingForm.dispatchEvent(new harness.MockDomEvent('submit', { bubbles: true, cancelable: true, target: bookingForm }));
    await flushMicrotasks(12);
    assert.ok(postedBookings.length >= 1, 'script.js did not POST standard booking to /api/bookings');
    const stdPayload = postedBookings[0];
    assert.equal(stdPayload.serviceId, 'complete');
    assert.equal(stdPayload.vehicleCategoryId, 'large-suv');
    const dseItem = (stdPayload.addons || []).find((a) => (a.id || a) === 'deep-seat-extraction');
    const csItem = (stdPayload.addons || []).find((a) => (a.id || a) === 'child-seat');
    assert.ok(dseItem, 'Submitted payload missing deep-seat-extraction add-on');
    assert.ok(csItem && (csItem.quantity === 3 || stdPayload.childSeatCount === 3), 'Submitted payload missing child-seat quantity 3');
  }

  // Switch to XL and verify XL range estimate (€244–€294 = 169..219 + 75 add-ons) & payload
  const xlBtn = doc.querySelector('[data-category-id="xl"], [data-vehicle-category="xl"]');
  if (xlBtn) {
    xlBtn.click();
    await flushMicrotasks(4);
    if (summaryPriceEl) {
      assert.match(summaryPriceEl.textContent, /169|244/,
        `Expected XL range estimate for Complete XL, got "${summaryPriceEl.textContent}"`);
    }

    const slotBtn2 = doc.querySelector('#slotContainer [data-slot], #slotContainer .slot-chip, #slotContainer button');
    if (slotBtn2) {
      slotBtn2.click();
      await flushMicrotasks(4);
    }
    if (bookingForm) {
      fillFormFields();
      bookingForm.dispatchEvent(new harness.MockDomEvent('submit', { bubbles: true, cancelable: true, target: bookingForm }));
      await flushMicrotasks(12);
      const xlPayload = postedBookings[postedBookings.length - 1];
      assert.equal(xlPayload.vehicleCategoryId, 'xl', 'XL submission must send vehicleCategoryId="xl"');
    }
  }

  // 2. Second instance: verify #subscriptions hides when SUBSCRIPTIONS is empty
  if (subsEl) {
    const run2 = await runScriptVmInstance(server, htmlText, scriptText, i18nRes, (catalog) => {
      catalog.SUBSCRIPTIONS = [];
    });
    const subsEl2 = run2.harness.document.getElementById('subscriptions');
    assert.equal(
      isDomElementHidden(subsEl2),
      true,
      '#subscriptions must hide when catalog.SUBSCRIPTIONS is empty'
    );
  }
}

function assertR5PolicyClauses(policyText, dict = null) {
  const enPatterns = [
    ['Classification (extra-large/7-seater/van & large/standard SUV / XL)', [/(?:extra-large|7-seater|seven-seater|vans?)/i, /(?:large.*standard\s+SUV|merged|same\s+category|XL)/i]],
    ['Vehicle condition (excessive dirt / heavy stains / neglected / revised quote)', [/(?:excessive\s+dirt|heavy\s+stains|mould|mold|unusually\s+neglected|revised\s+quote)/i]],
    ['Additional services (suitability / not automatically included)', [/(?:subject\s+to\s+vehicle\s+condition|suitability)/i, /(?:not\s+automatically\s+included|never\s+(?:automatically\s+)?included|excluded\s+from\s+main)/i]],
    ['Booking preparation (personal belongings / valuables & accessibility)', [/(?:personal\s+belongings|valuables)/i, /(?:accessible|accessibility|access)/i]],
    ['Weather conditions', [/weather/i]],
    ['Cancellation & rescheduling (24h notice)', [/24\s*(?:h|hours?)/i, /(?:cancel|reschedul|notice)/i]],
    ['Pricing (VAT & agreed upon before service)', [/(?:VAT|TVA|MwSt)/i, /(?:agreed\s+upon|before\s+(?:service|work)|included)/i]],
  ];

  for (const [label, patterns] of enPatterns) {
    for (const pat of patterns) {
      assert.match(policyText, pat, `#policy EN missing clause requirement: ${label}`);
    }
  }

  if (dict) {
    const frDump = JSON.stringify(dict.fr || {});
    const deDump = JSON.stringify(dict.de || {});
    const frPatterns = [
      ['FR Classification', [/(?:XL|7\s*places|sept\s*places|utilitaire|fourgon)/i, /(?:SUV|catégorie)/i]],
      ['FR Vehicle condition', [/(?:salet[ée]|encrassement|taches|moisissure|néglig|devis\s+(?:révisé|ajusté))/i]],
      ['FR Additional services', [/(?:compatibilit[ée]|adéquation|état\s+du\s+véhicule|sous\s+réserve|adapt[ée]s?)/i, /(?:automatiquement\s+(?:inclus|compris)|(?:inclus|compris)\s+automatiquement)/i]],
      ['FR Booking preparation', [/(?:effets\s+personnels|objets\s+(?:personnels|de\s+valeur))/i, /(?:accessib|accès)/i]],
      ['FR Weather conditions', [/(?:météo|intempéries|conditions\s+météorologiques)/i]],
      ['FR Cancellation (24h)', [/24\s*(?:h|heures?)/i, /(?:annul|report|modif|préavis)/i]],
      ['FR Pricing (TVA)', [/TVA/i, /(?:convenu|accord|avant|inclus)/i]],
    ];
    const dePatterns = [
      ['DE Classification', [/(?:XL|7-Sitzer|Siebensitzer|Transporter|Van)/i, /(?:SUV|Kategorie)/i]],
      ['DE Vehicle condition', [/(?:Verschmutzung|Flecken|Schimmel|vernachlässigt|(?:überarbeitetes|angepasstes|neues|abgestimmtes)\s+Angebot)/i]],
      ['DE Additional services', [/(?:Eignung|Fahrzeugzustand|vorbehaltlich)/i, /(?:automatisch\s+(?:in\s+den\s+Hauptpaketen\s+)?(?:enthalten|inbegriffen))/i]],
      ['DE Booking preparation', [/(?:persönliche\s+Gegenstände|Wertsachen)/i, /(?:zugänglich|Zugang)/i]],
      ['DE Weather conditions', [/(?:Wetter|Witterung)/i]],
      ['DE Cancellation (24h)', [/24\s*(?:Std|Stunden?)/i, /(?:Storn|Verschieb|Umbuch|Absage|Frist)/i]],
      ['DE Pricing (MwSt)', [/(?:MwSt|Mehrwertsteuer)/i, /(?:vereinbart|vor\s+(?:Beginn|Leistungsbeginn)|inklusive|enthalten)/i]],
    ];
    for (const [label, patterns] of frPatterns) {
      for (const pat of patterns) {
        assert.match(frDump, pat, `FR i18n missing policy clause: ${label}`);
      }
    }
    for (const [label, patterns] of dePatterns) {
      for (const pat of patterns) {
        assert.match(deDump, pat, `DE i18n missing policy clause: ${label}`);
      }
    }
  }
}

function assertNoSplitLargeSuv(html) {
  const markup = String(html || '')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ');

  assert.equal(
    /data-(?:size|category|vehicle(?:-category)?)=["'](?:large|suv)["']/i.test(markup),
    false,
    'HTML must not expose separate "large" or "suv" category attributes (must be merged "large-suv")'
  );
  assert.equal(
    /<option\b[^>]*value=["'](?:large|suv)["']/i.test(markup),
    false,
    'HTML <select> must not expose separate "large" or "suv" options'
  );
  assert.equal(
    />\s*(?:Large|SUV)\s*</i.test(markup),
    false,
    'HTML must not render "Large" and "SUV" as separate standalone category labels'
  );
  const plainText = stripTags(markup);
  const withoutMergedLargeSuv = plainText.replace(/\b[A-Za-zÀ-ÿ]+\s*\/\s*SUV\b/gi, ' ');
  assert.equal(
    /(?:^|[^/&\w])Large\s*(?:\||·|:|-)?\s*€\s*\d+/i.test(withoutMergedLargeSuv),
    false,
    'HTML must not render standalone "Large €..." pricing separate from "Large / SUV"'
  );
  assert.equal(
    /(?:^|[^/&\w])SUV\s*(?:\||·|:|-)?\s*€\s*\d+/i.test(withoutMergedLargeSuv),
    false,
    'HTML must not render standalone "SUV €..." pricing separate from "Large / SUV"'
  );
}

function assertScopedCssContracts(html, css) {
  const rootVars = extractRootCustomProperties(css);
  const hiddenBlocks = extractCssRuleBlocks(css, /(?:^|[\s,])\[hidden\](?:$|[\s,:[])/i);
  assert.ok(
    hiddenBlocks.some((b) => /display\s*:\s*none\s*!important/i.test(b.body)),
    'Missing [hidden] rule block with display: none !important'
  );

  assert.match(css, /scroll-margin-top\s*:/i, 'Missing scroll-margin-top for anchored sections');

  const navSelector = /(?:^|[\s,>~+])\.nav-links(?:\.[a-z0-9_-]+|:[a-z0-9_-]+(?:\([^)]*\))?|\[[^\]]+\])*$/i;
  const navBlocks = extractCssRuleBlocks(css, navSelector);
  assert.ok(
    navBlocks.length > 0 && hasOpaqueBackground(navBlocks, rootVars),
    'Mobile .nav-links rule block must declare an explicit opaque background (#fff, white, resolved var(--...), rgb, or rgba >= 0.95)'
  );

  const wizardSelector = /(?:^|[\s,>~+])\.booking-wizard-nav(?:\.[a-z0-9_-]+|:[a-z0-9_-]+(?:\([^)]*\))?|\[[^\]]+\])*$/i;
  const wizardBlocks = extractCssRuleBlocks(css, wizardSelector);
  assert.ok(
    wizardBlocks.length > 0 && hasOpaqueBackground(wizardBlocks, rootVars),
    'Mobile .booking-wizard-nav rule block must declare an explicit opaque background (#fff, white, resolved var(--...), rgb, or rgba >= 0.95)'
  );

  // Scoped 24h nowrap verification: inspect #policy HTML elements containing "24" and verify their classes/style/CSS rule
  const policySection = extractElementSection(html, 'policy');
  const policyScopeHtml = policySection ? policySection.outerHtml : html;
  const hasNbsp24 = /24(?:&nbsp;|&#160;|\u00a0)h/i.test(policyScopeHtml);
  const inlineNowrap24 = /<([a-z0-9-]+)\b([^>]*style=["'][^"']*white-space\s*:\s*nowrap[^"']*["'][^>]*)>[^<]*24/i.test(policyScopeHtml);

  let classNowrap24 = false;
  const tagAround24Regex = /<([a-z0-9-]+)\b([^>]*)>[^<]*24[^<]*<\/\1>/gi;
  let m24;
  while ((m24 = tagAround24Regex.exec(policyScopeHtml)) !== null) {
    const attrs = parseAttributes(m24[2]);
    const clsTokens = (attrs.get('class') || '').split(/\s+/).filter(Boolean);
    for (const cls of clsTokens) {
      const clsPattern = new RegExp(`(?:^|[\\s,>~+])\\.${cls.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:$|\\s|,|:|\\[)`, 'i');
      const blocks = extractCssRuleBlocks(css, clsPattern);
      if (blocks.some((b) => /white-space\s*:\s*nowrap/i.test(b.body))) {
        classNowrap24 = true;
        break;
      }
    }
    if (classNowrap24) break;
  }

  const policyCssNowrap = extractCssRuleBlocks(css, /policy.*24|24.*policy|policy-pill|policy-notice/i)
    .some((b) => /white-space\s*:\s*nowrap/i.test(b.body));

  assert.ok(
    hasNbsp24 || inlineNowrap24 || classNowrap24 || policyCssNowrap,
    'Missing white-space: nowrap (or &nbsp;) scoped to the 24h element in #policy'
  );
}

function assertRobotsAllowsIndexing(robotsText) {
  const lines = String(robotsText || '').split(/\r?\n/);
  let inStarGroup = false;
  for (const rawLine of lines) {
    const clean = rawLine.replace(/#.*$/, '').trim();
    if (!clean) continue;
    const uaMatch = /^User-agent\s*:\s*(.+)$/i.exec(clean);
    if (uaMatch) {
      inStarGroup = uaMatch[1].trim() === '*';
      continue;
    }
    if (inStarGroup && /^Disallow\s*:\s*\/\s*$/i.test(clean)) {
      assert.fail('robots.txt must not block indexing with Disallow: / under User-agent: *');
    }
  }
}

function findI18nKeysMatching(langObj, regex, prefix = '') {
  const keys = [];
  if (!langObj || typeof langObj !== 'object') return keys;
  for (const [k, v] of Object.entries(langObj)) {
    const fullKey = prefix ? `${prefix}.${k}` : k;
    if (typeof v === 'string') {
      if (regex.test(v)) keys.push(fullKey);
    } else if (v && typeof v === 'object') {
      keys.push(...findI18nKeysMatching(v, regex, fullKey));
    }
  }
  return keys;
}

function makeBookingPayload(overrides = {}) {
  return {
    serviceId: 'complete',
    vehicleCategoryId: 'medium',
    addons: [],
    date: luxDateOffset(10),
    time: '10:00 - 13:00',
    name: 'Test Customer',
    phone: '+352 621 000 999',
    email: 'customer@example.lu',
    address: '10 Avenue de la Liberté, Luxembourg',
    notes: '',
    language: 'en',
    ...overrides,
  };
}

class SkipTestSignal extends Error {
  constructor(reason) {
    super(reason);
    this.isSkip = true;
  }
}

function skip(reason) {
  throw new SkipTestSignal(reason);
}

function defineSuite(tier, title) {
  const tests = [];
  const beforeAllFns = [];
  const afterAllFns = [];

  return {
    tier,
    title,
    tests,
    beforeAll(fn) {
      beforeAllFns.push(fn);
    },
    afterAll(fn) {
      afterAllFns.push(fn);
    },
    test(id, description, fn) {
      tests.push({ id, description, fn });
    },
    async run() {
      const results = {
        tier,
        title,
        passed: 0,
        failed: 0,
        skipped: 0,
        failures: [],
        skips: [],
      };

      console.log(`\n=== Tier ${tier}: ${title} (${tests.length} tests) ===`);
      const shared = {};

      try {
        for (const fn of beforeAllFns) {
          await fn(shared);
        }

        for (const entry of tests) {
          const startedAt = Date.now();
          try {
            await entry.fn(shared, { skip });
            const ms = Date.now() - startedAt;
            results.passed += 1;
            console.log(`  [PASS] ${entry.id}: ${entry.description} (${ms}ms)`);
          } catch (error) {
            const ms = Date.now() - startedAt;
            if (error && error.isSkip) {
              results.skipped += 1;
              results.skips.push({ id: entry.id, reason: error.message });
              console.log(`  [SKIP] ${entry.id}: ${entry.description} — ${error.message} (${ms}ms)`);
            } else {
              results.failed += 1;
              const message = error && error.stack ? error.stack : String(error);
              results.failures.push({ id: entry.id, description: entry.description, error: message });
              console.log(`  [FAIL] ${entry.id}: ${entry.description} (${ms}ms)`);
              console.log(`         ${String((error && error.message) || error).split('\n')[0]}`);
            }
          }
        }
      } finally {
        for (const fn of afterAllFns) {
          try {
            await fn(shared);
          } catch (err) {
            console.error(`  [TEARDOWN ERROR] ${err.message}`);
          }
        }
      }

      console.log(
        `--- Tier ${tier} Summary: ${results.passed}/${tests.length} passed, ${results.failed} failed, ${results.skipped} skipped ---`
      );
      return results;
    },
  };
}

async function runSuites(suites) {
  const summaries = [];
  try {
    for (const suite of suites) {
      summaries.push(await suite.run());
    }
  } finally {
    await cleanupAllServers();
  }

  const totalTests = summaries.reduce((acc, s) => acc + s.passed + s.failed + s.skipped, 0);
  const totalPassed = summaries.reduce((acc, s) => acc + s.passed, 0);
  const totalFailed = summaries.reduce((acc, s) => acc + s.failed, 0);
  const totalSkipped = summaries.reduce((acc, s) => acc + s.skipped, 0);

  console.log('\n========================================');
  console.log('E2E SUITE SUMMARY');
  console.log('========================================');
  for (const s of summaries) {
    console.log(
      `Tier ${s.tier} (${s.title}): ${s.passed} passed, ${s.failed} failed, ${s.skipped} skipped`
    );
  }
  console.log(
    `TOTAL: ${totalPassed}/${totalTests} passed, ${totalFailed} failed, ${totalSkipped} skipped`
  );
  console.log('========================================');

  if (totalFailed > 0) {
    console.log('\nFailure Details:');
    for (const s of summaries) {
      for (const f of s.failures) {
        console.log(`\n[${f.id}] ${f.description}\n${f.error}`);
      }
    }
  }

  return {
    ok: totalFailed === 0,
    totalTests,
    totalPassed,
    totalFailed,
    totalSkipped,
    summaries,
  };
}

async function cleanupAllServers() {
  const list = Array.from(activeServers);
  activeServers.clear();
  await Promise.allSettled(list.map((s) => s.stop()));
}

module.exports = {
  PROJECT_ROOT,
  ALL_TIME_SLOTS,
  FORBIDDEN_COPY,
  assert,
  getFreePort,
  startTestServer,
  startMockWebhookServer,
  rawTcpRequest,
  luxNow,
  luxDateOffset,
  addIsoDays,
  evalServedScript,
  stripTags,
  extractLocalAssetUrls,
  extractDataI18nKeys,
  extractElementSection,
  extractCssRuleBlocks,
  hasOpaqueBackground,
  discoverI18n,
  verifyAdminXssSafety,
  verifyScriptVmHarness,
  assertR5PolicyClauses,
  assertNoSplitLargeSuv,
  assertScopedCssContracts,
  assertRobotsAllowsIndexing,
  findI18nKeysMatching,
  plain,
  lookupI18nValue,
  makeBookingPayload,
  defineSuite,
  runSuites,
  cleanupAllServers,
  skip,
};
