const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');

// Isolate storage in a temporary directory — never touch .netlify-local-data/
const tempDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'goclean-test-'));
process.env.LOCAL_DATA_DIR = tempDataDir;

// Prevent .env notification credentials from making real network/SMTP calls during tests
for (const key of [
  'RESEND_API_KEY',
  'SMTP_HOST',
  'SMTP_USER',
  'SMTP_PASS',
  'TELEGRAM_BOT_TOKEN',
  'TELEGRAM_CHAT_ID',
  'WHATSAPP_ACCESS_TOKEN',
  'WHATSAPP_PHONE_NUMBER_ID',
  'WHATSAPP_RECIPIENT',
  'BOOKING_WEBHOOK_URL',
]) {
  process.env[key] = '';
}

const catalog = require('../public/js/catalog');
const availabilityLib = require('../lib/availability');
const reservationsLib = require('../lib/reservations');
const notificationsLib = require('../lib/notifications');
const slotsFn = require('../netlify/functions/slots');
const bookingsFn = require('../netlify/functions/bookings');
const subscriptionsFn = require('../netlify/functions/subscriptions');
const resultsFn = require('../netlify/functions/results');
const adminFn = require('../netlify/functions/admin');
const { createServer } = require('../server');

function cleanupTempDir() {
  fs.rmSync(tempDataDir, { recursive: true, force: true });
}

function httpRequest(baseUrl, method, urlPath, headers = {}, body = null) {
  return new Promise((resolve, reject) => {
    const target = new URL(urlPath, baseUrl);
    const req = http.request(
      {
        hostname: target.hostname,
        port: target.port,
        path: target.pathname + target.search,
        method,
        headers,
      },
      (res) => {
        let data = '';
        res.on('data', (chunk) => {
          data += chunk;
        });
        res.on('end', () => {
          resolve({ statusCode: res.statusCode, headers: res.headers, body: data });
        });
      }
    );
    req.on('error', reject);
    if (body !== null) {
      req.write(typeof body === 'string' ? body : JSON.stringify(body));
    }
    req.end();
  });
}

async function runTests() {
  const now = availabilityLib.luxembourgNow();
  const futureDate1 = availabilityLib.addDays(now.date, 5);
  const futureDate2 = availabilityLib.addDays(now.date, 6);
  const futureDate3 = availabilityLib.addDays(now.date, 10);
  const pastDate = availabilityLib.addDays(now.date, -1);
  const tooFarDate = availabilityLib.addDays(now.date, 91);

  // 1. Catalog structure & 3x4 pricing matrix + 3 Maintenance Club plans
  assert.equal(catalog.VEHICLE_CATEGORIES.length, 4, 'Must define exactly 4 vehicle categories');
  assert.equal(catalog.SERVICES.length, 3, 'Must define exactly 3 main services');
  assert.equal(catalog.ADDONS.length, 6, 'Must define exactly 6 optional add-ons');
  assert.equal(catalog.SUBSCRIPTIONS.length, 3, 'Must define 3 Maintenance Club subscription plans');
  assert.deepEqual(
    catalog.SUBSCRIPTIONS.map((p) => ({ id: p.id, price: p.price, isPremium: p.isPremium })),
    [
      { id: 'essential', price: 69, isPremium: false },
      { id: 'plus', price: 89, isPremium: false },
      { id: 'prestige', price: 119, isPremium: true },
    ]
  );
  assert.equal(catalog.FEATURED_SERVICE_ID, 'complete');
  assert.equal(catalog.BUSINESS.googleReviewsUrl, '');
  assert.deepEqual(
    Object.keys(catalog.BUSINESS).sort(),
    ['email', 'googleReviewsUrl', 'instagramUrl', 'name', 'phoneDisplay', 'phoneE164', 'serviceArea', 'siteUrl', 'slogan', 'whatsappNumber'],
    'BUSINESS must contain only verified keys'
  );

  // No legacy categories or prices
  assert.deepEqual(
    catalog.VEHICLE_CATEGORIES.map((c) => c.id),
    ['small', 'medium', 'large-suv', 'xl']
  );
  assert.equal(catalog.findVehicleCategory('suv'), null, 'Separate suv category must not exist');
  assert.equal(catalog.findVehicleCategory(['berl', 'ina'].join('')), null, 'Legacy category alias must not exist');
  for (const variant of ['large-suv', 'large_suv', 'largeSuv', 'Large / SUV']) {
    assert.equal(catalog.findVehicleCategory(variant)?.id, 'large-suv', `Variant ${variant} must resolve to large-suv`);
  }

  const expectedMatrix = {
    refresh: { small: 49, medium: 64, 'large-suv': 74, xl: 94 },
    revive: { small: 69, medium: 89, 'large-suv': 109, xl: { min: 119, max: 149 } },
    complete: { small: 99, medium: 119, 'large-suv': 139, xl: { min: 169, max: 219 } },
  };

  for (const [serviceId, categoryPrices] of Object.entries(expectedMatrix)) {
    const service = catalog.getService(serviceId);
    assert.ok(service, `Service ${serviceId} must exist`);
    assert.equal('minutes' in service, false, `Service ${serviceId} must not fabricate durations`);

    for (const [categoryId, expectedPrice] of Object.entries(categoryPrices)) {
      const est = catalog.calculateEstimate(serviceId, categoryId, []);
      assert.equal(est.valid, true);
      assert.equal(est.isQuoteOnly, false);
      if (typeof expectedPrice === 'object' && expectedPrice !== null) {
        assert.equal(est.isPriceRange, true);
        assert.deepEqual(est.mainServicePriceRange, expectedPrice);
        assert.deepEqual(est.totalPriceRange, expectedPrice);
        assert.equal(est.displayEstimate, `€${expectedPrice.min}–€${expectedPrice.max}`);
      } else {
        assert.equal(est.isPriceRange, false);
        assert.equal(est.mainServicePrice, expectedPrice);
        assert.equal(est.totalPrice, expectedPrice);
        assert.equal(est.displayEstimate, `€${expectedPrice}`);
      }
    }
  }

  // 2. All 6 add-ons, child-seat 1..6 math, and deep-seat-extraction flat €30
  const flatAddonsExpected = {
    'odour-treatment': 20,
    'engine-bay': 30,
    'deep-seat-extraction': 30,
    'leather-treatment': 30,
    'pet-hair': 25,
  };
  for (const [addonId, price] of Object.entries(flatAddonsExpected)) {
    const est = catalog.calculateEstimate({
      serviceId: 'refresh',
      categoryId: 'small',
      addons: [{ id: addonId.replace(/-/g, '_'), quantity: 5 }],
    });
    assert.equal(est.itemizedAddons.length, 1);
    assert.equal(est.itemizedAddons[0].id, addonId);
    assert.equal(est.itemizedAddons[0].quantity, 1, `Flat add-on ${addonId} must ignore extra quantity`);
    assert.equal(est.addonsTotal, price);
    assert.equal(est.totalPrice, 49 + price);
  }

  for (let seats = 1; seats <= 6; seats += 1) {
    const est = catalog.calculateEstimate('revive', 'medium', [{ id: 'child-seat', quantity: seats }]);
    assert.equal(est.addonsTotal, 15 * seats);
    assert.equal(est.totalPrice, 89 + 15 * seats);
  }
  assert.equal(catalog.normalizeAddons([{ id: 'child_seat', quantity: 0 }])[0].quantity, 1);
  assert.equal(catalog.normalizeAddons([{ id: 'child-seat', quantity: 12 }])[0].quantity, 6);

  // Object-map addons numeric string parsing & deselected non-positive handling
  const objMapStringAddons = catalog.normalizeAddons({ 'child-seat': '2' });
  const arrayStringAddons = catalog.normalizeAddons([{ id: 'child-seat', quantity: '2' }]);
  assert.deepEqual(objMapStringAddons, arrayStringAddons);
  assert.equal(objMapStringAddons[0].quantity, 2);
  assert.equal(objMapStringAddons[0].lineTotal, 30);
  assert.deepEqual(
    catalog.normalizeAddons({
      'child-seat': 0,
      'odour-treatment': false,
      'pet-hair': '0',
      'engine-bay': -1,
    }),
    []
  );
  const objFlatExtraction = catalog.normalizeAddons({ 'deep-seat-extraction': '5' });
  assert.equal(objFlatExtraction.length, 1);
  assert.equal(objFlatExtraction[0].quantity, 1);
  assert.equal(objFlatExtraction[0].lineTotal, 30);

  // 3. XL range calculation with itemized add-ons (including base-price child-seat & pet-hair)
  const xlEstimate = catalog.calculateEstimate('complete', 'xl', [
    { id: 'child-seat', quantity: 2 },
    'pet-hair',
  ]);
  assert.equal(xlEstimate.isQuoteOnly, false);
  assert.equal(xlEstimate.isPriceRange, true);
  assert.equal(xlEstimate.hasBasePriceAddons, true);
  assert.deepEqual(xlEstimate.mainServicePriceRange, { min: 169, max: 219 });
  assert.deepEqual(xlEstimate.totalPriceRange, { min: 224, max: 274 });
  assert.equal(xlEstimate.displayEstimate, '€224–€274');
  assert.equal(xlEstimate.addonsTotal, 55);
  assert.equal(xlEstimate.itemizedAddons.length, 2);

  // 4. Europe/Luxembourg slot filtering, lead buffer, and nextAvailableDate
  const emptyAvail = availabilityLib.normalizeAvailability({});
  assert.deepEqual(availabilityLib.getAvailableSlotsForDate(pastDate, emptyAvail, [], now), []);
  assert.equal(availabilityLib.getUnavailableReason(pastDate, [], now), 'pastDate');
  assert.deepEqual(availabilityLib.getAvailableSlotsForDate(tooFarDate, emptyAvail, [], now), []);
  assert.equal(availabilityLib.getUnavailableReason(tooFarDate, [], now), 'tooFarAhead');

  const middaySlots = availabilityLib.getAvailableSlotsForDate(now.date, emptyAvail, [], {
    date: now.date,
    hour: 12,
    minute: 30,
  });
  assert.deepEqual(middaySlots, ['15:00 - 18:00', '16:00 - 19:00']);

  const lateSlots = availabilityLib.getAvailableSlotsForDate(now.date, emptyAvail, [], {
    date: now.date,
    hour: 15,
    minute: 0,
  });
  assert.deepEqual(lateSlots, []);
  assert.equal(availabilityLib.getUnavailableReason(now.date, lateSlots, { date: now.date, hour: 15, minute: 0 }), 'sameDayClosed');

  const blockedDayAvail = availabilityLib.normalizeAvailability({ fullDays: [futureDate1] });
  assert.equal(
    availabilityLib.getNextAvailableDate(futureDate1, blockedDayAvail, [], now),
    futureDate2
  );

  // Day-90 boundary in getNextAvailableDate and slots.js nextAvailableDate for past/tooFarAhead
  const day90 = availabilityLib.addDays(now.date, 90);
  const fullDays0To89 = Array.from({ length: 90 }, (_, idx) => availabilityLib.addDays(now.date, idx));
  const availDay90Only = availabilityLib.normalizeAvailability({ fullDays: fullDays0To89 });
  assert.equal(
    availabilityLib.getNextAvailableDate(now.date, availDay90Only, [], now),
    day90,
    'getNextAvailableDate must check day +90 when days 0..89 are full'
  );
  const availAll91Full = availabilityLib.normalizeAvailability({ fullDays: [...fullDays0To89, day90] });
  assert.equal(
    availabilityLib.getNextAvailableDate(now.date, availAll91Full, [], now),
    null,
    'getNextAvailableDate must return null when all days 0..90 are full'
  );

  const tooFarSlotsRes = JSON.parse(
    (await slotsFn.handler({ httpMethod: 'GET', queryStringParameters: { date: tooFarDate } })).body
  );
  assert.equal(tooFarSlotsRes.reason, 'tooFarAhead');
  assert.ok(
    tooFarSlotsRes.nextAvailableDate && tooFarSlotsRes.nextAvailableDate >= now.date && tooFarSlotsRes.nextAvailableDate <= day90,
    `Expected non-null nextAvailableDate within 90d window for tooFarAhead, got ${tooFarSlotsRes.nextAvailableDate}`
  );

  const pastSlotsRes = JSON.parse(
    (await slotsFn.handler({ httpMethod: 'GET', queryStringParameters: { date: pastDate } })).body
  );
  assert.equal(pastSlotsRes.reason, 'pastDate');
  assert.ok(
    pastSlotsRes.nextAvailableDate && pastSlotsRes.nextAvailableDate >= now.date && pastSlotsRes.nextAvailableDate <= day90,
    `Expected non-null nextAvailableDate within 90d window for pastDate, got ${pastSlotsRes.nextAvailableDate}`
  );

  // 5. Server-side estimate recomputation, double-booking 409, and honeypot
  const spoofedRes = await bookingsFn.handler({
    httpMethod: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      serviceId: 'complete',
      vehicleCategoryId: 'large-suv',
      addons: [{ id: 'child-seat', quantity: 2 }, { id: 'pet-hair' }],
      estimate: '€1', // tampered client estimate
      date: futureDate1,
      time: '09:00 - 12:00',
      language: 'en',
      name: 'Alice Lux',
      phone: '+352 600 000 001',
      email: 'alice@example.lu',
      address: '10 Avenue JF Kennedy, Luxembourg',
      notes: 'Underground parking B1',
    }),
  });
  assert.equal(spoofedRes.statusCode, 200);
  const spoofedPayload = JSON.parse(spoofedRes.body);
  assert.equal(spoofedPayload.booking.totalPrice, 194);
  assert.equal(spoofedPayload.booking.estimate, '€194');
  assert.equal(spoofedPayload.booking.serviceType, 'GoClean Complete');
  assert.equal(spoofedPayload.booking.carSize, 'Large / SUV');
  assert.equal(spoofedPayload.booking.requestType, 'booking');

  // Double-booking rejection (409)
  const doubleBookRes = await bookingsFn.handler({
    httpMethod: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      serviceId: 'refresh',
      vehicleCategoryId: 'small',
      date: futureDate1,
      time: '09:00 - 12:00',
      name: 'Bob Double',
      phone: '+352 600 000 002',
      email: 'bob@example.lu',
      address: '20 Route dArlon',
    }),
  });
  assert.equal(doubleBookRes.statusCode, 409);

  // /api/slots reflects booked slot
  const slotsBeforeCancel = JSON.parse(
    (await slotsFn.handler({ httpMethod: 'GET', queryStringParameters: { date: futureDate1 } })).body
  );
  assert.equal(slotsBeforeCancel.slots.includes('09:00 - 12:00'), false);

  // Honeypot silent acceptance without saving
  const beforeHoneypotCount = (await reservationsLib.loadReservations()).length;
  const honeypotRes = await bookingsFn.handler({
    httpMethod: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      website: 'https://spam.example',
      serviceId: 'refresh',
      vehicleCategoryId: 'small',
      date: futureDate1,
      time: '10:00 - 13:00',
      name: 'Spam Bot',
      phone: '000',
      email: 'spam@example.com',
      address: 'Spam St',
    }),
  });
  assert.equal(honeypotRes.statusCode, 200);
  assert.equal((await reservationsLib.loadReservations()).length, beforeHoneypotCount);

  // XL range booking submission
  const xlRes = await bookingsFn.handler({
    httpMethod: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      serviceId: 'revive',
      vehicleCategoryId: 'xl',
      addons: [{ id: 'deep-seat-extraction', quantity: 3 }, { id: 'odour-treatment' }],
      date: futureDate2,
      time: '11:00 - 14:00',
      name: 'Charlie Van',
      phone: '+352 600 000 003',
      email: 'charlie@example.lu',
      address: '5 Rue de la Gare',
    }),
  });
  assert.equal(xlRes.statusCode, 200);
  const xlPayload = JSON.parse(xlRes.body);
  assert.equal(xlPayload.booking.isQuoteOnly, false);
  assert.equal(xlPayload.booking.isPriceRange, true);
  assert.equal(xlPayload.booking.requestType, 'booking');
  assert.deepEqual(xlPayload.booking.mainServicePriceRange, { min: 119, max: 149 });
  assert.deepEqual(xlPayload.booking.totalPriceRange, { min: 169, max: 199 });
  assert.equal(xlPayload.booking.estimate, '€169–€199');
  assert.equal(xlPayload.booking.addonsTotal, 50);

  // Maintenance Club subscription enquiry submission (Medium vs Large / SUV)
  const subMedRes = await subscriptionsFn.handler({
    httpMethod: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      planId: 'prestige',
      vehicleModel: 'VW Golf 8',
      vehicleCategoryId: 'medium',
      name: 'Sophie Club',
      phone: '+352 600 000 011',
      email: 'sophie@example.lu',
      location: 'Kirchberg, Luxembourg',
    }),
  });
  assert.equal(subMedRes.statusCode, 200);
  const subMedPayload = JSON.parse(subMedRes.body);
  assert.equal(subMedPayload.subscription.requestType, 'subscription');
  assert.equal(subMedPayload.subscription.planName, 'Prestige');
  assert.equal(subMedPayload.subscription.baseMonthlyPrice, 119);
  assert.equal(subMedPayload.subscription.monthlyPrice, 119);
  assert.equal(subMedPayload.subscription.requiresCustomQuote, false);
  assert.equal(subMedPayload.subscription.estimate, '€119/month');

  const subLargeRes = await subscriptionsFn.handler({
    httpMethod: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      planId: 'plus',
      vehicleModel: 'Audi Q8',
      vehicleCategoryId: 'large-suv',
      name: 'Marc SUV',
      phone: '+352 600 000 012',
      email: 'marc@example.lu',
      location: 'Strassen, Luxembourg',
    }),
  });
  assert.equal(subLargeRes.statusCode, 200);
  const subLargePayload = JSON.parse(subLargeRes.body);
  assert.equal(subLargePayload.subscription.requestType, 'subscription');
  assert.equal(subLargePayload.subscription.baseMonthlyPrice, 89);
  assert.equal(subLargePayload.subscription.monthlyPrice, null);
  assert.equal(subLargePayload.subscription.requiresCustomQuote, true);
  assert.equal(subLargePayload.subscription.estimate, 'Contact us for a quote');

  // 6. Notifications formatting
  const bookingText = notificationsLib.formatBookingText(spoofedPayload.booking);
  assert.equal(/estimated\s+duration/i.test(bookingText), false);
  assert.equal(bookingText.includes('Request type: Booking Request'), true);
  assert.equal(bookingText.includes('Main service: GoClean Complete (€139)'), true);
  assert.equal(bookingText.includes('Vehicle category: Large / SUV'), true);
  assert.equal(bookingText.includes('Child Seat Cleaning x2 (€30 base)'), true);
  assert.equal(bookingText.includes('Pet Hair Removal (€25 base)'), true);
  assert.equal(bookingText.includes('Estimated total: €194 (VAT included)'), true);

  const rangeText = notificationsLib.formatBookingText(xlPayload.booking);
  assert.equal(rangeText.includes('Main service: GoClean Revive (€119–€149)'), true);
  assert.equal(rangeText.includes('Estimated total: €169–€199 (VAT included)'), true);

  const subText = notificationsLib.formatBookingText(subMedPayload.subscription);
  assert.equal(subText.includes('Request type: Maintenance Club Subscription Enquiry'), true);
  assert.equal(subText.includes('Vehicle make & model: VW Golf 8'), true);
  assert.equal(notificationsLib.formatBookingSubject(subMedPayload.subscription).includes('Maintenance Club enquiry'), true);

  const legacyText = notificationsLib.formatBookingText({
    serviceType: 'GoClean Refresh',
    carSize: 'Small',
    date: futureDate1,
    time: '10:00 - 13:00',
    estimate: '€49',
    name: 'Legacy User',
  });
  assert.equal(legacyText.includes('Optional additional services: None'), true);

  // 7. Results function & public image files
  const resultsRes = await resultsFn.handler({ httpMethod: 'GET' });
  assert.equal(resultsRes.statusCode, 200);
  const resultsPayload = JSON.parse(resultsRes.body);
  assert.equal(resultsPayload.pairs.length, 8);
  for (const pair of resultsPayload.pairs) {
    assert.equal(pair.before.endsWith('.jpg'), true);
    assert.equal(pair.after.endsWith('.jpg'), true);
    const beforeFile = path.join(__dirname, '..', 'public', pair.before);
    const afterFile = path.join(__dirname, '..', 'public', pair.after);
    assert.equal(fs.existsSync(beforeFile), true, `Missing ${beforeFile}`);
    assert.equal(fs.existsSync(afterFile), true, `Missing ${afterFile}`);
  }

  // 8. Admin auth, unset password 503 without env leak, cancelled slot release, delete
  delete process.env.ADMIN_PASSWORD;
  const unsetAdminRes = await adminFn.handler({ httpMethod: 'GET', headers: {} });
  assert.equal(unsetAdminRes.statusCode, 503);
  assert.equal(unsetAdminRes.body.includes('ADMIN_PASSWORD'), false);
  assert.equal(unsetAdminRes.body.includes('Netlify'), false);

  process.env.ADMIN_PASSWORD = 'super-secret-test-password';
  const badAuthRes = await adminFn.handler({
    httpMethod: 'GET',
    headers: { 'x-admin-password': 'wrong-password' },
  });
  assert.equal(badAuthRes.statusCode, 401);

  const goodAuthRes = await adminFn.handler({
    httpMethod: 'GET',
    headers: { 'x-admin-password': 'super-secret-test-password' },
  });
  assert.equal(goodAuthRes.statusCode, 200);

  // Invalid status rejected
  const invalidStatusRes = await adminFn.handler({
    httpMethod: 'POST',
    headers: { 'x-admin-password': 'super-secret-test-password' },
    body: JSON.stringify({
      action: 'updateReservationStatus',
      id: spoofedPayload.booking.id,
      status: 'invalid-status',
    }),
  });
  assert.equal(invalidStatusRes.statusCode, 400);

  // Cancel reservation -> releases slot in /api/slots and allows re-booking
  const cancelRes = await adminFn.handler({
    httpMethod: 'POST',
    headers: { 'x-admin-password': 'super-secret-test-password' },
    body: JSON.stringify({
      action: 'updateReservationStatus',
      id: spoofedPayload.booking.id,
      status: 'cancelled',
    }),
  });
  assert.equal(cancelRes.statusCode, 200);

  const slotsAfterCancel = JSON.parse(
    (await slotsFn.handler({ httpMethod: 'GET', queryStringParameters: { date: futureDate1 } })).body
  );
  assert.equal(slotsAfterCancel.slots.includes('09:00 - 12:00'), true);

  const rebookRes = await bookingsFn.handler({
    httpMethod: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      serviceId: 'refresh',
      vehicleCategoryId: 'small',
      date: futureDate1,
      time: '09:00 - 12:00',
      name: 'Bob Rebooked',
      phone: '+352 600 000 004',
      email: 'bob2@example.lu',
      address: '20 Route dArlon',
    }),
  });
  assert.equal(rebookRes.statusCode, 200);

  // saveAvailability + deleteReservation
  const saveAvailRes = await adminFn.handler({
    httpMethod: 'POST',
    headers: { 'x-admin-password': 'super-secret-test-password' },
    body: JSON.stringify({
      action: 'saveAvailability',
      availability: { fullDays: [futureDate3], messages: { [futureDate3]: 'Holiday' } },
    }),
  });
  assert.equal(saveAvailRes.statusCode, 200);

  const blockedSlotsRes = JSON.parse(
    (await slotsFn.handler({ httpMethod: 'GET', queryStringParameters: { date: futureDate3 } })).body
  );
  assert.deepEqual(blockedSlotsRes.slots, []);
  assert.equal(blockedSlotsRes.unavailableReason, 'dayFull');
  assert.equal(blockedSlotsRes.message, 'Holiday');

  const deleteRes = await adminFn.handler({
    httpMethod: 'POST',
    headers: { 'x-admin-password': 'super-secret-test-password' },
    body: JSON.stringify({
      action: 'deleteReservation',
      id: xlPayload.booking.id,
    }),
  });
  assert.equal(deleteRes.statusCode, 200);
  const remaining = JSON.parse(deleteRes.body).reservations;
  assert.equal(remaining.some((r) => r.id === xlPayload.booking.id), false);

  // 9. server.js HTTP integration on ephemeral port 0
  const testServer = createServer();
  await new Promise((resolve) => testServer.listen(0, '127.0.0.1', resolve));
  const { port } = testServer.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const homeRes = await httpRequest(baseUrl, 'GET', '/');
    assert.equal(homeRes.statusCode, 200);

    const catalogRes = await httpRequest(baseUrl, 'GET', '/js/catalog.js');
    assert.equal(catalogRes.statusCode, 200);

    const healthRes = await httpRequest(baseUrl, 'GET', '/healthz');
    assert.equal(healthRes.statusCode, 200);
    assert.deepEqual(JSON.parse(healthRes.body), { ok: true, service: 'goclean-lux' });

    for (const secretOrMissingPath of ['/bookings.json', '/.env', '/.DS_Store', '/nonexistent.html']) {
      const res = await httpRequest(baseUrl, 'GET', secretOrMissingPath);
      assert.equal(res.statusCode, 404, `Expected 404 for ${secretOrMissingPath}, got ${res.statusCode}`);
    }

    const traversalRes = await httpRequest(baseUrl, 'GET', '/../package.json');
    assert.equal([403, 404].includes(traversalRes.statusCode), true, `Expected 403/404 for traversal, got ${traversalRes.statusCode}`);

    const httpResults = await httpRequest(baseUrl, 'GET', '/api/results');
    assert.equal(httpResults.statusCode, 200);
    assert.equal(JSON.parse(httpResults.body).pairs.length, 8);

    const httpSlots = await httpRequest(baseUrl, 'GET', `/api/slots?date=${futureDate1}`);
    assert.equal(httpSlots.statusCode, 200);
    assert.equal(JSON.parse(httpSlots.body).slots.includes('09:00 - 12:00'), false);

    const httpBooking = await httpRequest(
      baseUrl,
      'POST',
      '/api/bookings',
      { 'Content-Type': 'application/json' },
      {
        serviceId: 'refresh',
        vehicleCategoryId: 'medium',
        addons: ['engine-bay'],
        date: futureDate1,
        time: '12:00 - 15:00',
        name: 'HTTP Test',
        phone: '+352 600 000 005',
        email: 'http@example.lu',
        address: '1 Place dArmes',
      }
    );
    assert.equal(httpBooking.statusCode, 200);
    assert.equal(JSON.parse(httpBooking.body).booking.totalPrice, 94);

    const httpAdmin401 = await httpRequest(baseUrl, 'GET', '/api/admin');
    assert.equal(httpAdmin401.statusCode, 401);

    const httpAdmin200 = await httpRequest(baseUrl, 'GET', '/api/admin', {
      'X-Admin-Password': 'super-secret-test-password',
    });
    assert.equal(httpAdmin200.statusCode, 200);
    assert.equal(Array.isArray(JSON.parse(httpAdmin200.body).reservations), true);

    // Oversized POST body -> clean HTTP 413 without ECONNRESET, server remains healthy
    const oversizedRes = await new Promise((resolve, reject) => {
      const target = new URL('/api/bookings', baseUrl);
      const req = http.request(
        {
          hostname: target.hostname,
          port: target.port,
          path: target.pathname,
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Transfer-Encoding': 'chunked',
          },
        },
        (res) => {
          let data = '';
          res.on('data', (chunk) => {
            data += chunk;
          });
          res.on('end', () => {
            resolve({ statusCode: res.statusCode, headers: res.headers, body: data });
          });
        }
      );
      req.on('error', reject);
      const chunk = Buffer.alloc(200_000, 'a');
      for (let i = 0; i < 6; i += 1) {
        req.write(chunk);
      }
      req.end();
    });
    assert.equal(oversizedRes.statusCode, 413);
    assert.equal(oversizedRes.headers.connection, 'close');
    assert.deepEqual(JSON.parse(oversizedRes.body), { message: 'Request body is too large.' });

    const healthAfterOversized = await httpRequest(baseUrl, 'GET', '/healthz');
    assert.equal(healthAfterOversized.statusCode, 200);
  } finally {
    await new Promise((resolve) => testServer.close(resolve));
  }

  // 10. Regression tests: object-map addons booking, JSON null admin, and concurrent booking lock
  const objAddonBookingRes = await bookingsFn.handler({
    httpMethod: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      serviceId: 'refresh',
      vehicleCategoryId: 'small',
      addons: { 'child-seat': '2', 'odour-treatment': 0, 'pet-hair': false },
      date: futureDate2,
      time: '15:00 - 18:00',
      name: 'Object Map Addons',
      phone: '+352 600 000 006',
      email: 'objmap@example.lu',
      address: '15 Rue du Fossé',
    }),
  });
  assert.equal(objAddonBookingRes.statusCode, 200);
  const objAddonBooking = JSON.parse(objAddonBookingRes.body).booking;
  assert.equal(objAddonBooking.addons.length, 1);
  assert.equal(objAddonBooking.addons[0].id, 'child-seat');
  assert.equal(objAddonBooking.addons[0].quantity, 2);
  assert.equal(objAddonBooking.addonsTotal, 30);
  assert.equal(objAddonBooking.totalPrice, 79);

  for (const invalidAdminBody of ['null', '[]', '"string"']) {
    const adminBadBodyRes = await adminFn.handler({
      httpMethod: 'POST',
      headers: { 'x-admin-password': 'super-secret-test-password' },
      body: invalidAdminBody,
    });
    assert.equal(adminBadBodyRes.statusCode, 400, `Expected 400 for admin body ${invalidAdminBody}`);
    assert.deepEqual(JSON.parse(adminBadBodyRes.body), { message: 'Invalid JSON request.' });
  }

  const concurrentSameSlotDate = availabilityLib.addDays(now.date, 15);
  const sameSlotResponses = await Promise.all([1, 2, 3].map((idx) => bookingsFn.handler({
    httpMethod: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      serviceId: 'refresh',
      vehicleCategoryId: 'small',
      date: concurrentSameSlotDate,
      time: '13:00 - 16:00',
      name: `Race Same ${idx}`,
      phone: `+352 600 000 10${idx}`,
      email: `racesame${idx}@example.lu`,
      address: `${idx} Rue de Bonnevoie`,
    }),
  })));
  assert.deepEqual(
    sameSlotResponses.map((r) => r.statusCode).sort((a, b) => a - b),
    [200, 409, 409],
    '3 concurrent same-slot bookings must yield exactly one 200 and two 409s'
  );
  const allAfterSameSlot = await reservationsLib.loadReservations();
  assert.equal(
    allAfterSameSlot.filter((r) => r.date === concurrentSameSlotDate && r.time === '13:00 - 16:00').length,
    1,
    'Exactly 1 reservation must be persisted for the contended slot'
  );

  const concurrentMultiSlotDate = availabilityLib.addDays(now.date, 16);
  const multiSlots = ['09:00 - 12:00', '12:00 - 15:00', '15:00 - 18:00'];
  const multiSlotResponses = await Promise.all(multiSlots.map((slot, idx) => bookingsFn.handler({
    httpMethod: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      serviceId: 'revive',
      vehicleCategoryId: 'medium',
      date: concurrentMultiSlotDate,
      time: slot,
      name: `Race Multi ${idx + 1}`,
      phone: `+352 600 000 20${idx}`,
      email: `racemulti${idx}@example.lu`,
      address: `${idx + 1} Avenue de la Liberté`,
    }),
  })));
  assert.deepEqual(
    multiSlotResponses.map((r) => r.statusCode),
    [200, 200, 200],
    '3 concurrent distinct-slot bookings must all succeed with 200'
  );
  const allAfterMultiSlot = await reservationsLib.loadReservations();
  const multiSlotSaved = allAfterMultiSlot.filter((r) => r.date === concurrentMultiSlotDate);
  assert.equal(
    multiSlotSaved.length,
    3,
    'All 3 distinct-slot concurrent bookings must persist with zero lost updates'
  );

  // Concurrent admin status updates must also serialize via withReservationLock without lost updates
  const [adminUpd1, adminUpd2] = await Promise.all([
    adminFn.handler({
      httpMethod: 'POST',
      headers: { 'x-admin-password': 'super-secret-test-password' },
      body: JSON.stringify({ action: 'updateReservationStatus', id: multiSlotSaved[0].id, status: 'confirmed' }),
    }),
    adminFn.handler({
      httpMethod: 'POST',
      headers: { 'x-admin-password': 'super-secret-test-password' },
      body: JSON.stringify({ action: 'updateReservationStatus', id: multiSlotSaved[1].id, status: 'done' }),
    }),
  ]);
  assert.equal(adminUpd1.statusCode, 200);
  assert.equal(adminUpd2.statusCode, 200);
  const afterConcurrentAdmin = await reservationsLib.loadReservations();
  assert.equal(afterConcurrentAdmin.find((r) => r.id === multiSlotSaved[0].id).status, 'confirmed');
  assert.equal(afterConcurrentAdmin.find((r) => r.id === multiSlotSaved[1].id).status, 'done');

  console.log('All reservation-flow, catalog, security, and HTTP integration tests passed.');
}

runTests()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => {
    cleanupTempDir();
  });
