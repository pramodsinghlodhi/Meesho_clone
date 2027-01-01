// frontend/src/config/mobileAppsConfig.js
// Single source of truth for the 3 Capacitor mobile apps & default production API URL.
// To change the default live backend URL for all APKs without touching app logic,
// update DEFAULT_PRODUCTION_BACKEND_URL below (or pass VITE_BACKEND_URL / GitHub Actions input).

export const DEFAULT_PRODUCTION_BACKEND_URL = 'https://meesho-clone-backend-beta.vercel.app/api/v1';

export const MOBILE_APPS = {
  customer: {
    target: 'customer',
    appId: 'com.mshoppy.customer',
    appName: 'MShoppy',
    startPath: '/',
    fallbackLoginPath: '/login',
    androidDir: 'android-customer',
    webDir: 'dist-customer',
    apkFileName: 'mshoppy-customer.apk',
  },
  supplier: {
    target: 'supplier',
    appId: 'com.mshoppy.supplier',
    appName: 'MShoppy Seller',
    startPath: '/supplier/dashboard',
    fallbackLoginPath: '/supplier/auth/login',
    androidDir: 'android-supplier',
    webDir: 'dist-supplier',
    apkFileName: 'mshoppy-seller.apk',
  },
  rider: {
    target: 'rider',
    appId: 'com.mshoppy.rider',
    appName: 'MShoppy Rider',
    startPath: '/rider',
    fallbackLoginPath: '/rider/login',
    androidDir: 'android-rider',
    webDir: 'dist-rider',
    apkFileName: 'mshoppy-rider.apk',
  },
};

export default MOBILE_APPS;
