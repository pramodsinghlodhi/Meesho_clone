-- Additive migration for Website Builder, Domain Controls, Geo-Dispatch & Product Barcode
-- Safe for live PostgreSQL with unmanaged tables (back_in_stock_subscriptions, newsletter_subscriptions)

-- 1. dropshipper_plans
ALTER TABLE "dropshipper_plans" ADD COLUMN IF NOT EXISTS "allow_subdomain" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "dropshipper_plans" ADD COLUMN IF NOT EXISTS "allow_custom_domain" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "dropshipper_plans" ADD COLUMN IF NOT EXISTS "custom_domain_extra_fee" DOUBLE PRECISION NOT NULL DEFAULT 0;

-- 2. dropshipper_subscriptions
ALTER TABLE "dropshipper_subscriptions" ADD COLUMN IF NOT EXISTS "domain_type_selected" TEXT NOT NULL DEFAULT 'SUBDOMAIN';
ALTER TABLE "dropshipper_subscriptions" ADD COLUMN IF NOT EXISTS "domain_fee_paid" DOUBLE PRECISION NOT NULL DEFAULT 0;

-- 3. dropshipper_shops
ALTER TABLE "dropshipper_shops" ALTER COLUMN "status" SET DEFAULT 'DRAFT';
ALTER TABLE "dropshipper_shops" ADD COLUMN IF NOT EXISTS "favicon_url" TEXT;
ALTER TABLE "dropshipper_shops" ADD COLUMN IF NOT EXISTS "domain_type" TEXT NOT NULL DEFAULT 'SUBDOMAIN';
ALTER TABLE "dropshipper_shops" ADD COLUMN IF NOT EXISTS "custom_domain" TEXT;
ALTER TABLE "dropshipper_shops" ADD COLUMN IF NOT EXISTS "domain_verification_status" TEXT NOT NULL DEFAULT 'NONE';
ALTER TABLE "dropshipper_shops" ADD COLUMN IF NOT EXISTS "privacy_policy" TEXT;
ALTER TABLE "dropshipper_shops" ADD COLUMN IF NOT EXISTS "terms_conditions" TEXT;
ALTER TABLE "dropshipper_shops" ADD COLUMN IF NOT EXISTS "logistics_policy" TEXT;
ALTER TABLE "dropshipper_shops" ADD COLUMN IF NOT EXISTS "payment_gateway_config" JSONB;

CREATE UNIQUE INDEX IF NOT EXISTS "dropshipper_shops_custom_domain_key" ON "dropshipper_shops"("custom_domain") WHERE "custom_domain" IS NOT NULL;

-- 4. dropshipper_shop_products
ALTER TABLE "dropshipper_shop_products" ADD COLUMN IF NOT EXISTS "delivery_mode" TEXT NOT NULL DEFAULT 'PLATFORM_DELIVER';

-- 5. logistics_warehouses
ALTER TABLE "logistics_warehouses" ADD COLUMN IF NOT EXISTS "latitude" DOUBLE PRECISION;
ALTER TABLE "logistics_warehouses" ADD COLUMN IF NOT EXISTS "longitude" DOUBLE PRECISION;

-- 6. logistics_riders
ALTER TABLE "logistics_riders" ADD COLUMN IF NOT EXISTS "service_pincodes" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

-- 7. products
ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "barcode" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "products_barcode_key" ON "products"("barcode") WHERE "barcode" IS NOT NULL;
