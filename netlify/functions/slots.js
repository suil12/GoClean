const { connectStorage } = require('../../lib/storage');
const {
  getAvailabilityMessage,
  getAvailableSlotsForDate,
  getNextAvailableDate,
  getUnavailableReason,
  loadAvailability,
  luxembourgNow,
  timeSlots,
} = require('../../lib/availability');
const { bookedSlotsFor, loadReservations } = require('../../lib/reservations');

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

exports.handler = async (event) => {
  connectStorage(event);

  if (event.httpMethod === 'OPTIONS') {
    return json(204, {});
  }

  if (event.httpMethod && event.httpMethod !== 'GET') {
    return json(405, { message: 'Method not allowed.' });
  }

  try {
    const date = String(event.queryStringParameters?.date || '').trim();
    const availability = await loadAvailability();

    if (!date) {
      const reservations = await loadReservations();
      const nextAvailableDate = getNextAvailableDate(luxembourgNow().date, availability, reservations);
      return json(200, {
        slots: timeSlots,
        message: '',
        reason: null,
        unavailableReason: null,
        nextAvailableDate,
      });
    }

    const now = luxembourgNow();
    const bookedSlots = await bookedSlotsFor(date);
    const slots = getAvailableSlotsForDate(date, availability, bookedSlots, now);
    const message = getAvailabilityMessage(date, availability);
    const unavailableReason = getUnavailableReason(date, slots, now);
    let nextAvailableDate = date;

    if (slots.length === 0) {
      const reservations = await loadReservations();
      const searchStartDate =
        unavailableReason === 'pastDate' ||
        unavailableReason === 'tooFarAhead' ||
        unavailableReason === 'invalidDate'
          ? now.date
          : date;
      nextAvailableDate = getNextAvailableDate(searchStartDate, availability, reservations, now);
    }

    return json(200, {
      slots,
      message,
      reason: unavailableReason,
      unavailableReason,
      nextAvailableDate,
    });
  } catch (error) {
    console.error('Could not load available slots:', error);
    return json(500, { message: 'Could not load available slots.' });
  }
};
