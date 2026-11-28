document.addEventListener('DOMContentLoaded', function () {
  const catalog = window.GoCleanCatalog;
  const i18n = window.GoCleanI18n;
  if (!catalog || !i18n) {
    return;
  }

  const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  const timeSlots = catalog.timeSlots();

  const yearEl = document.getElementById('year');
  const topbar = document.querySelector('.topbar');
  const cursorGlow = document.querySelector('.cursor-glow');
  const menuToggle = document.querySelector('.menu-toggle');
  const navLinks = document.getElementById('primaryNav');
  const navBackdrop = document.getElementById('navBackdrop');
  const languageButtons = document.querySelectorAll('.lang-button');

  const subscriptionsSection = document.getElementById('subscriptions');
  const resultsSection = document.getElementById('results');
  const resultsGrid = document.getElementById('resultsGrid');

  const serviceCtaButtons = document.querySelectorAll('[data-select-service]');
  const serviceOptionButtons = document.querySelectorAll('#serviceOptions [data-service-id]');
  const categoryOptionButtons = document.querySelectorAll('#categoryOptions [data-category-id]');
  const addonShowcaseCards = document.querySelectorAll('#addonsGrid [data-addon-card]');
  const addonToggleButtons = document.querySelectorAll('#addonsGrid [data-addon-toggle]');
  const addonStepOptions = document.querySelectorAll('#addonOptions [data-addon-option]');

  const serviceIdInput = document.getElementById('serviceIdInput');
  const vehicleCategoryInput = document.getElementById('vehicleCategoryInput');
  const dateSelect = document.getElementById('dateSelect');
  const calendarToggle = document.getElementById('calendarToggle');
  const slotContainer = document.getElementById('slotContainer');

  const bookingForm = document.getElementById('bookingForm');
  const nameInput = document.getElementById('nameInput');
  const phoneInput = document.getElementById('phoneInput');
  const emailInput = document.getElementById('emailInput');
  const addressInput = document.getElementById('addressInput');
  const notesInput = document.getElementById('notesInput');
  const websiteInput = document.getElementById('websiteInput');
  const bookingSubmitBtn = document.getElementById('bookingSubmitBtn');
  const bookingMessage = document.getElementById('bookingMessage');

  const bookingStepElements = document.querySelectorAll('[data-booking-step]');
  const bookingWizardNav = document.getElementById('bookingWizardNav');
  const bookingBack = document.getElementById('bookingBack');
  const bookingNext = document.getElementById('bookingNext');
  const bookingStepProgress = document.getElementById('bookingStepProgress');
  const bookingWizardMessage = document.getElementById('bookingWizardMessage');
  const mobileBookingQuery = window.matchMedia('(max-width: 780px)');

  const mobileRecapToggle = document.getElementById('mobileRecapToggle');
  const mobileRecapBody = document.getElementById('mobileRecapBody');
  const mobileRecapTotal = document.getElementById('mobileRecapTotal');

  const summaryElements = {
    aside: {
      service: document.getElementById('summaryService'),
      vehicle: document.getElementById('summaryVehicle'),
      addonsList: document.getElementById('summaryAddonsList'),
      date: document.getElementById('summaryDate'),
      time: document.getElementById('summaryTime'),
      price: document.getElementById('summaryPrice'),
      vatNote: document.getElementById('summaryVatNote'),
    },
    mobile: {
      service: document.getElementById('mobileRecapService'),
      vehicle: document.getElementById('mobileRecapVehicle'),
      addonsList: document.getElementById('mobileRecapAddons'),
      date: document.getElementById('mobileRecapDate'),
      time: document.getElementById('mobileRecapTime'),
      price: document.getElementById('mobileRecapPrice'),
      vatNote: document.getElementById('mobileRecapVatNote'),
    },
    step4: {
      service: document.getElementById('step4SummaryService'),
      vehicle: document.getElementById('step4SummaryVehicle'),
      addonsList: document.getElementById('step4SummaryAddons'),
      date: document.getElementById('step4SummaryDate'),
      time: document.getElementById('step4SummaryTime'),
      price: document.getElementById('step4SummaryPrice'),
      vatNote: document.getElementById('step4SummaryVatNote'),
    },
  };

  const bookingModal = document.getElementById('bookingModal');
  const modalClose = document.getElementById('modalClose');
  const modalDone = document.getElementById('modalDone');
  const modalEyebrow = document.getElementById('modalEyebrow');
  const modalName = document.getElementById('modalName');
  const modalCopy = document.getElementById('modalCopy');
  const modalSummary = document.getElementById('modalSummary');
  const modalWhatsApp = document.getElementById('modalWhatsApp');

  const bookingState = {
    serviceId: catalog.FEATURED_SERVICE_ID || 'complete',
    categoryId: catalog.VEHICLE_CATEGORIES[0]?.id || 'small',
    addons: new Map(),
    date: '',
    slot: null,
  };

  let currentBookingStep = 1;
  const totalBookingSteps = 4;
  let availableSlots = [];
  let slotAvailabilityMessage = '';
  let currentUnavailableReason = null;
  let currentNextAvailableDate = null;
  let autoAdvancedFromDate = '';
  let slotRequestSeq = 0;
  let lastModalTrigger = null;

  function escapeHtml(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function t(key, vars) {
    return i18n.t(key, vars);
  }

  function getLang() {
    return i18n.getLanguage();
  }

  function getLocalizedServiceName(serviceId) {
    const svc = catalog.getService(serviceId);
    const lang = getLang();
    return svc?.label?.[lang] || svc?.name || String(serviceId || '');
  }

  function getLocalizedCategoryName(categoryId) {
    const cat = catalog.getVehicleCategory(categoryId);
    const lang = getLang();
    return cat?.label?.[lang] || cat?.name || String(categoryId || '');
  }

  function getLocalizedAddonName(addonId) {
    const addon = catalog.getAddon(addonId);
    const lang = getLang();
    return addon?.label?.[lang] || addon?.name || String(addonId || '');
  }

  function getLocalizedSubscriptionName(planId) {
    const plan = typeof catalog.getSubscription === 'function' ? catalog.getSubscription(planId) : null;
    const lang = getLang();
    return plan?.label?.[lang] || plan?.name || String(planId || '');
  }

  function getSelectedAddonsArray() {
    return Array.from(bookingState.addons.entries()).map(([id, quantity]) => ({ id, quantity }));
  }

  function luxembourgTodayIso() {
    const parts = Object.fromEntries(
      new Intl.DateTimeFormat('en-CA', {
        timeZone: catalog.BOOKING_RULES.timeZone || 'Europe/Luxembourg',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      })
        .formatToParts(new Date())
        .filter((p) => p.type !== 'literal')
        .map((p) => [p.type, p.value])
    );
    return `${parts.year}-${parts.month}-${parts.day}`;
  }

  function addDaysIso(isoDate, days) {
    const [y, m, d] = isoDate.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
  }

  if (yearEl) {
    yearEl.textContent = String(new Date().getFullYear());
  }

  function renderSubscriptions() {
    if (!subscriptionsSection) return;
    const items = Array.isArray(catalog.SUBSCRIPTIONS) ? catalog.SUBSCRIPTIONS : [];
    if (items.length === 0) {
      subscriptionsSection.hidden = true;
      subscriptionsSection.setAttribute('aria-hidden', 'true');
      return;
    }

    subscriptionsSection.hidden = false;
    subscriptionsSection.setAttribute('aria-hidden', 'false');

    const grid = document.getElementById('subscriptionsGrid');
    const hasStaticCards =
      grid &&
      items.every((plan) => plan && grid.querySelector(`[data-subscription-card="${plan.id}"]`));

    if (grid && !hasStaticCards) {
      const lang = getLang();
      grid.innerHTML = '';
      items.forEach((plan) => {
        if (!plan || typeof plan !== 'object') return;
        const card = document.createElement('article');
        card.className = `subscription-card${plan.isPremium ? ' premium' : ''}`;
        card.dataset.subscriptionCard = String(plan.id || '');

        const title = document.createElement('h3');
        title.textContent =
          (typeof plan.label === 'object' ? plan.label?.[lang] || plan.label?.en : plan.label) ||
          plan.name ||
          String(plan.id || '');
        card.appendChild(title);

        const priceValue =
          plan.price !== undefined && plan.price !== null
            ? `€${plan.price}`
            : typeof plan.priceLabel === 'object'
              ? plan.priceLabel?.[lang] || plan.priceLabel?.en
              : plan.priceLabel;
        if (priceValue) {
          const priceEl = document.createElement('strong');
          priceEl.className = 'subscription-price';
          priceEl.textContent = String(priceValue);
          card.appendChild(priceEl);
        }

        const perks = Array.isArray(plan.perks?.[lang] || plan.perks?.en || plan.perks)
          ? plan.perks?.[lang] || plan.perks?.en || plan.perks
          : Array.isArray(plan.includes?.[lang] || plan.includes?.en || plan.includes)
            ? plan.includes?.[lang] || plan.includes?.en || plan.includes
            : [];
        if (perks.length > 0) {
          const ul = document.createElement('ul');
          ul.className = 'service-includes-list';
          perks.forEach((perk) => {
            const li = document.createElement('li');
            li.textContent = String(perk);
            ul.appendChild(li);
          });
          card.appendChild(ul);
        }

        grid.appendChild(card);
      });
    }
  }

  function updateHeaderState() {
    if (topbar) {
      topbar.classList.toggle('scrolled', window.scrollY > 12);
    }
  }

  window.addEventListener('scroll', updateHeaderState, { passive: true });
  updateHeaderState();

  if (cursorGlow) {
    window.addEventListener('pointermove', (event) => {
      cursorGlow.style.left = `${event.clientX}px`;
      cursorGlow.style.top = `${event.clientY}px`;
      cursorGlow.style.opacity = '1';
    });

    window.addEventListener('pointerleave', () => {
      cursorGlow.style.opacity = '0';
    });
  }

  function setMenuOpen(isOpen) {
    if (!navLinks || !menuToggle) return;
    navLinks.classList.toggle('open', isOpen);
    menuToggle.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
    if (navBackdrop) {
      navBackdrop.hidden = !isOpen;
    }
  }

  if (menuToggle && navLinks) {
    menuToggle.addEventListener('click', () => {
      const nextOpen = !navLinks.classList.contains('open');
      setMenuOpen(nextOpen);
    });

    navLinks.querySelectorAll('a').forEach((link) => {
      link.addEventListener('click', () => {
        setMenuOpen(false);
      });
    });
  }

  if (navBackdrop) {
    navBackdrop.addEventListener('click', () => {
      setMenuOpen(false);
    });
  }

  if (mobileRecapToggle && mobileRecapBody) {
    mobileRecapToggle.addEventListener('click', () => {
      const nextExpanded = mobileRecapBody.hidden;
      mobileRecapBody.hidden = !nextExpanded;
      mobileRecapToggle.setAttribute('aria-expanded', nextExpanded ? 'true' : 'false');
    });
  }

  // Intersection reveal
  const revealElements = document.querySelectorAll('.reveal');
  document.documentElement.classList.add('reveal-ready');
  revealElements.forEach((el) => el.classList.add('visible'));

  if ('IntersectionObserver' in window) {
    revealElements.forEach((el) => el.classList.remove('visible'));
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('visible');
            observer.unobserve(entry.target);
          }
        });
      },
      { rootMargin: '0px 0px -8% 0px', threshold: 0.05 }
    );

    revealElements.forEach((el) => observer.observe(el));
    window.setTimeout(() => {
      revealElements.forEach((el) => el.classList.add('visible'));
    }, 1200);
  }

  // Results gallery (/api/results)
  async function loadResultsGallery() {
    if (!resultsSection || !resultsGrid) return;

    let pairs = [];
    if (window.location.protocol === 'file:') {
      pairs = Array.isArray(catalog.RESULTS) ? catalog.RESULTS : [];
    } else {
      try {
        const response = await fetch('/api/results');
        const data = await response.json();
        if (response.ok && Array.isArray(data.pairs)) {
          pairs = data.pairs.filter(
            (pair) =>
              pair &&
              typeof pair.before === 'string' &&
              typeof pair.after === 'string' &&
              pair.before.startsWith('/img/') &&
              pair.after.startsWith('/img/')
          );
        }
      } catch (_error) {
        pairs = [];
      }
    }

    if (pairs.length === 0) {
      resultsSection.hidden = true;
      return;
    }

    resultsGrid.innerHTML = '';
    pairs.forEach((pair, index) => {
      const card = document.createElement('article');
      card.className = 'result-pair reveal visible';

      const beforeFigure = document.createElement('figure');
      const beforeImg = document.createElement('img');
      beforeImg.src = pair.before;
      beforeImg.alt = `GoClean Lux detailing before ${index + 1}`;
      beforeImg.loading = 'lazy';
      const beforeCap = document.createElement('figcaption');
      beforeCap.dataset.i18n = 'beforeLabel';
      beforeCap.textContent = t('beforeLabel');
      beforeFigure.append(beforeImg, beforeCap);

      const afterFigure = document.createElement('figure');
      const afterImg = document.createElement('img');
      afterImg.src = pair.after;
      afterImg.alt = `GoClean Lux detailing after ${index + 1}`;
      afterImg.loading = 'lazy';
      const afterCap = document.createElement('figcaption');
      afterCap.dataset.i18n = 'afterLabel';
      afterCap.textContent = t('afterLabel');
      afterFigure.append(afterImg, afterCap);

      card.append(beforeFigure, afterFigure);
      resultsGrid.appendChild(card);
    });

    resultsSection.hidden = false;
  }

  // Sync service, vehicle category, add-ons, child seat stepper
  function syncServiceControls() {
    if (serviceIdInput) {
      serviceIdInput.value = bookingState.serviceId;
    }
    serviceOptionButtons.forEach((btn) => {
      const active = btn.dataset.serviceId === bookingState.serviceId;
      btn.classList.toggle('selected', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });

    const selectedService = catalog.getService(bookingState.serviceId);
    categoryOptionButtons.forEach((btn) => {
      const catId = btn.dataset.categoryId;
      const active = catId === bookingState.categoryId;
      btn.classList.toggle('selected', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');

      const priceEl = btn.querySelector(`[data-category-price="${catId}"]`);
      if (priceEl && selectedService) {
        const price = selectedService.prices[catId];
        priceEl.textContent =
          typeof catalog.formatPriceValue === 'function'
            ? catalog.formatPriceValue(price, t('priceOnRequest'))
            : price === null || price === undefined
              ? t('priceOnRequest')
              : `€${price}`;
      }
    });

    if (vehicleCategoryInput) {
      vehicleCategoryInput.value = bookingState.categoryId;
    }
  }

  function syncAddonControls() {
    const childSeatAddon = catalog.getAddon('child-seat');
    const petHairAddon = catalog.getAddon('pet-hair');
    const childSeatPrice = childSeatAddon ? childSeatAddon.price : 15;
    const petHairPrice = petHairAddon ? petHairAddon.price : 25;
    const childSeatMax = childSeatAddon?.maxQuantity || 6;
    const childSeatMin = childSeatAddon?.minQuantity || 1;
    const hasChildSeat = bookingState.addons.has('child-seat');
    const hasPetHair = bookingState.addons.has('pet-hair');
    const childSeatQty = bookingState.addons.get('child-seat') || 1;

    addonShowcaseCards.forEach((card) => {
      const id = card.dataset.addonCard;
      const active = bookingState.addons.has(id);
      card.classList.toggle('active', active);
      const toggleBtn = card.querySelector('[data-addon-toggle]');
      if (toggleBtn) {
        toggleBtn.setAttribute('aria-pressed', active ? 'true' : 'false');
        toggleBtn.textContent = active ? t('addonAddedBtn') : t('addonAddBtn');
      }
    });

    addonStepOptions.forEach((opt) => {
      const id = opt.dataset.addonId;
      const active = bookingState.addons.has(id);
      opt.classList.toggle('selected', active);
      opt.setAttribute('aria-pressed', active ? 'true' : 'false');
    });

    // Public showcase cards for child-seat and pet-hair always display "To be calculated"
    document.querySelectorAll('[data-addon-showcase-badge]').forEach((badge) => {
      badge.textContent = t('toBeCalculated');
    });

    // In Booking Step 2, show "To be calculated" when unselected, and base price when selected
    document.querySelectorAll('[data-addon-step-badge="child-seat"]').forEach((badge) => {
      badge.textContent = hasChildSeat
        ? t('addonPerSeatBadge', { price: childSeatPrice })
        : t('toBeCalculated');
    });

    document.querySelectorAll('[data-addon-step-badge="pet-hair"]').forEach((badge) => {
      badge.textContent = hasPetHair
        ? `€${petHairPrice} (${t('basePriceTag')})`
        : t('toBeCalculated');
    });

    document.querySelectorAll('[data-child-seat-stepper]').forEach((stepper) => {
      stepper.hidden = !hasChildSeat;
      const valueEl = stepper.querySelector('[data-child-seat-value]');
      const subtotalEl = stepper.querySelector('[data-child-seat-subtotal]');
      const decBtn = stepper.querySelector('[data-child-seat-dec]');
      const incBtn = stepper.querySelector('[data-child-seat-inc]');

      if (valueEl) valueEl.textContent = String(childSeatQty);
      if (subtotalEl) {
        subtotalEl.textContent = `€${childSeatQty * childSeatPrice} (${t('basePriceTag')})`;
      }
      if (decBtn) decBtn.disabled = !hasChildSeat || childSeatQty <= childSeatMin;
      if (incBtn) incBtn.disabled = !hasChildSeat || childSeatQty >= childSeatMax;
    });
  }

  function updateSubmitButtonLabel(est) {
    if (!bookingSubmitBtn) return;
    if (bookingSubmitBtn.disabled) return;
    const estimate = est || catalog.calculateEstimate(bookingState.serviceId, bookingState.categoryId, getSelectedAddonsArray());
    bookingSubmitBtn.textContent = estimate.isQuoteOnly ? t('requestQuote') : t('requestBooking');
  }

  function renderAddonsSummaryList(listEl, itemizedAddons) {
    if (!listEl) return;
    listEl.innerHTML = '';
    if (!itemizedAddons || itemizedAddons.length === 0) {
      const li = document.createElement('li');
      li.className = 'muted-item';
      li.textContent = t('noneSelected');
      listEl.appendChild(li);
      return;
    }

    itemizedAddons.forEach((item) => {
      const li = document.createElement('li');
      const labelSpan = document.createElement('span');
      const qtySuffix = item.perSeat ? ` × ${item.quantity}` : '';
      labelSpan.textContent = `${getLocalizedAddonName(item.id)}${qtySuffix}`;
      const priceStrong = document.createElement('strong');
      priceStrong.textContent = item.isBasePrice
        ? `€${item.lineTotal} (${t('basePriceTag')})`
        : `€${item.lineTotal}`;
      li.append(labelSpan, priceStrong);
      listEl.appendChild(li);
    });
  }

  function updateSummary() {
    const est = catalog.calculateEstimate(
      bookingState.serviceId,
      bookingState.categoryId,
      getSelectedAddonsArray()
    );
    const serviceLabel = getLocalizedServiceName(bookingState.serviceId);
    const categoryLabel = getLocalizedCategoryName(bookingState.categoryId);
    const mainPriceLabel = est.isQuoteOnly
      ? t('priceOnRequest')
      : est.displayMainPrice || `€${est.mainServicePrice}`;
    const serviceLine = `${serviceLabel} — ${mainPriceLabel}`;
    const totalLabel = est.isQuoteOnly
      ? t('priceOnRequest')
      : est.displayEstimate || `€${est.totalPrice}`;
    const dateLabel = bookingState.date || t('selectDate');
    const timeLabel = bookingState.slot || t('pickSlot');

    let vatNoteText = t('summaryVatNote');
    if (est.isQuoteOnly && est.addonsTotal > 0) {
      vatNoteText = t('summaryXlAddonsNote', { addonsTotal: est.addonsTotal });
    } else if (est.isQuoteOnly) {
      vatNoteText = t('xlQuoteNote');
    } else if (est.isPriceRange && est.hasBasePriceAddons) {
      vatNoteText = `${t('xlQuoteNote')} ${t('summaryBaseAddonNote')}`;
    } else if (est.isPriceRange) {
      vatNoteText = t('xlQuoteNote');
    } else if (est.hasBasePriceAddons) {
      vatNoteText = `${t('summaryVatNote')} ${t('summaryBaseAddonNote')}`;
    }

    if (mobileRecapTotal) {
      mobileRecapTotal.textContent = totalLabel;
    }

    Object.values(summaryElements).forEach((target) => {
      if (target.service) target.service.textContent = serviceLine;
      if (target.vehicle) target.vehicle.textContent = categoryLabel;
      renderAddonsSummaryList(target.addonsList, est.itemizedAddons);
      if (target.date) target.date.textContent = dateLabel;
      if (target.time) target.time.textContent = timeLabel;
      if (target.price) target.price.textContent = totalLabel;
      if (target.vatNote) target.vatNote.textContent = vatNoteText;
    });

    updateSubmitButtonLabel(est);
  }

  function selectService(serviceId, options = {}) {
    if (!catalog.getService(serviceId)) return;
    bookingState.serviceId = serviceId;
    syncServiceControls();
    updateSummary();

    if (options.step) {
      currentBookingStep = options.step;
      renderBookingWizard();
    }
    if (options.scrollToBooking) {
      const contactSection = document.getElementById('contact');
      contactSection?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  function selectCategory(categoryId) {
    if (!catalog.getVehicleCategory(categoryId)) return;
    bookingState.categoryId = categoryId;
    syncServiceControls();
    updateSummary();
  }

  function toggleAddon(addonId) {
    const addon = catalog.getAddon(addonId);
    if (!addon) return;
    if (bookingState.addons.has(addon.id)) {
      bookingState.addons.delete(addon.id);
    } else {
      bookingState.addons.set(addon.id, addon.perSeat ? addon.minQuantity || 1 : 1);
    }
    syncAddonControls();
    updateSummary();
  }

  function setChildSeatCount(nextQty) {
    const addon = catalog.getAddon('child-seat');
    const min = addon?.minQuantity || 1;
    const max = addon?.maxQuantity || 6;
    const parsed = Math.floor(Number(nextQty) || min);
    const clamped = Math.min(max, Math.max(min, parsed));
    bookingState.addons.set('child-seat', clamped);
    syncAddonControls();
    updateSummary();
  }

  serviceCtaButtons.forEach((btn) => {
    btn.addEventListener('click', (event) => {
      event.preventDefault();
      selectService(btn.dataset.selectService, { scrollToBooking: true, step: 1 });
    });
  });

  serviceOptionButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      selectService(btn.dataset.serviceId);
    });
  });

  categoryOptionButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      selectCategory(btn.dataset.categoryId);
    });
  });

  addonToggleButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      toggleAddon(btn.dataset.addonToggle);
    });
  });

  addonStepOptions.forEach((opt) => {
    opt.addEventListener('click', (event) => {
      if (event.target.closest('[data-child-seat-stepper]')) {
        return;
      }
      toggleAddon(opt.dataset.addonId);
    });

    opt.addEventListener('keydown', (event) => {
      if (event.target.closest('[data-child-seat-stepper]')) {
        return;
      }
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        toggleAddon(opt.dataset.addonId);
      }
    });
  });

  document.querySelectorAll('[data-child-seat-stepper]').forEach((stepper) => {
    stepper.addEventListener('click', (event) => {
      event.stopPropagation();
    });

    const decBtn = stepper.querySelector('[data-child-seat-dec]');
    const incBtn = stepper.querySelector('[data-child-seat-inc]');

    if (decBtn) {
      decBtn.addEventListener('click', (event) => {
        event.stopPropagation();
        const current = bookingState.addons.get('child-seat') || 1;
        setChildSeatCount(current - 1);
      });
    }

    if (incBtn) {
      incBtn.addEventListener('click', (event) => {
        event.stopPropagation();
        const current = bookingState.addons.get('child-seat') || 1;
        setChildSeatCount(current + 1);
      });
    }
  });

  // 4-step Mobile Wizard
  function bookingStepLabel() {
    return t('stepProgress', {
      current: currentBookingStep,
      total: totalBookingSteps,
    });
  }

  function renderBookingWizard() {
    if (!bookingForm || !bookingWizardNav) return;
    const isMobileWizard = mobileBookingQuery.matches;
    bookingForm.classList.toggle('wizard-enabled', isMobileWizard);
    bookingWizardNav.hidden = !isMobileWizard;

    bookingStepElements.forEach((element) => {
      const isActive = Number(element.dataset.bookingStep) === currentBookingStep;
      element.classList.toggle('wizard-step-active', !isMobileWizard || isActive);
    });

    if (bookingBack) {
      bookingBack.disabled = currentBookingStep === 1;
    }
    if (bookingNext) {
      const hideNext = currentBookingStep >= totalBookingSteps;
      bookingNext.hidden = hideNext;
      bookingNext.setAttribute('aria-hidden', hideNext ? 'true' : 'false');
    }
    if (bookingStepProgress) {
      bookingStepProgress.textContent = bookingStepLabel();
    }
    if (bookingWizardMessage) {
      bookingWizardMessage.textContent = '';
    }
  }

  function scrollToCurrentBookingStep() {
    const activeStep = bookingForm?.querySelector(`[data-booking-step="${currentBookingStep}"]`);
    activeStep?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function canAdvanceBookingStep() {
    if (currentBookingStep === 1) {
      if (!bookingState.serviceId) {
        bookingWizardMessage.textContent = t('errorSelectService');
        return false;
      }
      if (!bookingState.categoryId) {
        bookingWizardMessage.textContent = t('errorSelectCategory');
        return false;
      }
    }
    if (currentBookingStep === 3) {
      if (!bookingState.date) {
        bookingWizardMessage.textContent = t('errorSelectDate');
        return false;
      }
      if (!bookingState.slot) {
        bookingWizardMessage.textContent = t('chooseSlotError');
        return false;
      }
    }
    return true;
  }

  if (bookingBack) {
    bookingBack.addEventListener('click', () => {
      currentBookingStep = Math.max(1, currentBookingStep - 1);
      renderBookingWizard();
      scrollToCurrentBookingStep();
    });
  }

  if (bookingNext) {
    bookingNext.addEventListener('click', () => {
      if (!canAdvanceBookingStep()) {
        return;
      }
      currentBookingStep = Math.min(totalBookingSteps, currentBookingStep + 1);
      renderBookingWizard();
      scrollToCurrentBookingStep();
    });
  }

  const handleBookingViewportChange = () => {
    currentBookingStep = Math.min(currentBookingStep, totalBookingSteps);
    renderBookingWizard();
  };

  if (typeof mobileBookingQuery.addEventListener === 'function') {
    mobileBookingQuery.addEventListener('change', handleBookingViewportChange);
  } else if (typeof mobileBookingQuery.addListener === 'function') {
    mobileBookingQuery.addListener(handleBookingViewportChange);
  }

  // Date & Slots (Europe/Luxembourg + single-hop nextAvailableDate)
  function setTodayMinimum(forceReset = false) {
    if (!dateSelect) return;
    const today = luxembourgTodayIso();
    const maxDate = addDaysIso(today, catalog.BOOKING_RULES.maxDaysAhead || 90);
    dateSelect.min = today;
    dateSelect.max = maxDate;
    if (forceReset || !dateSelect.value) {
      dateSelect.value = today;
    }
    bookingState.date = dateSelect.value;
  }

  function renderSlots() {
    if (!slotContainer) return;
    slotContainer.innerHTML = '';

    if (availableSlots.length === 0) {
      const reasonKey = currentUnavailableReason ? `slotReason_${currentUnavailableReason}` : 'slotReason_dayFull';
      const localizedReason = t(reasonKey);
      const primary = document.createElement('p');
      primary.className = 'slot-empty';
      primary.textContent = localizedReason === reasonKey ? t('slotReason_dayFull') : localizedReason;
      slotContainer.appendChild(primary);

      if (slotAvailabilityMessage) {
        const note = document.createElement('p');
        note.className = 'slot-empty slot-note';
        note.textContent = slotAvailabilityMessage;
        slotContainer.appendChild(note);
      }

      if (currentNextAvailableDate && currentNextAvailableDate !== bookingState.date) {
        const jumpBtn = document.createElement('button');
        jumpBtn.type = 'button';
        jumpBtn.className = 'slot-jump-btn';
        jumpBtn.textContent = t('slotJumpNextBtn', { date: currentNextAvailableDate });
        jumpBtn.addEventListener('click', () => {
          autoAdvancedFromDate = '';
          bookingState.date = currentNextAvailableDate;
          bookingState.slot = null;
          if (dateSelect) dateSelect.value = currentNextAvailableDate;
          updateSummary();
          loadAvailableSlots(currentNextAvailableDate, { autoAdvance: false });
        });
        slotContainer.appendChild(jumpBtn);
      } else if (!currentNextAvailableDate && currentUnavailableReason === 'dayFull') {
        const noneMsg = document.createElement('p');
        noneMsg.className = 'slot-empty';
        noneMsg.textContent = t('slotNoneInWindow');
        slotContainer.appendChild(noneMsg);
      }
      return;
    }

    if (autoAdvancedFromDate && bookingState.date && bookingState.date !== autoAdvancedFromDate) {
      const autoNote = document.createElement('p');
      autoNote.className = 'slot-empty slot-note';
      autoNote.textContent = t('slotAutoAdvancedNote', { date: bookingState.date });
      slotContainer.appendChild(autoNote);
    }

    if (slotAvailabilityMessage) {
      const msgEl = document.createElement('p');
      msgEl.className = 'slot-empty slot-note';
      msgEl.textContent = slotAvailabilityMessage;
      slotContainer.appendChild(msgEl);
    }

    availableSlots.forEach((slot) => {
      const slotButton = document.createElement('button');
      slotButton.type = 'button';
      slotButton.className = 'slot-chip';
      slotButton.textContent = slot;
      slotButton.dataset.slot = slot;
      const isSelected = bookingState.slot === slot;
      if (isSelected) {
        slotButton.classList.add('selected');
      }
      slotButton.setAttribute('aria-pressed', isSelected ? 'true' : 'false');

      slotButton.addEventListener('click', () => {
        bookingState.slot = slot;
        if (bookingWizardMessage) {
          bookingWizardMessage.textContent = '';
        }
        updateSummary();
        renderSlots();
      });

      slotContainer.appendChild(slotButton);
    });
  }

  async function loadAvailableSlots(date, options = {}) {
    const { autoAdvance = false } = options;
    if (!slotContainer) return;

    if (!date) {
      availableSlots = [];
      slotAvailabilityMessage = '';
      currentUnavailableReason = 'invalidDate';
      currentNextAvailableDate = null;
      renderSlots();
      return;
    }

    const requestId = ++slotRequestSeq;
    slotContainer.innerHTML = '';
    const loadingEl = document.createElement('p');
    loadingEl.className = 'slot-empty';
    loadingEl.textContent = t('slotLoading');
    slotContainer.appendChild(loadingEl);

    try {
      const response = await fetch(`/api/slots?date=${encodeURIComponent(date)}`);
      const data = await response.json();
      if (requestId !== slotRequestSeq) {
        return;
      }

      if (response.ok && Array.isArray(data.slots)) {
        if (
          data.slots.length === 0 &&
          autoAdvance &&
          data.nextAvailableDate &&
          data.nextAvailableDate !== date
        ) {
          autoAdvancedFromDate = date;
          bookingState.date = data.nextAvailableDate;
          bookingState.slot = null;
          if (dateSelect) {
            dateSelect.value = data.nextAvailableDate;
          }
          updateSummary();
          await loadAvailableSlots(data.nextAvailableDate, { autoAdvance: false });
          return;
        }

        availableSlots = data.slots;
        slotAvailabilityMessage = data.message || '';
        currentUnavailableReason = data.unavailableReason || data.reason || null;
        currentNextAvailableDate = data.nextAvailableDate || null;
      } else {
        availableSlots = [...timeSlots];
        slotAvailabilityMessage = '';
        currentUnavailableReason = null;
        currentNextAvailableDate = null;
      }
    } catch (_error) {
      if (requestId !== slotRequestSeq) {
        return;
      }
      availableSlots = [...timeSlots];
      slotAvailabilityMessage = '';
      currentUnavailableReason = null;
      currentNextAvailableDate = null;
    }

    if (!availableSlots.includes(bookingState.slot)) {
      bookingState.slot = null;
    }
    updateSummary();
    renderSlots();
  }

  if (dateSelect) {
    dateSelect.addEventListener('change', () => {
      autoAdvancedFromDate = '';
      bookingState.date = dateSelect.value;
      bookingState.slot = null;
      if (bookingWizardMessage) {
        bookingWizardMessage.textContent = '';
      }
      updateSummary();
      loadAvailableSlots(dateSelect.value, { autoAdvance: false });
    });
  }

  if (calendarToggle && dateSelect) {
    calendarToggle.addEventListener('click', () => {
      if (typeof dateSelect.showPicker === 'function') {
        dateSelect.showPicker();
      } else {
        dateSelect.focus();
      }
    });
  }

  // Modal & WhatsApp recap
  function appendModalSummaryRow(label, value) {
    const row = document.createElement('div');
    const span = document.createElement('span');
    span.textContent = label;
    const strong = document.createElement('strong');
    strong.textContent = value;
    row.append(span, strong);
    modalSummary.appendChild(row);
  }

  function closeBookingModal() {
    if (!bookingModal) return;
    bookingModal.classList.remove('open');
    bookingModal.setAttribute('aria-hidden', 'true');
    if (lastModalTrigger && typeof lastModalTrigger.focus === 'function') {
      lastModalTrigger.focus();
    }
  }

  function showBookingModal(booking, notificationSent) {
    if (!bookingModal || !modalSummary) return;
    lastModalTrigger = document.activeElement;

    if (booking.requestType === 'subscription') {
      const planLabel = getLocalizedSubscriptionName(booking.subscriptionId || booking.planId);
      const categoryLabel = getLocalizedCategoryName(booking.vehicleCategoryId || 'medium');
      const priceLabel = booking.requiresCustomQuote
        ? t('subContactForQuote')
        : `€${booking.monthlyPrice}${t('subPerMonth')} (${t('summaryVatNote')})`;

      if (modalEyebrow) {
        modalEyebrow.textContent = t('modalEyebrowSubscription');
      }
      if (modalName) {
        modalName.textContent = booking.name || '';
      }
      if (modalCopy) {
        modalCopy.textContent = t('modalSubscriptionNote');
      }

      modalSummary.innerHTML = '';
      appendModalSummaryRow(
        t('subSummaryPlanLabel'),
        `${planLabel} (€${booking.baseMonthlyPrice}${t('subPerMonth')})`
      );
      appendModalSummaryRow(t('subSummaryModelLabel'), booking.vehicleModel || '—');
      appendModalSummaryRow(t('summaryVehicle'), categoryLabel);
      appendModalSummaryRow(t('subSummaryPriceLabel'), priceLabel);
      appendModalSummaryRow(t('subLocationLabel'), booking.location || booking.address || '');

      const whatsappLines = [
        t('waTitleSubscription'),
        `${t('subSummaryPlanLabel')}: ${planLabel} (€${booking.baseMonthlyPrice}${t('subPerMonth')})`,
        `${t('subSummaryModelLabel')}: ${booking.vehicleModel || ''}`,
        `${t('summaryVehicle')}: ${categoryLabel}`,
        `${t('subSummaryPriceLabel')}: ${priceLabel}`,
        `${t('waCustomer')}: ${booking.name || ''}`,
        `${t('waPhone')}: ${booking.phone || ''}`,
        `${t('waEmail')}: ${booking.email || ''}`,
        `${t('waAddress')}: ${booking.location || booking.address || ''}`,
        booking.notes ? `${t('waNotes')}: ${booking.notes}` : '',
      ]
        .filter(Boolean)
        .join('\n');

      if (modalWhatsApp) {
        modalWhatsApp.href = `https://wa.me/${catalog.BUSINESS.whatsappNumber}?text=${encodeURIComponent(whatsappLines)}`;
      }

      bookingModal.classList.add('open');
      bookingModal.setAttribute('aria-hidden', 'false');
      modalDone?.focus();
      return;
    }

    const isQuote = Boolean(
      booking.isQuoteOnly ||
        booking.isQuote ||
        booking.requestType === 'quote'
    );
    const serviceLabel = getLocalizedServiceName(booking.serviceId || booking.serviceType);
    const categoryLabel = getLocalizedCategoryName(booking.vehicleCategoryId || booking.carSize);
    const mainPriceStr = isQuote
      ? t('priceOnRequest')
      : booking.displayMainPrice ||
        catalog.formatPriceValue(booking.mainServicePriceRange || booking.mainServicePrice, t('priceOnRequest'));
    const addonsArr = Array.isArray(booking.addons) ? booking.addons : [];
    const addonsText =
      addonsArr.length > 0
        ? addonsArr
            .map(
              (a) =>
                `${getLocalizedAddonName(a.id)}${a.perSeat ? ` × ${a.quantity}` : ''} (€${a.lineTotal}${a.isBasePrice ? ` ${t('basePriceTag')}` : ''})`
            )
            .join(', ')
        : t('noneSelected');
    const totalVal = isQuote
      ? t('priceOnRequest')
      : booking.displayEstimate ||
        catalog.formatPriceValue(booking.totalPriceRange || booking.totalPrice, t('priceOnRequest'));
    const totalStr = isQuote
      ? t('priceOnRequest')
      : `${totalVal} (${t('summaryVatNote')})`;

    if (modalEyebrow) {
      modalEyebrow.textContent = isQuote ? t('modalEyebrowQuote') : t('modalEyebrowBooking');
    }
    if (modalName) {
      modalName.textContent = booking.name || '';
    }
    if (modalCopy) {
      if (isQuote) {
        modalCopy.textContent = t('modalQuoteNote');
      } else {
        modalCopy.textContent = notificationSent ? t('modalSent') : t('modalSaved');
      }
    }

    const hasXlAddons = isQuote && Number(booking.addonsTotal) > 0;
    const xlAddonsNote = hasXlAddons
      ? t('summaryXlAddonsNote', { addonsTotal: booking.addonsTotal })
      : '';

    modalSummary.innerHTML = '';
    appendModalSummaryRow(t('summaryMainService'), `${serviceLabel} (${mainPriceStr})`);
    appendModalSummaryRow(t('summaryVehicle'), categoryLabel);
    appendModalSummaryRow(t('summaryAddons'), addonsText);
    appendModalSummaryRow(t('summaryDate'), booking.date || '');
    appendModalSummaryRow(t('summaryTime'), booking.time || '');
    appendModalSummaryRow(t('summaryEstimate'), xlAddonsNote ? `${totalStr} — ${xlAddonsNote}` : totalStr);

    const whatsappLines = [
      isQuote ? t('waTitleQuote') : t('waTitleBooking'),
      `${t('summaryMainService')}: ${serviceLabel} (${mainPriceStr})`,
      `${t('summaryVehicle')}: ${categoryLabel}`,
      `${t('summaryAddons')}: ${addonsText}`,
      `${t('summaryDate')}: ${booking.date || ''}`,
      `${t('summaryTime')}: ${booking.time || ''}`,
      `${t('summaryEstimate')}: ${totalStr}`,
      xlAddonsNote,
      `${t('waCustomer')}: ${booking.name || ''}`,
      `${t('waPhone')}: ${booking.phone || ''}`,
      `${t('waEmail')}: ${booking.email || ''}`,
      `${t('waAddress')}: ${booking.address || ''}`,
      booking.notes ? `${t('waNotes')}: ${booking.notes}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    if (modalWhatsApp) {
      modalWhatsApp.href = `https://wa.me/${catalog.BUSINESS.whatsappNumber}?text=${encodeURIComponent(whatsappLines)}`;
    }

    bookingModal.classList.add('open');
    bookingModal.setAttribute('aria-hidden', 'false');
    modalDone?.focus();
  }

  [modalClose, modalDone].forEach((button) => {
    button?.addEventListener('click', closeBookingModal);
  });

  if (bookingModal) {
    bookingModal.addEventListener('click', (event) => {
      if (event.target === bookingModal) {
        closeBookingModal();
      }
    });
  }

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      if (bookingModal?.classList.contains('open')) {
        closeBookingModal();
      } else if (navLinks?.classList.contains('open')) {
        setMenuOpen(false);
      }
    }
  });

  // Form submit -> POST /api/bookings
  if (bookingForm) {
    bookingForm.addEventListener('submit', async (event) => {
      event.preventDefault();

      const name = nameInput ? nameInput.value.trim() : '';
      const phone = phoneInput ? phoneInput.value.trim() : '';
      const email = emailInput ? emailInput.value.trim() : '';
      const address = addressInput ? addressInput.value.trim() : '';
      const notes = notesInput ? notesInput.value.trim() : '';
      const website = websiteInput ? websiteInput.value.trim() : '';

      const setError = (msg, targetStep = null) => {
        if (targetStep && mobileBookingQuery.matches) {
          currentBookingStep = targetStep;
          renderBookingWizard();
          scrollToCurrentBookingStep();
        }
        if (bookingMessage) {
          bookingMessage.textContent = msg;
          bookingMessage.className = 'booking-message error';
        }
        if (mobileBookingQuery.matches && bookingWizardMessage) {
          bookingWizardMessage.textContent = msg;
        }
      };

      if (!bookingState.serviceId) {
        setError(t('errorSelectService'), 1);
        return;
      }
      if (!bookingState.categoryId) {
        setError(t('errorSelectCategory'), 1);
        return;
      }
      if (!dateSelect?.value) {
        setError(t('errorSelectDate'), 3);
        return;
      }
      if (!bookingState.slot) {
        setError(t('chooseSlotError'), 3);
        return;
      }
      if (!name || !phone || !email || !address) {
        setError(t('errorRequiredFields'), 4);
        return;
      }
      if (!EMAIL_PATTERN.test(email)) {
        setError(t('errorInvalidEmail'), 4);
        return;
      }

      const childSeatQty = bookingState.addons.get('child-seat') || 0;
      const payload = {
        serviceId: bookingState.serviceId,
        vehicleCategoryId: bookingState.categoryId,
        addons: getSelectedAddonsArray(),
        ...(childSeatQty > 0 ? { childSeatCount: childSeatQty } : {}),
        date: dateSelect.value,
        time: bookingState.slot,
        name,
        phone,
        email,
        address,
        notes,
        language: getLang(),
        website,
      };

      const est = catalog.calculateEstimate(
        bookingState.serviceId,
        bookingState.categoryId,
        getSelectedAddonsArray()
      );

      if (bookingSubmitBtn) {
        bookingSubmitBtn.disabled = true;
        bookingSubmitBtn.textContent = t('sending');
      }
      if (bookingMessage) {
        bookingMessage.className = 'booking-message';
        bookingMessage.textContent = '';
      }

      try {
        const response = await fetch('/api/bookings', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });

        const contentType = response.headers.get('content-type') || '';
        let result = {};
        if (contentType.includes('application/json')) {
          result = await response.json().catch(() => ({}));
        } else {
          const text = await response.text().catch(() => '');
          result = { message: text };
        }

        if (response.status === 409) {
          bookingState.slot = null;
          updateSummary();
          await loadAvailableSlots(dateSelect.value, { autoAdvance: false });
          setError(t('errorSlotConflict'), 3);
          return;
        }

        if (response.status === 413) {
          setError(t('errorPayloadTooLarge'), 4);
          return;
        }

        if (!response.ok) {
          throw new Error(result.message || t('errorGenericSubmit'));
        }

        if (!result.booking) {
          if (bookingMessage) {
            bookingMessage.textContent = t('bookingSuccessBooking');
            bookingMessage.className = 'booking-message success';
          }
          bookingForm.reset();
          return;
        }

        const isQuote = Boolean(result.booking.isQuoteOnly || result.booking.requestType === 'quote');
        if (bookingMessage) {
          bookingMessage.textContent = isQuote ? t('bookingSuccessQuote') : t('bookingSuccessBooking');
          bookingMessage.className = 'booking-message success';
        }

        showBookingModal(result.booking, result.notificationSent);

        bookingForm.reset();
        bookingState.serviceId = catalog.FEATURED_SERVICE_ID || 'complete';
        bookingState.categoryId = catalog.VEHICLE_CATEGORIES[0]?.id || 'small';
        bookingState.addons.clear();
        bookingState.slot = null;
        autoAdvancedFromDate = '';
        currentBookingStep = 1;

        setTodayMinimum(true);
        syncServiceControls();
        syncAddonControls();
        updateSummary();
        renderBookingWizard();
        await loadAvailableSlots(dateSelect.value, { autoAdvance: true });
      } catch (error) {
        const details = String(error?.message || t('errorGenericSubmit'));
        if (bookingMessage) {
          bookingMessage.textContent = `${details} ${t('bookingSendFallback')}`;
          bookingMessage.className = 'booking-message error';
        }
      } finally {
        if (bookingSubmitBtn) {
          bookingSubmitBtn.disabled = false;
          updateSubmitButtonLabel();
        }
      }
    });
  }

  // Section 8 — The Maintenance Club Enquiry Form
  const subscriptionForm = document.getElementById('subscriptionForm');
  const subscriptionPlanInput = document.getElementById('subscriptionPlanInput');
  const subscriptionCategoryInput = document.getElementById('subscriptionCategoryInput');
  const subTierOptionButtons = document.querySelectorAll('#subTierOptions [data-sub-tier]');
  const subCategoryOptionButtons = document.querySelectorAll('#subCategoryOptions [data-sub-category]');
  const subCardCtaButtons = document.querySelectorAll('[data-select-subscription]');
  const subVehicleModelInput = document.getElementById('subVehicleModelInput');
  const subCustomQuoteNotice = document.getElementById('subCustomQuoteNotice');
  const subNameInput = document.getElementById('subNameInput');
  const subPhoneInput = document.getElementById('subPhoneInput');
  const subEmailInput = document.getElementById('subEmailInput');
  const subLocationInput = document.getElementById('subLocationInput');
  const subNotesInput = document.getElementById('subNotesInput');
  const subWebsiteInput = document.getElementById('subWebsiteInput');
  const subSummaryPlan = document.getElementById('subSummaryPlan');
  const subSummaryModel = document.getElementById('subSummaryModel');
  const subSummaryCategory = document.getElementById('subSummaryCategory');
  const subSummaryPrice = document.getElementById('subSummaryPrice');
  const subSummaryPriceNote = document.getElementById('subSummaryPriceNote');
  const subSubmitBtn = document.getElementById('subSubmitBtn');
  const subMessage = document.getElementById('subMessage');

  const subscriptionState = {
    planId: 'prestige',
    categoryId: 'medium',
  };

  function syncSubscriptionControls() {
    if (subscriptionPlanInput) {
      subscriptionPlanInput.value = subscriptionState.planId;
    }
    if (subscriptionCategoryInput) {
      subscriptionCategoryInput.value = subscriptionState.categoryId;
    }

    subTierOptionButtons.forEach((btn) => {
      const active = btn.dataset.subTier === subscriptionState.planId;
      btn.classList.toggle('selected', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });

    subCategoryOptionButtons.forEach((btn) => {
      const active = btn.dataset.subCategory === subscriptionState.categoryId;
      btn.classList.toggle('selected', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });

    const est =
      typeof catalog.calculateSubscriptionEstimate === 'function'
        ? catalog.calculateSubscriptionEstimate(subscriptionState.planId, subscriptionState.categoryId)
        : null;
    const planLabel = getLocalizedSubscriptionName(subscriptionState.planId);
    const categoryLabel = getLocalizedCategoryName(subscriptionState.categoryId);
    const basePrice = est?.baseMonthlyPrice || 119;
    const requiresCustomQuote = Boolean(
      est ? est.requiresCustomQuote : subscriptionState.categoryId === 'large-suv' || subscriptionState.categoryId === 'xl'
    );

    if (subCustomQuoteNotice) {
      subCustomQuoteNotice.hidden = !requiresCustomQuote;
    }
    if (subSummaryPlan) {
      subSummaryPlan.textContent = `${planLabel} — €${basePrice}${t('subPerMonth')}`;
    }
    if (subSummaryModel) {
      const modelVal = subVehicleModelInput ? subVehicleModelInput.value.trim() : '';
      subSummaryModel.textContent = modelVal || '—';
    }
    if (subSummaryCategory) {
      subSummaryCategory.textContent = categoryLabel;
    }
    if (subSummaryPrice) {
      subSummaryPrice.textContent = requiresCustomQuote
        ? t('subContactForQuote')
        : `€${basePrice}${t('subPerMonth')}`;
    }
    if (subSummaryPriceNote) {
      subSummaryPriceNote.textContent = requiresCustomQuote
        ? t('subCustomQuoteWarning')
        : t('subBaseNote');
    }
  }

  function selectSubscriptionPlan(planId, options = {}) {
    if (typeof catalog.getSubscription === 'function' && !catalog.getSubscription(planId)) return;
    subscriptionState.planId = planId;
    syncSubscriptionControls();
    if (options.scrollToForm) {
      const panel = document.getElementById('subscriptionEnquiryPanel');
      panel?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  function selectSubscriptionCategory(categoryId) {
    if (!catalog.getVehicleCategory(categoryId)) return;
    subscriptionState.categoryId = categoryId;
    syncSubscriptionControls();
  }

  subCardCtaButtons.forEach((btn) => {
    btn.addEventListener('click', (event) => {
      event.preventDefault();
      selectSubscriptionPlan(btn.dataset.selectSubscription, { scrollToForm: true });
    });
  });

  subTierOptionButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      selectSubscriptionPlan(btn.dataset.subTier);
    });
  });

  subCategoryOptionButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      selectSubscriptionCategory(btn.dataset.subCategory);
    });
  });

  if (subVehicleModelInput) {
    subVehicleModelInput.addEventListener('input', () => {
      syncSubscriptionControls();
    });
  }

  if (subscriptionForm) {
    subscriptionForm.addEventListener('submit', async (event) => {
      event.preventDefault();

      const vehicleModel = subVehicleModelInput ? subVehicleModelInput.value.trim() : '';
      const name = subNameInput ? subNameInput.value.trim() : '';
      const phone = subPhoneInput ? subPhoneInput.value.trim() : '';
      const email = subEmailInput ? subEmailInput.value.trim() : '';
      const location = subLocationInput ? subLocationInput.value.trim() : '';
      const notes = subNotesInput ? subNotesInput.value.trim() : '';
      const website = subWebsiteInput ? subWebsiteInput.value.trim() : '';

      const setSubError = (msg) => {
        if (subMessage) {
          subMessage.textContent = msg;
          subMessage.className = 'booking-message error';
        }
      };

      if (!subscriptionState.planId) {
        setSubError(t('errorSubPlan'));
        return;
      }
      if (!vehicleModel) {
        setSubError(t('errorSubVehicleModel'));
        return;
      }
      if (!subscriptionState.categoryId) {
        setSubError(t('errorSelectCategory'));
        return;
      }
      if (!name || !phone || !email || !location) {
        setSubError(t('errorRequiredFields'));
        return;
      }
      if (!EMAIL_PATTERN.test(email)) {
        setSubError(t('errorInvalidEmail'));
        return;
      }

      const payload = {
        planId: subscriptionState.planId,
        vehicleModel,
        vehicleCategoryId: subscriptionState.categoryId,
        name,
        phone,
        email,
        location,
        notes,
        language: getLang(),
        website,
      };

      if (subSubmitBtn) {
        subSubmitBtn.disabled = true;
        subSubmitBtn.textContent = t('sending');
      }
      if (subMessage) {
        subMessage.className = 'booking-message';
        subMessage.textContent = '';
      }

      try {
        const response = await fetch('/api/subscriptions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });

        const contentType = response.headers.get('content-type') || '';
        let result = {};
        if (contentType.includes('application/json')) {
          result = await response.json().catch(() => ({}));
        } else {
          const text = await response.text().catch(() => '');
          result = { message: text };
        }

        if (!response.ok) {
          throw new Error(result.message || t('errorGenericSubmit'));
        }

        if (subMessage) {
          subMessage.textContent = t('subSuccessMessage');
          subMessage.className = 'booking-message success';
        }

        if (result.subscription) {
          showBookingModal(result.subscription, result.notificationSent);
        }

        subscriptionForm.reset();
        subscriptionState.planId = 'prestige';
        subscriptionState.categoryId = 'medium';
        syncSubscriptionControls();
      } catch (error) {
        const details = String(error?.message || t('errorGenericSubmit'));
        setSubError(`${details} ${t('bookingSendFallback')}`);
      } finally {
        if (subSubmitBtn) {
          subSubmitBtn.disabled = false;
          subSubmitBtn.textContent = t('subSubmitBtn');
        }
      }
    });
  }

  // Language switching
  languageButtons.forEach((button) => {
    button.addEventListener('click', () => {
      i18n.applyLanguage(button.dataset.lang);
    });
  });

  i18n.onChange(() => {
    renderSubscriptions();
    syncSubscriptionControls();
    syncServiceControls();
    syncAddonControls();
    updateSummary();
    renderSlots();
    renderBookingWizard();
  });

  // Initial bootstrap
  setTodayMinimum(true);
  i18n.applyLanguage(i18n.getLanguage(), { persist: false });
  renderSubscriptions();
  syncSubscriptionControls();
  syncServiceControls();
  syncAddonControls();
  updateSummary();
  renderBookingWizard();
  loadResultsGallery();
  loadAvailableSlots(dateSelect?.value || luxembourgTodayIso(), { autoAdvance: true });
});
