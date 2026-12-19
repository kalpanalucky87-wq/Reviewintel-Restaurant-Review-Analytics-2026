import React from 'react';

/**
 * Original 3D-style robot avatar for "Kalpana – Your ReviewIntel Assistant":
 * rounded white and plum body, gold details, glowing eyes with gentle blink,
 * and a small chef hat. Crisp at all sizes (24px–64px+).
 */
export function RiaAvatar({ size = 44, animate = true, className = '' }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 80 80"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      style={{ width: size, height: size }}
      className={`rounded-full shrink-0 border-2 border-[#E9B872] bg-[#2A1230] ${animate ? 'kalpa-avatar' : ''} ${className}`}
      role="img"
      aria-label="Kalpana– Your ReviewIntel Assistant"
    >
      <defs>
        <radialGradient id="kalpa-bg-grad" cx="35%" cy="25%" r="75%">
          <stop offset="0%" stopColor="#441B4E" />
          <stop offset="100%" stopColor="#160A17" />
        </radialGradient>
        <linearGradient id="kalpa-body-white" x1="20%" y1="15%" x2="85%" y2="90%">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="60%" stopColor="#F1E8F4" />
          <stop offset="100%" stopColor="#C9B3D1" />
        </linearGradient>
        <linearGradient id="kalpa-plum-shell" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#5B2163" />
          <stop offset="100%" stopColor="#2A1230" />
        </linearGradient>
        <linearGradient id="kalpa-gold" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#F3CB8E" />
          <stop offset="55%" stopColor="#E9B872" />
          <stop offset="100%" stopColor="#B9843B" />
        </linearGradient>
        <filter id="kalpa-eye-glow" x="-40%" y="-40%" width="180%" height="180%">
          <feGaussianBlur stdDeviation="1.4" result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>

      {/* Circular Plum Backdrop */}
      <circle cx="40" cy="40" r="39" fill="url(#kalpa-bg-grad)" />

      {/* Rounded Robot Torso (White & Plum with Gold Collar) */}
      <path
        d="M19 74C20 60 28 54 40 54C52 54 60 60 61 74H19Z"
        fill="url(#kalpa-body-white)"
      />
      <path
        d="M27 56.5C31 54.8 35.5 54 40 54C44.5 54 49 54.8 53 56.5L50 68C46.5 69.5 43.5 70 40 70C36.5 70 33.5 69.5 30 68L27 56.5Z"
        fill="url(#kalpa-plum-shell)"
      />
      {/* Gold Collar & Chest Core */}
      <path
        d="M28 56C32 58.5 48 58.5 52 56"
        stroke="url(#kalpa-gold)"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
      <circle cx="40" cy="63.5" r="3" fill="url(#kalpa-gold)" />

      {/* Side Ear Pods (Plum + Gold) */}
      <rect x="15" y="34" width="5.5" height="12" rx="2.75" fill="url(#kalpa-plum-shell)" stroke="url(#kalpa-gold)" strokeWidth="1.2" />
      <rect x="59.5" y="34" width="5.5" height="12" rx="2.75" fill="url(#kalpa-plum-shell)" stroke="url(#kalpa-gold)" strokeWidth="1.2" />

      {/* Rounded 3D Robot Head */}
      <rect
        x="19.5"
        y="24"
        width="41"
        height="31"
        rx="14"
        fill="url(#kalpa-body-white)"
      />
      {/* Subtle 3D specular highlight on head */}
      <ellipse cx="32" cy="28" rx="8" ry="2.5" fill="#FFFFFF" fillOpacity="0.65" />

      {/* Dark Plum Face Visor */}
      <rect
        x="24.5"
        y="30"
        width="31"
        height="19"
        rx="8.5"
        fill="url(#kalpa-plum-shell)"
        stroke="url(#kalpa-gold)"
        strokeWidth="1.3"
      />

      {/* Glowing Eyes with Gentle Blink */}
      <g filter="url(#kalpa-eye-glow)" className={animate ? 'kalpa-eyes-blink' : ''}>
        <ellipse cx="33.5" cy="39" rx="3.2" ry="3.8" fill="#F3CB8E" />
        <ellipse cx="46.5" cy="39" rx="3.2" ry="3.8" fill="#F3CB8E" />
        <circle cx="34.5" cy="37.8" r="1.1" fill="#FFFFFF" />
        <circle cx="47.5" cy="37.8" r="1.1" fill="#FFFFFF" />
      </g>

      {/* Friendly Subtle Smile */}
      <path
        d="M36 45C37.5 46.6 42.5 46.6 44 45"
        stroke="#E9B872"
        strokeWidth="1.5"
        strokeLinecap="round"
      />

      {/* Small Chef Hat on Top */}
      <g>
        <path
          d="M29 21C26.5 21 25 18.8 25.8 16.5C26.5 14.5 28.5 13.5 30.5 14C31.8 11.2 35.5 9.5 40 9.5C44.5 9.5 48.2 11.2 49.5 14C51.5 13.5 53.5 14.5 54.2 16.5C55 18.8 53.5 21 51 21H29Z"
          fill="url(#kalpa-body-white)"
          stroke="url(#kalpa-gold)"
          strokeWidth="1.1"
        />
        <rect
          x="29"
          y="20.5"
          width="22"
          height="4.8"
          rx="1.8"
          fill="url(#kalpa-plum-shell)"
          stroke="url(#kalpa-gold)"
          strokeWidth="1.1"
        />
      </g>
    </svg>
  );
}
