const catalog = require('../public/js/catalog');
const { isSlotAvailable, isValidDate, loadAvailability, timeSlots } = require('./availability');
const { addReservation, bookedSlotsFor, withReservationLock } = require('./reservations');
const { deliverBookingNotifications } = require('./notifications');

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function json(statusCode, payload) {
  return {
    statusCode,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
    body: JSON.stringify(payload),
  };
}

function clean(value) {
  return String(value || '').trim();
}

function bookingResponseSummary(booking) {
  return {
    id: booking.id,
    status: booking.status,
    requestType: booking.requestType,
    isQuoteOnly: booking.isQuoteOnly,
    isQuote: booking.isQuote,
    isPriceRange: booking.isPriceRange,
    hasBasePriceAddons: booking.hasBasePriceAddons,
    service: booking.service,
    serviceId: booking.serviceId,
    packageId: booking.packageId,
    serviceType: booking.serviceType,
    vehicleCategoryId: booking.vehicleCategoryId,
    vehicleCategoryName: booking.vehicleCategoryName,
    carSize: booking.carSize,
    mainServicePrice: booking.mainServicePrice,
    mainServicePriceRange: booking.mainServicePriceRange,
    displayMainPrice: booking.displayMainPrice,
    basePrice: booking.basePrice,
    addons: booking.addons,
    addonsTotal: booking.addonsTotal,
    totalPrice: booking.totalPrice,
    totalPriceRange: booking.totalPriceRange,
    currency: booking.currency,
    vatIncluded: booking.vatIncluded,
    estimate: booking.estimate,
    date: booking.date,
    time: booking.time,
    language: booking.language,
    name: booking.name,
    phone: booking.phone,
    email: booking.email,
    address: booking.address,
    notes: booking.notes,
    submittedAt: booking.submittedAt,
  };
}

function parseAddonsPayload(rawAddons, childSeatCount) {
  if (rawAddons === undefined || rawAddons === null || rawAddons === '') {
    return { valid: true, addons: [] };
  }

  let normalizedInput = [];

  if (Array.isArray(rawAddons)) {
    for (const item of rawAddons) {
      if (typeof item === 'string') {
        const addon = catalog.getAddon(item);
        if (!addon) {
          return { valid: false, addons: [] };
        }
        normalizedInput.push({
          id: addon.id,
          quantity: addon.id === 'child-seat' && childSeatCount !== undefined ? childSeatCount : 1,
        });
      } else if (item && typeof item === 'object') {
        if (item.selected === false) continue;
        const id = item.id || item.addonId || item.name;
        const addon = catalog.getAddon(id);
        if (!addon) {
          return { valid: false, addons: [] };
        }
        const qty = item.quantity ?? item.qty ?? item.count;
        normalizedInput.push({
          id: addon.id,
          quantity:
            addon.id === 'child-seat' && qty === undefined && childSeatCount !== undefined
              ? childSeatCount
              : qty ?? 1,
        });
      } else {
        return { valid: false, addons: [] };
      }
    }
  } else if (typeof rawAddons === 'object') {
    for (const [key, value] of Object.entries(rawAddons)) {
      if (value === false || value === null || value === undefined || value === '' || value === 0) {
        continue;
      }
      if (typeof value === 'number' && (!Number.isFinite(value) || value <= 0)) {
        continue;
      }
      let stringNumber = null;
      if (typeof value === 'string') {
        const trimmed = value.trim();
        if (!trimmed || trimmed.toLowerCase() === 'false') {
          continue;
        }
        const parsed = Number(trimmed);
        if (Number.isFinite(parsed)) {
          if (parsed <= 0) {
            continue;
          }
          stringNumber = parsed;
        }
      }
      const addon = catalog.getAddon(key);
      if (!addon) {
        return { valid: false, addons: [] };
      }
      if (typeof value === 'object') {
        if (value.selected === false) continue;
        const qty = value.quantity ?? value.qty ?? value.count;
        normalizedInput.push({
          id: addon.id,
          quantity:
            addon.id === 'child-seat' && qty === undefined && childSeatCount !== undefined
              ? childSeatCount
              : qty ?? 1,
        });
      } else {
        normalizedInput.push({
          id: addon.id,
          quantity:
            typeof value === 'number'
              ? value
              : stringNumber !== null
                ? stringNumber
                : addon.id === 'child-seat' && childSeatCount !== undefined
                  ? childSeatCount
                  : 1,
        });
      }
    }
  } else {
    return { valid: false, addons: [] };
  }

  return {
    valid: true,
    addons: catalog.normalizeAddons(normalizedInput),
  };
}

async function handleBookingRequest(body) {
  const payload = body && typeof body === 'object' ? body : {};

  // Silent spam rejection when honeypot fields are populated.
  if (clean(payload.website) || clean(payload.company)) {
    return json(200, {
      message: 'Booking request received.',
      notificationSent: false,
      notifications: {},
      booking: null,
    });
  }

  const rawServiceField = clean(payload.service);
  if (
    rawServiceField &&
    rawServiceField !== 'Car Cleaning' &&
    !catalog.findService(rawServiceField)
  ) {
    return json(400, { message: 'Only car detailing bookings are available online.' });
  }

  const serviceLookup =
    payload.serviceId ||
    payload.packageId ||
    payload.serviceType ||
    (rawServiceField && rawServiceField !== 'Car Cleaning' ? rawServiceField : '');
  const service = catalog.findService(serviceLookup);
  if (!service) {
    return json(400, { message: 'Please select a valid main service.' });
  }

  const categoryLookup =
    payload.vehicleCategoryId ||
    payload.categoryId ||
    payload.carSize ||
    payload.vehicleSize;
  const category = catalog.findVehicleCategory(categoryLookup);
  if (!category) {
    return json(400, { message: 'Please select a valid vehicle category.' });
  }

  const addonParse = parseAddonsPayload(payload.addons, payload.childSeatCount);
  if (!addonParse.valid) {
    return json(400, { message: 'One or more selected additional services are invalid.' });
  }

  const date = clean(payload.date);
  const time = clean(payload.time);
  const name = clean(payload.name);
  const phone = clean(payload.phone);
  const email = clean(payload.email);
  const address = clean(payload.address);
  const notes = clean(payload.notes);
  const language = clean(payload.language) || 'en';

  if (!date || !time || !name || !phone || !email || !address) {
    return json(400, { message: 'Please complete all required booking fields.' });
  }

  if (!EMAIL_PATTERN.test(email)) {
    return json(400, { message: 'Please provide a valid email address.' });
  }

  if (!isValidDate(date)) {
    return json(400, { message: 'Please select a valid booking date.' });
  }

  if (!timeSlots.includes(time)) {
    return json(400, { message: 'Please select a valid arrival window.' });
  }

  const estimateResult = catalog.calculateEstimate(service.id, category.id, addonParse.addons);
  if (!estimateResult.valid) {
    return json(400, { message: 'Unable to calculate service estimate.' });
  }

  const bookingRecord = {
    service: 'Car Cleaning',
    serviceId: service.id,
    packageId: service.id,
    serviceType: service.name,
    vehicleCategoryId: category.id,
    vehicleCategoryName: category.name,
    carSize: category.name,
    mainServicePrice: estimateResult.mainServicePrice,
    mainServicePriceRange: estimateResult.mainServicePriceRange,
    displayMainPrice: estimateResult.displayMainPrice,
    basePrice: estimateResult.basePrice,
    addons: estimateResult.itemizedAddons,
    addonsTotal: estimateResult.addonsTotal,
    totalPrice: estimateResult.totalPrice,
    totalPriceRange: estimateResult.totalPriceRange,
    currency: estimateResult.currency,
    vatIncluded: estimateResult.vatIncluded,
    isQuoteOnly: estimateResult.isQuoteOnly,
    isQuote: estimateResult.isQuote,
    isPriceRange: estimateResult.isPriceRange,
    hasBasePriceAddons: estimateResult.hasBasePriceAddons,
    requestType: estimateResult.isQuoteOnly ? 'quote' : 'booking',
    estimate: estimateResult.displayEstimate,
    date,
    time,
    language,
    name,
    phone,
    email,
    address,
    notes,
    submittedAt: new Date().toISOString(),
  };

  const criticalResult = await withReservationLock(async () => {
    const availability = await loadAvailability();
    const bookedSlots = await bookedSlotsFor(date);

    if (!isSlotAvailable(date, time, availability, bookedSlots)) {
      return { conflict: true };
    }

    const reservation = await addReservation(bookingRecord);
    return { conflict: false, reservation };
  });

  if (criticalResult.conflict) {
    return json(409, { message: 'That time slot is unavailable. Please choose another date or time.' });
  }

  const { reservation } = criticalResult;
  const notifications = await deliverBookingNotifications(reservation);
  const notificationSent = Object.values(notifications).some((channel) => Boolean(channel && channel.sent));

  return json(200, {
    message: estimateResult.isQuoteOnly
      ? 'Quote request received and saved.'
      : 'Booking request received and saved.',
    notificationSent,
    notifications,
    booking: bookingResponseSummary(reservation),
  });
}

async function handler(event) {
  if (event.httpMethod === 'OPTIONS') {
    return json(204, {});
  }

  if (event.httpMethod !== 'POST') {
    return json(405, { message: 'Method not allowed.' });
  }

  let parsedBody;
  try {
    parsedBody = typeof event.body === 'string'
      ? JSON.parse(event.body || '{}')
      : event.body || {};
  } catch (error) {
    return json(400, { message: 'Invalid JSON request.' });
  }

  try {
    return await handleBookingRequest(parsedBody);
  } catch (error) {
    console.error('Booking request failed:', error);
    return json(500, { message: 'Unable to process booking request right now.' });
  }
}

module.exports = {
  handler,
  handleBookingRequest,
};
