import { useEffect, useRef, useState } from 'react';

/**
 * Lightweight custom count-up hook (< 0.6s) with prefers-reduced-motion support.
 */
export function useCountUp(target, { duration = 450, decimals = 0 } = {}) {
  const numericTarget = Number(target);
  const valid = Number.isFinite(numericTarget);
  const [display, setDisplay] = useState(valid ? numericTarget : 0);
  const prevRef = useRef(valid ? numericTarget : 0);

  useEffect(() => {
    if (!valid) {
      setDisplay(0);
      prevRef.current = 0;
      return undefined;
    }

    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      setDisplay(numericTarget);
      prevRef.current = numericTarget;
      return undefined;
    }

    const from = prevRef.current;
    const to = numericTarget;
    if (from === to) {
      setDisplay(to);
      return undefined;
    }

    let rafId = 0;
    const start = performance.now();
    const clampedDuration = Math.min(550, Math.max(150, duration));

    const tick = (now) => {
      const progress = Math.min(1, (now - start) / clampedDuration);
      const eased = 1 - Math.pow(1 - progress, 3);
      const current = from + (to - from) * eased;
      const factor = Math.pow(10, decimals);
      setDisplay(Math.round(current * factor) / factor);
      if (progress < 1) {
        rafId = requestAnimationFrame(tick);
      } else {
        prevRef.current = to;
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      prevRef.current = to;
    };
  }, [numericTarget, valid, duration, decimals]);

  return display;
}
