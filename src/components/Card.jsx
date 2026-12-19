import React from 'react';

export function Card({
  children,
  className = '',
  padding = 'p-6',
  interactive = false,
  as: Component = 'article',
}) {
  return (
    <Component
      className={`ri-card ${interactive ? 'ri-card-interactive' : ''} ${padding} ${className}`}
    >
      {children}
    </Component>
  );
}
