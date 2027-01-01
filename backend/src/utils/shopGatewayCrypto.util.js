import crypto from 'crypto';

const ALGORITHM = 'aes-256-gcm';
const IV_BYTES = 12;
const AUTH_TAG_BYTES = 16;
const HEX_RE = /^[0-9a-f]+$/i;
const IPV4_RE = /^\d+\.\d+\.\d+\.\d+$/;
const HOSTNAME_RE = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/;

function deriveKey() {
  const envKey = process.env.GATEWAY_ENCRYPTION_KEY?.trim() || process.env.JWT_SECRET?.trim();
  if (process.env.NODE_ENV === 'production' && !envKey) {
    throw new Error('GATEWAY_ENCRYPTION_KEY or JWT_SECRET must be set in production');
  }
  const rawKey = String(envKey || 'meesho_dev_fallback_key');
  return crypto.createHash('sha256').update(rawKey).digest();
}

/**
 * Encrypts a plaintext secret using AES-256-GCM.
 * Returns `ivHex:authTagHex:cipherHex`, or `null` for empty/non-string input.
 */
export function encryptSecret(plainText) {
  if (!plainText || typeof plainText !== 'string') {
    return null;
  }

  const key = deriveKey();
  const iv = crypto.randomBytes(IV_BYTES);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  const encrypted = Buffer.concat([cipher.update(plainText, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return `${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted.toString('hex')}`;
}

/**
 * Decrypts an `ivHex:authTagHex:cipherHex` payload encrypted with AES-256-GCM.
 * Returns `null` if the payload is invalid, malformed, or tampered.
 */
export function decryptSecret(payload) {
  if (!payload || typeof payload !== 'string') {
    return null;
  }

  const parts = payload.split(':');
  if (parts.length !== 3) {
    return null;
  }

  const [ivHex, authTagHex, cipherHex] = parts;
  if (
    ivHex.length !== IV_BYTES * 2 ||
    authTagHex.length !== AUTH_TAG_BYTES * 2 ||
    cipherHex.length === 0 ||
    cipherHex.length % 2 !== 0 ||
    !HEX_RE.test(ivHex) ||
    !HEX_RE.test(authTagHex) ||
    !HEX_RE.test(cipherHex)
  ) {
    return null;
  }

  try {
    const key = deriveKey();
    const iv = Buffer.from(ivHex, 'hex');
    const authTag = Buffer.from(authTagHex, 'hex');
    const encrypted = Buffer.from(cipherHex, 'hex');

    const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
    decipher.setAuthTag(authTag);
    const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]);
    return decrypted.toString('utf8');
  } catch {
    return null;
  }
}

/**
 * Masks a secret for safe display, keeping at most the last 4 characters.
 */
export function maskSecret(secret) {
  if (!secret) {
    return '';
  }
  const str = String(secret);
  if (str.length <= 4) {
    return '••••';
  }
  return '••••••••' + str.slice(-4);
}

/**
 * Sanitizes a shop payment gateway config for owner responses without leaking secrets.
 */
export function sanitizeGatewayForClient(config) {
  return {
    provider: config?.provider || 'PLATFORM',
    keyId: config?.keyId || '',
    hasKeySecret: Boolean(config?.keySecretEncrypted),
    keySecretMasked: config?.keySecretEncrypted
      ? maskSecret(decryptSecret(config.keySecretEncrypted) || '****')
      : '',
    upiId: config?.upiId || '',
    isActive: Boolean(config?.isActive),
  };
}

/**
 * Sanitizes a shop payment gateway config for unauthenticated public storefront responses.
 * Never exposes secret status, masked secrets, or encrypted secrets.
 */
export function sanitizeGatewayForPublic(config) {
  if (!config || !config.isActive || config.provider === 'PLATFORM') {
    return { provider: 'PLATFORM', isActive: false };
  }

  if (config.provider === 'RAZORPAY') {
    return {
      provider: 'RAZORPAY',
      isActive: true,
      keyId: config.keyId || '',
    };
  }

  if (config.provider === 'UPI') {
    return {
      provider: 'UPI',
      isActive: true,
      upiId: config.upiId || '',
    };
  }

  return { provider: 'PLATFORM', isActive: false };
}

/**
 * Validates storefront image/asset URLs: allows empty/null, safe `/uploads/...` paths
 * without path traversal, or `http:` / `https:` URLs. Rejects `javascript:`, `data:`, etc.
 */
export function isSafeHttpOrUploadUrl(rawUrl) {
  if (rawUrl === null || rawUrl === undefined) {
    return true;
  }
  if (typeof rawUrl !== 'string') {
    return false;
  }

  const val = rawUrl.trim();
  if (!val) {
    return true;
  }

  if (val.startsWith('/uploads/')) {
    return !val.includes('..') && !val.includes('\\') && !/[\x00-\x1f\x7f]/.test(val);
  }

  try {
    const parsed = new URL(val);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

/**
 * Normalizes and validates a custom domain hostname.
 * Strips scheme, path, query, port, and trailing dot; rejects localhost, local/internal TLDs, and IP literals.
 */
export function normalizeCustomDomain(rawHost) {
  if (!rawHost || typeof rawHost !== 'string') {
    return null;
  }

  let host = rawHost.trim().toLowerCase();
  if (!host) {
    return null;
  }

  host = host.replace(/^https?:\/\//, '');
  host = host.split(/[/?#]/)[0];

  // Reject IPv6 literals (bracketed or unbracketed) before port stripping
  if (host.startsWith('[') || (host.match(/:/g) || []).length > 1) {
    return null;
  }

  host = host.replace(/:\d+$/, '');
  host = host.replace(/\.+$/, '');

  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    IPV4_RE.test(host) ||
    !HOSTNAME_RE.test(host)
  ) {
    return null;
  }

  return host;
}
