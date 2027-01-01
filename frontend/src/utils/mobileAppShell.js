// frontend/src/utils/mobileAppShell.js
// Pure helpers for multi-target Capacitor builds (Customer, Supplier, Rider).
import { MOBILE_APPS } from '../config/mobileAppsConfig.js';

export function getActiveMobileAppTarget(env = {}) {
  const raw = typeof env.VITE_APP_TARGET === 'string' ? env.VITE_APP_TARGET.trim().toLowerCase() : '';
  return raw && MOBILE_APPS[raw] ? raw : null;
}

export function resolveInitialMobileRedirect({ appTarget, pathname }) {
  if (!appTarget || !MOBILE_APPS[appTarget]) return null;
  if (appTarget === 'customer') return null;

  if (pathname === '/' || pathname === '' || pathname === '/user-home') {
    return MOBILE_APPS[appTarget].startPath;
  }
  return null;
}

export function shouldShowFloatingNavigator(env = {}, runtime = null) {
  if (getActiveMobileAppTarget(env)) return false;
  if (env.VITE_CAPACITOR_APP === 'true') return false;
  if (runtime?.Capacitor?.isNativePlatform?.()) return false;
  return true;
}
