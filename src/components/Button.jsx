import React from 'react';
import { Icon } from './Icon';

const VARIANT_CLASSES = {
  primary:
    'ri-btn-3d bg-[var(--accent-primary)] text-white hover:bg-[var(--accent-primary-hover)] shadow-sm',
  violet:
    'ri-btn-3d bg-[var(--accent-primary)] text-white hover:bg-[var(--accent-primary-hover)] shadow-sm',
  secondary:
    'ri-btn-3d ri-btn-3d-secondary bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-primary)] hover:bg-[var(--accent-tint)]',
  ghost:
    'text-[var(--text-secondary)] hover:bg-[var(--accent-tint)] hover:text-[var(--text-primary)]',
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
      ? 'px-3.5 py-1.5 text-label-sm'
      : 'px-4 py-2 text-label-lg';

  return (
    <button
      type={type}
      className={`inline-flex items-center justify-center gap-2 rounded-xl font-label whitespace-nowrap shrink-0 transition-all duration-state-change ease-state-change disabled:opacity-50 disabled:cursor-not-allowed ${sizeClasses} ${
        VARIANT_CLASSES[variant] || VARIANT_CLASSES.primary
      } ${className}`}
      {...props}
    >
      {icon && <Icon name={icon} size={iconSize} />}
      <span>{children}</span>
    </button>
  );
}
