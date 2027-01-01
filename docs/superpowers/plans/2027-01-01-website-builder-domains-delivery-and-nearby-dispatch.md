# Website Builder, Domain & Delivery Controls, and Smart Nearby Driver Dispatch Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver the complete Draft-First Dropshipper Website Builder -> Go Live plan purchase flow, Admin Domain Plan controls, encrypted Own Payment Gateway + atomic Wallet guarantee, per-product `SELF_DELIVER`/`PLATFORM_DELIVER` mode, and Rapido-style 1–5 km radius + pincode nearby driver dispatch in Logistics Hub.

**Architecture:** Additive PostgreSQL migration via `prisma db execute` + `prisma generate` (preserving unmanaged tables); pure testable utility modules for AES-256-GCM gateway secret encryption, hostname/DNS validation, and Haversine radius + pincode rider ranking; Express controllers/routes; and React UI upgrades across Admin, Dropshipper, Public Storefront, and Logistics Hub.

**Tech Stack:** Node.js (ESM), Express, Prisma 5 + PostgreSQL, Node built-in `node:test`, React + Vite + TailwindCSS + SweetAlert2.

**Spec:** `docs/superpowers/specs/2027-01-01-website-builder-domains-delivery-and-nearby-dispatch-design.md`

## Global Constraints
- **Never** run `prisma db push --accept-data-loss` (live DB has unmanaged `back_in_stock_subscriptions` and `newsletter_subscriptions`). Always use additive `ADD COLUMN IF NOT EXISTS` SQL via `npx prisma db execute --file ...` + `npx prisma generate`.
- **Gateway secrets** (`keySecret`) MUST be encrypted with AES-256-GCM using a key derived from `process.env.JWT_SECRET` (or `GATEWAY_ENCRYPTION_KEY`) and MUST be masked (`••••••••1234`) in all API responses — never returned raw.
- **DNS verification** MUST validate `customDomain` with a strict hostname regex (`^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$`), reject IPs/`localhost`/internal domains, and use bounded timeouts (`dns.promises`).
- **Backward compatibility:** Existing `DropshipperPlan`, `DropshipperShop`, `DeliveryRunsheet`, and `Order` flows must continue working without breaking existing tests (`npm test` in `backend`).

## Review Focus
- **Draft-mode quota & Go Live gating:** Draft shops can save branding/policies/gateway/domain without an active subscription, but `POST /api/v1/dropshipper/shop/go-live` must block activation if no active subscription exists or if `domainType === 'CUSTOM_DOMAIN'` and the active plan has `allowCustomDomain === false`.
- **Wallet guarantee under own gateway:** If a hosted shop uses `RAZORPAY`/`UPI` own gateway and the dropshipper's `Wallet.balance < wholesaleCost + shippingFee`, checkout must fail cleanly or fall back without creating an unfunded supplier order.
- **Custom domain collision & normalization:** `customDomain` must be trimmed, lowercased, stripped of port/protocol, and checked for uniqueness before saving.
- **Nearby driver coordinates missing:** If a warehouse or rider has `null` latitude/longitude, `rankNearbyDrivers` must not throw `NaN` — it should fall back to `pincodeMatch` sorting and `distanceKm: null`.
- **Own gateway secret preservation on partial update:** Updating shop title/policies without re-entering `keySecret` must preserve the existing encrypted secret in `paymentGatewayConfig` rather than overwriting it with a masked string (`••••`).

---

### Task 1: Additive Database Schema & SQL Migration

**Files:**
- Modify: `backend/prisma/schema.prisma`
- Create: `backend/prisma/migrations_manual/20270101_website_builder_and_geo_dispatch.sql`

**Interfaces:**
- Produces Prisma fields on:
  - `DropshipperPlan`: `allowSubdomain`, `allowCustomDomain`, `customDomainExtraFee`
  - `DropshipperSubscription`: `domainTypeSelected`, `domainFeePaid`
  - `DropshipperShop`: `faviconUrl`, `domainType`, `customDomain`, `domainVerificationStatus`, `privacyPolicy`, `termsConditions`, `logisticsPolicy`, `paymentGatewayConfig`
  - `DropshipperShopProduct`: `deliveryMode`
  - `LogisticsWarehouse`: `latitude`, `longitude`
  - `LogisticsRider`: `servicePincodes`

- [ ] **Step 1: Add the additive columns to `backend/prisma/schema.prisma`**
- [ ] **Step 2: Create `backend/prisma/migrations_manual/20270101_website_builder_and_geo_dispatch.sql` using `ALTER TABLE ... ADD COLUMN IF NOT EXISTS` and unique index on `custom_domain`**
- [ ] **Step 3: Execute SQL migration & regenerate Prisma client**
  Run: `npx prisma db execute --file prisma/migrations_manual/20270101_website_builder_and_geo_dispatch.sql --schema prisma/schema.prisma && npx prisma generate --schema prisma/schema.prisma && npm run prisma:validate`
  Expected: Exit 0, schema valid.

---

### Task 2: Pure Utilities & Unit Tests (Crypto Gateway, Domain Validation, Geo Dispatch)

**Files:**
- Create: `backend/src/utils/shopGatewayCrypto.util.js`
- Create: `backend/src/utils/geoDispatch.util.js`
- Create: `backend/tests/websiteBuilderAndGeoDispatch.test.js`

**Interfaces:**
- `shopGatewayCrypto.util.js`:
  - `encryptSecret(plainText) -> string` (AES-256-GCM `iv:tag:cipher`)
  - `decryptSecret(payload) -> string | null`
  - `maskSecret(secret) -> string` (`••••••••1234`)
  - `sanitizeGatewayForClient(config) -> object`
  - `normalizeCustomDomain(rawHost) -> string | null` (returns normalized hostname or `null` if invalid/unsafe)
- `geoDispatch.util.js`:
  - `haversineDistanceKm(lat1, lon1, lat2, lon2) -> number | null`
  - `rankNearbyDrivers({ originLat, originLon, destinationPincode, riders, maxRadiusKm = 5 }) -> Array`

- [ ] **Step 1: Write failing tests in `backend/tests/websiteBuilderAndGeoDispatch.test.js`**
  Cover: AES-256-GCM round-trip + masking, rejecting `localhost`/IPs/invalid hostnames in `normalizeCustomDomain`, Haversine distance accuracy (~0 km same point, ~1–5 km nearby), filtering out offline/unapproved riders, ranking `withinRadius` + `pincodeMatch` first, and graceful `null` lat/lon handling.
- [ ] **Step 2: Run `node --test tests/websiteBuilderAndGeoDispatch.test.js` — verify FAIL**
- [ ] **Step 3: Implement `shopGatewayCrypto.util.js` and `geoDispatch.util.js`**
- [ ] **Step 4: Run `node --test tests/websiteBuilderAndGeoDispatch.test.js` — verify PASS**

---

### Task 3: Backend — Admin Domain Controls & Dropshipper Draft-First Website Builder + Go Live + Public Shop Resolution

**Files:**
- Modify: `backend/src/controllers/admin/adminDropshipperPlans.controller.js`
- Modify: `backend/src/controllers/dropshipper/dropshipperPlans.controller.js`
- Modify: `backend/src/routes/dropshipper/dropshipper.routes.js`
- Modify: `backend/src/routes/api.routes.js`

**Interfaces:**
- `adminDropshipperPlans.controller.js`: accept/return `allowSubdomain`, `allowCustomDomain`, `customDomainExtraFee` in create/update/list.
- `dropshipperPlans.controller.js`:
  - `createMyShop` & `updateMyShop`: allow creating/editing a `DRAFT` shop **even without an active subscription**; persist `faviconUrl`, `domainType`, `customDomain` (normalized & uniqueness-checked), `privacyPolicy`, `termsConditions`, `logisticsPolicy`, and `paymentGatewayConfig` (preserving existing encrypted secret if masked/omitted); sanitize gateway secret on read.
  - `goLiveShop(req, res)` (`POST /api/v1/dropshipper/shop/go-live`): verifies active subscription + plan domain permission (`allowSubdomain` / `allowCustomDomain`); transitions `status` from `DRAFT` to `ACTIVE`.
  - `verifyCustomDomainDns(req, res)` (`POST /api/v1/dropshipper/shop/verify-domain`): validates hostname, performs bounded `dns.promises.resolveCname` / `resolveTxt`, updates `domainVerificationStatus`.
  - `createPlanOrder` & `verifyAndActivatePlan`: accept `domainTypeSelected`, compute `domainFeePaid` (`plan.customDomainExtraFee` when `CUSTOM_DOMAIN`), store on `DropshipperSubscription`.
  - `addShopProduct` & `updateShopProduct`: accept `deliveryMode` (`PLATFORM_DELIVER` | `SELF_DELIVER`), allow staging products in `DRAFT` shop (enforcing quota at `go-live` and on `ACTIVE` shops).
  - `getPublicShopBySlug` & `getPublicShopByDomain` (`GET /api/v1/public/shops/by-domain`): support `?preview=1` when owner is authenticated; return legal policies, `faviconUrl`, `domainType`, `paymentMode` (never raw secrets), and each product's `deliveryMode`.
  - `checkoutPublicShopOrder` (or existing public shop checkout if present, else add `POST /api/v1/public/shops/:slug/checkout`): enforces atomic `Wallet.balance` debit/reserve when shop uses own gateway (`RAZORPAY`/`UPI`) for `wholesaleCost + (deliveryMode === 'PLATFORM_DELIVER' ? shippingFee : 0)`.

- [ ] **Step 1: Inspect `adminDropshipperPlans.controller.js` and `dropshipperPlans.controller.js` targeted sections**
- [ ] **Step 2: Update `adminDropshipperPlans.controller.js` for domain plan fields**
- [ ] **Step 3: Update `dropshipperPlans.controller.js` + routes (`dropshipper.routes.js`, `api.routes.js`) for Draft-first shop builder, Go Live, DNS verify, `deliveryMode`, public shop by-domain/preview, and atomic wallet guarantee**
- [ ] **Step 4: Run `npm test` and `npm run lint:syntax` in `backend` — verify PASS**

---

### Task 4: Backend — Logistics Nearby Driver & Warehouse Dispatch (1–5 km Radius + Pincode)

**Files:**
- Modify: `backend/src/controllers/logistics/riderOps.controller.js`
- Modify: `backend/src/routes/logistics/logistics.routes.js`

**Interfaces:**
- `getNearbyRiders(req, res)` (`GET /api/v1/logistics/riders/nearby`): accepts `warehouseId`, `pincode`, `radiusKm` (default `5`), `lat`, `lon`; loads online approved riders + warehouse coordinates; returns `rankNearbyDrivers(...)` result.
- `autoAssignNearestDriver(req, res)` (`POST /api/v1/logistics/runsheets/auto-assign`): accepts `{ warehouseId, shipmentIds, pincode, radiusKm }`, picks top-ranked online approved rider (`withinRadius` / `pincodeMatch`), creates `DeliveryRunsheet` atomically, and returns assigned rider + runsheet.

- [ ] **Step 1: Add `getNearbyRiders` and `autoAssignNearestDriver` to `riderOps.controller.js`**
- [ ] **Step 2: Register `GET /riders/nearby` and `POST /runsheets/auto-assign` in `logistics.routes.js`**
- [ ] **Step 3: Run `npm test` in `backend` — verify PASS**

---

### Task 5: Frontend — Admin Plan Domain Controls & Dropshipper Draft-First Website Builder + Public Storefront

**Files:**
- Modify: `frontend/src/components/admin/dropshipperPlans/PlanFormModal.jsx`
- Modify: `frontend/src/components/admin/dropshipperPlans/AdminDropshipperPlansManagement.jsx`
- Modify: `frontend/src/pages/dropshipper/DropshipperMyShop.jsx`
- Modify: `frontend/src/pages/dropshipper/DropshipperWholesaleCatalog.jsx`
- Modify: `frontend/src/pages/shop/PublicDropshipperShop.jsx`

- [ ] **Step 1: Update `PlanFormModal.jsx` & `AdminDropshipperPlansManagement.jsx`** with `Allow Subdomain`, `Allow Custom Domain`, and `Custom Domain Extra Fee (₹)` fields and badges.
- [ ] **Step 2: Update `DropshipperMyShop.jsx`** so dropshippers can build/save their website in `DRAFT` mode (Branding, Favicon, Privacy/Terms/Logistics Policies, Subdomain/Custom Domain + DNS Verify, Own Payment Gateway), preview it, set `deliveryMode` (`PLATFORM_DELIVER` vs `SELF_DELIVER`) on products, and click **"Go Live & Publish Website"** (which triggers Plan selection with domain fee if not yet active).
- [ ] **Step 3: Update `DropshipperWholesaleCatalog.jsx`** to include `Delivery Mode` (`Platform Delivery` vs `Self Delivery`) when adding a product to My Shop.
- [ ] **Step 4: Update `PublicDropshipperShop.jsx`** to dynamically apply `document.title` + `<link rel="icon">`, show Draft Preview banner when `?preview=1`, display `deliveryMode` badge, and render Privacy Policy / Terms & Conditions / Logistics Policy footer modals.

---

### Task 6: Frontend — Logistics Hub Nearby Driver (1–5 km Radius + Pincode) UI & Full Verification

**Files:**
- Modify: `frontend/src/components/admin/logistics/RunsheetsRidersTab.jsx`

- [ ] **Step 1: Update `RunsheetsRidersTab.jsx`** to show a **Nearby Online Drivers (1–5 km Radius & Pincode)** panel/selector with `Distance (km)`, `Vehicle Type & Number`, `Pincode Match` badge, and **"Auto-Assign Nearest Driver"** button.
- [ ] **Step 2: Run full verification:**
  - `backend`: `npm test` and `npm run prisma:validate`
  - `frontend`: `npm run build`
  - Report exact results to user.
