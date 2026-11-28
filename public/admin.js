const catalog = window.GoCleanCatalog || null;

const loginPanel = document.getElementById('loginPanel');
const loginForm = document.getElementById('loginForm');
const adminPassword = document.getElementById('adminPassword');
const loginMessage = document.getElementById('loginMessage');
const adminDashboard = document.getElementById('adminDashboard');
const refreshAdmin = document.getElementById('refreshAdmin');
const fullDayForm = document.getElementById('fullDayForm');
const fullDayDate = document.getElementById('fullDayDate');
const fullDayMessage = document.getElementById('fullDayMessage');
const fullDaysList = document.getElementById('fullDaysList');
const slotBlockForm = document.getElementById('slotBlockForm');
const slotDate = document.getElementById('slotDate');
const slotMessage = document.getElementById('slotMessage');
const slotCheckboxes = document.getElementById('slotCheckboxes');
const blockedSlotsList = document.getElementById('blockedSlotsList');
const reservationList = document.getElementById('reservationList');
const saveMessage = document.getElementById('saveMessage');

let password = sessionStorage.getItem('gocleanAdminPassword') || '';
let state = {
  availability: { fullDays: [], blockedSlots: {}, messages: {} },
  reservations: [],
  timeSlots: [],
};

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function todayIso() {
  const timeZone = catalog?.BOOKING_RULES?.timeZone || 'Europe/Luxembourg';
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    })
      .formatToParts(new Date())
      .filter((part) => part.type !== 'literal')
      .map((part) => [part.type, part.value])
  );
  return `${parts.year}-${parts.month}-${parts.day}`;
}

function showMessage(message, isError = false) {
  saveMessage.textContent = message;
  saveMessage.style.color = isError ? '#b42318' : '#055463';
}

async function adminRequest(options = {}) {
  const response = await fetch('/api/admin', {
    method: options.method || 'GET',
    headers: {
      'Content-Type': 'application/json',
      'X-Admin-Password': password,
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.message || 'Admin request failed.');
  }
  return data;
}

function normalizeAvailability() {
  state.availability.fullDays = [...new Set(state.availability.fullDays || [])].sort();
  state.availability.blockedSlots = state.availability.blockedSlots || {};
  state.availability.messages = state.availability.messages || {};
}

async function saveAvailability(message = 'Availability saved.') {
  normalizeAvailability();
  const data = await adminRequest({
    method: 'POST',
    body: {
      action: 'saveAvailability',
      availability: state.availability,
    },
  });
  state.availability = data.availability;
  renderAvailability();
  showMessage(message);
}

function renderSlotCheckboxes() {
  slotCheckboxes.innerHTML = '';
  state.timeSlots.forEach((slot) => {
    const safeSlot = escapeHtml(slot);
    const id = escapeHtml(`slot-${String(slot).replace(/[^a-z0-9]/gi, '-')}`);
    const label = document.createElement('label');
    label.innerHTML = `<input id="${id}" type="checkbox" value="${safeSlot}" /> <span>${safeSlot}</span>`;
    slotCheckboxes.appendChild(label);
  });
}

function renderAvailability() {
  normalizeAvailability();
  fullDaysList.innerHTML = state.availability.fullDays.length
    ? ''
    : '<p class="admin-message">No fully closed days saved.</p>';

  state.availability.fullDays.forEach((date) => {
    const item = document.createElement('div');
    item.className = 'chip';
    const dayMsg = state.availability.messages[date] || 'Closed all day';
    item.innerHTML = `
      <div>
        <strong>${escapeHtml(date)}</strong>
        <small>${escapeHtml(dayMsg)}</small>
      </div>
      <button type="button" class="remove-button">Remove</button>
    `;
    item.querySelector('button').addEventListener('click', async () => {
      const prevFullDays = [...state.availability.fullDays];
      const prevMessages = { ...state.availability.messages };
      try {
        state.availability.fullDays = state.availability.fullDays.filter((savedDate) => savedDate !== date);
        delete state.availability.messages[date];
        await saveAvailability('Closed day removed.');
      } catch (error) {
        state.availability.fullDays = prevFullDays;
        state.availability.messages = prevMessages;
        renderAvailability();
        showMessage(error.message || 'Could not remove closed day.', true);
      }
    });
    fullDaysList.appendChild(item);
  });

  const blockedEntries = Object.entries(state.availability.blockedSlots || {});
  blockedSlotsList.innerHTML = blockedEntries.length
    ? ''
    : '<p class="admin-message">No partial blocked days saved.</p>';

  blockedEntries.forEach(([date, slots]) => {
    const item = document.createElement('div');
    item.className = 'blocked-item';
    const slotsText = Array.isArray(slots) ? slots.join(', ') : String(slots || '');
    const msgText = state.availability.messages[date] || '';
    item.innerHTML = `
      <strong>${escapeHtml(date)}</strong>
      <small>${escapeHtml(slotsText)}</small>
      <small>${escapeHtml(msgText)}</small>
      <button type="button" class="remove-button">Remove blocked slots</button>
    `;
    item.querySelector('button').addEventListener('click', async () => {
      const prevBlocked = { ...state.availability.blockedSlots };
      const prevMessages = { ...state.availability.messages };
      try {
        delete state.availability.blockedSlots[date];
        delete state.availability.messages[date];
        await saveAvailability('Blocked slots removed.');
      } catch (error) {
        state.availability.blockedSlots = prevBlocked;
        state.availability.messages = prevMessages;
        renderAvailability();
        showMessage(error.message || 'Could not remove blocked slots.', true);
      }
    });
    blockedSlotsList.appendChild(item);
  });
}

function formatReservationService(reservation, isQuote) {
  if (reservation.requestType === 'subscription') {
    const plan = catalog?.findSubscription?.(reservation.subscriptionId || reservation.planId);
    const cat = catalog?.findVehicleCategory?.(reservation.vehicleCategoryId || reservation.carSize);
    const serviceName = `Maintenance Club — ${plan?.name || reservation.planName || reservation.subscriptionId || 'Subscription'}`;
    const categoryName = cat?.name || reservation.vehicleCategoryName || reservation.vehicleCategoryId || '';
    const mainPriceStr = reservation.baseMonthlyPrice ? `€${reservation.baseMonthlyPrice}/month base` : '';
    return { serviceName, categoryName, mainPriceStr };
  }

  const svc = catalog?.findService?.(reservation.serviceId || reservation.packageId || reservation.serviceType);
  const cat = catalog?.findVehicleCategory?.(reservation.vehicleCategoryId || reservation.carSize);
  const serviceName = svc?.name || reservation.serviceType || reservation.serviceId || 'Service';
  const categoryName = cat?.name || reservation.vehicleCategoryName || reservation.carSize || reservation.vehicleCategoryId || '';

  let mainPriceStr = '';
  if (isQuote) {
    mainPriceStr = 'Price on request';
  } else if (reservation.displayMainPrice) {
    mainPriceStr = reservation.displayMainPrice;
  } else if (
    reservation.mainServicePriceRange &&
    typeof reservation.mainServicePriceRange.min === 'number' &&
    typeof reservation.mainServicePriceRange.max === 'number'
  ) {
    mainPriceStr = `€${reservation.mainServicePriceRange.min}–€${reservation.mainServicePriceRange.max}`;
  } else if (reservation.mainServicePrice !== undefined && reservation.mainServicePrice !== null) {
    mainPriceStr = `€${reservation.mainServicePrice}`;
  } else if (svc && cat && svc.prices?.[cat.id] !== undefined && svc.prices?.[cat.id] !== null) {
    const raw = svc.prices[cat.id];
    mainPriceStr =
      typeof catalog?.formatPriceValue === 'function'
        ? catalog.formatPriceValue(raw)
        : `€${raw}`;
  }

  return { serviceName, categoryName, mainPriceStr };
}

function formatSubmittedTimestamp(submittedAt) {
  if (!submittedAt) return '';
  const date = new Date(submittedAt);
  if (Number.isNaN(date.getTime())) return String(submittedAt);
  const timeZone = catalog?.BOOKING_RULES?.timeZone || 'Europe/Luxembourg';
  try {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone,
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }).format(date);
  } catch {
    return String(submittedAt);
  }
}

function renderReservations() {
  reservationList.innerHTML = state.reservations.length
    ? ''
    : '<p class="admin-message">No reservations yet.</p>';

  state.reservations.forEach((reservation) => {
    const item = document.createElement('article');
    item.className = 'reservation-item';

    const isSubscription = reservation.requestType === 'subscription';
    const isQuote =
      !isSubscription &&
      Boolean(
        reservation.isQuoteOnly ||
          reservation.isQuote ||
          reservation.requestType === 'quote' ||
          String(reservation.estimate || '').toLowerCase() === 'price on request'
      );

    const { serviceName, categoryName, mainPriceStr } = formatReservationService(reservation, isQuote);
    const badgeLabel = isSubscription
      ? 'Maintenance Club'
      : isQuote
        ? 'XL Quote Request'
        : reservation.isPriceRange
          ? 'XL Range Booking'
          : 'Booking';
    const badgeClass = isSubscription || isQuote ? 'quote' : 'booking';

    const addons = Array.isArray(reservation.addons) ? reservation.addons : [];
    let addonsHtml = isSubscription ? '' : '<small>Optional add-ons: None</small>';
    if (!isSubscription && addons.length > 0) {
      const addonItemsHtml = addons
        .map((addon) => {
          const addonDef = catalog?.getAddon?.(addon.id);
          const addonName = addon.name || addonDef?.name || addon.id || 'Add-on';
          const qty = Number(addon.quantity || 1);
          const qtySuffix = addon.perSeat || qty > 1 ? ` × ${qty}` : '';
          const isBase = Boolean(addon.isBasePrice || addonDef?.isBasePrice);
          const priceSuffix =
            addon.lineTotal !== undefined && addon.lineTotal !== null
              ? ` (€${addon.lineTotal}${isBase ? ' base' : ''})`
              : '';
          return `<li>${escapeHtml(`${addonName}${qtySuffix}${priceSuffix}`)}</li>`;
        })
        .join('');
      const addonsSubtotal =
        Number(reservation.addonsTotal) > 0
          ? `<small>Add-ons subtotal: ${escapeHtml(`€${reservation.addonsTotal}`)}</small>`
          : '';
      addonsHtml = `<ul class="reservation-addons-list">${addonItemsHtml}</ul>${addonsSubtotal}`;
    }

    let totalText = '';
    if (isSubscription) {
      totalText = reservation.requiresCustomQuote
        ? `Monthly price: Contact us for a quote (${categoryName})`
        : `Monthly price: ${reservation.estimate || `€${reservation.monthlyPrice}/month`} (VAT incl.)`;
    } else if (isQuote) {
      totalText =
        Number(reservation.addonsTotal) > 0
          ? `Estimated total: Price on request (add-ons €${reservation.addonsTotal})`
          : 'Estimated total: Price on request';
    } else if (
      reservation.totalPriceRange &&
      typeof reservation.totalPriceRange.min === 'number' &&
      typeof reservation.totalPriceRange.max === 'number'
    ) {
      totalText = `Estimated total: €${reservation.totalPriceRange.min}–€${reservation.totalPriceRange.max} (VAT incl.)`;
    } else if (reservation.totalPrice !== undefined && reservation.totalPrice !== null) {
      totalText = `Estimated total: €${reservation.totalPrice} (VAT incl.)`;
    } else {
      totalText = `Estimated total: ${reservation.estimate || '—'}`;
    }

    const notesHtml = reservation.notes
      ? `<p class="reservation-notes">${escapeHtml(`Notes: ${reservation.notes}`)}</p>`
      : '';

    const metaParts = [];
    if (reservation.language) {
      metaParts.push(`Lang: ${String(reservation.language).toUpperCase()}`);
    }
    if (reservation.submittedAt) {
      metaParts.push(`Submitted: ${formatSubmittedTimestamp(reservation.submittedAt)}`);
    }
    const metaHtml = metaParts.length
      ? `<small class="reservation-meta">${escapeHtml(metaParts.join(' · '))}</small>`
      : '';

    const mainLine = [
      serviceName,
      mainPriceStr ? `(${mainPriceStr})` : '',
    ]
      .filter(Boolean)
      .join(' ');
    const vehicleLine = isSubscription
      ? `Vehicle: ${reservation.vehicleModel || '—'} (${categoryName})`
      : categoryName
        ? `Vehicle: ${categoryName}`
        : '';
    const scheduleHeading = isSubscription
      ? 'Monthly Subscription Enquiry (1 visit / month)'
      : `${reservation.date || 'No date'} · ${reservation.time || 'No time'}`;

    item.innerHTML = `
      <div>
        <div class="reservation-header-row">
          <strong>${escapeHtml(`${reservation.name || 'Customer'} · ${reservation.phone || 'No phone'}`)}</strong>
          <span class="request-badge ${escapeHtml(badgeClass)}">${escapeHtml(badgeLabel)}</span>
        </div>
        <small>${escapeHtml(reservation.email || '')}</small>
        <small>${escapeHtml(reservation.address || reservation.location || '')}</small>
        ${notesHtml}
        ${metaHtml}
      </div>
      <div>
        <strong>${escapeHtml(scheduleHeading)}</strong>
        <small>${escapeHtml(mainLine)}</small>
        ${vehicleLine ? `<small>${escapeHtml(vehicleLine)}</small>` : ''}
        ${addonsHtml}
        <p class="reservation-total">${escapeHtml(totalText)}</p>
      </div>
      <div class="reservation-actions">
        <select aria-label="Reservation status">
          <option value="new">New</option>
          <option value="confirmed">Confirmed</option>
          <option value="done">Done</option>
          <option value="cancelled">Cancelled</option>
        </select>
        <button type="button" class="remove-button">Delete</button>
      </div>
    `;

    const statusSelect = item.querySelector('select');
    const previousStatus = reservation.status || 'new';
    statusSelect.value = previousStatus;
    statusSelect.addEventListener('change', async () => {
      try {
        const data = await adminRequest({
          method: 'POST',
          body: {
            action: 'updateReservationStatus',
            id: reservation.id,
            status: statusSelect.value,
          },
        });
        state.reservations = data.reservations;
        renderReservations();
        showMessage('Reservation updated.');
      } catch (error) {
        statusSelect.value = previousStatus;
        showMessage(error.message || 'Could not update reservation.', true);
      }
    });

    item.querySelector('button').addEventListener('click', async () => {
      try {
        const data = await adminRequest({
          method: 'POST',
          body: {
            action: 'deleteReservation',
            id: reservation.id,
          },
        });
        state.reservations = data.reservations;
        renderReservations();
        showMessage('Reservation deleted.');
      } catch (error) {
        showMessage(error.message || 'Could not delete reservation.', true);
      }
    });

    reservationList.appendChild(item);
  });
}

async function loadAdmin() {
  const data = await adminRequest();
  state = data;
  renderSlotCheckboxes();
  renderAvailability();
  renderReservations();
  loginPanel.hidden = true;
  adminDashboard.hidden = false;
  showMessage('Admin loaded.');
}

loginForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  password = adminPassword.value;
  loginMessage.textContent = '';
  try {
    await loadAdmin();
    sessionStorage.setItem('gocleanAdminPassword', password);
  } catch (error) {
    loginMessage.textContent = error.message;
  }
});

refreshAdmin.addEventListener('click', () => {
  loadAdmin().catch((error) => showMessage(error.message, true));
});

fullDayForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const date = fullDayDate.value;
  if (!date) {
    return;
  }

  const prevFullDays = [...state.availability.fullDays];
  const prevMessages = { ...state.availability.messages };
  try {
    state.availability.fullDays.push(date);
    if (fullDayMessage.value.trim()) {
      state.availability.messages[date] = fullDayMessage.value.trim();
    }
    await saveAvailability('Closed day added.');
    fullDayForm.reset();
  } catch (error) {
    state.availability.fullDays = prevFullDays;
    state.availability.messages = prevMessages;
    renderAvailability();
    showMessage(error.message || 'Could not save closed day.', true);
  }
});

slotBlockForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const date = slotDate.value;
  const slots = [...slotCheckboxes.querySelectorAll('input:checked')].map((input) => input.value);
  if (!date) {
    return;
  }

  const prevBlocked = { ...state.availability.blockedSlots };
  const prevMessages = { ...state.availability.messages };
  try {
    if (slots.length) {
      state.availability.blockedSlots[date] = slots;
    } else {
      delete state.availability.blockedSlots[date];
    }

    if (slotMessage.value.trim()) {
      state.availability.messages[date] = slotMessage.value.trim();
    }

    await saveAvailability('Blocked slots saved.');
  } catch (error) {
    state.availability.blockedSlots = prevBlocked;
    state.availability.messages = prevMessages;
    renderAvailability();
    showMessage(error.message || 'Could not save blocked slots.', true);
  }
});

[fullDayDate, slotDate].forEach((input) => {
  input.min = todayIso();
});

if (password) {
  adminPassword.value = password;
  loadAdmin().catch(() => {
    sessionStorage.removeItem('gocleanAdminPassword');
  });
}
