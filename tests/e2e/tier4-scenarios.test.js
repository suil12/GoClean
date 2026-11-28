'use strict';

const fs = require('node:fs');
const {
  ALL_TIME_SLOTS,
  FORBIDDEN_COPY,
  assert,
  assertNoSplitLargeSuv,
  assertR5PolicyClauses,
  assertRobotsAllowsIndexing,
  assertScopedCssContracts,
  defineSuite,
  discoverI18n,
  evalServedScript,
  extractDataI18nKeys,
  extractElementSection,
  extractLocalAssetUrls,
  lookupI18nValue,
  luxDateOffset,
  makeBookingPayload,
  runSuites,
  startMockWebhookServer,
  startTestServer,
  stripTags,
  verifyAdminXssSafety,
} = require('./helpers');

function createTier4Suite() {
  const suite = defineSuite(4, 'Real-World End-to-End Scenarios (T4-01..T4-06)');

  suite.beforeAll(async (ctx) => {
    ctx.webhook = await startMockWebhookServer();
    ctx.server = await startTestServer({
      adminPassword: 'tier4-admin-secret',
      webhookUrl: ctx.webhook.url,
    });
  });

  suite.afterAll(async (ctx) => {
    if (ctx.server) await ctx.server.stop();
    if (ctx.webhook) await ctx.webhook.stop();
  });

  suite.test('T4-01', 'Standard Customer End-to-End Booking Journey (Complete × Large/SUV × Deep Seat + Child Seat ×2 = €199)', async ({ server, webhook }) => {
    webhook.clear();

    // 1. Discovery
    const home = await server.request('/');
    assert.equal(home.status, 200);
    assert.match(home.headers['content-type'] || '', /^text\/html/i);
    assert.match(home.text, /id=["']services["']/i);
    assert.match(home.text, /id=["']addons["']/i);
    assert.match(home.text, /id=["']contact["']/i);

    const { GoCleanCatalog } = await evalServedScript(server.baseUrl, '/js/catalog.js');
    const resultsRes = await server.request('/api/results');
    assert.equal(resultsRes.status, 200);
    assert.equal(resultsRes.json.pairs.length, 8);

    // 2. Slot selection
    const d1 = luxDateOffset(5);
    const slotsBefore = await server.getSlots(d1);
    assert.equal(slotsBefore.status, 200);
    assert.deepEqual(slotsBefore.json.slots, ALL_TIME_SLOTS);

    // 3. Client estimate parity check
    const addonsPayload = ['deep-seat-extraction', { id: 'child-seat', quantity: 2 }];
    const est = GoCleanCatalog.calculateEstimate('complete', 'large-suv', addonsPayload);
    assert.equal(est.mainServicePrice, 139);
    assert.equal(est.addonsTotal, 60);
    assert.equal(est.totalPrice, 199);
    assert.equal(est.displayEstimate, '€199');

    // 4. Booking submission
    const submit = await server.submitBooking(makeBookingPayload({
      serviceId: 'complete',
      vehicleCategoryId: 'large-suv',
      addons: addonsPayload,
      date: d1,
      time: '10:00 - 13:00',
      name: 'Marc Schroeder',
      email: 'marc.schroeder@example.lu',
      address: '25 Route d\'Arlon, Strassen',
    }));
    assert.equal(submit.status, 200);
    const b = submit.json.booking;
    assert.equal(b.mainServicePrice, 139);
    assert.equal(b.addonsTotal, 60);
    assert.equal(b.totalPrice, 199);
    assert.equal(b.estimate, '€199');
    assert.equal(b.isQuoteOnly, false);
    assert.equal(b.addons.length, 2);

    // 5. Slot consumed + visible in admin + webhook fired + separated summary fields in HTML
    const slotsAfter = await server.getSlots(d1);
    assert.equal(slotsAfter.json.slots.includes('10:00 - 13:00'), false);
    assert.equal(slotsAfter.json.slots.length, 7);

    const admin = await server.adminRequest('GET');
    const saved = admin.json.reservations.find((r) => r.id === b.id);
    assert.ok(saved);
    assert.equal(saved.estimate, '€199');
    assert.equal(saved.addons.length, 2);

    assert.equal(webhook.events.length, 1);
    assert.equal(webhook.events[0].json.booking.id, b.id);

    const contactText = stripTags(extractElementSection(home.text, 'contact')?.outerHtml || '');
    assert.match(contactText, /Main service/i);
    assert.match(contactText, /Vehicle category/i);
    assert.match(contactText, /Optional additional services/i);
    assert.match(contactText, /Estimated total/i);
  });

  suite.test('T4-02', 'XL Commercial Van Price-Range Journey & Maintenance Club Enquiry (Revive × XL × Odour + Pet Hair -> €164–€194)', async ({ server }) => {
    const { GoCleanCatalog } = await evalServedScript(server.baseUrl, '/js/catalog.js');
    const addonsPayload = ['odour-treatment', 'pet-hair'];
    const est = GoCleanCatalog.calculateEstimate('revive', 'xl', addonsPayload);
    assert.equal(est.isQuoteOnly, false);
    assert.equal(est.isPriceRange, true);
    assert.deepEqual(JSON.parse(JSON.stringify(est.mainServicePriceRange)), { min: 119, max: 149 });
    assert.deepEqual(JSON.parse(JSON.stringify(est.totalPriceRange)), { min: 164, max: 194 });
    assert.equal(est.addonsTotal, 45);
    assert.equal(est.displayEstimate, '€164–€194');

    const d2 = luxDateOffset(6);
    const time = '11:00 - 14:00';
    const submit = await server.submitBooking(makeBookingPayload({
      serviceId: 'revive',
      vehicleCategoryId: 'xl',
      addons: addonsPayload,
      date: d2,
      time,
      name: 'Fleet Logistics SARL',
      email: 'fleet@example.lu',
    }));
    assert.equal(submit.status, 200);
    const b = submit.json.booking;
    assert.equal(b.isQuoteOnly, false);
    assert.equal(b.isPriceRange, true);
    assert.equal(b.requestType, 'booking');
    assert.deepEqual(b.mainServicePriceRange, { min: 119, max: 149 });
    assert.deepEqual(b.totalPriceRange, { min: 164, max: 194 });
    assert.equal(b.addonsTotal, 45);
    assert.equal(b.estimate, '€164–€194');
    assert.deepEqual(b.addons.map((a) => a.id), ['odour-treatment', 'pet-hair']);

    const slotsAfter = await server.getSlots(d2);
    assert.equal(slotsAfter.json.slots.includes(time), false);

    const admin = await server.adminRequest('GET');
    const saved = admin.json.reservations.find((r) => r.id === b.id);
    assert.ok(saved && saved.isPriceRange === true && saved.requestType === 'booking');

    const { text: i18nRaw } = await evalServedScript(server.baseUrl, '/js/i18n.js');
    assert.match(i18nRaw, /To be calculated/i);
    assert.match(i18nRaw, /À calculer/i);
    assert.match(i18nRaw, /Nach Aufwand/i);
  });

  suite.test('T4-03', 'Multi-Customer Contention, Admin Slot Blocking, Cancellation Release & Cleanup', async ({ server }) => {
    const d3 = luxDateOffset(7);
    const slotA = '13:00 - 16:00';
    const slotB = '15:00 - 18:00';

    // 1. Booking A succeeds, Booking B on same slot gets 409
    const resA = await server.submitBooking(makeBookingPayload({
      date: d3,
      time: slotA,
      name: 'Customer A',
      email: 'a@example.lu',
    }));
    assert.equal(resA.status, 200);
    const bookingA = resA.json.booking;

    const resBConflict = await server.submitBooking(makeBookingPayload({
      date: d3,
      time: slotA,
      name: 'Customer B',
      email: 'b@example.lu',
    }));
    assert.equal(resBConflict.status, 409);

    // 2. Admin blocks slotB with custom message
    const blockRes = await server.adminRequest('POST', {
      action: 'saveAvailability',
      availability: {
        fullDays: [],
        blockedSlots: { [d3]: [slotB] },
        messages: { [d3]: 'Afternoon reserved' },
      },
    });
    assert.equal(blockRes.status, 200);

    const slotsMid = await server.getSlots(d3);
    assert.equal(slotsMid.json.slots.includes(slotB), false);
    assert.equal(slotsMid.json.message, 'Afternoon reserved');

    const resBBlocked = await server.submitBooking(makeBookingPayload({
      date: d3,
      time: slotB,
      name: 'Customer B',
    }));
    assert.equal(resBBlocked.status, 409);

    // 3. Admin cancels bookingA -> slotA reopens -> Customer B books slotA
    const cancelA = await server.adminRequest('POST', {
      action: 'updateReservationStatus',
      id: bookingA.id,
      status: 'cancelled',
    });
    assert.equal(cancelA.status, 200);

    const slotsReopened = await server.getSlots(d3);
    assert.equal(slotsReopened.json.slots.includes(slotA), true);

    const resBSuccess = await server.submitBooking(makeBookingPayload({
      date: d3,
      time: slotA,
      name: 'Customer B',
      email: 'b@example.lu',
    }));
    assert.equal(resBSuccess.status, 200);
    const bookingB = resBSuccess.json.booking;

    // 4. Admin deletes both test reservations
    await server.adminRequest('POST', { action: 'deleteReservation', id: bookingA.id });
    await server.adminRequest('POST', { action: 'deleteReservation', id: bookingB.id });

    const finalAdmin = await server.adminRequest('GET');
    assert.equal(finalAdmin.json.reservations.some((r) => r.id === bookingA.id || r.id === bookingB.id), false);
  });

  suite.test('T4-04', 'Multilingual Customer Journey (EN/FR/DE Slogans, Key Parity, 7 Policy Clauses & SEO Files)', async ({ server }) => {
    const [homeRes, privacyRes, robotsRes, sitemapRes] = await Promise.all([
      server.request('/'),
      server.request('/privacy.html'),
      server.request('/robots.txt'),
      server.request('/sitemap.xml'),
    ]);
    assert.equal(homeRes.status, 200);
    assert.equal(privacyRes.status, 200);
    assert.equal(robotsRes.status, 200);
    assert.equal(sitemapRes.status, 200);
    assert.match(robotsRes.text, /User-agent:/i);
    assert.match(robotsRes.text, /Sitemap:/i);
    assertRobotsAllowsIndexing(robotsRes.text);

    const i18nEval = await evalServedScript(server.baseUrl, '/js/i18n.js');
    const { api: i18nApi, dict } = discoverI18n(i18nEval);
    assert.ok(dict, 'Missing EN/FR/DE translation dictionary in /js/i18n.js');

    assert.match(JSON.stringify(dict.en), /Home\. Office\. Anywhere\. We Come to You\./);
    assert.match(JSON.stringify(dict.fr), /Domicile\. Bureau\. Partout\. Nous venons à vous\./);
    assert.match(JSON.stringify(dict.de), /Zuhause\. Büro\. Überall\. Wir kommen zu Ihnen\./);

    assert.match(JSON.stringify(dict.en), /Price on request/i);
    assert.match(JSON.stringify(dict.fr), /Prix sur demande|Sur devis/i);
    assert.match(JSON.stringify(dict.de), /Preis auf Anfrage/i);

    const keys = extractDataI18nKeys(homeRes.text);
    assert.ok(keys.length > 20);
    for (const key of keys) {
      for (const lang of ['en', 'fr', 'de']) {
        const val = lookupI18nValue(i18nApi, dict, lang, key);
        assert.ok(typeof val === 'string' && val.trim().length > 0 && val !== key, `Missing ${lang} key: ${key}`);
      }
    }

    const policyHtml = extractElementSection(homeRes.text, 'policy');
    assert.ok(policyHtml, 'Missing #policy section');
    const policyText = stripTags(policyHtml.outerHtml);
    assertR5PolicyClauses(policyText, dict);

    assert.match(homeRes.text, /privacy\.html/i, 'Footer/form must link to privacy.html');
  });

  suite.test('T4-05', 'Security & Production Hygiene Journey (Blocking, Auth, Honeypot, XSS Safety)', async ({ server, webhook }) => {
    // 1. Sensitive file blocking
    const forbidden = [
      '/bookings.json',
      '/.env',
      '/.env.example',
      '/server.js',
      '/lib/storage.js',
      '/lib/booking-handler.js',
      '/netlify.toml',
      '/package.json',
      '/.git/config',
      '/.netlify-local-data/reservations.json',
    ];
    for (const p of forbidden) {
      const res = await server.request(p);
      assert.equal(res.status, 404, `Expected 404 for ${p}, got ${res.status}`);
    }
    for (const rawP of ['/../package.json', '/%2e%2e/server.js', '/%2e%2e/package.json']) {
      const res = await server.rawRequest('GET', rawP);
      assert.ok(res.status === 403 || res.status === 404, `Expected 403/404 for ${rawP}, got ${res.status}`);
    }

    // 2. Admin Auth hardening
    assert.equal((await server.adminRequest('GET', undefined, undefined)).status, 401);
    const wrongAuth = await server.adminRequest('GET', undefined, 'wrong-secret');
    assert.equal(wrongAuth.status, 401);
    assert.equal(wrongAuth.text.includes('ADMIN_PASSWORD'), false);
    assert.equal((await server.adminRequest('POST', { action: 'saveAvailability', availability: {} }, 'bad')).status, 401);

    const noAuth = await startTestServer({ adminPassword: '' });
    try {
      const res503 = await noAuth.adminRequest('GET', undefined, 'anything');
      assert.equal(res503.status, 503);
      assert.equal(res503.text.includes('ADMIN_PASSWORD'), false);
    } finally {
      await noAuth.stop();
    }

    // 3. Honeypot rejection
    const dSpam = luxDateOffset(70);
    webhook.clear();
    for (const spamField of [{ website: 'https://spam.example' }, { company: 'SpamBot' }]) {
      const spamRes = await server.submitBooking(makeBookingPayload({ date: dSpam, time: '09:00 - 12:00', ...spamField }));
      assert.equal(spamRes.status, 200);
      assert.equal(spamRes.json.booking, null);
      assert.equal(spamRes.json.notificationSent, false);
    }
    assert.equal(webhook.events.length, 0);
    assert.equal((await server.getSlots(dSpam)).json.slots.includes('09:00 - 12:00'), true);

    // 4. XSS safety in admin.js (bookings + availability messages)
    const xssRes = await server.submitBooking(makeBookingPayload({
      date: dSpam,
      time: '10:00 - 13:00',
      name: '<img src=x onerror="window.__xss=1">',
      address: '<script>alert(1)</script>',
      notes: '"><svg onload=alert(1)>',
    }));
    assert.equal(xssRes.status, 200);

    const availXssRes = await server.adminRequest('POST', {
      action: 'saveAvailability',
      availability: {
        fullDays: [luxDateOffset(71)],
        blockedSlots: {},
        messages: { [luxDateOffset(71)]: '<b>Closed</b><script>1</script>' },
      },
    });
    assert.equal(availXssRes.status, 200, 'Expected saveAvailability to return 200');

    const adminJs = (await server.request('/admin.js')).text;
    await verifyAdminXssSafety(server, adminJs);
  });

  suite.test('T4-06', 'Full Site Copy, Asset & UX Contract Sweep (+ Optional Headless Browser Hook)', async ({ server }) => {
    const textAssets = [
      '/',
      '/styles.css',
      '/script.js',
      '/js/catalog.js',
      '/js/i18n.js',
      '/admin.html',
      '/admin.js',
      '/privacy.html',
      '/robots.txt',
      '/sitemap.xml',
    ];
    const fetched = {};
    for (const p of textAssets) {
      const res = await server.request(p);
      assert.equal(res.status, 200, `Expected 200 for ${p}, got ${res.status}`);
      fetched[p] = res.text;
    }

    // 1. Forbidden copy sweep
    for (const p of ['/', '/script.js', '/js/catalog.js', '/js/i18n.js', '/admin.html', '/admin.js', '/privacy.html']) {
      for (const term of FORBIDDEN_COPY) {
        assert.equal(fetched[p].includes(term), false, `${p} contains forbidden copy "${term}"`);
      }
      assert.equal(/satisfied\s*clients/i.test(fetched[p]), false, `${p} contains fabricated satisfiedClients`);
      assert.equal(
        /(?:Duration|Durée|Dauer)\s*:\s*(?:3\s*(?:hours?|heures?|Stunden?)|60\s*min)/i.test(fetched[p]),
        false,
        `${p} contains fabricated service duration`
      );
    }
    assertNoSplitLargeSuv(fetched['/']);
    assert.equal(/class=["'][^"']*package-meter/i.test(fetched['/']), false, 'index.html still has .package-meter');
    const subs = extractElementSection(fetched['/'], 'subscriptions');
    assert.ok(subs, 'Missing #subscriptions section');
    assert.equal(/\bhidden\b/i.test(subs.openTag), false, '#subscriptions must be visible as The Maintenance Club');

    // 2. Asset integrity sweep
    for (const pkgImg of ['/img/packages/refresh.jpg', '/img/packages/revive.jpg', '/img/packages/complete.jpg']) {
      const img = await server.request(pkgImg);
      assert.equal(img.status, 200, `Missing package image ${pkgImg}`);
      assert.match(img.headers['content-type'] || '', /^image\/jpeg/i);
    }

    const results = (await server.request('/api/results')).json;
    assert.equal(results.pairs.length, 8);
    for (const pair of results.pairs) {
      for (const imgUrl of [pair.before, pair.after]) {
        const img = await server.request(imgUrl);
        assert.equal(img.status, 200, `Missing result image ${imgUrl}`);
        assert.match(img.headers['content-type'] || '', /^image\/jpeg/i);
      }
    }

    for (const page of ['/', '/privacy.html']) {
      for (const url of extractLocalAssetUrls(fetched[page])) {
        const assetRes = await server.request(url);
        assert.equal(assetRes.status, 200, `Broken local asset ${url} on ${page}`);
      }
    }

    // 3. UX & CSS contract sweep
    const css = fetched['/styles.css'];
    assertScopedCssContracts(fetched['/'], css);
    assert.equal(/bookingPlacement\.replaceWith/.test(fetched['/script.js']), false);

    // 4. Optional headless browser verification hook (skips cleanly if Playwright/Chromium absent)
    let playwrightMod = null;
    try {
      playwrightMod = require('playwright');
    } catch {
      playwrightMod = null;
    }

    const execPath = process.env.PLAYWRIGHT_EXECUTABLE_PATH;
    if (!playwrightMod || (execPath && !fs.existsSync(execPath))) {
      console.log('    [SKIPPED] Optional headless browser smoke skipped (Playwright/Chromium not installed on host).');
      return;
    }

    const browser = await playwrightMod.chromium.launch({
      headless: true,
      ...(execPath ? { executablePath: execPath } : {}),
    });
    try {
      for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
        const page = await browser.newPage({ viewport });
        const errors = [];
        page.on('pageerror', (err) => errors.push(err.message));
        page.on('console', (msg) => {
          if (msg.type() === 'error') errors.push(msg.text());
        });
        await page.goto(server.baseUrl, { waitUntil: 'networkidle' });
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
        assert.equal(overflow, false, `Horizontal overflow detected at ${viewport.width}x${viewport.height}`);
        assert.deepEqual(errors, [], `Browser console/page errors: ${errors.join('; ')}`);
        await page.close();
      }
    } finally {
      await browser.close();
    }
  });

  return suite;
}

if (require.main === module) {
  runSuites([createTier4Suite()]).then((summary) => {
    process.exit(summary.ok ? 0 : 1);
  });
}

module.exports = { createTier4Suite };
