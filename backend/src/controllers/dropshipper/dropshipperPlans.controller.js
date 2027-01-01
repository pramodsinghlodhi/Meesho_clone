import { promises as dnsPromises } from 'node:dns';
import Razorpay from 'razorpay';
import prisma from '../../config/prisma.js';
import { paymentGateway } from '../payment.controller.js';
import {
  normalizeSlug,
  computeWithdrawalCommission,
  computeQuotaSummary,
  verifyRazorpaySignature,
  round2,
} from '../../utils/dropshipperMonetization.util.js';
import {
  encryptSecret,
  decryptSecret,
  sanitizeGatewayForClient,
  sanitizeGatewayForPublic,
  isSafeHttpOrUploadUrl,
  normalizeCustomDomain,
} from '../../utils/shopGatewayCrypto.util.js';
import { authenticateRequestToken } from '../../utils/tokenVerifier.util.js';

const VALID_DOMAIN_TYPES = new Set(['SUBDOMAIN', 'CUSTOM_DOMAIN']);
const VALID_GATEWAY_PROVIDERS = new Set(['PLATFORM', 'RAZORPAY', 'UPI']);
const VALID_DELIVERY_MODES = new Set(['PLATFORM_DELIVER', 'SELF_DELIVER']);
const VALID_PAYMENT_METHODS = new Set(['COD', 'UPI', 'CARD', 'NETBANKING', 'WALLET']);
const DEFAULT_PLATFORM_SHIPPING_FEE = 60;
const DNS_LOOKUP_TIMEOUT_MS = 4000;

function formatShopForOwner(shop) {
  if (!shop) return null;
  return {
    ...shop,
    paymentGatewayConfig: sanitizeGatewayForClient(shop.paymentGatewayConfig),
  };
}

function buildPaymentGatewayConfig(incomingConfig, existingConfig = null) {
  if (!incomingConfig || typeof incomingConfig !== 'object' || Array.isArray(incomingConfig)) {
    return { error: 'paymentGatewayConfig must be an object' };
  }

  const prev = existingConfig && typeof existingConfig === 'object' ? existingConfig : {};
  const providerRaw =
    incomingConfig.provider !== undefined
      ? String(incomingConfig.provider).trim().toUpperCase()
      : String(prev.provider || 'PLATFORM').toUpperCase();

  if (!VALID_GATEWAY_PROVIDERS.has(providerRaw)) {
    return { error: 'paymentGatewayConfig.provider must be PLATFORM, RAZORPAY, or UPI' };
  }

  const keyId =
    incomingConfig.keyId !== undefined
      ? typeof incomingConfig.keyId === 'string'
        ? incomingConfig.keyId.trim()
        : ''
      : prev.keyId || '';

  const upiId =
    incomingConfig.upiId !== undefined
      ? typeof incomingConfig.upiId === 'string'
        ? incomingConfig.upiId.trim()
        : ''
      : prev.upiId || '';

  const isActive =
    incomingConfig.isActive !== undefined ? Boolean(incomingConfig.isActive) : Boolean(prev.isActive);

  let keySecretEncrypted = prev.keySecretEncrypted || null;
  if (typeof incomingConfig.keySecret === 'string') {
    const trimmedSecret = incomingConfig.keySecret.trim();
    if (trimmedSecret && !trimmedSecret.startsWith('••••')) {
      keySecretEncrypted = encryptSecret(trimmedSecret);
    }
  }

  return {
    value: {
      provider: providerRaw,
      keyId,
      keySecretEncrypted,
      upiId,
      isActive,
    },
  };
}

function validatePlanDomainSelection(plan, rawDomainType) {
  const domainTypeSelected =
    rawDomainType !== undefined && rawDomainType !== null && String(rawDomainType).trim() !== ''
      ? String(rawDomainType).trim().toUpperCase()
      : 'SUBDOMAIN';

  if (!VALID_DOMAIN_TYPES.has(domainTypeSelected)) {
    return {
      errorStatus: 400,
      errorBody: { success: false, message: 'domainTypeSelected must be SUBDOMAIN or CUSTOM_DOMAIN' },
    };
  }

  if (domainTypeSelected === 'SUBDOMAIN' && plan.allowSubdomain === false) {
    return {
      errorStatus: 403,
      errorBody: {
        success: false,
        code: 'SUBDOMAIN_NOT_IN_PLAN',
        message: 'Selected plan does not include Subdomain support.',
      },
    };
  }

  if (domainTypeSelected === 'CUSTOM_DOMAIN' && !plan.allowCustomDomain) {
    return {
      errorStatus: 403,
      errorBody: {
        success: false,
        code: 'CUSTOM_DOMAIN_NOT_IN_PLAN',
        message: 'Selected plan does not include Custom Domain support.',
      },
    };
  }

  const domainFee =
    domainTypeSelected === 'CUSTOM_DOMAIN' ? round2(Number(plan.customDomainExtraFee || 0)) : 0;

  return { domainTypeSelected, domainFee };
}

class HttpMonetizationError extends Error {
  constructor(statusCode, payload) {
    super(payload?.message || 'Request failed');
    this.name = 'HttpMonetizationError';
    this.statusCode = statusCode;
    this.payload = payload;
  }
}

function getAuthenticatedUserId(req) {
  return req.user?.id || req.user?.uid || req.user?.userId || null;
}

function getRazorpayKeyConfig() {
  const keyId = typeof process.env.RAZORPAY_KEY_ID === 'string' ? process.env.RAZORPAY_KEY_ID.trim() : '';
  const keySecret = typeof process.env.RAZORPAY_KEY_SECRET === 'string' ? process.env.RAZORPAY_KEY_SECRET.trim() : '';
  const isConfigured = Boolean(
    keyId &&
      keySecret &&
      keyId !== 'your_razorpay_key_id' &&
      keySecret !== 'your_razorpay_key_secret'
  );
  return { keyId, keySecret, isConfigured };
}

async function getGlobalCommissionPct(client = prisma) {
  const config = await client.platformSettingsConfig.findUnique({ where: { id: 'default' } });
  const raw = Number(config?.dropshipperWithdrawalCommissionPct ?? 5);
  return Number.isFinite(raw) ? raw : 5;
}

async function getActiveSubscriptionForUser(client, userId, now = new Date()) {
  return client.dropshipperSubscription.findFirst({
    where: {
      userId,
      status: 'ACTIVE',
      endAt: { gt: now },
    },
    include: {
      topUps: true,
      plan: true,
    },
    orderBy: { endAt: 'desc' },
  });
}

function handlePrismaUniqueConflict(error, res, message, code = 'DUPLICATE_CONFLICT') {
  if (error?.code === 'P2002') {
    return res.status(409).json({
      success: false,
      code,
      message,
    });
  }
  return null;
}

function validateShopAssetUrls(fields) {
  for (const [field, val] of Object.entries(fields)) {
    if (val !== undefined && !isSafeHttpOrUploadUrl(val)) {
      return `${field} must be a valid http(s) URL or /uploads/ path`;
    }
  }
  return null;
}

function assertCustomDomainPlanEntitlement(activeSubscription) {
  if (!activeSubscription) {
    return {
      statusCode: 402,
      body: {
        success: false,
        error: 'ACTIVE_PLAN_REQUIRED',
        code: 'ACTIVE_PLAN_REQUIRED',
        message: 'Please purchase a plan to publish your website live.',
      },
    };
  }

  if (!activeSubscription.plan?.allowCustomDomain) {
    return {
      statusCode: 403,
      body: {
        success: false,
        error: 'CUSTOM_DOMAIN_NOT_IN_PLAN',
        code: 'CUSTOM_DOMAIN_NOT_IN_PLAN',
        message: 'Your current plan does not include Custom Domain support. Upgrade or switch to Subdomain.',
      },
    };
  }

  const hasPaidCustomDomain =
    activeSubscription.domainTypeSelected === 'CUSTOM_DOMAIN' ||
    Number(activeSubscription.plan?.customDomainExtraFee || 0) === 0;
  if (!hasPaidCustomDomain) {
    return {
      statusCode: 403,
      body: {
        success: false,
        error: 'CUSTOM_DOMAIN_FEE_REQUIRED',
        code: 'CUSTOM_DOMAIN_FEE_REQUIRED',
        message: 'Please select Custom Domain during plan checkout to pay the custom domain fee.',
      },
    };
  }

  return null;
}

async function fetchAndVerifyRazorpayOrder(
  rzp,
  { razorpayOrderId, expectedAmountPaise, expectedCurrency = 'INR', expectedNotes = {} }
) {
  if (!rzp || typeof rzp.orders?.fetch !== 'function') {
    throw new HttpMonetizationError(400, {
      success: false,
      code: 'RAZORPAY_NOT_CONFIGURED',
      message: 'Razorpay payment keys must be configured to verify payment.',
    });
  }

  let rzpOrder;
  try {
    rzpOrder = await rzp.orders.fetch(razorpayOrderId);
  } catch (err) {
    throw new HttpMonetizationError(400, {
      success: false,
      code: 'PAYMENT_VERIFICATION_FAILED',
      message: `Failed to verify Razorpay order: ${err?.error?.description || err?.message || 'Gateway error'}`,
    });
  }

  if (!rzpOrder) {
    throw new HttpMonetizationError(400, {
      success: false,
      code: 'PAYMENT_ORDER_NOT_FOUND',
      message: 'Razorpay order record not found.',
    });
  }

  if (String(rzpOrder.status || '').toLowerCase() !== 'paid') {
    throw new HttpMonetizationError(400, {
      success: false,
      code: 'PAYMENT_NOT_CAPTURED',
      message: `Razorpay order is not paid (status: ${rzpOrder.status || 'unknown'}).`,
    });
  }

  if (
    expectedCurrency &&
    rzpOrder.currency &&
    String(rzpOrder.currency).toUpperCase() !== expectedCurrency
  ) {
    throw new HttpMonetizationError(400, {
      success: false,
      code: 'INVALID_PAYMENT_CURRENCY',
      message: `Unsupported Razorpay currency: ${rzpOrder.currency}`,
    });
  }

  if (Number(rzpOrder.amount) !== expectedAmountPaise) {
    throw new HttpMonetizationError(400, {
      success: false,
      code: 'PAYMENT_AMOUNT_MISMATCH',
      message: 'Razorpay order amount does not match expected total.',
    });
  }

  for (const [noteKey, expectedVal] of Object.entries(expectedNotes)) {
    if (expectedVal !== undefined && expectedVal !== null) {
      if (String(rzpOrder.notes?.[noteKey] ?? '') !== String(expectedVal)) {
        throw new HttpMonetizationError(400, {
          success: false,
          code: 'PAYMENT_ORDER_MISMATCH',
          message: `Razorpay order ${noteKey} mismatch.`,
        });
      }
    }
  }

  return rzpOrder;
}

// ============================================================================
// 1. ACTIVE PLANS & TOP-UP PACKS CATALOG
// ============================================================================

export const listActivePlansAndTopUps = async (req, res) => {
  try {
    const [plans, topUps, globalCommissionPct] = await Promise.all([
      prisma.dropshipperPlan.findMany({
        where: { isActive: true },
        orderBy: [{ displayOrder: 'asc' }, { price: 'asc' }],
      }),
      prisma.dropshipperTopUpPack.findMany({
        where: { isActive: true },
        orderBy: [{ displayOrder: 'asc' }, { price: 'asc' }],
      }),
      getGlobalCommissionPct(),
    ]);

    return res.status(200).json({
      success: true,
      plans,
      topUps,
      globalCommissionPct,
    });
  } catch (error) {
    console.error('Error listing active dropshipper plans:', error);
    return res.status(500).json({ success: false, message: 'Failed to load plans catalog', error: error.message });
  }
};

// ============================================================================
// 2. PLAN CHECKOUT & ACTIVATION
// ============================================================================

export const createPlanOrder = async (req, res) => {
  try {
    const userId = getAuthenticatedUserId(req);
    if (!userId) return res.status(401).json({ success: false, message: 'Unauthorized' });

    const { planId, domainTypeSelected: rawDomainType } = req.body || {};
    if (!planId || typeof planId !== 'string') {
      return res.status(400).json({ success: false, message: 'planId is required' });
    }

    const plan = await prisma.dropshipperPlan.findUnique({ where: { id: planId.trim() } });
    if (!plan || !plan.isActive) {
      return res.status(404).json({ success: false, message: 'Selected plan is unavailable' });
    }

    const domainCheck = validatePlanDomainSelection(plan, rawDomainType);
    if (domainCheck.errorBody) {
      return res.status(domainCheck.errorStatus).json(domainCheck.errorBody);
    }
    const { domainTypeSelected, domainFee } = domainCheck;
    const totalAmount = round2(Number(plan.price) + domainFee);

    // Free plan: direct activation without Razorpay
    if (totalAmount === 0) {
      const now = new Date();
      const endAt = new Date(now.getTime() + plan.durationDays * 24 * 60 * 60 * 1000);
      const paymentRef = `FREE_${userId.slice(0, 12)}_${Date.now()}`;

      const shop = await prisma.dropshipperShop.findUnique({ where: { userId } });

      const subscription = await prisma.dropshipperSubscription.create({
        data: {
          userId,
          shopId: shop?.id || null,
          planId: plan.id,
          status: 'ACTIVE',
          planNameSnapshot: plan.name,
          amountPaid: 0,
          maxProductsSnapshot: plan.maxProducts,
          commissionPctSnapshot: plan.withdrawalCommissionPct,
          domainTypeSelected,
          domainFeePaid: 0,
          startAt: now,
          endAt,
          paymentRef,
        },
        include: { topUps: true, plan: true },
      });

      return res.status(200).json({
        success: true,
        isFreeActivation: true,
        message: `${plan.name} plan activated successfully!`,
        subscription,
      });
    }

    const rzp = paymentGateway.getRazorpayClient();
    const { keyId, isConfigured } = getRazorpayKeyConfig();
    if (!rzp || !isConfigured) {
      return res.status(400).json({
        success: false,
        code: 'RAZORPAY_NOT_CONFIGURED',
        message: 'Razorpay payment keys (RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET) must be configured to purchase paid plans.',
      });
    }

    const amountPaise = Math.round(totalAmount * 100);
    const receipt = `dplan_${plan.id.slice(0, 8)}_${Date.now()}`;
    const order = await rzp.orders.create({
      amount: amountPaise,
      currency: 'INR',
      receipt,
      notes: {
        purpose: 'DROPSHIPPER_PLAN',
        planId: plan.id,
        userId,
        domainTypeSelected,
        domainFee: String(domainFee),
      },
    });

    return res.status(200).json({
      success: true,
      isFreeActivation: false,
      keyId,
      orderId: order.id,
      amount: order.amount,
      amountInr: totalAmount,
      domainTypeSelected,
      domainFee,
      currency: order.currency,
      plan: {
        id: plan.id,
        name: plan.name,
        price: plan.price,
        billingCycle: plan.billingCycle,
        durationDays: plan.durationDays,
        maxProducts: plan.maxProducts,
        withdrawalCommissionPct: plan.withdrawalCommissionPct,
        allowSubdomain: plan.allowSubdomain,
        allowCustomDomain: plan.allowCustomDomain,
        customDomainExtraFee: plan.customDomainExtraFee,
      },
    });
  } catch (error) {
    console.error('Error creating dropshipper plan order:', error);
    return res.status(500).json({ success: false, message: 'Failed to create plan order', error: error.message });
  }
};

export const verifyAndActivatePlan = async (req, res) => {
  try {
    const userId = getAuthenticatedUserId(req);
    if (!userId) return res.status(401).json({ success: false, message: 'Unauthorized' });

    const { planId, razorpayOrderId, razorpayPaymentId, razorpaySignature, domainTypeSelected: rawDomainType } =
      req.body || {};
    if (!planId || !razorpayOrderId || !razorpayPaymentId || !razorpaySignature) {
      return res.status(400).json({
        success: false,
        message: 'planId, razorpayOrderId, razorpayPaymentId, and razorpaySignature are required',
      });
    }

    const { keySecret, isConfigured } = getRazorpayKeyConfig();
    if (!isConfigured) {
      return res.status(400).json({
        success: false,
        code: 'RAZORPAY_NOT_CONFIGURED',
        message: 'Razorpay payment keys must be configured to verify paid plan orders.',
      });
    }

    const isValid = verifyRazorpaySignature({
      orderId: razorpayOrderId,
      paymentId: razorpayPaymentId,
      signature: razorpaySignature,
      keySecret,
    });
    if (!isValid) {
      return res.status(400).json({ success: false, code: 'INVALID_SIGNATURE', message: 'Invalid Razorpay payment signature' });
    }

    const plan = await prisma.dropshipperPlan.findUnique({ where: { id: String(planId).trim() } });
    if (!plan || !plan.isActive) {
      return res.status(404).json({ success: false, message: 'Selected plan not found or inactive' });
    }

    const domainCheck = validatePlanDomainSelection(plan, rawDomainType);
    if (domainCheck.errorBody) {
      return res.status(domainCheck.errorStatus).json(domainCheck.errorBody);
    }
    const { domainTypeSelected, domainFee } = domainCheck;
    const totalAmount = round2(Number(plan.price) + domainFee);
    const cleanPaymentId = String(razorpayPaymentId).trim();
    const cleanOrderId = String(razorpayOrderId).trim();

    // Check replay explicitly before Gateway fetch & insert (unique constraint also guards race)
    const duplicate = await prisma.dropshipperSubscription.findFirst({
      where: {
        OR: [{ paymentRef: cleanPaymentId }, { razorpayOrderId: cleanOrderId }],
      },
    });
    if (duplicate) {
      return res.status(409).json({
        success: false,
        code: 'PAYMENT_ALREADY_USED',
        message: 'This payment reference has already been used to activate a subscription.',
      });
    }

    const rzp = paymentGateway.getRazorpayClient();
    await fetchAndVerifyRazorpayOrder(rzp, {
      razorpayOrderId: cleanOrderId,
      expectedAmountPaise: Math.round(totalAmount * 100),
      expectedNotes: {
        purpose: 'DROPSHIPPER_PLAN',
        userId,
        planId: plan.id,
        domainTypeSelected,
      },
    });

    const now = new Date();
    const endAt = new Date(now.getTime() + plan.durationDays * 24 * 60 * 60 * 1000);

    const subscription = await prisma.$transaction(
      async (tx) => {
        const txDuplicate = await tx.dropshipperSubscription.findFirst({
          where: {
            OR: [{ paymentRef: cleanPaymentId }, { razorpayOrderId: cleanOrderId }],
          },
        });
        if (txDuplicate) {
          throw new HttpMonetizationError(409, {
            success: false,
            code: 'PAYMENT_ALREADY_USED',
            message: 'This payment reference has already been used to activate a subscription.',
          });
        }

        const shop = await tx.dropshipperShop.findUnique({ where: { userId } });

        return tx.dropshipperSubscription.create({
          data: {
            userId,
            shopId: shop?.id || null,
            planId: plan.id,
            status: 'ACTIVE',
            planNameSnapshot: plan.name,
            amountPaid: totalAmount,
            maxProductsSnapshot: plan.maxProducts,
            commissionPctSnapshot: plan.withdrawalCommissionPct,
            domainTypeSelected,
            domainFeePaid: domainFee,
            startAt: now,
            endAt,
            paymentRef: cleanPaymentId,
            razorpayOrderId: cleanOrderId,
          },
          include: { topUps: true, plan: true },
        });
      },
      { isolationLevel: 'Serializable' }
    );

    return res.status(200).json({
      success: true,
      message: `${plan.name} plan activated successfully!`,
      subscription,
    });
  } catch (error) {
    if (error instanceof HttpMonetizationError) {
      return res.status(error.statusCode).json(error.payload);
    }
    const conflict = handlePrismaUniqueConflict(
      error,
      res,
      'This payment reference has already been used to activate a subscription.'
    );
    if (conflict) return conflict;
    console.error('Error verifying dropshipper plan payment:', error);
    return res.status(500).json({ success: false, message: 'Failed to activate plan', error: error.message });
  }
};

// ============================================================================
// 3. TOP-UP PACK CHECKOUT & ACTIVATION
// ============================================================================

export const createTopUpOrder = async (req, res) => {
  try {
    const userId = getAuthenticatedUserId(req);
    if (!userId) return res.status(401).json({ success: false, message: 'Unauthorized' });

    const rawPackId = req.body?.topUpPackId || req.body?.packId;
    const topUpPackId = typeof rawPackId === 'string' ? rawPackId.trim() : '';
    if (!topUpPackId) {
      return res.status(400).json({ success: false, message: 'topUpPackId is required' });
    }

    const activeSub = await getActiveSubscriptionForUser(prisma, userId);
    if (!activeSub) {
      return res.status(403).json({
        success: false,
        code: 'PLAN_REQUIRED',
        message: 'An active, non-expired subscription is required before buying product quota top-ups.',
      });
    }

    const pack = await prisma.dropshipperTopUpPack.findUnique({ where: { id: topUpPackId.trim() } });
    if (!pack || !pack.isActive) {
      return res.status(404).json({ success: false, message: 'Selected top-up pack is unavailable' });
    }

    if (Number(pack.price) === 0) {
      const paymentRef = `FREE_TOPUP_${userId.slice(0, 10)}_${Date.now()}`;
      const purchase = await prisma.dropshipperTopUpPurchase.create({
        data: {
          subscriptionId: activeSub.id,
          topUpPackId: pack.id,
          userId,
          extraProductsSnapshot: pack.extraProducts,
          amountPaid: 0,
          paymentRef,
        },
      });
      return res.status(200).json({
        success: true,
        isFreeActivation: true,
        message: `+${pack.extraProducts} product slots added!`,
        purchase,
      });
    }

    const rzp = paymentGateway.getRazorpayClient();
    const { keyId, isConfigured } = getRazorpayKeyConfig();
    if (!rzp || !isConfigured) {
      return res.status(400).json({
        success: false,
        code: 'RAZORPAY_NOT_CONFIGURED',
        message: 'Razorpay payment keys (RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET) must be configured to purchase top-up packs.',
      });
    }

    const order = await rzp.orders.create({
      amount: Math.round(Number(pack.price) * 100),
      currency: 'INR',
      receipt: `dtop_${pack.id.slice(0, 8)}_${Date.now()}`,
      notes: {
        purpose: 'DROPSHIPPER_TOPUP',
        topUpPackId: pack.id,
        subscriptionId: activeSub.id,
        userId,
      },
    });

    return res.status(200).json({
      success: true,
      isFreeActivation: false,
      keyId,
      orderId: order.id,
      amount: order.amount,
      amountInr: pack.price,
      currency: order.currency,
      pack: {
        id: pack.id,
        name: pack.name,
        extraProducts: pack.extraProducts,
        price: pack.price,
      },
    });
  } catch (error) {
    console.error('Error creating top-up order:', error);
    return res.status(500).json({ success: false, message: 'Failed to create top-up order', error: error.message });
  }
};

export const verifyAndActivateTopUp = async (req, res) => {
  try {
    const userId = getAuthenticatedUserId(req);
    if (!userId) return res.status(401).json({ success: false, message: 'Unauthorized' });

    const { razorpayOrderId, razorpayPaymentId, razorpaySignature } = req.body || {};
    const topUpPackId = req.body?.topUpPackId || req.body?.packId;
    if (!topUpPackId || !razorpayOrderId || !razorpayPaymentId || !razorpaySignature) {
      return res.status(400).json({
        success: false,
        message: 'topUpPackId, razorpayOrderId, razorpayPaymentId, and razorpaySignature are required',
      });
    }

    const { keySecret, isConfigured } = getRazorpayKeyConfig();
    if (!isConfigured) {
      return res.status(400).json({
        success: false,
        code: 'RAZORPAY_NOT_CONFIGURED',
        message: 'Razorpay payment keys must be configured to verify top-up payments.',
      });
    }

    const isValid = verifyRazorpaySignature({
      orderId: razorpayOrderId,
      paymentId: razorpayPaymentId,
      signature: razorpaySignature,
      keySecret,
    });
    if (!isValid) {
      return res.status(400).json({ success: false, code: 'INVALID_SIGNATURE', message: 'Invalid Razorpay payment signature' });
    }

    const activeSub = await getActiveSubscriptionForUser(prisma, userId);
    if (!activeSub) {
      return res.status(403).json({
        success: false,
        code: 'PLAN_EXPIRED',
        message: 'An active, non-expired subscription is required to apply this top-up pack.',
      });
    }

    const pack = await prisma.dropshipperTopUpPack.findUnique({ where: { id: String(topUpPackId).trim() } });
    if (!pack || !pack.isActive) {
      return res.status(404).json({ success: false, message: 'Top-up pack not found or inactive' });
    }

    const cleanPaymentId = String(razorpayPaymentId).trim();
    const cleanOrderId = String(razorpayOrderId).trim();

    const duplicate = await prisma.dropshipperTopUpPurchase.findFirst({
      where: {
        OR: [{ paymentRef: cleanPaymentId }, { razorpayOrderId: cleanOrderId }],
      },
    });
    if (duplicate) {
      return res.status(409).json({
        success: false,
        code: 'PAYMENT_ALREADY_USED',
        message: 'This payment reference has already been used.',
      });
    }

    const rzp = paymentGateway.getRazorpayClient();
    await fetchAndVerifyRazorpayOrder(rzp, {
      razorpayOrderId: cleanOrderId,
      expectedAmountPaise: Math.round(Number(pack.price) * 100),
      expectedNotes: {
        purpose: 'DROPSHIPPER_TOPUP',
        userId,
        topUpPackId: pack.id,
      },
    });

    const purchase = await prisma.$transaction(
      async (tx) => {
        const txDuplicate = await tx.dropshipperTopUpPurchase.findFirst({
          where: {
            OR: [{ paymentRef: cleanPaymentId }, { razorpayOrderId: cleanOrderId }],
          },
        });
        if (txDuplicate) {
          throw new HttpMonetizationError(409, {
            success: false,
            code: 'PAYMENT_ALREADY_USED',
            message: 'This payment reference has already been used.',
          });
        }

        return tx.dropshipperTopUpPurchase.create({
          data: {
            subscriptionId: activeSub.id,
            topUpPackId: pack.id,
            userId,
            extraProductsSnapshot: pack.extraProducts,
            amountPaid: round2(pack.price),
            paymentRef: cleanPaymentId,
            razorpayOrderId: cleanOrderId,
          },
        });
      },
      { isolationLevel: 'Serializable' }
    );

    return res.status(200).json({
      success: true,
      message: `+${pack.extraProducts} product slots added to your active plan!`,
      purchase,
    });
  } catch (error) {
    if (error instanceof HttpMonetizationError) {
      return res.status(error.statusCode).json(error.payload);
    }
    const conflict = handlePrismaUniqueConflict(
      error,
      res,
      'This payment reference has already been used.'
    );
    if (conflict) return conflict;
    console.error('Error verifying top-up payment:', error);
    return res.status(500).json({ success: false, message: 'Failed to activate top-up pack', error: error.message });
  }
};

// ============================================================================
// 4. HOSTED SHOP PROFILE
// ============================================================================

export const getMyShop = async (req, res) => {
  try {
    const userId = getAuthenticatedUserId(req);
    if (!userId) return res.status(401).json({ success: false, message: 'Unauthorized' });

    const now = new Date();
    const [shop, activeSubscription, latestSubscription, globalDefaultPct] = await Promise.all([
      prisma.dropshipperShop.findUnique({ where: { userId } }),
      getActiveSubscriptionForUser(prisma, userId, now),
      prisma.dropshipperSubscription.findFirst({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        include: { topUps: true, plan: true },
      }),
      getGlobalCommissionPct(),
    ]);

    const usedCount = shop
      ? await prisma.dropshipperShopProduct.count({ where: { shopId: shop.id } })
      : 0;

    const quota = computeQuotaSummary({
      activeSubscription: activeSubscription || latestSubscription,
      topUps: (activeSubscription || latestSubscription)?.topUps || [],
      usedCount,
      now,
    });

    const commission = computeWithdrawalCommission({
      grossAmount: 100,
      activeSubscription,
      globalDefaultPct,
      now,
    });

    return res.status(200).json({
      success: true,
      shop: formatShopForOwner(shop),
      activeSubscription,
      latestSubscription,
      quota,
      commissionPct: commission.commissionPct,
      commissionSource: commission.source,
      globalDefaultPct,
    });
  } catch (error) {
    console.error('Error loading dropshipper shop:', error);
    return res.status(500).json({ success: false, message: 'Failed to load shop profile', error: error.message });
  }
};

export const createMyShop = async (req, res) => {
  try {
    const userId = getAuthenticatedUserId(req);
    if (!userId) return res.status(401).json({ success: false, message: 'Unauthorized' });

    const existingShop = await prisma.dropshipperShop.findUnique({ where: { userId } });
    if (existingShop) {
      return res.status(409).json({
        success: false,
        code: 'SHOP_EXISTS',
        message: 'You already have a hosted shop. Use update instead.',
      });
    }

    const {
      shopName,
      slug: rawSlug,
      description,
      logoUrl,
      faviconUrl,
      bannerUrl,
      domainType: rawDomainType = 'SUBDOMAIN',
      customDomain: rawCustomDomain,
      privacyPolicy,
      termsConditions,
      logisticsPolicy,
      paymentGatewayConfig: rawGatewayConfig,
    } = req.body || {};

    const cleanName = typeof shopName === 'string' ? shopName.trim() : '';
    if (!cleanName) {
      return res.status(400).json({ success: false, message: 'shopName is required' });
    }

    const assetUrlError = validateShopAssetUrls({ logoUrl, faviconUrl, bannerUrl });
    if (assetUrlError) {
      return res.status(400).json({ success: false, message: assetUrlError });
    }

    const slug = normalizeSlug(rawSlug || cleanName);
    if (!slug || slug.length < 3) {
      return res.status(400).json({
        success: false,
        message: 'Shop URL slug must contain at least 3 alphanumeric characters.',
      });
    }

    const slugTaken = await prisma.dropshipperShop.findUnique({ where: { slug } });
    if (slugTaken) {
      return res.status(409).json({
        success: false,
        code: 'SLUG_TAKEN',
        message: `The shop URL "/shop/${slug}" is already taken. Please pick another slug.`,
      });
    }

    const domainType = String(rawDomainType || 'SUBDOMAIN').trim().toUpperCase();
    if (!VALID_DOMAIN_TYPES.has(domainType)) {
      return res.status(400).json({ success: false, message: 'domainType must be SUBDOMAIN or CUSTOM_DOMAIN' });
    }

    let customDomain = null;
    let domainVerificationStatus = 'NONE';
    if (domainType === 'CUSTOM_DOMAIN') {
      customDomain = normalizeCustomDomain(rawCustomDomain);
      if (!customDomain) {
        return res.status(400).json({
          success: false,
          message: 'Please enter a valid custom domain (e.g. shop.yourbrand.com).',
        });
      }
      const domainTaken = await prisma.dropshipperShop.findFirst({ where: { customDomain } });
      if (domainTaken) {
        return res.status(409).json({
          success: false,
          code: 'CUSTOM_DOMAIN_TAKEN',
          message: `The custom domain "${customDomain}" is already connected to another shop.`,
        });
      }
      domainVerificationStatus = 'PENDING_DNS';
    }

    let paymentGatewayConfig = null;
    if (rawGatewayConfig !== undefined && rawGatewayConfig !== null) {
      const built = buildPaymentGatewayConfig(rawGatewayConfig, null);
      if (built.error) {
        return res.status(400).json({ success: false, message: built.error });
      }
      paymentGatewayConfig = built.value;
    }

    const activeSub = await getActiveSubscriptionForUser(prisma, userId);

    const shop = await prisma.$transaction(async (tx) => {
      const created = await tx.dropshipperShop.create({
        data: {
          userId,
          shopName: cleanName,
          slug,
          description: typeof description === 'string' && description.trim() ? description.trim() : null,
          logoUrl: typeof logoUrl === 'string' && logoUrl.trim() ? logoUrl.trim() : null,
          faviconUrl: typeof faviconUrl === 'string' && faviconUrl.trim() ? faviconUrl.trim() : null,
          bannerUrl: typeof bannerUrl === 'string' && bannerUrl.trim() ? bannerUrl.trim() : null,
          status: 'DRAFT',
          domainType,
          customDomain,
          domainVerificationStatus,
          privacyPolicy: typeof privacyPolicy === 'string' && privacyPolicy.trim() ? privacyPolicy.trim() : null,
          termsConditions: typeof termsConditions === 'string' && termsConditions.trim() ? termsConditions.trim() : null,
          logisticsPolicy: typeof logisticsPolicy === 'string' && logisticsPolicy.trim() ? logisticsPolicy.trim() : null,
          paymentGatewayConfig,
        },
      });

      if (activeSub) {
        await tx.dropshipperSubscription.update({
          where: { id: activeSub.id },
          data: { shopId: created.id },
        });
      }

      return created;
    });

    return res.status(201).json({
      success: true,
      message: 'Draft website created! Customize your store and click Go Live when ready.',
      shop: formatShopForOwner(shop),
    });
  } catch (error) {
    const conflict = handlePrismaUniqueConflict(error, res, 'That shop slug, domain, or profile already exists.');
    if (conflict) return conflict;
    console.error('Error creating dropshipper shop:', error);
    return res.status(500).json({ success: false, message: 'Failed to create hosted shop', error: error.message });
  }
};

export const updateMyShop = async (req, res) => {
  try {
    const userId = getAuthenticatedUserId(req);
    if (!userId) return res.status(401).json({ success: false, message: 'Unauthorized' });

    const shop = await prisma.dropshipperShop.findUnique({ where: { userId } });
    if (!shop) {
      return res.status(404).json({ success: false, message: 'Hosted shop not found. Create one first.' });
    }

    const data = {};
    const body = req.body || {};

    if (body.shopName !== undefined) {
      const cleanName = typeof body.shopName === 'string' ? body.shopName.trim() : '';
      if (!cleanName) return res.status(400).json({ success: false, message: 'shopName cannot be empty' });
      data.shopName = cleanName;
    }

    if (body.slug !== undefined) {
      const nextSlug = normalizeSlug(body.slug);
      if (!nextSlug || nextSlug.length < 3) {
        return res.status(400).json({
          success: false,
          message: 'Shop URL slug must contain at least 3 alphanumeric characters.',
        });
      }
      if (nextSlug !== shop.slug) {
        const slugTaken = await prisma.dropshipperShop.findFirst({
          where: { slug: nextSlug, id: { not: shop.id } },
        });
        if (slugTaken) {
          return res.status(409).json({
            success: false,
            code: 'SLUG_TAKEN',
            message: `The shop URL "/shop/${nextSlug}" is already taken.`,
          });
        }
        data.slug = nextSlug;
      }
    }

    if (body.description !== undefined) {
      data.description = typeof body.description === 'string' && body.description.trim() ? body.description.trim() : null;
    }

    const assetUrlError = validateShopAssetUrls({
      logoUrl: body.logoUrl,
      faviconUrl: body.faviconUrl,
      bannerUrl: body.bannerUrl,
    });
    if (assetUrlError) {
      return res.status(400).json({ success: false, message: assetUrlError });
    }

    if (body.logoUrl !== undefined) {
      data.logoUrl = typeof body.logoUrl === 'string' && body.logoUrl.trim() ? body.logoUrl.trim() : null;
    }

    if (body.faviconUrl !== undefined) {
      data.faviconUrl = typeof body.faviconUrl === 'string' && body.faviconUrl.trim() ? body.faviconUrl.trim() : null;
    }

    if (body.bannerUrl !== undefined) {
      data.bannerUrl = typeof body.bannerUrl === 'string' && body.bannerUrl.trim() ? body.bannerUrl.trim() : null;
    }

    if (body.privacyPolicy !== undefined) {
      data.privacyPolicy = typeof body.privacyPolicy === 'string' && body.privacyPolicy.trim() ? body.privacyPolicy.trim() : null;
    }

    if (body.termsConditions !== undefined) {
      data.termsConditions =
        typeof body.termsConditions === 'string' && body.termsConditions.trim() ? body.termsConditions.trim() : null;
    }

    if (body.logisticsPolicy !== undefined) {
      data.logisticsPolicy =
        typeof body.logisticsPolicy === 'string' && body.logisticsPolicy.trim() ? body.logisticsPolicy.trim() : null;
    }

    if (body.domainType !== undefined) {
      const nextDomainType = String(body.domainType).trim().toUpperCase();
      if (!VALID_DOMAIN_TYPES.has(nextDomainType)) {
        return res.status(400).json({ success: false, message: 'domainType must be SUBDOMAIN or CUSTOM_DOMAIN' });
      }
      data.domainType = nextDomainType;
    }

    const effectiveDomainType = data.domainType || shop.domainType;
    if (effectiveDomainType === 'CUSTOM_DOMAIN') {
      const rawHost = body.customDomain !== undefined ? body.customDomain : shop.customDomain;
      const normalized = normalizeCustomDomain(rawHost);
      if (!normalized) {
        return res.status(400).json({
          success: false,
          message: 'Please enter a valid custom domain (e.g. shop.yourbrand.com).',
        });
      }
      if (normalized !== shop.customDomain) {
        const domainTaken = await prisma.dropshipperShop.findFirst({
          where: { customDomain: normalized, id: { not: shop.id } },
        });
        if (domainTaken) {
          return res.status(409).json({
            success: false,
            code: 'CUSTOM_DOMAIN_TAKEN',
            message: `The custom domain "${normalized}" is already connected to another shop.`,
          });
        }
        data.customDomain = normalized;
        data.domainVerificationStatus = 'PENDING_DNS';
      }
    } else if (body.customDomain !== undefined) {
      if (!body.customDomain || (typeof body.customDomain === 'string' && !body.customDomain.trim())) {
        data.customDomain = null;
        data.domainVerificationStatus = 'NONE';
      } else {
        const normalized = normalizeCustomDomain(body.customDomain);
        if (!normalized) {
          return res.status(400).json({ success: false, message: 'Invalid custom domain format.' });
        }
        const domainTaken = await prisma.dropshipperShop.findFirst({
          where: { customDomain: normalized, id: { not: shop.id } },
        });
        if (domainTaken) {
          return res.status(409).json({
            success: false,
            code: 'CUSTOM_DOMAIN_TAKEN',
            message: `The custom domain "${normalized}" is already connected to another shop.`,
          });
        }
        data.customDomain = normalized;
      }
    }

    if (body.paymentGatewayConfig !== undefined && body.paymentGatewayConfig !== null) {
      const built = buildPaymentGatewayConfig(body.paymentGatewayConfig, shop.paymentGatewayConfig);
      if (built.error) {
        return res.status(400).json({ success: false, message: built.error });
      }
      data.paymentGatewayConfig = built.value;
    }

    let nextStatus = null;
    if (body.status !== undefined) {
      if (shop.status === 'SUSPENDED') {
        return res.status(403).json({ success: false, message: 'Suspended shops can only be reactivated by an Admin.' });
      }
      nextStatus = String(body.status).toUpperCase();
      if (nextStatus !== 'ACTIVE' && nextStatus !== 'PAUSED' && nextStatus !== 'DRAFT') {
        return res.status(400).json({ success: false, message: 'status must be DRAFT, ACTIVE, or PAUSED' });
      }
      if (nextStatus === 'ACTIVE' && shop.status !== 'ACTIVE') {
        return res.status(400).json({
          success: false,
          error: 'USE_GO_LIVE',
          code: 'USE_GO_LIVE',
          message: 'Use POST /api/v1/dropshipper/shop/go-live to publish your shop live.',
        });
      }
      data.status = nextStatus;
    }

    if (effectiveDomainType === 'CUSTOM_DOMAIN' && (shop.status === 'ACTIVE' || nextStatus === 'ACTIVE')) {
      const activeSubscription = await getActiveSubscriptionForUser(prisma, userId);
      const entitlementError = assertCustomDomainPlanEntitlement(activeSubscription);
      if (entitlementError) {
        return res.status(entitlementError.statusCode).json(entitlementError.body);
      }
    }

    const updated = await prisma.dropshipperShop.update({
      where: { id: shop.id },
      data,
    });

    return res.status(200).json({
      success: true,
      message: 'Shop updated successfully',
      shop: formatShopForOwner(updated),
    });
  } catch (error) {
    const conflict = handlePrismaUniqueConflict(error, res, 'That shop slug or custom domain is already taken.');
    if (conflict) return conflict;
    console.error('Error updating dropshipper shop:', error);
    return res.status(500).json({ success: false, message: 'Failed to update shop', error: error.message });
  }
};

export const goLiveShop = async (req, res) => {
  try {
    const userId = getAuthenticatedUserId(req);
    if (!userId) return res.status(401).json({ success: false, message: 'Unauthorized' });

    const shop = await prisma.dropshipperShop.findUnique({ where: { userId } });
    if (!shop) {
      return res.status(404).json({
        success: false,
        code: 'SHOP_NOT_FOUND',
        message: 'Hosted shop not found. Create your draft shop first.',
      });
    }

    if (shop.status === 'SUSPENDED') {
      return res.status(403).json({
        success: false,
        message: 'Suspended shops can only be reactivated by an Admin.',
      });
    }

    const now = new Date();
    const activeSubscription = await getActiveSubscriptionForUser(prisma, userId, now);
    if (!activeSubscription) {
      return res.status(402).json({
        success: false,
        error: 'ACTIVE_PLAN_REQUIRED',
        code: 'ACTIVE_PLAN_REQUIRED',
        message: 'Please purchase a plan to publish your website live.',
      });
    }

    if (shop.domainType === 'SUBDOMAIN' && activeSubscription.plan?.allowSubdomain === false) {
      return res.status(403).json({
        success: false,
        error: 'SUBDOMAIN_NOT_IN_PLAN',
        code: 'SUBDOMAIN_NOT_IN_PLAN',
        message: 'Your current plan does not include Subdomain support.',
      });
    }

    if (shop.domainType === 'CUSTOM_DOMAIN') {
      const entitlementError = assertCustomDomainPlanEntitlement(activeSubscription);
      if (entitlementError) {
        return res.status(entitlementError.statusCode).json(entitlementError.body);
      }
    }

    const usedCount = await prisma.dropshipperShopProduct.count({ where: { shopId: shop.id } });
    const quota = computeQuotaSummary({
      activeSubscription,
      topUps: activeSubscription.topUps || [],
      usedCount,
      now,
    });

    if (usedCount > quota.totalQuota) {
      return res.status(403).json({
        success: false,
        error: 'QUOTA_EXCEEDED',
        code: 'QUOTA_EXCEEDED',
        message: `Your draft shop has ${usedCount} products, which exceeds your plan limit of ${quota.totalQuota}. Remove products or buy a top-up pack to go live.`,
        used: usedCount,
        quota: quota.totalQuota,
      });
    }

    const updatedShop = await prisma.$transaction(async (tx) => {
      const updated = await tx.dropshipperShop.update({
        where: { id: shop.id },
        data: { status: 'ACTIVE' },
      });

      if (activeSubscription.shopId !== shop.id) {
        await tx.dropshipperSubscription.update({
          where: { id: activeSubscription.id },
          data: { shopId: shop.id },
        });
      }

      return updated;
    });

    return res.status(200).json({
      success: true,
      message: 'Congratulations! Your website is now LIVE!',
      shop: formatShopForOwner(updatedShop),
      subscriptionId: activeSubscription.id,
      quota,
    });
  } catch (error) {
    console.error('Error publishing dropshipper shop live:', error);
    return res.status(500).json({ success: false, message: 'Failed to publish shop live', error: error.message });
  }
};

export const verifyCustomDomainDns = async (req, res) => {
  try {
    const userId = getAuthenticatedUserId(req);
    if (!userId) return res.status(401).json({ success: false, message: 'Unauthorized' });

    const shop = await prisma.dropshipperShop.findUnique({ where: { userId } });
    if (!shop) {
      return res.status(404).json({ success: false, message: 'Hosted shop not found.' });
    }

    const rawDomain = req.body?.customDomain !== undefined ? req.body.customDomain : shop.customDomain;
    const domain = normalizeCustomDomain(rawDomain);
    if (!domain) {
      return res.status(400).json({
        success: false,
        message: 'Please configure a valid custom domain before verifying DNS.',
      });
    }

    if (domain !== shop.customDomain) {
      const domainTaken = await prisma.dropshipperShop.findFirst({
        where: { customDomain: domain, id: { not: shop.id } },
      });
      if (domainTaken) {
        return res.status(409).json({
          success: false,
          code: 'CUSTOM_DOMAIN_TAKEN',
          message: `The custom domain "${domain}" is already connected to another shop.`,
        });
      }
    }

    const safeDnsRace = (promise) => {
      let timer;
      const timeoutPromise = new Promise((resolve) => {
        timer = setTimeout(() => resolve([]), DNS_LOOKUP_TIMEOUT_MS);
      });
      return Promise.race([promise.catch(() => []), timeoutPromise]).finally(() => {
        clearTimeout(timer);
      });
    };

    const [cnameRecords, txtRecords] = await Promise.all([
      safeDnsRace(dnsPromises.resolveCname(domain)),
      safeDnsRace(dnsPromises.resolveTxt(`_mshoppy-verify.${domain}`)),
    ]);

    const cnameMatched = Array.isArray(cnameRecords)
      ? cnameRecords.some((target) => {
          const t = String(target || '').trim().toLowerCase();
          return t === 'shops.mshoppy.in' || t === 'shops.mshoppy.in.';
        })
      : false;

    const expectedTxtValue = `mshoppy-verify=${shop.slug}`;
    const txtMatched = Array.isArray(txtRecords)
      ? txtRecords.some((chunks) => {
          const flat = (Array.isArray(chunks) ? chunks.join('') : String(chunks || '')).trim();
          return flat === expectedTxtValue;
        })
      : false;

    const verified = Boolean(txtMatched);
    const domainVerificationStatus = verified ? 'VERIFIED' : 'PENDING_DNS';

    const updated = await prisma.dropshipperShop.update({
      where: { id: shop.id },
      data: {
        customDomain: domain,
        domainVerificationStatus,
      },
    });

    if (verified) {
      return res.status(200).json({
        success: true,
        verified: true,
        domainVerificationStatus: 'VERIFIED',
        domain,
        cnameMatched: Boolean(cnameMatched),
        txtMatched: true,
        routingReady: Boolean(cnameMatched),
        shop: formatShopForOwner(updated),
        ...(!cnameMatched
          ? {
              instructions: {
                cnameHost: domain,
                cnameTarget: 'shops.mshoppy.in',
                txtHost: `_mshoppy-verify.${domain}`,
                txtValue: `mshoppy-verify=${shop.slug}`,
              },
            }
          : {}),
      });
    }

    return res.status(200).json({
      success: true,
      verified: false,
      domainVerificationStatus: 'PENDING_DNS',
      domain,
      cnameMatched: Boolean(cnameMatched),
      txtMatched: false,
      routingReady: Boolean(cnameMatched),
      shop: formatShopForOwner(updated),
      instructions: {
        cnameHost: domain,
        cnameTarget: 'shops.mshoppy.in',
        txtHost: `_mshoppy-verify.${domain}`,
        txtValue: `mshoppy-verify=${shop.slug}`,
      },
    });
  } catch (error) {
    console.error('Error verifying custom domain DNS:', error);
    return res.status(500).json({ success: false, message: 'Failed to verify custom domain DNS', error: error.message });
  }
};

// ============================================================================
// 5. SHOP PRODUCTS (WITH ATOMIC QUOTA ENFORCEMENT)
// ============================================================================

export const listShopProducts = async (req, res) => {
  try {
    const userId = getAuthenticatedUserId(req);
    if (!userId) return res.status(401).json({ success: false, message: 'Unauthorized' });

    const shop = await prisma.dropshipperShop.findUnique({ where: { userId } });
    if (!shop) {
      return res.status(200).json({ success: true, products: [], quota: computeQuotaSummary({}) });
    }

    const now = new Date();
    const [activeSub, items] = await Promise.all([
      getActiveSubscriptionForUser(prisma, userId, now),
      prisma.dropshipperShopProduct.findMany({
        where: { shopId: shop.id },
        orderBy: { createdAt: 'desc' },
        include: {
          product: {
            select: {
              id: true,
              title: true,
              price: true,
              originalPrice: true,
              images: true,
              category: true,
              stock: true,
              isActive: true,
            },
          },
        },
      }),
    ]);

    const products = items.map((item) => ({
      ...item,
      wholesalePrice: Number(item.product?.price || 0),
      margin: round2(Number(item.sellingPrice || 0) - Number(item.product?.price || 0)),
    }));

    const quota = computeQuotaSummary({
      activeSubscription: activeSub,
      topUps: activeSub?.topUps || [],
      usedCount: items.length,
      now,
    });

    return res.status(200).json({ success: true, products, quota });
  } catch (error) {
    console.error('Error listing shop products:', error);
    return res.status(500).json({ success: false, message: 'Failed to load shop products', error: error.message });
  }
};

export const addShopProduct = async (req, res) => {
  try {
    const userId = getAuthenticatedUserId(req);
    if (!userId) return res.status(401).json({ success: false, message: 'Unauthorized' });

    const { productId, sellingPrice, isActive = true, deliveryMode: rawDeliveryMode = 'PLATFORM_DELIVER' } =
      req.body || {};
    if (!productId || typeof productId !== 'string') {
      return res.status(400).json({ success: false, message: 'productId is required' });
    }

    const deliveryMode = String(rawDeliveryMode || 'PLATFORM_DELIVER').trim().toUpperCase();
    if (!VALID_DELIVERY_MODES.has(deliveryMode)) {
      return res.status(400).json({
        success: false,
        message: 'deliveryMode must be PLATFORM_DELIVER or SELF_DELIVER',
      });
    }

    const parsedSellingPrice = Number(sellingPrice);
    if (!Number.isFinite(parsedSellingPrice) || parsedSellingPrice <= 0) {
      return res.status(400).json({ success: false, message: 'sellingPrice must be a positive number' });
    }

    const result = await prisma.$transaction(
      async (tx) => {
        const shop = await tx.dropshipperShop.findUnique({ where: { userId } });
        if (!shop) {
          throw new HttpMonetizationError(404, {
            success: false,
            code: 'SHOP_NOT_FOUND',
            message: 'Please create your hosted shop before adding products.',
          });
        }

        if (shop.status === 'SUSPENDED') {
          throw new HttpMonetizationError(403, {
            success: false,
            code: 'SHOP_SUSPENDED',
            message: 'Your hosted shop is suspended. Contact an Admin before modifying products.',
          });
        }

        const now = new Date();
        const activeSub = await getActiveSubscriptionForUser(tx, userId, now);
        const isLiveShop = shop.status === 'ACTIVE';
        if (isLiveShop && !activeSub) {
          throw new HttpMonetizationError(403, {
            success: false,
            code: 'PLAN_EXPIRED',
            message: 'Your subscription plan is inactive or expired. Please renew to add products to a live shop.',
          });
        }

        const product = await tx.product.findUnique({
          where: { id: productId.trim() },
          select: { id: true, title: true, price: true, isActive: true, images: true, category: true, stock: true },
        });
        if (!product || product.isActive === false) {
          throw new HttpMonetizationError(404, {
            success: false,
            message: 'Wholesale catalog product not found or inactive.',
          });
        }

        if (parsedSellingPrice < Number(product.price)) {
          throw new HttpMonetizationError(400, {
            success: false,
            code: 'PRICE_BELOW_WHOLESALE',
            message: `Selling price (₹${parsedSellingPrice}) must be at least the wholesale price (₹${product.price}).`,
          });
        }

        const usedCount = await tx.dropshipperShopProduct.count({ where: { shopId: shop.id } });
        const quota = computeQuotaSummary({
          activeSubscription: activeSub,
          topUps: activeSub?.topUps || [],
          usedCount,
          now,
        });

        if (isLiveShop && usedCount >= quota.totalQuota) {
          throw new HttpMonetizationError(403, {
            success: false,
            code: 'QUOTA_EXCEEDED',
            message: `Product quota reached (${usedCount}/${quota.totalQuota}). Buy a top-up pack or upgrade your plan to add more products.`,
            used: usedCount,
            quota: quota.totalQuota,
          });
        }

        const created = await tx.dropshipperShopProduct.create({
          data: {
            shopId: shop.id,
            productId: product.id,
            sellingPrice: round2(parsedSellingPrice),
            deliveryMode,
            isActive: Boolean(isActive),
          },
          include: {
            product: {
              select: {
                id: true,
                title: true,
                price: true,
                originalPrice: true,
                images: true,
                category: true,
                stock: true,
              },
            },
          },
        });

        return {
          item: created,
          quota: { ...quota, used: usedCount + 1, remaining: Math.max(0, quota.totalQuota - (usedCount + 1)) },
        };
      },
      { isolationLevel: 'Serializable' }
    );

    return res.status(201).json({
      success: true,
      message: 'Product added to your hosted shop!',
      data: result.item,
      quota: result.quota,
    });
  } catch (error) {
    if (error instanceof HttpMonetizationError) {
      return res.status(error.statusCode).json(error.payload);
    }
    const conflict = handlePrismaUniqueConflict(
      error,
      res,
      'This product is already listed in your hosted shop.'
    );
    if (conflict) return conflict;
    console.error('Error adding shop product:', error);
    return res.status(500).json({ success: false, message: 'Failed to add product to shop', error: error.message });
  }
};

export const updateShopProduct = async (req, res) => {
  try {
    const userId = getAuthenticatedUserId(req);
    if (!userId) return res.status(401).json({ success: false, message: 'Unauthorized' });

    const { id } = req.params;
    const existing = await prisma.dropshipperShopProduct.findUnique({
      where: { id },
      include: { shop: true, product: { select: { price: true } } },
    });

    if (!existing || existing.shop?.userId !== userId) {
      return res.status(404).json({ success: false, message: 'Shop product listing not found' });
    }
    if (existing.shop.status === 'SUSPENDED') {
      return res.status(403).json({
        success: false,
        code: 'SHOP_SUSPENDED',
        message: 'Your hosted shop is suspended. Contact an Admin before modifying products.',
      });
    }

    const data = {};
    const body = req.body || {};

    if (body.sellingPrice !== undefined) {
      const parsedPrice = Number(body.sellingPrice);
      if (!Number.isFinite(parsedPrice) || parsedPrice < Number(existing.product?.price || 0)) {
        return res.status(400).json({
          success: false,
          code: 'PRICE_BELOW_WHOLESALE',
          message: `Selling price must be at least the wholesale price (₹${existing.product?.price || 0}).`,
        });
      }
      data.sellingPrice = round2(parsedPrice);
    }

    if (body.deliveryMode !== undefined) {
      const nextMode = String(body.deliveryMode).trim().toUpperCase();
      if (!VALID_DELIVERY_MODES.has(nextMode)) {
        return res.status(400).json({
          success: false,
          message: 'deliveryMode must be PLATFORM_DELIVER or SELF_DELIVER',
        });
      }
      data.deliveryMode = nextMode;
    }

    if (body.isActive !== undefined) {
      data.isActive = Boolean(body.isActive);
    }

    const updated = await prisma.dropshipperShopProduct.update({
      where: { id },
      data,
      include: {
        product: {
          select: { id: true, title: true, price: true, originalPrice: true, images: true, category: true, stock: true },
        },
      },
    });

    return res.status(200).json({
      success: true,
      message: 'Shop product updated successfully',
      data: updated,
    });
  } catch (error) {
    console.error('Error updating shop product:', error);
    return res.status(500).json({ success: false, message: 'Failed to update shop product', error: error.message });
  }
};

export const deleteShopProduct = async (req, res) => {
  try {
    const userId = getAuthenticatedUserId(req);
    if (!userId) return res.status(401).json({ success: false, message: 'Unauthorized' });

    const { id } = req.params;
    const existing = await prisma.dropshipperShopProduct.findUnique({
      where: { id },
      include: { shop: true },
    });

    if (!existing || existing.shop?.userId !== userId) {
      return res.status(404).json({ success: false, message: 'Shop product listing not found' });
    }
    if (existing.shop.status === 'SUSPENDED') {
      return res.status(403).json({
        success: false,
        code: 'SHOP_SUSPENDED',
        message: 'Your hosted shop is suspended. Contact an Admin before modifying products.',
      });
    }

    await prisma.dropshipperShopProduct.delete({ where: { id } });

    return res.status(200).json({
      success: true,
      message: 'Product removed from shop. Quota slot is now free.',
    });
  } catch (error) {
    console.error('Error deleting shop product:', error);
    return res.status(500).json({ success: false, message: 'Failed to remove shop product', error: error.message });
  }
};

// ============================================================================
// 6. PUBLIC STOREFRONT (UNAUTHENTICATED)
// ============================================================================

const PUBLIC_SHOP_SELECT = {
  id: true,
  userId: true,
  shopName: true,
  slug: true,
  description: true,
  logoUrl: true,
  faviconUrl: true,
  bannerUrl: true,
  status: true,
  domainType: true,
  customDomain: true,
  privacyPolicy: true,
  termsConditions: true,
  logisticsPolicy: true,
  paymentGatewayConfig: true,
};

async function isRequestShopOwner(req, shopUserId) {
  if (!req.headers?.authorization) return false;
  try {
    const verified = await authenticateRequestToken(req);
    if (!verified) return false;
    if (verified.uid === shopUserId || verified.cleanUid === shopUserId) {
      return true;
    }
    if (verified.email && (verified.authSource === 'jwt' || verified.claims?.email_verified === true)) {
      const profile = await prisma.profile.findFirst({
        where: { id: shopUserId },
        select: { email: true },
      });
      if (profile?.email && profile.email.toLowerCase() === verified.email.toLowerCase()) {
        return true;
      }
    }
    return false;
  } catch {
    return false;
  }
}

async function buildPublicShopResponse(shop, { isOwnerPreview = false } = {}) {
  const activeSub = await getActiveSubscriptionForUser(prisma, shop.userId);
  const isLive = shop.status === 'ACTIVE' && Boolean(activeSub);

  if (!isLive && !isOwnerPreview) {
    return {
      statusCode: 403,
      body: {
        success: false,
        code: 'SHOP_UNAVAILABLE',
        message: 'Store Temporarily Unavailable',
        shop: {
          shopName: shop.shopName,
          slug: shop.slug,
          logoUrl: shop.logoUrl,
          faviconUrl: shop.faviconUrl,
        },
      },
    };
  }

  const listings = await prisma.dropshipperShopProduct.findMany({
    where: { shopId: shop.id, isActive: true },
    orderBy: { createdAt: 'desc' },
    include: {
      product: {
        select: {
          id: true,
          title: true,
          description: true,
          images: true,
          category: true,
          stock: true,
          isActive: true,
          originalPrice: true,
          rating: true,
          reviewsCount: true,
        },
      },
    },
  });

  const products = listings
    .filter((l) => l.product && l.product.isActive !== false)
    .map((l) => ({
      listingId: l.id,
      productId: l.product.id,
      title: l.product.title,
      description: l.product.description,
      images: l.product.images,
      category: l.product.category,
      stock: l.product.stock,
      price: l.sellingPrice,
      originalPrice:
        l.product.originalPrice && l.product.originalPrice > l.sellingPrice ? l.product.originalPrice : null,
      deliveryMode: l.deliveryMode || 'PLATFORM_DELIVER',
      rating: l.product.rating,
      reviewsCount: l.product.reviewsCount,
    }));

  return {
    statusCode: 200,
    body: {
      success: true,
      isPreview: !isLive && isOwnerPreview,
      shop: {
        id: shop.id,
        shopName: shop.shopName,
        slug: shop.slug,
        description: shop.description,
        logoUrl: shop.logoUrl,
        faviconUrl: shop.faviconUrl,
        bannerUrl: shop.bannerUrl,
        status: shop.status,
        domainType: shop.domainType,
        customDomain: shop.customDomain,
        privacyPolicy: shop.privacyPolicy,
        termsConditions: shop.termsConditions,
        logisticsPolicy: shop.logisticsPolicy,
        paymentMode: sanitizeGatewayForPublic(shop.paymentGatewayConfig),
      },
      products,
    },
  };
}

export const getPublicShopBySlug = async (req, res) => {
  try {
    const slug = normalizeSlug(req.params.slug || '');
    if (!slug) {
      return res.status(404).json({ success: false, code: 'SHOP_NOT_FOUND', message: 'Shop not found' });
    }

    const shop = await prisma.dropshipperShop.findUnique({
      where: { slug },
      select: PUBLIC_SHOP_SELECT,
    });

    if (!shop) {
      return res.status(404).json({ success: false, code: 'SHOP_NOT_FOUND', message: 'Hosted shop not found' });
    }

    const wantPreview = req.query?.preview === '1' || req.query?.preview === 'true';
    const isOwnerPreview = wantPreview ? await isRequestShopOwner(req, shop.userId) : false;

    const result = await buildPublicShopResponse(shop, { isOwnerPreview });
    return res.status(result.statusCode).json(result.body);
  } catch (error) {
    console.error('Error loading public shop storefront:', error);
    return res.status(500).json({ success: false, message: 'Failed to load storefront', error: error.message });
  }
};

export const getPublicShopByDomain = async (req, res) => {
  try {
    const rawHost = req.query?.host || req.headers['x-forwarded-host'] || req.headers.host || '';
    const domain = normalizeCustomDomain(String(rawHost));
    if (!domain) {
      return res.status(400).json({ success: false, message: 'A valid custom domain host is required' });
    }

    const shop = await prisma.dropshipperShop.findFirst({
      where: {
        customDomain: domain,
        domainType: 'CUSTOM_DOMAIN',
        domainVerificationStatus: 'VERIFIED',
        status: 'ACTIVE',
      },
      select: PUBLIC_SHOP_SELECT,
    });

    if (!shop) {
      return res.status(404).json({
        success: false,
        code: 'SHOP_NOT_FOUND',
        message: 'No hosted shop is connected to this domain',
      });
    }

    const result = await buildPublicShopResponse(shop, { isOwnerPreview: false });
    return res.status(result.statusCode).json(result.body);
  } catch (error) {
    console.error('Error loading public shop by domain:', error);
    return res.status(500).json({ success: false, message: 'Failed to load storefront by domain', error: error.message });
  }
};

export const createPublicShopPaymentOrder = async (req, res) => {
  try {
    const slug = normalizeSlug(req.params.slug || '');
    if (!slug) {
      return res.status(404).json({ success: false, code: 'SHOP_NOT_FOUND', message: 'Shop not found' });
    }

    const shop = await prisma.dropshipperShop.findUnique({
      where: { slug },
      select: PUBLIC_SHOP_SELECT,
    });

    if (!shop) {
      return res.status(404).json({ success: false, code: 'SHOP_NOT_FOUND', message: 'Hosted shop not found' });
    }

    const activeSub = await getActiveSubscriptionForUser(prisma, shop.userId);
    if (shop.status !== 'ACTIVE' || !activeSub) {
      return res.status(403).json({
        success: false,
        code: 'SHOP_UNAVAILABLE',
        message: 'Store Temporarily Unavailable',
      });
    }

    const gw = shop.paymentGatewayConfig && typeof shop.paymentGatewayConfig === 'object' ? shop.paymentGatewayConfig : null;
    const decryptedSecret = gw?.keySecretEncrypted ? decryptSecret(gw.keySecretEncrypted) : null;
    if (!gw || !gw.isActive || gw.provider !== 'RAZORPAY' || !gw.keyId || !decryptedSecret) {
      return res.status(400).json({
        success: false,
        code: 'RAZORPAY_NOT_CONFIGURED',
        message: 'Merchant Razorpay payment gateway is not configured for this store.',
      });
    }

    const { items } = req.body || {};
    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ success: false, message: 'At least one item is required to create payment order' });
    }

    const listings = await prisma.dropshipperShopProduct.findMany({
      where: { shopId: shop.id, isActive: true },
      include: {
        product: {
          select: { id: true, title: true, price: true, stock: true, isActive: true },
        },
      },
    });

    const listingById = new Map(listings.map((l) => [l.id, l]));
    const listingByProductId = new Map(listings.map((l) => [l.productId, l]));

    let totalSellingAmount = 0;
    for (const rawItem of items) {
      const qty = Number(rawItem?.quantity ?? 1);
      if (!Number.isInteger(qty) || qty < 1) {
        return res.status(400).json({ success: false, message: 'Each item quantity must be an integer >= 1' });
      }

      const listing =
        (rawItem?.listingId && listingById.get(String(rawItem.listingId))) ||
        (rawItem?.productId && listingByProductId.get(String(rawItem.productId)));

      if (!listing || !listing.product || listing.product.isActive === false) {
        return res.status(404).json({
          success: false,
          message: 'One or more requested products are not available in this store',
        });
      }

      if (Number(listing.product.stock) < qty) {
        return res.status(409).json({
          success: false,
          code: 'INSUFFICIENT_STOCK',
          message: `Insufficient stock for "${listing.product.title}".`,
        });
      }

      totalSellingAmount = round2(totalSellingAmount + Number(listing.sellingPrice || 0) * qty);
    }

    const amountPaise = Math.round(totalSellingAmount * 100);
    const rzp = new Razorpay({ key_id: gw.keyId, key_secret: decryptedSecret });
    const order = await rzp.orders.create({
      amount: amountPaise,
      currency: 'INR',
      receipt: `pshop_${shop.id.slice(0, 8)}_${Date.now()}`,
      notes: {
        purpose: 'PUBLIC_SHOP_ORDER',
        shopId: shop.id,
        shopSlug: shop.slug,
        expectedAmountPaise: String(amountPaise),
      },
    });

    return res.status(200).json({
      success: true,
      keyId: gw.keyId,
      orderId: order.id,
      amount: order.amount,
      amountInr: totalSellingAmount,
      currency: order.currency,
    });
  } catch (error) {
    console.error('Error creating public shop payment order:', error);
    return res.status(500).json({ success: false, message: 'Failed to create payment order', error: error.message });
  }
};

export const checkoutPublicShopOrder = async (req, res) => {
  try {
    const slug = normalizeSlug(req.params.slug || '');
    if (!slug) {
      return res.status(404).json({ success: false, code: 'SHOP_NOT_FOUND', message: 'Shop not found' });
    }

    const shop = await prisma.dropshipperShop.findUnique({
      where: { slug },
      select: PUBLIC_SHOP_SELECT,
    });

    if (!shop) {
      return res.status(404).json({ success: false, code: 'SHOP_NOT_FOUND', message: 'Hosted shop not found' });
    }

    const activeSub = await getActiveSubscriptionForUser(prisma, shop.userId);
    if (shop.status !== 'ACTIVE' || !activeSub) {
      return res.status(403).json({
        success: false,
        code: 'SHOP_UNAVAILABLE',
        message: 'Store Temporarily Unavailable',
      });
    }

    const {
      items,
      shippingAddress,
      paymentMethod: rawPaymentMethod,
      paymentReference,
      razorpayOrderId,
      razorpayPaymentId,
      razorpaySignature,
    } = req.body || {};

    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ success: false, message: 'At least one item is required for checkout' });
    }

    if (!shippingAddress || typeof shippingAddress !== 'object' || Array.isArray(shippingAddress)) {
      return res.status(400).json({ success: false, message: 'shippingAddress object is required' });
    }

    const gw = shop.paymentGatewayConfig && typeof shop.paymentGatewayConfig === 'object' ? shop.paymentGatewayConfig : null;
    const isMerchantGatewayActive = Boolean(
      gw && gw.isActive && (gw.provider === 'RAZORPAY' || gw.provider === 'UPI')
    );

    const defaultPaymentMethod = isMerchantGatewayActive && gw.provider === 'RAZORPAY' ? 'UPI' : 'COD';
    const paymentMethod = rawPaymentMethod
      ? String(rawPaymentMethod).trim().toUpperCase()
      : defaultPaymentMethod;
    if (!VALID_PAYMENT_METHODS.has(paymentMethod)) {
      return res.status(400).json({
        success: false,
        message: 'paymentMethod must be COD, UPI, CARD, NETBANKING, or WALLET',
      });
    }

    if (paymentMethod !== 'COD' && !(isMerchantGatewayActive && gw.provider === 'RAZORPAY')) {
      return res.status(400).json({
        success: false,
        code: 'ONLINE_PAYMENT_UNAVAILABLE',
        message: 'Online payment is unavailable for this store. Please use Cash on Delivery (COD).',
      });
    }

    let paymentStatus = 'PENDING';
    let shouldDebitWallet = false;
    let verifiedPaymentRef = paymentReference ? String(paymentReference).trim() : null;
    let cleanRazorpayOrderId = null;
    let cleanRazorpayPaymentId = null;
    let merchantRzpClient = null;

    if (paymentMethod !== 'COD') {
      if (!razorpayOrderId || !razorpayPaymentId || !razorpaySignature) {
        return res.status(400).json({
          success: false,
          code: 'PAYMENT_VERIFICATION_REQUIRED',
          message: 'razorpayOrderId, razorpayPaymentId, and razorpaySignature are required for Razorpay checkout',
        });
      }

      const decryptedSecret = gw.keySecretEncrypted ? decryptSecret(gw.keySecretEncrypted) : null;
      if (!gw.keyId || !decryptedSecret) {
        return res.status(400).json({
          success: false,
          code: 'RAZORPAY_NOT_CONFIGURED',
          message: 'Merchant Razorpay secret key is not configured.',
        });
      }

      cleanRazorpayOrderId = String(razorpayOrderId).trim();
      cleanRazorpayPaymentId = String(razorpayPaymentId).trim();

      const isValidSig = verifyRazorpaySignature({
        orderId: cleanRazorpayOrderId,
        paymentId: cleanRazorpayPaymentId,
        signature: String(razorpaySignature).trim(),
        keySecret: decryptedSecret,
      });

      if (!isValidSig) {
        return res.status(400).json({
          success: false,
          code: 'INVALID_SIGNATURE',
          message: 'Invalid Razorpay payment signature',
        });
      }

      merchantRzpClient = new Razorpay({ key_id: gw.keyId, key_secret: decryptedSecret });
      paymentStatus = 'PAID';
      shouldDebitWallet = true;
      verifiedPaymentRef = cleanRazorpayPaymentId;
    }

    const listings = await prisma.dropshipperShopProduct.findMany({
      where: { shopId: shop.id, isActive: true },
      include: {
        product: {
          select: { id: true, title: true, price: true, stock: true, isActive: true },
        },
      },
    });

    const listingById = new Map(listings.map((l) => [l.id, l]));
    const listingByProductId = new Map(listings.map((l) => [l.productId, l]));

    const resolvedItems = [];
    let totalSellingAmount = 0;
    let totalWholesaleCost = 0;
    let hasPlatformDelivery = false;

    for (const rawItem of items) {
      const qty = Number(rawItem?.quantity ?? 1);
      if (!Number.isInteger(qty) || qty < 1) {
        return res.status(400).json({ success: false, message: 'Each item quantity must be an integer >= 1' });
      }

      const listing =
        (rawItem?.listingId && listingById.get(String(rawItem.listingId))) ||
        (rawItem?.productId && listingByProductId.get(String(rawItem.productId)));

      if (!listing || !listing.product || listing.product.isActive === false) {
        return res.status(404).json({
          success: false,
          message: 'One or more requested products are not available in this store',
        });
      }

      if (Number(listing.product.stock) < qty) {
        return res.status(409).json({
          success: false,
          code: 'INSUFFICIENT_STOCK',
          message: `Insufficient stock for "${listing.product.title}".`,
        });
      }

      const unitWholesale = Number(listing.product.price || 0);
      const unitSelling = Number(listing.sellingPrice || 0);
      const deliveryMode = listing.deliveryMode || 'PLATFORM_DELIVER';
      if (deliveryMode === 'PLATFORM_DELIVER') {
        hasPlatformDelivery = true;
      }

      totalSellingAmount = round2(totalSellingAmount + unitSelling * qty);
      totalWholesaleCost = round2(totalWholesaleCost + unitWholesale * qty);

      resolvedItems.push({
        productId: listing.product.id,
        quantity: qty,
        price: round2(unitSelling),
        supplierCostSnapshot: round2(unitWholesale),
        marginAmountSnapshot: round2((unitSelling - unitWholesale) * qty),
        size: rawItem?.size ? String(rawItem.size) : null,
        deliveryMode,
      });
    }

    if (shouldDebitWallet) {
      await fetchAndVerifyRazorpayOrder(merchantRzpClient, {
        razorpayOrderId: cleanRazorpayOrderId,
        expectedAmountPaise: Math.round(totalSellingAmount * 100),
        expectedNotes: { shopId: shop.id },
      });
    }

    const shippingFee = hasPlatformDelivery ? DEFAULT_PLATFORM_SHIPPING_FEE : 0;
    const requiredReserve = round2(totalWholesaleCost + shippingFee);
    const externalOrderKey = cleanRazorpayPaymentId ? `pshop_rzp:${cleanRazorpayPaymentId}` : null;

    const orderResult = await prisma.$transaction(
      async (tx) => {
        if (cleanRazorpayPaymentId) {
          const duplicateOrder = await tx.order.findFirst({
            where: {
              OR: [
                { externalOrderKey },
                { shippingAddress: { path: ['paymentReference'], equals: cleanRazorpayPaymentId } },
                { shippingAddress: { path: ['razorpayPaymentId'], equals: cleanRazorpayPaymentId } },
                { shippingAddress: { path: ['razorpayOrderId'], equals: cleanRazorpayOrderId } },
              ],
            },
            select: { id: true },
          });
          if (duplicateOrder) {
            throw new HttpMonetizationError(409, {
              success: false,
              code: 'DUPLICATE_PAYMENT',
              message: 'This Razorpay payment has already been used for an order.',
            });
          }
        }

        let debitedWallet = null;

        if (shouldDebitWallet && requiredReserve > 0) {
          const debited = await tx.wallet.updateMany({
            where: {
              userId: shop.userId,
              balance: { gte: requiredReserve },
            },
            data: {
              balance: { decrement: requiredReserve },
            },
          });

          if (debited.count === 0) {
            throw new HttpMonetizationError(402, {
              success: false,
              error: 'INSUFFICIENT_MERCHANT_WALLET',
              code: 'INSUFFICIENT_MERCHANT_WALLET',
              message:
                'Store owner wallet has insufficient reserve balance to cover wholesale & shipping settlement.',
              requiredReserve,
            });
          }

          debitedWallet = await tx.wallet.findUnique({ where: { userId: shop.userId } });
        }

        for (const item of resolvedItems) {
          const stockUpdate = await tx.product.updateMany({
            where: { id: item.productId, stock: { gte: item.quantity } },
            data: { stock: { decrement: item.quantity } },
          });
          if (stockUpdate.count === 0) {
            throw new HttpMonetizationError(409, {
              success: false,
              code: 'INSUFFICIENT_STOCK',
              message: 'Product stock changed during checkout. Please retry.',
            });
          }
        }

        const order = await tx.order.create({
          data: {
            userId: shop.userId,
            ...(externalOrderKey ? { externalOrderKey } : {}),
            totalAmount: round2(totalSellingAmount),
            shippingAddress: {
              ...shippingAddress,
              shopId: shop.id,
              shopSlug: shop.slug,
              isPublicShopOrder: true,
              paymentGatewayProvider: isMerchantGatewayActive ? gw.provider : 'PLATFORM',
              paymentReference: verifiedPaymentRef,
              ...(cleanRazorpayOrderId ? { razorpayOrderId: cleanRazorpayOrderId } : {}),
              ...(cleanRazorpayPaymentId ? { razorpayPaymentId: cleanRazorpayPaymentId } : {}),
              wholesaleCost: totalWholesaleCost,
              shippingFee,
              requiredReserve,
            },
            paymentMethod,
            paymentStatus,
            orderStatus: 'ORDERED',
            items: {
              create: resolvedItems.map((item) => ({
                productId: item.productId,
                quantity: item.quantity,
                price: item.price,
                supplierCostSnapshot: item.supplierCostSnapshot,
                marginAmountSnapshot: item.marginAmountSnapshot,
                catalogStockDeducted: true,
                size: item.size,
                itemStatus: 'ORDERED',
              })),
            },
          },
          include: { items: true },
        });

        if (shouldDebitWallet && debitedWallet && requiredReserve > 0) {
          await tx.walletTransaction.create({
            data: {
              walletId: debitedWallet.id,
              orderId: order.id,
              amount: requiredReserve,
              type: 'debit',
              description: `Public shop order reserve (${gw.provider}) #${order.id.slice(-6).toUpperCase()}`,
            },
          });
        }

        return order;
      },
      { isolationLevel: 'Serializable' }
    );

    return res.status(201).json({
      success: true,
      message: 'Order placed successfully!',
      order: orderResult,
      breakdown: {
        totalSellingAmount,
        wholesaleCost: totalWholesaleCost,
        shippingFee,
        requiredReserve,
        merchantGatewayUsed: shouldDebitWallet,
        gatewayProvider: isMerchantGatewayActive ? gw.provider : 'PLATFORM',
      },
    });
  } catch (error) {
    if (error instanceof HttpMonetizationError) {
      return res.status(error.statusCode).json(error.payload);
    }
    const conflict = handlePrismaUniqueConflict(
      error,
      res,
      'This Razorpay payment has already been used for an order.',
      'DUPLICATE_PAYMENT'
    );
    if (conflict) return conflict;
    console.error('Error processing public shop checkout:', error);
    return res.status(500).json({ success: false, message: 'Failed to place storefront order', error: error.message });
  }
};

// ============================================================================
// 7. WITHDRAWAL COMMISSION PREVIEW
// ============================================================================

export const getWithdrawalCommissionPreview = async (req, res) => {
  try {
    const userId = getAuthenticatedUserId(req);
    if (!userId) return res.status(401).json({ success: false, message: 'Unauthorized' });

    const amount = Number(req.query.amount ?? 0);
    if (!Number.isFinite(amount) || amount < 0) {
      return res.status(400).json({ success: false, message: 'amount must be a valid non-negative number' });
    }

    const now = new Date();
    const [activeSubscription, globalDefaultPct] = await Promise.all([
      getActiveSubscriptionForUser(prisma, userId, now),
      getGlobalCommissionPct(),
    ]);

    const breakdown = computeWithdrawalCommission({
      grossAmount: amount,
      activeSubscription,
      globalDefaultPct,
      now,
    });

    return res.status(200).json({
      success: true,
      ...breakdown,
    });
  } catch (error) {
    console.error('Error computing withdrawal commission preview:', error);
    return res.status(500).json({ success: false, message: 'Failed to compute commission preview', error: error.message });
  }
};
