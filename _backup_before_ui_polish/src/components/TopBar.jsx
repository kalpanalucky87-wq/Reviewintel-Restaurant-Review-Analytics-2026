import React from 'react';
import { Icon } from './Icon';
import { Button } from './Button';

export function TopBar({
  title,
  onOpenMobile,
  showDatasetBadge = false,
  isLiveBackend = false,
  showRestaurantBadge = false,
  restaurants = [],
  activeRestaurantId,
  onSelectRestaurant,
  showAskAI = false,
  onAskAI,
  rightSlot = null,
}) {
  return (
    <header className="h-16 bg-light-surface-container-lowest border-b border-light-outline-variant px-4 sm:px-6 flex items-center justify-between gap-4 shrink-0">
      <div className="flex items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={onOpenMobile}
          aria-label="Open navigation"
          className="lg:hidden inline-flex items-center justify-center w-9 h-9 rounded border border-light-outline-variant text-light-on-surface hover:bg-light-surface-container-low transition-colors duration-state-change shrink-0"
        >
          <Icon name="menu" size={20} />
        </button>
        <h1 className="font-headline text-headline-md text-light-on-surface truncate">
          {title}
        </h1>
      </div>

      <div className="flex items-center gap-3 shrink-0">
        {showDatasetBadge && (
          <span className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-light-surface-container-low border border-light-outline-variant font-mono text-mono-sm text-light-on-surface-variant">
            {isLiveBackend ? 'ReviewIntel Live DB' : 'Synthetic Demo Dataset'}
          </span>
        )}

        {showRestaurantBadge && restaurants.length > 0 && (
          <div className="hidden md:flex items-center gap-1.5 px-2.5 py-1 rounded bg-light-surface-container-low border border-light-outline-variant">
            <Icon name="storefront" size={18} className="text-light-secondary shrink-0" />
            <select
              aria-label="Active restaurant"
              value={activeRestaurantId}
              onChange={(e) => onSelectRestaurant?.(e.target.value)}
              className="border-0 bg-transparent py-0.5 pl-0 pr-6 font-label text-label-lg text-light-on-surface focus:ring-0 cursor-pointer"
            >
              {restaurants.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.shortName}
                </option>
              ))}
            </select>
          </div>
        )}

        {rightSlot}

        {showAskAI && (
          <Button variant="violet" icon="auto_awesome" onClick={onAskAI}>
            Ask AI
          </Button>
        )}
      </div>
    </header>
  );
}
