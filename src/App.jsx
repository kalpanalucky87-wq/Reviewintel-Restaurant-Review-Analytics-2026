import React, { Suspense, lazy, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from 'react-router-dom';
import { Icon } from './components/Icon';
import { Button } from './components/Button';
import { ThemeSwitcher, ThemeToggle } from './context/ThemeContext';
import { TimeTravelProvider } from './context/TimeTravelContext';
import { ReviewsToInsightsBg } from './components/ReviewsToInsightsBg';
import { SectionErrorBoundary } from './components/SectionErrorBoundary';
import { RiaAssistant } from './components/RiaAssistant';
import { AssistantErrorBoundary } from './components/AssistantErrorBoundary';
import { getRatingTone } from './utils/colorCoding';
import {
  animateCardsStagger,
  animatePageIn,
  animatePageOut,
  animateSidebarPill,
} from './utils/gsapMotion';

const LoginPage = lazy(() => import('./pages/LoginPage').then((m) => ({ default: m.LoginPage })));
const DashboardPage = lazy(() => import('./pages/DashboardPage').then((m) => ({ default: m.DashboardPage })));
const ReviewExplorerPage = lazy(() => import('./pages/ReviewExplorerPage').then((m) => ({ default: m.ReviewExplorerPage })));
const SentimentAnalysisPage = lazy(() => import('./pages/SentimentAnalysisPage').then((m) => ({ default: m.SentimentAnalysisPage })));
const AIAssistantPage = lazy(() => import('./pages/AIAssistantPage').then((m) => ({ default: m.AIAssistantPage })));
const AgenticAIPage = lazy(() => import('./pages/AgenticAIPage').then((m) => ({ default: m.AgenticAIPage })));
const ReportsPage = lazy(() => import('./pages/ReportsPage').then((m) => ({ default: m.ReportsPage })));
const MenuIntelligencePage = lazy(() => import('./pages/MenuIntelligencePage').then((m) => ({ default: m.MenuIntelligencePage })));
const AmbiencePage = lazy(() => import('./pages/AmbiencePage').then((m) => ({ default: m.AmbiencePage })));
const BusinessHealthPage = lazy(() => import('./pages/BusinessHealthPage').then((m) => ({ default: m.BusinessHealthPage })));
const RecommendationsPage = lazy(() => import('./pages/RecommendationsPage').then((m) => ({ default: m.RecommendationsPage })));
const CompetitorsPage = lazy(() => import('./pages/CompetitorsPage').then((m) => ({ default: m.CompetitorsPage })));
const ReviewQualityPage = lazy(() => import('./pages/ReviewQualityPage').then((m) => ({ default: m.ReviewQualityPage })));
const OffersPage = lazy(() => import('./pages/OffersPage').then((m) => ({ default: m.OffersPage })));
const NotificationsPage = lazy(() => import('./pages/NotificationsPage').then((m) => ({ default: m.NotificationsPage })));
const SettingsPage = lazy(() => import('./pages/SettingsPage').then((m) => ({ default: m.SettingsPage })));

function PageLoader() {
  return (
    <div className="ri-card p-6 sm:p-8 flex flex-col gap-4" role="status" aria-live="polite">
      <div className="flex items-center gap-3">
        <span className="w-2.5 h-2.5 rounded-full bg-[var(--accent-primary)] animate-pulse" />
        <span className="font-label text-label-lg text-[var(--text-primary)]">
          Analyzing restaurant reviews...
        </span>
        <span className="font-body text-body-sm text-[var(--text-secondary)]">
          Generating insights
        </span>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="h-20 rounded-xl ri-shimmer bg-[var(--border-subtle)]/40" />
        <div className="h-20 rounded-xl ri-shimmer bg-[var(--border-subtle)]/40" />
        <div className="h-20 rounded-xl ri-shimmer bg-[var(--border-subtle)]/40" />
      </div>
    </div>
  );
}
import {
  clearStoredSession,
  fetchDashboardSummaryApi,
  fetchMeApi,
  fetchRestaurantsApi,
  fetchUnreadNotificationsCountApi,
  getStoredToken,
  getStoredUser,
  logoutApi,
} from './api/client';

// Satisfaction Trends (date-based) is intentionally hidden because Zomato reviews lack dates.
const TABS = [
  { id: 'dashboard', label: 'Overview', icon: 'dashboard' },
  { id: 'explorer', label: 'Reviews', icon: 'rate_review' },
  { id: 'assistant', label: 'Ask AI', icon: 'auto_awesome' },
  { id: 'agentic', label: 'Agentic AI', icon: 'smart_toy' },
  { id: 'reports', label: 'Reports', icon: 'assessment' },
  { id: 'offers', label: 'Offers', icon: 'local_offer' },
  { id: 'menu', label: 'Menu Intelligence', icon: 'restaurant_menu' },
  { id: 'health', label: 'Business Health', icon: 'health_and_safety' },
  { id: 'recommendations', label: 'Recommendations', icon: 'lightbulb' },
  { id: 'competitors', label: 'Competitors', icon: 'compare_arrows' },
  { id: 'quality', label: 'Review Quality', icon: 'verified_user' },
];

const CUISINE_BY_KEYWORD = [
  ['biriyani', ['Biryani', 'North Indian', 'Mughlai']],
  ['biryani', ['Biryani', 'North Indian', 'Mughlai']],
  ['pizza', ['Pizza', 'Italian', 'Fast Food']],
  ['brew', ['Continental', 'North Indian', 'Finger Food']],
  ['box8', ['North Indian', 'Biryani', 'Meals']],
  ['marwa', ['North Indian', 'Mughlai', 'Chinese']],
  ['thindi', ['South Indian', 'Street Food']],
  ['cafe', ['Cafe', 'Beverages', 'Desserts']],
];

function getRestaurantCuisines(restaurant) {
  if (Array.isArray(restaurant?.cuisines) && restaurant.cuisines.length > 0) {
    return restaurant.cuisines;
  }
  if (typeof restaurant?.cuisines === 'string' && restaurant.cuisines.trim()) {
    return restaurant.cuisines.split(',').map((c) => c.trim()).filter(Boolean);
  }
  const lower = (restaurant?.name || '').toLowerCase();
  for (const [kw, list] of CUISINE_BY_KEYWORD) {
    if (lower.includes(kw)) return list;
  }
  return ['Zomato Listing'];
}

const VALID_VIEWS = new Set([
  'dashboard',
  'explorer',
  'assistant',
  'agentic',
  'reports',
  'offers',
  'menu',
  'ambience',
  'health',
  'recommendations',
  'competitors',
  'quality',
  'notifications',
  'settings',
  'login',
]);

function SidebarNav({ activeView, restaurants, onNavigate, onCloseMobile }) {
  const navRef = useRef(null);
  const pillRef = useRef(null);
  const prevPosRef = useRef(null);

  useLayoutEffect(() => {
    animateSidebarPill(pillRef.current, navRef.current, activeView, prevPosRef);
  }, [activeView]);

  useEffect(() => {
    const navEl = navRef.current;
    if (!navEl) return undefined;
    const syncPos = () => {
      const targetBtn = navEl.querySelector(`[data-nav-id="${activeView}"]`);
      if (!targetBtn || !pillRef.current) return;
      pillRef.current.style.top = `${targetBtn.offsetTop}px`;
      pillRef.current.style.height = `${targetBtn.offsetHeight}px`;
      prevPosRef.current = { top: targetBtn.offsetTop, height: targetBtn.offsetHeight };
    };
    let ro = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(syncPos);
      ro.observe(navEl);
    }
    window.addEventListener('resize', syncPos);
    return () => {
      if (ro) ro.disconnect();
      window.removeEventListener('resize', syncPos);
    };
  }, [activeView]);

  return (
    <div className="flex flex-col h-full">
      <div className="px-4 py-3 min-h-[4.25rem] flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] shrink-0">
        <button
          type="button"
          onClick={() => onNavigate('dashboard')}
          className="flex items-center gap-3 text-left min-w-0 flex-1"
        >
          <div
            className="w-10 h-10 rounded-xl flex items-center justify-center text-[#F8F1F6] shrink-0 shadow-sm border border-[#E9B872]/45"
            style={{ background: 'linear-gradient(135deg, #2A1230 0%, #5B2163 65%, #E9B872 140%)' }}
          >
            <Icon name="restaurant" size={20} className="shrink-0 text-[#E9B872]" />
          </div>
          <div className="min-w-0">
            <span className="font-headline text-title-lg text-[var(--text-primary)] block truncate">
              ReviewIntel
            </span>
            <span className="font-label text-[11px] text-[var(--text-secondary)] block truncate">
              Analytics Suite
            </span>
          </div>
        </button>
        <button
          type="button"
          onClick={onCloseMobile}
          className="lg:hidden p-1.5 rounded-lg text-[var(--text-secondary)] hover:bg-[var(--accent-tint)] shrink-0"
          aria-label="Close navigation menu"
        >
          <Icon name="close" size={20} className="shrink-0" />
        </button>
      </div>

      <nav
        ref={navRef}
        aria-label="Restaurant sections"
        className="relative flex-1 overflow-y-auto overflow-x-hidden px-3 py-4 flex flex-col gap-1"
      >
        <div
          ref={pillRef}
          aria-hidden="true"
          className="ri-sidebar-pill pointer-events-none absolute left-3 right-3 rounded-xl z-0 opacity-0"
        />
        {TABS.map((tab) => {
          const isActive = activeView === tab.id;
          return (
            <button
              key={tab.id}
              data-nav-id={tab.id}
              type="button"
              onClick={() => onNavigate(tab.id)}
              className={`relative z-10 w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl font-label text-label-lg text-left transition-colors duration-200 ${
                isActive
                  ? 'ri-sidebar-active-text font-semibold'
                  : 'text-[var(--text-secondary)] hover:bg-[var(--accent-tint)] hover:text-[var(--accent-primary)]'
              }`}
            >
              <Icon
                name={tab.icon}
                size={19}
                className={`shrink-0 ${isActive ? 'text-current' : ''}`}
              />
              <span className="truncate">{tab.label}</span>
            </button>
          );
        })}
      </nav>

      <div className="p-3 border-t border-[var(--border-subtle)] shrink-0 flex flex-col gap-2.5">
        <div className="px-3 py-2 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] flex items-center justify-between gap-2 text-[11px]">
          <span className="inline-flex items-center gap-1.5 text-[var(--text-primary)] font-medium truncate">
            <span
              className="w-2 h-2 rounded-full shrink-0"
              style={{
                backgroundColor: restaurants.length > 0 ? 'var(--positive)' : 'var(--neutral)',
              }}
            />
            {restaurants.length > 0 ? 'Zomato DB Connected' : 'Connecting...'}
          </span>
          <span className="text-[var(--text-secondary)] tabular-nums shrink-0">
            {restaurants.length} {restaurants.length === 1 ? 'listing' : 'listings'}
          </span>
        </div>
        <button
          type="button"
          onClick={() => onNavigate('settings')}
          className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl font-label text-label-lg text-left transition-all duration-state-change ${
            activeView === 'settings'
              ? 'ri-sidebar-active bg-[var(--accent-primary)] text-white shadow-sm'
              : 'text-[var(--text-secondary)] hover:bg-[var(--accent-tint)] hover:text-[var(--accent-primary)]'
          }`}
        >
          <Icon name="settings" size={19} className="shrink-0" />
          <span className="truncate">Settings &amp; Profile</span>
        </button>
      </div>
    </div>
  );
}

export default function App() {
  const location = useLocation();
  const routerNavigate = useNavigate();

  const [authChecking, setAuthChecking] = useState(() => Boolean(getStoredToken()));
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [user, setUser] = useState(() => getStoredUser());
  const [allRestaurants, setAllRestaurants] = useState([]);
  const [restaurants, setRestaurants] = useState([]);
  const [restaurantSearch, setRestaurantSearch] = useState('');
  const [searchingRestaurants, setSearchingRestaurants] = useState(false);
  const [restaurantSearchNotice, setRestaurantSearchNotice] = useState('');
  const [restaurantId, setRestaurantId] = useState('');
  const [dashboardSummary, setDashboardSummary] = useState(null);
  const [loadingSummary, setLoadingSummary] = useState(false);
  const [explorerAspect, setExplorerAspect] = useState('All Aspects (8)');
  const [explorerReviewIds, setExplorerReviewIds] = useState([]);
  const [assistantQuery, setAssistantQuery] = useState('');
  const [pendingOfferReplyText, setPendingOfferReplyText] = useState('');
  const [pendingOfferPrefill, setPendingOfferPrefill] = useState(null);
  const [refreshTick, setRefreshTick] = useState(0);
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [refreshFeedback, setRefreshFeedback] = useState(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [displayLocation, setDisplayLocation] = useState(location);
  const pageContentRef = useRef(null);
  const hasMountedRef = useRef(false);

  useEffect(() => {
    setMobileMenuOpen(false);
  }, [location.pathname]);

  // Smooth GSAP route exit -> swap -> entrance + card stagger
  useEffect(() => {
    if (location.pathname === displayLocation.pathname) return undefined;
    let cancelled = false;
    const el = pageContentRef.current;
    animatePageOut(el).then(() => {
      if (!cancelled) {
        setDisplayLocation(location);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [location, displayLocation.pathname]);

  useLayoutEffect(() => {
    const el = pageContentRef.current;
    if (!el) return undefined;
    if (hasMountedRef.current) {
      animatePageIn(el);
    } else {
      hasMountedRef.current = true;
    }
    const raf = requestAnimationFrame(() => {
      animateCardsStagger(el);
    });
    return () => cancelAnimationFrame(raf);
  }, [displayLocation.pathname, refreshTick]);

  useEffect(() => {
    if (!refreshFeedback || refreshFeedback.type === 'loading') return undefined;
    const timer = setTimeout(() => setRefreshFeedback(null), 3200);
    return () => clearTimeout(timer);
  }, [refreshFeedback]);

  const syncBackendSession = useCallback(async (searchTerm = '') => {
    const token = getStoredToken();
    if (!token) {
      setIsAuthenticated(false);
      setUser(null);
      setAllRestaurants([]);
      setRestaurants([]);
      setRestaurantId('');
      setDashboardSummary(null);
      setAuthChecking(false);
      return false;
    }
    try {
      const me = await fetchMeApi();
      setUser(me);
      setIsAuthenticated(true);

      try {
        const apiRestaurants = await fetchRestaurantsApi(searchTerm);
        setAllRestaurants(apiRestaurants);
        setRestaurants(apiRestaurants);
        setRestaurantSearchNotice('');
        if (apiRestaurants.length > 0) {
          setRestaurantId((prev) =>
            apiRestaurants.some((r) => r.id === prev) ? prev : apiRestaurants[0].id
          );
        } else {
          setRestaurantId('');
        }
      } catch (restErr) {
        console.error('[Session] Failed to load /api/restaurants:', restErr);
        setAllRestaurants([]);
        setRestaurants([]);
        setRestaurantId('');
        setRestaurantSearchNotice(
          restErr?.message || 'Unable to load restaurants from backend database.'
        );
      }
      return true;
    } catch (err) {
      console.error('[Auth] /api/auth/me failed:', err?.status, err?.message || err);
      if (err?.status === 401) {
        clearStoredSession();
      }
      setIsAuthenticated(false);
      setUser(null);
      setAllRestaurants([]);
      setRestaurants([]);
      setRestaurantId('');
      setDashboardSummary(null);
      return false;
    } finally {
      setAuthChecking(false);
    }
  }, []);

  useEffect(() => {
    syncBackendSession();
  }, [syncBackendSession]);

  useEffect(() => {
    let cancelled = false;
    async function loadSummary() {
      if (!isAuthenticated || !restaurantId) {
        setDashboardSummary(null);
        return;
      }
      setLoadingSummary(true);
      try {
        const data = await fetchDashboardSummaryApi(restaurantId);
        if (!cancelled) {
          setDashboardSummary(data);
        }
      } catch {
        if (!cancelled) {
          setDashboardSummary(null);
        }
      } finally {
        if (!cancelled) {
          setLoadingSummary(false);
        }
      }
    }
    loadSummary();
    return () => {
      cancelled = true;
    };
  }, [isAuthenticated, restaurantId, refreshTick]);

  useEffect(() => {
    let cancelled = false;
    if (!isAuthenticated) {
      setUnreadNotifications(0);
      return undefined;
    }
    fetchUnreadNotificationsCountApi(restaurantId)
      .then((res) => {
        if (!cancelled) {
          setUnreadNotifications(Number(res?.unread_count ?? 0));
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [isAuthenticated, restaurantId, refreshTick]);

  const filterRestaurantsLocal = useCallback((list, rawQuery) => {
    const q = (rawQuery || '').trim().replace(/\s+/g, ' ').toLowerCase();
    if (!q) return list;
    return list.filter((r) => {
      const name = (r.name || '').toLowerCase();
      const shortName = (r.shortName || '').toLowerCase();
      const region = (r.region || '').toLowerCase();
      return name.includes(q) || shortName.includes(q) || region.includes(q);
    });
  }, []);

  const applyRestaurantSearch = useCallback(
    async (rawQuery, { autoSelectSingle = false } = {}) => {
      if (!isAuthenticated) return;
      const normalized = (rawQuery || '').trim().replace(/\s+/g, ' ');
      if (!normalized) {
        setRestaurants(allRestaurants);
        setRestaurantSearchNotice('');
        setSearchingRestaurants(false);
        return;
      }

      const localMatches = filterRestaurantsLocal(allRestaurants, normalized);
      if (localMatches.length > 0) {
        setRestaurants(localMatches);
        setRestaurantSearchNotice('');
        setSearchingRestaurants(false);
        if (autoSelectSingle && localMatches.length === 1) {
          setRestaurantId(localMatches[0].id);
        } else if (autoSelectSingle && !localMatches.some((r) => r.id === restaurantId)) {
          setRestaurantId(localMatches[0].id);
        }
        return;
      }

      setSearchingRestaurants(true);
      try {
        const apiMatches = await fetchRestaurantsApi(normalized);
        if (apiMatches.length > 0) {
          setRestaurants(apiMatches);
          setRestaurantSearchNotice('');
          if (autoSelectSingle && apiMatches.length === 1) {
            setRestaurantId(apiMatches[0].id);
          } else if (autoSelectSingle && !apiMatches.some((r) => r.id === restaurantId)) {
            setRestaurantId(apiMatches[0].id);
          }
        } else {
          setRestaurantSearchNotice('No restaurants found');
        }
      } catch {
        setRestaurantSearchNotice('Unable to search restaurants right now');
      } finally {
        setSearchingRestaurants(false);
      }
    },
    [allRestaurants, filterRestaurantsLocal, isAuthenticated, restaurantId]
  );

  useEffect(() => {
    if (!isAuthenticated) return undefined;
    const normalized = restaurantSearch.trim().replace(/\s+/g, ' ');
    if (!normalized) {
      setRestaurants(allRestaurants);
      setRestaurantSearchNotice('');
      setSearchingRestaurants(false);
      return undefined;
    }
    const timer = setTimeout(() => {
      applyRestaurantSearch(restaurantSearch, { autoSelectSingle: false });
    }, 250);
    return () => clearTimeout(timer);
  }, [restaurantSearch, allRestaurants, isAuthenticated, applyRestaurantSearch]);

  const handleRestaurantSearchSubmit = async (e) => {
    e.preventDefault();
    await applyRestaurantSearch(restaurantSearch, { autoSelectSingle: true });
  };

  const handleClearRestaurantSearch = () => {
    setRestaurantSearch('');
    setRestaurants(allRestaurants);
    setRestaurantSearchNotice('');
    setSearchingRestaurants(false);
  };

  const handleSignOut = async () => {
    await logoutApi();
    try {
      sessionStorage.removeItem('kalpa_greeted');
    } catch {
      // ignore
    }
    setIsAuthenticated(false);
    setUser(null);
    setRestaurants([]);
    setRestaurantId('');
    setDashboardSummary(null);
    routerNavigate('/login', { replace: true });
  };

  const activeSegment = location.pathname.replace(/^\//, '').split('/')[0] || 'dashboard';
  const activeView = VALID_VIEWS.has(activeSegment) ? activeSegment : 'dashboard';

  const navigate = (viewId) => {
    routerNavigate(`/${viewId}`);
  };

  useEffect(() => {
    const handleGlobalSearchShortcut = (e) => {
      if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 'k' || e.altKey || e.shiftKey) {
        return;
      }
      const tag = document.activeElement?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || document.activeElement?.isContentEditable) {
        return;
      }
      const target =
        document.querySelector('input[type="search"]') ||
        document.querySelector('input[placeholder*="Search" i]') ||
        document.getElementById('restaurant-select');
      if (target) {
        e.preventDefault();
        target.focus();
        if (typeof target.select === 'function') target.select();
      }
    };
    window.addEventListener('keydown', handleGlobalSearchShortcut);
    return () => window.removeEventListener('keydown', handleGlobalSearchShortcut);
  }, []);

  if (authChecking) {
    return (
      <div className="min-h-screen bg-[var(--bg-page)] flex items-center justify-center p-6">
        <div className="ri-card px-6 py-4 font-body text-body-md text-[var(--text-secondary)]">
          Verifying session...
        </div>
      </div>
    );
  }

  if (!isAuthenticated) {
    if (activeView !== 'login') {
      return <Navigate to="/login" replace />;
    }
    return (
      <>
        <Suspense fallback={<PageLoader />}>
          <LoginPage
            onAuthenticated={async (authenticatedUser) => {
              setUser(authenticatedUser);
              setIsAuthenticated(true);
              await syncBackendSession();
              routerNavigate('/dashboard', { replace: true });
            }}
          />
        </Suspense>
        <RiaAssistant restaurantName="ReviewIntel Public Assistant" />
      </>
    );
  }

  if (activeView === 'login') {
    return <Navigate to="/dashboard" replace />;
  }

  const activeRestaurant =
    restaurants.find((r) => r.id === restaurantId) ||
    allRestaurants.find((r) => r.id === restaurantId) ||
    restaurants[0] ||
    null;
  const activeStats = dashboardSummary?.restaurant || activeRestaurant || {
    name: 'Select a Restaurant',
    shortName: 'Select a Restaurant',
    region: 'Bangalore',
    totalReviews: 0,
    avgRating: 0,
  };
  const cuisines = getRestaurantCuisines(activeStats);

  const handleInspectAspect = (aspect) => {
    setExplorerAspect(aspect);
    navigate('explorer');
  };

  const handleAskAI = (query = '') => {
    if (query) setAssistantQuery(query);
    navigate('assistant');
  };

  const handleRefresh = async () => {
    if (isRefreshing) return;
    setIsRefreshing(true);
    setRefreshFeedback({ type: 'loading', message: 'Analyzing restaurant reviews...' });
    try {
      await animatePageOut(pageContentRef.current);
      const ok = await syncBackendSession(restaurantSearch);
      if (ok === false) {
        animatePageIn(pageContentRef.current);
        setRefreshFeedback({
          type: 'error',
          message: 'Could not reach server. Showing previous data.',
        });
      } else {
        setRefreshTick((t) => t + 1);
        setRefreshFeedback({
          type: 'success',
          message: 'Dashboard data refreshed',
        });
      }
    } catch (err) {
      animatePageIn(pageContentRef.current);
      setRefreshFeedback({
        type: 'error',
        message: err?.message || 'Refresh failed. Showing previous data.',
      });
    } finally {
      setIsRefreshing(false);
    }
  };

  return (
    <div className="relative min-h-screen bg-[var(--bg-page)] text-[var(--text-primary)] flex">
      <ReviewsToInsightsBg intensity={activeView === 'dashboard' ? 'light' : 'faint'} />
      {/* Desktop Left Sidebar */}
      <aside className="ri-sidebar relative z-10 hidden lg:flex lg:flex-col lg:w-64 lg:shrink-0 lg:sticky lg:top-3 lg:my-3 lg:ml-3 lg:h-[calc(100vh-1.5rem)] lg:rounded-2xl bg-[var(--sidebar)] border-r border-[var(--border-subtle)] overflow-hidden">
        <SectionErrorBoundary name="Navigation Sidebar">
          <SidebarNav
            activeView={activeView}
            restaurants={restaurants}
            onNavigate={navigate}
            onCloseMobile={() => setMobileMenuOpen(false)}
          />
        </SectionErrorBoundary>
      </aside>

      {/* Mobile Drawer Sidebar */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/50 backdrop-blur-[1px]"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="ri-sidebar relative z-10 w-72 max-w-[82vw] h-full rounded-r-2xl bg-[var(--sidebar)] border-r border-[var(--border-subtle)] shadow-xl overflow-hidden">
            <SectionErrorBoundary name="Mobile Navigation">
              <SidebarNav
                activeView={activeView}
                restaurants={restaurants}
                onNavigate={navigate}
                onCloseMobile={() => setMobileMenuOpen(false)}
              />
            </SectionErrorBoundary>
          </aside>
        </div>
      )}

      <div className="relative z-10 flex-1 min-w-0 flex flex-col">
        {/* Compact Top Bar */}
        <header className="sticky top-0 z-30 bg-[var(--bg-header)] backdrop-blur-sm border-b border-[var(--border-subtle)]">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                className="lg:hidden inline-flex items-center justify-center w-9 h-9 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-primary)] hover:bg-[var(--accent-tint)]"
                aria-label="Open navigation menu"
              >
                <Icon name="menu" size={20} />
              </button>
              <span className="font-headline text-title-lg text-[var(--text-primary)] truncate">
                {activeView === 'settings'
                  ? 'Settings & Profile'
                  : activeView === 'notifications'
                    ? 'Notifications'
                    : TABS.find((t) => t.id === activeView)?.label || 'Overview'}
              </span>
            </div>

            <div className="flex items-center gap-2.5 shrink-0">
              {refreshFeedback && (
                <span
                  role="status"
                  aria-live="polite"
                  className={`hidden md:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-label border ${
                    refreshFeedback.type === 'error'
                      ? 'bg-[var(--sentiment-negative-bg)] text-[var(--sentiment-negative)] border-[var(--sentiment-negative)]/30'
                      : refreshFeedback.type === 'success'
                        ? 'bg-[var(--sentiment-positive-bg)] text-[var(--sentiment-positive)] border-[var(--sentiment-positive)]/30'
                        : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)] border-[var(--border-subtle)]'
                  }`}
                >
                  {refreshFeedback.message}
                </span>
              )}
              <button
                type="button"
                onClick={handleRefresh}
                disabled={isRefreshing}
                aria-label="Refresh dashboard data"
                title="Refresh data"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] hover:bg-[var(--accent-tint)] disabled:opacity-60 text-[var(--text-primary)] font-label text-label-sm transition-colors"
              >
                <Icon
                  name="refresh"
                  size={16}
                  className={isRefreshing ? 'animate-spin' : ''}
                />
                <span className="hidden sm:inline">
                  {isRefreshing ? 'Refreshing...' : 'Refresh'}
                </span>
              </button>
              <SectionErrorBoundary name="Theme Switcher" compact>
                <ThemeSwitcher />
              </SectionErrorBoundary>
              <ThemeToggle />
              <button
                type="button"
                onClick={() => navigate('notifications')}
                aria-label={`Notifications (${unreadNotifications} unread)`}
                title="Notifications"
                className={`relative inline-flex items-center justify-center w-9 h-9 rounded-full border transition-colors ${
                  activeView === 'notifications'
                    ? 'bg-[var(--accent)] text-[var(--bg)] border-[var(--accent)]'
                    : 'bg-[var(--bg-elevated)] border-[var(--border-subtle)] text-[var(--text-primary)] hover:bg-[var(--accent-tint)] hover:text-[var(--accent-primary)] hover:border-[var(--accent-border)]'
                }`}
              >
                <Icon name="notifications" size={18} />
                {unreadNotifications > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-[var(--sentiment-negative)] text-white font-mono text-[10px] font-bold flex items-center justify-center leading-none shadow">
                    {unreadNotifications > 99 ? '99+' : unreadNotifications}
                  </span>
                )}
              </button>
              {user && (
                <button
                  type="button"
                  onClick={() => navigate('settings')}
                  className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-[var(--bg-elevated)] border border-[var(--border-subtle)] hover:bg-[var(--accent-tint)] text-[var(--text-primary)] transition-colors"
                  title="Settings & Profile"
                >
                  <span className="w-6 h-6 rounded-full bg-[var(--accent-primary)] text-white font-label text-label-sm flex items-center justify-center shrink-0">
                    {user.initials}
                  </span>
                  <span className="hidden sm:inline font-label text-label-lg truncate max-w-[140px]">
                    {user.fullName}
                  </span>
                </button>
              )}

              <Button
                variant="secondary"
                size="sm"
                icon="logout"
                onClick={handleSignOut}
                aria-label="Sign out"
              >
                Logout
              </Button>
            </div>
          </div>
        </header>

        <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 pb-28 flex flex-col gap-6">
          {activeView !== 'settings' && (
            /* Coloured Maroon-to-Orange Header Banner */
            <section className="ri-hero p-6 sm:p-7">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
                <div className="flex flex-col gap-3 min-w-0">
                  <div className="flex flex-wrap items-center gap-3">
                    <h1 className="font-headline text-2xl sm:text-[26px] font-bold tracking-tight text-white break-words">
                      {activeStats.name}
                    </h1>
                    {(() => {
                      const heroTone = getRatingTone(activeStats.avgRating, activeStats.totalReviews);
                      return (
                        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-black/35 backdrop-blur-sm border border-white/25 text-white font-label text-label-sm tabular-nums shrink-0">
                          <span
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{ backgroundColor: heroTone.color }}
                          />
                          <Icon name="star" size={15} style={{ color: heroTone.color }} />
                          <span>
                            {heroTone.label}
                          </span>
                        </span>
                      );
                    })()}
                  </div>

                  <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-white/85 font-body text-body-md">
                    <span className="inline-flex items-center gap-1.5">
                      <Icon name="location_on" size={17} className="text-[#fed7aa] shrink-0" />
                      <span>{activeStats.region}</span>
                    </span>
                    <span className="inline-flex items-center gap-1.5 tabular-nums">
                      <Icon name="forum" size={16} className="text-[#fed7aa] shrink-0" />
                      <span>
                        {loadingSummary
                          ? 'Loading...'
                          : `${(activeStats.totalReviews ?? 0).toLocaleString()} reviews`}
                      </span>
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-0.5">
                    {cuisines.map((cuisine) => (
                      <span
                        key={cuisine}
                        className="px-3 py-0.5 rounded-full bg-white/15 border border-white/25 text-white font-label text-label-sm backdrop-blur-sm"
                      >
                        {cuisine}
                      </span>
                    ))}
                  </div>
                </div>

                {/* Search & Select Restaurant */}
                <div className="flex flex-col gap-2.5 sm:min-w-[300px] shrink-0">
                  <form onSubmit={handleRestaurantSearchSubmit} className="flex gap-2">
                    <div className="relative flex-1">
                      <input
                        type="text"
                        value={restaurantSearch}
                        onChange={(e) => setRestaurantSearch(e.target.value)}
                        placeholder="Search restaurants..."
                        aria-label="Search Zomato restaurants"
                        className="w-full px-3.5 py-2 pr-8 rounded-xl bg-[var(--bg-elevated)] border border-white/25 font-body text-body-md text-[var(--text-primary)] placeholder:text-[var(--text-secondary)]/70 focus:outline-none focus:border-[#fed7aa] focus:ring-2 focus:ring-[#fed7aa]/80"
                      />
                      {restaurantSearch && (
                        <button
                          type="button"
                          onClick={handleClearRestaurantSearch}
                          aria-label="Clear restaurant search"
                          className="absolute right-2 top-1/2 -translate-y-1/2 w-5 h-5 rounded-full flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-black/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#fed7aa]"
                        >
                          <Icon name="close" size={14} />
                        </button>
                      )}
                    </div>
                    <button
                      type="submit"
                      disabled={searchingRestaurants}
                      className="px-4 py-2 rounded-xl bg-[#ea580c] hover:bg-[#c2410c] disabled:opacity-70 text-white font-label text-label-sm shadow-sm transition-colors shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#fed7aa] focus-visible:ring-offset-1 focus-visible:ring-offset-[#5c1623]"
                    >
                      {searchingRestaurants ? 'Finding...' : 'Find'}
                    </button>
                  </form>

                  {restaurantSearchNotice && (
                    <p role="status" className="font-body text-body-sm text-[#fed7aa]">
                      {restaurantSearchNotice}
                    </p>
                  )}

                  <div className="flex flex-col gap-1">
                    <label
                      htmlFor="restaurant-select"
                      className="font-label text-label-sm text-white/85"
                    >
                      Select Restaurant ({restaurants.length})
                    </label>
                    <select
                      id="restaurant-select"
                      aria-label="Active restaurant"
                      value={restaurantId}
                      onChange={(e) => setRestaurantId(e.target.value)}
                      className="w-full px-3.5 py-2 rounded-xl bg-[var(--bg-elevated)] border border-white/25 font-body text-body-md text-[var(--text-primary)] focus:border-[#fed7aa] focus:ring-1 focus:ring-[#fed7aa] cursor-pointer"
                    >
                      {restaurants.length === 0 ? (
                        <option value="">No restaurants found</option>
                      ) : (
                        restaurants.map((r) => (
                          <option key={r.id} value={r.id}>
                            {r.shortName}
                          </option>
                        ))
                      )}
                    </select>
                  </div>
                </div>
              </div>
            </section>
          )}

        {/* Active Tab / Page Content */}
        <TimeTravelProvider restaurantId={restaurantId}>
        <SectionErrorBoundary name="Page View">
        <Suspense fallback={<PageLoader />}>
        <div ref={pageContentRef} key={refreshTick}>
        <Routes location={displayLocation}>
          <Route path="/" element={<Navigate to="/dashboard" replace />} />
          <Route
            path="/dashboard"
            element={
              <div className="flex flex-col gap-6">
                <SectionErrorBoundary name="Dashboard Overview">
                  <DashboardPage
                    restaurant={activeRestaurant}
                    summaryData={dashboardSummary}
                    loading={loadingSummary}
                    onNavigate={navigate}
                    onInspectAspect={handleInspectAspect}
                  />
                </SectionErrorBoundary>
                <SectionErrorBoundary name="Sentiment Analysis">
                  <SentimentAnalysisPage
                    restaurantId={restaurantId}
                    onInspectAspect={handleInspectAspect}
                  />
                </SectionErrorBoundary>
              </div>
            }
          />
          <Route
            path="/explorer"
            element={
              <ReviewExplorerPage
                restaurantId={restaurantId}
                initialAspect={explorerAspect}
                initialReviewIds={explorerReviewIds}
                onClearReviewIds={() => setExplorerReviewIds([])}
                pendingOfferText={pendingOfferReplyText}
                onClearPendingOffer={() => setPendingOfferReplyText('')}
                onAskAboutReview={(q) => handleAskAI(q)}
                onReviewsChanged={() => setRefreshTick((t) => t + 1)}
              />
            }
          />
          <Route
            path="/assistant"
            element={
              <AssistantErrorBoundary>
                <AIAssistantPage
                  restaurantId={restaurantId}
                  restaurantName={activeRestaurant?.shortName || activeRestaurant?.name}
                  initialQuery={assistantQuery}
                  onInspectReview={() => navigate('explorer')}
                />
              </AssistantErrorBoundary>
            }
          />
          <Route
            path="/agentic"
            element={
              <AgenticAIPage
                restaurantId={restaurantId}
                restaurantName={activeRestaurant?.shortName || activeRestaurant?.name}
              />
            }
          />
          <Route
            path="/reports"
            element={
              <ReportsPage
                restaurantId={restaurantId}
                restaurantName={activeRestaurant?.shortName || activeRestaurant?.name}
                onFeedbackSubmitted={() => setRefreshTick((t) => t + 1)}
                onNavigateExplorer={() => navigate('explorer')}
              />
            }
          />
          <Route
            path="/offers"
            element={
              <OffersPage
                restaurantId={restaurantId}
                restaurantName={activeStats.shortName || activeStats.name}
                initialPrefill={pendingOfferPrefill}
                onClearPrefill={() => setPendingOfferPrefill(null)}
                onReplyWithOffer={(offerMsg) => {
                  setPendingOfferReplyText(offerMsg);
                  navigate('explorer');
                }}
              />
            }
          />
          <Route
            path="/menu"
            element={
              <MenuIntelligencePage
                restaurantId={restaurantId}
                restaurantName={activeRestaurant?.shortName || activeRestaurant?.name}
                onViewRequestReviews={({ reviewIds = [], suggestedReply = '' }) => {
                  setExplorerReviewIds(reviewIds);
                  if (suggestedReply) {
                    setPendingOfferReplyText(suggestedReply);
                  } else {
                    setPendingOfferReplyText('');
                  }
                  navigate('explorer');
                }}
                onCreateOfferFromRequest={(prefill) => {
                  setPendingOfferPrefill(prefill);
                  navigate('offers');
                }}
              />
            }
          />
          <Route
            path="/ambience"
            element={
              <AmbiencePage
                restaurantId={restaurantId}
                restaurantName={activeRestaurant?.shortName || activeRestaurant?.name}
                onViewAmbienceReviews={({ reviewIds = [], suggestedReply = '' }) => {
                  setExplorerReviewIds(reviewIds);
                  if (suggestedReply) {
                    setPendingOfferReplyText(suggestedReply);
                  } else {
                    setPendingOfferReplyText('');
                  }
                  navigate('explorer');
                }}
              />
            }
          />
          <Route
            path="/health"
            element={
              <BusinessHealthPage
                restaurantId={restaurantId}
                restaurantName={activeRestaurant?.shortName || activeRestaurant?.name}
                onViewHealthReviews={({ reviewIds = [] }) => {
                  setExplorerReviewIds(reviewIds);
                  setPendingOfferReplyText('');
                  navigate('explorer');
                }}
                onNavigateFeature={(feature) => navigate(feature)}
              />
            }
          />
          <Route
            path="/recommendations"
            element={
              <RecommendationsPage
                restaurantId={restaurantId}
                onInspectAspect={handleInspectAspect}
              />
            }
          />
          <Route
            path="/competitors"
            element={<CompetitorsPage restaurantId={restaurantId} />}
          />
          <Route
            path="/quality"
            element={
              <ReviewQualityPage
                restaurantId={restaurantId}
                onReviewsChanged={() => setRefreshTick((t) => t + 1)}
              />
            }
          />
          <Route
            path="/notifications"
            element={
              <NotificationsPage
                restaurantId={restaurantId}
                onUnreadCountChange={(cnt) => setUnreadNotifications(cnt)}
              />
            }
          />
          <Route
            path="/settings"
            element={
              <div className="flex flex-col gap-4">
                <div>
                  <Button
                    variant="secondary"
                    size="sm"
                    icon="arrow_back"
                    onClick={() => navigate('dashboard')}
                  >
                    Back to Restaurant
                  </Button>
                </div>
                <SettingsPage
                  user={user}
                  onSaveUser={(nextUser) => setUser(nextUser)}
                />
              </div>
            }
          />
          <Route path="*" element={<Navigate to="/dashboard" replace />} />
        </Routes>
        </div>
        </Suspense>
        </SectionErrorBoundary>
        </TimeTravelProvider>
        </main>
      </div>
      <AssistantErrorBoundary>
        <RiaAssistant
          user={user}
          restaurantId={restaurantId}
          restaurantName={activeStats.shortName || activeStats.name}
          restaurants={restaurants}
        />
      </AssistantErrorBoundary>
    </div>
  );
}
