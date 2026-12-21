import React, { useEffect } from 'react';

const STAR_PARTICLES = [
  { id: 1, left: '6%', top: '12%', size: 2, delay: '0s', duration: '4.8s' },
  { id: 2, left: '14%', top: '28%', size: 2, delay: '1.2s', duration: '5.5s' },
  { id: 3, left: '22%', top: '76%', size: 3, delay: '2.1s', duration: '6.0s' },
  { id: 4, left: '31%', top: '18%', size: 2, delay: '0.7s', duration: '5.2s' },
  { id: 5, left: '42%', top: '84%', size: 2, delay: '3.0s', duration: '4.6s' },
  { id: 6, left: '53%', top: '9%', size: 3, delay: '1.8s', duration: '5.8s' },
  { id: 7, left: '64%', top: '68%', size: 2, delay: '2.6s', duration: '5.1s' },
  { id: 8, left: '72%', top: '22%', size: 2, delay: '0.4s', duration: '4.9s' },
  { id: 9, left: '81%', top: '46%', size: 3, delay: '2.9s', duration: '6.2s' },
  { id: 10, left: '90%', top: '15%', size: 2, delay: '1.5s', duration: '5.4s' },
  { id: 11, left: '93%', top: '79%', size: 2, delay: '3.4s', duration: '4.7s' },
  { id: 12, left: '10%', top: '54%', size: 2, delay: '2.3s', duration: '5.6s' },
  { id: 13, left: '38%', top: '41%', size: 2, delay: '1.1s', duration: '6.1s' },
  { id: 14, left: '61%', top: '34%', size: 2, delay: '0.9s', duration: '5.0s' },
  { id: 15, left: '76%', top: '88%', size: 2, delay: '2.0s', duration: '5.3s' },
  { id: 16, left: '48%', top: '61%', size: 2, delay: '1.7s', duration: '4.5s' },
  { id: 17, left: '26%', top: '9%', size: 2, delay: '3.2s', duration: '5.9s' },
  { id: 18, left: '85%', top: '64%', size: 2, delay: '0.6s', duration: '5.7s' },
];

/**
 * Single fixed theme-reactive decorative background layer:
 * - Uses CSS variables (--bg, --glow-1, --glow-2, --accent) for all 5 themes
 * - 3 large blurred glow blobs drifting slowly (36s-52s) via CSS transform
 * - Faint vignette + 18 pure CSS star particles
 * - Pauses CSS animations when the browser tab is hidden
 */
export function ReviewsToInsightsBg({ intensity = 'full' }) {
  useEffect(() => {
    const syncVisibility = () => {
      if (typeof document === 'undefined') return;
      document.documentElement.classList.toggle('ri-tab-hidden', document.hidden);
    };
    syncVisibility();
    document.addEventListener('visibilitychange', syncVisibility);
    return () => {
      document.removeEventListener('visibilitychange', syncVisibility);
      document.documentElement.classList.remove('ri-tab-hidden');
    };
  }, []);

  const blobOpacityClass =
    intensity === 'full' ? 'opacity-100' : intensity === 'light' ? 'opacity-85' : 'opacity-70';

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 overflow-hidden select-none transition-colors duration-300"
      style={{
        zIndex: -1,
        backgroundColor: 'var(--bg)',
      }}
    >
      {/* Full-screen fixed restaurant background image */}
      <div
        className="ri-restaurant-bg-photo absolute inset-0"
        style={{
          backgroundImage: "url('/images/restaurant-interior.jpg')",
          backgroundSize: 'cover',
          backgroundPosition: 'center',
          backgroundRepeat: 'no-repeat',
          backgroundAttachment: 'fixed',
          filter: 'blur(2px)',
          transform: 'scale(1.03)',
        }}
      />

      {/* Theme-aware overlay (dark purple in dark mode, frosted light in arctic-glass) */}
      <div className="ri-restaurant-bg-overlay absolute inset-0" />

      {/* 3 slow-drifting blurred theme glow blobs */}
      <div className={`absolute inset-0 ${blobOpacityClass}`}>
        <div
          className="ri-glow-blob ri-glow-blob-1"
          style={{
            background: 'radial-gradient(circle, var(--glow-1) 0%, transparent 70%)',
          }}
        />
        <div
          className="ri-glow-blob ri-glow-blob-2"
          style={{
            background: 'radial-gradient(circle, var(--glow-2) 0%, transparent 70%)',
          }}
        />
        <div
          className="ri-glow-blob ri-glow-blob-3"
          style={{
            background: 'radial-gradient(circle, var(--glow-1) 0%, transparent 70%)',
          }}
        />
      </div>

      {/* Subtle vignette for depth in dark mode */}
      <div
        className="hidden dark:block absolute inset-0"
        style={{
          background:
            'radial-gradient(ellipse at 50% 45%, transparent 45%, rgba(6, 2, 8, 0.54) 100%)',
        }}
      />

      {/* 18 tiny pure-CSS star particles (dark themes) */}
      <div className="hidden dark:block absolute inset-0">
        {STAR_PARTICLES.map((star) => (
          <span
            key={star.id}
            className="ri-star-particle"
            style={{
              left: star.left,
              top: star.top,
              width: `${star.size}px`,
              height: `${star.size}px`,
              backgroundColor: 'var(--accent)',
              animationDelay: star.delay,
              animationDuration: star.duration,
            }}
          />
        ))}
      </div>
    </div>
  );
}
