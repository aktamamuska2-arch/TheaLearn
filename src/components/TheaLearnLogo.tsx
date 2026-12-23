import React, { useId } from 'react';

interface TheaLearnLogoProps {
  className?: string;
}

export const TheaLearnLogoMark: React.FC<TheaLearnLogoProps> = ({ className = 'w-6 h-6' }) => {
  const uid = useId().replace(/:/g, '');
  const goldMainId = `tlGoldMain_${uid}`;
  const goldHighlightId = `tlGoldHighlight_${uid}`;
  const goldShadowId = `tlGoldShadow_${uid}`;
  const emeraldId = `tlEmerald_${uid}`;

  return (
    <svg
      viewBox="0 0 100 100"
      className={className}
      fill="none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={goldMainId} x1="22" y1="10" x2="84" y2="82" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FDE68A" />
          <stop offset="32%" stopColor="#FBBF24" />
          <stop offset="72%" stopColor="#E8A838" />
          <stop offset="100%" stopColor="#C9881E" />
        </linearGradient>
        <radialGradient id={goldHighlightId} cx="47" cy="26" r="11" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFBEB" stopOpacity="0.38" />
          <stop offset="60%" stopColor="#FDE68A" stopOpacity="0.12" />
          <stop offset="100%" stopColor="#FBBF24" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={goldShadowId} x1="16" y1="53" x2="40" y2="68" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#7C4F0B" />
          <stop offset="100%" stopColor="#B97B19" />
        </linearGradient>
        <linearGradient id={emeraldId} x1="56" y1="16" x2="84" y2="86" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#34D399" />
          <stop offset="65%" stopColor="#10B981" />
          <stop offset="100%" stopColor="#059669" />
        </linearGradient>
      </defs>

      {/* Secondary underlying lobes (Emerald) */}
      <path
        d="M54 15 C68 16 76 28 72 40 C71 45 73 48 79 53 C87 60 89 72 82 81 C75 89 61 89 54 80 C49 74 49 66 54 59 C59 52 60 44 55 37 C50 30 49 21 54 15 Z"
        fill={`url(#${emeraldId})`}
      />

      {/* Subtle fold shadow under gold bridge on bottom-right emerald lobe */}
      <path
        d="M51 66 C56 61 64 60 72 64 C77 67 82 67 85 64 C83 70 77 72 69 69 C62 66 55 68 51 74 Z"
        fill="#047857"
        fillOpacity="0.42"
      />

      {/* Bottom-left inner fold pocket (warm bronze shadow) */}
      <path
        d="M15 62 C18 52 29 48 38 53 C42 55 43 60 40 65 C35 71 23 71 15 62 Z"
        fill={`url(#${goldShadowId})`}
      />

      {/* Primary overlapping interlocking ribbon (Studio Amber Gold) */}
      <path
        d="M50 12
           C60 12 66 20 64 30
           C63 37 67 43 76 47
           C85 51 89 58 86 64
           C83 69 75 69 68 65
           C60 61 54 65 49 74
           C43 85 28 89 19 82
           C10 75 10 61 18 55
           C23 51 31 53 35 58
           C38 62 39 59 38 54
           C37 46 33 38 33 28
           C33 18 40 12 50 12 Z"
        fill={`url(#${goldMainId})`}
      />

      {/* Smooth radial specular sheen strictly inside top lobe */}
      <circle cx="47" cy="26" r="11" fill={`url(#${goldHighlightId})`} />

      {/* Center negative-space rounded triangle cutout */}
      <path
        d="M44.5 44
           C45.4 42.2 47.4 41.9 49.3 43
           L58.4 48.5
           C60.3 49.6 60.4 51.8 58.5 53
           L49.5 58.9
           C47.6 60.1 45.6 59.4 44.7 57.4
           L43.7 46.6
           C43.5 45.4 43.8 44.8 44.5 44 Z"
        fill="#111214"
      />
    </svg>
  );
};
