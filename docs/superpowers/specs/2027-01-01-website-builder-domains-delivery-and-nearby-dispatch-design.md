![alt text](image.png)# Dropshipper Website Builder, Domain & Delivery Controls, and Smart Nearby Driver Dispatch — Design Specification

**Date:** 2027-01-01  
**Status:** Draft for User Review  
**Builds On:** `docs/superpowers/specs/2026-12-21-dropshipper-plans-and-commission-design.md`

---

## 1. Purpose & Core Decisions

This specification extends the Dropshipper Hosted Shop and Logistics Hub to deliver the complete end-to-end flow:

1. **Draft-First "Build Your Website" Flow:** Dropshippers can build and preview their full website (branding, favicon, legal/logistics policies, payment gateway, and catalog selection) in `DRAFT` state **before** paying. Purchasing a plan happens when taking the website **Live** (`Go Live`).
2. **Admin-Controlled Domain & Pricing Plan Builder:** Admins configure on each `DropshipperPlan` whether Subdomain and/or Custom Domain are allowed, plus an optional `customDomainExtraFee`.
3. **Own Payment Gateway + Guaranteed Supplier Settlement:** Dropshippers can configure their own Razorpay/UPI gateway for their storefront. To guarantee suppliers are always paid without default risk, when an order is paid to a dropshipper's own gateway, the wholesale cost (+ platform shipping fee when `PLATFORM_DELIVER`) is atomically reserved/debited from the dropshipper's `Wallet.balance` (above the RTO cushion or dedicated order wallet), or falls back safely if unconfigured.
4. **Per-Product Fulfillment Choice (`SELF_DELIVER` vs `PLATFORM_DELIVER`):** When adding a wholesale product to their website, the dropshipper chooses whether they will deliver it themselves (`SELF_DELIVER`) or have the platform logistics network deliver it (`PLATFORM_DELIVER`, which charges platform shipping).
5. **Smart Nearby Driver & Warehouse Dispatch (Rapido-Style Radius + Pincode Matching):** Logistics Hub ranks online drivers by **distance (1–5 km Haversine radius)** from the pickup warehouse/store and **area/pincode match**, showing vehicle type, vehicle number, and distance, with a 1-click **"Auto-Assign Nearest Driver"** option alongside manual selection.

---

## 2. Database Schema Changes (`backend/prisma/schema.prisma`)

All changes are strictly **additive** (expand-only SQL migration; zero data loss).

### 2.1 Extend `DropshipperPlan`
- `allowSubdomain Boolean @default(true) @map("allow_subdomain")`
- `allowCustomDomain Boolean @default(false) @map("allow_custom_domain")`
- `customDomainExtraFee Float @default(0) @map("custom_domain_extra_fee")`

### 2.2 Extend `DropshipperSubscription`
- `domainTypeSelected String @default("SUBDOMAIN") @map("domain_type_selected")` (`SUBDOMAIN` | `CUSTOM_DOMAIN`)
- `domainFeePaid Float @default(0) @map("domain_fee_paid")`

### 2.3 Extend `DropshipperShop`
- `status` now supports: `DRAFT` | `ACTIVE` | `PAUSED` | `SUSPENDED` (default `DRAFT` when built before going live).
- `faviconUrl String? @map("favicon_url")`
- `domainType String @default("SUBDOMAIN") @map("domain_type")` (`SUBDOMAIN` | `CUSTOM_DOMAIN`)
- `customDomain String? @unique @map("custom_domain")` (normalized lowercase hostname, e.g., `shop.mybrand.com`)
- `domainVerificationStatus String @default("NONE") @map("domain_verification_status")` (`NONE` | `PENDING_DNS` | `VERIFIED`)
- `privacyPolicy String? @db.Text @map("privacy_policy")`
- `termsConditions String? @db.Text @map("terms_conditions")`
- `logisticsPolicy String? @db.Text @map("logistics_policy")`
- `paymentGatewayConfig Json? @map("payment_gateway_config")` (stores `{ provider: 'PLATFORM' | 'RAZORPAY' | 'UPI', keyId, keySecretEncrypted, upiId, isActive }` — secrets AES-256-GCM encrypted using `JWT_SECRET`-derived key, never returned raw to client).

### 2.4 Extend `DropshipperShopProduct`
- `deliveryMode String @default("PLATFORM_DELIVER") @map("delivery_mode")` (`PLATFORM_DELIVER` | `SELF_DELIVER`)

### 2.5 Extend `LogisticsWarehouse` & `LogisticsRider` (for Radius Matching)
- On `LogisticsWarehouse`:
  - `latitude Float?`
  - `longitude Float?`
- On `LogisticsRider`:
  - `servicePincodes String[] @default([]) @map("service_pincodes")` (optional list of assigned area pincodes; `currentLatitude` and `currentLongitude` already exist on `LogisticsRider`!).

---

## 3. Core Flows & Business Rules

### 3.1 Draft-First Website Builder → Go Live
1. **Step 1 — Build Website (`DRAFT`):**
   - Dropshipper opens `/dropshipper-shop` ("Build Your Website").
   - Even with **no active subscription**, they can create/edit their `DropshipperShop` in `DRAFT` status:
     - `shopName`, `slug`, `description`, `logoUrl`, `faviconUrl`, `bannerUrl`
     - Legal & Policy tabs: `privacyPolicy`, `termsConditions`, `logisticsPolicy`
     - Domain preference: Subdomain (`/shop/:slug`) or Custom Domain (`shop.mybrand.com`) with live CNAME/TXT setup instructions (`CNAME -> shops.mshoppy.in`).
     - Payment Gateway config: Platform Default vs Own Razorpay (`keyId` + encrypted `keySecret`) / UPI.
     - Preview the storefront in Draft Preview mode (`/shop/:slug?preview=1` when authenticated as the owner).
2. **Step 2 — Go Live (Plan Purchase):**
   - Clicking **"Go Live & Publish Website"** checks for an active subscription.
   - If none (or if the user chose `CUSTOM_DOMAIN` and their current plan has `allowCustomDomain === false`), the Plan Selector opens showing only plans supporting their chosen domain type (plus any `customDomainExtraFee` clearly itemized).
   - Completing payment (or activating a free plan) sets `DropshipperShop.status = 'ACTIVE'` and links the subscription.
3. **Step 3 — Add Products & Delivery Mode:**
   - From Wholesale Catalog or My Shop, dropshipper picks products (enforcing `maxProducts + topUpSlots` quota once live, or allowing draft staging before live) and sets:
     - `sellingPrice` (`>= product.price`)
     - `deliveryMode`:
       - `PLATFORM_DELIVER`: Platform logistics picks up, ships, and deducts calculated shipping fee from order margin/wallet.
       - `SELF_DELIVER`: Dropshipper handles own courier/local delivery (`₹0` platform shipping charged; order still settles wholesale cost to supplier).

### 3.2 Own Payment Gateway Security & Guaranteed Settlement
- `keySecret` in `paymentGatewayConfig` is encrypted at rest with AES-256-GCM before saving to PostgreSQL and masked (`••••••••1234`) in all `GET` responses.
- When a buyer checks out on a Hosted Shop with an active custom Razorpay gateway:
  - Server verifies the dropshipper's `Wallet.balance` covers `wholesaleCost + (deliveryMode === 'PLATFORM_DELIVER' ? shippingFee : 0)`.
  - Inside `prisma.$transaction`, the wholesale + shipping amount is atomically debited from `Wallet.balance` to guarantee supplier/platform settlement, while the customer payment goes to the dropshipper's configured gateway.
  - If the dropshipper's wallet balance is insufficient, checkout cleanly falls back to Platform Checkout or returns a clear merchant-balance error (never creating an unfunded supplier order).

### 3.3 Custom Domain Resolution
- Public storefront endpoint supports lookup by either `slug` (`GET /api/v1/public/shops/:slug`) OR `customDomain` (`GET /api/v1/public/shops/by-domain?host=...` or middleware checking `Host` / `X-Forwarded-Host`).
- Dropshipper can click **"Verify DNS"** (`POST /api/v1/dropshipper/shop/verify-domain`) which performs a safe `dns.promises.resolveCname` / `resolveTxt` lookup (bounded timeout, strict hostname regex validation — no SSRF) and updates `domainVerificationStatus` to `VERIFIED` or returns exact missing DNS record instructions.

### 3.4 Smart Nearby Driver & Warehouse Matching (1–5 km Radius + Pincode)
- New pure utility `backend/src/utils/geoDispatch.util.js`:
  - `haversineDistanceKm(lat1, lon1, lat2, lon2)` — exact spherical distance in km.
  - `rankNearbyDrivers({ originLat, originLon, destinationPincode, riders, maxRadiusKm = 5 })`:
    - Filters `isOnline === true` and `kycStatus === 'APPROVED'`.
    - Computes distance in km from origin warehouse/pickup coordinates (when coordinates exist) and checks `servicePincodes` / `assignedWarehouse.pincode` match.
    - Returns sorted candidates with `distanceKm`, `withinRadius` (`<= maxRadiusKm`), `pincodeMatch`, `vehicleType`, `vehicleNumber`, `activeStopsCount`, and `matchScore`.
- New Logistics Hub endpoint `GET /api/v1/logistics/riders/nearby?warehouseId=...&pincode=...&radiusKm=5` + `POST /api/v1/logistics/runsheets/auto-assign`:
  - Lets Hub Managers see nearby online riders ranked by distance (1–5 km) & pincode match, with vehicle details and 1-click **Auto-Assign Nearest Driver**.
  - Existing manual `POST /api/v1/logistics/runsheets` remains 100% backward compatible.

---

## 4. UI Updates

1. **Admin Panel (`AdminDropshipperPlansManagement.jsx` & `PlanFormModal.jsx`):**
   - Add `Allow Subdomain` toggle, `Allow Custom Domain` toggle, and `Custom Domain Extra Fee (₹)` input to Plan creation/editing and plan table badges.
2. **Dropshipper Panel (`DropshipperMyShop.jsx` & `DropshipperWholesaleCatalog.jsx`):**
   - Allow building the full website in `DRAFT` mode first (Branding, Favicon, Privacy/Terms/Logistics Policies, Domain choice, Own Payment Gateway).
   - Add **"Go Live"** CTA that triggers Plan selection/checkout when not yet active.
   - Add `Delivery Mode` selector (`Platform Delivery` vs `Self Delivery`) when adding or editing shop products.
3. **Public Storefront (`PublicDropshipperShop.jsx`):**
   - Set dynamic `document.title` and `<link rel="icon">` from the shop's `shopName` and `faviconUrl`.
   - Render footer links/modals for the shop's `Privacy Policy`, `Terms & Conditions`, and `Logistics Policy`.
4. **Logistics Hub (`AdminLogisticsManagement.jsx` / `RidersRunsheetsTab`):**
   - Display **Nearby Online Drivers (1–5 km Radius & Pincode Match)** table/picker with `Distance (km)`, `Vehicle`, `Pincode Match`, and **"Auto-Assign Nearest Driver"** button.

---

## 5. Out of Scope (YAGNI)
- Automated SSL certificate provisioning (Nginx/Vercel/Cloudflare handles TLS termination at the edge for custom domains).
- Full drag-and-drop block page builder (clean structured storefront sections + theme/logo/favicon/legal/gateway settings keep it reliable and fast).

---

## 6. Spec Self-Review
- All schema changes are additive (`ADD COLUMN IF NOT EXISTS`).
- Gateway secrets encrypted with AES-256-GCM; DNS check uses strict hostname regex (no SSRF).
- Existing `DropshipperPlan`, `DropshipperShop`, `DeliveryRunsheet`, and `Order` flows remain backward compatible.
