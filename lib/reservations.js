const { AsyncLocalStorage } = require('node:async_hooks');
const { readJson, writeJson } = require('./storage');

const lockContext = new AsyncLocalStorage();
let reservationLockQueue = Promise.resolve();

/**
 * Serializes in-process reservation read-check-write mutations so concurrent
 * bookings or admin updates cannot suffer TOCTOU double-bookings or lost updates.
 * Re-entrant within the same async lock context.
 */
async function withReservationLock(fn) {
  if (lockContext.getStore() === true) {
    return fn();
  }

  const previous = reservationLockQueue;
  let release;
  reservationLockQueue = new Promise((resolve) => {
    release = resolve;
  });

  await previous;
  try {
    return await lockContext.run(true, fn);
  } finally {
    release();
  }
}

function normalizeReservations(value) {
  return Array.isArray(value) ? value : [];
}

async function loadReservations() {
  return normalizeReservations(await readJson('reservations', []));
}

/** Arrival windows already taken on `date` (cancelled requests free their slot). */
async function bookedSlotsFor(date) {
  const reservations = await loadReservations();
  return reservations
    .filter((reservation) => reservation.date === date && reservation.status !== 'cancelled')
    .map((reservation) => reservation.time);
}

async function saveReservations(reservations) {
  const normalized = normalizeReservations(reservations);
  await writeJson('reservations', normalized);
  return normalized;
}

async function addReservation(booking) {
  return withReservationLock(async () => {
    const reservations = await loadReservations();
    const reservation = {
      id: booking.id || `${Date.now()}-${Math.random().toString(16).slice(2)}`,
      status: booking.status || 'new',
      ...booking,
    };
    reservations.unshift(reservation);
    await saveReservations(reservations.slice(0, 500));
    return reservation;
  });
}

module.exports = {
  loadReservations,
  bookedSlotsFor,
  saveReservations,
  addReservation,
  withReservationLock,
};
