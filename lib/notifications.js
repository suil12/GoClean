/*
 * Booking notifications for the owner. Every channel is optional and only runs
 * when its environment variables are configured (see .env.example).
 * Errors are logged server-side and never shown to customers.
 */
const net = require('net');
const tls = require('tls');

function clean(value) {
  return String(value || '').trim();
}

function formatAddonsList(addons) {
  if (!Array.isArray(addons) || addons.length === 0) {
    return 'None';
  }
  return addons
    .map((addon) => {
      if (!addon) return null;
      if (typeof addon === 'string') return addon;
      const name = clean(addon.name || addon.id);
      if (!name) return null;
      const qty = Number(addon.quantity || 1);
      const price = addon.lineTotal ?? (typeof addon.price === 'number' ? addon.price * qty : null);
      const qtyText = addon.perSeat || qty > 1 ? ` x${qty}` : '';
      const isBase = Boolean(addon.isBasePrice || addon.id === 'child-seat' || addon.id === 'pet-hair');
      const priceText = typeof price === 'number' ? ` (€${price}${isBase ? ' base' : ''})` : '';
      return `${name}${qtyText}${priceText}`;
    })
    .filter(Boolean)
    .join(', ') || 'None';
}

function isSubscriptionBooking(booking) {
  return Boolean(booking && booking.requestType === 'subscription');
}

function isQuoteBooking(booking) {
  return Boolean(
    booking &&
      !isSubscriptionBooking(booking) &&
      (booking.isQuoteOnly ||
        booking.isQuote ||
        booking.requestType === 'quote' ||
        clean(booking.estimate).toLowerCase() === 'price on request')
  );
}

function formatBookingSubject(booking) {
  if (isSubscriptionBooking(booking)) {
    const planName = clean(booking.subscriptionName || booking.serviceType || 'Maintenance Club');
    const category = clean(booking.vehicleCategoryName || booking.carSize || 'Vehicle');
    return `New GoClean Lux Maintenance Club enquiry: ${planName} (${category})`.replace(/[\r\n]+/g, ' ');
  }
  const quote = isQuoteBooking(booking);
  const serviceName = clean(booking.serviceType || booking.serviceId || 'Detailing') || 'Detailing';
  const date = clean(booking.date) || 'N/A';
  const prefix = quote ? 'New GoClean Lux XL quote request' : 'New GoClean Lux booking';
  return `${prefix}: ${serviceName} on ${date}`.replace(/[\r\n]+/g, ' ');
}

function formatMainServicePrice(booking, quote) {
  if (quote) return 'Price on request';
  if (typeof booking.mainServicePrice === 'number') return `€${booking.mainServicePrice}`;
  if (
    booking.mainServicePriceRange &&
    typeof booking.mainServicePriceRange.min === 'number' &&
    typeof booking.mainServicePriceRange.max === 'number'
  ) {
    return `€${booking.mainServicePriceRange.min}–€${booking.mainServicePriceRange.max}`;
  }
  if (clean(booking.displayMainPrice)) return clean(booking.displayMainPrice);
  return '';
}

function formatTotalPrice(booking, quote) {
  if (quote) return 'Price on request';
  if (typeof booking.totalPrice === 'number') return `€${booking.totalPrice} (VAT included)`;
  if (
    booking.totalPriceRange &&
    typeof booking.totalPriceRange.min === 'number' &&
    typeof booking.totalPriceRange.max === 'number'
  ) {
    return `€${booking.totalPriceRange.min}–€${booking.totalPriceRange.max} (VAT included)`;
  }
  const est = clean(booking.estimate);
  if (est) {
    return est.includes('VAT') ? est : `${est} (VAT included)`;
  }
  return 'N/A';
}

function formatBookingText(booking) {
  if (isSubscriptionBooking(booking)) {
    const planName = clean(booking.subscriptionName || booking.serviceType) || 'N/A';
    const basePrice = typeof booking.baseMonthlyPrice === 'number' ? `€${booking.baseMonthlyPrice}/month` : 'N/A';
    const vehicleCategory = clean(booking.vehicleCategoryName || booking.carSize) || 'N/A';
    const monthlyEstimate = booking.requiresCustomQuote
      ? `Contact us for a quote (Base ${basePrice} for Medium)`
      : `${clean(booking.estimate) || basePrice} (VAT included)`;

    return [
      'New GoClean Lux Maintenance Club subscription enquiry',
      '',
      'SUBSCRIPTION',
      'Request type: Maintenance Club Subscription Enquiry',
      `Plan: ${planName} (${basePrice} Medium base)`,
      `Vehicle make & model: ${clean(booking.vehicleModel) || 'N/A'}`,
      `Vehicle category: ${vehicleCategory}`,
      `Estimated monthly price: ${monthlyEstimate}`,
      `Website language: ${booking.language || 'N/A'}`,
      `Submitted at: ${booking.submittedAt || 'N/A'}`,
      '',
      'CUSTOMER',
      `Name: ${booking.name || 'N/A'}`,
      `Phone: ${booking.phone || 'N/A'}`,
      `Email: ${booking.email || 'N/A'}`,
      `Preferred location: ${booking.location || booking.address || 'N/A'}`,
      '',
      'NOTES',
      booking.notes || 'No notes provided',
    ].join('\n');
  }

  const quote = isQuoteBooking(booking);
  const requestType = quote ? 'XL Quote Request' : 'Booking Request';
  const serviceName = clean(booking.serviceType || booking.serviceId) || 'N/A';
  const mainPriceText = formatMainServicePrice(booking, quote);
  const mainServiceLine = mainPriceText ? `${serviceName} (${mainPriceText})` : serviceName;
  const vehicleCategory = clean(booking.vehicleCategoryName || booking.carSize) || 'N/A';
  const addonsLine = formatAddonsList(booking.addons);
  const estimatedTotal = formatTotalPrice(booking, quote);

  return [
    quote ? 'New GoClean Lux XL quote request' : 'New GoClean Lux booking request',
    '',
    'BOOKING',
    `Request type: ${requestType}`,
    `Main service: ${mainServiceLine}`,
    `Vehicle category: ${vehicleCategory}`,
    `Optional additional services: ${addonsLine}`,
    `Date: ${booking.date || 'N/A'}`,
    `Arrival window: ${booking.time || 'N/A'}`,
    `Estimated total: ${estimatedTotal}`,
    `Website language: ${booking.language || 'N/A'}`,
    `Submitted at: ${booking.submittedAt || 'N/A'}`,
    '',
    'CUSTOMER',
    `Name: ${booking.name || 'N/A'}`,
    `Phone: ${booking.phone || 'N/A'}`,
    `Email: ${booking.email || 'N/A'}`,
    `Service address: ${booking.address || 'N/A'}`,
    '',
    'NOTES',
    booking.notes || 'No notes provided',
  ].join('\n');
}

const channels = {
  email: {
    configured: () => Boolean(process.env.RESEND_API_KEY || (process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS)),
    send: (booking) => (process.env.RESEND_API_KEY ? sendWithResend(booking) : sendWithSmtp(booking)),
  },
  telegram: {
    configured: () => Boolean(process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_CHAT_ID),
    send: sendTelegram,
  },
  whatsapp: {
    configured: () => Boolean(process.env.WHATSAPP_ACCESS_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID && process.env.WHATSAPP_RECIPIENT),
    send: sendWhatsApp,
  },
  webhook: {
    configured: () => Boolean(process.env.BOOKING_WEBHOOK_URL),
    send: sendWebhook,
  },
};

async function deliverBookingNotifications(booking) {
  const entries = await Promise.all(
    Object.entries(channels).map(async ([name, channel]) => {
      if (!channel.configured()) {
        return [name, { configured: false, sent: false }];
      }
      try {
        await channel.send(booking);
        return [name, { configured: true, sent: true }];
      } catch (error) {
        console.error(`Booking ${name} notification failed:`, error);
        return [name, { configured: true, sent: false }];
      }
    })
  );
  return Object.fromEntries(entries);
}

async function sendTelegram(booking) {
  const response = await fetch(`https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_id: process.env.TELEGRAM_CHAT_ID,
      text: formatBookingText(booking),
      disable_web_page_preview: true,
    }),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || result.ok === false) {
    throw new Error(result.description || `Telegram returned HTTP ${response.status}`);
  }
}

async function sendWithResend(booking) {
  const receiver = process.env.BOOKING_RECEIVER_EMAIL || 'contact@goclean.lu';
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: process.env.EMAIL_FROM || process.env.SMTP_FROM || 'GoClean Lux <contact@goclean.lu>',
      to: [receiver],
      reply_to: booking.email,
      subject: formatBookingSubject(booking),
      text: formatBookingText(booking),
    }),
  });
  if (!response.ok) {
    const result = await response.json().catch(() => ({}));
    throw new Error(`Resend email failed: ${result.message || result.error || response.status}`);
  }
}

async function sendWhatsApp(booking) {
  const apiVersion = process.env.WHATSAPP_API_VERSION || 'v23.0';
  const templateName = clean(process.env.WHATSAPP_TEMPLATE_NAME);
  const payload = templateName
    ? {
        messaging_product: 'whatsapp',
        to: process.env.WHATSAPP_RECIPIENT,
        type: 'template',
        template: { name: templateName, language: { code: process.env.WHATSAPP_TEMPLATE_LANGUAGE || 'en_US' } },
      }
    : {
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: process.env.WHATSAPP_RECIPIENT,
        type: 'text',
        text: { preview_url: false, body: formatBookingText(booking) },
      };

  const response = await fetch(`https://graph.facebook.com/${apiVersion}/${process.env.WHATSAPP_PHONE_NUMBER_ID}/messages`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${process.env.WHATSAPP_ACCESS_TOKEN}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    const result = await response.json().catch(() => ({}));
    throw new Error(result.error?.message || `WhatsApp returned HTTP ${response.status}`);
  }
}

async function sendWebhook(booking) {
  const response = await fetch(process.env.BOOKING_WEBHOOK_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(process.env.BOOKING_WEBHOOK_SECRET ? { Authorization: `Bearer ${process.env.BOOKING_WEBHOOK_SECRET}` } : {}),
    },
    body: JSON.stringify({ event: 'booking.created', booking }),
  });
  if (!response.ok) {
    throw new Error(`Booking webhook returned HTTP ${response.status}`);
  }
}

// ---------------------------------------------------------------------------
// Minimal SMTP client (used only when SMTP_* is configured and Resend is not).
// ---------------------------------------------------------------------------
function readSmtpResponse(socket) {
  return new Promise((resolve, reject) => {
    let buffer = '';
    const cleanup = () => {
      socket.off('data', onData);
      socket.off('error', onError);
    };
    const onError = (error) => {
      cleanup();
      reject(error);
    };
    const onData = (chunk) => {
      buffer += chunk.toString('utf8');
      const lines = buffer.split(/\r?\n/).filter(Boolean);
      if (/^\d{3} /.test(lines[lines.length - 1] || '')) {
        cleanup();
        resolve(buffer);
      }
    };
    socket.on('data', onData);
    socket.once('error', onError);
  });
}

async function smtpCommand(socket, command, expectedCodes) {
  if (command) socket.write(`${command}\r\n`);
  const response = await readSmtpResponse(socket);
  if (!expectedCodes.includes(Number(response.slice(0, 3)))) {
    throw new Error(`SMTP command failed: ${response.trim()}`);
  }
  return response;
}

function connectSmtp(host, port, implicitTls) {
  return new Promise((resolve, reject) => {
    const socket = implicitTls ? tls.connect({ host, port, servername: host }) : net.connect({ host, port });
    socket.setEncoding('utf8');
    socket.setTimeout(Number(process.env.SMTP_TIMEOUT_MS || 6000));
    socket.once(implicitTls ? 'secureConnect' : 'connect', () => resolve(socket));
    socket.once('timeout', () => {
      socket.destroy();
      reject(new Error('SMTP connection timed out.'));
    });
    socket.once('error', reject);
  });
}

function upgradeToTls(socket, host) {
  return new Promise((resolve, reject) => {
    const secureSocket = tls.connect({ socket, servername: host }, () => resolve(secureSocket));
    secureSocket.once('error', reject);
  });
}

async function sendWithSmtp(booking) {
  const host = process.env.SMTP_HOST;
  const port = Number(process.env.SMTP_PORT || 587);
  const implicitTls = process.env.SMTP_SECURE === 'true' && port === 465;
  const receiver = process.env.BOOKING_RECEIVER_EMAIL || 'contact@goclean.lu';
  const from = process.env.SMTP_FROM || process.env.SMTP_USER;
  const subject = formatBookingSubject(booking);
  const encode = (value) => Buffer.from(String(value), 'utf8').toString('base64');
  const message = [
    `From: ${from}`,
    `To: ${receiver}`,
    `Reply-To: ${booking.email}`,
    `Subject: ${subject}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8',
    '',
    formatBookingText(booking).replace(/^\./gm, '..'),
  ].join('\r\n');

  let socket = await connectSmtp(host, port, implicitTls);
  try {
    await smtpCommand(socket, null, [220]);
    await smtpCommand(socket, `EHLO ${host}`, [250]);
    if (!implicitTls) {
      await smtpCommand(socket, 'STARTTLS', [220]);
      socket = await upgradeToTls(socket, host);
      await smtpCommand(socket, `EHLO ${host}`, [250]);
    }
    await smtpCommand(socket, 'AUTH LOGIN', [334]);
    await smtpCommand(socket, encode(process.env.SMTP_USER), [334]);
    await smtpCommand(socket, encode(process.env.SMTP_PASS), [235]);
    await smtpCommand(socket, `MAIL FROM:<${process.env.SMTP_USER}>`, [250]);
    await smtpCommand(socket, `RCPT TO:<${receiver}>`, [250, 251]);
    await smtpCommand(socket, 'DATA', [354]);
    socket.write(`${message}\r\n.\r\n`);
    await smtpCommand(socket, null, [250]);
    await smtpCommand(socket, 'QUIT', [221]).catch(() => {});
  } finally {
    socket.end();
  }
}

module.exports = {
  deliverBookingNotifications,
  formatBookingSubject,
  formatBookingText,
};
