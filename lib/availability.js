const { readJson, writeJson } = require('./storage');
const catalog = require('../public/js/catalog');

const { BOOKING_RULES } = catalog;
const timeSlots = catalog.timeSlots();

// Availability is managed from /admin.html. Nothing is blocked by default.
const defaultAvailability = {
  fullDays: [],
  blockedSlots: {},
  messages: {},
  updatedAt: null,
};

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function isValidDate(value) {
  if (!DATE_PATTERN.test(String(value || ''))) return false;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

function addDays(isoDate, days) {
  const [year, month, day] = isoDate.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + days));
  return date.toISOString().slice(0, 10);
}

/** Current date/time in Luxembourg, independent of the server time zone. */
function luxembourgNow(now = new Date()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: BOOKING_RULES.timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(now)
      .filter((part) => part.type !== 'literal')
      .map((part) => [part.type, part.value])
  );
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    hour: Number(parts.hour),
    minute: Number(parts.minute),
  };
}

function slotStartHour(slot) {
  return Number(String(slot).slice(0, 2));
}

function uniqueSorted(values) {
  return [...new Set((values || []).map((value) => String(value || '').trim()).filter(Boolean))].sort();
}

function normalizeAvailability(value = {}) {
  const blockedSlots = {};
  Object.entries(value.blockedSlots || {}).forEach(([date, slots]) => {
    const cleanDate = String(date || '').trim();
    const cleanSlots = uniqueSorted(slots).filter((slot) => timeSlots.includes(slot));
    if (cleanDate && cleanSlots.length) {
      blockedSlots[cleanDate] = cleanSlots;
    }
  });

  const messages = {};
  Object.entries(value.messages || {}).forEach(([date, message]) => {
    const cleanDate = String(date || '').trim();
    const cleanMessage = String(message || '').trim();
    if (cleanDate && cleanMessage) {
      messages[cleanDate] = cleanMessage;
    }
  });

  return {
    fullDays: uniqueSorted(value.fullDays),
    blockedSlots,
    messages,
    updatedAt: value.updatedAt || new Date().toISOString(),
  };
}

async function loadAvailability() {
  const stored = await readJson('availability', null);
  return normalizeAvailability(stored || defaultAvailability);
}

async function saveAvailability(availability) {
  const normalized = normalizeAvailability({
    ...availability,
    updatedAt: new Date().toISOString(),
  });
  await writeJson('availability', normalized);
  return normalized;
}

/**
 * Returns the arrival windows that can still be booked for `date`.
 * Past dates, elapsed same-day windows (plus a lead-time buffer), closed days,
 * blocked windows and already-booked windows are excluded.
 */
function getAvailableSlotsForDate(date, availability, alreadyBookedSlots = [], now = luxembourgNow()) {
  if (!isValidDate(date)) return [];
  if (date < now.date) return [];
  if (date > addDays(now.date, BOOKING_RULES.maxDaysAhead)) return [];
  if ((availability.fullDays || []).includes(date)) return [];

  const booked = new Set(alreadyBookedSlots);
  const blocked = new Set((availability.blockedSlots || {})[date] || []);
  const earliestStart = date === now.date ? now.hour + now.minute / 60 + BOOKING_RULES.minLeadHours : -1;

  return timeSlots.filter(
    (slot) => !booked.has(slot) && !blocked.has(slot) && slotStartHour(slot) >= earliestStart
  );
}

/** Custom admin message for a date (free text written in /admin.html), or ''. */
function getAvailabilityMessage(date, availability) {
  return availability.messages?.[date] || '';
}

/** Machine-readable reason when a date has no free windows (translated in the browser). */
function getUnavailableReason(date, slots, now = luxembourgNow()) {
  if (slots.length > 0) return null;
  if (!isValidDate(date)) return 'invalidDate';
  if (date < now.date) return 'pastDate';
  if (date > addDays(now.date, BOOKING_RULES.maxDaysAhead)) return 'tooFarAhead';
  if (date === now.date) return 'sameDayClosed';
  return 'dayFull';
}

/** First date (from `fromDate`, inclusive) that still has at least one free window. */
function getNextAvailableDate(
  fromDate,
  availability,
  reservations = [],
  now = luxembourgNow(),
  maxDays = BOOKING_RULES.maxDaysAhead
) {
  const maxDate = addDays(now.date, BOOKING_RULES.maxDaysAhead);
  let date = isValidDate(fromDate) && fromDate > now.date ? fromDate : now.date;
  for (let i = 0; i <= maxDays && date <= maxDate; i += 1) {
    const booked = reservations.filter((r) => r.date === date && r.status !== 'cancelled').map((r) => r.time);
    if (getAvailableSlotsForDate(date, availability, booked, now).length > 0) {
      return date;
    }
    date = addDays(date, 1);
  }
  return null;
}

function isSlotAvailable(date, slot, availability, alreadyBookedSlots = [], now = luxembourgNow()) {
  return getAvailableSlotsForDate(date, availability, alreadyBookedSlots, now).includes(slot);
}

module.exports = {
  timeSlots,
  defaultAvailability,
  loadAvailability,
  saveAvailability,
  getAvailableSlotsForDate,
  getAvailabilityMessage,
  getUnavailableReason,
  getNextAvailableDate,
  isSlotAvailable,
  isValidDate,
  luxembourgNow,
  addDays,
  normalizeAvailability,
};
