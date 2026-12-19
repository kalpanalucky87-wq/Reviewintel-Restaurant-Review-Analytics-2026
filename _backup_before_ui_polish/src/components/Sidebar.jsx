import React, { useEffect } from 'react';
import { NavLink } from 'react-router-dom';
import { NAV_ITEMS } from '../data/mockData';
import { Icon } from './Icon';

function SidebarContent({ onNavigate, user, onSignOut, onClose }) {
  return (
    <div className="flex flex-col justify-between h-full p-4 bg-light-primary text-light-on-primary">
      <div className="flex flex-col gap-6">
        <div className="flex items-center justify-between px-2 pt-1">
          <NavLink
            to="/dashboard"
            onClick={() => onClose?.()}
            className="flex items-center gap-3 text-left"
          >
            <div className="w-9 h-9 rounded bg-teal-accent flex items-center justify-center text-light-on-primary shrink-0">
              <Icon name="analytics" size={20} />
            </div>
            <div>
              <span className="font-headline text-title-lg text-light-on-primary block">
                ReviewIntel
              </span>
              <span className="font-body text-body-sm text-light-on-primary-container block">
                AI Analytics
              </span>
            </div>
          </NavLink>

          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close navigation"
              className="lg:hidden inline-flex items-center justify-center w-8 h-8 rounded text-light-on-primary-container hover:bg-light-primary-container hover:text-light-on-primary transition-colors duration-state-change"
            >
              <Icon name="close" size={20} />
            </button>
          )}
        </div>

        <nav aria-label="Primary Navigation" className="flex flex-col gap-1">
          {NAV_ITEMS.map((item) => (
            <NavLink
              key={item.id}
              to={`/${item.id}`}
              onClick={() => onClose?.()}
              className={({ isActive }) =>
                `w-full text-left flex items-center gap-3 px-3 py-2.5 rounded font-label text-label-lg transition-colors duration-state-change ease-state-change ${
                  isActive
                    ? 'bg-light-primary-container text-light-on-primary'
                    : 'text-light-on-primary-container hover:bg-light-primary-container hover:text-light-on-primary'
                }`
              }
            >
              {({ isActive }) => (
                <>
                  <Icon
                    name={item.icon}
                    size={20}
                    className={isActive ? 'text-teal-accent' : ''}
                  />
                  <span>{item.label}</span>
                </>
              )}
            </NavLink>
          ))}
        </nav>
      </div>

      <div className="flex flex-col gap-2">
        <button
          type="button"
          onClick={() => {
            onNavigate('settings');
            onClose?.();
          }}
          className="p-3 rounded bg-light-primary-container flex items-center gap-3 text-left hover:opacity-95 transition-opacity duration-state-change"
        >
          <div className="w-9 h-9 rounded-full bg-light-secondary text-light-on-secondary flex items-center justify-center font-label text-label-lg shrink-0">
            <span>{user.initials}</span>
          </div>
          <div className="min-w-0 flex-1">
            <span className="font-title text-title-md text-light-on-primary block truncate">
              {user.fullName}
            </span>
            <span className="font-body text-body-sm text-light-on-primary-container block truncate">
              {user.restaurantName}
            </span>
          </div>
        </button>
        <button
          type="button"
          onClick={() => {
            onSignOut();
            onClose?.();
          }}
          className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded text-light-on-primary-container hover:bg-light-primary-container hover:text-light-on-primary font-label text-label-sm transition-colors duration-state-change"
        >
          <Icon name="logout" size={16} />
          <span>Sign Out / Switch Account</span>
        </button>
      </div>
    </div>
  );
}

export function Sidebar({ activeView, onNavigate, user, onSignOut, mobileOpen, onCloseMobile }) {
  useEffect(() => {
    if (!mobileOpen) return undefined;
    const handleKey = (e) => {
      if (e.key === 'Escape') onCloseMobile();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [mobileOpen, onCloseMobile]);

  return (
    <>
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:shrink-0 min-h-screen sticky top-0 h-screen">
        <SidebarContent
          activeView={activeView}
          onNavigate={onNavigate}
          user={user}
          onSignOut={onSignOut}
        />
      </aside>

      {mobileOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden flex"
          role="dialog"
          aria-modal="true"
          aria-label="Mobile Navigation"
        >
          <div
            className="fixed inset-0 bg-light-primary/50 backdrop-blur-[1px]"
            onClick={onCloseMobile}
          />
          <aside className="relative z-10 w-64 max-w-[82vw] h-full shadow-lg transition-transform duration-surface-enter ease-surface-enter">
            <SidebarContent
              activeView={activeView}
              onNavigate={onNavigate}
              user={user}
              onSignOut={onSignOut}
              onClose={onCloseMobile}
            />
          </aside>
        </div>
      )}
    </>
  );
}
