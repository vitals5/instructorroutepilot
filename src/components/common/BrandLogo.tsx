import React from 'react';

interface BrandLogoProps {
  className?: string;
}

/**
 * Steering-wheel brand emblem matching `public/favicon.svg`.
 */
export const BrandLogo: React.FC<BrandLogoProps> = ({ className = 'h-9 w-9' }) => {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className={`shrink-0 shadow-sm ${className}`}
    >
      <rect width="64" height="64" rx="14" fill="#0F766E" />
      <circle cx="32" cy="32" r="19" stroke="#FFFFFF" strokeWidth="4" />
      <circle cx="32" cy="32" r="5" fill="#F59E0B" />
      <path
        d="M14 32h13M37 32h13M32 37v14"
        stroke="#FFFFFF"
        strokeWidth="4"
        strokeLinecap="round"
      />
      <path
        d="M21 20c3-3 7-5 11-5s8 2 11 5"
        stroke="#99F6E4"
        strokeWidth="3"
        strokeLinecap="round"
      />
    </svg>
  );
};
