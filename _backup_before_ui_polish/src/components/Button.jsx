import React from 'react';
import { Icon } from './Icon';

const VARIANT_CLASSES = {
  primary:
    'bg-orange-600 text-white hover:bg-orange-700 shadow-sm',
  violet:
    'bg-orange-600 text-white hover:bg-orange-700 shadow-sm',
  secondary:
    'bg-white border border-orange-200 text-stone-800 hover:bg-orange-50',
  ghost:
    'text-stone-600 hover:bg-orange-50 hover:text-stone-900',
};

export function Button({
  children,
  variant = 'primary',
  icon,
  iconSize = 18,
  size = 'md',
  className = '',
  type = 'button',
  ...props
}) {
  const sizeClasses =
    size === 'sm'
      ? 'px-3 py-1.5 text-label-sm'
      : 'px-3.5 py-2 text-label-lg';

  return (
    <button
      type={type}
      className={`inline-flex items-center justify-center gap-2 rounded font-label whitespace-nowrap shrink-0 transition-all duration-state-change ease-state-change disabled:opacity-50 disabled:cursor-not-allowed ${sizeClasses} ${
        VARIANT_CLASSES[variant] || VARIANT_CLASSES.primary
      } ${className}`}
      {...props}
    >
      {icon && <Icon name={icon} size={iconSize} />}
      <span>{children}</span>
    </button>
  );
}
