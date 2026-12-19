import React, { useCallback, useEffect, useState } from 'react';
import {
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from 'react-router-dom';
import { Icon } from './components/Icon';
import { Button } from './components/Button';
import { LoginPage } from './pages/LoginPage';
import { DashboardPage } from './pages/DashboardPage';
import { ReviewExplorerPage } from './pages/ReviewExplorerPage';
import { SentimentAnalysisPage } from './pages/SentimentAnalysisPage';
import { AIAssistantPage } from './pages/AIAssistantPage';
import { AgenticAIPage } from './pages/AgenticAIPage';
import { ReportsPage } from './pages/ReportsPage';
import { MenuIntelligencePage } from './pages/MenuIntelligencePage';
import { RecommendationsPage } from './pages/RecommendationsPage';
import { CompetitorsPage } from './pages/CompetitorsPage';
import { ReviewQualityPage } from './pages/ReviewQualityPage';
import { SettingsPage } from './pages/SettingsPage';
import {
  clearStoredSession,
  fetchDashboardSummaryApi,
  fetchMeApi,
  fetchRestaurantsApi,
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
  { id: 'menu', label: 'Menu Intelligence', icon: 'restaurant_menu' },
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
  'menu',
  'recommendations',
  'competitors',
  'quality',
  'settings',
  'login',
]);

export default function App() {
  const location = useLocation();
  const routerNavigate = useNavigate();

  const [authChecking, setAuthChecking] = useState(() => Boolean(getStoredToken()));
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [user, setUser] = useState(() => getStoredUser());
  const [restaurants, setRestaurants] = useState([]);
  const [restaurantSearch, setRestaurantSearch] = useState('');
  const [restaurantId, setRestaurantId] = useState('');
  const [dashboardSummary, setDashboardSummary] = useState(null);
  const [loadingSummary, setLoadingSummary] = useState(false);
  const [explorerAspect, setExplorerAspect] = useState('All Aspects (8)');
  const [assistantQuery, setAssistantQuery] = useState('');
  const [refreshTick, setRefreshTick] = useState(0);

  const syncBackendSession = useCallback(async (searchTerm = '') => {
    const token = getStoredToken();
    if (!token) {
      setIsAuthenticated(false);
      setUser(null);
      setRestaurants([]);
      setRestaurantId('');
      setDashboardSummary(null);
      setAuthChecking(false);
      return false;
    }
    try {
      const [me, apiRestaurants] = await Promise.all([
        fetchMeApi(),
        fetchRestaurantsApi(searchTerm),
      ]);
      setUser(me);
      setIsAuthenticated(true);
      setRestaurants(apiRestaurants);
      if (apiRestaurants.length > 0) {
        setRestaurantId((prev) =>
          apiRestaurants.some((r) => r.id === prev) ? prev : apiRestaurants[0].id
        );
      } else {
        setRestaurantId('');
      }
      return true;
    } catch (err) {
      if (err.status === 401) {
        clearStoredSession();
      }
      setIsAuthenticated(false);
      setUser(null);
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

  const handleRestaurantSearchSubmit = async (e) => {
    e.preventDefault();
    if (!isAuthenticated) return;
    try {
      const list = await fetchRestaurantsApi(restaurantSearch);
      setRestaurants(list);
      if (list.length > 0 && !list.some((r) => r.id === restaurantId)) {
        setRestaurantId(list[0].id);
      }
    } catch {
      // ignore transient search errors
    }
  };

  const handleSignOut = async () => {
    await logoutApi();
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

  if (authChecking) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-[#FEF9C3] via-[#FEF3C7] to-[#FFEDD5] flex items-center justify-center p-6">
        <div className="bg-white border border-orange-200 rounded-xl px-6 py-4 shadow-sm font-body text-body-md text-stone-700">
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
      <LoginPage
        onAuthenticated={async (authenticatedUser) => {
          setUser(authenticatedUser);
          await syncBackendSession();
          routerNavigate('/dashboard', { replace: true });
        }}
      />
    );
  }

  if (activeView === 'login') {
    return <Navigate to="/dashboard" replace />;
  }

  const activeRestaurant =
    restaurants.find((r) => r.id === restaurantId) || restaurants[0] || null;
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

  return (
    <div className="min-h-screen bg-gradient-to-br from-[#FEF9C3] via-[#FEF3C7] to-[#FFEDD5] text-stone-900 flex flex-col">
      {/* Compact Top Bar */}
      <header className="sticky top-0 z-30 bg-white/90 backdrop-blur-md border-b border-orange-200/80">
        <div className="max-w-6xl mx-auto px-3 sm:px-6 lg:px-8 h-14 sm:h-16 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => navigate('dashboard')}
            className="flex items-center gap-2.5 text-left min-w-0"
          >
            <div className="w-9 h-9 rounded-lg bg-orange-600 flex items-center justify-center text-white shrink-0 shadow-sm">
              <Icon name="restaurant" size={20} />
            </div>
            <div className="min-w-0">
              <span className="font-headline text-title-lg text-stone-900 block truncate">
                ReviewIntel
              </span>
              <span className="hidden sm:block font-body text-body-sm text-stone-500 truncate">
                Zomato Review Intelligence
              </span>
            </div>
          </button>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <span className="hidden md:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-orange-50 border border-orange-200 font-mono text-mono-sm text-orange-800">
              Zomato Dataset
            </span>

            {user && (
              <button
                type="button"
                onClick={() => navigate('settings')}
                className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-white border border-orange-200 hover:bg-orange-50 text-stone-800 transition-colors"
                title="Settings & Profile"
              >
                <span className="w-6 h-6 rounded-full bg-orange-600 text-white font-label text-label-sm flex items-center justify-center shrink-0">
                  {user.initials}
                </span>
                <span className="hidden sm:inline font-label text-label-sm truncate max-w-[120px]">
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

      <main className="flex-1 w-full max-w-6xl mx-auto px-3 sm:px-6 lg:px-8 py-4 sm:py-6 flex flex-col gap-5">
        {activeView !== 'settings' && (
          <>
            {/* Wide Food Banner & Restaurant Header */}
            <section className="rounded-2xl overflow-hidden border border-orange-200/80 bg-white shadow-sm">
              <div className="relative w-full h-36 sm:h-48 md:h-60 bg-amber-950">
                <img
                  src="/images/food-banner.jpg"
                  alt={`${activeStats.name} food spread`}
                  className="w-full h-full object-cover"
                />
              </div>

              <div className="p-4 sm:p-6 bg-white flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="flex flex-col gap-2 min-w-0">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <h1 className="font-headline text-headline-md sm:text-headline-lg text-stone-900 break-words">
                      {activeStats.name}
                    </h1>
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-orange-600 text-white font-label text-label-sm tabular-nums shrink-0">
                      <Icon name="star" size={15} />
                      <span>
                        {activeStats.totalReviews > 0
                          ? Number(activeStats.avgRating ?? 0).toFixed(1)
                          : 'N/A'}
                      </span>
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-stone-600 font-body text-body-md">
                    <span className="inline-flex items-center gap-1.5">
                      <Icon name="location_on" size={17} className="text-orange-600 shrink-0" />
                      <span>{activeStats.region}</span>
                    </span>
                    <span className="inline-flex items-center gap-1.5 tabular-nums">
                      <Icon name="forum" size={16} className="text-orange-600 shrink-0" />
                      <span>
                        {loadingSummary
                          ? 'Loading...'
                          : `${(activeStats.totalReviews ?? 0).toLocaleString()} reviews`}
                      </span>
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    {cuisines.map((cuisine) => (
                      <span
                        key={cuisine}
                        className="px-2.5 py-0.5 rounded-full bg-amber-50 border border-orange-200/80 text-orange-900 font-label text-label-sm"
                      >
                        {cuisine}
                      </span>
                    ))}
                  </div>
                </div>

                {/* Search & Select Restaurant */}
                <div className="flex flex-col gap-2 sm:min-w-[280px] shrink-0">
                  <form onSubmit={handleRestaurantSearchSubmit} className="flex gap-1.5">
                    <input
                      type="search"
                      value={restaurantSearch}
                      onChange={(e) => setRestaurantSearch(e.target.value)}
                      placeholder="Search all 12,525 restaurants..."
                      aria-label="Search Zomato restaurants"
                      className="flex-1 px-3 py-1.5 rounded-lg bg-light-surface-container-low border border-orange-200 font-body text-body-sm text-stone-800 focus:border-orange-500 focus:ring-1 focus:ring-orange-500"
                    />
                    <Button type="submit" variant="secondary" size="sm">
                      Find
                    </Button>
                  </form>

                  <label
                    htmlFor="restaurant-select"
                    className="font-label text-label-sm uppercase tracking-wider text-stone-500"
                  >
                    Select Restaurant ({restaurants.length})
                  </label>
                  <select
                    id="restaurant-select"
                    aria-label="Active restaurant"
                    value={restaurantId}
                    onChange={(e) => setRestaurantId(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-white border border-orange-200 font-label text-label-lg text-stone-800 focus:border-orange-500 focus:ring-1 focus:ring-orange-500 cursor-pointer"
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
            </section>

            {/* Navigation Tabs */}
            <nav
              aria-label="Restaurant sections"
              className="flex items-center gap-2 overflow-x-auto pb-1"
            >
              {TABS.map((tab) => {
                const isActive = activeView === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => navigate(tab.id)}
                    className={`inline-flex items-center justify-center gap-2 px-4 sm:px-5 py-2.5 rounded-xl font-label text-label-lg whitespace-nowrap shrink-0 transition-all duration-state-change ${
                      isActive
                        ? 'bg-orange-600 text-white shadow-sm'
                        : 'bg-white text-stone-700 border border-orange-200/80 hover:bg-orange-50 hover:text-orange-700'
                    }`}
                  >
                    <Icon name={tab.icon} size={18} />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </nav>
          </>
        )}

        {/* Active Tab / Page Content */}
        <Routes>
          <Route path="/" element={<Navigate to="/dashboard" replace />} />
          <Route
            path="/dashboard"
            element={
              <div className="flex flex-col gap-6">
                <DashboardPage
                  restaurant={activeRestaurant}
                  summaryData={dashboardSummary}
                  loading={loadingSummary}
                  onNavigate={navigate}
                  onInspectAspect={handleInspectAspect}
                />
                <SentimentAnalysisPage
                  restaurantId={restaurantId}
                  onInspectAspect={handleInspectAspect}
                />
              </div>
            }
          />
          <Route
            path="/explorer"
            element={
              <ReviewExplorerPage
                restaurantId={restaurantId}
                initialAspect={explorerAspect}
                onAskAboutReview={(q) => handleAskAI(q)}
                onReviewsChanged={() => setRefreshTick((t) => t + 1)}
              />
            }
          />
          <Route
            path="/assistant"
            element={
              <AIAssistantPage
                restaurantId={restaurantId}
                restaurantName={activeRestaurant?.shortName || activeRestaurant?.name}
                initialQuery={assistantQuery}
                onInspectReview={() => navigate('explorer')}
              />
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
            path="/menu"
            element={
              <MenuIntelligencePage
                restaurantId={restaurantId}
                restaurantName={activeRestaurant?.shortName || activeRestaurant?.name}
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
            element={<ReviewQualityPage restaurantId={restaurantId} />}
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
      </main>
    </div>
  );
}
