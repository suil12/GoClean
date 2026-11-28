# GoClean Lux (`goclean.lu`) — Updated Refactoring Plan (Handoff for Claude)

> **Working Directory:** `/Users/souhailnmili/Desktop/GoClean/Website` (branch `refactor/conversion-overhaul`)
> **Node Binary:** `/usr/local/bin/node` (v22.20.0) — prefix commands with `PATH="/usr/local/bin:$PATH"`.
> **Strict Rule (NO LARPING):** Never invent unconfirmed prices, supplements, durations, reviews, Google ratings, RCSL/VAT numbers, or unconfirmed operational claims. Preserve existing branding, layout, animations, integrations, and one-time booking functionality.

---

## 1. Current Status on `refactor/conversion-overhaul` (Already Completed vs. Remaining)

### Already Completed on Disk (Do Not Redo From Scratch)
- **Phase 0 (Security, Layout & Assets):**
  - Original images moved to `assets-src/img/` (unpublished); optimized assets generated in `public/img/{brand,hero,packages/{refresh,revive,complete}.jpg,work,og-image.jpg}` via `scripts/optimize-images.sh`.
  - `.gitignore` updated; `bookings.json` and `styles 2.css` removed; `netlify.toml` publishes `public/` with `included_files`.
  - Backend modularized in `lib/{storage,availability,reservations,notifications,booking-handler}.js` and wired to `netlify/functions/{slots,bookings,results,admin}.js` + `server.js` (`404` on sensitive paths, timing-safe admin auth, Luxembourg slot filtering).
- **Phase 1–2 (Core Storefront, i18n, Admin & SEO):**
  - `public/js/catalog.js` & `public/js/i18n.js` (EN/FR/DE) implemented for the 3 main services (`GoClean Refresh`, `GoClean Revive`, `GoClean Complete`), 4 categories (`Small`, `Medium`, `Large / SUV`, `XL`), 6 add-ons (`Enhance Your Detail`), and 7-clause Service Policy.
  - `public/index.html`, `public/styles.css`, `public/script.js`, `public/admin.{html,css,js}`, `public/privacy.html`, `public/robots.txt`, `public/sitemap.xml` updated.
  - Backend tests (`tests/reservation-flow.test.js`) passing; E2E suite (`tests/e2e/tier1..tier4`) written (`95/95` passed prior to the new changes below).

### What Has NOT Been Done Yet (To Execute Now)
1. **All 5 new owner modifications** detailed in **Section 2** below (Hero highlight banner, XL pricing/ranges, vehicle size descriptions, Child Seat & Pet Hair `"To be calculated"` display with `€15`/`€25` base booking math, and **Section 8 — The Maintenance Club** subscriptions + separate enquiry flow).
2. **Updating unit & E2E tests** (`tests/reservation-flow.test.js` and `tests/e2e/*`) to match the new XL prices/ranges, add-on display/base math, and Maintenance Club enquiry flow.
3. **Final Verification (Milestone 3 — interrupted before completion):**
   - Full passing run of `tests/reservation-flow.test.js` and `tests/e2e/run-all.js`.
   - Project-wide grep confirming zero leftover old prices (`€39`, `€59`, `€79`, `€149` as old strikethrough, `€299`), `Berlina`, `on Telegram`, or stale July 2026 strings.
   - Live browser verification on desktop (`1440×900`) and mobile (`390×844`) across **EN**, **FR**, and **DE** (layout, contrast, no overlap, no console/network errors, full one-time booking flow + Maintenance Club enquiry flow).

---

## 2. New Owner Modifications to Implement

### 2.1 Remove `"VAT incl."` From the Hero Highlight Banner
- **Target:** `public/index.html` lines 70–74 (`div.hero-highlights`, currently `heroHl2Title: "VAT incl."` / `heroHl2Text: "Transparent EUR pricing"`) and `public/js/i18n.js`.
- **Change:**
  - Replace the `"VAT incl."` highlight box in the hero banner at the start with a cleaner, customer-focused highlight (e.g., `24h` / `Fast online booking` or `Luxembourg` / `All regions covered` — no `"VAT incl."` in the hero highlight banner).
  - Keep VAT-inclusive pricing clearly stated in the Main Services section, Booking Summary footnote, and Service Policy where customers expect pricing disclosures.

### 2.2 Update XL Pricing to Confirmed Price / Price Ranges
- **Targets:** `public/js/catalog.js`, `public/index.html`, `public/script.js`, `public/js/i18n.js`, `lib/booking-handler.js`, `lib/notifications.js`, `public/admin.js`, `tests/*`.
- **Exact XL Pricing (EUR, VAT-inclusive):**
  | Service | Small | Medium | Large / SUV | XL |
  |---|---:|---:|---:|---|
  | **GoClean Refresh** | €49 | €64 | €74 | **€94** |
  | **GoClean Revive** | €69 | €89 | €109 | **€119–€149** |
  | **GoClean Complete** | €99 | €119 | €139 | **€169–€219** |
- **Calculation & Display Rules:**
  - `refresh` + `xl`: fixed `€94` (+ any selected add-ons = exact estimate, e.g., `€94 + €20 = €114`).
  - `revive` + `xl`: price range `{ min: 119, max: 149 }` (displays `€119–€149`). When add-ons are selected, shift both ends by `addonsTotal` (e.g. `+ €20` -> `€139–€169`). Never fabricate a single midpoint.
  - `complete` + `xl`: price range `{ min: 169, max: 219 }` (displays `€169–€219`). When add-ons are selected, shift both ends by `addonsTotal` (e.g. `+ €25` -> `€194–€244`).
  - Note clearly in the summary/modal when a range applies that the final price within the range is confirmed based on vehicle dimensions and condition.
  - Update server-side estimate recomputation in `lib/booking-handler.js` to handle both exact numeric prices and `{ min, max }` ranges cleanly.

### 2.3 Add Clear Descriptions & Generalized Examples for All 4 Vehicle Categories
- **Targets:** `public/js/catalog.js` (`VEHICLE_CATEGORIES`), `public/index.html` (`.category-legend` lines 206–211 & Step 1 category buttons lines 473–495), `public/js/i18n.js`, `public/script.js`.
- **Required Descriptions & Curated Examples (move BMW 3 Series from Medium to Large / SUV):**
  - **Small** — Compact city cars & superminis *(e.g. Fiat 500, Smart, MINI, VW Polo, Renault Clio)*
  - **Medium** — Compact hatchbacks & small sedans *(e.g. VW Golf, Mercedes A-Class, BMW 1 Series, Audi A3)*
  - **Large / SUV** — Executive sedans, estates & standard/large SUVs *(e.g. Audi A6, BMW 3 Series, Volvo XC40, VW Tiguan, Audi Q8)*
  - **XL** — Extra-large SUVs, 7-seaters, MPVs & vans *(e.g. Mercedes V-Class, VW Multivan / Transporter, 7-seaters & vans)*
- Localize the short category descriptions cleanly in **EN**, **FR**, and **DE** and display them consistently in both the Services category guide and Booking Step 1.

### 2.4 Child Seat Cleaning & Pet Hair Removal: `"To be calculated"` Display + Base Booking Math (`€15` / `€25`)
- **Targets:** `public/js/catalog.js` (`ADDONS`), `public/index.html` (`#addons` lines 271–303 & Step 2 lines 542–570), `public/script.js`, `public/js/i18n.js`, `lib/booking-handler.js`, `lib/notifications.js`, `public/admin.js`, `tests/*`.
- **Exact Behavior:**
  1. **Public Add-on Cards (`#addons` "Enhance Your Detail" & unselected Step 2 badges):**
     - Remove the displayed `€15 per seat` badge on **Child Seat Cleaning** and the `€25` badge on **Pet Hair Removal**.
     - Display **`To be calculated`** (FR: `À calculer`, DE: `Nach Aufwand`) instead.
     - Keep fixed prices on the other 4 add-ons (`Odour Treatment €20`, `Engine Bay Cleaning €30`, `Deep Seat Extraction €30`, `Leather Treatment €30`).
  2. **When Selected in the Booking Flow (Calculation, Breakdown & Total):**
     - **Child Seat Cleaning:** Include **`€15` per seat as a base** (`€15 × selected seats`, with the `1–6` quantity stepper) in the booking breakdown and running total, clearly marked as a base price (e.g., `€15/seat base` -> `€30 base` for 2 seats).
     - **Pet Hair Removal:** Include **`€25` as a base** in the booking breakdown and running total, clearly marked as a base price (e.g., `€25 base`).
     - In the summary & confirmation modal, indicate that items marked *"base"* may be adjusted upon inspection with customer approval before work begins.

### 2.5 Section 8 — **The Maintenance Club** (Monthly Subscription Plans & Separate Enquiry Flow)
- **Targets:** `public/js/catalog.js` (`SUBSCRIPTIONS`), `public/index.html` (`#subscriptions` at line 214 + subscription enquiry modal/section), `public/styles.css`, `public/script.js`, `public/js/i18n.js`, `lib/subscription-handler.js`, `netlify/functions/subscriptions.js` (plus `netlify.toml` redirect `/api/subscriptions` & `server.js` route), `lib/notifications.js`, `public/admin.{html,js}`, `tests/*`.

#### Plans (`catalog.SUBSCRIPTIONS`, monthly, VAT-inclusive, based on 1 Medium vehicle)
1. **Essential — €69/month**
   - One maintenance cleaning visit per month.
   - Regular exterior maintenance cleaning.
   - Basic interior maintenance cleaning.
   - General upkeep of the vehicle's cleanliness.
2. **Plus — €89/month**
   - One enhanced maintenance cleaning visit per month.
   - Exterior maintenance cleaning.
   - More detailed interior cleaning.
   - Additional attention to frequently used surfaces and areas.
3. **Prestige — €119/month** *(visually prominent as the premium tier — NO misleading discounts and NO unsupported "Most Popular" claim)*
   - One premium maintenance cleaning visit per month.
   - Thorough exterior maintenance cleaning.
   - Detailed interior maintenance.
   - Additional attention to the vehicle's overall presentation and finish.

#### Subscription Conditions (Display Cleanly in `#subscriptions`, EN/FR/DE)
- Prices are monthly and VAT-inclusive.
- Displayed prices are based on one Medium vehicle.
- Each subscription includes one visit per month (never promise unlimited visits or services).
- These are maintenance services, not monthly deep-detailing appointments.
- The customer should ideally have their vehicle initially cleaned through **GoClean Complete** or **GoClean Signature** before joining the Maintenance Club; this initial service is booked and charged separately. *(Mention GoClean Signature only in this condition as specified; do not invent a separate Signature package/price.)*
- Deep extraction, intensive stain removal, odour treatment, leather treatment, engine bay cleaning and other specialist services are not automatically included.
- Optional additional services can be purchased separately at the published add-on prices.
- Larger vehicle categories (**Large / SUV**) may require a supplement — **do NOT invent supplements**: display **"Contact us for a quote"** (FR/DE equivalents).
- **XL** vehicles require an individual quote.

#### Presentation & Navigation
- Render **The Maintenance Club** (`#subscriptions`, unhidden) with 3 clean, premium cards (**Essential**, **Plus**, **Prestige**), showing monthly price, visit frequency (`1 visit / month`), and benefits.
- Make **Prestige** visually prominent as the premium option without fake discounts or unsupported "Most Popular" labels.
- Clear CTA on each card: **"Join the Maintenance Club"** (or **"Subscribe Now"**).
- Add a clean nav link to `#subscriptions` (`Maintenance Club`) in the topbar without causing wrapping.
- Keep **The Maintenance Club** clearly separated from one-time detailing services (`#services` & `#contact`).

#### Subscription Enquiry Flow (Manual Confirmation — NO Automated Payments)
- Clicking a plan card opens a dedicated **Maintenance Club Enquiry** form/modal (completely separate from one-time `#contact` booking; does NOT block a 3-hour slot and does NOT charge/create recurring payments):
  1. Select subscription tier (`Essential`, `Plus`, `Prestige` — pre-selected from card).
  2. Enter **vehicle make and model** (required text input).
  3. Select **vehicle category** (`Small`, `Medium`, `Large / SUV`, `XL`):
     - For **Large / SUV** and **XL**, show clearly that a custom price confirmation may be required (`"Contact us for a quote"` — never invent a supplement).
  4. Provide **contact details** (`Full name`, `Phone`, `Email`) and **preferred location** (address/area in Luxembourg) + optional notes.
  5. Submit a **subscription enquiry** for manual confirmation.
- **Backend & Admin Handling:**
  - Add `POST /api/subscriptions` (`netlify/functions/subscriptions.js` + `lib/subscription-handler.js`, redirect in `netlify.toml`, route in `server.js`) with honeypot + validation + storage (`subscriptions` key in `lib/storage.js`) + owner notification via `lib/notifications.js` (clearly formatted as *"New Maintenance Club Subscription Enquiry"*).
  - Display received Maintenance Club enquiries in `/admin.html` (`public/admin.js`, safely HTML-escaped, with status update/delete) without disrupting existing one-time reservations or availability management.

---

## 3. Verification Checklist (For Claude After Implementation)

1. **Automated Tests:**
   - `PATH="/usr/local/bin:$PATH" node tests/reservation-flow.test.js` passes — covering all 3 services × 4 categories including XL (`€94`, `€119–€149`, `€169–€219`), flat add-ons + Child Seat (`€15/seat` base × qty) + Pet Hair (`€25` base), Maintenance Club subscription enquiries (`POST /api/subscriptions`), and all security/availability checks.
   - `PATH="/usr/local/bin:$PATH" node tests/e2e/run-all.js` passes all tiers.
2. **Copy & Hygiene Audit:**
   - Grep confirms zero old prices (`€39`, `€59`, `€79`, `€299`), zero `"VAT incl."` in the hero highlight banner, zero upfront `€15`/`€25` badges on unselected Child Seat / Pet Hair cards, zero invented Large/SUV subscription supplements, and zero `"on Telegram"` leaks.
3. **Live Browser Verification (Desktop `1440×900` & Mobile `390×844`, EN / FR / DE):**
   - Hero above-the-fold (no `"VAT incl."` in top highlight strip, slogan `"Home. Office. Anywhere. We Come to You."` visible).
   - Main Services (`Refresh` / `Revive` / `Complete`, XL `€94` / `€119–€149` / `€169–€219`, updated 4-category descriptions/examples).
   - **The Maintenance Club** (3 cards: Essential €69/mo, Plus €89/mo, Prestige €119/mo prominent without fake discounts/Most Popular, 10 conditions, separate enquiry flow working for Medium + Large/SUV + XL).
   - **Enhance Your Detail** (`Child Seat` & `Pet Hair` show `"To be calculated"` until selected; booking breakdown shows `€15`/`€25` base + updated total).
   - Smooth 4-step one-time booking flow, Service Policy, Admin panel, zero console/network errors.

---

## 4. Remaining Items Requiring Manual Owner Configuration
- `BUSINESS.googleReviewsUrl` in `public/js/catalog.js` and any additional verified client reviews.
- Registered business details (RCSL / VAT number / registered address) in `public/privacy.html` and JSON-LD in `public/index.html`.
- Exact Large / SUV & XL monthly supplements for **The Maintenance Club** (once finalized, to replace `"Contact us for a quote"`).
- Production environment variables (`ADMIN_PASSWORD`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, and optional Resend/SMTP/WhatsApp/Webhook credentials).
