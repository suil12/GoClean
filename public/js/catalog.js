/*
 * GoClean Lux — single source of truth for services, vehicle categories,
 * optional add-ons, The Maintenance Club subscriptions, VAT-inclusive EUR
 * pricing, booking rules, and gallery results.
 *
 * Loaded by the browser (window.GoCleanCatalog) AND required by Node / Netlify
 * functions (module.exports), ensuring client estimates and server-side
 * validation always use identical rules and prices.
 */
(function (root, factory) {
  const catalog = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = catalog;
  } else {
    root.GoCleanCatalog = catalog;
  }
})(typeof self !== 'undefined' ? self : this, function () {
  const BUSINESS = {
    name: 'GoClean Lux',
    siteUrl: 'https://goclean.lu',
    email: 'contact@goclean.lu',
    phoneDisplay: '+352 661 920 598',
    phoneE164: '+352661920598',
    whatsappNumber: '352661920598',
    instagramUrl: 'https://www.instagram.com/gocleanlux/',
    // OWNER TODO: paste your Google Business Profile review link once available.
    googleReviewsUrl: '',
    serviceArea: [
      'Luxembourg City',
      'Kirchberg',
      'Strassen',
      'Bertrange',
      'Hesperange',
      'Esch-sur-Alzette',
    ],
    slogan: {
      en: 'Home. Office. Anywhere. We Come to You.',
      fr: 'Domicile. Bureau. Partout. Nous venons à vous.',
      de: 'Zuhause. Büro. Überall. Wir kommen zu Ihnen.',
    },
  };

  const BOOKING_RULES = {
    firstSlotHour: 9,
    lastSlotHour: 16,
    windowHours: 3,
    minLeadHours: 2,
    maxDaysAhead: 90,
    timeZone: 'Europe/Luxembourg',
  };

  const VEHICLE_CATEGORIES = [
    {
      id: 'small',
      name: 'Small',
      label: {
        en: 'Small',
        fr: 'Citadine / Petite',
        de: 'Kleinwagen',
      },
      description: {
        en: 'Compact city cars & superminis',
        fr: 'Citadines & compactes urbaines',
        de: 'Kleinst- & Kleinwagen',
      },
      examples: 'Fiat 500, Smart, MINI, VW Polo, Renault Clio',
      isQuote: false,
      quoteOnly: false,
    },
    {
      id: 'medium',
      name: 'Medium',
      label: {
        en: 'Medium',
        fr: 'Berline / Moyenne',
        de: 'Mittelklasse',
      },
      description: {
        en: 'Compact hatchbacks & small sedans',
        fr: 'Berlines compactes',
        de: 'Kompaktklasse',
      },
      examples: 'VW Golf, Mercedes A-Class, BMW 1 Series, Audi A3',
      isQuote: false,
      quoteOnly: false,
    },
    {
      id: 'large-suv',
      name: 'Large / SUV',
      label: {
        en: 'Large / SUV',
        fr: 'Grand format / SUV',
        de: 'Großwagen / SUV',
      },
      description: {
        en: 'Executive sedans, estates & standard/large SUVs',
        fr: 'Routières, breaks & SUV',
        de: 'Limousinen, Kombis & SUVs',
      },
      examples: 'Audi A6, BMW 3 Series, Volvo XC40, VW Tiguan, Audi Q8',
      isQuote: false,
      quoteOnly: false,
    },
    {
      id: 'xl',
      name: 'XL',
      label: {
        en: 'XL',
        fr: 'XL',
        de: 'XL',
      },
      description: {
        en: 'Extra-large SUVs, 7-seaters, MPVs & vans',
        fr: 'Très grands SUV, 7 places & vans',
        de: 'Großraum-SUVs, 7-Sitzer & Vans',
      },
      examples: 'Mercedes V-Class, VW Multivan / Transporter, 7-seaters & vans',
      isQuote: false,
      quoteOnly: false,
    },
  ];

  const SERVICES = [
    {
      id: 'refresh',
      name: 'GoClean Refresh',
      image: '/img/packages/refresh.jpg',
      featured: false,
      badge: null,
      prices: {
        small: 49,
        medium: 64,
        'large-suv': 74,
        xl: 94,
      },
      label: {
        en: 'GoClean Refresh',
        fr: 'GoClean Refresh',
        de: 'GoClean Refresh',
      },
      tagline: {
        en: 'Exterior cleaning.',
        fr: 'Nettoyage extérieur.',
        de: 'Außenreinigung.',
      },
      description: {
        en: 'Exterior cleaning.',
        fr: 'Nettoyage extérieur.',
        de: 'Außenreinigung.',
      },
      includes: {
        en: [
          'Pre-rinse and snow foam',
          'Gentle hand wash',
          'Wheel and tire cleaning',
        ],
        fr: [
          'Pré-rinçage et snow foam',
          'Lavage doux à la main',
          'Nettoyage des jantes et pneus',
        ],
        de: [
          'Vorwäsche und Snow Foam',
          'Schonende Handwäsche',
          'Felgen- und Reifenreinigung',
        ],
      },
    },
    {
      id: 'revive',
      name: 'GoClean Revive',
      image: '/img/packages/revive.jpg',
      featured: false,
      badge: null,
      prices: {
        small: 69,
        medium: 89,
        'large-suv': 109,
        xl: { min: 119, max: 149 },
      },
      label: {
        en: 'GoClean Revive',
        fr: 'GoClean Revive',
        de: 'GoClean Revive',
      },
      tagline: {
        en: 'Deep interior cleaning.',
        fr: 'Nettoyage intérieur en profondeur.',
        de: 'Gründliche Innenraumreinigung.',
      },
      description: {
        en: 'Deep interior cleaning.',
        fr: 'Nettoyage intérieur en profondeur.',
        de: 'Gründliche Innenraumreinigung.',
      },
      includes: {
        en: [
          'Thorough cabin vacuuming',
          'Deep plastics, trim and console cleaning',
          'Interior glass and door sills',
        ],
        fr: [
          'Aspiration complète de l’habitacle',
          'Nettoyage en profondeur des plastiques et garnitures',
          'Vitres intérieures et seuils de portes',
        ],
        de: [
          'Gründliches Aussaugen des Innenraums',
          'Tiefenreinigung von Kunststoffen und Verkleidungen',
          'Innenscheiben und Einstiegsleisten',
        ],
      },
    },
    {
      id: 'complete',
      name: 'GoClean Complete',
      image: '/img/packages/complete.jpg',
      featured: true,
      badge: 'mostBooked',
      prices: {
        small: 99,
        medium: 119,
        'large-suv': 139,
        xl: { min: 169, max: 219 },
      },
      label: {
        en: 'GoClean Complete',
        fr: 'GoClean Complete',
        de: 'GoClean Complete',
      },
      tagline: {
        en: 'Complete deep interior and exterior cleaning.',
        fr: 'Nettoyage complet en profondeur intérieur et extérieur.',
        de: 'Komplette Tiefenreinigung für Innen und Außen.',
      },
      description: {
        en: 'Complete deep interior and exterior cleaning.',
        fr: 'Nettoyage complet en profondeur intérieur et extérieur.',
        de: 'Komplette Tiefenreinigung für Innen und Außen.',
      },
      includes: {
        en: [
          'Full exterior hand wash and wheel care',
          'Deep interior cleaning and vacuuming',
          'Interior and exterior glass plus door jambs',
        ],
        fr: [
          'Lavage extérieur complet à la main et soin des jantes',
          'Nettoyage intérieur en profondeur et aspiration',
          'Vitres intérieures/extérieures et contours de portes',
        ],
        de: [
          'Komplette Außenhandwäsche und Felgenpflege',
          'Gründliche Innenraumreinigung und Aussaugen',
          'Innen- und Außenscheiben sowie Türfalze',
        ],
      },
    },
  ];

  const ADDONS = [
    {
      id: 'odour-treatment',
      name: 'Odour Treatment',
      price: 20,
      pricingType: 'flat',
      perSeat: false,
      isBasePrice: false,
      displayPriceMode: 'fixed',
      label: {
        en: 'Odour Treatment',
        fr: 'Traitement des odeurs',
        de: 'Geruchsbehandlung',
      },
      description: {
        en: 'Treatment designed to help eliminate unwanted vehicle odours.',
        fr: 'Traitement conçu pour aider à éliminer les odeurs indésirables dans le véhicule.',
        de: 'Behandlung zur Beseitigung unerwünschter Fahrzeuggerüche.',
      },
    },
    {
      id: 'engine-bay',
      name: 'Engine Bay Cleaning',
      price: 30,
      pricingType: 'flat',
      perSeat: false,
      isBasePrice: false,
      displayPriceMode: 'fixed',
      label: {
        en: 'Engine Bay Cleaning',
        fr: 'Nettoyage du compartiment moteur',
        de: 'Motorraumreinigung',
      },
      description: {
        en: 'Careful cleaning of the engine compartment.',
        fr: 'Nettoyage soigné du compartiment moteur.',
        de: 'Sorgfältige Reinigung des Motorraums.',
      },
    },
    {
      id: 'deep-seat-extraction',
      name: 'Deep Seat Extraction',
      price: 30,
      pricingType: 'flat',
      perSeat: false,
      isBasePrice: false,
      displayPriceMode: 'fixed',
      label: {
        en: 'Deep Seat Extraction',
        fr: 'Extraction en profondeur des sièges',
        de: 'Tiefenextraktion der Stoffsitze',
      },
      description: {
        en: 'Deep extraction cleaning for fabric seats.',
        fr: 'Nettoyage par extraction en profondeur pour sièges en tissu.',
        de: 'Tiefenreinigung per Extraktion für Stoffsitze.',
      },
    },
    {
      id: 'leather-treatment',
      name: 'Leather Treatment',
      price: 30,
      pricingType: 'flat',
      perSeat: false,
      isBasePrice: false,
      displayPriceMode: 'fixed',
      label: {
        en: 'Leather Treatment',
        fr: 'Soin du cuir',
        de: 'Lederpflege',
      },
      description: {
        en: 'Cleaning and conditioning of leather surfaces.',
        fr: 'Nettoyage et soin nourrissant des surfaces en cuir.',
        de: 'Reinigung und Pflege von Lederoberflächen.',
      },
    },
    {
      id: 'child-seat',
      name: 'Child Seat Cleaning',
      price: 15,
      pricingType: 'per_unit',
      perSeat: true,
      isBasePrice: true,
      displayPriceMode: 'to_be_calculated',
      minQuantity: 1,
      maxQuantity: 6,
      label: {
        en: 'Child Seat Cleaning',
        fr: 'Nettoyage de siège enfant',
        de: 'Kindersitzreinigung',
      },
      description: {
        en: 'Additional cleaning for child seats, priced individually.',
        fr: 'Nettoyage complémentaire pour sièges enfants, tarifé à l’unité.',
        de: 'Zusätzliche Reinigung für Kindersitze, einzeln berechnet.',
      },
    },
    {
      id: 'pet-hair',
      name: 'Pet Hair Removal',
      price: 25,
      pricingType: 'flat',
      perSeat: false,
      isBasePrice: true,
      displayPriceMode: 'to_be_calculated',
      label: {
        en: 'Pet Hair Removal',
        fr: 'Élimination des poils d’animaux',
        de: 'Tierhaarentfernung',
      },
      description: {
        en: 'Additional removal of embedded animal hair.',
        fr: 'Élimination complémentaire des poils d’animaux incrustés.',
        de: 'Zusätzliche Entfernung festsitzender Tierhaare.',
      },
    },
  ];

  const FEATURED_SERVICE_ID = 'complete';
  const FEATURED_PACKAGE_ID = FEATURED_SERVICE_ID;

  // The Maintenance Club — Monthly Subscription Plans (based on one Medium vehicle, VAT-inclusive)
  const SUBSCRIPTIONS = [
    {
      id: 'essential',
      name: 'Essential',
      price: 69,
      billingPeriod: 'month',
      visitsPerMonth: 1,
      baseVehicleCategoryId: 'medium',
      featured: false,
      isPremium: false,
      label: {
        en: 'Essential',
        fr: 'Essential',
        de: 'Essential',
      },
      includes: {
        en: [
          'One maintenance cleaning visit per month.',
          'Regular exterior maintenance cleaning.',
          'Basic interior maintenance cleaning.',
          "General upkeep of the vehicle's cleanliness.",
        ],
        fr: [
          'Une visite d’entretien par mois.',
          'Nettoyage extérieur d’entretien régulier.',
          'Nettoyage intérieur d’entretien essentiel.',
          'Maintien général de la propreté du véhicule.',
        ],
        de: [
          'Ein Unterhaltsreinigungs-Termin pro Monat.',
          'Regelmäßige Außen-Unterhaltsreinigung.',
          'Basis-Innenraum-Unterhaltsreinigung.',
          'Allgemeine Werterhaltung der Fahrzeugsauberkeit.',
        ],
      },
    },
    {
      id: 'plus',
      name: 'Plus',
      price: 89,
      billingPeriod: 'month',
      visitsPerMonth: 1,
      baseVehicleCategoryId: 'medium',
      featured: false,
      isPremium: false,
      label: {
        en: 'Plus',
        fr: 'Plus',
        de: 'Plus',
      },
      includes: {
        en: [
          'One enhanced maintenance cleaning visit per month.',
          'Exterior maintenance cleaning.',
          'More detailed interior cleaning.',
          'Additional attention to frequently used surfaces and areas.',
        ],
        fr: [
          'Une visite d’entretien renforcé par mois.',
          'Nettoyage extérieur d’entretien.',
          'Nettoyage intérieur plus détaillé.',
          'Attention supplémentaire aux surfaces et zones fréquemment utilisées.',
        ],
        de: [
          'Ein erweiterter Unterhaltsreinigungs-Termin pro Monat.',
          'Außen-Unterhaltsreinigung.',
          'Detailliertere Innenraumreinigung.',
          'Zusätzliche Pflege stark beanspruchter Flächen und Bereiche.',
        ],
      },
    },
    {
      id: 'prestige',
      name: 'Prestige',
      price: 119,
      billingPeriod: 'month',
      visitsPerMonth: 1,
      baseVehicleCategoryId: 'medium',
      featured: true,
      isPremium: true,
      label: {
        en: 'Prestige',
        fr: 'Prestige',
        de: 'Prestige',
      },
      includes: {
        en: [
          'One premium maintenance cleaning visit per month.',
          'Thorough exterior maintenance cleaning.',
          'Detailed interior maintenance.',
          "Additional attention to the vehicle's overall presentation and finish.",
        ],
        fr: [
          'Une visite d’entretien premium par mois.',
          'Nettoyage extérieur d’entretien approfondi.',
          'Entretien intérieur détaillé.',
          'Soin particulier apporté à la présentation générale et aux finitions.',
        ],
        de: [
          'Ein Premium-Unterhaltsreinigungs-Termin pro Monat.',
          'Gründliche Außen-Unterhaltsreinigung.',
          'Detaillierte Innenraumpflege.',
          'Besondere Aufmerksamkeit für Gesamtbild und Finish des Fahrzeugs.',
        ],
      },
    },
  ];

  const RESULTS = [1, 3, 4, 5, 6, 8, 12, 14].map((n) => ({
    order: n,
    before: `/img/work/before${n}.jpg`,
    after: `/img/work/after${n}.jpg`,
    packageId: null,
  }));

  function normalizeToken(value) {
    return String(value || '')
      .trim()
      .toLowerCase()
      .replace(/[\s_/]+/g, '-');
  }

  function isPriceRangeObject(value) {
    return Boolean(
      value &&
        typeof value === 'object' &&
        typeof value.min === 'number' &&
        typeof value.max === 'number'
    );
  }

  function formatPriceValue(value, fallback = 'Price on request') {
    if (typeof value === 'number' && Number.isFinite(value)) {
      return `€${value}`;
    }
    if (isPriceRangeObject(value)) {
      return `€${value.min}–€${value.max}`;
    }
    return fallback;
  }

  function getService(id) {
    const target = String(id || '').trim();
    return SERVICES.find((service) => service.id === target) || null;
  }

  function findService(value) {
    const raw = String(value || '').trim().toLowerCase();
    if (!raw) return null;
    const token = normalizeToken(raw);
    return (
      SERVICES.find(
        (service) =>
          service.id === raw ||
          service.id === token ||
          service.name.toLowerCase() === raw ||
          normalizeToken(service.name) === token ||
          service.id === token.replace(/^goclean-/, '')
      ) || null
    );
  }

  function getSubscription(id) {
    const target = String(id || '').trim();
    return SUBSCRIPTIONS.find((plan) => plan.id === target) || null;
  }

  function findSubscription(value) {
    const raw = String(value || '').trim().toLowerCase();
    if (!raw) return null;
    const token = normalizeToken(raw);
    return (
      SUBSCRIPTIONS.find(
        (plan) =>
          plan.id === raw ||
          plan.id === token ||
          plan.name.toLowerCase() === raw ||
          normalizeToken(plan.name) === token
      ) || null
    );
  }

  function getVehicleCategory(id) {
    const target = String(id || '').trim();
    return VEHICLE_CATEGORIES.find((category) => category.id === target) || null;
  }

  function findVehicleCategory(value) {
    const raw = String(value || '').trim();
    if (!raw) return null;
    const lower = raw.toLowerCase();
    const token = normalizeToken(raw);
    const compact = lower.replace(/[\s_/-]+/g, '');

    if (token === 'large-suv' || compact === 'largesuv') {
      return getVehicleCategory('large-suv');
    }

    return (
      VEHICLE_CATEGORIES.find(
        (category) =>
          category.id.toLowerCase() === lower ||
          category.id === token ||
          category.name.toLowerCase() === lower ||
          normalizeToken(category.name) === token
      ) || null
    );
  }

  function getAddon(id) {
    const raw = String(id || '').trim();
    if (!raw) return null;
    const lower = raw.toLowerCase();
    const token = normalizeToken(raw);

    if (token === 'pet-hair-removal') {
      return ADDONS.find((addon) => addon.id === 'pet-hair') || null;
    }
    if (token === 'child-seat-cleaning') {
      return ADDONS.find((addon) => addon.id === 'child-seat') || null;
    }

    return (
      ADDONS.find(
        (addon) =>
          addon.id === lower ||
          addon.id === token ||
          addon.name.toLowerCase() === lower ||
          normalizeToken(addon.name) === token
      ) || null
    );
  }

  function normalizeAddons(input) {
    if (!input) return [];

    let entries = [];
    if (Array.isArray(input)) {
      entries = input.map((item) => {
        if (typeof item === 'string') {
          return { id: item, quantity: 1 };
        }
        if (item && typeof item === 'object') {
          return {
            id: item.id || item.addonId || item.name,
            quantity: item.quantity ?? item.qty ?? item.count ?? 1,
            selected: item.selected,
          };
        }
        return null;
      });
    } else if (typeof input === 'object') {
      entries = Object.entries(input).map(([id, value]) => {
        if (value === false || value === null || value === undefined || value === '' || value === 0) {
          return null;
        }
        if (typeof value === 'number') {
          if (!Number.isFinite(value) || value <= 0) {
            return null;
          }
          return {
            id,
            quantity: value,
          };
        }
        if (typeof value === 'string') {
          const trimmed = value.trim();
          if (!trimmed || trimmed.toLowerCase() === 'false') {
            return null;
          }
          const parsed = Number(trimmed);
          if (Number.isFinite(parsed)) {
            if (parsed <= 0) {
              return null;
            }
            return {
              id,
              quantity: parsed,
            };
          }
          return {
            id,
            quantity: 1,
          };
        }
        if (typeof value === 'object') {
          return {
            id: value.id || id,
            quantity: value.quantity ?? value.qty ?? value.count ?? 1,
            selected: value.selected,
          };
        }
        return {
          id,
          quantity: 1,
        };
      });
    }

    const byId = new Map();
    entries.forEach((entry) => {
      if (!entry || entry.selected === false) return;
      const addon = getAddon(entry.id);
      if (!addon) return;

      let quantity = 1;
      if (addon.perSeat) {
        const min = addon.minQuantity || 1;
        const max = addon.maxQuantity || 6;
        const parsed = Number(entry.quantity);
        const integer = Number.isFinite(parsed) ? Math.floor(parsed) : min;
        quantity = Math.min(max, Math.max(min, integer));
      }

      byId.set(addon.id, {
        id: addon.id,
        name: addon.name,
        label: addon.label,
        unitPrice: addon.price,
        price: addon.price,
        pricingType: addon.pricingType,
        perSeat: Boolean(addon.perSeat),
        isBasePrice: Boolean(addon.isBasePrice),
        displayPriceMode: addon.displayPriceMode || 'fixed',
        quantity,
        lineTotal: addon.price * quantity,
      });
    });

    return Array.from(byId.values());
  }

  function calculateEstimate(serviceOrOptions, categoryIdArg, addonsArg) {
    let serviceInput = serviceOrOptions;
    let categoryInput = categoryIdArg;
    let addonsInput = addonsArg;

    if (serviceOrOptions && typeof serviceOrOptions === 'object' && !Array.isArray(serviceOrOptions)) {
      serviceInput = serviceOrOptions.serviceId || serviceOrOptions.packageId || serviceOrOptions.service;
      categoryInput = serviceOrOptions.categoryId || serviceOrOptions.vehicleCategoryId || serviceOrOptions.carSize;
      addonsInput = serviceOrOptions.addons;
    }

    const service = findService(serviceInput);
    const category = findVehicleCategory(categoryInput);

    if (!service || !category) {
      return {
        valid: false,
        isQuoteOnly: false,
        isQuote: false,
        isPriceRange: false,
        hasBasePriceAddons: false,
        currency: 'EUR',
        vatIncluded: true,
        serviceId: service ? service.id : null,
        packageId: service ? service.id : null,
        vehicleCategoryId: category ? category.id : null,
        mainServicePrice: null,
        mainServicePriceRange: null,
        basePrice: null,
        itemizedAddons: [],
        addonsTotal: 0,
        totalPrice: null,
        totalPriceRange: null,
        displayMainPrice: null,
        displayEstimate: null,
      };
    }

    const itemizedAddons = normalizeAddons(addonsInput);
    const addonsTotal = itemizedAddons.reduce((sum, item) => sum + item.lineTotal, 0);
    const hasBasePriceAddons = itemizedAddons.some((item) => Boolean(item.isBasePrice));
    const rawPrice = service.prices[category.id];

    if (isPriceRangeObject(rawPrice)) {
      const mainRange = { min: rawPrice.min, max: rawPrice.max };
      const totalRange = { min: rawPrice.min + addonsTotal, max: rawPrice.max + addonsTotal };
      return {
        valid: true,
        isQuoteOnly: false,
        isQuote: false,
        isPriceRange: true,
        hasBasePriceAddons,
        currency: 'EUR',
        vatIncluded: true,
        serviceId: service.id,
        packageId: service.id,
        vehicleCategoryId: category.id,
        mainServicePrice: null,
        mainServicePriceRange: mainRange,
        basePrice: null,
        itemizedAddons,
        addonsTotal,
        totalPrice: null,
        totalPriceRange: totalRange,
        displayMainPrice: `€${mainRange.min}–€${mainRange.max}`,
        displayEstimate: `€${totalRange.min}–€${totalRange.max}`,
      };
    }

    if (typeof rawPrice === 'number' && Number.isFinite(rawPrice)) {
      const totalPrice = rawPrice + addonsTotal;
      return {
        valid: true,
        isQuoteOnly: false,
        isQuote: false,
        isPriceRange: false,
        hasBasePriceAddons,
        currency: 'EUR',
        vatIncluded: true,
        serviceId: service.id,
        packageId: service.id,
        vehicleCategoryId: category.id,
        mainServicePrice: rawPrice,
        mainServicePriceRange: null,
        basePrice: rawPrice,
        itemizedAddons,
        addonsTotal,
        totalPrice,
        totalPriceRange: null,
        displayMainPrice: `€${rawPrice}`,
        displayEstimate: `€${totalPrice}`,
      };
    }

    return {
      valid: true,
      isQuoteOnly: true,
      isQuote: true,
      isPriceRange: false,
      hasBasePriceAddons,
      currency: 'EUR',
      vatIncluded: true,
      serviceId: service.id,
      packageId: service.id,
      vehicleCategoryId: category.id,
      mainServicePrice: null,
      mainServicePriceRange: null,
      basePrice: null,
      itemizedAddons,
      addonsTotal,
      totalPrice: null,
      totalPriceRange: null,
      displayMainPrice: 'Price on request',
      displayEstimate: 'Price on request',
    };
  }

  function calculateSubscriptionEstimate(planOrOptions, categoryIdArg) {
    let planInput = planOrOptions;
    let categoryInput = categoryIdArg;

    if (planOrOptions && typeof planOrOptions === 'object') {
      planInput = planOrOptions.subscriptionId || planOrOptions.planId || planOrOptions.tier || planOrOptions.id;
      categoryInput = planOrOptions.vehicleCategoryId || planOrOptions.categoryId || planOrOptions.carSize;
    }

    const plan = findSubscription(planInput);
    const category = findVehicleCategory(categoryInput);

    if (!plan || !category) {
      return {
        valid: false,
        subscriptionId: plan ? plan.id : null,
        subscriptionName: plan ? plan.name : null,
        vehicleCategoryId: category ? category.id : null,
        vehicleCategoryName: category ? category.name : null,
        baseMonthlyPrice: plan ? plan.price : null,
        monthlyPrice: null,
        requiresCustomQuote: false,
        currency: 'EUR',
        vatIncluded: true,
        visitsPerMonth: plan ? plan.visitsPerMonth : 1,
        displayEstimate: null,
      };
    }

    // Displayed prices are based on one Medium vehicle; Large / SUV and XL require custom quote confirmation.
    const requiresCustomQuote = category.id === 'large-suv' || category.id === 'xl';

    return {
      valid: true,
      subscriptionId: plan.id,
      subscriptionName: plan.name,
      vehicleCategoryId: category.id,
      vehicleCategoryName: category.name,
      baseMonthlyPrice: plan.price,
      monthlyPrice: requiresCustomQuote ? null : plan.price,
      requiresCustomQuote,
      currency: 'EUR',
      vatIncluded: true,
      visitsPerMonth: plan.visitsPerMonth,
      displayEstimate: requiresCustomQuote ? 'Contact us for a quote' : `€${plan.price}/month`,
    };
  }

  function timeSlots() {
    const slots = [];
    for (let hour = BOOKING_RULES.firstSlotHour; hour <= BOOKING_RULES.lastSlotHour; hour += 1) {
      const end = hour + BOOKING_RULES.windowHours;
      slots.push(`${String(hour).padStart(2, '0')}:00 - ${String(end).padStart(2, '0')}:00`);
    }
    return slots;
  }

  return {
    BUSINESS,
    BOOKING_RULES,
    VEHICLE_CATEGORIES,
    VEHICLE_SIZES: VEHICLE_CATEGORIES,
    SERVICES,
    PACKAGES: SERVICES,
    ADDONS,
    FEATURED_SERVICE_ID,
    FEATURED_PACKAGE_ID,
    SUBSCRIPTIONS,
    RESULTS,
    isPriceRangeObject,
    formatPriceValue,
    getService,
    getPackage: getService,
    findService,
    findPackage: findService,
    findPackageByName: findService,
    getSubscription,
    findSubscription,
    getVehicleCategory,
    getVehicleSize: getVehicleCategory,
    findVehicleCategory,
    findVehicleSize: findVehicleCategory,
    getAddon,
    normalizeAddons,
    calculateEstimate,
    estimate: calculateEstimate,
    calculateSubscriptionEstimate,
    timeSlots,
  };
});
