# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users
Budget-conscious everyday Indian shoppers browsing on desktop and mobile for affordable ethnic wear (sarees, kurtis), daily apparel, home & kitchen essentials, beauty, footwear, and electronics with Cash on Delivery and free delivery. Secondary audiences include suppliers/sellers and dropshippers/resellers accessing onboarding portals from the storefront.

## Product Purpose
MShoppy is a full-ecosystem Indian social commerce and value-shopping marketplace connecting shoppers directly with verified suppliers at factory-direct prices. The customer home page (`/`, `/user-home`) turns first-time and returning visitors into confident buyers by surfacing live deals, browsable categories, trusted guarantees, and filterable real catalog products without clutter.

## Positioning
Direct-from-supplier everyday Indian value shopping combined with a built-in supplier and zero-investment dropshipping ecosystem — offering free delivery, Cash on Delivery, 7-day easy returns, and live countdown deals inside one storefront.

## Operating Context
Shoppers browse on mid-range Android phones and desktop browsers in bright indoor/outdoor light, quickly scanning prices (₹), discounts, ratings, delivery guarantees, and COD availability before filtering by category, gender, price, rating, color, size, or discount.

## Capabilities and Constraints
- Existing stack only: React 19, Vite 8, Tailwind CSS v4, Redux Toolkit, React Router 7, `lucide-react`, Material Symbols Outlined, `qrcode.react`. Do not install new libraries.
- Preserve all live backend integrations and behaviors on the home page:
  - Search with auto-suggest dropdown and popular searches
  - Dynamic banner carousel from `/api/v1/banners`
  - Live categories & subcategories from `/api/v1/categories`
  - Curated offer tiles (Trending, Under ₹349, 4★ & Above, Essentials)
  - Featured brand strip
  - App Download promo with QR modal (`meesho_app_modal_banner.jpg` + `QRCodeSVG`)
  - Full filter sidebar + mobile filter drawer (category, gender, price, rating, color, size, discount, Mall verified)
  - Sorting (`relevance`, `price_asc`, `price_desc`, `rating`, `popularity`, `newest`)
  - Live product grid with wishlist toggle, countdown deal timer (`CountdownTimer`), ratings, Mall badge, pagination/Load More (`page < 2` auto-scroll then button)
  - Active referral banner, Guest welcome modal, notification/wishlist/cart counters, profile/sign-in chip
  - Header CTAs to Become a Supplier (`/supplier`) and Join as Dropshipper (`/dropshipper`)
  - Newsletter signup footer (`CustomerFooter`) and mobile bottom navigation (`AppBottomNav`)
- Do not fabricate commercial claims, customer counts, reviews, or fake prices beyond backend data.

## Brand Commitments
- Name: **MShoppy**
- Logo asset: `/mshoppy-logo.png`
- Brand cue: Preserve the existing pink/magenta brand cue (`#b90041` / `#FF3F6C` family) while replacing the rest of the clashing multi-color homepage layout and palette.

## Evidence on Hand
- Live backend APIs running on `http://localhost:5000/api/v1` (`/banners`, `/categories`, `/products`, `/wishlist`, `/cart`, `/newsletter/subscribe`).
- Public assets in `frontend/public/`: `mshoppy-logo.png`, `meesho_app_modal_banner.jpg`, `banner_img.jpg`.
- Existing frontend tests in `frontend/tests/` (must continue passing).

## Product Principles
1. **Clarity over clutter:** Budget shoppers decide fast — prices, discounts, ratings, and delivery guarantees must read cleanly in one glance without competing color chaos.
2. **One cohesive storefront voice:** Every region from header to footer belongs to MShoppy's visual world instead of stitched-together rainbow promos.
3. **Mobile-first everyday usability:** Keep real product imagery visible, labels untruncated, and tap targets generous across 390px phones and 1440px desktops.
4. **Honest merchandising:** Show live backend products, real category names (cleanly cased), and real countdown offers without invented claims.
5. **Fast path to action:** Search, browse categories, filter by price/rating/size, and open product details with zero friction.

## Accessibility & Inclusion
- Target WCAG AA contrast (≥4.5:1 body text, ≥3:1 large text), clear focus states, semantic headings/landmarks, accessible button labels, and proper keyboard support on modals/drawers/carousels.
