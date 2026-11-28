const crypto = require('crypto');
const { connectStorage } = require('../../lib/storage');
const {
  loadAvailability,
  saveAvailability,
  timeSlots,
} = require('../../lib/availability');
const {
  loadReservations,
  saveReservations,
  withReservationLock,
} = require('../../lib/reservations');

const ALLOWED_STATUSES = ['new', 'confirmed', 'done', 'cancelled'];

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

function sha256Digest(value) {
  return crypto.createHash('sha256').update(String(value), 'utf8').digest();
}

function isAuthorized(event) {
  const expected = process.env.ADMIN_PASSWORD;
  const headers = event.headers || {};
  const provided = headers['x-admin-password'] || headers['X-Admin-Password'];
  if (!expected || typeof provided !== 'string' || !provided) {
    return false;
  }
  return crypto.timingSafeEqual(sha256Digest(provided), sha256Digest(expected));
}

exports.handler = async (event) => {
  connectStorage(event);

  if (event.httpMethod === 'OPTIONS') {
    return json(204, {});
  }

  if (!process.env.ADMIN_PASSWORD) {
    return json(503, { message: 'Admin access is currently unavailable.' });
  }

  if (!isAuthorized(event)) {
    return json(401, { message: 'Unauthorized.' });
  }

  try {
    if (event.httpMethod === 'GET') {
      const [availability, reservations] = await Promise.all([
        loadAvailability(),
        loadReservations(),
      ]);
      return json(200, { availability, reservations, timeSlots });
    }

    if (event.httpMethod !== 'POST') {
      return json(405, { message: 'Method not allowed.' });
    }

    let body;
    try {
      body = typeof event.body === 'string'
        ? JSON.parse(event.body || '{}')
        : event.body || {};
    } catch (parseError) {
      return json(400, { message: 'Invalid JSON request.' });
    }

    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return json(400, { message: 'Invalid JSON request.' });
    }

    if (body.action === 'saveAvailability') {
      const availability = await saveAvailability(body.availability || {});
      return json(200, { availability });
    }

    if (body.action === 'updateReservationStatus') {
      const id = String(body.id || '').trim();
      const status = String(body.status || '').trim();
      if (!id) {
        return json(400, { message: 'Reservation id is required.' });
      }
      if (!ALLOWED_STATUSES.includes(status)) {
        return json(400, { message: 'Invalid reservation status.' });
      }
      const updated = await withReservationLock(async () => {
        const reservations = await loadReservations();
        const nextReservations = reservations.map((reservation) => (
          reservation.id === id
            ? { ...reservation, status, updatedAt: new Date().toISOString() }
            : reservation
        ));
        await saveReservations(nextReservations);
        return nextReservations;
      });
      return json(200, { reservations: updated });
    }

    if (body.action === 'deleteReservation') {
      const id = String(body.id || '').trim();
      if (!id) {
        return json(400, { message: 'Reservation id is required.' });
      }
      const updated = await withReservationLock(async () => {
        const reservations = await loadReservations();
        const nextReservations = reservations.filter((reservation) => reservation.id !== id);
        await saveReservations(nextReservations);
        return nextReservations;
      });
      return json(200, { reservations: updated });
    }

    return json(400, { message: 'Unknown admin action.' });
  } catch (error) {
    console.error('Admin request failed:', error);
    return json(500, { message: 'Admin request failed.' });
  }
};
