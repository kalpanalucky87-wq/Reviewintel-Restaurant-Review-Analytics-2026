import React from 'react';

export function Card({ children, className = '', padding = 'p-5 sm:p-6', as: Component = 'article' }) {
  return (
    <Component
      className={`bg-white border border-orange-200/70 rounded-xl shadow-sm ${padding} ${className}`}
    >
      {children}
    </Component>
  );
}
