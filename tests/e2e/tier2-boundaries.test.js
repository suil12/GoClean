'use strict';

const fs = require('node:fs');
const path = require('node:path');
const {
  ALL_TIME_SLOTS,
  FORBIDDEN_COPY,
  PROJECT_ROOT,
  assert,
  assertNoSplitLargeSuv,
  defineSuite,
  discoverI18n,
  evalServedScript,
  extractDataI18nKeys,
  extractElementSection,
  extractLocalAssetUrls,
  findI18nKeysMatching,
  lookupI18nValue,
  luxDateOffset,
  luxNow,
  makeBookingPayload,
  plain,
  runSuites,
  startMockWebhookServer,
  startTestServer,
  stripTags,
  verifyAdminXssSafety,
  verifyScriptVmHarness,
} = require('./helpers');

function createTier2Suite() {
  const suite = defineSuite(2, 'Boundary, Negative & Security Cases (F1-F7)');

  suite.beforeAll(async (ctx) => {
    ctx.webhook = await startMockWebhookServer();
    ctx.server = await startTestServer({
      adminPassword: 'tier2-admin-secret',
      webhookUrl: ctx.webhook.url,
    });
  });

  suite.afterAll(async (ctx) => {
    if (ctx.server) await ctx.server.stop();
    if (ctx.webhook) await ctx.webhook.stop();
  });

  // =========================================================================
  // Feature F1: Static Hosting, Security & SEO Hygiene (6 tests)
  // =========================================================================

  suite.test('T2-F1-01', 'Sensitive repo/server files return 404 and netlify.toml publishes only public/', async ({ server }) => {
    const blockedPaths = [
      '/bookings.json',
      '/server.js',
      '/package.json',
      '/package-lock.json',
      '/netlify.toml',
      '/lib/storage.js',
      '/lib/booking-handler.js',
      '/REFACTORING_PLAN.md',
    ];
    for (const p of blockedPaths) {
      const res = await server.request(p);
      assert.equal(res.status, 404, `Expected 404 for ${p}, got ${res.status}`);
      assert.equal(res.text.includes('require('), false, `${p} leaked server code`);
      assert.equal(res.text.includes('ADMIN_PASSWORD'), false, `${p} leaked env name`);
    }

    const netlifyToml = fs.readFileSync(path.join(PROJECT_ROOT, 'netlify.toml'), 'utf8');
    assert.match(netlifyToml, /publish\s*=\s*["']public["']/);
    assert.match(netlifyToml, /included_files\s*=\s*\[[^\]]*["']lib\/\*\*["'][^\]]*["']public\/js\/catalog\.js["']/);
  });

  suite.test('T2-F1-02', 'Dotfiles and hidden directories return 404 without secret disclosure', async ({ server }) => {
    const dotfiles = [
      '/.env',
      '/.env.example',
      '/.gitignore',
      '/.git/HEAD',
      '/.netlify/state.json',
      '/.netlify-local-data/reservations.json',
      '/img/.DS_Store',
    ];
    for (const p of dotfiles) {
      const res = await server.request(p);
      assert.equal(res.status, 404, `Expected 404 for dotfile ${p}, got ${res.status}`);
      assert.equal(res.text.includes('TELEGRAM'), false);
      assert.equal(res.text.includes('ADMIN_PASSWORD'), false);
    }
  });

  suite.test('T2-F1-03', 'Raw unnormalized .. path traversal attempts return 403 or 404', async ({ server }) => {
    const rawPaths = [
      '/../server.js',
      '/../../etc/passwd',
      '/img/../../package.json',
      '/js/../lib/storage.js',
    ];
    for (const p of rawPaths) {
      const res = await server.rawRequest('GET', p);
      assert.ok(
        res.status === 403 || res.status === 404,
        `Expected 403/404 for raw traversal ${p}, got ${res.status}`
      );
      assert.equal(res.text.includes('createServer'), false, `Traversal ${p} leaked server.js`);
      assert.equal(res.text.includes('root:x:'), false, `Traversal ${p} leaked /etc/passwd`);
    }
  });

  suite.test('T2-F1-04', 'Encoded traversal, null-byte, backslash, and malformed URI sequences are rejected safely', async ({ server }) => {
    const payloads = [
      '/%2e%2e/server.js',
      '/%2e%2e%2fpackage.json',
      '/%252e%252e/server.js',
      '/index.html%00.txt',
      '/index.html\x00.txt',
      '/..\\server.js',
      '/%c0%ae%c0%ae/server.js',
      '/%E0%A4%A',
    ];
    for (const p of payloads) {
      const res = await server.rawRequest('GET', p);
      assert.ok(
        [400, 403, 404].includes(res.status),
        `Expected 400/403/404 for ${JSON.stringify(p)}, got ${res.status}`
      );
      assert.equal(res.text.includes('createServer'), false);
    }

    const health = await server.request('/healthz');
    assert.equal(health.status, 200, 'Server must remain healthy after malformed requests');
  });

  suite.test('T2-F1-05', 'Unknown routes and removed package images return 404 (no SPA fallback)', async ({ server }) => {
    const missing = [
      '/non-existent-route',
      '/does-not-exist.html',
      '/img/packages/vip.jpg',
      '/img/packages/express.jpg',
      '/api/unknown',
    ];
    for (const p of missing) {
      const res = await server.request(p);
      assert.equal(res.status, 404, `Expected 404 for ${p}, got ${res.status}`);
      assert.equal(/<!doctype html>/i.test(res.text), false, `${p} fell back to index.html`);
    }
  });

  suite.test('T2-F1-06', 'Unsupported HTTP methods return 405 cleanly without mutating state', async ({ server }) => {
    const unsupported = [
      ['POST', '/'],
      ['PUT', '/'],
      ['DELETE', '/healthz'],
      ['DELETE', '/api/slots'],
      ['PUT', '/api/bookings'],
      ['DELETE', '/api/results'],
    ];
    for (const [method, p] of unsupported) {
      const res = await server.request(p, { method });
      assert.equal(res.status, 405, `Expected 405 for ${method} ${p}, got ${res.status}`);
    }
  });

  // =========================================================================
  // Feature F2: Vehicle Categories, Main Services & VAT Pricing (5 tests)
  // =========================================================================

  suite.test('T2-F2-01', 'Served /js/catalog.js and / contain zero forbidden legacy copy or old prices', async ({ server }) => {
    const catalogRes = await server.request('/js/catalog.js');
    const homeRes = await server.request('/');
    assert.equal(catalogRes.status, 200);
    assert.equal(homeRes.status, 200);

    const extraForbidden = [...FORBIDDEN_COPY, 'Express Wash', 'Full Detail', 'Showroom VIP'];
    for (const term of extraForbidden) {
      assert.equal(catalogRes.text.includes(term), false, `catalog.js contains forbidden term "${term}"`);
      assert.equal(homeRes.text.includes(term), false, `index.html contains forbidden term "${term}"`);
    }
    assertNoSplitLargeSuv(homeRes.text);
  });

  suite.test('T2-F2-02', 'Separate "suv" or "large" categories do not exist; only "large-suv" resolves', async ({ server }) => {
    const { GoCleanCatalog } = await evalServedScript(server.baseUrl, '/js/catalog.js');
    assert.equal(GoCleanCatalog.findVehicleCategory('suv'), null);
    assert.equal(GoCleanCatalog.findVehicleCategory('SUV'), null);
    assert.equal(GoCleanCatalog.findVehicleCategory('large'), null);
    assert.equal(GoCleanCatalog.calculateEstimate('refresh', 'suv').valid, false);
    assert.equal(GoCleanCatalog.findVehicleCategory('large-suv').id, 'large-suv');
    assert.equal(GoCleanCatalog.findVehicleCategory('Large / SUV').id, 'large-suv');
  });

  suite.test('T2-F2-03', 'calculateEstimate handles invalid, legacy, and empty inputs without throwing', async ({ server }) => {
    const { GoCleanCatalog } = await evalServedScript(server.baseUrl, '/js/catalog.js');
    const invalidInputs = [
      ['', 'small'],
      ['refresh', ''],
      ['vip', 'small'],
      ['express', 'berlina'],
      ['sofa', 'medium'],
      [null, undefined],
    ];
    for (const [svc, cat] of invalidInputs) {
      const est = GoCleanCatalog.calculateEstimate(svc, cat);
      assert.equal(est.valid, false);
      assert.equal(est.totalPrice, null);
      assert.equal(est.mainServicePrice, null);
      assert.equal(est.displayEstimate, null);
    }
  });

  suite.test('T2-F2-04', 'calculateEstimate resolves display labels, slugs, and object-parameter calls identically', async ({ server }) => {
    const { GoCleanCatalog } = await evalServedScript(server.baseUrl, '/js/catalog.js');
    const a = plain(GoCleanCatalog.calculateEstimate('GoClean Complete', 'Large / SUV'));
    const b = plain(GoCleanCatalog.calculateEstimate('goclean-complete', 'largesuv'));
    const c = plain(GoCleanCatalog.calculateEstimate({ serviceId: 'complete', vehicleCategoryId: 'large-suv', addons: [] }));
    assert.equal(a.valid, true);
    assert.equal(a.totalPrice, 139);
    assert.deepEqual(a, b);
    assert.deepEqual(a, c);

    const rev = GoCleanCatalog.calculateEstimate({ serviceId: 'revive', vehicleCategoryId: 'medium', addons: [] });
    assert.equal(rev.totalPrice, 89);
  });

  suite.test('T2-F2-05', 'Every SERVICES[*].image serves HTTP 200 JPEG and SUBSCRIPTIONS defines 3 Maintenance Club plans', async ({ server }) => {
    const { GoCleanCatalog } = await evalServedScript(server.baseUrl, '/js/catalog.js');
    assert.ok(Array.isArray(GoCleanCatalog.SUBSCRIPTIONS) && GoCleanCatalog.SUBSCRIPTIONS.length === 3);

    for (const service of GoCleanCatalog.SERVICES) {
      assert.ok(service.image, `Missing image for ${service.id}`);
      const img = await server.request(service.image);
      assert.equal(img.status, 200, `Expected 200 for ${service.image}`);
      assert.match(img.headers['content-type'] || '', /^image\/jpeg/i);
    }
  });

  // =========================================================================
  // Feature F3: Optional Add-ons ("Enhance Your Detail") (5 tests)
  // =========================================================================

  suite.test('T2-F3-01', 'Child-seat quantity boundaries (0 omitted, 1..6 valid, 7->6 clamped, -2->1 clamped)', async ({ server }) => {
    const { GoCleanCatalog } = await evalServedScript(server.baseUrl, '/js/catalog.js');

    assert.deepEqual(plain(GoCleanCatalog.normalizeAddons({ 'child-seat': 0 })), []);
    assert.equal(GoCleanCatalog.normalizeAddons([{ id: 'child-seat', quantity: 1 }])[0].lineTotal, 15);
    assert.equal(GoCleanCatalog.normalizeAddons([{ id: 'child-seat', quantity: 6 }])[0].lineTotal, 90);
    assert.equal(GoCleanCatalog.normalizeAddons([{ id: 'child-seat', quantity: 7 }])[0].quantity, 6);
    assert.equal(GoCleanCatalog.normalizeAddons([{ id: 'child-seat', quantity: 7 }])[0].lineTotal, 90);
    assert.equal(GoCleanCatalog.normalizeAddons([{ id: 'child-seat', quantity: -2 }])[0].quantity, 1);
    assert.equal(GoCleanCatalog.normalizeAddons([{ id: 'child-seat', quantity: -2 }])[0].lineTotal, 15);

    const date = luxDateOffset(30);
    const r0 = await server.submitBooking(makeBookingPayload({
      serviceId: 'refresh',
      vehicleCategoryId: 'small',
      addons: { 'child-seat': 0 },
      date,
      time: '09:00 - 12:00',
    }));
    assert.equal(r0.status, 200);
    assert.equal(r0.json.booking.addonsTotal, 0);
    assert.equal(r0.json.booking.totalPrice, 49);

    const r7 = await server.submitBooking(makeBookingPayload({
      serviceId: 'refresh',
      vehicleCategoryId: 'small',
      addons: [{ id: 'child-seat', quantity: 7 }],
      date,
      time: '10:00 - 13:00',
    }));
    assert.equal(r7.status, 200);
    assert.equal(r7.json.booking.addonsTotal, 90);
    assert.equal(r7.json.booking.totalPrice, 139);

    const rNeg = await server.submitBooking(makeBookingPayload({
      serviceId: 'refresh',
      vehicleCategoryId: 'small',
      addons: [{ id: 'child-seat', quantity: -2 }],
      date,
      time: '11:00 - 14:00',
    }));
    assert.equal(rNeg.status, 200);
    assert.equal(rNeg.json.booking.addonsTotal, 15);
    assert.equal(rNeg.json.booking.totalPrice, 64);
  });

  suite.test('T2-F3-02', 'Flat add-ons (including deep-seat-extraction) ignore passed quantities > 1', async ({ server }) => {
    const { GoCleanCatalog } = await evalServedScript(server.baseUrl, '/js/catalog.js');
    const est = GoCleanCatalog.calculateEstimate('refresh', 'small', [
      { id: 'deep-seat-extraction', quantity: 5 },
      { id: 'engine-bay', quantity: 4 },
      { id: 'odour-treatment', quantity: 3 },
    ]);
    assert.equal(est.addonsTotal, 80);
    assert.equal(est.totalPrice, 129);
    for (const item of est.itemizedAddons) {
      assert.equal(item.quantity, 1, `${item.id} must stay flat quantity 1`);
    }

    const res = await server.submitBooking(makeBookingPayload({
      serviceId: 'refresh',
      vehicleCategoryId: 'small',
      addons: [
        { id: 'deep-seat-extraction', quantity: 5 },
        { id: 'engine-bay', quantity: 4 },
        { id: 'odour-treatment', quantity: 3 },
      ],
      date: luxDateOffset(31),
      time: '09:00 - 12:00',
    }));
    assert.equal(res.status, 200);
    assert.equal(res.json.booking.addonsTotal, 80);
    assert.equal(res.json.booking.totalPrice, 129);
  });

  suite.test('T2-F3-03', 'Unknown add-on IDs are ignored by catalog.normalizeAddons and rejected 400 by POST /api/bookings', async ({ server }) => {
    const { GoCleanCatalog } = await evalServedScript(server.baseUrl, '/js/catalog.js');
    assert.deepEqual(plain(GoCleanCatalog.normalizeAddons(['unknown-addon', 'ceramic-coating'])), []);

    const beforeCount = (await server.adminRequest('GET')).json.reservations.length;
    const res = await server.submitBooking(makeBookingPayload({
      addons: ['unknown-addon'],
      date: luxDateOffset(32),
      time: '09:00 - 12:00',
    }));
    assert.equal(res.status, 400);
    assert.match(res.json.message, /additional services|invalid/i);
    const afterCount = (await server.adminRequest('GET')).json.reservations.length;
    assert.equal(afterCount, beforeCount);
  });

  suite.test('T2-F3-04', 'Duplicate add-ons are deduplicated without double charging', async ({ server }) => {
    const { GoCleanCatalog } = await evalServedScript(server.baseUrl, '/js/catalog.js');
    const est = GoCleanCatalog.calculateEstimate('refresh', 'small', [
      'pet-hair',
      'pet-hair',
      { id: 'child-seat', quantity: 2 },
      { id: 'child-seat', quantity: 3 },
    ]);
    assert.equal(est.itemizedAddons.length, 2);
    const pet = est.itemizedAddons.find((a) => a.id === 'pet-hair');
    const child = est.itemizedAddons.find((a) => a.id === 'child-seat');
    assert.equal(pet.lineTotal, 25);
    assert.equal(child.quantity, 3);
    assert.equal(child.lineTotal, 45);
    assert.equal(est.addonsTotal, 70);
    assert.equal(est.totalPrice, 119);
  });

  suite.test('T2-F3-05', 'Non-integer and malformed child-seat quantities normalize cleanly to finite integers', async ({ server }) => {
    const { GoCleanCatalog } = await evalServedScript(server.baseUrl, '/js/catalog.js');
    const eFloat = GoCleanCatalog.calculateEstimate('refresh', 'small', [{ id: 'child-seat', quantity: 2.8 }]);
    assert.equal(eFloat.itemizedAddons[0].quantity, 2);
    assert.equal(eFloat.addonsTotal, 30);

    for (const badQty of ['abc', null, NaN]) {
      const est = GoCleanCatalog.calculateEstimate('refresh', 'small', [{ id: 'child-seat', quantity: badQty }]);
      assert.equal(est.itemizedAddons[0].quantity, 1);
      assert.equal(est.addonsTotal, 15);
      assert.equal(Number.isInteger(est.totalPrice), true);
    }
  });

  // =========================================================================
  // Feature F4: Availability & Luxembourg Slot Filtering (5 tests)
  // =========================================================================

  suite.test('T2-F4-01', 'Past dates return empty slots with reason="pastDate" and future nextAvailableDate', async ({ server }) => {
    const today = luxDateOffset(0);
    for (const pastDate of [luxDateOffset(-1), '2020-01-01']) {
      const res = await server.getSlots(pastDate);
      assert.equal(res.status, 200);
      assert.deepEqual(res.json.slots, []);
      assert.equal(res.json.reason, 'pastDate');
      assert.equal(res.json.unavailableReason, 'pastDate');
      assert.ok(res.json.nextAvailableDate >= today);
    }
  });

  suite.test('T2-F4-02', 'Invalid calendar dates return empty slots with reason="invalidDate"', async ({ server }) => {
    const badDates = ['2026-02-30', '2026-13-01', 'not-a-date', '2026/12/01', '01-12-2026'];
    for (const d of badDates) {
      const res = await server.getSlots(d);
      assert.equal(res.status, 200);
      assert.deepEqual(res.json.slots, []);
      assert.equal(res.json.reason, 'invalidDate');
      assert.equal(res.json.unavailableReason, 'invalidDate');
      assert.match(res.json.nextAvailableDate || '', /^\d{4}-\d{2}-\d{2}$/);
    }
  });

  suite.test('T2-F4-03', 'Dates beyond 90-day horizon (+91, +180) return reason="tooFarAhead"', async ({ server }) => {
    for (const offset of [91, 180]) {
      const res = await server.getSlots(luxDateOffset(offset));
      assert.equal(res.status, 200);
      assert.deepEqual(res.json.slots, []);
      assert.equal(res.json.reason, 'tooFarAhead');
      assert.equal(res.json.unavailableReason, 'tooFarAhead');
    }
  });

  suite.test('T2-F4-04', 'Same-day Europe/Luxembourg +2h lead buffer works independently of server OS TZ', async ({ server }) => {
    const today = luxDateOffset(0);
    const now = luxNow();
    const earliestStart = now.hour + now.minute / 60 + 2;

    const res = await server.getSlots(today);
    assert.equal(res.status, 200);
    for (const slot of res.json.slots) {
      const startHour = Number(slot.slice(0, 2));
      assert.ok(
        startHour >= earliestStart,
        `Slot ${slot} violates Luxembourg +2h lead buffer (earliest=${earliestStart})`
      );
    }
    if (earliestStart > 16) {
      assert.deepEqual(res.json.slots, []);
      assert.equal(res.json.reason, 'sameDayClosed');
      assert.ok(res.json.nextAvailableDate > today);
    }

    const nyServer = await startTestServer({
      adminPassword: 'ny-tz-secret',
      envOverrides: { TZ: 'America/New_York' },
    });
    try {
      const nyRes = await nyServer.getSlots(today);
      assert.equal(nyRes.status, 200);
      assert.deepEqual(nyRes.json.slots, res.json.slots);
      assert.equal(nyRes.json.reason, res.json.reason);
    } finally {
      await nyServer.stop();
    }
  });

  suite.test('T2-F4-05', 'Fully blocked date via blockedSlots + consecutive fullDay advances nextAvailableDate past both', async ({ server }) => {
    const d7 = luxDateOffset(7);
    const d8 = luxDateOffset(8);
    const d9 = luxDateOffset(9);

    const save = await server.adminRequest('POST', {
      action: 'saveAvailability',
      availability: {
        fullDays: [d8],
        blockedSlots: { [d7]: ALL_TIME_SLOTS },
        messages: {},
      },
    });
    assert.equal(save.status, 200);

    const res = await server.getSlots(d7);
    assert.equal(res.status, 200);
    assert.deepEqual(res.json.slots, []);
    assert.equal(res.json.reason, 'dayFull');
    assert.ok(res.json.nextAvailableDate >= d9, `Expected nextAvailableDate >= ${d9}, got ${res.json.nextAvailableDate}`);
  });

  // =========================================================================
  // Feature F5: Booking Submission, Validation, Conflicts & Notifications (6 tests)
  // =========================================================================

  suite.test('T2-F5-01', 'Missing or whitespace-only required booking fields return 400 and persist nothing', async ({ server }) => {
    const required = ['serviceId', 'vehicleCategoryId', 'date', 'time', 'name', 'phone', 'email', 'address'];
    const before = (await server.adminRequest('GET')).json.reservations.length;

    for (const field of required) {
      const missingPayload = makeBookingPayload({ date: luxDateOffset(35) });
      delete missingPayload[field];
      const r1 = await server.submitBooking(missingPayload);
      assert.equal(r1.status, 400, `Missing ${field} should return 400`);

      const blankPayload = makeBookingPayload({ date: luxDateOffset(35), [field]: '   ' });
      const r2 = await server.submitBooking(blankPayload);
      assert.equal(r2.status, 400, `Blank ${field} should return 400`);
    }

    const after = (await server.adminRequest('GET')).json.reservations.length;
    assert.equal(after, before);
  });

  suite.test('T2-F5-02', 'Invalid email, date, and arrival window formats return 400 without persisting', async ({ server }) => {
    const before = (await server.adminRequest('GET')).json.reservations.length;
    const invalidEmails = ['plainaddress', 'user@', '@domain.lu', 'a@b', 'user name@test.lu'];
    for (const email of invalidEmails) {
      const res = await server.submitBooking(makeBookingPayload({ email, date: luxDateOffset(36) }));
      assert.equal(res.status, 400, `Email "${email}" should be rejected`);
    }

    const badDate = await server.submitBooking(makeBookingPayload({ date: '2026-02-30' }));
    assert.equal(badDate.status, 400);

    for (const badSlot of ['08:00 - 11:00', '10:00 - 12:00']) {
      const res = await server.submitBooking(makeBookingPayload({ date: luxDateOffset(36), time: badSlot }));
      assert.equal(res.status, 400, `Slot "${badSlot}" should be rejected`);
    }

    const after = (await server.adminRequest('GET')).json.reservations.length;
    assert.equal(after, before);
  });

  suite.test('T2-F5-03', 'Honeypot fields (website / company) silently discard spam without booking or webhook', async ({ server, webhook }) => {
    const date = luxDateOffset(12);
    const time = '11:00 - 14:00';
    const beforeCount = (await server.adminRequest('GET')).json.reservations.length;
    webhook.clear();

    for (const honeypot of [{ website: 'https://bot.example' }, { company: 'Spam Corp' }]) {
      const res = await server.submitBooking(makeBookingPayload({ date, time, ...honeypot }));
      assert.equal(res.status, 200);
      assert.equal(res.json.booking, null);
      assert.equal(res.json.notificationSent, false);
    }

    assert.equal(webhook.events.length, 0, 'Webhook must not fire for honeypot submissions');
    const afterCount = (await server.adminRequest('GET')).json.reservations.length;
    assert.equal(afterCount, beforeCount);

    const slots = await server.getSlots(date);
    assert.equal(slots.json.slots.includes(time), true, 'Honeypot must not consume slot');
  });

  suite.test('T2-F5-04', 'Double-booking the same date and slot returns 409 without firing webhook', async ({ server, webhook }) => {
    const date = luxDateOffset(13);
    const time = '16:00 - 19:00';
    webhook.clear();

    const first = await server.submitBooking(makeBookingPayload({ date, time, name: 'Driver One' }));
    assert.equal(first.status, 200);
    assert.equal(webhook.events.length, 1);

    const second = await server.submitBooking(makeBookingPayload({
      date,
      time,
      name: 'Driver Two',
      email: 'two@example.lu',
    }));
    assert.equal(second.status, 409);
    assert.equal(webhook.events.length, 1, 'Webhook must not fire on 409 conflict');
  });

  suite.test('T2-F5-05', 'Non-car service fields and malformed JSON return 400 and keep server healthy', async ({ server }) => {
    for (const svc of ['Home & Office', 'Sofa & Upholstery', 'Garden & Outdoor']) {
      const res = await server.submitBooking(makeBookingPayload({ service: svc, date: luxDateOffset(37) }));
      assert.equal(res.status, 400, `Non-car service ${svc} must return 400`);
    }

    const badJson = await server.request('/api/bookings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      rawBody: '{bad-json',
    });
    assert.equal(badJson.status, 400);

    const health = await server.request('/healthz');
    assert.equal(health.status, 200);
  });

  suite.test('T2-F5-06', 'Direct POST /api/bookings on past, >90d, elapsed same-day, or admin-blocked dates returns 409', async ({ server }) => {
    const blockedDate = luxDateOffset(38);
    const saveRes = await server.adminRequest('POST', {
      action: 'saveAvailability',
      availability: { fullDays: [blockedDate], blockedSlots: {}, messages: {} },
    });
    assert.equal(saveRes.status, 200);

    for (const targetDate of [luxDateOffset(-1), luxDateOffset(91), blockedDate]) {
      const res = await server.submitBooking(makeBookingPayload({ date: targetDate }));
      assert.equal(res.status, 409, `Expected 409 for unavailable date ${targetDate}, got ${res.status}`);
    }

    const now = luxNow();
    if (now.hour + now.minute / 60 + 2 > 9) {
      const elapsedRes = await server.submitBooking(makeBookingPayload({
        date: luxDateOffset(0),
        time: '09:00 - 12:00',
      }));
      assert.equal(elapsedRes.status, 409, `Expected 409 for elapsed same-day slot 09:00 - 12:00, got ${elapsedRes.status}`);
    }
  });

  // =========================================================================
  // Feature F6: Admin Lifecycle & Results API (5 tests)
  // =========================================================================

  suite.test('T2-F6-01', 'Admin endpoints return 401 on missing, empty, or wrong passwords without leaking details', async ({ server }) => {
    const attempts = [undefined, '', 'wrong', 'tier2-admin-secrex', 'TIER2-ADMIN-SECRET'];
    for (const pw of attempts) {
      const getRes = await server.adminRequest('GET', undefined, pw);
      assert.equal(getRes.status, 401);
      assert.equal(getRes.text.includes('ADMIN_PASSWORD'), false);
      assert.equal(getRes.text.includes('env'), false);

      const postRes = await server.adminRequest('POST', { action: 'saveAvailability', availability: {} }, pw);
      assert.equal(postRes.status, 401);
    }
  });

  suite.test('T2-F6-02', 'Admin API returns 503 when ADMIN_PASSWORD is unset without leaking env setup instructions', async () => {
    const noAuthServer = await startTestServer({ adminPassword: '' });
    try {
      const res = await noAuthServer.adminRequest('GET', undefined, 'anything');
      assert.equal(res.status, 503);
      assert.equal(res.text.includes('ADMIN_PASSWORD'), false);
      assert.equal(res.text.includes('Netlify'), false);
    } finally {
      await noAuthServer.stop();
    }
  });

  suite.test('T2-F6-03', 'Admin POST rejects unknown actions, missing IDs, invalid statuses, and malformed JSON with 400', async ({ server }) => {
    const badPayloads = [
      { action: 'unknown' },
      { action: 'updateReservationStatus', id: '', status: 'confirmed' },
      { action: 'updateReservationStatus', id: 'id1', status: 'pending' },
      { action: 'deleteReservation', id: '' },
    ];
    for (const payload of badPayloads) {
      const res = await server.adminRequest('POST', payload);
      assert.equal(res.status, 400, `Expected 400 for ${JSON.stringify(payload)}, got ${res.status}`);
    }

    const badJson = await server.request('/api/admin', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Admin-Password': server.adminPassword,
      },
      rawBody: '{bad',
    });
    assert.equal(badJson.status, 400);
  });

  suite.test('T2-F6-04', 'XSS payloads in bookings/availability are safely handled and /admin.js escapes or uses textContent', async ({ server }) => {
    const date = luxDateOffset(40);
    const created = await server.submitBooking(makeBookingPayload({
      date,
      time: '09:00 - 12:00',
      name: '<img src=x onerror=alert(1)>',
      address: '<script>window.__xss=1</script>',
      notes: '"><svg onload=alert(2)>',
    }));
    assert.equal(created.status, 200);

    const saveRes = await server.adminRequest('POST', {
      action: 'saveAvailability',
      availability: {
        fullDays: [luxDateOffset(41)],
        blockedSlots: { [luxDateOffset(42)]: ['09:00 - 12:00'] },
        messages: {
          [luxDateOffset(41)]: '<b>Closed</b><script>1</script>',
          [luxDateOffset(42)]: '<img src=x onerror=alert(4)>',
        },
      },
    });
    assert.equal(saveRes.status, 200, 'Expected saveAvailability to return 200');

    const adminJsRes = await server.request('/admin.js');
    assert.equal(adminJsRes.status, 200);
    await verifyAdminXssSafety(server, adminJsRes.text);
  });

  suite.test('T2-F6-05', 'Admin frontend supports itemized add-ons & XL quote display with zero legacy pricing/categories', async ({ server }) => {
    const adminJsRes = await server.request('/admin.js');
    const adminHtmlRes = await server.request('/admin.html');
    assert.equal(adminJsRes.status, 200);
    assert.equal(adminHtmlRes.status, 200);

    const js = adminJsRes.text;
    assert.match(js, /addons/i, 'admin.js must render reservation add-ons');
    assert.match(js, /isQuoteOnly|requestType|quote|Price on request/i, 'admin.js must distinguish XL quote requests');

    for (const forbidden of FORBIDDEN_COPY) {
      assert.equal(js.includes(forbidden), false, `admin.js contains forbidden term "${forbidden}"`);
      assert.equal(adminHtmlRes.text.includes(forbidden), false, `admin.html contains forbidden term "${forbidden}"`);
    }
  });

  // =========================================================================
  // Feature F7: Frontend UI, 4-Step Booking Flow, Service Policy & i18n (5 tests)
  // =========================================================================

  suite.test('T2-F7-01', 'No dead-end non-car cards or sofa/patio testimonials; empty #testimonials is hidden', async ({ server }) => {
    const home = (await server.request('/')).text;
    const script = (await server.request('/script.js')).text;
    const i18n = (await server.request('/js/i18n.js')).text;

    for (const deadEnd of ['Home & Office', 'Sofa & Upholstery', 'Garden & Outdoor', 'living room sofa', 'garden patio', 'canapé', 'terrasse']) {
      assert.equal(new RegExp(deadEnd, 'i').test(home), false, `index.html contains "${deadEnd}"`);
      assert.equal(new RegExp(deadEnd, 'i').test(script), false, `script.js contains "${deadEnd}"`);
      assert.equal(new RegExp(deadEnd, 'i').test(i18n), false, `i18n.js contains "${deadEnd}"`);
    }

    const testimonials = extractElementSection(home, 'testimonials');
    if (testimonials) {
      const innerClean = stripTags(testimonials.innerHtml);
      const hasCards = /testimonial-card|review-card|blockquote/i.test(testimonials.innerHtml) && innerClean.length > 30;
      if (!hasCards) {
        assert.match(testimonials.openTag, /\bhidden\b/i, 'Empty #testimonials section must be hidden');
      }
    }
  });

  suite.test('T2-F7-02', 'All served frontend assets contain zero forbidden legacy copy, fake counts, or durations', async ({ server }) => {
    const paths = ['/', '/script.js', '/js/i18n.js', '/admin.js', '/privacy.html'];
    for (const p of paths) {
      const res = await server.request(p);
      assert.equal(res.status, 200, `Expected 200 for ${p}`);
      for (const term of FORBIDDEN_COPY) {
        assert.equal(res.text.includes(term), false, `${p} contains forbidden copy "${term}"`);
      }
      assert.equal(/satisfied\s*clients/i.test(res.text), false, `${p} contains fabricated satisfiedClients copy`);
      assert.equal(
        /(?:Duration|Durée|Dauer)\s*:\s*(?:3\s*(?:hours?|heures?|Stunden?)|60\s*min)/i.test(res.text),
        false,
        `${p} contains fabricated service duration copy`
      );
      if (p === '/') {
        assertNoSplitLargeSuv(res.text);
      }
    }
  });

  suite.test('T2-F7-03', 'EN/FR/DE dictionaries cover XL quote labels, add-ons, policy, and summary without raw keys', async ({ server }) => {
    const [homeRes, i18nEval] = await Promise.all([
      server.request('/'),
      evalServedScript(server.baseUrl, '/js/i18n.js'),
    ]);
    assert.equal(homeRes.status, 200);
    const { api: i18nApi, dict: translations } = discoverI18n(i18nEval);
    assert.ok(translations, 'Missing EN/FR/DE translation dictionary in /js/i18n.js');

    const enText = JSON.stringify(translations.en);
    const frText = JSON.stringify(translations.fr);
    const deText = JSON.stringify(translations.de);

    assert.match(enText, /Price on request/i);
    assert.match(frText, /Prix sur demande|Sur devis/i);
    assert.match(deText, /Preis auf Anfrage/i);

    assert.match(enText, /Enhance Your Detail/i);
    const enhanceKeys = findI18nKeysMatching(translations.en, /Enhance Your Detail/i);
    assert.ok(enhanceKeys.length > 0, 'Expected an EN i18n key for "Enhance Your Detail"');
    for (const k of enhanceKeys) {
      const enVal = lookupI18nValue(i18nApi, translations, 'en', k);
      const frVal = lookupI18nValue(i18nApi, translations, 'fr', k);
      const deVal = lookupI18nValue(i18nApi, translations, 'de', k);
      assert.ok(frVal, `Missing FR translation for "${k}"`);
      assert.ok(deVal, `Missing DE translation for "${k}"`);
      assert.notEqual(frVal.trim().toLowerCase(), enVal.trim().toLowerCase(), `FR "${k}" must not fall back to EN`);
      assert.notEqual(deVal.trim().toLowerCase(), enVal.trim().toLowerCase(), `DE "${k}" must not fall back to EN`);
    }

    const htmlKeys = extractDataI18nKeys(homeRes.text);
    assert.ok(htmlKeys.length > 20, 'Expected data-i18n keys in index.html');
    for (const key of htmlKeys) {
      for (const lang of ['en', 'fr', 'de']) {
        const val = lookupI18nValue(i18nApi, translations, lang, key);
        assert.ok(
          typeof val === 'string' && val.trim().length > 0 && val !== key,
          `Missing strict ${lang} translation for key "${key}"`
        );
      }
    }

    for (const [lang, dump] of [['en', enText], ['fr', frText], ['de', deText]]) {
      assert.equal(/\bundefined\b/.test(dump), false, `${lang} dictionary contains "undefined"`);
      assert.equal(/"null"/.test(dump), false, `${lang} dictionary contains "null"`);
    }
  });

  suite.test('T2-F7-04', 'Booking wizard script handles Step 4 Next hiding, catalog estimate delegation, child-seat qty, and XL quote CTA', async ({ server }) => {
    const [homeRes, scriptRes] = await Promise.all([
      server.request('/'),
      server.request('/script.js'),
    ]);
    assert.equal(homeRes.status, 200);
    assert.equal(scriptRes.status, 200);
    const js = scriptRes.text;

    assert.equal(/bookingPlacement\.replaceWith/.test(js), false, 'script.js must not perform DOM teleportation');
    assert.equal(/carPackagePrices|serviceDetails|cityCar|berlina/i.test(js), false, 'script.js must not retain legacy hardcoded pricing tables');
    assert.match(js, /GoCleanCatalog/, 'script.js must use GoCleanCatalog as single source of truth');
    assert.match(js, /\b(?:calculateEstimate|estimate)\s*\(/, 'script.js must delegate calculation to GoCleanCatalog.calculateEstimate/estimate');
    assert.match(js, /addons/i, 'script.js must handle optional add-ons selection');
    assert.match(js, /child[-_\s]?seat|childSeat/i, 'script.js must wire Child Seat Cleaning quantity');
    assert.match(
      js,
      /(?:\.hidden\s*=|setAttribute\(\s*['"]hidden['"]|toggleAttribute\(\s*['"]hidden['"])/,
      'script.js must hide Next button on Step 4 (.hidden =, setAttribute, or toggleAttribute)'
    );
    assert.match(js, /isQuoteOnly|quote/i, 'script.js must handle XL quote-only mode');
    assert.match(js, /\/api\/bookings/, 'script.js must submit to /api/bookings');
    assert.match(js, /\/api\/slots/, 'script.js must query /api/slots');

    await verifyScriptVmHarness(server, homeRes.text, js);
  });

  suite.test('T2-F7-05', 'All local href/src assets in index.html and privacy.html resolve to HTTP 200', async ({ server }) => {
    for (const pagePath of ['/', '/privacy.html']) {
      const page = await server.request(pagePath);
      assert.equal(page.status, 200, `Expected 200 for ${pagePath}`);
      const assets = extractLocalAssetUrls(page.text);
      assert.ok(assets.length > 0, `No local assets extracted from ${pagePath}`);
      for (const assetUrl of assets) {
        const res = await server.request(assetUrl);
        assert.equal(res.status, 200, `Asset ${assetUrl} referenced in ${pagePath} returned ${res.status}`);
      }
    }
  });

  return suite;
}

if (require.main === module) {
  runSuites([createTier2Suite()]).then((summary) => {
    process.exit(summary.ok ? 0 : 1);
  });
}

module.exports = { createTier2Suite };
