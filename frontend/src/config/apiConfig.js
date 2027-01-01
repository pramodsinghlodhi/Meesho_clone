// frontend/src/config/apiConfig.js
// Centralized API configuration for Web Development, Production, and Capacitor Mobile APKs
import { DEFAULT_PRODUCTION_BACKEND_URL } from './mobileAppsConfig.js';

export function resolveApiBackendUrl(
  env = {},
  location = null,
  runtime = typeof window === 'undefined' ? null : window,
) {
  const configured = [env.VITE_BACKEND_URL, env.VITE_API_URL, env.VITE_API_BASE_URL]
    .find((value) => typeof value === 'string' && value.trim());
  if (configured) return configured.trim();

  const isCapacitorNative = Boolean(
    env.VITE_CAPACITOR_APP === 'true' ||
      runtime?.Capacitor?.isNativePlatform?.() ||
      location?.protocol === 'capacitor:',
  );

  if (isCapacitorNative) {
    const prodOverride =
      typeof env.VITE_PRODUCTION_BACKEND_URL === 'string' && env.VITE_PRODUCTION_BACKEND_URL.trim()
        ? env.VITE_PRODUCTION_BACKEND_URL.trim()
        : DEFAULT_PRODUCTION_BACKEND_URL;
    return prodOverride;
  }

  if (location) {
    const { hostname, origin } = location;
    if (hostname.endsWith('.vercel.app')) {
      return DEFAULT_PRODUCTION_BACKEND_URL;
    }
    if (!['localhost', '127.0.0.1'].includes(hostname)) return `${origin}/api/v1`;
  }
  return 'http://localhost:5000/api/v1';
}

const rawBackendUrl = resolveApiBackendUrl(
  import.meta.env,
  typeof window === 'undefined' ? null : window.location,
  typeof window === 'undefined' ? null : window,
);

// Base host without trailing paths (e.g. "http://localhost:5000" or "https://api.yourdomain.com")
export const BACKEND_ROOT = rawBackendUrl
  .replace(/\/api(\/v1)?\/?$/, '')
  .replace(/\/+$/, '');

// /api root (e.g. "http://localhost:5000/api" or "https://api.yourdomain.com/api")
export const API_BASE = `${BACKEND_ROOT}/api`;

// /api/v1 root (e.g. "http://localhost:5000/api/v1" or "https://api.yourdomain.com/api/v1")
export const API_V1_BASE = `${BACKEND_ROOT}/api/v1`;

/**
 * Resolve media/upload URLs safely for both Web and Capacitor APKs.
 * Relative server-hosted `/uploads/...` paths are anchored to `BACKEND_ROOT`,
 * while external CDN URLs (Supabase HTTPS) and bundled static assets (`/products/...`) stay intact.
 */
export function resolveMediaUrl(url, backendRoot = BACKEND_ROOT) {
  if (typeof url !== 'string') return '';
  const trimmed = url.trim();
  if (!trimmed) return '';
  if (/^(https?:|data:|blob:)/i.test(trimmed)) return trimmed;
  if (trimmed.startsWith('/uploads/') || trimmed.startsWith('uploads/')) {
    const normalizedPath = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
    return `${String(backendRoot || '').replace(/\/+$/, '')}${normalizedPath}`;
  }
  return trimmed;
}

export default API_BASE;
