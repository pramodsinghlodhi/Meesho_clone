import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Mail, Headphones, Lock, CheckCircle2, Copy, Check } from 'lucide-react';
import { API_V1_BASE } from '../../config/apiConfig';

export default function CustomerFooter({ onNavigate }) {
  const routerNavigate = useNavigate();
  const [email, setEmail] = useState('');
  const [subscribed, setSubscribed] = useState(false);
  const [promoCode, setPromoCode] = useState('WELCOME10');
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const [toast, setToast] = useState('');

  useEffect(() => {
    try {
      localStorage.removeItem('mshoppy_newsletter_code');
    } catch {
      // ignore storage errors
    }
  }, []);

  const showToast = (msg) => {
    setToast(msg);
    setTimeout(() => setToast(''), 3200);
  };

  const handleSubscribe = async (e) => {
    e?.preventDefault();
    const cleanEmail = (email || '').trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail)) {
      showToast('Please enter a valid email address.');
      return;
    }
    setLoading(true);
    try {
      const response = await fetch(`${API_V1_BASE}/newsletter/subscribe`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: cleanEmail, source: 'WEB_FOOTER' }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data?.success) {
        showToast(data?.message || 'Unable to subscribe right now. Please try again.');
        return;
      }
      const code = data.promoCode || 'WELCOME10';
      setPromoCode(code);
      setSubscribed(true);
      showToast(`Subscribed! Use code ${code} for 10% off.`);
    } catch {
      showToast('Network error while subscribing. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleCopyCode = () => {
    try {
      navigator.clipboard?.writeText(promoCode);
      setCopied(true);
      showToast(`Code ${promoCode} copied to clipboard.`);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleNav = (path) => {
    if (!path) return;
    if (path.startsWith('mailto:') || path.startsWith('http://') || path.startsWith('https://')) {
      window.location.href = path;
      return;
    }
    try {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch {
      // ignore scroll errors
    }
    if (typeof onNavigate === 'function') {
      onNavigate(path);
    } else {
      routerNavigate(path);
    }
  };

  const currentYear = new Date().getFullYear();

  return (
    <footer className="w-full bg-[#1a1518] text-[#c7bec2] text-xs border-t border-[#2f272c] pb-20 md:pb-0">
      {toast && (
        <div
          role="status"
          className="fixed bottom-20 md:bottom-6 right-4 sm:right-6 z-50 bg-[#1a1518] text-white border border-[#b90041] px-4 py-2.5 rounded-xl shadow-2xl text-xs font-semibold flex items-center gap-2"
        >
          <CheckCircle2 className="w-4 h-4 text-[#ff6f9b] shrink-0" />
          <span>{toast}</span>
        </div>
      )}

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 space-y-10">
        {/* Newsletter row */}
        <div className="border-b border-[#2f272c] pb-10 flex flex-col md:flex-row md:items-end justify-between gap-6">
          <div className="space-y-1.5 max-w-md">
            <h3 className="font-headline text-xl font-bold text-white tracking-[-0.02em]">
              Get new arrivals and deal alerts
            </h3>
            <p className="text-[#b8adb2] text-xs sm:text-sm leading-relaxed">
              Sign up for weekly price drops, seasonal launches, and subscriber-only offer codes.
            </p>
          </div>

          <div className="w-full md:w-auto">
            {subscribed ? (
              <div className="flex items-center gap-3 bg-[#261f24] border border-[#0b6e4f]/60 px-4 py-2.5 rounded-xl">
                <CheckCircle2 className="w-4 h-4 text-[#5fde88] shrink-0" />
                <span className="text-xs text-white">Your code:</span>
                <span className="font-mono font-bold text-white tracking-wider">{promoCode}</span>
                <button
                  type="button"
                  onClick={handleCopyCode}
                  className="ml-1 inline-flex items-center gap-1 px-3 py-1 bg-[#b90041] hover:bg-[#940034] text-white text-[11px] font-semibold rounded-lg transition-colors cursor-pointer"
                >
                  {copied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                  <span>{copied ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
            ) : (
              <form onSubmit={handleSubscribe} className="flex flex-col sm:flex-row gap-2 w-full md:min-w-[380px]">
                <label htmlFor="footer-newsletter-email" className="sr-only">
                  Email address
                </label>
                <input
                  id="footer-newsletter-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Enter your email address"
                  className="bg-[#261f24] border border-[#3d3338] rounded-xl px-4 py-2.5 text-xs sm:text-sm text-white placeholder:text-[#9c9096] focus:outline-none focus:border-[#b90041] flex-1"
                />
                <button
                  type="submit"
                  disabled={loading}
                  className="px-5 py-2.5 bg-[#b90041] hover:bg-[#940034] text-white font-semibold text-xs sm:text-sm rounded-xl transition-colors cursor-pointer shrink-0 disabled:opacity-50"
                >
                  {loading ? 'Subscribing…' : 'Subscribe'}
                </button>
              </form>
            )}
          </div>
        </div>

        {/* Navigation Columns */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-8 text-xs">
          <div className="space-y-3">
            <h4 className="font-bold text-white uppercase text-[11px] tracking-[0.08em]">Explore</h4>
            <ul className="space-y-2">
              <li>
                <button
                  type="button"
                  onClick={() => handleNav('/explorer')}
                  className="hover:text-white transition-colors cursor-pointer text-left"
                >
                  All Categories
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => handleNav('/reseller-home')}
                  className="hover:text-white transition-colors cursor-pointer text-left"
                >
                  Reseller Hub
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => handleNav('/become-supplier')}
                  className="hover:text-white transition-colors cursor-pointer text-left"
                >
                  Become a Supplier
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => handleNav('/dropshipper')}
                  className="hover:text-white transition-colors cursor-pointer text-left"
                >
                  Join as Dropshipper
                </button>
              </li>
            </ul>
          </div>

          <div className="space-y-3">
            <h4 className="font-bold text-white uppercase text-[11px] tracking-[0.08em]">Orders &amp; Account</h4>
            <ul className="space-y-2">
              <li>
                <button
                  type="button"
                  onClick={() => handleNav('/orders')}
                  className="hover:text-white transition-colors cursor-pointer text-left"
                >
                  My Orders
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => handleNav('/cart')}
                  className="hover:text-white transition-colors cursor-pointer text-left"
                >
                  Shopping Bag
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => handleNav('/wishlist')}
                  className="hover:text-white transition-colors cursor-pointer text-left"
                >
                  Saved Wishlist
                </button>
              </li>
            </ul>
          </div>

          <div className="space-y-3">
            <h4 className="font-bold text-white uppercase text-[11px] tracking-[0.08em]">Policies</h4>
            <ul className="space-y-2">
              <li>
                <button
                  type="button"
                  onClick={() => handleNav('/terms-and-conditions')}
                  className="hover:text-white transition-colors cursor-pointer text-left"
                >
                  Terms of Service
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => handleNav('/privacy-policy')}
                  className="hover:text-white transition-colors cursor-pointer text-left"
                >
                  Privacy Policy
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => handleNav('/return-and-refund-policy')}
                  className="hover:text-white transition-colors cursor-pointer text-left"
                >
                  Return &amp; Refund Policy
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => handleNav('/shipping-policy')}
                  className="hover:text-white transition-colors cursor-pointer text-left"
                >
                  Shipping Policy
                </button>
              </li>
            </ul>
          </div>

          <div className="space-y-3">
            <h4 className="font-bold text-white uppercase text-[11px] tracking-[0.08em]">Support</h4>
            <ul className="space-y-2">
              <li>
                <a
                  href="mailto:support@mshoppy.in"
                  className="text-white hover:text-[#ff94b3] transition-colors inline-flex items-center gap-1.5"
                >
                  <Mail className="w-3.5 h-3.5 text-[#ff6f9b]" />
                  <span>support@mshoppy.in</span>
                </a>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => handleNav('/support-center')}
                  className="hover:text-white transition-colors cursor-pointer inline-flex items-center gap-1.5"
                >
                  <Headphones className="w-3.5 h-3.5" />
                  <span>Help &amp; Support Center</span>
                </button>
              </li>
              <li className="text-[11px] text-[#9c9096] pt-1">
                Mon – Sat, 9:00 AM – 6:00 PM
              </li>
            </ul>
          </div>
        </div>

        {/* Bottom Legal Strip */}
        <div className="pt-6 border-t border-[#2f272c] flex flex-col sm:flex-row items-center justify-between gap-3 text-[11px] text-[#9c9096]">
          <div className="flex items-center gap-2.5">
            <img
              src="/mshoppy-logo.png"
              alt="MShoppy"
              className="w-5 h-5 rounded object-contain bg-white/90"
            />
            <span>© {currentYear} MShoppy. All rights reserved.</span>
          </div>
          <div className="flex items-center gap-1.5 text-[#c7bec2]">
            <Lock className="w-3.5 h-3.5 text-[#5fde88]" />
            <span>Secure 256-Bit SSL Checkout</span>
          </div>
        </div>
      </div>
    </footer>
  );
}
