import { useEffect } from 'react';
import { LogIn, ArrowRight, X, Tag, Truck, RotateCcw } from 'lucide-react';

/**
 * GuestWelcomeModal
 *
 * Clean, calm modal prompt inviting guest visitors to sign in or continue browsing.
 */
export default function GuestWelcomeModal({
  isOpen,
  onClose,
  onContinueAsGuest,
  onLogin,
}) {
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        if (onContinueAsGuest) onContinueAsGuest();
        else if (onClose) onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose, onContinueAsGuest]);

  if (!isOpen) return null;

  const handleDismiss = () => {
    if (onContinueAsGuest) {
      onContinueAsGuest();
    } else if (onClose) {
      onClose();
    }
  };

  const handleLoginClick = () => {
    if (onLogin) {
      onLogin();
    }
  };

  return (
    <div
      className="fixed inset-0 z-[9999] bg-[#1a1518]/60 backdrop-blur-[2px] flex items-center justify-center p-4 sm:p-6"
      onClick={handleDismiss}
      role="dialog"
      aria-modal="true"
      aria-labelledby="guest-modal-title"
    >
      <div
        className="relative bg-white w-full max-w-[420px] rounded-2xl shadow-[0_24px_64px_-16px_rgba(26,21,24,0.3)] border border-[#e6dfd8] p-6 sm:p-8"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={handleDismiss}
          className="absolute top-4 right-4 w-8 h-8 rounded-full bg-[#f3efe9] hover:bg-[#e6dfd8] flex items-center justify-center text-[#5e5559] hover:text-[#1a1618] transition-colors cursor-pointer"
          aria-label="Close"
          title="Close and continue browsing"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="flex flex-col items-center text-center">
          <div className="mb-4 flex items-center gap-2.5">
            <img
              src="/mshoppy-logo.png"
              alt="MShoppy"
              className="w-11 h-11 rounded-xl object-contain border border-[#e6dfd8]"
            />
            <span className="font-headline font-extrabold text-2xl tracking-[-0.02em] text-[#b90041]">
              MShoppy
            </span>
          </div>

          <h2
            id="guest-modal-title"
            className="text-xl font-bold font-headline text-[#1a1618] leading-snug tracking-[-0.02em]"
          >
            Sign in or continue browsing as a guest
          </h2>

          <p className="text-sm text-[#5e5559] mt-2 max-w-xs leading-relaxed">
            Explore everyday deals freely, or sign in to track orders, save favorites, and unlock faster checkout.
          </p>
        </div>

        <div className="grid grid-cols-3 divide-x divide-[#e6dfd8] border-y border-[#e6dfd8] my-6 py-3.5 text-center">
          <div className="flex flex-col items-center gap-1 px-2">
            <Tag className="w-4 h-4 text-[#b90041]" strokeWidth={1.85} />
            <span className="text-[11px] font-semibold text-[#1a1618] leading-tight">Lowest Prices</span>
          </div>
          <div className="flex flex-col items-center gap-1 px-2">
            <Truck className="w-4 h-4 text-[#0b6e4f]" strokeWidth={1.85} />
            <span className="text-[11px] font-semibold text-[#1a1618] leading-tight">Free Delivery</span>
          </div>
          <div className="flex flex-col items-center gap-1 px-2">
            <RotateCcw className="w-4 h-4 text-[#1a1618]" strokeWidth={1.85} />
            <span className="text-[11px] font-semibold text-[#1a1618] leading-tight">7-Day Returns</span>
          </div>
        </div>

        <div className="flex flex-col gap-2.5">
          <button
            type="button"
            onClick={handleLoginClick}
            className="w-full py-3 px-5 rounded-xl font-semibold text-sm text-white bg-[#b90041] hover:bg-[#940034] transition-colors active:scale-[0.99] flex items-center justify-center gap-2 cursor-pointer"
          >
            <LogIn className="w-4 h-4" />
            <span>Login / Sign In</span>
          </button>

          <button
            type="button"
            onClick={handleDismiss}
            className="w-full py-3 px-5 rounded-xl font-semibold text-sm text-[#1a1618] bg-[#f3efe9] hover:bg-[#e6dfd8] border border-[#e6dfd8] transition-colors active:scale-[0.99] flex items-center justify-center gap-2 cursor-pointer"
          >
            <span>Continue as Guest</span>
            <ArrowRight className="w-4 h-4 text-[#5e5559]" />
          </button>
        </div>
      </div>
    </div>
  );
}
