'use strict';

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
  plain,
  runSuites,
  startMockWebhookServer,
  startTestServer,
  stripTags,
} = require('./helpers');

function createTier1Suite() {
  const suite = defineSuite(1, 'Feature Coverage (F1-F7)');

  suite.beforeAll(async (ctx) => {
    ctx.webhook = await startMockWebhookServer();
    ctx.server = await startTestServer({
      adminPassword: 'tier1-admin-secret',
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

  suite.test('T1-F1-01', 'GET / serves valid GoClean Lux HTML document', async ({ server }) => {
    const res = await server.request('/');
    assert.equal(res.status, 200);
    assert.match(res.headers['content-type'] || '', /^text\/html/i);
    assert.match(res.text, /<!doctype html>/i);
    assert.match(res.text, /<title>[^<]*GoClean Lux[^<]*<\/title>/i);
    assert.ok(res.text.length > 500, 'Expected non-empty HTML page');
  });

  suite.test('T1-F1-02', 'GET /privacy.html, /robots.txt, /sitemap.xml return 200 with valid SEO/legal content', async ({ server }) => {
    const privacy = await server.request('/privacy.html');
    assert.equal(privacy.status, 200, 'Expected /privacy.html to return 200');
    assert.match(privacy.headers['content-type'] || '', /^text\/html/i);
    assert.match(privacy.text, /GoClean Lux/i);
    assert.match(privacy.text, /contact@goclean\.lu/i);

    const robots = await server.request('/robots.txt');
    assert.equal(robots.status, 200, 'Expected /robots.txt to return 200');
    assert.match(robots.headers['content-type'] || '', /^text\/plain/i);
    assert.match(robots.text, /User-agent:/i);
    assert.match(robots.text, /Sitemap:/i);
    assertRobotsAllowsIndexing(robots.text);

    const sitemap = await server.request('/sitemap.xml');
    assert.equal(sitemap.status, 200, 'Expected /sitemap.xml to return 200');
    assert.match(sitemap.headers['content-type'] || '', /(application|text)\/xml/i);
    assert.match(sitemap.text, /<urlset/i);
    assert.match(sitemap.text, /https:\/\/goclean\.lu\//i);
  });

  suite.test('T1-F1-03', 'GET and HEAD on all 3 package images return valid JPEG responses', async ({ server }) => {
    const packageImages = [
      '/img/packages/refresh.jpg',
      '/img/packages/revive.jpg',
      '/img/packages/complete.jpg',
    ];
    for (const imgPath of packageImages) {
      const getRes = await server.request(imgPath);
      assert.equal(getRes.status, 200, `GET ${imgPath} failed`);
      assert.match(getRes.headers['content-type'] || '', /^image\/jpeg/i);
      assert.ok(getRes.buffer.length > 1000, `${imgPath} too small (${getRes.buffer.length} bytes)`);
      assert.equal(getRes.buffer[0], 0xff, `${imgPath} missing JPEG SOI marker`);
      assert.equal(getRes.buffer[1], 0xd8, `${imgPath} missing JPEG SOI marker`);
      assert.equal(getRes.buffer[2], 0xff, `${imgPath} missing JPEG SOI marker`);

      const headRes = await server.request(imgPath, { method: 'HEAD' });
      assert.equal(headRes.status, 200, `HEAD ${imgPath} failed`);
      assert.match(headRes.headers['content-type'] || '', /^image\/jpeg/i);
      assert.equal(headRes.buffer.length, 0, `HEAD ${imgPath} must return empty body`);
    }
  });

  suite.test('T1-F1-04', 'GET /healthz returns 200 JSON health payload', async ({ server }) => {
    const res = await server.request('/healthz');
    assert.equal(res.status, 200);
    assert.match(res.headers['content-type'] || '', /^application\/json/i);
    assert.deepEqual(res.json, { ok: true, service: 'goclean-lux' });
  });

  suite.test('T1-F1-05', 'Core frontend CSS, JS, catalog, i18n, and admin assets return 200 with expected MIME types', async ({ server }) => {
    const assets = [
      { path: '/styles.css', mime: /^text\/css/i },
      { path: '/script.js', mime: /javascript/i },
      { path: '/js/catalog.js', mime: /javascript/i },
      { path: '/js/i18n.js', mime: /javascript/i },
      { path: '/admin.html', mime: /^text\/html/i },
      { path: '/admin.js', mime: /javascript/i },
      { path: '/admin.css', mime: /^text\/css/i },
    ];
    for (const asset of assets) {
      const res = await server.request(asset.path);
      assert.equal(res.status, 200, `Expected 200 for ${asset.path}, got ${res.status}`);
      assert.match(res.headers['content-type'] || '', asset.mime, `Unexpected MIME for ${asset.path}`);
      assert.ok(res.text.trim().length > 0, `Empty response for ${asset.path}`);
    }
  });

  suite.test('T1-F1-06', 'GET /img/og-image.jpg and /img/brand/* assets referenced by /index.html return 200', async ({ server }) => {
    const og = await server.request('/img/og-image.jpg');
    assert.equal(og.status, 200);
    assert.match(og.headers['content-type'] || '', /^image\/jpeg/i);
    assert.ok(og.buffer.length > 1000);

    const home = await server.request('/');
    assert.equal(home.status, 200);
    const localAssets = extractLocalAssetUrls(home.text).map((u) => u.split('?')[0]);
    const brandAssets = localAssets.filter((u) => u.startsWith('/img/brand/'));
    assert.ok(brandAssets.length > 0, 'Expected /index.html to reference /img/brand/ logo assets');

    for (const brandPath of brandAssets) {
      const img = await server.request(brandPath);
      assert.equal(img.status, 200, `Brand asset ${brandPath} failed`);
      assert.match(img.headers['content-type'] || '', /^image\/(png|jpeg|webp|svg\+xml)/i);
      assert.ok(img.buffer.length > 100, `Brand asset ${brandPath} is empty`);
    }
  });

  // =========================================================================
  // Feature F2: Vehicle Categories, Main Services & VAT Pricing (5 tests)
  // =========================================================================

  suite.test('T1-F2-01', 'Served /js/catalog.js exposes exactly 4 vehicle categories (Small, Medium, Large / SUV, XL)', async ({ server }) => {
    const { GoCleanCatalog } = await evalServedScript(server.baseUrl, '/js/catalog.js');
    assert.ok(GoCleanCatalog, 'GoCleanCatalog not exposed on window');
    assert.equal(GoCleanCatalog.VEHICLE_CATEGORIES.length, 4);
    assert.deepEqual(
      plain(GoCleanCatalog.VEHICLE_CATEGORIES.map((c) => c.id)),
      ['small', 'medium', 'large-suv', 'xl']
    );
    assert.deepEqual(
      plain(GoCleanCatalog.VEHICLE_CATEGORIES.map((c) => c.name)),
      ['Small', 'Medium', 'Large / SUV', 'XL']
    );
    const xl = GoCleanCatalog.VEHICLE_CATEGORIES.find((c) => c.id === 'xl');
    assert.equal(xl.isQuote, false);
    assert.equal(xl.quoteOnly, false);
  });

  suite.test('T1-F2-02', 'Served /js/catalog.js exposes 3 main services with GoClean Complete featured', async ({ server }) => {
    const { GoCleanCatalog } = await evalServedScript(server.baseUrl, '/js/catalog.js');
    assert.equal(GoCleanCatalog.SERVICES.length, 3);
    assert.deepEqual(
      plain(GoCleanCatalog.SERVICES.map((s) => s.id)),
      ['refresh', 'revive', 'complete']
    );
    assert.deepEqual(
      plain(GoCleanCatalog.SERVICES.map((s) => s.name)),
      ['GoClean Refresh', 'GoClean Revive', 'GoClean Complete']
    );
    assert.equal(GoCleanCatalog.SERVICES[0].description.en, 'Exterior cleaning.');
    assert.equal(GoCleanCatalog.SERVICES[1].description.en, 'Deep interior cleaning.');
    assert.equal(GoCleanCatalog.SERVICES[2].description.en, 'Complete deep interior and exterior cleaning.');
    assert.equal(GoCleanCatalog.FEATURED_SERVICE_ID, 'complete');
    assert.equal(GoCleanCatalog.SERVICES[2].featured, true);
  });

  suite.test('T1-F2-03', 'calculateEstimate computes exact VAT-inclusive EUR matrix across all 3x3 priced pairs', async ({ server }) => {
    const { GoCleanCatalog } = await evalServedScript(server.baseUrl, '/js/catalog.js');
    const expected = {
      refresh: { small: 49, medium: 64, 'large-suv': 74 },
      revive: { small: 69, medium: 89, 'large-suv': 109 },
      complete: { small: 99, medium: 119, 'large-suv': 139 },
    };

    for (const [serviceId, categoryMap] of Object.entries(expected)) {
      for (const [categoryId, price] of Object.entries(categoryMap)) {
        const est = GoCleanCatalog.calculateEstimate(serviceId, categoryId, []);
        assert.equal(est.valid, true, `${serviceId}/${categoryId} should be valid`);
        assert.equal(est.isQuoteOnly, false);
        assert.equal(est.currency, 'EUR');
        assert.equal(est.vatIncluded, true);
        assert.equal(est.mainServicePrice, price);
        assert.equal(est.addonsTotal, 0);
        assert.equal(est.totalPrice, price);
        assert.equal(est.displayEstimate, `€${price}`);
      }
    }
  });

  suite.test('T1-F2-04', 'calculateEstimate returns fixed €94 or price ranges (€119–€149, €169–€219) for XL across all 3 services', async ({ server }) => {
    const { GoCleanCatalog } = await evalServedScript(server.baseUrl, '/js/catalog.js');
    const estRefresh = GoCleanCatalog.calculateEstimate('refresh', 'xl', []);
    assert.equal(estRefresh.valid, true);
    assert.equal(estRefresh.isQuoteOnly, false);
    assert.equal(estRefresh.isPriceRange, false);
    assert.equal(estRefresh.mainServicePrice, 94);
    assert.equal(estRefresh.totalPrice, 94);
    assert.equal(estRefresh.displayEstimate, '€94');

    const estRevive = GoCleanCatalog.calculateEstimate('revive', 'xl', []);
    assert.equal(estRevive.valid, true);
    assert.equal(estRevive.isQuoteOnly, false);
    assert.equal(estRevive.isPriceRange, true);
    assert.deepEqual(plain(estRevive.mainServicePriceRange), { min: 119, max: 149 });
    assert.deepEqual(plain(estRevive.totalPriceRange), { min: 119, max: 149 });
    assert.equal(estRevive.displayEstimate, '€119–€149');

    const estComplete = GoCleanCatalog.calculateEstimate('complete', 'xl', []);
    assert.equal(estComplete.valid, true);
    assert.equal(estComplete.isQuoteOnly, false);
    assert.equal(estComplete.isPriceRange, true);
    assert.deepEqual(plain(estComplete.mainServicePriceRange), { min: 169, max: 219 });
    assert.deepEqual(plain(estComplete.totalPriceRange), { min: 169, max: 219 });
    assert.equal(estComplete.displayEstimate, '€169–€219');
  });

  suite.test('T1-F2-05', 'Catalog defines 3 Maintenance Club plans (Essential €69, Plus €89, Prestige €119) and no fabricated durations/metrics', async ({ server }) => {
    const { GoCleanCatalog } = await evalServedScript(server.baseUrl, '/js/catalog.js');
    assert.ok(Array.isArray(GoCleanCatalog.SUBSCRIPTIONS));
    assert.equal(GoCleanCatalog.SUBSCRIPTIONS.length, 3);
    assert.deepEqual(
      plain(GoCleanCatalog.SUBSCRIPTIONS.map((p) => ({ id: p.id, price: p.price }))),
      [
        { id: 'essential', price: 69 },
        { id: 'plus', price: 89 },
        { id: 'prestige', price: 119 },
      ]
    );

    for (const service of GoCleanCatalog.SERVICES) {
      assert.equal(service.duration, undefined, `${service.id} must not define duration`);
      assert.equal(service.durationHours, undefined, `${service.id} must not define durationHours`);
      assert.equal(service.minutes, undefined, `${service.id} must not define minutes`);
      assert.equal(service.estimatedTime, undefined, `${service.id} must not define estimatedTime`);
    }

    assert.equal(GoCleanCatalog.BUSINESS.satisfiedClients, undefined);
    assert.equal(GoCleanCatalog.BUSINESS.googleRating, undefined);
    assert.equal(GoCleanCatalog.BUSINESS.rcsl, undefined);
    assert.equal(GoCleanCatalog.BUSINESS.vatNumber, undefined);
  });

  // =========================================================================
  // Feature F3: Optional Add-ons ("Enhance Your Detail") (5 tests)
  // =========================================================================

  suite.test('T1-F3-01', 'Catalog defines exact 6 optional add-ons with EN/FR/DE labels and pricing models', async ({ server }) => {
    const { GoCleanCatalog } = await evalServedScript(server.baseUrl, '/js/catalog.js');
    assert.equal(GoCleanCatalog.ADDONS.length, 6);

    const expected = [
      { id: 'odour-treatment', price: 20, pricingType: 'flat', perSeat: false },
      { id: 'engine-bay', price: 30, pricingType: 'flat', perSeat: false },
      { id: 'deep-seat-extraction', price: 30, pricingType: 'flat', perSeat: false },
      { id: 'leather-treatment', price: 30, pricingType: 'flat', perSeat: false },
      { id: 'child-seat', price: 15, pricingType: 'per_unit', perSeat: true },
      { id: 'pet-hair', price: 25, pricingType: 'flat', perSeat: false },
    ];

    for (const spec of expected) {
      const addon = GoCleanCatalog.ADDONS.find((a) => a.id === spec.id);
      assert.ok(addon, `Missing addon ${spec.id}`);
      assert.equal(addon.price, spec.price);
      assert.equal(addon.pricingType, spec.pricingType);
      assert.equal(addon.perSeat, spec.perSeat);
      for (const locale of ['en', 'fr', 'de']) {
        assert.ok(addon.label && typeof addon.label[locale] === 'string' && addon.label[locale].trim(), `${spec.id} missing ${locale} label`);
        assert.ok(addon.description && typeof addon.description[locale] === 'string' && addon.description[locale].trim(), `${spec.id} missing ${locale} description`);
      }
    }

    const childSeat = GoCleanCatalog.ADDONS.find((a) => a.id === 'child-seat');
    assert.equal(childSeat.minQuantity, 1);
    assert.equal(childSeat.maxQuantity, 6);
  });

  suite.test('T1-F3-02', 'Add-ons are strictly optional and excluded unless explicitly selected', async ({ server }) => {
    const { GoCleanCatalog } = await evalServedScript(server.baseUrl, '/js/catalog.js');
    const inputs = [[], {}, null, undefined, [{ id: 'odour-treatment', selected: false }]];
    for (const input of inputs) {
      const est = GoCleanCatalog.calculateEstimate('complete', 'small', input);
      assert.equal(est.addonsTotal, 0);
      assert.deepEqual(plain(est.itemizedAddons), []);
      assert.equal(est.totalPrice, 99);
    }
  });

  suite.test('T1-F3-03', 'All 5 flat add-ons sum independently to €135 and itemize individually', async ({ server }) => {
    const { GoCleanCatalog } = await evalServedScript(server.baseUrl, '/js/catalog.js');
    const est = GoCleanCatalog.calculateEstimate('refresh', 'small', [
      'odour-treatment',
      'engine-bay',
      'deep-seat-extraction',
      'leather-treatment',
      'pet-hair',
    ]);
    assert.equal(est.mainServicePrice, 49);
    assert.equal(est.addonsTotal, 135);
    assert.equal(est.totalPrice, 184);
    assert.equal(est.itemizedAddons.length, 5);
    assert.deepEqual(
      plain(est.itemizedAddons.map((a) => [a.id, a.lineTotal])),
      [
        ['odour-treatment', 20],
        ['engine-bay', 30],
        ['deep-seat-extraction', 30],
        ['leather-treatment', 30],
        ['pet-hair', 25],
      ]
    );
  });

  suite.test('T1-F3-04', 'Child Seat Cleaning calculates €15 × selected seat quantity (1, 2, 3, 6)', async ({ server }) => {
    const { GoCleanCatalog } = await evalServedScript(server.baseUrl, '/js/catalog.js');
    for (const q of [1, 2, 3, 6]) {
      const est = GoCleanCatalog.calculateEstimate('revive', 'medium', [{ id: 'child-seat', quantity: q }]);
      assert.equal(est.addonsTotal, 15 * q);
      assert.equal(est.totalPrice, 89 + 15 * q);
      assert.equal(est.itemizedAddons.length, 1);
      assert.equal(est.itemizedAddons[0].quantity, q);
      assert.equal(est.itemizedAddons[0].unitPrice, 15);
      assert.equal(est.itemizedAddons[0].lineTotal, 15 * q);
    }
  });

  suite.test('T1-F3-05', 'XL vehicle with add-ons preserves itemized add-ons and shifts XL price range by addonsTotal', async ({ server }) => {
    const { GoCleanCatalog } = await evalServedScript(server.baseUrl, '/js/catalog.js');
    const est = GoCleanCatalog.calculateEstimate('complete', 'xl', [
      'pet-hair',
      { id: 'child-seat', quantity: 2 },
    ]);
    assert.equal(est.isQuoteOnly, false);
    assert.equal(est.isPriceRange, true);
    assert.equal(est.hasBasePriceAddons, true);
    assert.deepEqual(plain(est.mainServicePriceRange), { min: 169, max: 219 });
    assert.deepEqual(plain(est.totalPriceRange), { min: 224, max: 274 });
    assert.equal(est.displayEstimate, '€224–€274');
    assert.equal(est.addonsTotal, 55);
    assert.equal(est.itemizedAddons.length, 2);
  });

  // =========================================================================
  // Feature F4: Availability & Luxembourg Slot Filtering (/api/slots) (5 tests)
  // =========================================================================

  suite.test('T1-F4-01', 'GET /api/slots without date returns all 8 3-hour windows and nextAvailableDate', async ({ server }) => {
    const res = await server.getSlots();
    assert.equal(res.status, 200);
    assert.deepEqual(res.json.slots, ALL_TIME_SLOTS);
    assert.equal(res.json.reason, null);
    assert.match(res.json.nextAvailableDate || '', /^\d{4}-\d{2}-\d{2}$/);
  });

  suite.test('T1-F4-02', 'GET /api/slots for open future date returns all 8 windows with null unavailableReason', async ({ server }) => {
    const date = luxDateOffset(3);
    const res = await server.getSlots(date);
    assert.equal(res.status, 200);
    assert.deepEqual(res.json.slots, ALL_TIME_SLOTS);
    assert.equal(res.json.message, '');
    assert.equal(res.json.reason, null);
    assert.equal(res.json.unavailableReason, null);
    assert.equal(res.json.nextAvailableDate, date);
  });

  suite.test('T1-F4-03', 'GET /api/slots at +90 days inclusive horizon returns all 8 open windows', async ({ server }) => {
    const date = luxDateOffset(90);
    const res = await server.getSlots(date);
    assert.equal(res.status, 200);
    assert.deepEqual(res.json.slots, ALL_TIME_SLOTS);
    assert.equal(res.json.reason, null);
  });

  suite.test('T1-F4-04', 'Booking a slot removes only that window from GET /api/slots', async ({ server }) => {
    const date = luxDateOffset(4);
    const bookingRes = await server.submitBooking(makeBookingPayload({
      date,
      time: '11:00 - 14:00',
    }));
    assert.equal(bookingRes.status, 200);

    const slotsRes = await server.getSlots(date);
    assert.equal(slotsRes.status, 200);
    assert.equal(slotsRes.json.slots.length, 7);
    assert.equal(slotsRes.json.slots.includes('11:00 - 14:00'), false);
    assert.equal(slotsRes.json.slots.includes('09:00 - 12:00'), true);
    assert.equal(slotsRes.json.slots.includes('14:00 - 17:00'), true);
  });

  suite.test('T1-F4-05', 'Admin fullDays block closes date with custom message and advances nextAvailableDate', async ({ server }) => {
    const closedDate = luxDateOffset(5);
    const adminRes = await server.adminRequest('POST', {
      action: 'saveAvailability',
      availability: {
        fullDays: [closedDate],
        blockedSlots: {},
        messages: { [closedDate]: 'Closed for holiday' },
      },
    });
    assert.equal(adminRes.status, 200);

    const slotsRes = await server.getSlots(closedDate);
    assert.equal(slotsRes.status, 200);
    assert.deepEqual(slotsRes.json.slots, []);
    assert.equal(slotsRes.json.message, 'Closed for holiday');
    assert.equal(slotsRes.json.reason, 'dayFull');
    assert.ok(slotsRes.json.nextAvailableDate && slotsRes.json.nextAvailableDate !== closedDate);
  });

  // =========================================================================
  // Feature F5: Booking Submission, Validation, Conflicts & Notifications (5 tests)
  // =========================================================================

  suite.test('T1-F5-01', 'POST /api/bookings persists standard booking with itemized add-ons and VAT total', async ({ server }) => {
    const date = luxDateOffset(10);
    const res = await server.submitBooking({
      serviceId: 'complete',
      vehicleCategoryId: 'medium',
      addons: ['odour-treatment', { id: 'child-seat', quantity: 2 }],
      date,
      time: '09:00 - 12:00',
      name: 'Claire Weber',
      phone: '+352 621 000 111',
      email: 'claire@example.lu',
      address: '12 Rue Notre-Dame, Luxembourg',
      notes: 'Park level -1',
      language: 'en',
    });

    assert.equal(res.status, 200);
    const b = res.json.booking;
    assert.ok(b && b.id);
    assert.equal(b.requestType, 'booking');
    assert.equal(b.isQuoteOnly, false);
    assert.equal(b.mainServicePrice, 119);
    assert.equal(b.addonsTotal, 50);
    assert.equal(b.totalPrice, 169);
    assert.equal(b.estimate, '€169');
    assert.equal(b.vatIncluded, true);
    assert.equal(b.currency, 'EUR');
    assert.equal(b.addons.length, 2);

    const admin = await server.adminRequest('GET');
    assert.equal(admin.status, 200);
    assert.ok(admin.json.reservations.some((r) => r.id === b.id));
  });

  suite.test('T1-F5-02', 'POST /api/bookings ignores tampered client price fields and recomputes server-side', async ({ server }) => {
    const res = await server.submitBooking(makeBookingPayload({
      serviceId: 'refresh',
      vehicleCategoryId: 'large-suv',
      addons: ['pet-hair'],
      date: luxDateOffset(10),
      time: '12:00 - 15:00',
      mainServicePrice: 1,
      basePrice: 1,
      addonsTotal: 0,
      totalPrice: 1,
      estimate: '€1',
      isQuoteOnly: true,
    }));

    assert.equal(res.status, 200);
    const b = res.json.booking;
    assert.equal(b.mainServicePrice, 74);
    assert.equal(b.addonsTotal, 25);
    assert.equal(b.totalPrice, 99);
    assert.equal(b.estimate, '€99');
    assert.equal(b.isQuoteOnly, false);
    assert.equal(b.requestType, 'booking');
  });

  suite.test('T1-F5-03', 'POST /api/bookings handles XL price range without inventing a midpoint and POST /api/subscriptions handles Maintenance Club enquiry', async ({ server }) => {
    const res = await server.submitBooking(makeBookingPayload({
      serviceId: 'revive',
      vehicleCategoryId: 'xl',
      addons: ['leather-treatment'],
      date: luxDateOffset(10),
      time: '13:00 - 16:00',
    }));

    assert.equal(res.status, 200);
    const b = res.json.booking;
    assert.equal(b.requestType, 'booking');
    assert.equal(b.isQuoteOnly, false);
    assert.equal(b.isPriceRange, true);
    assert.deepEqual(b.mainServicePriceRange, { min: 119, max: 149 });
    assert.deepEqual(b.totalPriceRange, { min: 149, max: 179 });
    assert.equal(b.addonsTotal, 30);
    assert.equal(b.estimate, '€149–€179');

    const subRes = await server.request('/api/subscriptions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        planId: 'prestige',
        vehicleModel: 'BMW 3 Series',
        vehicleCategoryId: 'large-suv',
        name: 'Laurent Lux',
        phone: '+352 621 000 333',
        email: 'laurent@example.lu',
        location: 'Limpertsberg, Luxembourg',
      }),
    });
    assert.equal(subRes.status, 200);
    assert.equal(subRes.json.subscription.requestType, 'subscription');
    assert.equal(subRes.json.subscription.baseMonthlyPrice, 119);
    assert.equal(subRes.json.subscription.requiresCustomQuote, true);
    assert.equal(subRes.json.subscription.estimate, 'Contact us for a quote');
  });

  suite.test('T1-F5-04', 'Cancelling a reservation in admin releases the slot for a subsequent booking', async ({ server }) => {
    const date = luxDateOffset(11);
    const time = '14:00 - 17:00';

    const first = await server.submitBooking(makeBookingPayload({ date, time, name: 'First Driver' }));
    assert.equal(first.status, 200);

    const cancel = await server.adminRequest('POST', {
      action: 'updateReservationStatus',
      id: first.json.booking.id,
      status: 'cancelled',
    });
    assert.equal(cancel.status, 200);

    const slotsAfterCancel = await server.getSlots(date);
    assert.equal(slotsAfterCancel.status, 200);
    assert.equal(slotsAfterCancel.json.slots.includes(time), true, 'Cancelled slot should reopen');

    const second = await server.submitBooking(makeBookingPayload({ date, time, name: 'Second Driver' }));
    assert.equal(second.status, 200);
  });

  suite.test('T1-F5-05', 'Booking webhook delivers itemized add-ons, requestType, and zero fabricated durations', async ({ server, webhook }) => {
    webhook.clear();

    const stdRes = await server.submitBooking(makeBookingPayload({
      serviceId: 'complete',
      vehicleCategoryId: 'small',
      addons: ['deep-seat-extraction', { id: 'child-seat', quantity: 2 }],
      date: luxDateOffset(12),
      time: '09:00 - 12:00',
    }));
    assert.equal(stdRes.status, 200);
    assert.equal(stdRes.json.notificationSent, true);
    assert.equal(stdRes.json.notifications.webhook.sent, true);

    const xlRes = await server.submitBooking(makeBookingPayload({
      serviceId: 'refresh',
      vehicleCategoryId: 'xl',
      addons: ['engine-bay'],
      date: luxDateOffset(12),
      time: '10:00 - 13:00',
    }));
    assert.equal(xlRes.status, 200);
    assert.equal(xlRes.json.notificationSent, true);
    assert.equal(xlRes.json.notifications.webhook.sent, true);

    assert.equal(webhook.events.length, 2);
    const [ev1, ev2] = webhook.events;

    assert.equal(ev1.json.event, 'booking.created');
    assert.equal(ev1.json.booking.requestType, 'booking');
    assert.equal(ev1.json.booking.estimate, '€159');
    assert.equal(ev1.json.booking.addons.length, 2);
    assert.equal(ev1.json.booking.duration, undefined);

    assert.equal(ev2.json.event, 'booking.created');
    assert.equal(ev2.json.booking.requestType, 'booking');
    assert.equal(ev2.json.booking.estimate, '€124');
    assert.equal(ev2.json.booking.addons.length, 1);
    assert.equal(ev2.json.booking.duration, undefined);
  });

  // =========================================================================
  // Feature F6: Admin Lifecycle & Results API (/api/admin, /api/results) (5 tests)
  // =========================================================================

  suite.test('T1-F6-01', 'GET /api/admin returns availability, reservations, and 8 timeSlots when authenticated', async ({ server }) => {
    const res = await server.adminRequest('GET');
    assert.equal(res.status, 200);
    assert.ok(res.json.availability);
    assert.ok(Array.isArray(res.json.availability.fullDays));
    assert.equal(typeof res.json.availability.blockedSlots, 'object');
    assert.equal(typeof res.json.availability.messages, 'object');
    assert.ok(Array.isArray(res.json.reservations));
    assert.deepEqual(res.json.timeSlots, ALL_TIME_SLOTS);
  });

  suite.test('T1-F6-02', 'POST /api/admin saveAvailability persists fullDays, blockedSlots, and custom messages', async ({ server }) => {
    const dFull = luxDateOffset(20);
    const dPartial = luxDateOffset(21);

    const save = await server.adminRequest('POST', {
      action: 'saveAvailability',
      availability: {
        fullDays: [dFull],
        blockedSlots: { [dPartial]: ['09:00 - 12:00', '16:00 - 19:00'] },
        messages: { [dFull]: 'Private event' },
      },
    });
    assert.equal(save.status, 200);

    const adminGet = await server.adminRequest('GET');
    assert.equal(adminGet.status, 200);
    assert.equal(adminGet.json.availability.fullDays.includes(dFull), true);
    assert.deepEqual(adminGet.json.availability.blockedSlots[dPartial], ['09:00 - 12:00', '16:00 - 19:00']);
    assert.equal(adminGet.json.availability.messages[dFull], 'Private event');

    const fullSlots = await server.getSlots(dFull);
    assert.deepEqual(fullSlots.json.slots, []);
    assert.equal(fullSlots.json.message, 'Private event');

    const partialSlots = await server.getSlots(dPartial);
    assert.equal(partialSlots.json.slots.includes('09:00 - 12:00'), false);
    assert.equal(partialSlots.json.slots.includes('16:00 - 19:00'), false);
    assert.equal(partialSlots.json.slots.includes('10:00 - 13:00'), true);
  });

  suite.test('T1-F6-03', 'Admin reservation status lifecycle transitions new -> confirmed -> done -> cancelled', async ({ server }) => {
    const date = luxDateOffset(22);
    const time = '15:00 - 18:00';
    const created = await server.submitBooking(makeBookingPayload({ date, time }));
    assert.equal(created.status, 200);
    assert.equal(created.json.booking.status, 'new');
    const id = created.json.booking.id;

    for (const nextStatus of ['confirmed', 'done', 'cancelled']) {
      const upd = await server.adminRequest('POST', {
        action: 'updateReservationStatus',
        id,
        status: nextStatus,
      });
      assert.equal(upd.status, 200);
      const found = upd.json.reservations.find((r) => r.id === id);
      assert.ok(found);
      assert.equal(found.status, nextStatus);
      assert.ok(found.updatedAt);
    }

    const reopened = await server.getSlots(date);
    assert.equal(reopened.json.slots.includes(time), true);
  });

  suite.test('T1-F6-04', 'Admin deleteReservation removes target booking while preserving others', async ({ server }) => {
    const date = luxDateOffset(23);
    const a = await server.submitBooking(makeBookingPayload({ date, time: '09:00 - 12:00', name: 'Booking A' }));
    const b = await server.submitBooking(makeBookingPayload({ date, time: '10:00 - 13:00', name: 'Booking B' }));
    assert.equal(a.status, 200);
    assert.equal(b.status, 200);

    const del = await server.adminRequest('POST', {
      action: 'deleteReservation',
      id: a.json.booking.id,
    });
    assert.equal(del.status, 200);
    assert.equal(del.json.reservations.some((r) => r.id === a.json.booking.id), false);
    assert.equal(del.json.reservations.some((r) => r.id === b.json.booking.id), true);

    const verify = await server.adminRequest('GET');
    assert.equal(verify.json.reservations.some((r) => r.id === a.json.booking.id), false);
    assert.equal(verify.json.reservations.some((r) => r.id === b.json.booking.id), true);
  });

  suite.test('T1-F6-05', 'GET /api/results returns 8 .jpg before/after pairs and all 16 images return valid JPEGs', async ({ server }) => {
    const res = await server.request('/api/results');
    assert.equal(res.status, 200);
    const pairs = res.json.pairs;
    assert.ok(Array.isArray(pairs));
    assert.equal(pairs.length, 8);
    assert.deepEqual(
      pairs.map((p) => p.order),
      [1, 3, 4, 5, 6, 8, 12, 14]
    );

    for (const pair of pairs) {
      assert.match(pair.before, /^\/img\/work\/before\d+\.jpg$/);
      assert.match(pair.after, /^\/img\/work\/after\d+\.jpg$/);
      for (const imgUrl of [pair.before, pair.after]) {
        const img = await server.request(imgUrl);
        assert.equal(img.status, 200, `Missing result image ${imgUrl}`);
        assert.match(img.headers['content-type'] || '', /^image\/jpeg/i);
        assert.equal(img.buffer[0], 0xff);
        assert.equal(img.buffer[1], 0xd8);
      }
    }
  });

  // =========================================================================
  // Feature F7: Frontend UI, 4-Step Booking Flow, Service Policy & EN/FR/DE i18n (5 tests)
  // =========================================================================

  suite.test('T1-F7-01', 'Served index.html includes slogan, required sections, hidden #subscriptions, and no .package-meter', async ({ server }) => {
    const home = await server.request('/');
    assert.equal(home.status, 200);
    const html = home.text;

    assert.match(html, /Home\.\s*Office\.\s*Anywhere\.\s*We Come to You\./i);
    for (const sectionId of ['home', 'results', 'services', 'addons', 'how', 'policy', 'testimonials', 'contact']) {
      assert.ok(
        new RegExp(`id=["']${sectionId}["']`, 'i').test(html),
        `Missing section #${sectionId} in index.html`
      );
    }
    assert.match(html, /Enhance Your Detail/i);
    assert.equal(/class=["'][^"']*package-meter/i.test(html), false, 'Hero must not include .package-meter');

    const subs = extractElementSection(html, 'subscriptions');
    assert.ok(subs, 'Missing #subscriptions section in index.html');
    assert.equal(/\bhidden\b/i.test(subs.openTag), false, '#subscriptions must be visible as The Maintenance Club');
    assert.match(subs.outerHtml, /The Maintenance Club/i);
    assert.match(subs.outerHtml, /Essential/i);
    assert.match(subs.outerHtml, /Plus/i);
    assert.match(subs.outerHtml, /Prestige/i);
  });

  suite.test('T1-F7-02', 'Service Policy (#policy) and EN/FR/DE translations cover all 7 R5 clauses', async ({ server }) => {
    const home = await server.request('/');
    const policySection = extractElementSection(home.text, 'policy');
    assert.ok(policySection, 'Missing #policy section in index.html');
    const policyText = stripTags(policySection.outerHtml);

    const i18nEval = await evalServedScript(server.baseUrl, '/js/i18n.js');
    const { dict } = discoverI18n(i18nEval);
    assert.ok(dict, 'Expected /js/i18n.js to expose EN/FR/DE translation dictionary');
    assertR5PolicyClauses(policyText, dict);
  });

  suite.test('T1-F7-03', '4-step booking flow (#contact) includes 3 services, 4 categories, 6 add-ons, and separated summary', async ({ server }) => {
    const [home, scriptRes, i18nRes] = await Promise.all([
      server.request('/'),
      server.request('/script.js'),
      server.request('/js/i18n.js'),
    ]);
    assert.equal(home.status, 200);
    assert.equal(scriptRes.status, 200);
    const html = home.text;
    const js = scriptRes.text;

    for (const step of [1, 2, 3, 4]) {
      assert.ok(
        new RegExp(`data-(?:booking-)?step=["']${step}["']`, 'i').test(html),
        `Missing booking step ${step} (data-booking-step="${step}" or data-step="${step}")`
      );
    }

    const services = extractElementSection(html, 'services');
    const addons = extractElementSection(html, 'addons');
    const contact = extractElementSection(html, 'contact');
    assert.ok(services, 'Missing #services section');
    assert.ok(addons, 'Missing #addons section');
    assert.ok(contact, 'Missing #contact booking section');

    const servicesAndJs = `${stripTags(services.outerHtml)}\n${js}`;
    for (const svcName of ['GoClean Refresh', 'GoClean Revive', 'GoClean Complete']) {
      assert.ok(new RegExp(svcName, 'i').test(servicesAndJs), `Missing service "${svcName}" in #services / script.js`);
    }

    const addonsAndJs = `${stripTags(addons.outerHtml)}\n${addons.outerHtml}\n${js}`;
    for (const addonName of [
      'Odour Treatment',
      'Engine Bay Cleaning',
      'Deep Seat Extraction',
      'Leather Treatment',
      'Child Seat Cleaning',
      'Pet Hair Removal',
    ]) {
      assert.ok(new RegExp(addonName, 'i').test(addonsAndJs), `Missing add-on "${addonName}" in #addons / script.js`);
    }
    assert.match(addonsAndJs, /30/);
    assert.match(addonsAndJs, /15/);

    const contactText = stripTags(contact.outerHtml);
    const contactAndJs = `${contactText}\n${contact.outerHtml}\n${js}\n${i18nRes.text || ''}`;

    for (const svcOrCat of ['GoClean Refresh', 'GoClean Revive', 'GoClean Complete', 'Small', 'Medium', 'Large / SUV', 'XL']) {
      assert.ok(
        new RegExp(svcOrCat.replace('/', '\\/'), 'i').test(`${contactText}\n${js}\n${servicesAndJs}`),
        `Missing "${svcOrCat}" across booking flow / services`
      );
    }
    assert.match(contactAndJs, /child[-_\s]?seat|childSeat/i, 'Booking flow must support Child Seat Cleaning quantity control');
    assert.match(contactAndJs, /(?:min=["']?1|max=["']?6|maxQuantity|1\s*[–-]\s*6|child-seat-inc)/i, 'Booking flow must support 1-6 child-seat quantity control');

    assertNoSplitLargeSuv(html);
    assert.match(contactText, /Main service/i);
    assert.match(contactText, /Vehicle category/i);
    assert.match(contactText, /Optional\s+(?:additional\s+)?(?:services|add-ons)/i);
    assert.match(contactText, /Date/i);
    assert.match(contactText, /Arrival/i);
    assert.match(contactText, /Estimated total/i);
    assert.match(contactAndJs, /Price on request/i);
    assert.match(
      contact.outerHtml,
      /(?:name|id)=["'][^"']*(?:website|company|honeypot)[^"']*["']/i,
      'Booking form must include honeypot input'
    );
    assert.match(html, /src=["'][^"']*js\/catalog\.js/i, 'index.html must load js/catalog.js');
    assert.match(html, /src=["'][^"']*js\/i18n\.js/i, 'index.html must load js/i18n.js');
  });

  suite.test('T1-F7-04', 'Served /js/i18n.js supports EN/FR/DE toggles, exact slogans, and covers all index.html data-i18n keys', async ({ server }) => {
    const home = await server.request('/');
    const html = home.text;
    for (const lang of ['en', 'fr', 'de']) {
      assert.ok(
        new RegExp(`data-lang=["']${lang}["']`, 'i').test(html),
        `Missing language toggle button [data-lang="${lang}"]`
      );
    }

    const evalRes = await evalServedScript(server.baseUrl, '/js/i18n.js');
    const { api: i18nApi, dict: translations } = discoverI18n(evalRes);
    assert.ok(translations, 'Expected /js/i18n.js to expose EN/FR/DE translation dictionary');

    for (const lang of ['en', 'fr', 'de']) {
      assert.ok(translations[lang] && typeof translations[lang] === 'object', `Missing ${lang} dictionary in i18n.js`);
    }

    const enDump = JSON.stringify(translations.en);
    const frDump = JSON.stringify(translations.fr);
    const deDump = JSON.stringify(translations.de);
    assert.match(enDump, /Home\. Office\. Anywhere\. We Come to You\./);
    assert.match(frDump, /Domicile\. Bureau\. Partout\. Nous venons à vous\./);
    assert.match(deDump, /Zuhause\. Büro\. Überall\. Wir kommen zu Ihnen\./);

    const keys = extractDataI18nKeys(html);
    assert.ok(keys.length > 20, 'Expected data-i18n keys in index.html');
    for (const key of keys) {
      for (const lang of ['en', 'fr', 'de']) {
        const val = lookupI18nValue(i18nApi, translations, lang, key);
        assert.ok(
          typeof val === 'string' && val.trim().length > 0 && val !== key,
          `Missing ${lang} translation for key "${key}"`
        );
      }
    }
  });

  suite.test('T1-F7-05', 'Served styles.css enforces [hidden], opaque mobile nav/wizard bar, scroll-margin-top, and nowrap 24h', async ({ server }) => {
    const [homeRes, cssRes] = await Promise.all([
      server.request('/'),
      server.request('/styles.css'),
    ]);
    assert.equal(homeRes.status, 200);
    assert.equal(cssRes.status, 200);

    assertScopedCssContracts(homeRes.text, cssRes.text);

    for (const forbidden of FORBIDDEN_COPY) {
      assert.equal(
        homeRes.text.includes(forbidden),
        false,
        `index.html still contains forbidden copy: ${forbidden}`
      );
    }
  });

  return suite;
}

if (require.main === module) {
  runSuites([createTier1Suite()]).then((summary) => {
    process.exit(summary.ok ? 0 : 1);
  });
}

module.exports = { createTier1Suite };
