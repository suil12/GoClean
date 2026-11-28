const catalog = require('../public/js/catalog');
const { addReservation, withReservationLock } = require('./reservations');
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

function subscriptionResponseSummary(record) {
  return {
    id: record.id,
    status: record.status,
    requestType: record.requestType,
    subscriptionId: record.subscriptionId,
    subscriptionName: record.subscriptionName,
    planId: record.subscriptionId,
    planName: record.subscriptionName,
    serviceType: record.serviceType,
    vehicleModel: record.vehicleModel,
    vehicleCategoryId: record.vehicleCategoryId,
    vehicleCategoryName: record.vehicleCategoryName,
    carSize: record.carSize,
    baseMonthlyPrice: record.baseMonthlyPrice,
    monthlyPrice: record.monthlyPrice,
    requiresCustomQuote: record.requiresCustomQuote,
    visitsPerMonth: record.visitsPerMonth,
    currency: record.currency,
    vatIncluded: record.vatIncluded,
    estimate: record.estimate,
    language: record.language,
    name: record.name,
    phone: record.phone,
    email: record.email,
    location: record.location,
    address: record.address,
    notes: record.notes,
    submittedAt: record.submittedAt,
  };
}

async function handleSubscriptionRequest(body) {
  const payload = body && typeof body === 'object' ? body : {};

  if (clean(payload.website) || clean(payload.company)) {
    return json(200, {
      message: 'Subscription request received.',
      notificationSent: false,
      notifications: {},
      subscription: null,
    });
  }

  const planLookup = payload.subscriptionId || payload.planId || payload.tier || payload.plan;
  const plan = catalog.findSubscription(planLookup);
  if (!plan) {
    return json(400, { message: 'Please select a valid Maintenance Club subscription plan.' });
  }

  const vehicleModel = clean(payload.vehicleModel || payload.makeModel || payload.carModel);
  if (!vehicleModel) {
    return json(400, { message: 'Please enter your vehicle make and model.' });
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

  const name = clean(payload.name);
  const phone = clean(payload.phone);
  const email = clean(payload.email);
  const location = clean(payload.location || payload.address);
  const notes = clean(payload.notes);
  const language = clean(payload.language) || 'en';

  if (!name || !phone || !email || !location) {
    return json(400, { message: 'Please complete all required contact and location fields.' });
  }

  if (
    vehicleModel.length > 160 ||
    name.length > 120 ||
    phone.length > 40 ||
    email.length > 160 ||
    location.length > 240 ||
    notes.length > 1000
  ) {
    return json(400, { message: 'One or more fields exceed the maximum allowed length.' });
  }

  if (!EMAIL_PATTERN.test(email)) {
    return json(400, { message: 'Please provide a valid email address.' });
  }

  const subEst = catalog.calculateSubscriptionEstimate(plan.id, category.id);
  if (!subEst.valid) {
    return json(400, { message: 'Unable to calculate subscription summary.' });
  }

  const record = {
    requestType: 'subscription',
    service: 'The Maintenance Club',
    subscriptionId: plan.id,
    subscriptionName: plan.name,
    planId: plan.id,
    planName: plan.name,
    serviceId: plan.id,
    packageId: plan.id,
    serviceType: `The Maintenance Club — ${plan.name}`,
    vehicleModel,
    vehicleCategoryId: category.id,
    vehicleCategoryName: category.name,
    carSize: category.name,
    baseMonthlyPrice: subEst.baseMonthlyPrice,
    monthlyPrice: subEst.monthlyPrice,
    requiresCustomQuote: subEst.requiresCustomQuote,
    visitsPerMonth: subEst.visitsPerMonth,
    currency: subEst.currency,
    vatIncluded: subEst.vatIncluded,
    estimate: subEst.displayEstimate,
    date: '',
    time: '',
    language,
    name,
    phone,
    email,
    location,
    address: location,
    notes,
    submittedAt: new Date().toISOString(),
  };

  const saved = await withReservationLock(async () => addReservation(record));
  const notifications = await deliverBookingNotifications(saved);
  const notificationSent = Object.values(notifications).some((channel) => Boolean(channel && channel.sent));

  return json(200, {
    message: subEst.requiresCustomQuote
      ? 'Maintenance Club enquiry received. We will contact you to confirm custom pricing for your vehicle.'
      : 'Maintenance Club request received and saved.',
    notificationSent,
    notifications,
    subscription: subscriptionResponseSummary(saved),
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
    return await handleSubscriptionRequest(parsedBody);
  } catch (error) {
    console.error('Subscription request failed:', error);
    return json(500, { message: 'Unable to process subscription request right now.' });
  }
}

module.exports = {
  handler,
  handleSubscriptionRequest,
};
