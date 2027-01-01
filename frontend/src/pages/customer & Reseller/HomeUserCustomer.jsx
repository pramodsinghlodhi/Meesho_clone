import React, { useState, useEffect, useMemo, useRef, useCallback, useSyncExternalStore } from 'react';
import { useNavigate } from 'react-router-dom';
import { useSelector } from 'react-redux';
import { QRCodeSVG } from 'qrcode.react';
import {
  Menu,
  Search,
  X,
  Bell,
  Heart,
  ShoppingBag,
  User,
  Store,
  Share2,
  Truck,
  Banknote,
  RotateCcw,
  BadgeCheck,
  ChevronLeft,
  ChevronRight,
  ArrowRight,
  TrendingUp,
  IndianRupee,
  Star,
  Package,
  SlidersHorizontal,
  ChevronDown,
  Smartphone,
  Leaf,
  Tag,
} from 'lucide-react';
import { getStoredCustomer, subscribeCustomerAuth } from '../../services/customerAuthService';
import NavDrawer from '../../components/NavDrawer';
import AppBottomNav from '../../components/AppBottomNav';
import {
  getProducts,
  getCategories,
  getWishlist,
  toggleWishlist,
  getBanners,
} from '../../services/ecommerceService';
import { useCart } from '../../hooks/useCart';
import { getUnreadCount, subscribeNotifications } from '../../services/notificationService';
import GuestWelcomeModal from '../../components/customer/GuestWelcomeModal';
import ProductFilterSidebar from '../../components/customer/ProductFilterSidebar';
import CountdownTimer from '../../components/customer/CountdownTimer';
import CustomerFooter from '../../components/customer/CustomerFooter';

const FEATURED_BRAND_LOGOS = [
  { name: 'mamaearth', display: 'mamaearth', style: 'font-bold tracking-tight text-[#1a1618]', showLeaf: true },
  { name: 'WILD STONE', display: 'WILD STONE', style: 'font-black tracking-[0.06em] text-[#1a1618]' },
  { name: 'plūm', display: 'plūm', style: 'font-bold lowercase tracking-tight text-[#1a1618] text-lg' },
  { name: 'NIVEA', display: 'NIVEA', badge: 'circle' },
  { name: 'Himalaya', display: 'Himalaya', sub: 'SINCE 1930', style: 'font-bold text-[#1a1618]' },
  { name: 'Mi', display: 'mi', badge: 'square' },
  { name: 'Bata', display: 'Bata', style: 'font-serif italic font-black text-xl text-[#1a1618]' },
  { name: 'WOW', display: 'WOW', sub: 'SKIN SCIENCE', style: 'font-black tracking-wide text-[#1a1618]' },
];

const CURATED_OFFER_TILES = [
  {
    id: 'trending',
    title: 'Trending Now',
    note: 'Most reviewed',
    icon: TrendingUp,
    filterTag: 'Trending',
  },
  {
    id: 'budget',
    title: 'Budget Buys',
    note: 'Under ₹349',
    icon: IndianRupee,
    filterTag: 'Under ₹349',
  },
  {
    id: 'top_rated',
    title: 'Top Rated',
    note: '4.0★ & above',
    icon: Star,
    filterTag: '4★ & Above',
  },
  {
    id: 'daily_essentials',
    title: 'Daily Essentials',
    note: 'Home & beauty',
    icon: Package,
    filterTag: 'Essentials',
  },
];

const FALLBACK_PRODUCT_IMG =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 400 500' width='400' height='500'%3E%3Crect width='400' height='500' fill='%23f3efe9'/%3E%3Cpath d='M160 190v-30c0-22.1 17.9-40 40-40s40 17.9 40 40v30h30l20 170H110l20-170h30zm20 0h40v-30c0-11-9-20-20-20s-20 9-20 20v30z' fill='%23cfc5bc'/%3E%3C/svg%3E";

function formatCategoryLabel(rawName = '') {
  const clean = String(rawName).trim();
  if (!clean) return '';
  return clean
    .split(' ')
    .map((word) => {
      if (word === '&') return '&';
      return word.charAt(0).toUpperCase() + word.slice(1);
    })
    .join(' ');
}

const subscribeToBrowserAvailability = () => () => {};
const readBrowserAvailability = () => true;
const readServerAvailability = () => false;

export default function HomeUserCustomer() {
  const navigate = useNavigate();
  const browserAvailable = useSyncExternalStore(
    subscribeToBrowserAvailability,
    readBrowserAvailability,
    readServerAvailability
  );
  const searchContainerRef = React.useRef(null);
  const [activeSlide, setActiveSlide] = useState(0);
  const [isBannerPaused, setIsBannerPaused] = useState(false);
  const [banners, setBanners] = useState(() => {
    if (!browserAvailable) return [];
    try {
      const cached = localStorage.getItem('mshoppy_cached_banners');
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {
      // ignore invalid cached banners
    }
    return [];
  });
  const [searchQuery, setSearchQuery] = useState('');
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [selectedSubcat, setSelectedSubcat] = useState('All');
  const [curatedFilter, setCuratedFilter] = useState(null);
  const [sidebarFilters, setSidebarFilters] = useState({
    categories: [],
    gender: null,
    priceRange: null,
    minRating: null,
    colors: [],
    fabrics: [],
    sizes: [],
    minDiscount: null,
    mallOnly: false,
  });
  const [sortBy, setSortBy] = useState('relevance');
  const [isMobileFilterOpen, setIsMobileFilterOpen] = useState(false);
  const [showAppDownloadModal, setShowAppDownloadModal] = useState(false);

  // Lock body scroll when App Download Modal is open
  useEffect(() => {
    if (showAppDownloadModal) {
      const originalOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
      const handleEsc = (e) => {
        if (e.key === 'Escape') setShowAppDownloadModal(false);
      };
      window.addEventListener('keydown', handleEsc);
      return () => {
        document.body.style.overflow = originalOverflow;
        window.removeEventListener('keydown', handleEsc);
      };
    }
  }, [showAppDownloadModal]);

  const handleFilterChange = (key, value) => {
    setSidebarFilters((prev) => ({ ...prev, [key]: value }));
  };

  const handleClearAllFilters = () => {
    setSidebarFilters({
      categories: [],
      gender: null,
      priceRange: null,
      minRating: null,
      colors: [],
      fabrics: [],
      sizes: [],
      minDiscount: null,
      mallOnly: false,
    });
    setSelectedCategory('All');
    setSelectedSubcat('All');
    setCuratedFilter(null);
  };

  const brandCategoriesRef = useRef(null);
  const [canScrollBrandLeft, setCanScrollBrandLeft] = useState(false);

  const checkBrandScroll = useCallback(() => {
    if (brandCategoriesRef.current) {
      const { scrollLeft } = brandCategoriesRef.current;
      setCanScrollBrandLeft(scrollLeft > 16);
    }
  }, []);

  const scrollBrandCategories = (direction) => {
    if (brandCategoriesRef.current) {
      const { scrollLeft, scrollWidth, clientWidth } = brandCategoriesRef.current;
      if (direction === 'right') {
        if (scrollLeft >= scrollWidth - clientWidth - 25) {
          brandCategoriesRef.current.scrollTo({ left: 0, behavior: 'smooth' });
        } else {
          brandCategoriesRef.current.scrollBy({ left: 360, behavior: 'smooth' });
        }
      } else {
        brandCategoriesRef.current.scrollBy({ left: -360, behavior: 'smooth' });
      }
    }
  };

  const handleCuratedFilterClick = (filterTag) => {
    if (curatedFilter === filterTag) {
      setCuratedFilter(null);
    } else {
      setCuratedFilter(filterTag);
      const el = document.getElementById('products-grid-section');
      if (el) el.scrollIntoView({ behavior: 'smooth' });
    }
  };

  const [products, setProducts] = useState(() => {
    if (!browserAvailable) return [];
    try {
      const cached = JSON.parse(
        sessionStorage.getItem('mshoppy_cached_home_prods') ||
          localStorage.getItem('mshoppy_cached_catalog_prods') ||
          '[]'
      );
      if (Array.isArray(cached) && cached.length > 0) return cached;
    } catch {
      // ignore invalid cached products
    }
    return [];
  });
  const [dbCategories, setDbCategories] = useState(() => {
    if (!browserAvailable) return [];
    try {
      const cached = JSON.parse(sessionStorage.getItem('mshoppy_cached_cats') || '[]');
      if (Array.isArray(cached) && cached.length > 0) return cached;
    } catch {
      // ignore invalid cached categories
    }
    return [];
  });
  const [favorites, setFavorites] = useState([]);
  const { cartCount } = useCart();
  const [loading, setLoading] = useState(() => products.length === 0);
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [unreadNotifs, setUnreadNotifs] = useState(() => (browserAvailable ? getUnreadCount() : 0));

  // Real Registered Customer User State
  const reduxUser = useSelector((state) => state.user?.currentUser);
  const [currentUser, setCurrentUser] = useState(() => {
    return (browserAvailable && getStoredCustomer()?.user) || reduxUser || null;
  });

  useEffect(() => {
    const unsub = subscribeCustomerAuth((session) => {
      if (session?.user) {
        setCurrentUser(session.user);
      } else {
        setCurrentUser(null);
      }
    });
    return unsub;
  }, []);

  const registeredUser = useMemo(() => {
    if (!browserAvailable) return null;
    if (currentUser?.fullName || currentUser?.name) return currentUser;
    if (reduxUser?.fullName || reduxUser?.name) return reduxUser;
    const stored = getStoredCustomer()?.user;
    if (stored?.fullName || stored?.name) return stored;
    try {
      const raw =
        localStorage.getItem('mshoppy_customer_user') ||
        localStorage.getItem('mshoppy_reseller_user') ||
        localStorage.getItem('mshoppy_affiliate_user') ||
        localStorage.getItem('mshoppy_kyc_app');
      if (raw) return JSON.parse(raw);
    } catch {
      // ignore invalid stored user JSON
    }
    return currentUser || reduxUser || stored || null;
  }, [browserAvailable, currentUser, reduxUser]);

  const registeredName = useMemo(() => {
    if (!registeredUser) return null;
    return (
      registeredUser.fullName ||
      registeredUser.name ||
      registeredUser.displayName ||
      (registeredUser.email ? registeredUser.email.split('@')[0] : null) ||
      (registeredUser.phone ? `+91 ${registeredUser.phone.slice(-4)}` : null)
    );
  }, [registeredUser]);

  // Guest Welcome / Login Prompt Modal State
  const [showGuestModal, setShowGuestModal] = useState(false);

  const checkIsCustomerLoggedIn = useCallback(() => {
    try {
      const token = localStorage.getItem('mshoppy_customer_token');
      const userStr = localStorage.getItem('mshoppy_customer_user');
      if (token && userStr) {
        const u = JSON.parse(userStr);
        if (u && (u.id || u.uid || u.email || u.phone)) {
          return true;
        }
      }
    } catch {
      // ignore invalid stored user JSON
    }
    return false;
  }, []);

  useEffect(() => {
    if (checkIsCustomerLoggedIn()) return;
    const isDismissed = sessionStorage.getItem('mshoppy_guest_prompt_dismissed') === 'true';
    if (isDismissed) return;

    const timer = setTimeout(() => {
      if (!checkIsCustomerLoggedIn()) {
        setShowGuestModal(true);
      }
    }, 4200);

    return () => clearTimeout(timer);
  }, [checkIsCustomerLoggedIn]);

  const handleContinueAsGuest = useCallback(() => {
    sessionStorage.setItem('mshoppy_guest_prompt_dismissed', 'true');
    localStorage.setItem('mshoppy_guest_mode', 'true');
    setShowGuestModal(false);
  }, []);

  const handleModalLogin = useCallback(() => {
    sessionStorage.setItem('mshoppy_guest_prompt_dismissed', 'true');
    setShowGuestModal(false);
    navigate('/user/login?redirect=' + encodeURIComponent(window.location.pathname || '/'));
  }, [navigate]);

  // Infinite Scroll State & Stable Refs
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [totalProducts, setTotalProducts] = useState(0);

  const pageRef = useRef(1);
  const hasMoreRef = useRef(true);
  const loadingMoreRef = useRef(false);
  const loadingRef = useRef(true);
  const sentinelRef = useRef(null);

  useEffect(() => {
    pageRef.current = page;
    hasMoreRef.current = hasMore;
    loadingMoreRef.current = loadingMore;
    loadingRef.current = loading;
  }, [page, hasMore, loadingMore, loading]);

  useEffect(() => {
    const unsub = subscribeNotifications(() => {
      setUnreadNotifs(getUnreadCount());
    });
    return unsub;
  }, []);

  // Referral attribution state
  const [activeReferralCode, setActiveReferralCode] = useState(null);
  useEffect(() => {
    let current = true;
    queueMicrotask(() => {
      if (!current) return;
      try {
        const dismissed = localStorage.getItem('mshoppy_referral_banner_dismissed');
        const code = localStorage.getItem('mshoppy_referral_code');
        if (dismissed !== 'true' && code?.startsWith('MSHOPPY')) setActiveReferralCode(code);
        setUnreadNotifs(getUnreadCount());
      } catch {
        /* Storage is optional. */
      }
    });
    return () => {
      current = false;
    };
  }, []);

  // 1. Load Categories, Banners & Wishlist on mount
  useEffect(() => {
    let isMounted = true;
    async function loadStaticData() {
      try {
        const [catsData, wishData, bannersData] = await Promise.all([
          getCategories(),
          getWishlist(),
          getBanners(),
        ]);

        if (isMounted) {
          if (bannersData && bannersData.length > 0) {
            setBanners(bannersData);
            try {
              localStorage.setItem('mshoppy_cached_banners', JSON.stringify(bannersData));
            } catch {
              /* ignore */
            }
          }
          if (catsData && catsData.length > 0) {
            setDbCategories(catsData);
            try {
              sessionStorage.setItem('mshoppy_cached_cats', JSON.stringify(catsData));
            } catch {
              /* ignore */
            }
          }
          if (wishData) setFavorites(wishData.map((w) => w.productId));
        }
      } catch (err) {
        console.error('Error loading static ecommerce data:', err);
      }
    }
    loadStaticData();
    return () => {
      isMounted = false;
    };
  }, []);

  // 2. Fetch Products on mount & whenever Category, Search, or Sidebar Filters change
  useEffect(() => {
    let isMounted = true;
    async function fetchInitialProducts() {
      setLoading(true);
      setLoadingMore(false);
      setPage(1);
      setHasMore(true);
      pageRef.current = 1;
      hasMoreRef.current = true;

      try {
        const targetCategory = selectedCategory === 'All' ? '' : selectedCategory;
        const filterCats = sidebarFilters.categories?.length > 0 ? sidebarFilters.categories.join(',') : '';
        const res = await getProducts({
          category: targetCategory,
          search: searchQuery,
          categories: filterCats,
          gender: sidebarFilters.gender || '',
          minPrice: sidebarFilters.priceRange?.min,
          maxPrice: sidebarFilters.priceRange?.max,
          minRating: sidebarFilters.minRating || '',
          minDiscount: sidebarFilters.minDiscount || '',
          sort: sortBy,
          page: 1,
          limit: 28,
          withMeta: true,
        });

        if (isMounted) {
          const loadedProds = res.products || [];
          setProducts(loadedProds);
          setTotalProducts(res.total || 0);
          setHasMore(res.hasMore);
          hasMoreRef.current = res.hasMore;
          if (loadedProds.length > 0 && !filterCats && !sidebarFilters.gender) {
            try {
              sessionStorage.setItem('mshoppy_cached_home_prods', JSON.stringify(loadedProds));
              if (!localStorage.getItem('mshoppy_cached_catalog_prods')) {
                localStorage.setItem('mshoppy_cached_catalog_prods', JSON.stringify(loadedProds.slice(0, 24)));
              }
            } catch {
              // ignore storage quota errors
            }
          }
        }
      } catch (err) {
        console.error('Error loading initial products:', err);
      } finally {
        if (isMounted) setLoading(false);
      }
    }

    fetchInitialProducts();
    return () => {
      isMounted = false;
    };
  }, [
    selectedCategory,
    searchQuery,
    sortBy,
    sidebarFilters.categories,
    sidebarFilters.gender,
    sidebarFilters.priceRange,
    sidebarFilters.minRating,
    sidebarFilters.minDiscount,
  ]);

  // 3. Load Next Batch (Infinite Scroll)
  const loadMoreProducts = useCallback(async () => {
    if (loadingMoreRef.current || !hasMoreRef.current || loadingRef.current) return;

    loadingMoreRef.current = true;
    setLoadingMore(true);

    const nextPage = pageRef.current + 1;
    const targetCategory = selectedCategory === 'All' ? '' : selectedCategory;
    const filterCats = sidebarFilters.categories?.length > 0 ? sidebarFilters.categories.join(',') : '';

    try {
      const res = await getProducts({
        category: targetCategory,
        search: searchQuery,
        categories: filterCats,
        gender: sidebarFilters.gender || '',
        minPrice: sidebarFilters.priceRange?.min,
        maxPrice: sidebarFilters.priceRange?.max,
        minRating: sidebarFilters.minRating || '',
        minDiscount: sidebarFilters.minDiscount || '',
        sort: sortBy,
        page: nextPage,
        limit: 28,
        withMeta: true,
      });

      if (res.products && res.products.length > 0) {
        setProducts((prev) => {
          const existingIds = new Set(prev.map((p) => p.id));
          const newItems = res.products.filter((p) => !existingIds.has(p.id));
          return [...prev, ...newItems];
        });
        setPage(nextPage);
        pageRef.current = nextPage;
        setHasMore(res.hasMore);
        hasMoreRef.current = res.hasMore;
        setTotalProducts(res.total || 0);
      } else {
        setHasMore(false);
        hasMoreRef.current = false;
      }
    } catch (err) {
      console.error('Error loading more products:', err);
    } finally {
      loadingMoreRef.current = false;
      setLoadingMore(false);
    }
  }, [
    selectedCategory,
    searchQuery,
    sortBy,
    sidebarFilters.categories,
    sidebarFilters.gender,
    sidebarFilters.priceRange,
    sidebarFilters.minRating,
    sidebarFilters.minDiscount,
  ]);

  // 4. Dual Sentinel (IntersectionObserver + Window Scroll Listener)
  useEffect(() => {
    const sentinel = sentinelRef.current;
    let observer = null;

    if (sentinel) {
      observer = new IntersectionObserver(
        (entries) => {
          if (entries[0].isIntersecting && hasMoreRef.current && !loadingMoreRef.current && !loadingRef.current) {
            if (pageRef.current < 2) {
              loadMoreProducts();
            }
          }
        },
        { rootMargin: '300px' }
      );
      observer.observe(sentinel);
    }

    const handleWindowScroll = () => {
      if (loadingMoreRef.current || !hasMoreRef.current || loadingRef.current) return;
      if (pageRef.current >= 2) return;
      const scrollY = window.scrollY || window.pageYOffset;
      const visibleHeight = window.innerHeight;
      const totalHeight = document.documentElement.scrollHeight;

      if (totalHeight - (scrollY + visibleHeight) < 600) {
        loadMoreProducts();
      }
    };

    window.addEventListener('scroll', handleWindowScroll, { passive: true });

    return () => {
      if (observer) observer.disconnect();
      window.removeEventListener('scroll', handleWindowScroll);
    };
  }, [loadMoreProducts]);

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (searchContainerRef.current && !searchContainerRef.current.contains(e.target)) {
        setShowSuggestions(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Auto-scroll hero banner carousel
  useEffect(() => {
    if (isBannerPaused || !banners || banners.length <= 1) return;
    const timer = setInterval(() => {
      setActiveSlide((prev) => (prev + 1) % banners.length);
    }, 5200);
    return () => clearInterval(timer);
  }, [isBannerPaused, banners]);

  const handleToggleFavorite = async (id, e, productObj = null) => {
    e.stopPropagation();
    try {
      setFavorites((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));
      await toggleWishlist(id, productObj);
    } catch (err) {
      console.warn('Toggle favorite:', err);
    }
  };

  const handleSearchSubmit = (overrideQuery) => {
    const term = (overrideQuery !== undefined ? overrideQuery : searchQuery).trim();
    setShowSuggestions(false);
    if (term) {
      navigate(`/search?q=${encodeURIComponent(term)}`);
    } else {
      navigate('/search');
    }
  };

  const activeCategoryObj = useMemo(() => {
    if (!selectedCategory || selectedCategory === 'All') return null;
    return dbCategories.find((c) => c.name === selectedCategory || c.slug === selectedCategory);
  }, [dbCategories, selectedCategory]);

  const activeSubcats = useMemo(() => {
    if (!activeCategoryObj) return [];
    return activeCategoryObj.subcategories || ['All'];
  }, [activeCategoryObj]);

  const displayedProducts = useMemo(() => {
    if (!products) return [];
    let list = [...products];

    // 1. Curated offer filter
    if (curatedFilter === 'Under ₹349') {
      list = list.filter((p) => Number(p.price) <= 349);
    } else if (curatedFilter === '4★ & Above') {
      list = list.filter((p) => Number(p.rating || 0) >= 4.0);
    } else if (curatedFilter === 'Trending') {
      list.sort((a, b) => (b.reviewsCount || 0) - (a.reviewsCount || 0));
    } else if (curatedFilter === 'Essentials') {
      list = list.filter((p) => {
        const rawCat =
          typeof p.category === 'object' ? p.category?.name || p.category?.slug || '' : p.category || '';
        const cat = `${rawCat} ${p.categoryName || ''} ${p.categorySlug || ''} ${p.subCategory || ''}`.toLowerCase();
        return (
          cat.includes('home') ||
          cat.includes('kitchen') ||
          cat.includes('beauty') ||
          cat.includes('personal') ||
          cat.includes('essential')
        );
      });
    }

    // 2. Subcategory filter
    if (selectedSubcat !== 'All') {
      const term = selectedSubcat.toLowerCase().trim();
      list = list.filter((p) => {
        const pSub = (p.subCategory || '').toLowerCase().trim();
        if (pSub === term) return true;
        if (pSub) return false;
        const full = `${p.title || ''} ${p.description || ''}`.toLowerCase();
        return full.includes(term);
      });
    }

    // 3. Sidebar Categories filter
    if (sidebarFilters.categories?.length > 0) {
      const CATEGORY_DEFINITIONS = {
        'women tops and tunics': {
          targetSlugs: ['women-western'],
          terms: ['top', 'tops', 'tunic', 'tunics', 'crop top', 'peplum'],
          negativeTerms: ['laptop', 'desktop', 'tabletop'],
        },
        'women tshirts': {
          targetSlugs: ['women-western'],
          terms: ['tshirt', 't-shirt', 'tee'],
        },
        sarees: {
          targetSlugs: ['women-ethnic'],
          terms: ['saree', 'sari'],
        },
        kurtis: {
          targetSlugs: ['women-ethnic'],
          terms: ['kurti', 'kurta', 'anarkali'],
        },
        blouses: {
          targetSlugs: ['women-ethnic'],
          terms: ['blouse'],
        },
        dresses: {
          targetSlugs: ['women-western'],
          terms: ['dress', 'midi', 'maxi', 'frock', 'gown'],
        },
        perfumes: {
          targetSlugs: ['beauty-health'],
          terms: ['perfume', 'edp', 'fragrance', 'body mist', 'deodorant', 'attar', 'cologne'],
        },
        lipsticks: {
          targetSlugs: ['beauty-health'],
          terms: ['lipstick', 'lip gloss', 'lip balm', 'lip crayon', 'matte lip'],
        },
        'hair oil': {
          targetSlugs: ['beauty-health'],
          terms: ['hair oil', 'ayurvedic oil', 'oil'],
        },
        handbags: {
          targetSlugs: ['jewellery', 'accessories'],
          terms: ['handbag', 'tote bag', 'sling bag', 'clutch', 'backpack', 'purse', 'bag', 'tote', 'sling'],
        },
        footwear: {
          targetSlugs: ['footwear'],
          terms: ['shoe', 'chappal', 'sandal', 'loafer', 'sneaker', 'clog', 'flat', 'heel', 'footwear', 'boots', 'slippers'],
        },
        'audio & earbuds': {
          targetSlugs: ['electronics'],
          terms: ['earbud', 'headphone', 'tws', 'speaker', 'bluetooth', 'earphone', 'neckband'],
        },
        'earrings & studs': {
          targetSlugs: ['jewellery'],
          terms: ['earring', 'stud', 'jhumka', 'jhumki', 'bali'],
        },
        'analog watches': {
          targetSlugs: ['jewellery', 'electronics'],
          terms: ['watch', 'analog'],
        },
        bedsheets: {
          targetSlugs: ['home-kitchen'],
          terms: ['bedsheet', 'bed sheet', 'bed cover', 'sheet'],
        },
        'fridge covers': {
          targetSlugs: ['home-kitchen'],
          terms: ['fridge cover', 'refrigerator cover'],
        },
        'appliance covers': {
          targetSlugs: ['home-kitchen'],
          terms: ['appliance cover', 'washing machine cover', 'cover'],
        },
        'caps & hats': {
          targetSlugs: ['men', 'women-western', 'kids'],
          terms: ['cap', 'hat', 'beanie'],
          negativeTerms: ['handicap', 'landscape'],
        },
      };

      list = list.filter((p) => {
        const catSlug = (p.categorySlug || p.category?.slug || '').toLowerCase();
        const title = (p.title || '').toLowerCase();
        const subCat = (p.subCategory || '').toLowerCase();
        const fullText = `${title} ${subCat}`;

        return sidebarFilters.categories.some((filterCat) => {
          const raw = filterCat.toLowerCase().trim();
          const rule = CATEGORY_DEFINITIONS[raw];

          if (!rule) {
            const fallback = raw.endsWith('s') ? raw.slice(0, -1) : raw;
            return fullText.includes(fallback);
          }

          if (rule.targetSlugs && !rule.targetSlugs.includes(catSlug)) {
            return false;
          }

          if (rule.negativeTerms?.some((neg) => title.includes(neg))) {
            return false;
          }

          return rule.terms.some((term) => {
            const regex = new RegExp(`\\b${term}\\b`, 'i');
            return regex.test(title) || regex.test(subCat) || fullText.includes(term);
          });
        });
      });
    }

    // 4. Gender filter
    if (sidebarFilters.gender) {
      const g = sidebarFilters.gender.toLowerCase().trim();
      list = list.filter((p) => {
        const catName = typeof p.category === 'object' ? p.category?.name || '' : p.category || '';
        const slug = (p.categorySlug || '').toLowerCase();
        const title = (p.title || '').toLowerCase();
        const desc = (p.description || '').toLowerCase();
        const text = `${title} ${catName} ${slug} ${p.gender || ''} ${desc}`.toLowerCase();

        if (g === 'men') {
          if (slug.startsWith('women')) return false;
          const clean = text.replace(/\bwomen('s)?\b|\bladies\b|\bfemale\b/gi, '');
          return (
            slug === 'men' ||
            slug === 'men-western' ||
            slug === 'men-ethnic' ||
            /\b(men|mens|men's|male|gentlemen)\b/i.test(clean)
          );
        }

        if (g === 'women') {
          return slug.startsWith('women') || slug === 'jewellery' || /\b(women|womens|women's|female|ladies)\b/i.test(text);
        }

        if (g === 'boys' || g === 'boy') {
          return /\b(boys?|boy's)\b/i.test(title) || (slug === 'kids' && !/\b(girls?)\b/i.test(title));
        }

        if (g === 'girls' || g === 'girl') {
          return /\b(girls?|girl's)\b/i.test(title) || (slug === 'kids' && !/\b(boys?)\b/i.test(title));
        }

        return text.includes(g);
      });
    }

    // 5. Price Range filter
    if (sidebarFilters.priceRange) {
      const { min, max } = sidebarFilters.priceRange;
      list = list.filter((p) => {
        const pr = Number(p.price);
        if (min !== undefined && pr < min) return false;
        if (max !== undefined && pr > max) return false;
        return true;
      });
    }

    // 6. Rating filter
    if (sidebarFilters.minRating) {
      list = list.filter((p) => Number(p.rating || 0) >= sidebarFilters.minRating);
    }

    // 7. Colors filter
    if (sidebarFilters.colors?.length > 0) {
      list = list.filter((p) => {
        const text = `${p.title || ''} ${p.color || ''} ${p.description || ''}`.toLowerCase();
        return sidebarFilters.colors.some((c) => text.includes(c.toLowerCase()));
      });
    }

    // 8. Size filter
    if (sidebarFilters.sizes?.length > 0) {
      list = list.filter((p) => {
        const sizes = Array.isArray(p.sizes) ? p.sizes : [p.size].filter(Boolean);
        if (sizes.length === 0) return true;
        return sidebarFilters.sizes.some((s) => sizes.includes(s));
      });
    }

    // 9. Discount filter
    if (sidebarFilters.minDiscount) {
      list = list.filter((p) => Number(p.discountPercentage || 0) >= sidebarFilters.minDiscount);
    }

    // 10. Mall Only filter
    if (sidebarFilters.mallOnly) {
      list = list.filter((p) => p.isMall || p.discountPercentage >= 30 || p.rating >= 4.0);
    }

    // 11. Sorting
    if (sortBy === 'price_asc') {
      list.sort((a, b) => Number(a.price) - Number(b.price));
    } else if (sortBy === 'price_desc') {
      list.sort((a, b) => Number(b.price) - Number(a.price));
    } else if (sortBy === 'rating') {
      list.sort((a, b) => Number(b.rating || 0) - Number(a.rating || 0));
    } else if (sortBy === 'popularity') {
      list.sort((a, b) => (b.reviewsCount || 0) - (a.reviewsCount || 0));
    } else if (sortBy === 'newest') {
      list.sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
    }

    return list;
  }, [products, selectedSubcat, curatedFilter, sidebarFilters, sortBy]);

  const visualCategories = useMemo(
    () => (dbCategories || []).filter((c) => c.imageUrl || c.image),
    [dbCategories]
  );

  const categoryTabs = useMemo(
    () => [
      { name: 'All', slug: 'All', label: 'All Items' },
      ...dbCategories.map((c) => ({
        name: c.name,
        slug: c.slug,
        label: formatCategoryLabel(c.name),
      })),
    ],
    [dbCategories]
  );

  const handleBannerAction = (banner) => {
    if (banner.targetCategory) {
      setSelectedCategory(banner.targetCategory);
      setSelectedSubcat('All');
      const el = document.getElementById('products-grid-section');
      if (el) el.scrollIntoView({ behavior: 'smooth' });
    } else if (banner.targetUrl) {
      navigate(banner.targetUrl);
    }
  };

  return (
    <div className="bg-[#faf8f5] font-sans text-[#1a1618] min-h-screen flex flex-col">
      {/* Navigation Drawer */}
      <NavDrawer
        isOpen={isDrawerOpen}
        onClose={() => setIsDrawerOpen(false)}
        role="customer"
        isCustomer={true}
      />

      {/* Slim Top Utility & Partner Bar */}
      <div className="hidden lg:block bg-[#1a1518] text-[#e8e1e4] text-[11px]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-9 flex items-center justify-between gap-6">
          <div className="flex items-center gap-5">
            <span className="inline-flex items-center gap-1.5 font-medium">
              <Truck className="w-3.5 h-3.5 text-[#ff85a9]" strokeWidth={2} />
              Free delivery on eligible orders
            </span>
            <span className="text-[#5e5559]" aria-hidden="true">|</span>
            <span className="inline-flex items-center gap-1.5 font-medium">
              <Banknote className="w-3.5 h-3.5 text-[#5fde88]" strokeWidth={2} />
              Cash on Delivery
            </span>
            <span className="text-[#5e5559]" aria-hidden="true">|</span>
            <span className="inline-flex items-center gap-1.5 font-medium">
              <RotateCcw className="w-3.5 h-3.5 text-[#e8e1e4]" strokeWidth={2} />
              7-Day easy returns
            </span>
          </div>

          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => navigate('/supplier')}
              className="inline-flex items-center gap-1.5 font-semibold text-white hover:text-[#ff85a9] transition-colors cursor-pointer"
            >
              <Store className="w-3.5 h-3.5" strokeWidth={2} />
              <span>Become a Supplier</span>
            </button>
            <span className="text-[#5e5559]" aria-hidden="true">|</span>
            <button
              type="button"
              onClick={() => navigate('/dropshipper')}
              className="inline-flex items-center gap-1.5 font-semibold text-white hover:text-[#ff85a9] transition-colors cursor-pointer"
            >
              <Share2 className="w-3.5 h-3.5" strokeWidth={2} />
              <span>Join as Dropshipper</span>
            </button>
          </div>
        </div>
      </div>

      {/* Main Sticky Header */}
      <header className="sticky top-0 w-full bg-white/95 backdrop-blur-md border-b border-[#e6dfd8] z-40">
        <div className="max-w-7xl mx-auto px-3.5 sm:px-6 lg:px-8 h-16 sm:h-[72px] flex items-center justify-between gap-3 sm:gap-6">
          {/* Logo & Drawer Trigger */}
          <div className="flex items-center gap-2 sm:gap-3 min-w-0 shrink-0">
            <button
              type="button"
              onClick={() => setIsDrawerOpen(true)}
              className="w-9 h-9 rounded-lg flex items-center justify-center text-[#1a1618] hover:bg-[#f3efe9] transition-colors cursor-pointer shrink-0"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" strokeWidth={2} />
            </button>
            <button
              type="button"
              onClick={() => navigate('/')}
              className="flex items-center gap-2.5 cursor-pointer group select-none"
              aria-label="MShoppy Home"
            >
              <img
                src="/mshoppy-logo.png"
                alt="MShoppy"
                className="w-8 h-8 sm:w-9 sm:h-9 object-contain rounded-lg border border-[#e6dfd8] bg-white transition-transform group-hover:scale-105"
              />
              <span className="text-lg sm:text-[22px] font-extrabold text-[#b90041] font-headline tracking-[-0.03em] whitespace-nowrap">
                MShoppy
              </span>
            </button>
          </div>

          {/* Desktop Search Bar */}
          <div ref={searchContainerRef} className="flex-1 max-w-xl hidden md:block relative">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleSearchSubmit();
              }}
              className="relative flex items-center"
            >
              <button
                type="submit"
                className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#73686d] hover:text-[#b90041] transition-colors cursor-pointer flex items-center justify-center"
                title="Search"
                aria-label="Submit search"
              >
                <Search className="w-[18px] h-[18px]" strokeWidth={2} />
              </button>

              <input
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setShowSuggestions(true);
                }}
                onFocus={() => setShowSuggestions(true)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleSearchSubmit();
                  }
                }}
                className="w-full bg-[#f3efe9] border border-[#e6dfd8] rounded-xl py-2.5 pl-11 pr-10 focus:border-[#b90041] focus:ring-2 focus:ring-[#b90041]/15 focus:bg-white transition-all text-sm outline-none text-[#1a1618] placeholder:text-[#73686d]"
                placeholder="Search sarees, kurtis, footwear, electronics…"
                type="text"
              />

              {searchQuery && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setShowSuggestions(false);
                  }}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 w-6 h-6 rounded-full flex items-center justify-center text-[#73686d] hover:text-[#1a1618] hover:bg-[#e6dfd8]/60 transition-colors cursor-pointer"
                  aria-label="Clear search"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </form>

            {/* Suggestions Dropdown */}
            {showSuggestions && (
              <div className="absolute left-0 right-0 top-full mt-2 bg-white rounded-xl shadow-[0_18px_40px_-12px_rgba(26,22,24,0.18)] border border-[#e6dfd8] p-3.5 z-50">
                <div>
                  <span className="text-[11px] font-bold text-[#73686d] uppercase tracking-[0.06em] block mb-2 px-1">
                    Popular searches
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {['Saree', 'Kurti', 'Denim Jacket', 'Sneakers', 'Headphones', 'Bedsheet'].map((tag) => (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => {
                          setSearchQuery(tag);
                          handleSearchSubmit(tag);
                        }}
                        className="text-xs bg-[#faf8f5] hover:bg-[#fdf1f5] hover:text-[#b90041] hover:border-[#f3c8d6] border border-[#e6dfd8] text-[#1a1618] px-3 py-1 rounded-full font-medium transition-colors cursor-pointer inline-flex items-center gap-1"
                      >
                        <TrendingUp className="w-3 h-3 text-[#73686d]" />
                        {tag}
                      </button>
                    ))}
                  </div>
                </div>

                {searchQuery.trim() && (
                  <div className="pt-3 mt-3 border-t border-[#e6dfd8]">
                    <span className="text-[11px] font-bold text-[#73686d] uppercase tracking-[0.06em] block mb-2 px-1">
                      Matching products
                    </span>
                    <div className="max-h-60 overflow-y-auto divide-y divide-[#f3efe9]">
                      {products.slice(0, 4).map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            setShowSuggestions(false);
                            navigate(`/product?id=${item.id}`);
                          }}
                          className="w-full flex items-center gap-3 p-2 hover:bg-[#faf8f5] rounded-lg cursor-pointer transition-colors text-left group"
                        >
                          <img
                            src={item.images?.[0] || item.image || FALLBACK_PRODUCT_IMG}
                            alt={item.title}
                            className="w-10 h-12 rounded-md object-cover bg-[#f3efe9] shrink-0"
                            onError={(e) => {
                              e.currentTarget.onerror = null;
                              e.currentTarget.src = FALLBACK_PRODUCT_IMG;
                            }}
                          />
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-semibold text-[#1a1618] truncate group-hover:text-[#b90041]">
                              {item.title}
                            </p>
                            <p className="text-[11px] text-[#5e5559] flex items-center gap-2 mt-0.5 tabular-nums">
                              <span className="font-bold text-[#1a1618]">₹{item.price}</span>
                              {item.discountPercentage > 0 && (
                                <span className="text-[#b90041] font-semibold">
                                  {item.discountPercentage}% off
                                </span>
                              )}
                            </p>
                          </div>
                          <ChevronRight className="w-4 h-4 text-[#73686d] group-hover:text-[#b90041] shrink-0" />
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Right Action Icons */}
          <div className="flex items-center gap-1 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={() => navigate('/notifications')}
              className="relative w-9 h-9 sm:w-10 sm:h-10 rounded-lg text-[#1a1618] hover:bg-[#f3efe9] flex items-center justify-center transition-colors cursor-pointer"
              aria-label="Notifications"
              title="Notifications"
            >
              <Bell className="w-[19px] h-[19px]" strokeWidth={1.9} />
              {unreadNotifs > 0 && (
                <span className="absolute top-1 right-1 min-w-[16px] h-4 px-1 bg-[#b90041] text-white text-[9px] font-bold rounded-full flex items-center justify-center tabular-nums">
                  {unreadNotifs}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => navigate('/wishlist')}
              className="relative w-9 h-9 sm:w-10 sm:h-10 rounded-lg text-[#1a1618] hover:bg-[#f3efe9] flex items-center justify-center transition-colors cursor-pointer"
              aria-label="Wishlist"
              title="My Wishlist"
            >
              <Heart className="w-[19px] h-[19px]" strokeWidth={1.9} />
              {favorites.length > 0 && (
                <span className="absolute top-1 right-1 min-w-[16px] h-4 px-1 bg-[#b90041] text-white text-[9px] font-bold rounded-full flex items-center justify-center tabular-nums">
                  {favorites.length}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => navigate('/cart')}
              className="relative w-9 h-9 sm:w-10 sm:h-10 rounded-lg text-[#1a1618] hover:bg-[#f3efe9] flex items-center justify-center transition-colors cursor-pointer"
              aria-label="Shopping Bag"
              title="Shopping Cart"
            >
              <ShoppingBag className="w-[19px] h-[19px]" strokeWidth={1.9} />
              {cartCount > 0 && (
                <span className="absolute top-1 right-1 min-w-[16px] h-4 px-1 bg-[#b90041] text-white text-[9px] font-bold rounded-full flex items-center justify-center tabular-nums">
                  {cartCount}
                </span>
              )}
            </button>

            <div className="h-6 w-px bg-[#e6dfd8] mx-1 hidden sm:block" aria-hidden="true" />

            {registeredName ? (
              <button
                type="button"
                onClick={() => navigate('/user-dashboard1?tab=profile')}
                className="flex items-center gap-2 pl-1 pr-1 sm:pr-3 py-1 rounded-full bg-[#faf8f5] hover:bg-[#f3efe9] border border-[#e6dfd8] transition-colors cursor-pointer shrink-0"
                title={`Logged in as ${registeredName}`}
              >
                <span className="w-7 h-7 rounded-full bg-[#b90041] text-white flex items-center justify-center font-bold text-xs uppercase shrink-0">
                  {registeredName.trim().charAt(0) || 'U'}
                </span>
                <span className="hidden sm:inline text-xs font-semibold text-[#1a1618] max-w-[120px] truncate">
                  {registeredName}
                </span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => navigate('/user/login')}
                className="flex items-center gap-1.5 px-2.5 sm:px-4 h-9 sm:h-10 rounded-xl text-xs font-bold text-white bg-[#1a1618] hover:bg-[#b90041] transition-colors cursor-pointer shrink-0"
                title="Sign In / Register"
              >
                <User className="w-4 h-4" strokeWidth={2} />
                <span className="hidden sm:inline">Sign In</span>
              </button>
            )}
          </div>
        </div>

        {/* Mobile Search Bar */}
        <div className="md:hidden px-3.5 pb-3 pt-0.5 bg-white">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSearchSubmit();
            }}
            className="relative flex items-center"
          >
            <button
              type="submit"
              className="absolute left-3 top-1/2 -translate-y-1/2 text-[#73686d] flex items-center justify-center"
              aria-label="Submit search"
            >
              <Search className="w-4 h-4" strokeWidth={2} />
            </button>
            <input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full bg-[#f3efe9] border border-[#e6dfd8] rounded-xl py-2 pl-9 pr-3 text-xs text-[#1a1618] placeholder:text-[#73686d] focus:border-[#b90041] focus:bg-white outline-none"
              placeholder="Search sarees, kurtis, electronics…"
              type="text"
            />
          </form>
        </div>
      </header>

      {/* Active Friend Referral Banner */}
      {activeReferralCode && (
        <div className="bg-[#fdf1f5] border-b border-[#f3c8d6] text-[#6d0026] px-4 py-2 text-xs">
          <div className="max-w-7xl mx-auto flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 mx-auto">
              <Tag className="w-3.5 h-3.5 text-[#b90041] shrink-0" />
              <span>
                Friend invite active: <strong>Flat 40% off (up to ₹100)</strong> on your 1st order — code{' '}
                <span className="font-mono font-bold text-[#b90041] bg-white border border-[#f3c8d6] px-1.5 py-0.5 rounded">
                  {activeReferralCode}
                </span>
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                setActiveReferralCode(null);
                try {
                  localStorage.setItem('mshoppy_referral_banner_dismissed', 'true');
                } catch {
                  /* ignore */
                }
              }}
              aria-label="Dismiss referral notice"
              className="text-[#6d0026] hover:text-[#1a1618] p-0.5 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      <main className="flex-1 w-full max-w-7xl mx-auto px-3.5 sm:px-6 lg:px-8 pb-24 md:pb-14">
        {/* ── 1. HERO BANNER CAROUSEL (Real photo framed cleanly on mobile & desktop) ── */}
        <section
          aria-label="Featured promotions"
          className="mt-4 sm:mt-6 relative overflow-hidden rounded-2xl border border-[#e6dfd8] bg-[#1a1518] group select-none"
          onMouseEnter={() => setIsBannerPaused(true)}
          onMouseLeave={() => setIsBannerPaused(false)}
        >
          {banners.length === 0 ? (
            <div className="h-[320px] sm:h-[380px] md:h-[420px] flex items-center px-6 sm:px-12 bg-[#1a1518]">
              <div className="max-w-lg space-y-4">
                <div className="h-5 w-24 rounded-full bg-white/15 animate-pulse" />
                <div className="h-10 w-80 rounded bg-white/15 animate-pulse" />
                <div className="h-5 w-60 rounded bg-white/10 animate-pulse" />
                <div className="h-11 w-36 rounded-xl bg-[#b90041]/60 animate-pulse" />
              </div>
            </div>
          ) : (
            <div
              className="flex transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] h-[320px] sm:h-[380px] md:h-[420px]"
              style={{ transform: `translateX(-${activeSlide * 100}%)` }}
            >
              {banners.map((banner, idx) => {
                const badgeLabel = banner.badgeText || banner.badge;
                const btnLabel = banner.buttonText || 'Shop Now';
                const slideNum = String(idx + 1).padStart(2, '0');
                const slideTotal = String(banners.length).padStart(2, '0');

                return (
                  <div
                    key={banner.id || idx}
                    onClick={() => handleBannerAction(banner)}
                    className="w-full shrink-0 relative h-full cursor-pointer overflow-hidden bg-[#1a1518]"
                  >
                    {/* Full-bleed banner photograph visible on both mobile and desktop */}
                    {banner.imageUrl && (
                      <img
                        src={banner.imageUrl}
                        alt={banner.title}
                        className="absolute inset-0 w-full h-full object-cover object-top sm:object-[center_22%] transition-transform duration-700 group-hover:scale-[1.02]"
                      />
                    )}

                    {/* Directional editorial scrim — guarantees >=7:1 text contrast with zero harsh split */}
                    <div
                      className="absolute inset-0 bg-gradient-to-t from-[#1a1518]/95 via-[#1a1518]/60 to-[#1a1518]/20 sm:bg-gradient-to-r sm:from-[#1a1518]/95 sm:via-[#1a1518]/72 sm:to-[#1a1518]/15"
                      aria-hidden="true"
                    />

                    {/* Foreground copy anchored cleanly */}
                    <div className="relative z-10 h-full flex flex-col justify-end sm:justify-center p-6 sm:px-12 md:px-16 pb-12 sm:pb-8 max-w-xl">
                      {badgeLabel && (
                        <div className="mb-3">
                          <span className="inline-flex items-center gap-1.5 bg-[#b90041] text-white text-[10px] sm:text-[11px] font-bold uppercase tracking-[0.08em] px-2.5 py-1 rounded-md">
                            {badgeLabel}
                          </span>
                        </div>
                      )}

                      <h1 className="font-headline text-[28px] sm:text-4xl md:text-[46px] font-extrabold text-white leading-[1.06] tracking-[-0.03em] text-balance">
                        {banner.title}
                      </h1>

                      {banner.subtitle && (
                        <p className="mt-2.5 text-sm sm:text-base text-[#f0e9ec] max-w-md leading-relaxed line-clamp-2">
                          {banner.subtitle}
                        </p>
                      )}

                      <div className="mt-5 sm:mt-6 flex items-center gap-4">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleBannerAction(banner);
                          }}
                          className="inline-flex items-center gap-2 bg-white hover:bg-[#fdf1f5] text-[#1a1618] font-bold px-5 sm:px-6 py-2.5 sm:py-3 rounded-xl text-xs sm:text-sm transition-colors cursor-pointer"
                        >
                          <span>{btnLabel}</span>
                          <ArrowRight className="w-4 h-4 text-[#b90041]" strokeWidth={2.25} />
                        </button>

                        {banners.length > 1 && (
                          <span className="text-xs font-medium text-white/75 tabular-nums hidden sm:inline">
                            {slideNum} / {slideTotal}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Carousel Controls */}
          {banners.length > 1 && (
            <>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setActiveSlide((prev) => (prev - 1 + banners.length) % banners.length);
                }}
                className="absolute left-3 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-white/90 hover:bg-white text-[#1a1618] flex items-center justify-center opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity cursor-pointer shadow-md z-20"
                aria-label="Previous promotion"
              >
                <ChevronLeft className="w-4 h-4" strokeWidth={2.25} />
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setActiveSlide((prev) => (prev + 1) % banners.length);
                }}
                className="absolute right-3 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-white/90 hover:bg-white text-[#1a1618] flex items-center justify-center opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity cursor-pointer shadow-md z-20"
                aria-label="Next promotion"
              >
                <ChevronRight className="w-4 h-4" strokeWidth={2.25} />
              </button>

              {/* Progress dots */}
              <div className="absolute bottom-4 left-6 sm:left-12 md:left-16 flex items-center gap-2 z-20">
                {banners.map((_, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setActiveSlide(idx);
                    }}
                    aria-label={`Show promotion ${idx + 1}`}
                    aria-current={activeSlide === idx ? 'true' : undefined}
                    className={`h-1.5 rounded-full transition-all cursor-pointer ${
                      activeSlide === idx ? 'w-7 bg-[#b90041]' : 'w-2 bg-white/55 hover:bg-white/80'
                    }`}
                  />
                ))}
              </div>
            </>
          )}
        </section>

        {/* ── 2. TRUST GUARANTEE RAIL (Single hairline-ruled strip — zero stacked icon boxes) ── */}
        <section
          aria-label="Shopping guarantees"
          className="mt-4 bg-white border border-[#e6dfd8] rounded-xl grid grid-cols-2 md:grid-cols-4 divide-y md:divide-y-0 divide-[#e6dfd8] md:divide-x overflow-hidden"
        >
          {[
            { icon: Truck, title: 'Free Delivery', note: 'On eligible orders', accent: 'text-[#b90041]' },
            { icon: Banknote, title: 'Cash on Delivery', note: 'Pay at your doorstep', accent: 'text-[#0b6e4f]' },
            { icon: RotateCcw, title: '7-Day Returns', note: 'Simple refund process', accent: 'text-[#1a1618]' },
            { icon: BadgeCheck, title: 'Lowest Prices', note: 'Factory-direct rates', accent: 'text-[#b90041]' },
          ].map(({ icon: Icon, title, note, accent }, idx) => (
            <div
              key={title}
              className={`px-4 py-3 flex items-center gap-3 ${idx % 2 === 1 ? 'border-l border-[#e6dfd8] md:border-l-0' : ''}`}
            >
              <Icon className={`w-[18px] h-[18px] shrink-0 ${accent}`} strokeWidth={1.9} />
              <div className="min-w-0">
                <p className="text-xs font-bold text-[#1a1618] truncate">{title}</p>
                <p className="text-[11px] text-[#5e5559] truncate">{note}</p>
              </div>
            </div>
          ))}
        </section>

        {/* Mobile Partner Quick Links (since top bar is hidden < lg) */}
        <div className="lg:hidden mt-3 flex items-center gap-2 overflow-x-auto no-scrollbar">
          <button
            type="button"
            onClick={() => navigate('/supplier')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-[#e6dfd8] text-[11px] font-semibold text-[#1a1618] whitespace-nowrap cursor-pointer shrink-0"
          >
            <Store className="w-3.5 h-3.5 text-[#b90041]" />
            <span>Become a Supplier</span>
          </button>
          <button
            type="button"
            onClick={() => navigate('/dropshipper')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-[#e6dfd8] text-[11px] font-semibold text-[#1a1618] whitespace-nowrap cursor-pointer shrink-0"
          >
            <Share2 className="w-3.5 h-3.5 text-[#b90041]" />
            <span>Join as Dropshipper</span>
          </button>
        </div>

        {/* ── 3. ORIGINAL BRANDS CATEGORY LOOKBOOK RAIL ── */}
        {visualCategories.length > 0 && (
          <section className="mt-10 sm:mt-12" aria-labelledby="original-brands-heading">
            <div className="flex items-end justify-between gap-4 pb-3 border-b border-[#e6dfd8] mb-5">
              <div className="flex items-center gap-2">
                <h2
                  id="original-brands-heading"
                  className="font-headline font-extrabold text-xl sm:text-2xl text-[#1a1618] tracking-[-0.02em]"
                >
                  Original Brands
                </h2>
                <BadgeCheck className="w-5 h-5 text-[#0b6e4f] shrink-0" strokeWidth={2.2} aria-label="Verified" />
              </div>
              <button
                type="button"
                onClick={() => navigate('/explorer')}
                className="text-[#b90041] hover:text-[#940034] text-xs font-bold inline-flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap"
              >
                <span>View all</span>
                <ChevronRight className="w-3.5 h-3.5" strokeWidth={2.5} />
              </button>
            </div>

            <div className="relative group">
              {canScrollBrandLeft && (
                <button
                  type="button"
                  onClick={() => scrollBrandCategories('left')}
                  className="hidden sm:flex absolute -left-3 top-[38%] -translate-y-1/2 w-9 h-9 rounded-full bg-white border border-[#e6dfd8] shadow-md items-center justify-center text-[#1a1618] hover:border-[#b90041] transition-colors cursor-pointer z-10"
                  aria-label="Scroll categories left"
                >
                  <ChevronLeft className="w-4 h-4" strokeWidth={2.25} />
                </button>
              )}

              <div
                ref={brandCategoriesRef}
                onScroll={checkBrandScroll}
                className="flex gap-3 sm:gap-4 overflow-x-auto no-scrollbar pb-1 scroll-smooth"
              >
                {visualCategories.map((cat) => {
                  const displayLabel = formatCategoryLabel(cat.name);
                  const productCount = cat._count?.products;
                  const isActive = selectedCategory === cat.name || selectedCategory === cat.slug;

                  return (
                    <button
                      key={cat.id || cat.slug}
                      type="button"
                      onClick={() => {
                        setSelectedCategory(cat.name || cat.slug);
                        setSelectedSubcat('All');
                        const el = document.getElementById('products-grid-section');
                        if (el) el.scrollIntoView({ behavior: 'smooth' });
                      }}
                      className={`flex-shrink-0 w-[138px] sm:w-[162px] text-left rounded-xl bg-white border overflow-hidden transition-all cursor-pointer group/card ${
                        isActive
                          ? 'border-[#b90041] ring-1 ring-[#b90041]'
                          : 'border-[#e6dfd8] hover:border-[#cfc5bc]'
                      }`}
                    >
                      <div className="w-full aspect-[4/5] bg-[#f3efe9] overflow-hidden">
                        <img
                          src={cat.imageUrl || cat.image}
                          alt={displayLabel}
                          className="w-full h-full object-cover transition-transform duration-500 group-hover/card:scale-105"
                          loading="lazy"
                          onError={(e) => {
                            e.currentTarget.onerror = null;
                            e.currentTarget.src = FALLBACK_PRODUCT_IMG;
                          }}
                        />
                      </div>
                      <div className="px-3 py-2.5 border-t border-[#f3efe9]">
                        <span className="block text-xs font-bold text-[#1a1618] leading-snug group-hover/card:text-[#b90041] transition-colors">
                          {displayLabel}
                        </span>
                        {typeof productCount === 'number' && productCount > 0 && (
                          <span className="block text-[11px] text-[#73686d] mt-0.5 tabular-nums">
                            {productCount.toLocaleString()} {productCount === 1 ? 'item' : 'items'}
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={() => scrollBrandCategories('right')}
                className="hidden sm:flex absolute -right-3 top-[38%] -translate-y-1/2 w-9 h-9 rounded-full bg-white border border-[#e6dfd8] shadow-md items-center justify-center text-[#1a1618] hover:border-[#b90041] transition-colors cursor-pointer z-10"
                aria-label="Scroll categories right"
              >
                <ChevronRight className="w-4 h-4" strokeWidth={2.25} />
              </button>
            </div>
          </section>
        )}

        {/* ── 4. FEATURED BRANDS INDEX STRIP ── */}
        <section
          aria-label="Featured brands"
          className="mt-6 bg-white border-y border-[#e6dfd8] px-4 sm:px-6 py-4"
        >
          <div className="flex items-center justify-between gap-6 sm:gap-10 overflow-x-auto no-scrollbar">
            {FEATURED_BRAND_LOGOS.map((b) => (
              <button
                key={b.name}
                type="button"
                onClick={() => {
                  setSearchQuery(b.name);
                  handleSearchSubmit(b.name);
                }}
                className="flex-shrink-0 cursor-pointer flex items-center justify-center opacity-80 hover:opacity-100 transition-opacity select-none"
                title={`Shop ${b.name}`}
              >
                {b.badge === 'circle' ? (
                  <span className="w-9 h-9 rounded-full bg-[#1a1618] text-white font-black text-[9px] flex items-center justify-center tracking-tighter">
                    {b.display}
                  </span>
                ) : b.badge === 'square' ? (
                  <span className="w-8 h-8 rounded-md bg-[#b90041] text-white font-black text-sm flex items-center justify-center">
                    {b.display}
                  </span>
                ) : b.sub ? (
                  <span className="text-center leading-tight">
                    <span className={`block text-sm sm:text-base ${b.style}`}>{b.display}</span>
                    <span className="block text-[8px] font-bold text-[#73686d] uppercase tracking-[0.12em]">
                      {b.sub}
                    </span>
                  </span>
                ) : (
                  <span className={`inline-flex items-center gap-1 text-sm sm:text-base ${b.style}`}>
                    {b.showLeaf && <Leaf className="w-3.5 h-3.5 text-[#0b6e4f]" strokeWidth={2.2} />}
                    {b.display}
                  </span>
                )}
              </button>
            ))}
          </div>
        </section>

        {/* ── 5. PRICE-TAG VALUE STRIP: App Exclusive Ticket + 4 Curated Quick Filters ── */}
        <section className="mt-8 grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch" aria-label="Special offers">
          {/* Left: App Exclusive Ticket (Deep Plum-Charcoal + Rani-Magenta — zero yellow/purple clash) */}
          <div className="lg:col-span-5 bg-[#1a1518] text-white rounded-2xl p-6 sm:p-7 flex flex-col justify-between relative overflow-hidden">
            <div className="flex items-start justify-between gap-4">
              <div>
                <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.08em] text-[#ff85a9]">
                  <Smartphone className="w-3.5 h-3.5" />
                  App Exclusive
                </span>
                <div className="mt-3 flex items-baseline gap-2.5 flex-wrap">
                  <span className="font-headline font-extrabold text-5xl sm:text-[54px] leading-none tracking-[-0.03em] tabular-nums text-white">
                    35%
                  </span>
                  <span className="font-headline font-bold text-xl text-[#ff85a9] uppercase tracking-tight">
                    Off
                  </span>
                </div>
                <p className="mt-2 text-sm text-[#e8e1e4] font-medium">
                  Up to 35% off on your first order in the MShoppy app.
                </p>
              </div>
            </div>

            <div className="mt-6 pt-4 border-t border-dashed border-white/20 flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => setShowAppDownloadModal(true)}
                className="inline-flex items-center gap-2 bg-[#b90041] hover:bg-[#d61156] text-white px-5 py-2.5 rounded-xl font-bold text-xs sm:text-sm transition-colors cursor-pointer"
              >
                <span>Download App</span>
                <ArrowRight className="w-4 h-4" />
              </button>
              <span className="text-[11px] text-[#b8adb2]">T&amp;C Apply</span>
            </div>
          </div>

          {/* Right: 4 Curated Filter Tickets */}
          <div className="lg:col-span-7 bg-white border border-[#e6dfd8] rounded-2xl p-5 sm:p-6 flex flex-col justify-between">
            <div className="flex items-center justify-between gap-2 pb-4 border-b border-[#e6dfd8]">
              <h2 className="font-headline font-extrabold text-lg sm:text-xl text-[#1a1618] tracking-[-0.02em]">
                Curated Deals
              </h2>
              {curatedFilter && (
                <button
                  type="button"
                  onClick={() => setCuratedFilter(null)}
                  className="text-xs font-semibold text-[#b90041] hover:underline cursor-pointer"
                >
                  Reset deal filter
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-4 flex-1">
              {CURATED_OFFER_TILES.map((tile) => {
                const Icon = tile.icon;
                const isSelected = curatedFilter === tile.filterTag;
                return (
                  <button
                    key={tile.id}
                    type="button"
                    onClick={() => handleCuratedFilterClick(tile.filterTag)}
                    aria-pressed={isSelected}
                    className={`rounded-xl p-4 border text-left flex flex-col justify-between transition-all cursor-pointer ${
                      isSelected
                        ? 'bg-[#b90041] border-[#b90041] text-white'
                        : 'bg-[#faf8f5] border-[#e6dfd8] text-[#1a1618] hover:border-[#b90041]/60 hover:bg-[#fdf1f5]'
                    }`}
                  >
                    <Icon
                      className={`w-5 h-5 mb-5 ${isSelected ? 'text-white' : 'text-[#b90041]'}`}
                      strokeWidth={2}
                    />
                    <div>
                      <span className="block text-sm font-bold leading-snug">{tile.title}</span>
                      <span
                        className={`block text-[11px] mt-0.5 tabular-nums ${
                          isSelected ? 'text-white/85' : 'text-[#5e5559]'
                        }`}
                      >
                        {tile.note}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {/* ── 6. PRODUCTS FOR YOU (Category Tabs + Sticky Sidebar + Price-Tag Catalog Grid) ── */}
        <section id="products-grid-section" className="mt-12 sm:mt-14" aria-labelledby="catalog-heading">
          {/* Header Row */}
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-4 border-b border-[#e6dfd8]">
            <div>
              <h2
                id="catalog-heading"
                className="font-headline font-extrabold text-2xl sm:text-3xl text-[#1a1618] tracking-[-0.025em]"
              >
                Products For You
              </h2>
              <p className="text-xs sm:text-sm text-[#5e5559] mt-1 tabular-nums">
                Showing {displayedProducts.length.toLocaleString()}
                {totalProducts > 0 ? ` of ${totalProducts.toLocaleString()}` : ''} live supplier products
              </p>
            </div>

            <div className="flex items-center gap-2.5">
              {/* Mobile Filter Trigger */}
              <button
                type="button"
                onClick={() => setIsMobileFilterOpen(true)}
                className="md:hidden inline-flex items-center gap-1.5 px-3.5 py-2 bg-white border border-[#e6dfd8] rounded-xl text-xs font-bold text-[#1a1618] cursor-pointer"
              >
                <SlidersHorizontal className="w-3.5 h-3.5 text-[#b90041]" />
                <span>Filters</span>
              </button>

              {/* Sort Dropdown */}
              <div className="relative flex items-center">
                <label htmlFor="catalog-sort" className="text-xs font-semibold text-[#5e5559] mr-2 hidden sm:inline">
                  Sort by
                </label>
                <select
                  id="catalog-sort"
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value)}
                  className="appearance-none bg-white border border-[#e6dfd8] hover:border-[#cfc5bc] rounded-xl pl-3.5 pr-9 py-2 text-xs font-bold text-[#1a1618] focus:outline-none focus:border-[#b90041] cursor-pointer"
                >
                  <option value="relevance">Relevance</option>
                  <option value="price_asc">Price: Low to High</option>
                  <option value="price_desc">Price: High to Low</option>
                  <option value="rating">Rating: High to Low</option>
                  <option value="popularity">Popularity</option>
                  <option value="newest">New Arrivals</option>
                </select>
                <ChevronDown className="w-3.5 h-3.5 text-[#73686d] pointer-events-none absolute right-3 top-1/2 -translate-y-1/2" />
              </div>
            </div>
          </div>

          {/* Clean Horizontal Category Filter Tabs */}
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar py-4 border-b border-[#e6dfd8]">
            {categoryTabs.map((cat) => {
              const isSelected = selectedCategory === cat.name;
              return (
                <button
                  key={cat.slug || cat.name}
                  type="button"
                  onClick={() => {
                    setSelectedCategory(cat.name);
                    setSelectedSubcat('All');
                  }}
                  aria-pressed={isSelected}
                  className={`px-3.5 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer shrink-0 border ${
                    isSelected
                      ? 'bg-[#1a1618] text-white border-[#1a1618]'
                      : 'bg-white text-[#5e5559] border-[#e6dfd8] hover:border-[#b90041] hover:text-[#1a1618]'
                  }`}
                >
                  {cat.label}
                </button>
              );
            })}
          </div>

          {/* Subcategory Chips (shown only when a category with subcats is active) */}
          {activeSubcats.length > 1 && (
            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pt-3">
              {activeSubcats.map((sub, sIdx) => {
                const isSubActive = selectedSubcat === sub;
                return (
                  <button
                    key={sIdx}
                    type="button"
                    onClick={() => setSelectedSubcat(sub)}
                    className={`px-3 py-1 rounded-lg text-[11px] font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                      isSubActive
                        ? 'bg-[#fdf1f5] text-[#b90041] border border-[#f3c8d6]'
                        : 'text-[#5e5559] hover:text-[#1a1618] hover:bg-[#f3efe9] border border-transparent'
                    }`}
                  >
                    {sub}
                  </button>
                );
              })}
            </div>
          )}

          {/* Active Curated Offer Filter Pill */}
          {curatedFilter && (
            <div className="mt-4 flex items-center justify-between gap-3 bg-[#fdf1f5] border border-[#f3c8d6] px-4 py-2.5 rounded-xl text-xs">
              <span className="text-[#6d0026] font-semibold">
                Curated deal filter: <strong className="text-[#b90041]">{curatedFilter}</strong>
              </span>
              <button
                type="button"
                onClick={() => setCuratedFilter(null)}
                className="inline-flex items-center gap-1 text-[#b90041] font-bold hover:underline cursor-pointer"
              >
                <span>Clear</span>
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* 2-Column Catalog Layout */}
          <div className="mt-6 flex items-start gap-6">
            <ProductFilterSidebar
              filters={sidebarFilters}
              onFilterChange={handleFilterChange}
              onClearAll={handleClearAllFilters}
              totalCount={displayedProducts.length}
              isOpen={isMobileFilterOpen}
              onClose={() => setIsMobileFilterOpen(false)}
            />

            <div className="flex-1 min-w-0">
              {loading ? (
                <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5 sm:gap-4">
                  {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
                    <div
                      key={n}
                      className="bg-white rounded-xl border border-[#e6dfd8] overflow-hidden animate-pulse"
                    >
                      <div className="aspect-[3/4] bg-[#f3efe9]" />
                      <div className="p-3 space-y-2.5">
                        <div className="h-3.5 bg-[#f3efe9] rounded w-4/5" />
                        <div className="h-5 bg-[#f3efe9] rounded w-1/2" />
                        <div className="h-3 bg-[#f3efe9] rounded w-2/3" />
                      </div>
                    </div>
                  ))}
                </div>
              ) : displayedProducts.length === 0 ? (
                <div className="py-16 text-center flex flex-col items-center justify-center bg-white rounded-2xl border border-[#e6dfd8] p-8">
                  <Package className="w-10 h-10 text-[#cfc5bc] mb-3" strokeWidth={1.6} />
                  <p className="text-base font-bold text-[#1a1618]">
                    No products match those filters
                  </p>
                  <p className="text-xs sm:text-sm text-[#5e5559] mt-1 max-w-sm">
                    Clear a few filters or browse another category to see all live items.
                  </p>
                  <button
                    type="button"
                    onClick={handleClearAllFilters}
                    className="mt-5 px-5 py-2.5 text-xs font-bold text-white bg-[#b90041] hover:bg-[#940034] rounded-xl transition-colors cursor-pointer"
                  >
                    Reset All Filters
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5 sm:gap-4">
                  {displayedProducts.map((p, idx) => {
                    const isFav = favorites.includes(p.id);
                    const mainImg =
                      (Array.isArray(p.images) && p.images[0]) || p.image || FALLBACK_PRODUCT_IMG;
                    const hasOffer = Boolean(Number(p.discountPercentage) >= 40);
                    const isMall = Boolean(p.isMall || Number(p.discountPercentage) >= 35);
                    const hasRating = p.rating !== undefined && Number(p.rating) > 0;

                    return (
                      <article
                        key={p.id}
                        onClick={() => navigate(`/product?id=${p.id}`)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            navigate(`/product?id=${p.id}`);
                          }
                        }}
                        tabIndex={0}
                        role="link"
                        aria-label={`${p.title}, ₹${p.price}`}
                        className="bg-white rounded-xl border border-[#e6dfd8] hover:border-[#b90041]/55 hover:-translate-y-0.5 hover:shadow-[0_12px_28px_-14px_rgba(26,22,24,0.22)] transition-all duration-200 flex flex-col cursor-pointer group overflow-hidden focus:outline-none focus:ring-2 focus:ring-[#b90041]"
                      >
                        {/* Product Photograph */}
                        <div className="aspect-[3/4] relative bg-[#f3efe9] overflow-hidden">
                          <img
                            src={mainImg}
                            alt={p.title}
                            className="w-full h-full object-cover group-hover:scale-[1.04] transition-transform duration-500"
                            loading="lazy"
                            onError={(e) => {
                              e.currentTarget.onerror = null;
                              e.currentTarget.src = FALLBACK_PRODUCT_IMG;
                            }}
                          />

                          {isMall && (
                            <span className="absolute top-2.5 left-2.5 inline-flex items-center gap-1 bg-[#1a1518]/90 text-white text-[10px] font-bold px-2 py-0.5 rounded">
                              <BadgeCheck className="w-3 h-3 text-[#5fde88]" />
                              Mall
                            </span>
                          )}

                          <button
                            type="button"
                            onClick={(e) => handleToggleFavorite(p.id, e, p)}
                            aria-label={isFav ? `Remove ${p.title} from wishlist` : `Save ${p.title} to wishlist`}
                            aria-pressed={isFav}
                            className="absolute top-2.5 right-2.5 w-8 h-8 rounded-full bg-white/95 hover:bg-white flex items-center justify-center shadow-xs transition-transform active:scale-90 cursor-pointer"
                          >
                            <Heart
                              className={`w-4 h-4 transition-colors ${
                                isFav ? 'fill-[#b90041] text-[#b90041]' : 'text-[#5e5559]'
                              }`}
                              strokeWidth={2}
                            />
                          </button>
                        </div>

                        {/* Price-Tag Card Body */}
                        <div className="p-3 flex-1 flex flex-col justify-between gap-2">
                          <div className="space-y-1.5">
                            {hasOffer && (
                              <CountdownTimer
                                productId={p.id}
                                initialHours={4 - (idx % 3)}
                                initialMinutes={31 + ((idx * 5) % 25)}
                                initialSeconds={22 + ((idx * 7) % 35)}
                              />
                            )}

                            <h3
                              className="text-xs sm:text-[13px] font-medium text-[#1a1618] line-clamp-2 leading-snug group-hover:text-[#b90041] transition-colors"
                              title={p.title}
                            >
                              {p.title}
                            </h3>

                            <div className="flex items-baseline gap-1.5 flex-wrap pt-0.5 tabular-nums">
                              <span className="font-headline text-base sm:text-[17px] font-extrabold text-[#1a1618]">
                                ₹{p.price}
                              </span>
                              {p.originalPrice && p.originalPrice > p.price && (
                                <span className="text-[11px] text-[#73686d] line-through">
                                  ₹{p.originalPrice}
                                </span>
                              )}
                              {p.discountPercentage > 0 && (
                                <span className="text-[11px] font-bold text-[#b90041]">
                                  {p.discountPercentage}% off
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="pt-2 border-t border-[#f3efe9] flex items-center justify-between gap-2 text-[11px]">
                            {hasRating ? (
                              <span className="inline-flex items-center gap-1 tabular-nums">
                                <span className="inline-flex items-center gap-0.5 bg-[#0b6e4f] text-white text-[10px] font-bold px-1.5 py-0.5 rounded">
                                  {Number(p.rating).toFixed(1)} ★
                                </span>
                                {Number(p.reviewsCount) > 0 && (
                                  <span className="text-[#73686d] truncate">
                                    ({Number(p.reviewsCount).toLocaleString()})
                                  </span>
                                )}
                              </span>
                            ) : (
                              <span className="text-[#73686d]">New listing</span>
                            )}

                            <span className="text-[#0b6e4f] font-semibold whitespace-nowrap">
                              {p.isFreeDelivery === false ? 'COD Ready' : 'Free Delivery'}
                            </span>
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}

              {/* Controlled Infinite Scroll */}
              {hasMore && page >= 2 ? (
                <div className="w-full py-10 flex flex-col items-center justify-center">
                  <button
                    type="button"
                    onClick={() => loadMoreProducts()}
                    disabled={loadingMore}
                    className="px-8 py-3 bg-white hover:bg-[#1a1618] text-[#1a1618] hover:text-white border border-[#1a1618] rounded-xl font-bold text-xs uppercase tracking-[0.08em] transition-colors cursor-pointer inline-flex items-center gap-2 disabled:opacity-50"
                  >
                    {loadingMore ? (
                      <>
                        <span className="w-3.5 h-3.5 border-2 border-current border-t-transparent rounded-full animate-spin" />
                        <span>Loading products…</span>
                      </>
                    ) : (
                      <>
                        <span>Load More Products</span>
                        <ChevronDown className="w-4 h-4" />
                      </>
                    )}
                  </button>
                  <p className="text-xs text-[#73686d] mt-2.5 tabular-nums">
                    Showing {products.length.toLocaleString()} of {(totalProducts || 1500).toLocaleString()} products
                  </p>
                </div>
              ) : (
                <div ref={sentinelRef} className="w-full py-8 flex items-center justify-center min-h-[72px]">
                  {loadingMore && (
                    <div className="inline-flex items-center gap-2.5 px-5 py-2.5 bg-white rounded-full border border-[#e6dfd8] text-xs font-semibold text-[#1a1618]">
                      <span className="w-3.5 h-3.5 border-2 border-[#b90041] border-t-transparent rounded-full animate-spin" />
                      <span>Loading more products…</span>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </section>
      </main>

      {/* Footer */}
      <CustomerFooter onNavigate={navigate} />

      {/* Mobile Bottom Navigation */}
      <AppBottomNav activeNav="home" role="customer" homePath="/" />

      {/* Guest Welcome & Login Prompt Modal */}
      <GuestWelcomeModal
        isOpen={showGuestModal}
        onClose={handleContinueAsGuest}
        onContinueAsGuest={handleContinueAsGuest}
        onLogin={handleModalLogin}
      />

      {/* App Download Modal with QR Code */}
      {showAppDownloadModal && (
        <div
          onClick={() => setShowAppDownloadModal(false)}
          role="dialog"
          aria-modal="true"
          aria-labelledby="app-download-title"
          className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-[#1a1518]/65 backdrop-blur-[2px]"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl max-w-3xl w-full shadow-2xl border border-[#e6dfd8] overflow-hidden"
          >
            <div className="flex items-center justify-between px-6 py-4 border-b border-[#e6dfd8]">
              <h3 id="app-download-title" className="text-base sm:text-lg font-bold font-headline text-[#1a1618]">
                Get up to 35% off your 1st order on the app
              </h3>
              <button
                type="button"
                onClick={() => setShowAppDownloadModal(false)}
                className="w-8 h-8 rounded-full bg-[#f3efe9] hover:bg-[#e6dfd8] flex items-center justify-center text-[#1a1618] transition-colors cursor-pointer"
                aria-label="Close app download dialog"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 flex flex-col md:flex-row items-center justify-between gap-6">
              <div className="w-full md:w-[62%] rounded-xl overflow-hidden border border-[#e6dfd8] bg-[#1a1518]">
                <img
                  src="/meesho_app_modal_banner.jpg"
                  alt="Shop on the MShoppy app for up to 35% off your first order"
                  className="w-full h-auto object-cover block"
                />
              </div>

              <div className="w-full md:w-[38%] flex flex-col items-center justify-center text-center px-2">
                <h4 className="text-sm sm:text-base font-bold font-headline text-[#1a1618] mb-3">
                  Scan to download the app
                </h4>
                <div className="bg-white p-3 rounded-xl border border-[#e6dfd8] inline-block">
                  <QRCodeSVG
                    value="https://play.google.com/store/apps"
                    size={172}
                    bgColor="#ffffff"
                    fgColor="#1a1518"
                    level="Q"
                    includeMargin={false}
                  />
                </div>
                <p className="text-[11px] text-[#5e5559] mt-3">
                  Point your phone camera at the QR code to open the store.
                </p>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
