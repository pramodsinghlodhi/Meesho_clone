import { useState, useEffect } from 'react';
import { Clock } from 'lucide-react';

/**
 * Dynamic Flash Deal Countdown Timer
 *
 * - Shows countdown in clean tabular format: 03h : 51m : 28s
 * - Uses real-time epoch so timers remain consistent across refreshes.
 * - Auto-expires: hides itself cleanly once remaining time reaches zero.
 */
export default function CountdownTimer({
  productId,
  initialHours = 4,
  initialMinutes = 31,
  initialSeconds = 22,
  className = '',
  onExpire,
}) {
  const calculateRemainingSeconds = () => {
    const now = Date.now();
    const fourHoursMs = 4 * 60 * 60 * 1000;

    let offset = 0;
    if (productId) {
      let hash = 0;
      for (let i = 0; i < productId.length; i++) {
        hash = (hash << 5) - hash + productId.charCodeAt(i);
        hash |= 0;
      }
      offset = Math.abs(hash) % (90 * 60 * 1000);
    }

    const currentEpochBlock = Math.floor(now / fourHoursMs);
    const deadline = (currentEpochBlock + 1) * fourHoursMs - offset;
    const remaining = Math.floor((deadline - now) / 1000);

    if (remaining > 0) return remaining;
    return Math.max(0, initialHours * 3600 + initialMinutes * 60 + initialSeconds);
  };

  const [timeLeft, setTimeLeft] = useState(calculateRemainingSeconds);

  useEffect(() => {
    const timer = setInterval(() => {
      setTimeLeft((prev) => {
        if (prev <= 1) {
          clearInterval(timer);
          if (onExpire) onExpire();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [onExpire]);

  if (timeLeft <= 0) {
    return null;
  }

  const hours = String(Math.floor(timeLeft / 3600)).padStart(2, '0');
  const minutes = String(Math.floor((timeLeft % 3600) / 60)).padStart(2, '0');
  const seconds = String(timeLeft % 60).padStart(2, '0');

  return (
    <div
      className={`inline-flex items-center gap-1.5 tabular-nums text-[10.5px] font-semibold text-[#920033] bg-[#fdf1f5] border border-[#f3c8d6] px-2 py-0.5 rounded-md ${className}`}
      aria-label={`Deal ends in ${hours} hours ${minutes} minutes ${seconds} seconds`}
    >
      <Clock className="w-3 h-3 text-[#b90041] shrink-0" strokeWidth={2.2} />
      <span>
        {hours}h : {minutes}m : {seconds}s
      </span>
    </div>
  );
}
