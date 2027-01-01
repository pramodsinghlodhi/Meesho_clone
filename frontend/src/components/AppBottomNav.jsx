import { useLocation, useNavigate } from 'react-router-dom';

export default function AppBottomNav({ activeNav, active, onNavigate, role = 'reseller', homePath }) {
  const navigate = useNavigate();
  const { pathname: currentPath } = useLocation();
  const effectiveActive = activeNav || active || 'home';

  const handleNavClick = (navId, path) => {
    if (navId === 'screens') {
      window.dispatchEvent(new CustomEvent('open-screen-navigator'));
      return;
    }
    if (onNavigate) {
      onNavigate(path);
      return;
    }
    if (path) {
      navigate(path);
    }
  };

  const isCustomerPath = currentPath === '/' || currentPath === '' || [
    '/user-home',
    '/flash',
    '/explorer',
    '/categories',
    '/search',
    '/product',
    '/cart',
    '/wishlist',
    '/orders',
    '/sarees',
    '/western',
    '/spotlight'
  ].some((p) => currentPath.startsWith(p));

  const isCustomer = role === 'customer' || homePath === '/user-home' || homePath === '/' || isCustomerPath;
  const effectiveHome = homePath || (isCustomer ? '/' : '/reseller-home');

  const navItems = isCustomer ? [
    { id: 'home', label: 'Home', icon: 'home', path: effectiveHome },
    { id: 'categories', label: 'Categories', icon: 'grid_view', path: '/explorer' },
    { id: 'orders', label: 'Orders', icon: 'shopping_bag', path: '/orders' },
    { id: 'wishlist', label: 'Wishlist', icon: 'favorite', path: '/wishlist' },
    { id: 'profile', label: 'Profile', icon: 'person', path: '/user-dashboard1?tab=profile' },
  ] : [
    { id: 'home', label: 'Home', icon: 'home', path: '/reseller-home' },
    { id: 'categories', label: 'Categories', icon: 'grid_view', path: '/explorer' },
    { id: 'orders', label: 'Orders', icon: 'shopping_bag', path: '/orders' },
    { id: 'earnings', label: 'Earnings', icon: 'payments', path: '/earnings-dashboard-1' },
    { id: 'profile', label: 'Profile', icon: 'person', path: '/user-dashboard1?tab=profile' },
  ];

  return (
    <nav
      aria-label="Mobile navigation"
      className="md:hidden fixed bottom-0 left-0 w-full z-50 bg-white/95 backdrop-blur-md shadow-[0_-6px_24px_-6px_rgba(26,22,24,0.1)] border-t border-[#e6dfd8]"
    >
      <div className="max-w-md mx-auto grid grid-cols-5 items-center px-1.5 py-1.5">
        {navItems.map((item) => {
          const isActive = effectiveActive === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleNavClick(item.id, item.path)}
              aria-current={isActive ? 'page' : undefined}
              className={`flex flex-col items-center justify-center py-1 px-0.5 min-w-0 transition-colors active:scale-95 cursor-pointer group ${
                isActive
                  ? 'text-[#b90041]'
                  : 'text-[#5e5559] hover:text-[#1a1618]'
              }`}
              title={item.label}
            >
              <div
                className={`flex items-center justify-center relative w-10 h-7 rounded-full transition-colors ${
                  isActive
                    ? 'bg-[#fdf1f5] text-[#b90041]'
                    : 'group-hover:bg-[#f3efe9]'
                }`}
              >
                <span
                  className="material-symbols-outlined text-[20px] transition-transform"
                  style={isActive ? { fontVariationSettings: "'FILL' 1" } : {}}
                >
                  {item.icon}
                </span>
                {item.badge && (
                  <span className="absolute -top-1 -right-1 bg-[#b90041] text-white text-[8px] font-bold px-1 rounded-full leading-tight">
                    {item.badge}
                  </span>
                )}
              </div>
              <span
                className={`text-[10px] tracking-tight truncate w-full text-center leading-tight mt-0.5 ${
                  isActive
                    ? 'font-bold text-[#b90041]'
                    : 'font-medium text-[#5e5559]'
                }`}
              >
                {item.label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
