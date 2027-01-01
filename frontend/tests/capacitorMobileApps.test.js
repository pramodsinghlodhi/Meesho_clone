import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveApiBackendUrl, resolveMediaUrl } from '../src/config/apiConfig.js';
import { DEFAULT_PRODUCTION_BACKEND_URL, MOBILE_APPS } from '../src/config/mobileAppsConfig.js';
import {
  getActiveMobileAppTarget,
  resolveInitialMobileRedirect,
  shouldShowFloatingNavigator,
} from '../src/utils/mobileAppShell.js';

test('MOBILE_APPS defines customer, supplier, and rider targets with distinct IDs and start paths', () => {
  assert.equal(MOBILE_APPS.customer.appId, 'com.mshoppy.customer');
  assert.equal(MOBILE_APPS.customer.startPath, '/');
  assert.equal(MOBILE_APPS.supplier.appId, 'com.mshoppy.supplier');
  assert.equal(MOBILE_APPS.supplier.startPath, '/supplier/dashboard');
  assert.equal(MOBILE_APPS.rider.appId, 'com.mshoppy.rider');
  assert.equal(MOBILE_APPS.rider.startPath, '/rider');
});

test('resolveApiBackendUrl never falls back to localhost inside Capacitor native shell', () => {
  const nativeRuntime = { Capacitor: { isNativePlatform: () => true } };
  const resolved = resolveApiBackendUrl(
    {},
    { hostname: 'localhost', protocol: 'https:', origin: 'https://localhost' },
    nativeRuntime,
  );
  assert.equal(resolved, DEFAULT_PRODUCTION_BACKEND_URL);

  const customOverride = resolveApiBackendUrl(
    { VITE_BACKEND_URL: 'https://api.mycustomdomain.com/api/v1' },
    { hostname: 'localhost', protocol: 'https:', origin: 'https://localhost' },
    nativeRuntime,
  );
  assert.equal(customOverride, 'https://api.mycustomdomain.com/api/v1');
});

test('mobileAppShell isolates supplier and rider initial routes and hides FloatingNavigator', () => {
  assert.equal(getActiveMobileAppTarget({ VITE_APP_TARGET: 'supplier' }), 'supplier');
  assert.equal(getActiveMobileAppTarget({ VITE_APP_TARGET: 'unknown' }), null);

  assert.equal(
    resolveInitialMobileRedirect({ appTarget: 'supplier', pathname: '/' }),
    '/supplier/dashboard',
  );
  assert.equal(
    resolveInitialMobileRedirect({ appTarget: 'rider', pathname: '/' }),
    '/rider',
  );
  assert.equal(
    resolveInitialMobileRedirect({ appTarget: 'customer', pathname: '/' }),
    null,
  );
  assert.equal(
    resolveInitialMobileRedirect({ appTarget: 'rider', pathname: '/rider/login' }),
    null,
  );

  assert.equal(shouldShowFloatingNavigator({ VITE_APP_TARGET: 'rider' }, null), false);
  assert.equal(
    shouldShowFloatingNavigator({}, { Capacitor: { isNativePlatform: () => true } }),
    false,
  );
  assert.equal(shouldShowFloatingNavigator({}, null), true);
});

test('resolveMediaUrl anchors /uploads paths to BACKEND_ROOT while keeping CDN and bundled assets intact', () => {
  const root = 'https://api.mshoppy.example';
  assert.equal(resolveMediaUrl('/uploads/avatars/a.png', root), 'https://api.mshoppy.example/uploads/avatars/a.png');
  assert.equal(resolveMediaUrl('https://supabase.hrgroupco.in/storage/v1/object/public/images/p.jpg', root), 'https://supabase.hrgroupco.in/storage/v1/object/public/images/p.jpg');
  assert.equal(resolveMediaUrl('/products/kurti.jpg', root), '/products/kurti.jpg');
});
