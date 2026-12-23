import React from 'react';

/** Símbolo do AgendaPro: três reservas encaixadas em uma grade. */
export const BrandMark: React.FC<{ size?: number }> = ({ size = 40 }) => (
  <svg width={size} height={size} viewBox="0 0 40 40" aria-hidden="true">
    <rect width="40" height="40" rx="11" fill="#ff7452" />
    <rect x="8" y="8" width="10.5" height="15" rx="3.2" fill="#2f0e2a" />
    <rect x="8" y="25.5" width="10.5" height="6.5" rx="3" fill="#ffffff" />
    <rect x="21.5" y="8" width="10.5" height="6.5" rx="3" fill="#ffffff" />
    <rect x="21.5" y="17" width="10.5" height="15" rx="3.2" fill="#2f0e2a" />
  </svg>
);
