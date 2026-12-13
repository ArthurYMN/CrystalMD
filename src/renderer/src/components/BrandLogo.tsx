import React from 'react';

export const BrandMark: React.FC<{ size?: number; className?: string }> = ({ size = 24, className = '' }) => (
  <img
    src="./logo.svg"
    alt="CrystalMD"
    width={size}
    height={size}
    draggable={false}
    className={`shrink-0 select-none object-contain ${className}`}
    style={{ width: size, height: size }}
  />
);
