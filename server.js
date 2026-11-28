const fs = require('fs');
const http = require('http');
const path = require('path');
const { URL } = require('url');

function loadLocalEnv() {
  const envPath = path.join(__dirname, '.env');
  if (!fs.existsSync(envPath)) {
    return;
  }

  fs.readFileSync(envPath, 'utf8')
    .split(/\r?\n/)
    .forEach((line) => {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) {
        return;
      }

      const separatorIndex = trimmed.indexOf('=');
      if (separatorIndex === -1) {
        return;
      }

      const key = trimmed.slice(0, separatorIndex).trim();
      const value = trimmed.slice(separatorIndex + 1).trim().replace(/^['"]|['"]$/g, '');
      if (key && process.env[key] === undefined) {
        process.env[key] = value;
      }
    });
}

loadLocalEnv();

const slotsFunction = require('./netlify/functions/slots');
const bookingsFunction = require('./netlify/functions/bookings');
const subscriptionsFunction = require('./netlify/functions/subscriptions');
const resultsFunction = require('./netlify/functions/results');
const adminFunction = require('./netlify/functions/admin');

const publicRoot = path.resolve(__dirname, 'public');

const API_HANDLERS = {
  '/api/slots': slotsFunction.handler,
  '/api/bookings': bookingsFunction.handler,
  '/api/subscriptions': subscriptionsFunction.handler,
  '/api/results': resultsFunction.handler,
  '/api/admin': adminFunction.handler,
};

const mimeTypes = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.xml': 'application/xml; charset=utf-8',
};

function sendJson(res, statusCode, payload, extraHeaders = {}) {
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    ...extraHeaders,
  });
  res.end(JSON.stringify(payload));
}

function sendText(res, statusCode, message) {
  res.writeHead(statusCode, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end(message);
}

function readRawBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let totalBytes = 0;
    let tooLarge = false;

    req.on('data', (chunk) => {
      if (tooLarge) {
        return;
      }
      totalBytes += chunk.length;
      if (totalBytes > 1_000_000) {
        tooLarge = true;
        chunks.length = 0;
        const error = new Error('Request body is too large.');
        error.statusCode = 413;
        reject(error);
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (!tooLarge) {
        resolve(Buffer.concat(chunks).toString('utf8'));
      }
    });
    req.on('error', (error) => {
      if (!tooLarge) {
        reject(error);
      }
    });
  });
}

function inspectRawPath(rawUrl) {
  const rawPathname = String(rawUrl || '/').split('?')[0];
  let decodedPath;
  try {
    decodedPath = decodeURIComponent(rawPathname);
  } catch (error) {
    return { status: 400, message: 'Bad request' };
  }

  if (decodedPath.includes('\0') || decodedPath.includes('\\')) {
    return { status: 400, message: 'Bad request' };
  }

  const segments = decodedPath.split('/').filter(Boolean);
  if (segments.some((segment) => segment === '..')) {
    return { status: 403, message: 'Forbidden' };
  }

  if (segments.some((segment) => segment.startsWith('.'))) {
    return { status: 404, message: 'Not found' };
  }

  return { status: null, pathname: decodedPath };
}

function serveStatic(req, res, rawUrl) {
  const check = inspectRawPath(rawUrl);
  if (check.status) {
    sendText(res, check.status, check.message);
    return;
  }

  const safePath = check.pathname === '/' ? '/index.html' : check.pathname;
  const filePath = path.resolve(publicRoot, `.${safePath}`);

  if (filePath !== publicRoot && !filePath.startsWith(publicRoot + path.sep)) {
    sendText(res, 403, 'Forbidden');
    return;
  }

  fs.stat(filePath, (statError, stats) => {
    if (statError || !stats.isFile()) {
      sendText(res, 404, 'Not found');
      return;
    }

    fs.readFile(filePath, (readError, content) => {
      if (readError) {
        sendText(res, 404, 'Not found');
        return;
      }

      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, { 'Content-Type': mimeTypes[ext] || 'application/octet-stream' });
      if (req.method === 'HEAD') {
        res.end();
        return;
      }
      res.end(content);
    });
  });
}

async function delegateApiHandler(req, res, requestUrl, handler) {
  try {
    const rawBody = req.method === 'POST' || req.method === 'PUT' || req.method === 'PATCH'
      ? await readRawBody(req)
      : '';
    const response = await handler({
      httpMethod: req.method,
      headers: req.headers,
      queryStringParameters: Object.fromEntries(requestUrl.searchParams),
      body: rawBody,
    });
    res.writeHead(response.statusCode || 200, response.headers || {});
    res.end(response.body || '');
  } catch (error) {
    if (error && error.statusCode === 413) {
      sendJson(res, 413, { message: 'Request body is too large.' }, { Connection: 'close' });
      return;
    }
    console.error('API route failed:', error);
    sendJson(res, 500, { message: 'Internal server error.' });
  }
}

function createServer() {
  return http.createServer((req, res) => {
    let requestUrl;
    try {
      requestUrl = new URL(req.url || '/', 'http://localhost');
    } catch (error) {
      sendText(res, 400, 'Bad request');
      return;
    }

    if (req.method === 'GET' && requestUrl.pathname === '/healthz') {
      sendJson(res, 200, { ok: true, service: 'goclean-lux' });
      return;
    }

    const apiHandler = API_HANDLERS[requestUrl.pathname];
    if (apiHandler) {
      delegateApiHandler(req, res, requestUrl, apiHandler);
      return;
    }

    if (req.method === 'GET' || req.method === 'HEAD') {
      serveStatic(req, res, req.url);
      return;
    }

    sendText(res, 405, 'Method not allowed');
  });
}

const server = createServer();

if (require.main === module) {
  const port = process.env.PORT || 3000;
  const host = process.env.HOST || '0.0.0.0';
  server.listen(port, host, () => {
    console.log(`GoClean Lux site running at http://${host}:${port}`);
  });
}

module.exports = {
  server,
  createServer,
};
