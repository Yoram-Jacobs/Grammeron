import React from 'react';

export const BrandLogo: React.FC<{ size?: number }> = ({ size = 32 }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 36 36"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    aria-hidden="true"
  >
    <rect x="2" y="2" width="32" height="32" rx="9" fill="#2B3E9E" />
    <path
      d="M18 7.5L26 17.5L21 26.5H15L10 17.5L18 7.5Z"
      fill="#FCFBF8"
      fillOpacity="0.95"
    />
    <path d="M18 7.5V18" stroke="#2B3E9E" strokeWidth="1.8" strokeLinecap="round" />
    <circle cx="18" cy="18.5" r="2.2" fill="#D97706" />
    <rect x="13.5" y="27.5" width="9" height="2" rx="1" fill="#FDE68A" />
  </svg>
);
