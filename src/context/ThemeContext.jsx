import React, { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Icon } from '../components/Icon';
import { wipe } from '../ui/wipe';

const THEME_MODE_KEY = 'reviewintel_theme';
const THEME_ID_KEY = 'reviewintel_theme_id';
const LAST_DARK_KEY = 'reviewintel_last_dark_theme';

export const THEMES = [
  {
    id: 'plum-gold',
    name: 'Plum & Gold',
    isDark: true,
    dots: ['#160A17', '#2A1830', '#E9B872'],
    bg: '#160A17',
    card: '#2A1830',
    accent: '#E9B872',
    text: '#F8F1F6',
  },
  {
    id: 'ocean-teal',
    name: 'Ocean Teal',
    isDark: true,
    dots: ['#071719', '#153236', '#53D6C5'],
    bg: '#071719',
    card: '#153236',
    accent: '#53D6C5',
    text: '#E9FAF7',
  },
  {
    id: 'emerald-noir',
    name: 'Emerald Noir',
    isDark: true,
    dots: ['#08140F', '#132B20', '#F0D9A0'],
    bg: '#08140F',
    card: '#132B20',
    accent: '#F0D9A0',
    text: '#F1F8F4',
  },
  {
    id: 'ember-spice',
    name: 'Ember Spice',
    isDark: true,
    dots: ['#1A0C08', '#381C14', '#FF986B'],
    bg: '#1A0C08',
    card: '#381C14',
    accent: '#FF986B',
    text: '#FFF1E8',
  },
  {
    id: 'arctic-glass',
    name: 'Arctic Glass',
    isDark: false,
    dots: ['#EDF3F8', '#FFFFFF', '#3978C6'],
    bg: '#EDF3F8',
    card: '#FFFFFF',
    accent: '#3978C6',
    text: '#17283D',
  },
];

const VALID_THEME_IDS = new Set(THEMES.map((t) => t.id));

function readInitialThemeId() {
  try {
    const savedId = localStorage.getItem(THEME_ID_KEY);
    if (savedId && VALID_THEME_IDS.has(savedId)) return savedId;
    const legacyMode = localStorage.getItem(THEME_MODE_KEY);
    if (legacyMode === 'light') return 'arctic-glass';
    return 'plum-gold';
  } catch {
    return 'plum-gold';
  }
}

function applyThemeToDom(themeId) {
  const meta = THEMES.find((t) => t.id === themeId) || THEMES[0];
  const root = document.documentElement;
  root.setAttribute('data-theme', meta.id);
  root.classList.toggle('dark', meta.isDark);
  root.style.colorScheme = meta.isDark ? 'dark' : 'light';
}

const ThemeContext = createContext({
  theme: 'dark',
  themeId: 'plum-gold',
  activeThemeId: 'plum-gold',
  setThemeId: () => {},
  previewTheme: () => {},
  clearPreview: () => {},
  toggleTheme: () => {},
});

export function ThemeProvider({ children }) {
  const [themeId, setThemeIdState] = useState(readInitialThemeId);
  const [previewId, setPreviewId] = useState(null);

  const effectiveId = previewId || themeId;
  const activeMeta = THEMES.find((t) => t.id === effectiveId) || THEMES[0];
  const theme = activeMeta.isDark ? 'dark' : 'light';

  useLayoutEffect(() => {
    applyThemeToDom(effectiveId);
  }, [effectiveId]);

  useEffect(() => {
    try {
      const meta = THEMES.find((t) => t.id === themeId) || THEMES[0];
      localStorage.setItem(THEME_ID_KEY, meta.id);
      localStorage.setItem(THEME_MODE_KEY, meta.isDark ? 'dark' : 'light');
      if (meta.isDark) {
        localStorage.setItem(LAST_DARK_KEY, meta.id);
      }
    } catch {
      // ignore storage errors
    }
  }, [themeId]);

  const setThemeId = useCallback((nextId) => {
    if (!VALID_THEME_IDS.has(nextId)) return;
    setPreviewId(null);
    setThemeIdState(nextId);
  }, []);

  const previewTheme = useCallback((nextId) => {
    if (!VALID_THEME_IDS.has(nextId)) return;
    setPreviewId(nextId);
  }, []);

  const clearPreview = useCallback(() => {
    setPreviewId(null);
  }, []);

  const toggleTheme = useCallback(() => {
    setPreviewId(null);
    setThemeIdState((prev) => {
      if (prev !== 'arctic-glass') return 'arctic-glass';
      try {
        const lastDark = localStorage.getItem(LAST_DARK_KEY);
        if (lastDark && VALID_THEME_IDS.has(lastDark) && lastDark !== 'arctic-glass') {
          return lastDark;
        }
      } catch {
        // ignore
      }
      return 'plum-gold';
    });
  }, []);

  return (
    <ThemeContext.Provider
      value={{
        theme,
        themeId,
        activeThemeId: effectiveId,
        setThemeId,
        previewTheme,
        clearPreview,
        toggleTheme,
      }}
    >
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  return useContext(ThemeContext);
}

export function ThemeToggle({ className = '' }) {
  const { theme, toggleTheme } = useTheme();
  const isDark = theme === 'dark';

  const handleToggle = (e) => {
    wipe(e.currentTarget, () => {
      flushSync(() => {
        toggleTheme();
      });
    });
  };

  return (
    <button
      type="button"
      onClick={handleToggle}
      aria-label={isDark ? 'Switch to light mode (Arctic Glass)' : 'Switch to dark mode'}
      title={isDark ? 'Switch to light mode (Arctic Glass)' : 'Switch to dark mode'}
      className={`inline-flex items-center justify-center w-9 h-9 rounded-full bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-primary)] hover:bg-[var(--accent-tint)] hover:text-[var(--accent-primary)] hover:border-[var(--accent-border)] transition-colors ${className}`}
    >
      <Icon name={isDark ? 'light_mode' : 'dark_mode'} size={18} />
    </button>
  );
}

export function ThemeSwitcher({ className = '' }) {
  const { themeId, setThemeId, previewTheme, clearPreview } = useTheme();
  const [open, setOpen] = useState(false);
  const containerRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const handlePointerDown = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        clearPreview();
        setOpen(false);
      }
    };
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        clearPreview();
        setOpen(false);
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, clearPreview]);

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <button
        type="button"
        onClick={() => {
          if (open) clearPreview();
          setOpen((prev) => !prev);
        }}
        aria-label="Choose dashboard theme"
        aria-expanded={open}
        title="Choose theme"
        className="inline-flex items-center justify-center w-9 h-9 rounded-full bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-primary)] hover:bg-[var(--accent-tint)] hover:text-[var(--accent-primary)] hover:border-[var(--accent-border)] transition-colors"
      >
        <Icon name="palette" size={18} />
      </button>

      {open && (
        <div
          role="menu"
          aria-label="Theme options"
          onMouseLeave={clearPreview}
          className="absolute right-0 mt-2 w-72 max-w-[90vw] rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] backdrop-blur-xl shadow-2xl p-2.5 z-50"
        >
          <div className="px-2 py-1.5 flex items-center justify-between border-b border-[var(--border-subtle)] mb-1.5">
            <span className="font-label text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
              Appearance Theme
            </span>
            <span className="text-[11px] text-[var(--text-secondary)]">Hover to preview</span>
          </div>

          <div className="flex flex-col gap-1">
            {THEMES.map((item) => {
              const isSelected = themeId === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="menuitemradio"
                  aria-checked={isSelected}
                  onMouseEnter={() => previewTheme(item.id)}
                  onFocus={() => previewTheme(item.id)}
                  onClick={() => {
                    setThemeId(item.id);
                    setOpen(false);
                  }}
                  className={`w-full flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-xl text-left transition-all duration-200 border ${
                    isSelected
                      ? 'border-[var(--accent-border)] bg-[var(--accent-tint)]'
                      : 'border-transparent hover:bg-[var(--accent-tint)]/60 hover:border-[var(--border-subtle)]'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    {/* Mini live preview swatch */}
                    <div
                      aria-hidden="true"
                      className="w-10 h-7 rounded-lg border border-white/15 shrink-0 p-1 flex flex-col justify-between shadow-inner"
                      style={{ backgroundColor: item.bg }}
                    >
                      <div className="flex items-center gap-1">
                        <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: item.accent }} />
                        <span className="h-1 flex-1 rounded-full opacity-70" style={{ backgroundColor: item.text }} />
                      </div>
                      <div className="h-2 rounded-sm" style={{ backgroundColor: item.card }} />
                    </div>

                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="font-label text-xs font-semibold text-[var(--text-primary)] truncate">
                          {item.name}
                        </span>
                        {!item.isDark && (
                          <span className="px-1.5 py-0.2 rounded text-[10px] font-medium bg-[var(--accent-tint)] text-[var(--accent-primary)]">
                            Light
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1 mt-1" aria-hidden="true">
                        {item.dots.map((dot) => (
                          <span
                            key={dot}
                            className="w-2.5 h-2.5 rounded-full border border-white/25"
                            style={{ backgroundColor: dot }}
                          />
                        ))}
                      </div>
                    </div>
                  </div>

                  {isSelected && (
                    <Icon name="check_circle" size={18} className="text-[var(--accent-primary)] shrink-0" />
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
