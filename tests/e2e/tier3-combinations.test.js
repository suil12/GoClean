'use strict';

const {
  assert,
  defineSuite,
  discoverI18n,
  evalServedScript,
  luxDateOffset,
  makeBookingPayload,
  runSuites,
  startMockWebhookServer,
  startTestServer,
} = require('./helpers');

function createTier3Suite() {
  const suite = defineSuite(3, 'Pairwise Cross-Feature Combinations (T3-01..T3-16)');

  suite.beforeAll(async (ctx) => {
    ctx.webhook = await startMockWebhookServer();
    ctx.server = await startTestServer({
      adminPassword: 'tier3-admin-secret',
      webhookUrl: ctx.webhook.url,
    });
    const cat = await evalServedScript(ctx.server.baseUrl, '/js/catalog.js');
    ctx.catalog = cat.GoCleanCatalog;
  });

  suite.afterAll(async (ctx) => {
    if (ctx.server) await ctx.server.stop();
    if (ctx.webhook) await ctx.webhook.stop();
  });

  async function loadI18nDictionary(server) {
    const res = await evalServedScript(server.baseUrl, '/js/i18n.js');
    const { dict } = discoverI18n(res);
    assert.ok(dict, 'Expected EN/FR/DE translation dictionary from /js/i18n.js');
    return {
      raw: res.text,
      dict,
    };
  }

  suite.test('T3-01', 'refresh × small × [] × EN × open slot (09:00 - 12:00)', async ({ server, catalog }) => {
    const date = luxDateOffset(50);
    const time = '09:00 - 12:00';

    const est = catalog.calculateEstimate('refresh', 'small', []);
    assert.equal(est.totalPrice, 49);

    const res = await server.submitBooking(makeBookingPayload({
      serviceId: 'refresh',
      vehicleCategoryId: 'small',
      addons: [],
      language: 'en',
      date,
      time,
    }));
    assert.equal(res.status, 200);
    assert.equal(res.json.booking.mainServicePrice, 49);
    assert.equal(res.json.booking.addonsTotal, 0);
    assert.equal(res.json.booking.totalPrice, 49);
    assert.equal(res.json.booking.estimate, '€49');
    assert.equal(res.json.booking.isQuoteOnly, false);

    const slots = await server.getSlots(date);
    assert.equal(slots.json.slots.includes(time), false);

    const { dict } = await loadI18nDictionary(server);
    assert.match(JSON.stringify(dict.en), /Home\. Office\. Anywhere\. We Come to You\./);
  });

  suite.test('T3-02', 'refresh × medium × ["odour-treatment"] × FR × open slot (10:00 - 13:00)', async ({ server, catalog }) => {
    const date = luxDateOffset(51);
    const res = await server.submitBooking(makeBookingPayload({
      serviceId: 'refresh',
      vehicleCategoryId: 'medium',
      addons: ['odour-treatment'],
      language: 'fr',
      date,
      time: '10:00 - 13:00',
    }));
    assert.equal(res.status, 200);
    assert.equal(res.json.booking.mainServicePrice, 64);
    assert.equal(res.json.booking.addonsTotal, 20);
    assert.equal(res.json.booking.totalPrice, 84);
    assert.equal(res.json.booking.estimate, '€84');

    const odour = catalog.getAddon('odour-treatment');
    assert.equal(odour.label.fr, 'Traitement des odeurs');

    const { dict } = await loadI18nDictionary(server);
    assert.match(JSON.stringify(dict.fr), /Domicile\. Bureau\. Partout\. Nous venons à vous\./);
  });

  suite.test('T3-03', 'refresh × large-suv × [deep-seat-extraction, child-seat×2] × DE × open slot', async ({ server, catalog }) => {
    const date = luxDateOffset(52);
    const res = await server.submitBooking(makeBookingPayload({
      serviceId: 'refresh',
      vehicleCategoryId: 'large-suv',
      addons: ['deep-seat-extraction', { id: 'child-seat', quantity: 2 }],
      language: 'de',
      date,
      time: '11:00 - 14:00',
    }));
    assert.equal(res.status, 200);
    assert.equal(res.json.booking.mainServicePrice, 74);
    assert.equal(res.json.booking.addonsTotal, 60);
    assert.equal(res.json.booking.totalPrice, 134);
    assert.equal(res.json.booking.estimate, '€134');

    const dse = res.json.booking.addons.find((a) => a.id === 'deep-seat-extraction');
    const cs = res.json.booking.addons.find((a) => a.id === 'child-seat');
    assert.equal(dse.quantity, 1);
    assert.equal(dse.lineTotal, 30);
    assert.equal(cs.quantity, 2);
    assert.equal(cs.lineTotal, 30);

    assert.equal(catalog.getAddon('deep-seat-extraction').label.de, 'Tiefenextraktion der Stoffsitze');
    assert.equal(catalog.getAddon('child-seat').label.de, 'Kindersitzreinigung');

    const { dict } = await loadI18nDictionary(server);
    assert.match(JSON.stringify(dict.de), /Zuhause\. Büro\. Überall\. Wir kommen zu Ihnen\./);
  });

  suite.test('T3-04', 'refresh × xl × all 6 add-ons (child-seat×3) × EN × open slot', async ({ server }) => {
    const date = luxDateOffset(53);
    const res = await server.submitBooking(makeBookingPayload({
      serviceId: 'refresh',
      vehicleCategoryId: 'xl',
      addons: [
        'odour-treatment',
        'engine-bay',
        'deep-seat-extraction',
        'leather-treatment',
        { id: 'child-seat', quantity: 3 },
        'pet-hair',
      ],
      language: 'en',
      date,
      time: '12:00 - 15:00',
    }));
    assert.equal(res.status, 200);
    assert.equal(res.json.booking.isQuoteOnly, false);
    assert.equal(res.json.booking.isPriceRange, false);
    assert.equal(res.json.booking.requestType, 'booking');
    assert.equal(res.json.booking.mainServicePrice, 94);
    assert.equal(res.json.booking.totalPrice, 274);
    assert.equal(res.json.booking.addonsTotal, 180);
    assert.equal(res.json.booking.addons.length, 6);
    assert.equal(res.json.booking.estimate, '€274');

    const { dict } = await loadI18nDictionary(server);
    assert.match(JSON.stringify(dict.en), /To be calculated/i);
  });

  suite.test('T3-05', 'revive × small × ["engine-bay"] × DE × admin-blocked vs adjacent open slot', async ({ server }) => {
    const date = luxDateOffset(54);
    await server.adminRequest('POST', {
      action: 'saveAvailability',
      availability: {
        fullDays: [],
        blockedSlots: { [date]: ['09:00 - 12:00'] },
        messages: {},
      },
    });

    const slots = await server.getSlots(date);
    assert.equal(slots.json.slots.includes('09:00 - 12:00'), false);
    assert.equal(slots.json.slots.includes('13:00 - 16:00'), true);

    const blockedAttempt = await server.submitBooking(makeBookingPayload({
      serviceId: 'revive',
      vehicleCategoryId: 'small',
      addons: ['engine-bay'],
      language: 'de',
      date,
      time: '09:00 - 12:00',
    }));
    assert.equal(blockedAttempt.status, 409);

    const openAttempt = await server.submitBooking(makeBookingPayload({
      serviceId: 'revive',
      vehicleCategoryId: 'small',
      addons: ['engine-bay'],
      language: 'de',
      date,
      time: '13:00 - 16:00',
    }));
    assert.equal(openAttempt.status, 200);
    assert.equal(openAttempt.json.booking.totalPrice, 99);
    assert.equal(openAttempt.json.booking.estimate, '€99');
  });

  suite.test('T3-06', 'revive × medium × [deep-seat-extraction, child-seat×2] × EN × booked -> 409 contention', async ({ server }) => {
    const date = luxDateOffset(55);
    const time = '14:00 - 17:00';
    const payload = makeBookingPayload({
      serviceId: 'revive',
      vehicleCategoryId: 'medium',
      addons: ['deep-seat-extraction', { id: 'child-seat', quantity: 2 }],
      language: 'en',
      date,
      time,
    });

    const first = await server.submitBooking(payload);
    assert.equal(first.status, 200);
    assert.equal(first.json.booking.totalPrice, 149);

    const second = await server.submitBooking({ ...payload, name: 'Contender', email: 'c2@example.lu' });
    assert.equal(second.status, 409);

    const admin = await server.adminRequest('GET');
    const matching = admin.json.reservations.filter((r) => r.date === date && r.time === time);
    assert.equal(matching.length, 1);
  });

  suite.test('T3-07', 'revive × large-suv × all 6 add-ons (child-seat×1) × FR × cancelled -> released & rebooked', async ({ server }) => {
    const date = luxDateOffset(56);
    const time = '15:00 - 18:00';
    const first = await server.submitBooking(makeBookingPayload({
      serviceId: 'revive',
      vehicleCategoryId: 'large-suv',
      addons: ['odour-treatment', 'engine-bay', 'deep-seat-extraction', 'leather-treatment', 'child-seat', 'pet-hair'],
      language: 'fr',
      date,
      time,
    }));
    assert.equal(first.status, 200);
    assert.equal(first.json.booking.totalPrice, 259); // 109 + 150

    const cancel = await server.adminRequest('POST', {
      action: 'updateReservationStatus',
      id: first.json.booking.id,
      status: 'cancelled',
    });
    assert.equal(cancel.status, 200);

    const slots = await server.getSlots(date);
    assert.equal(slots.json.slots.includes(time), true);

    const rebook = await server.submitBooking(makeBookingPayload({
      serviceId: 'revive',
      vehicleCategoryId: 'large-suv',
      addons: [],
      language: 'fr',
      date,
      time,
      name: 'Rebooker',
    }));
    assert.equal(rebook.status, 200);
  });

  suite.test('T3-08', 'revive × xl × [] × FR × admin fullDays block -> unblocked -> quote booked', async ({ server }) => {
    const date = luxDateOffset(57);
    await server.adminRequest('POST', {
      action: 'saveAvailability',
      availability: { fullDays: [date], blockedSlots: {}, messages: {} },
    });

    const closedSlots = await server.getSlots(date);
    assert.deepEqual(closedSlots.json.slots, []);
    assert.equal(closedSlots.json.reason, 'dayFull');

    const blockedRes = await server.submitBooking(makeBookingPayload({
      serviceId: 'revive',
      vehicleCategoryId: 'xl',
      language: 'fr',
      date,
    }));
    assert.equal(blockedRes.status, 409);

    await server.adminRequest('POST', {
      action: 'saveAvailability',
      availability: { fullDays: [], blockedSlots: {}, messages: {} },
    });

    const okRes = await server.submitBooking(makeBookingPayload({
      serviceId: 'revive',
      vehicleCategoryId: 'xl',
      language: 'fr',
      date,
    }));
    assert.equal(okRes.status, 200);
    assert.equal(okRes.json.booking.isQuoteOnly, false);
    assert.equal(okRes.json.booking.isPriceRange, true);
    assert.deepEqual(okRes.json.booking.mainServicePriceRange, { min: 119, max: 149 });
    assert.equal(okRes.json.booking.estimate, '€119–€149');

    const { dict } = await loadI18nDictionary(server);
    assert.match(JSON.stringify(dict.fr), /À calculer/i);
  });

  suite.test('T3-09', 'complete × small × all 6 add-ons (child-seat×2) × EN × open slot (16:00 - 19:00)', async ({ server }) => {
    const date = luxDateOffset(58);
    const res = await server.submitBooking(makeBookingPayload({
      serviceId: 'complete',
      vehicleCategoryId: 'small',
      addons: [
        'odour-treatment',
        'engine-bay',
        'deep-seat-extraction',
        'leather-treatment',
        { id: 'child-seat', quantity: 2 },
        'pet-hair',
      ],
      language: 'en',
      date,
      time: '16:00 - 19:00',
    }));
    assert.equal(res.status, 200);
    assert.equal(res.json.booking.mainServicePrice, 99);
    assert.equal(res.json.booking.addonsTotal, 165);
    assert.equal(res.json.booking.totalPrice, 264);
    assert.equal(res.json.booking.estimate, '€264');
  });

  suite.test('T3-10', 'complete × medium × ["leather-treatment"] × DE × blocked slot released -> booked', async ({ server, catalog }) => {
    const date = luxDateOffset(59);
    const time = '10:00 - 13:00';

    await server.adminRequest('POST', {
      action: 'saveAvailability',
      availability: { fullDays: [], blockedSlots: { [date]: [time] }, messages: {} },
    });
    const blocked = await server.submitBooking(makeBookingPayload({
      serviceId: 'complete',
      vehicleCategoryId: 'medium',
      addons: ['leather-treatment'],
      language: 'de',
      date,
      time,
    }));
    assert.equal(blocked.status, 409);

    await server.adminRequest('POST', {
      action: 'saveAvailability',
      availability: { fullDays: [], blockedSlots: {}, messages: {} },
    });
    const ok = await server.submitBooking(makeBookingPayload({
      serviceId: 'complete',
      vehicleCategoryId: 'medium',
      addons: ['leather-treatment'],
      language: 'de',
      date,
      time,
    }));
    assert.equal(ok.status, 200);
    assert.equal(ok.json.booking.totalPrice, 149); // 119 + 30
    assert.equal(catalog.getAddon('leather-treatment').label.de, 'Lederpflege');

    const { dict } = await loadI18nDictionary(server);
    assert.match(JSON.stringify(dict.de), /Preis auf Anfrage/i);
  });

  suite.test('T3-11', 'complete × large-suv × [deep-seat-extraction, child-seat×2] × EN × booked->409->cancelled->rebooked', async ({ server }) => {
    const date = luxDateOffset(60);
    const time = '11:00 - 14:00';
    const payload = makeBookingPayload({
      serviceId: 'complete',
      vehicleCategoryId: 'large-suv',
      addons: ['deep-seat-extraction', { id: 'child-seat', quantity: 2 }],
      language: 'en',
      date,
      time,
    });

    const first = await server.submitBooking(payload);
    assert.equal(first.status, 200);
    assert.equal(first.json.booking.totalPrice, 199);

    const dup = await server.submitBooking(payload);
    assert.equal(dup.status, 409);

    await server.adminRequest('POST', {
      action: 'updateReservationStatus',
      id: first.json.booking.id,
      status: 'cancelled',
    });

    const rebook = await server.submitBooking(payload);
    assert.equal(rebook.status, 200);
  });

  suite.test('T3-12', 'complete × xl × ["pet-hair"] × DE × open slot (09:00 - 12:00)', async ({ server }) => {
    const date = luxDateOffset(61);
    const res = await server.submitBooking(makeBookingPayload({
      serviceId: 'complete',
      vehicleCategoryId: 'xl',
      addons: ['pet-hair'],
      language: 'de',
      date,
      time: '09:00 - 12:00',
    }));
    assert.equal(res.status, 200);
    assert.equal(res.json.booking.isQuoteOnly, false);
    assert.equal(res.json.booking.isPriceRange, true);
    assert.equal(res.json.booking.requestType, 'booking');
    assert.deepEqual(res.json.booking.mainServicePriceRange, { min: 169, max: 219 });
    assert.deepEqual(res.json.booking.totalPriceRange, { min: 194, max: 244 });
    assert.equal(res.json.booking.addonsTotal, 25);
    assert.equal(res.json.booking.estimate, '€194–€244');

    const { dict } = await loadI18nDictionary(server);
    assert.match(JSON.stringify(dict.de), /Nach Aufwand/i);
  });

  suite.test('T3-13', 'Display names + object-map add-ons + tampered estimate overridden server-side', async ({ server }) => {
    const date = luxDateOffset(62);
    const res = await server.submitBooking(makeBookingPayload({
      serviceId: undefined,
      vehicleCategoryId: undefined,
      serviceType: 'GoClean Complete',
      carSize: 'Large / SUV',
      addons: { 'deep-seat-extraction': true, 'child-seat': 3 },
      estimate: '€1',
      totalPrice: 1,
      date,
      time: '12:00 - 15:00',
    }));
    assert.equal(res.status, 200);
    assert.equal(res.json.booking.serviceId, 'complete');
    assert.equal(res.json.booking.vehicleCategoryId, 'large-suv');
    assert.equal(res.json.booking.totalPrice, 214); // 139 + 30 + 45
    assert.equal(res.json.booking.estimate, '€214');
  });

  suite.test('T3-14', 'Flat enforcement: deep-seat-extraction with quantity=4 stays flat €30', async ({ server }) => {
    const date = luxDateOffset(63);
    const res = await server.submitBooking(makeBookingPayload({
      serviceId: 'revive',
      vehicleCategoryId: 'small',
      addons: [{ id: 'deep-seat-extraction', quantity: 4 }],
      language: 'fr',
      date,
      time: '13:00 - 16:00',
    }));
    assert.equal(res.status, 200);
    assert.equal(res.json.booking.addons[0].quantity, 1);
    assert.equal(res.json.booking.addons[0].lineTotal, 30);
    assert.equal(res.json.booking.totalPrice, 99);
  });

  suite.test('T3-15', 'Object-value child-seat quantity=99 clamps to maxQuantity=6 (€90)', async ({ server }) => {
    const date = luxDateOffset(64);
    const res = await server.submitBooking(makeBookingPayload({
      serviceId: 'refresh',
      vehicleCategoryId: 'medium',
      addons: { 'child-seat': { selected: true, quantity: 99 } },
      language: 'de',
      date,
      time: '14:00 - 17:00',
    }));
    assert.equal(res.status, 200);
    assert.equal(res.json.booking.addons[0].quantity, 6);
    assert.equal(res.json.booking.addons[0].lineTotal, 90);
    assert.equal(res.json.booking.totalPrice, 154); // 64 + 90
  });

  suite.test('T3-16', '90-day horizon boundary: today+90 open & bookable vs today+91 tooFarAhead & 409', async ({ server }) => {
    const d90 = luxDateOffset(90);
    const d91 = luxDateOffset(91);

    const s90 = await server.getSlots(d90);
    assert.equal(s90.status, 200);
    assert.ok(s90.json.slots.length > 0);
    assert.equal(s90.json.reason, null);

    const b90 = await server.submitBooking(makeBookingPayload({
      serviceId: 'complete',
      vehicleCategoryId: 'medium',
      addons: ['odour-treatment', 'pet-hair'],
      date: d90,
      time: '09:00 - 12:00',
    }));
    assert.equal(b90.status, 200);
    assert.equal(b90.json.booking.totalPrice, 164); // 119 + 45

    const s91 = await server.getSlots(d91);
    assert.equal(s91.status, 200);
    assert.deepEqual(s91.json.slots, []);
    assert.equal(s91.json.reason, 'tooFarAhead');

    const b91 = await server.submitBooking(makeBookingPayload({
      serviceId: 'complete',
      vehicleCategoryId: 'medium',
      addons: ['odour-treatment', 'pet-hair'],
      date: d91,
      time: '09:00 - 12:00',
    }));
    assert.equal(b91.status, 409);
  });

  return suite;
}

if (require.main === module) {
  runSuites([createTier3Suite()]).then((summary) => {
    process.exit(summary.ok ? 0 : 1);
  });
}

module.exports = { createTier3Suite };
