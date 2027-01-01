import { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useSelector, useDispatch } from 'react-redux';
import { signOut } from 'firebase/auth';
import { auth } from '../../utils/firebase';
import { logout } from '../../redux/userSlice';
import DashboardLayout from '../../components/layout/DashboardLayout';
import { DROPSHIPPER_MENU } from './dropshipperMenu';
import {
  getDropshipperPlansApi,
  createPlanOrderApi,
  verifyAndActivatePlanApi,
  createTopUpOrderApi,
  verifyAndActivateTopUpApi,
  getDropshipperShopApi,
  createDropshipperShopApi,
  updateDropshipperShopApi,
  goLiveDropshipperShopApi,
  verifyDropshipperDomainApi,
  getDropshipperShopProductsApi,
  updateDropshipperShopProductApi,
  deleteDropshipperShopProductApi,
} from '../../services/dropshipperPlansService';
import { confirmAction } from '../../utils/adminSwal';
import {
  Store,
  Crown,
  Sparkles,
  CheckCircle2,
  Copy,
  ExternalLink,
  Plus,
  Pencil,
  Trash2,
  Loader2,
  Package,
  Calendar,
  Percent,
  X,
  RefreshCw,
  ShoppingBag,
  ToggleLeft,
  ToggleRight,
  Zap,
  AlertCircle,
  Palette,
  ArrowRight,
  Check,
  Globe,
  FileText,
  CreditCard,
  Rocket,
  Eye,
  Truck,
  ShieldCheck,
} from 'lucide-react';
import { toast } from 'sonner';

const RAZORPAY_SCRIPT_SRC = 'https://checkout.razorpay.com/v1/checkout.js';

function loadRazorpayScript() {
  return new Promise((resolve) => {
    if (typeof window !== 'undefined' && window.Razorpay) {
      resolve(true);
      return;
    }
    const existing = document.querySelector(`script[src="${RAZORPAY_SCRIPT_SRC}"]`);
    if (existing) {
      existing.addEventListener('load', () => resolve(true));
      existing.addEventListener('error', () => resolve(false));
      return;
    }
    const script = document.createElement('script');
    script.src = RAZORPAY_SCRIPT_SRC;
    script.async = true;
    script.onload = () => resolve(true);
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
}

function slugifyShopName(value) {
  return String(value || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60);
}

function formatDate(dateVal) {
  if (!dateVal) return '—';
  const d = new Date(dateVal);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

function isSubscriptionActive(sub) {
  if (!sub) return false;
  const status = String(sub.status || '').toUpperCase();
  if (status !== 'ACTIVE') return false;
  if (!sub.endAt) return true;
  return new Date(sub.endAt).getTime() > Date.now();
}

const EMPTY_BUILDER_FORM = {
  shopName: '',
  slug: '',
  description: '',
  logoUrl: '',
  faviconUrl: '',
  bannerUrl: '',
  domainType: 'SUBDOMAIN',
  customDomain: '',
  privacyPolicy: '',
  termsConditions: '',
  logisticsPolicy: '',
  paymentGatewayConfig: {
    provider: 'PLATFORM',
    keyId: '',
    keySecret: '',
    upiId: '',
    isActive: false,
    hasKeySecret: false,
    keySecretMasked: '',
  },
};

function shopToBuilderForm(s) {
  if (!s) return EMPTY_BUILDER_FORM;
  const gw = s.paymentGatewayConfig || {};
  return {
    shopName: s.shopName || s.name || '',
    slug: s.slug || '',
    description: s.description || '',
    logoUrl: s.logoUrl || '',
    faviconUrl: s.faviconUrl || '',
    bannerUrl: s.bannerUrl || '',
    domainType: s.domainType || 'SUBDOMAIN',
    customDomain: s.customDomain || '',
    privacyPolicy: s.privacyPolicy || '',
    termsConditions: s.termsConditions || '',
    logisticsPolicy: s.logisticsPolicy || '',
    paymentGatewayConfig: {
      provider: gw.provider || 'PLATFORM',
      keyId: gw.keyId || '',
      keySecret: '',
      upiId: gw.upiId || '',
      isActive: Boolean(gw.isActive),
      hasKeySecret: Boolean(gw.hasKeySecret),
      keySecretMasked: gw.keySecretMasked || '',
    },
  };
}

export default function DropshipperMyShop() {
  const navigate = useNavigate();
  const dispatch = useDispatch();
  const { currentUser } = useSelector((state) => state.user || {});
  const dropshipperName = currentUser?.fullName || 'Verified Dropshipper';

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [plans, setPlans] = useState([]);
  const [topUps, setTopUps] = useState([]);
  const [subscription, setSubscription] = useState(null);
  const [shop, setShop] = useState(null);
  const [shopProducts, setShopProducts] = useState([]);
  const [quota, setQuota] = useState({ used: 0, total: 0 });
  const [defaultCommissionPct, setDefaultCommissionPct] = useState(null);

  // Action states
  const [activatingPlanId, setActivatingPlanId] = useState(null);
  const [buyingTopUpId, setBuyingTopUpId] = useState(null);
  const [copiedUrl, setCopiedUrl] = useState(false);

  // Modals & Website Builder
  const [showTopUpModal, setShowTopUpModal] = useState(false);
  const [showPlansModal, setShowPlansModal] = useState(false);
  const [showWebsiteBuilder, setShowWebsiteBuilder] = useState(false);
  const [builderTab, setBuilderTab] = useState('branding'); // 'branding' | 'domain' | 'policies' | 'gateway'
  const [builderForm, setBuilderForm] = useState(EMPTY_BUILDER_FORM);
  const [slugEdited, setSlugEdited] = useState(false);
  const [isSavingBuilder, setIsSavingBuilder] = useState(false);
  const [isVerifyingDns, setIsVerifyingDns] = useState(false);
  const [dnsInstructions, setDnsInstructions] = useState(null);
  const [isGoingLive, setIsGoingLive] = useState(false);
  const [pendingGoLiveAfterPlan, setPendingGoLiveAfterPlan] = useState(false);
  const [planDomainType, setPlanDomainType] = useState('SUBDOMAIN');

  // Inline selling price edit modal
  const [editingProduct, setEditingProduct] = useState(null);
  const [editSellingPrice, setEditSellingPrice] = useState('');
  const [isSavingProduct, setIsSavingProduct] = useState(false);
  const [togglingProductId, setTogglingProductId] = useState(null);
  const [updatingDeliveryId, setUpdatingDeliveryId] = useState(null);

  const loadShopAndPlans = useCallback(async (silent = false, showSpinner = false) => {
    if (showSpinner) setLoading(true);
    else if (silent) setRefreshing(true);

    try {
      const [plansRes, shopRes, productsRes] = await Promise.allSettled([
        getDropshipperPlansApi(),
        getDropshipperShopApi(),
        getDropshipperShopProductsApi(),
      ]);

      if (plansRes.status === 'fulfilled' && plansRes.value) {
        const payload = plansRes.value;
        const planList = payload.plans || payload.data?.plans || (Array.isArray(payload.data) ? payload.data : []);
        const topUpList = payload.topUps || payload.topUpPacks || payload.data?.topUps || payload.data?.topUpPacks || [];
        setPlans(Array.isArray(planList) ? planList : []);
        setTopUps(Array.isArray(topUpList) ? topUpList : []);
        if (payload.defaultCommissionPct !== undefined) {
          setDefaultCommissionPct(payload.defaultCommissionPct);
        } else if (payload.data?.defaultCommissionPct !== undefined) {
          setDefaultCommissionPct(payload.data.defaultCommissionPct);
        }
        if (payload.subscription || payload.activeSubscription) {
          setSubscription(payload.subscription || payload.activeSubscription);
        } else if (payload.data?.subscription) {
          setSubscription(payload.data.subscription);
        }
      }

      if (shopRes.status === 'fulfilled' && shopRes.value) {
        const payload = shopRes.value;
        const resolvedShop = payload.shop || payload.data?.shop || (payload.data?.slug ? payload.data : null);
        const resolvedSub = payload.subscription || payload.activeSubscription || payload.data?.subscription;
        if (resolvedSub !== undefined) {
          setSubscription(resolvedSub);
        }
        setShop(resolvedShop || null);

        if (resolvedShop) {
          setBuilderForm(shopToBuilderForm(resolvedShop));
          setPlanDomainType(resolvedShop.domainType || 'SUBDOMAIN');
        }

        const q = payload.quota || payload.data?.quota;
        if (q) {
          setQuota({
            used: Number(q.used ?? q.productsUsed ?? 0),
            total: Number(q.total ?? q.totalQuota ?? q.maxProducts ?? 0),
          });
        }
      }

      if (productsRes.status === 'fulfilled' && productsRes.value) {
        const payload = productsRes.value;
        const list = payload.products || payload.data?.products || (Array.isArray(payload.data) ? payload.data : []);
        const normalized = Array.isArray(list) ? list : [];
        setShopProducts(normalized);
        if (payload.quota) {
          setQuota({
            used: Number(payload.quota.used ?? normalized.length),
            total: Number(payload.quota.total ?? payload.quota.totalQuota ?? 0),
          });
        }
      }
    } catch (err) {
      console.error('Failed to load dropshipper shop data:', err);
      toast.error('Could not load shop and plan details.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      loadShopAndPlans(false, false);
    }, 0);
    return () => clearTimeout(timer);
  }, [loadShopAndPlans]);

  const activeSub = isSubscriptionActive(subscription) ? subscription : null;
  const effectivePlan = activeSub?.plan || plans.find((p) => p.id === activeSub?.planId) || null;
  const commissionPct =
    activeSub?.withdrawalCommissionPct ??
    effectivePlan?.withdrawalCommissionPct ??
    defaultCommissionPct ??
    0;
  const totalQuota = Number(
    quota.total ||
      activeSub?.totalQuota ||
      (Number(activeSub?.maxProducts || effectivePlan?.maxProducts || 0) + Number(activeSub?.bonusProducts || 0))
  );
  const usedQuota = Number(quota.used || shopProducts.length || 0);
  const quotaPct = totalQuota > 0 ? Math.min(100, Math.round((usedQuota / totalQuota) * 100)) : 0;

  const finishPlanActivation = async () => {
    setShowPlansModal(false);
    if (pendingGoLiveAfterPlan) {
      setPendingGoLiveAfterPlan(false);
      try {
        const liveRes = await goLiveDropshipperShopApi();
        if (liveRes?.success !== false) {
          toast.success(liveRes?.message || 'Congratulations! Your website is now LIVE!');
        }
      } catch (liveErr) {
        toast.error(liveErr?.response?.data?.message || 'Plan activated, but could not publish shop live yet.');
      }
    }
    await loadShopAndPlans(true);
  };

  // Plan activation (Free or Razorpay paid)
  const handleSelectPlan = async (plan) => {
    if (!plan?.id) return;
    const domainTypeSelected = planDomainType || shop?.domainType || 'SUBDOMAIN';
    setActivatingPlanId(plan.id);

    try {
      const orderRes = await createPlanOrderApi(plan.id, domainTypeSelected);
      if (orderRes?.isFreeActivation || orderRes?.subscription) {
        toast.success(orderRes?.message || `${plan.name} activated successfully!`);
        await finishPlanActivation();
        return;
      }

      const razorpayKey = orderRes?.keyId || orderRes?.razorpayKeyId || orderRes?.key;
      const razorpayOrderId = orderRes?.orderId || orderRes?.razorpayOrderId || orderRes?.order?.id;
      const extraDomainFee =
        domainTypeSelected === 'CUSTOM_DOMAIN' && plan.allowCustomDomain
          ? Number(plan.customDomainExtraFee || 0)
          : 0;
      const amount =
        orderRes?.amount ||
        orderRes?.order?.amount ||
        Math.round((Number(plan.price) + extraDomainFee) * 100);

      if (!razorpayKey || !razorpayOrderId) {
        toast.error('Razorpay payment gateway is not configured yet. Please contact support or choose a free plan.');
        return;
      }

      const scriptLoaded = await loadRazorpayScript();
      if (!scriptLoaded || !window.Razorpay) {
        toast.error('Failed to load Razorpay Checkout. Please check your internet connection.');
        return;
      }

      const options = {
        key: razorpayKey,
        amount,
        currency: orderRes?.currency || 'INR',
        name: 'MShoppy Dropshipper Hub',
        description: `${plan.name} (${plan.billingCycle || 'MONTHLY'})${
          domainTypeSelected === 'CUSTOM_DOMAIN' ? ' + Custom Domain' : ''
        }`,
        order_id: razorpayOrderId,
        prefill: {
          name: currentUser?.fullName || '',
          email: currentUser?.email || '',
          contact: currentUser?.phone || '',
        },
        theme: { color: '#b7004d' },
        handler: async (response) => {
          try {
            const verifyRes = await verifyAndActivatePlanApi({
              planId: plan.id,
              domainTypeSelected,
              razorpay_order_id: response.razorpay_order_id,
              razorpay_payment_id: response.razorpay_payment_id,
              razorpay_signature: response.razorpay_signature,
              razorpayOrderId: response.razorpay_order_id,
              razorpayPaymentId: response.razorpay_payment_id,
              razorpaySignature: response.razorpay_signature,
            });
            if (verifyRes?.success !== false) {
              toast.success(`${plan.name} activated!`);
              await finishPlanActivation();
            } else {
              toast.error(verifyRes?.message || 'Payment verification failed.');
            }
          } catch (vErr) {
            toast.error(vErr?.response?.data?.message || 'Payment verification failed.');
          }
        },
      };

      const rzp = new window.Razorpay(options);
      rzp.on('payment.failed', (resp) => {
        toast.error(resp?.error?.description || 'Payment failed or cancelled.');
      });
      rzp.open();
    } catch (err) {
      const msg = err?.response?.data?.message || err?.response?.data?.error || 'Could not initiate plan activation.';
      toast.error(msg);
    } finally {
      setActivatingPlanId(null);
    }
  };

  // Top-Up purchase (Razorpay)
  const handleBuyTopUp = async (pack) => {
    if (!pack?.id) return;
    setBuyingTopUpId(pack.id);

    try {
      const orderRes = await createTopUpOrderApi(pack.id);
      if (orderRes?.isFreeActivation || orderRes?.purchase) {
        toast.success(orderRes?.message || `Added +${pack.extraProducts || pack.slots || 0} product slots!`);
        setShowTopUpModal(false);
        await loadShopAndPlans(true);
        return;
      }

      const razorpayKey = orderRes?.keyId || orderRes?.razorpayKeyId || orderRes?.key;
      const razorpayOrderId = orderRes?.orderId || orderRes?.razorpayOrderId || orderRes?.order?.id;
      const amount = orderRes?.amount || orderRes?.order?.amount || Math.round(Number(pack.price) * 100);

      if (!razorpayKey || !razorpayOrderId) {
        toast.error('Razorpay payment gateway is not configured yet.');
        return;
      }

      const scriptLoaded = await loadRazorpayScript();
      if (!scriptLoaded || !window.Razorpay) {
        toast.error('Failed to load Razorpay Checkout.');
        return;
      }

      const options = {
        key: razorpayKey,
        amount,
        currency: orderRes?.currency || 'INR',
        name: 'MShoppy Dropshipper Top-Up',
        description: `${pack.name} (+${pack.extraProducts || pack.slots || 0} Product Slots)`,
        order_id: razorpayOrderId,
        prefill: {
          name: currentUser?.fullName || '',
          email: currentUser?.email || '',
          contact: currentUser?.phone || '',
        },
        theme: { color: '#b7004d' },
        handler: async (response) => {
          try {
            const verifyRes = await verifyAndActivateTopUpApi({
              packId: pack.id,
              razorpay_order_id: response.razorpay_order_id,
              razorpay_payment_id: response.razorpay_payment_id,
              razorpay_signature: response.razorpay_signature,
              razorpayOrderId: response.razorpay_order_id,
              razorpayPaymentId: response.razorpay_payment_id,
              razorpaySignature: response.razorpay_signature,
            });
            if (verifyRes?.success !== false) {
              toast.success(`Top-up activated! +${pack.extraProducts || pack.slots || 0} product slots added.`);
              setShowTopUpModal(false);
              await loadShopAndPlans(true);
            } else {
              toast.error(verifyRes?.message || 'Top-up verification failed.');
            }
          } catch (vErr) {
            toast.error(vErr?.response?.data?.message || 'Top-up verification failed.');
          }
        },
      };

      const rzp = new window.Razorpay(options);
      rzp.on('payment.failed', (resp) => {
        toast.error(resp?.error?.description || 'Top-up payment failed.');
      });
      rzp.open();
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Could not initiate top-up purchase.');
    } finally {
      setBuyingTopUpId(null);
    }
  };

  // Save Website Builder (Draft Create OR Update)
  const handleSaveWebsiteBuilder = async (e) => {
    e.preventDefault();
    const shopName = builderForm.shopName.trim();
    const slug = slugifyShopName(builderForm.slug || shopName);
    if (!shopName) {
      setBuilderTab('branding');
      toast.error('Please enter your shop name.');
      return;
    }
    if (!slug || slug.length < 3) {
      setBuilderTab('branding');
      toast.error('Please enter a valid URL slug (at least 3 characters).');
      return;
    }
    if (builderForm.domainType === 'CUSTOM_DOMAIN' && !builderForm.customDomain.trim()) {
      setBuilderTab('domain');
      toast.error('Please enter your custom domain (e.g. shop.yourbrand.com).');
      return;
    }

    const gw = builderForm.paymentGatewayConfig || {};
    const gatewayPayload = {
      provider: gw.provider || 'PLATFORM',
      keyId: gw.keyId?.trim() || '',
      upiId: gw.upiId?.trim() || '',
      isActive: Boolean(gw.isActive),
    };
    if (gw.keySecret && gw.keySecret.trim()) {
      gatewayPayload.keySecret = gw.keySecret.trim();
    }

    const payload = {
      shopName,
      slug,
      description: builderForm.description.trim(),
      logoUrl: builderForm.logoUrl.trim(),
      faviconUrl: builderForm.faviconUrl.trim(),
      bannerUrl: builderForm.bannerUrl.trim(),
      domainType: builderForm.domainType,
      customDomain: builderForm.domainType === 'CUSTOM_DOMAIN' ? builderForm.customDomain.trim() : '',
      privacyPolicy: builderForm.privacyPolicy.trim(),
      termsConditions: builderForm.termsConditions.trim(),
      logisticsPolicy: builderForm.logisticsPolicy.trim(),
      paymentGatewayConfig: gatewayPayload,
    };

    setIsSavingBuilder(true);
    try {
      const res = shop
        ? await updateDropshipperShopApi(payload)
        : await createDropshipperShopApi(payload);
      if (res?.success !== false) {
        toast.success(
          shop
            ? 'Website settings saved!'
            : 'Draft website saved! Preview it or click Go Live when ready.'
        );
        setShowWebsiteBuilder(false);
        await loadShopAndPlans(true);
      } else {
        toast.error(res?.message || 'Failed to save website.');
      }
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Failed to save website settings.');
    } finally {
      setIsSavingBuilder(false);
    }
  };

  // Verify Custom Domain DNS
  const handleVerifyDomainDns = async () => {
    const domain = builderForm.customDomain.trim();
    if (!domain) {
      toast.error('Please enter a custom domain first.');
      return;
    }
    if (!shop) {
      toast.info('Please save your draft website first, then click Verify DNS.');
      return;
    }

    setIsVerifyingDns(true);
    try {
      const res = await verifyDropshipperDomainApi(domain);
      if (res?.verified) {
        toast.success(`DNS verified for ${res.domain || domain}!`);
        setDnsInstructions(null);
        await loadShopAndPlans(true);
      } else {
        setDnsInstructions(res?.instructions || null);
        toast.warning('DNS records not detected yet. Add the CNAME or TXT record below and retry.');
        await loadShopAndPlans(true);
      }
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Failed to verify custom domain DNS.');
    } finally {
      setIsVerifyingDns(false);
    }
  };

  // Go Live & Publish Website
  const handleGoLive = async () => {
    if (!shop) return;
    setIsGoingLive(true);
    try {
      const res = await goLiveDropshipperShopApi();
      if (res?.success !== false) {
        toast.success(res?.message || 'Congratulations! Your website is now LIVE!');
        await loadShopAndPlans(true);
      } else {
        toast.error(res?.message || 'Could not publish website.');
      }
    } catch (err) {
      const status = err?.response?.status;
      const code = err?.response?.data?.code || err?.response?.data?.error;
      const msg = err?.response?.data?.message || 'Could not publish website.';

      if (
        (status === 402 && code === 'ACTIVE_PLAN_REQUIRED') ||
        (status === 403 && code === 'CUSTOM_DOMAIN_NOT_IN_PLAN')
      ) {
        toast.info(
          code === 'CUSTOM_DOMAIN_NOT_IN_PLAN'
            ? 'Select a plan that supports Custom Domains to publish live.'
            : 'Choose a plan to publish your website live!'
        );
        setPlanDomainType(shop.domainType || 'SUBDOMAIN');
        setPendingGoLiveAfterPlan(true);
        setShowPlansModal(true);
      } else {
        toast.error(msg);
      }
    } finally {
      setIsGoingLive(false);
    }
  };

  // Copy public link
  const publicPath = shop?.slug ? `/shop/${shop.slug}` : '';
  const publicFullUrl =
    typeof window !== 'undefined' && publicPath ? `${window.location.origin}${publicPath}` : publicPath;

  const handleCopyShopUrl = () => {
    if (!publicFullUrl) return;
    navigator.clipboard.writeText(publicFullUrl);
    setCopiedUrl(true);
    toast.success('Public storefront link copied!');
    setTimeout(() => setCopiedUrl(false), 2000);
  };

  // Product editing handlers
  const openEditPriceModal = (item) => {
    setEditingProduct(item);
    setEditSellingPrice(String(item.sellingPrice ?? item.price ?? ''));
  };

  const handleSaveProductPrice = async (e) => {
    e.preventDefault();
    if (!editingProduct) return;
    const priceNum = Number(editSellingPrice);
    if (!Number.isFinite(priceNum) || priceNum <= 0) {
      toast.error('Please enter a valid selling price.');
      return;
    }

    setIsSavingProduct(true);
    try {
      const res = await updateDropshipperShopProductApi(editingProduct.id, { sellingPrice: priceNum });
      if (res?.success !== false) {
        setShopProducts((prev) =>
          prev.map((p) => (p.id === editingProduct.id ? { ...p, sellingPrice: priceNum } : p))
        );
        toast.success('Selling price updated!');
        setEditingProduct(null);
      } else {
        toast.error(res?.message || 'Failed to update selling price.');
      }
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Failed to update selling price.');
    } finally {
      setIsSavingProduct(false);
    }
  };

  const handleToggleProductActive = async (item) => {
    const nextState = !(item.isActive !== false);
    setTogglingProductId(item.id);
    try {
      const res = await updateDropshipperShopProductApi(item.id, { isActive: nextState });
      if (res?.success !== false) {
        setShopProducts((prev) =>
          prev.map((p) => (p.id === item.id ? { ...p, isActive: nextState } : p))
        );
        toast.success(nextState ? 'Product visible in storefront.' : 'Product hidden from storefront.');
      } else {
        toast.error(res?.message || 'Failed to toggle product status.');
      }
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Failed to update product status.');
    } finally {
      setTogglingProductId(null);
    }
  };

  const handleToggleDeliveryMode = async (item) => {
    const currentMode = item.deliveryMode || 'PLATFORM_DELIVER';
    const nextMode = currentMode === 'PLATFORM_DELIVER' ? 'SELF_DELIVER' : 'PLATFORM_DELIVER';
    setUpdatingDeliveryId(item.id);
    try {
      const res = await updateDropshipperShopProductApi(item.id, { deliveryMode: nextMode });
      if (res?.success !== false) {
        setShopProducts((prev) =>
          prev.map((p) => (p.id === item.id ? { ...p, deliveryMode: nextMode } : p))
        );
        toast.success(
          nextMode === 'SELF_DELIVER'
            ? 'Switched to Self Delivery (Own Courier).'
            : 'Switched to Platform Logistics Delivery.'
        );
      } else {
        toast.error(res?.message || 'Failed to update delivery mode.');
      }
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Failed to update delivery mode.');
    } finally {
      setUpdatingDeliveryId(null);
    }
  };

  const handleDeleteProduct = async (item) => {
    const title = item.product?.title || item.title || item.productTitle || 'this product';
    const confirmed = await confirmAction({
      title: 'Remove Product from Shop?',
      text: `Removing "${title}" will hide it from your public storefront and immediately free 1 product quota slot.`,
      confirmButtonText: 'Yes, Remove',
      danger: true,
    });
    if (!confirmed) return;

    try {
      const res = await deleteDropshipperShopProductApi(item.id);
      if (res?.success !== false) {
        setShopProducts((prev) => prev.filter((p) => p.id !== item.id));
        setQuota((prev) => ({ ...prev, used: Math.max(0, prev.used - 1) }));
        toast.success('Product removed and quota slot freed.');
      } else {
        toast.error(res?.message || 'Failed to remove product.');
      }
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Failed to remove product.');
    }
  };

  // Layout navigation & logout
  const handleTabChange = (tabId) => {
    const findPath = (items) => {
      for (const item of items) {
        if (item.id === tabId && item.path) return item.path;
        if (item.children) {
          const sub = item.children.find((c) => c.id === tabId);
          if (sub?.path) return sub.path;
        }
      }
      return null;
    };
    const target = findPath(DROPSHIPPER_MENU);
    if (target) navigate(target);
  };

  const handleLogout = async () => {
    try {
      await signOut(auth);
      dispatch(logout());
      localStorage.removeItem('meesho_dropshipper_session');
      toast.success('Successfully logged out!');
      navigate('/dropshipper-login');
    } catch {
      toast.error('Logout failed.');
    }
  };

  const renderPlanCards = (compact = false) => {
    const domainTypeSelected = planDomainType || shop?.domainType || 'SUBDOMAIN';
    const isCustomDomainSelected = domainTypeSelected === 'CUSTOM_DOMAIN';

    return (
      <div className="space-y-4">
        {isCustomDomainSelected && (
          <div className="p-3.5 rounded-2xl bg-purple-50 border border-purple-200 flex flex-wrap items-center justify-between gap-2 text-xs text-purple-900">
            <div className="flex items-center gap-2 font-bold">
              <Globe className="w-4 h-4 text-purple-700 shrink-0" />
              <span>Custom Domain selected ({shop?.customDomain || builderForm.customDomain || 'your domain'}) — extra domain fee applies where supported.</span>
            </div>
            <button
              type="button"
              onClick={() => setPlanDomainType('SUBDOMAIN')}
              className="text-[11px] font-bold text-purple-700 hover:underline cursor-pointer"
            >
              Switch to Subdomain instead
            </button>
          </div>
        )}

        <div className={`grid grid-cols-1 ${compact ? 'md:grid-cols-2' : 'md:grid-cols-2 lg:grid-cols-3'} gap-5`}>
          {plans.filter((p) => p.isActive !== false).length === 0 ? (
            <div className="col-span-full bg-white rounded-3xl p-10 border border-gray-100 text-center space-y-2">
              <AlertCircle className="w-8 h-8 text-gray-400 mx-auto" />
              <h4 className="text-sm font-bold text-gray-800">No Active Plans Available</h4>
              <p className="text-xs text-gray-500">Please check back shortly or contact platform support.</p>
            </div>
          ) : (
            plans
              .filter((p) => p.isActive !== false)
              .map((plan) => {
                const basePrice = Number(plan.price || 0);
                const extraFee =
                  isCustomDomainSelected && plan.allowCustomDomain
                    ? Number(plan.customDomainExtraFee || 0)
                    : 0;
                const totalPrice = basePrice + extraFee;
                const isFree = totalPrice === 0;
                const isCurrent = activeSub?.planId === plan.id;
                const commPct = plan.withdrawalCommissionPct ?? defaultCommissionPct ?? 0;
                const blockedByDomain = isCustomDomainSelected && !plan.allowCustomDomain;

                return (
                  <div
                    key={plan.id}
                    className={`relative rounded-3xl p-6 bg-white border flex flex-col justify-between transition-all ${
                      isCurrent
                        ? 'border-[#b7004d] ring-2 ring-[#b7004d]/15 shadow-md'
                        : blockedByDomain
                        ? 'border-gray-200 opacity-65'
                        : 'border-gray-200 hover:border-pink-200 hover:shadow-md'
                    }`}
                  >
                    <div className="space-y-4">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase bg-pink-50 text-[#b7004d] border border-pink-100">
                            <Crown className="w-3 h-3" />
                            <span>{plan.billingCycle || 'MONTHLY'}</span>
                          </div>
                          <h3 className="text-lg font-black text-gray-900 mt-2">{plan.name}</h3>
                        </div>
                        {isCurrent && (
                          <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200">
                            Current Plan
                          </span>
                        )}
                      </div>

                      {plan.description && (
                        <p className="text-xs text-gray-600 leading-relaxed">{plan.description}</p>
                      )}

                      <div>
                        <div className="flex items-baseline gap-1.5">
                          <span className="text-3xl font-black text-gray-900">
                            {isFree ? 'Free' : `₹${totalPrice.toLocaleString('en-IN')}`}
                          </span>
                          <span className="text-xs font-semibold text-gray-500">
                            / {String(plan.billingCycle || 'MONTHLY').toLowerCase() === 'yearly' ? 'year' : `${plan.durationDays || 30} days`}
                          </span>
                        </div>
                        {extraFee > 0 && (
                          <p className="text-[11px] font-semibold text-purple-700 mt-0.5">
                            Includes ₹{basePrice.toLocaleString('en-IN')} plan + ₹{extraFee.toLocaleString('en-IN')} custom domain fee
                          </p>
                        )}
                      </div>

                      <ul className="space-y-2.5 pt-2 border-t border-gray-100 text-xs text-gray-700">
                        <li className="flex items-center gap-2">
                          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                          <span>
                            Up to <strong className="text-gray-900">{plan.maxProducts} Hosted Products</strong>
                          </span>
                        </li>
                        <li className="flex items-center gap-2">
                          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                          <span>
                            Withdrawal Commission: <strong className="text-[#b7004d]">{commPct}%</strong>
                          </span>
                        </li>
                        {plan.allowSubdomain !== false && (
                          <li className="flex items-center gap-2">
                            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                            <span>Branded Storefront Link (`/shop/your-slug`)</span>
                          </li>
                        )}
                        <li className="flex items-center gap-2">
                          {plan.allowCustomDomain ? (
                            <>
                              <CheckCircle2 className="w-4 h-4 text-purple-600 shrink-0" />
                              <span className="text-purple-800 font-semibold">
                                Custom Domain Support
                                {Number(plan.customDomainExtraFee || 0) > 0
                                  ? ` (+₹${Number(plan.customDomainExtraFee).toLocaleString('en-IN')})`
                                  : ' (Included)'}
                              </span>
                            </>
                          ) : (
                            <>
                              <AlertCircle className="w-4 h-4 text-gray-400 shrink-0" />
                              <span className="text-gray-400">No Custom Domain Support</span>
                            </>
                          )}
                        </li>
                      </ul>
                    </div>

                    <button
                      type="button"
                      disabled={activatingPlanId === plan.id || blockedByDomain}
                      onClick={() => handleSelectPlan(plan)}
                      className={`mt-6 w-full py-2.5 px-4 rounded-2xl text-xs font-bold flex items-center justify-center gap-2 transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                        isFree
                          ? 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm'
                          : 'bg-[#b7004d] hover:bg-[#92003d] text-white shadow-md shadow-[#b7004d]/20'
                      }`}
                    >
                      {activatingPlanId === plan.id ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>Activating...</span>
                        </>
                      ) : blockedByDomain ? (
                        <span>Custom Domain Not Included</span>
                      ) : (
                        <>
                          <span>{isCurrent ? 'Renew Plan' : isFree ? 'Activate Free Plan' : 'Choose Plan'}</span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </>
                      )}
                    </button>
                  </div>
                );
              })
          )}
        </div>
      </div>
    );
  };

  const BUILDER_TABS = [
    { id: 'branding', label: 'Branding & SEO', icon: Palette },
    { id: 'domain', label: 'Domain Settings', icon: Globe },
    { id: 'policies', label: 'Policies & Legal', icon: FileText },
    { id: 'gateway', label: 'Own Payment Gateway', icon: CreditCard },
  ];

  const renderWebsiteBuilderForm = () => {
    const gw = builderForm.paymentGatewayConfig || {};
    const displaySlug = builderForm.slug || shop?.slug || 'your-slug';
    const displayDomain = builderForm.customDomain.trim() || shop?.customDomain || 'shop.yourbrand.com';
    const isVerified = shop?.domainVerificationStatus === 'VERIFIED';

    return (
      <form
        onSubmit={handleSaveWebsiteBuilder}
        className="bg-white rounded-3xl border border-pink-200 shadow-xs overflow-hidden animate-in fade-in duration-200"
      >
        <div className="px-6 py-4 border-b border-gray-100 bg-pink-50/40 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#b7004d] text-white flex items-center justify-center shrink-0">
              <Store className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-black text-gray-900">
                {shop ? 'Website Builder & Settings' : 'Build Your Website (Free Draft)'}
              </h3>
              <p className="text-[11px] text-gray-500">
                {shop
                  ? 'Update branding, custom domain, legal policies, and payment gateway.'
                  : 'Save your storefront in Draft mode for free — no active plan required yet.'}
              </p>
            </div>
          </div>
          {shop && (
            <button
              type="button"
              onClick={() => setShowWebsiteBuilder(false)}
              className="p-1.5 rounded-lg text-gray-400 hover:text-gray-700 hover:bg-gray-100 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Builder Tabs */}
        <div className="px-6 pt-3 border-b border-gray-100 flex flex-wrap gap-1.5 bg-gray-50/50">
          {BUILDER_TABS.map((tab) => {
            const Icon = tab.icon;
            const active = builderTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setBuilderTab(tab.id)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-bold border-b-2 transition-colors cursor-pointer ${
                  active
                    ? 'border-[#b7004d] text-[#b7004d] bg-white rounded-t-xl'
                    : 'border-transparent text-gray-500 hover:text-gray-800'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        <div className="p-6 space-y-5">
          {/* TAB 1: BRANDING & SEO */}
          {builderTab === 'branding' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Shop Name *</label>
                <input
                  type="text"
                  required
                  value={builderForm.shopName}
                  onChange={(e) => {
                    const nextName = e.target.value;
                    setBuilderForm((prev) => ({
                      ...prev,
                      shopName: nextName,
                      slug: !shop && !slugEdited ? slugifyShopName(nextName) : prev.slug,
                    }));
                  }}
                  placeholder="e.g. Aura Trends Studio"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 text-sm focus:outline-none focus:ring-2 focus:ring-[#b7004d]/20 focus:border-[#b7004d]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Public URL Slug *</label>
                <div className="flex items-center rounded-xl border border-gray-200 overflow-hidden focus-within:ring-2 focus-within:ring-[#b7004d]/20 focus-within:border-[#b7004d]">
                  <span className="px-3 py-2.5 bg-gray-50 text-xs font-mono text-gray-500 border-r border-gray-200 shrink-0">
                    /shop/
                  </span>
                  <input
                    type="text"
                    required
                    value={builderForm.slug}
                    onChange={(e) => {
                      setSlugEdited(true);
                      setBuilderForm((prev) => ({ ...prev, slug: slugifyShopName(e.target.value) }));
                    }}
                    placeholder="aura-trends-studio"
                    className="w-full px-3 py-2.5 text-sm font-mono focus:outline-none"
                  />
                </div>
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-bold text-gray-700 mb-1">Store Description (SEO)</label>
                <textarea
                  rows={3}
                  value={builderForm.description}
                  onChange={(e) => setBuilderForm((prev) => ({ ...prev, description: e.target.value }))}
                  placeholder="Tell customers about your curated collection..."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 text-sm focus:outline-none focus:ring-2 focus:ring-[#b7004d]/20 focus:border-[#b7004d]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Logo Image URL</label>
                <input
                  type="url"
                  value={builderForm.logoUrl}
                  onChange={(e) => setBuilderForm((prev) => ({ ...prev, logoUrl: e.target.value }))}
                  placeholder="https://..."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 text-sm focus:outline-none focus:ring-2 focus:ring-[#b7004d]/20 focus:border-[#b7004d]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Favicon URL</label>
                <input
                  type="url"
                  value={builderForm.faviconUrl}
                  onChange={(e) => setBuilderForm((prev) => ({ ...prev, faviconUrl: e.target.value }))}
                  placeholder="https://.../favicon.png"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 text-sm focus:outline-none focus:ring-2 focus:ring-[#b7004d]/20 focus:border-[#b7004d]"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-bold text-gray-700 mb-1">Hero Banner URL</label>
                <input
                  type="url"
                  value={builderForm.bannerUrl}
                  onChange={(e) => setBuilderForm((prev) => ({ ...prev, bannerUrl: e.target.value }))}
                  placeholder="https://..."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 text-sm focus:outline-none focus:ring-2 focus:ring-[#b7004d]/20 focus:border-[#b7004d]"
                />
              </div>
            </div>
          )}

          {/* TAB 2: DOMAIN SETTINGS */}
          {builderTab === 'domain' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {[
                  {
                    value: 'SUBDOMAIN',
                    title: 'Platform Subdomain',
                    desc: `Free hosted URL at /shop/${displaySlug}`,
                  },
                  {
                    value: 'CUSTOM_DOMAIN',
                    title: 'Custom Domain',
                    desc: 'Connect your own domain (e.g. shop.yourbrand.com)',
                  },
                ].map((opt) => {
                  const selected = builderForm.domainType === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setBuilderForm((prev) => ({ ...prev, domainType: opt.value }))}
                      className={`p-4 rounded-2xl border text-left transition-all cursor-pointer ${
                        selected
                          ? 'border-[#b7004d] bg-pink-50/40 ring-1 ring-[#b7004d]'
                          : 'border-gray-200 hover:bg-gray-50'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-black text-gray-900">{opt.title}</span>
                        <span
                          className={`w-4 h-4 rounded-full border flex items-center justify-center ${
                            selected ? 'border-[#b7004d] bg-[#b7004d]' : 'border-gray-300'
                          }`}
                        >
                          {selected && <span className="w-1.5 h-1.5 rounded-full bg-white" />}
                        </span>
                      </div>
                      <p className="text-[11px] text-gray-500 mt-1">{opt.desc}</p>
                    </button>
                  );
                })}
              </div>

              {builderForm.domainType === 'CUSTOM_DOMAIN' && (
                <div className="p-4 rounded-2xl bg-gray-50 border border-gray-200 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="text-xs font-bold text-gray-800">Custom Domain Hostname</label>
                    {shop?.domainType === 'CUSTOM_DOMAIN' && (
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${
                          isVerified
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : 'bg-amber-50 text-amber-700 border-amber-200'
                        }`}
                      >
                        {isVerified ? 'DNS Verified' : 'Pending DNS Verification'}
                      </span>
                    )}
                  </div>

                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      value={builderForm.customDomain}
                      onChange={(e) => setBuilderForm((prev) => ({ ...prev, customDomain: e.target.value }))}
                      placeholder="shop.yourbrand.com"
                      className="flex-1 px-3.5 py-2.5 rounded-xl border border-gray-200 bg-white text-sm font-mono focus:outline-none focus:ring-2 focus:ring-[#b7004d]/20 focus:border-[#b7004d]"
                    />
                    <button
                      type="button"
                      disabled={isVerifyingDns}
                      onClick={handleVerifyDomainDns}
                      className="px-4 py-2.5 rounded-xl bg-gray-900 hover:bg-gray-800 text-white text-xs font-bold flex items-center justify-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-60"
                    >
                      {isVerifyingDns ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <ShieldCheck className="w-3.5 h-3.5" />
                      )}
                      <span>Verify DNS</span>
                    </button>
                  </div>

                  {/* CNAME / TXT Setup Instructions */}
                  <div className="p-3.5 rounded-xl bg-white border border-gray-200 space-y-2 text-xs">
                    <p className="font-bold text-gray-800">DNS Setup Instructions (Add either CNAME or TXT record):</p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 font-mono text-[11px]">
                      <div className="p-2.5 rounded-lg bg-gray-50 border border-gray-100">
                        <span className="block text-[10px] font-sans font-bold text-gray-500 uppercase">CNAME Record</span>
                        <span className="block text-gray-800 mt-0.5">Host: {dnsInstructions?.cnameHost || displayDomain}</span>
                        <span className="block text-[#b7004d] font-bold">Target: {dnsInstructions?.cnameTarget || 'shops.mshoppy.in'}</span>
                      </div>
                      <div className="p-2.5 rounded-lg bg-gray-50 border border-gray-100">
                        <span className="block text-[10px] font-sans font-bold text-gray-500 uppercase">TXT Verification Record</span>
                        <span className="block text-gray-800 mt-0.5 break-all">Host: {dnsInstructions?.txtHost || `_mshoppy-verify.${displayDomain}`}</span>
                        <span className="block text-[#b7004d] font-bold break-all">Value: {dnsInstructions?.txtValue || `mshoppy-verify=${displaySlug}`}</span>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 3: POLICIES & LEGAL */}
          {builderTab === 'policies' && (
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Privacy Policy</label>
                <textarea
                  rows={3}
                  value={builderForm.privacyPolicy}
                  onChange={(e) => setBuilderForm((prev) => ({ ...prev, privacyPolicy: e.target.value }))}
                  placeholder="Describe how customer data and order details are handled..."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 text-sm focus:outline-none focus:ring-2 focus:ring-[#b7004d]/20 focus:border-[#b7004d]"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Terms & Conditions</label>
                <textarea
                  rows={3}
                  value={builderForm.termsConditions}
                  onChange={(e) => setBuilderForm((prev) => ({ ...prev, termsConditions: e.target.value }))}
                  placeholder="Specify store terms of service, returns, and dispute rules..."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 text-sm focus:outline-none focus:ring-2 focus:ring-[#b7004d]/20 focus:border-[#b7004d]"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Logistics & Shipping Policy</label>
                <textarea
                  rows={3}
                  value={builderForm.logisticsPolicy}
                  onChange={(e) => setBuilderForm((prev) => ({ ...prev, logisticsPolicy: e.target.value }))}
                  placeholder="Explain dispatch timelines, COD availability, and courier partners..."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 text-sm focus:outline-none focus:ring-2 focus:ring-[#b7004d]/20 focus:border-[#b7004d]"
                />
              </div>
            </div>
          )}

          {/* TAB 4: OWN PAYMENT GATEWAY */}
          {builderTab === 'gateway' && (
            <div className="space-y-4">
              <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold">Wallet Guarantee Notice</p>
                  <p className="text-[11px] text-amber-800 mt-0.5">
                    Even when using your own payment gateway, supplier wholesale cost + platform shipping is always guaranteed via your Dropshipper Wallet.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {[
                  { id: 'PLATFORM', label: 'Platform Default', desc: 'Managed checkout' },
                  { id: 'RAZORPAY', label: 'Own Razorpay', desc: 'Direct to your Razorpay' },
                  { id: 'UPI', label: 'Direct UPI', desc: 'Collect via UPI ID' },
                ].map((prov) => {
                  const selected = gw.provider === prov.id;
                  return (
                    <button
                      key={prov.id}
                      type="button"
                      onClick={() =>
                        setBuilderForm((prev) => ({
                          ...prev,
                          paymentGatewayConfig: {
                            ...prev.paymentGatewayConfig,
                            provider: prov.id,
                            isActive: prov.id !== 'PLATFORM',
                          },
                        }))
                      }
                      className={`p-3.5 rounded-2xl border text-left transition-all cursor-pointer ${
                        selected
                          ? 'border-[#b7004d] bg-pink-50/40 ring-1 ring-[#b7004d]'
                          : 'border-gray-200 hover:bg-gray-50'
                      }`}
                    >
                      <span className="block text-xs font-black text-gray-900">{prov.label}</span>
                      <span className="block text-[11px] text-gray-500 mt-0.5">{prov.desc}</span>
                    </button>
                  );
                })}
              </div>

              {gw.provider === 'RAZORPAY' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-gray-700 mb-1">Razorpay Key ID</label>
                    <input
                      type="text"
                      value={gw.keyId}
                      onChange={(e) =>
                        setBuilderForm((prev) => ({
                          ...prev,
                          paymentGatewayConfig: { ...prev.paymentGatewayConfig, keyId: e.target.value },
                        }))
                      }
                      placeholder="rzp_live_..."
                      className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-[#b7004d]/20 focus:border-[#b7004d]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-gray-700 mb-1">Razorpay Key Secret</label>
                    <input
                      type="password"
                      value={gw.keySecret}
                      onChange={(e) =>
                        setBuilderForm((prev) => ({
                          ...prev,
                          paymentGatewayConfig: { ...prev.paymentGatewayConfig, keySecret: e.target.value },
                        }))
                      }
                      placeholder={gw.hasKeySecret ? gw.keySecretMasked || '••••••••' : 'Enter Razorpay Key Secret'}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-[#b7004d]/20 focus:border-[#b7004d]"
                    />
                  </div>
                </div>
              )}

              {gw.provider === 'UPI' && (
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">Merchant UPI ID</label>
                  <input
                    type="text"
                    value={gw.upiId}
                    onChange={(e) =>
                      setBuilderForm((prev) => ({
                        ...prev,
                        paymentGatewayConfig: { ...prev.paymentGatewayConfig, upiId: e.target.value },
                      }))
                    }
                    placeholder="yourstore@upi"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-[#b7004d]/20 focus:border-[#b7004d]"
                  />
                </div>
              )}

              {gw.provider !== 'PLATFORM' && (
                <label className="flex items-center justify-between p-3.5 rounded-xl border border-gray-200 bg-gray-50/50 cursor-pointer select-none">
                  <div>
                    <span className="block text-xs font-bold text-gray-800">Enable Custom Payment Gateway</span>
                    <span className="block text-[11px] text-gray-500">
                      Route customer checkout payments to your configured {gw.provider} account
                    </span>
                  </div>
                  <input
                    type="checkbox"
                    checked={Boolean(gw.isActive)}
                    onChange={(e) =>
                      setBuilderForm((prev) => ({
                        ...prev,
                        paymentGatewayConfig: { ...prev.paymentGatewayConfig, isActive: e.target.checked },
                      }))
                    }
                    className="w-4 h-4 accent-[#b7004d] rounded cursor-pointer"
                  />
                </label>
              )}
            </div>
          )}

          {/* Save Button */}
          <div className="pt-3 border-t border-gray-100 flex flex-wrap items-center justify-end gap-2">
            {shop && (
              <button
                type="button"
                onClick={() => setShowWebsiteBuilder(false)}
                className="px-4 py-2.5 rounded-xl bg-gray-100 hover:bg-gray-200 text-xs font-bold text-gray-700 cursor-pointer"
              >
                Cancel
              </button>
            )}
            <button
              type="submit"
              disabled={isSavingBuilder}
              className="px-6 py-2.5 rounded-xl bg-[#b7004d] hover:bg-[#92003d] text-white text-xs font-bold shadow-sm flex items-center gap-2 cursor-pointer disabled:opacity-60"
            >
              {isSavingBuilder ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Saving...</span>
                </>
              ) : (
                <>
                  <Store className="w-4 h-4" />
                  <span>{shop ? 'Save Website Changes' : 'Save Draft Website'}</span>
                </>
              )}
            </button>
          </div>
        </div>
      </form>
    );
  };

  // Live margin calculation helper for Edit Price Modal
  const editWholesaleCost = Number(editingProduct?.product?.price ?? editingProduct?.wholesalePrice ?? 0);
  const editPriceNum = Number(editSellingPrice || 0);
  const editNetMargin = editPriceNum - editWholesaleCost;
  const editMarginPct = editPriceNum > 0 ? Math.round((editNetMargin / editPriceNum) * 100) : 0;

  return (
    <DashboardLayout
      menuItems={DROPSHIPPER_MENU}
      activeTab="my-shop"
      onTabChange={handleTabChange}
      roleName="DROPSHIPPER"
      userName={dropshipperName}
      onLogout={handleLogout}
      pageTitle="My Shop & Subscription Plans"
      pageSubtitle="Launch your branded public storefront, manage product slots, and control your pricing."
    >
      <div className="flex-1 overflow-y-auto px-4 sm:px-8 py-6 space-y-6 max-w-7xl mx-auto w-full font-['Inter',sans-serif]">
        {/* Hero Header */}
        <div className="relative overflow-hidden rounded-3xl p-6 sm:p-8 bg-gradient-to-r from-[#ffe4ec] via-[#fff0f4] to-[#ffdae3] border border-[#ffb3c6] shadow-xs">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 relative z-10">
            <div className="space-y-1.5">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#b7004d]/10 border border-[#b7004d]/20 text-[#b7004d] text-xs font-bold uppercase tracking-wide">
                <Store className="w-3.5 h-3.5" />
                <span>Hosted Storefront Studio</span>
              </div>
              <h2 className="text-2xl sm:text-3xl font-black text-[#4a2135] tracking-tight">
                {shop ? shop.shopName || shop.name : 'My Hosted Shop & Plans'}
              </h2>
              <p className="text-xs sm:text-sm text-gray-700 max-w-2xl">
                {activeSub
                  ? 'Manage your branded storefront link, product quota, top-up packs, and retail selling prices.'
                  : 'Choose a dropshipper plan to unlock your own branded public storefront and start selling wholesale products.'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => loadShopAndPlans(true)}
              disabled={loading || refreshing}
              className="self-start md:self-auto px-4 py-2 rounded-2xl bg-white/85 hover:bg-white text-gray-700 border border-pink-200 text-xs font-bold flex items-center gap-1.5 transition cursor-pointer shadow-xs disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin text-[#b7004d]' : ''}`} />
              <span>{refreshing ? 'Refreshing...' : 'Refresh'}</span>
            </button>
          </div>
        </div>

        {loading ? (
          <div className="py-24 flex flex-col items-center justify-center bg-white rounded-3xl border border-gray-100 shadow-xs space-y-3">
            <Loader2 className="w-8 h-8 animate-spin text-[#b7004d]" />
            <p className="text-sm font-semibold text-gray-700">Loading your shop & subscription status...</p>
          </div>
        ) : !shop ? (
          /* STATE 1: NO SHOP YET -> DRAFT-FIRST WEBSITE BUILDER + OPTIONAL PLANS */
          <div className="space-y-6">
            {!showWebsiteBuilder ? (
              <div className="bg-white rounded-3xl border border-pink-200 shadow-xs p-6 sm:p-8 flex flex-col md:flex-row md:items-center justify-between gap-6">
                <div className="space-y-2 max-w-2xl">
                  <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] font-bold">
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Draft-First Studio • No Plan Needed to Start</span>
                  </div>
                  <h3 className="text-xl font-black text-gray-900">Build Your Branded Storefront First</h3>
                  <p className="text-xs sm:text-sm text-gray-600 leading-relaxed">
                    Design your store name, logo, custom domain, legal policies, and payment gateway in{' '}
                    <strong>Draft Mode</strong> for free. Preview it anytime and pick a plan only when you&apos;re ready to Go Live!
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-3 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setBuilderForm(EMPTY_BUILDER_FORM);
                      setShowWebsiteBuilder(true);
                    }}
                    className="px-6 py-3 rounded-2xl bg-[#b7004d] hover:bg-[#92003d] text-white text-sm font-bold shadow-md shadow-[#b7004d]/20 flex items-center gap-2 cursor-pointer transition"
                  >
                    <Store className="w-4 h-4" />
                    <span>Build Your Website</span>
                  </button>
                </div>
              </div>
            ) : (
              renderWebsiteBuilderForm()
            )}

            {!activeSub && (
              <div className="space-y-4">
                <div>
                  <h3 className="text-lg font-black text-gray-900 flex items-center gap-2">
                    <Crown className="w-5 h-5 text-[#b7004d]" />
                    <span>Storefront Subscription Plans</span>
                  </h3>
                  <p className="text-xs text-gray-500">
                    Optional right now — you can build your draft website first, or activate a plan anytime.
                  </p>
                </div>
                {renderPlanCards(false)}
              </div>
            )}
          </div>
        ) : (
          /* STATE 2: SHOP EXISTS (DRAFT OR ACTIVE) */
          <div className="space-y-6">
            {/* Draft Mode Banner with Preview & Go Live CTA */}
            {shop.status === 'DRAFT' && (
              <div className="rounded-3xl bg-gradient-to-r from-amber-50 via-orange-50/70 to-pink-50 border border-amber-200 p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4 shadow-xs">
                <div className="space-y-1">
                  <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-300 text-[11px] font-extrabold uppercase">
                    <span>Draft Mode</span>
                  </div>
                  <h3 className="text-base sm:text-lg font-black text-gray-900">
                    Your website is saved as a Draft
                  </h3>
                  <p className="text-xs text-gray-600">
                    Preview your storefront privately or publish it live to customers worldwide.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                  <a
                    href={`/shop/${shop.slug}?preview=1`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-4 py-2.5 rounded-xl bg-white hover:bg-gray-50 text-gray-800 border border-gray-200 text-xs font-bold flex items-center gap-1.5 shadow-2xs transition"
                  >
                    <Eye className="w-3.5 h-3.5 text-[#b7004d]" />
                    <span>Preview Draft</span>
                  </a>
                  <button
                    type="button"
                    onClick={() => {
                      setBuilderForm(shopToBuilderForm(shop));
                      setShowWebsiteBuilder((prev) => !prev);
                    }}
                    className="px-4 py-2.5 rounded-xl bg-white hover:bg-pink-50 text-[#b7004d] border border-pink-200 text-xs font-bold flex items-center gap-1.5 shadow-2xs transition cursor-pointer"
                  >
                    <Palette className="w-3.5 h-3.5" />
                    <span>{showWebsiteBuilder ? 'Hide Builder' : 'Edit Website'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={isGoingLive}
                    onClick={handleGoLive}
                    className="px-5 py-2.5 rounded-xl bg-[#b7004d] hover:bg-[#92003d] text-white text-xs font-bold shadow-md shadow-[#b7004d]/20 flex items-center gap-1.5 transition cursor-pointer disabled:opacity-60"
                  >
                    {isGoingLive ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Rocket className="w-3.5 h-3.5" />
                    )}
                    <span>Go Live & Publish Website</span>
                  </button>
                </div>
              </div>
            )}

            {/* Subscription & Quota Strip */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              {/* Quota Card */}
              <div className="lg:col-span-7 bg-white rounded-3xl border border-gray-100 shadow-xs p-6 space-y-4">
                {activeSub ? (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-extrabold bg-[#b7004d]/10 text-[#b7004d] border border-[#b7004d]/20">
                          <Crown className="w-3.5 h-3.5" />
                          <span>{effectivePlan?.name || 'Active Plan'}</span>
                        </span>
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-gray-100 text-gray-700">
                          <Calendar className="w-3 h-3" />
                          <span>Expires: {formatDate(activeSub.endAt)}</span>
                        </span>
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
                          <Percent className="w-3 h-3" />
                          <span>{commissionPct}% Withdrawal Fee</span>
                        </span>
                      </div>
                    </div>

                    <div className="space-y-2">
                      <div className="flex items-baseline justify-between">
                        <span className="text-xs font-bold text-gray-700 uppercase tracking-wide">Product Quota Usage</span>
                        <span className="text-sm font-black text-gray-900">
                          {usedQuota} / {totalQuota || '∞'} <span className="text-xs font-medium text-gray-500">Products Used</span>
                        </span>
                      </div>
                      <div className="w-full h-3 bg-gray-100 rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all duration-500 ${
                            quotaPct >= 90
                              ? 'bg-rose-600'
                              : quotaPct >= 70
                              ? 'bg-amber-500'
                              : 'bg-gradient-to-r from-[#b7004d] to-emerald-500'
                          }`}
                          style={{ width: `${totalQuota > 0 ? quotaPct : 10}%` }}
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2.5 pt-1">
                      <button
                        type="button"
                        onClick={() => setShowTopUpModal(true)}
                        className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold flex items-center gap-1.5 shadow-xs transition cursor-pointer"
                      >
                        <Zap className="w-3.5 h-3.5" />
                        <span>Buy Top-Up</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setPlanDomainType(shop.domainType || 'SUBDOMAIN');
                          setPendingGoLiveAfterPlan(false);
                          setShowPlansModal(true);
                        }}
                        className="px-4 py-2 rounded-xl bg-[#b7004d] hover:bg-[#92003d] text-white text-xs font-bold flex items-center gap-1.5 shadow-xs transition cursor-pointer"
                      >
                        <Crown className="w-3.5 h-3.5" />
                        <span>Renew / Upgrade Plan</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => navigate('/dropshipper-wholesale-catalog')}
                        className="px-4 py-2 rounded-xl bg-gray-100 hover:bg-pink-50 text-gray-700 hover:text-[#b7004d] text-xs font-bold flex items-center gap-1.5 transition cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Browse Wholesale Catalog</span>
                      </button>
                    </div>
                  </>
                ) : (
                  <div className="flex flex-col justify-between h-full gap-4">
                    <div className="space-y-1.5">
                      <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-gray-100 text-gray-700">
                        <Crown className="w-3.5 h-3.5 text-[#b7004d]" />
                        <span>No Active Plan</span>
                      </span>
                      <h4 className="text-base font-black text-gray-900">Activate a Plan to Go Live</h4>
                      <p className="text-xs text-gray-500">
                        Your draft storefront is saved. Choose a subscription plan to publish your website live and unlock product slots.
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2.5">
                      <button
                        type="button"
                        onClick={() => {
                          setPlanDomainType(shop.domainType || 'SUBDOMAIN');
                          setPendingGoLiveAfterPlan(true);
                          setShowPlansModal(true);
                        }}
                        className="px-5 py-2.5 rounded-xl bg-[#b7004d] hover:bg-[#92003d] text-white text-xs font-bold flex items-center gap-1.5 shadow-xs transition cursor-pointer"
                      >
                        <Crown className="w-3.5 h-3.5" />
                        <span>Choose Plan & Go Live</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Public Storefront Link Card */}
              <div className="lg:col-span-5 bg-white rounded-3xl border border-gray-100 shadow-xs p-6 flex flex-col justify-between gap-4">
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-gray-500 uppercase tracking-wide">
                      {shop.status === 'DRAFT' ? 'Draft Preview Link' : 'Public Storefront Link'}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setBuilderForm(shopToBuilderForm(shop));
                        setShowWebsiteBuilder((prev) => !prev);
                      }}
                      className="text-xs font-bold text-[#b7004d] hover:underline flex items-center gap-1 cursor-pointer"
                    >
                      <Palette className="w-3.5 h-3.5" />
                      <span>{showWebsiteBuilder ? 'Hide Builder' : 'Edit Website'}</span>
                    </button>
                  </div>
                  <div className="p-3 rounded-2xl bg-pink-50/60 border border-pink-100 font-mono text-xs text-[#4a2135] truncate">
                    {shop.domainType === 'CUSTOM_DOMAIN' && shop.customDomain ? shop.customDomain : publicPath}
                  </div>
                  <p className="text-[11px] text-gray-500">
                    {shop.status === 'DRAFT'
                      ? 'Only you can view the ?preview=1 link until you publish live.'
                      : 'Share this link with buyers on WhatsApp, Instagram, or ads. No login required to browse.'}
                  </p>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={handleCopyShopUrl}
                    className="py-2.5 px-3 rounded-xl bg-gray-900 hover:bg-gray-800 text-white text-xs font-bold flex items-center justify-center gap-1.5 transition cursor-pointer"
                  >
                    {copiedUrl ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedUrl ? 'Copied!' : 'Copy Link'}</span>
                  </button>
                  <a
                    href={shop.status === 'DRAFT' ? `${publicPath}?preview=1` : publicPath}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="py-2.5 px-3 rounded-xl bg-pink-50 hover:bg-pink-100 text-[#b7004d] border border-pink-200 text-xs font-bold flex items-center justify-center gap-1.5 transition"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>{shop.status === 'DRAFT' ? 'Preview Draft' : 'Open Store'}</span>
                  </a>
                </div>
              </div>
            </div>

            {/* Toggleable Website Builder */}
            {showWebsiteBuilder && renderWebsiteBuilderForm()}

            {/* Shop Products Table */}
            <div className="bg-white rounded-3xl border border-gray-100 shadow-xs overflow-hidden">
              <div className="px-6 py-4 border-b border-gray-100 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-pink-50 text-[#b7004d] flex items-center justify-center">
                    <ShoppingBag className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-base font-black text-gray-900">Shop Products</h3>
                    <p className="text-xs text-gray-500">
                      {shopProducts.length} product{shopProducts.length === 1 ? '' : 's'} added to your storefront
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => navigate('/dropshipper-wholesale-catalog')}
                  className="px-4 py-2 rounded-xl bg-[#b7004d] hover:bg-[#92003d] text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Wholesale Products</span>
                </button>
              </div>

              {shopProducts.length === 0 ? (
                <div className="p-12 text-center space-y-3">
                  <div className="w-14 h-14 rounded-2xl bg-pink-50 text-[#b7004d] flex items-center justify-center mx-auto">
                    <Package className="w-7 h-7 opacity-75" />
                  </div>
                  <h4 className="text-sm font-bold text-gray-800">No products in your shop yet</h4>
                  <p className="text-xs text-gray-500 max-w-sm mx-auto">
                    Visit the Wholesale Sourcing Catalog and click &ldquo;Add to My Shop&rdquo; on any product to list it on your storefront.
                  </p>
                  <button
                    type="button"
                    onClick={() => navigate('/dropshipper-wholesale-catalog')}
                    className="px-4 py-2 rounded-xl bg-[#b7004d] text-white text-xs font-bold cursor-pointer"
                  >
                    Open Wholesale Catalog
                  </button>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-gray-50 text-[11px] uppercase tracking-wider text-gray-500 border-b border-gray-100">
                        <th className="px-6 py-3 font-bold">Product</th>
                        <th className="px-4 py-3 font-bold">Wholesale</th>
                        <th className="px-4 py-3 font-bold">Selling Price</th>
                        <th className="px-4 py-3 font-bold">Margin</th>
                        <th className="px-4 py-3 font-bold">Delivery Mode</th>
                        <th className="px-4 py-3 font-bold">Status</th>
                        <th className="px-6 py-3 font-bold text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100 text-xs">
                      {shopProducts.map((item) => {
                        const prod = item.product || {};
                        const title = prod.title || prod.name || item.title || 'Wholesale Product';
                        const img = Array.isArray(prod.images)
                          ? prod.images[0]
                          : prod.images || item.image || '/placeholder.png';
                        const wholesale = Number(prod.price ?? item.wholesalePrice ?? 0);
                        const selling = Number(item.sellingPrice ?? wholesale);
                        const margin = selling - wholesale;
                        const active = item.isActive !== false;

                        return (
                          <tr key={item.id} className="hover:bg-pink-50/20 transition-colors">
                            <td className="px-6 py-3.5">
                              <div className="flex items-center gap-3">
                                <img
                                  src={img}
                                  alt={title}
                                  className="w-11 h-11 rounded-xl object-cover border border-gray-100 shrink-0"
                                />
                                <div className="min-w-0">
                                  <p className="font-bold text-gray-900 line-clamp-1 max-w-[260px]">{title}</p>
                                  <p className="text-[11px] text-gray-400 font-mono">
                                    ID: {String(item.productId || prod.id || item.id).slice(0, 10)}
                                  </p>
                                </div>
                              </div>
                            </td>
                            <td className="px-4 py-3.5 font-semibold text-gray-700">₹{wholesale.toLocaleString('en-IN')}</td>
                            <td className="px-4 py-3.5 font-black text-[#b7004d]">₹{selling.toLocaleString('en-IN')}</td>
                            <td className="px-4 py-3.5">
                              <span
                                className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                                  margin >= 0
                                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                    : 'bg-rose-50 text-rose-700 border border-rose-200'
                                }`}
                              >
                                {margin >= 0 ? `+₹${margin.toLocaleString('en-IN')}` : `-₹${Math.abs(margin).toLocaleString('en-IN')}`}
                              </span>
                            </td>
                            <td className="px-4 py-3.5">
                              <button
                                type="button"
                                disabled={updatingDeliveryId === item.id}
                                onClick={() => handleToggleDeliveryMode(item)}
                                title="Click to toggle delivery mode"
                                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold border transition cursor-pointer disabled:opacity-50 ${
                                  item.deliveryMode === 'SELF_DELIVER'
                                    ? 'bg-indigo-50 text-indigo-700 border-indigo-200 hover:bg-indigo-100'
                                    : 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
                                }`}
                              >
                                <Truck className="w-3 h-3" />
                                <span>
                                  {item.deliveryMode === 'SELF_DELIVER' ? 'Self Delivery' : 'Platform Logistics'}
                                </span>
                              </button>
                            </td>
                            <td className="px-4 py-3.5">
                              <button
                                type="button"
                                disabled={togglingProductId === item.id}
                                onClick={() => handleToggleProductActive(item)}
                                className="inline-flex items-center gap-1.5 font-bold cursor-pointer disabled:opacity-50"
                              >
                                {active ? (
                                  <>
                                    <ToggleRight className="w-5 h-5 text-emerald-600" />
                                    <span className="text-emerald-700">Active</span>
                                  </>
                                ) : (
                                  <>
                                    <ToggleLeft className="w-5 h-5 text-gray-400" />
                                    <span className="text-gray-500">Hidden</span>
                                  </>
                                )}
                              </button>
                            </td>
                            <td className="px-6 py-3.5">
                              <div className="flex items-center justify-end gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => openEditPriceModal(item)}
                                  className="p-2 rounded-xl bg-gray-100 hover:bg-pink-50 text-gray-600 hover:text-[#b7004d] transition cursor-pointer"
                                  title="Edit Selling Price"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteProduct(item)}
                                  className="p-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-600 transition cursor-pointer"
                                  title="Remove from Shop"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* MODAL: BUY TOP-UP PACK */}
      {showTopUpModal && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs"
          onClick={() => setShowTopUpModal(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-3xl max-w-xl w-full max-h-[85vh] overflow-hidden flex flex-col shadow-2xl border border-gray-200"
          >
            <div className="px-6 py-4 border-b border-gray-100 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Zap className="w-5 h-5 text-amber-500" />
                <h3 className="text-base font-black text-gray-900">Buy Product Slot Top-Up</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowTopUpModal(false)}
                className="p-1.5 rounded-xl hover:bg-gray-100 text-gray-500 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-6 overflow-y-auto space-y-3">
              {topUps.filter((t) => t.isActive !== false).length === 0 ? (
                <p className="text-xs text-gray-500 text-center py-6">No top-up packs are currently available.</p>
              ) : (
                topUps
                  .filter((t) => t.isActive !== false)
                  .map((pack) => (
                    <div
                      key={pack.id}
                      className="p-4 rounded-2xl border border-gray-200 hover:border-amber-300 bg-gray-50/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div>
                        <h4 className="text-sm font-black text-gray-900">{pack.name}</h4>
                        <p className="text-xs text-gray-600 mt-0.5">
                          +{pack.extraProducts || pack.slots || 0} Extra Product Slots
                          {pack.description ? ` • ${pack.description}` : ''}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={buyingTopUpId === pack.id}
                        onClick={() => handleBuyTopUp(pack)}
                        className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold flex items-center justify-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-60"
                      >
                        {buyingTopUpId === pack.id ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <span>Buy • ₹{Number(pack.price || 0).toLocaleString('en-IN')}</span>
                        )}
                      </button>
                    </div>
                  ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* MODAL: RENEW / UPGRADE PLAN */}
      {showPlansModal && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs"
          onClick={() => setShowPlansModal(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-3xl max-w-4xl w-full max-h-[85vh] overflow-hidden flex flex-col shadow-2xl border border-gray-200"
          >
            <div className="px-6 py-4 border-b border-gray-100 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Crown className="w-5 h-5 text-[#b7004d]" />
                <h3 className="text-base font-black text-gray-900">Renew or Upgrade Your Plan</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowPlansModal(false)}
                className="p-1.5 rounded-xl hover:bg-gray-100 text-gray-500 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-6 overflow-y-auto">{renderPlanCards(true)}</div>
          </div>
        </div>
      )}

      {/* MODAL: EDIT PRODUCT SELLING PRICE */}
      {editingProduct && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs"
          onClick={() => setEditingProduct(null)}
        >
          <form
            onSubmit={handleSaveProductPrice}
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-3xl max-w-md w-full p-6 space-y-4 shadow-2xl border border-gray-200"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-black text-gray-900">Edit Selling Price</h3>
              <button
                type="button"
                onClick={() => setEditingProduct(null)}
                className="p-1 rounded-lg text-gray-400 hover:text-gray-700 hover:bg-gray-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs font-semibold text-gray-700 line-clamp-2">
              {editingProduct.product?.title || editingProduct.title}
            </p>
            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1">Selling Price (₹)</label>
              <input
                type="number"
                min="1"
                step="1"
                required
                value={editSellingPrice}
                onChange={(e) => setEditSellingPrice(e.target.value)}
                className="w-full px-4 py-2.5 rounded-xl border border-gray-300 text-sm font-bold focus:outline-none focus:ring-2 focus:ring-[#b7004d]/30 focus:border-[#b7004d]"
              />
            </div>
            <div className="p-3.5 rounded-2xl bg-pink-50/50 border border-pink-100 text-xs space-y-1">
              <div className="flex justify-between text-gray-600">
                <span>Wholesale Cost:</span>
                <span className="font-bold text-gray-900">₹{editWholesaleCost.toLocaleString('en-IN')}</span>
              </div>
              <div className="flex justify-between">
                <span className="font-bold text-gray-800">Estimated Margin:</span>
                <span className={`font-black ${editNetMargin >= 0 ? 'text-emerald-700' : 'text-rose-600'}`}>
                  {editNetMargin >= 0 ? `+₹${editNetMargin.toLocaleString('en-IN')}` : `-₹${Math.abs(editNetMargin).toLocaleString('en-IN')}`} ({editMarginPct}%)
                </span>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setEditingProduct(null)}
                className="px-4 py-2 rounded-xl bg-gray-100 hover:bg-gray-200 text-xs font-bold text-gray-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSavingProduct}
                className="px-5 py-2 rounded-xl bg-[#b7004d] hover:bg-[#92003d] text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                {isSavingProduct && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Save Price</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </DashboardLayout>
  );
}
