import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Card } from '../components/Card';
import { Badge, SentimentBadge } from '../components/Badge';
import { Button } from '../components/Button';
import { Icon } from '../components/Icon';
import { CustomerRequestsSection } from '../components/CustomerRequestsSection';
import { buildMenuDemoDashboard } from '../data/menuDemoSamples';
import {
  correctDishCuisineApi,
  extractMenuItemsApi,
  fetchDishDetailApi,
  fetchMenuDashboardApi,
  fetchMenuJobApi,
  getStoredToken,
  hideDishApi,
  mergeDishesApi,
} from '../api/client';

const CUISINES = ['All', 'Indian', 'Chinese', 'Italian', 'Other'];
const SENTIMENTS = ['All', 'Positive', 'Neutral', 'Negative', 'Mixed'];
const ATTRIBUTES = ['All', 'taste', 'freshness', 'portion', 'quality'];
const DEMO_ATTRIBUTES = ['All', 'Taste', 'Service', 'Price', 'Cleanliness'];
const ATTR_KEYS = ['taste', 'freshness', 'portion', 'quality'];

function highlightTerm(text, term) {
  if (!text || !term) return text;
  const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const parts = text.split(new RegExp(`(${escaped})`, 'gi'));
  return parts.map((part, idx) =>
    part.toLowerCase() === term.toLowerCase() ? (
      <mark key={idx} className="bg-amber-200 text-[var(--text-primary)] px-0.5 rounded">
        {part}
      </mark>
    ) : (
      part
    )
  );
}

function heatCellClass(attr) {
  if (!attr || attr.mentions === 0) return 'bg-stone-50 text-[var(--text-secondary)]';
  if (attr.score >= 3.8) return 'bg-emerald-50 text-emerald-800 border border-emerald-200';
  if (attr.score >= 2.8) return 'bg-[var(--bg-hero-end)] text-amber-800 border border-amber-200';
  return 'bg-red-50 text-red-800 border border-red-200';
}

export function MenuIntelligencePage({
  restaurantId,
  restaurantName = 'Selected Restaurant',
  onViewRequestReviews,
  onCreateOfferFromRequest,
}) {
  const [cuisine, setCuisine] = useState('All');
  const [sentiment, setSentiment] = useState('All');
  const [attribute, setAttribute] = useState('All');
  const [minRating, setMinRating] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [search, setSearch] = useState('');

  const [data, setData] = useState(null);
  const [demoMode, setDemoMode] = useState(false);
  const [selectedDish, setSelectedDish] = useState('');
  const [dishDetail, setDishDetail] = useState(null);
  const [loading, setLoading] = useState(false);
  const [extracting, setExtracting] = useState(false);
  const [jobProgress, setJobProgress] = useState(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [mergeTarget, setMergeTarget] = useState('');
  const [actionMsg, setActionMsg] = useState('');
  const autoExtractedRef = useRef(new Set());

  const loadDashboard = useCallback(async () => {
    if (!getStoredToken() || !restaurantId) {
      setData(null);
      return;
    }
    setLoading(true);
    setErrorMsg('');
    try {
      const res = await fetchMenuDashboardApi({
        restaurantId,
        cuisine,
        sentiment,
        attribute,
        minRating,
        startDate,
        endDate,
        search,
      });
      if (
        res.total_reviews > 0 &&
        (res.analyzed_reviews === 0 || (res.total_dish_mentions === 0 && res.analyzed_reviews < res.total_reviews)) &&
        !autoExtractedRef.current.has(String(restaurantId))
      ) {
        autoExtractedRef.current.add(String(restaurantId));
        setExtracting(true);
        const useBg = res.total_reviews > 200;
        const job = await extractMenuItemsApi(restaurantId, useBg);
        setJobProgress(job);
        if (useBg && job.status !== 'completed') {
          let latest = job;
          while (latest.status === 'pending' || latest.status === 'running') {
            await new Promise((r) => setTimeout(r, 1000));
            latest = await fetchMenuJobApi(job.id);
            setJobProgress(latest);
          }
        }
        const refreshed = await fetchMenuDashboardApi({
          restaurantId,
          cuisine,
          sentiment,
          attribute,
          minRating,
          startDate,
          endDate,
          search,
        });
        setData(refreshed);
      } else {
        setData(res);
      }
    } catch (err) {
      setErrorMsg(err.message || 'Unable to load Menu Intelligence data.');
    } finally {
      setLoading(false);
      setExtracting(false);
    }
  }, [restaurantId, cuisine, sentiment, attribute, minRating, startDate, endDate, search]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  const loadDetail = useCallback(
    async (dishName) => {
      if (!dishName || !restaurantId) {
        setDishDetail(null);
        return;
      }
      try {
        const res = await fetchDishDetailApi({
          restaurantId,
          dishName,
          sentiment,
          attribute,
          minRating,
          startDate,
          endDate,
        });
        setDishDetail(res);
      } catch {
        setDishDetail(null);
      }
    },
    [restaurantId, sentiment, attribute, minRating, startDate, endDate]
  );

  useEffect(() => {
    if (selectedDish) {
      loadDetail(selectedDish);
    } else {
      setDishDetail(null);
    }
  }, [selectedDish, loadDetail]);

  const handleExtractIncremental = async () => {
    if (!restaurantId) return;
    setExtracting(true);
    setErrorMsg('');
    setActionMsg('');
    try {
      const useBg = (data?.total_reviews || 0) > 200;
      const job = await extractMenuItemsApi(restaurantId, useBg);
      setJobProgress(job);
      if (useBg && job.status !== 'completed') {
        let latest = job;
        while (latest.status === 'pending' || latest.status === 'running') {
          await new Promise((r) => setTimeout(r, 1000));
          latest = await fetchMenuJobApi(job.id);
          setJobProgress(latest);
        }
      }
      await loadDashboard();
      if (selectedDish) await loadDetail(selectedDish);
    } catch (err) {
      setErrorMsg(err.message || 'Dish extraction failed.');
    } finally {
      setExtracting(false);
    }
  };

  const handleMerge = async (e) => {
    e.preventDefault();
    if (!selectedDish || !mergeTarget.trim()) return;
    try {
      const res = await mergeDishesApi(restaurantId, selectedDish, mergeTarget.trim());
      setActionMsg(`Merged "${res.merged}" into "${res.into}" (${res.updated_rows} updated).`);
      setSelectedDish(res.into);
      setMergeTarget('');
      await loadDashboard();
    } catch (err) {
      setErrorMsg(err.message || 'Merge failed.');
    }
  };

  const handleHide = async (dishName) => {
    try {
      await hideDishApi(restaurantId, dishName, true);
      setActionMsg(`Hidden "${dishName}" from menu intelligence.`);
      if (selectedDish === dishName) setSelectedDish('');
      await loadDashboard();
    } catch (err) {
      setErrorMsg(err.message || 'Hide failed.');
    }
  };

  const handleCuisineChange = async (dishName, nextCuisine) => {
    try {
      await correctDishCuisineApi(restaurantId, dishName, nextCuisine);
      setActionMsg(`Updated cuisine of "${dishName}" to ${nextCuisine}.`);
      await loadDashboard();
      if (selectedDish === dishName) await loadDetail(dishName);
    } catch (err) {
      setErrorMsg(err.message || 'Cuisine update failed.');
    }
  };

  const clearMenuFilters = () => {
    setCuisine('All');
    setSentiment('All');
    setAttribute('All');
    setMinRating('');
    setStartDate('');
    setEndDate('');
    setSearch('');
  };

  const activeData = demoMode
    ? buildMenuDemoDashboard({
        cuisine,
        sentiment,
        attribute,
        minRating,
        startDate,
        endDate,
        search,
      })
    : data;

  const activeDishDetail = demoMode && selectedDish
    ? (() => {
        const found = (activeData?.top_dishes || []).find((d) => d.dish_name === selectedDish);
        if (!found) return null;
        return {
          summary: found,
          trend: [],
          reviews: found._reviews || [],
        };
      })()
    : dishDetail;

  const dishes = activeData?.top_dishes || [];
  const appreciated = activeData?.appreciated_dishes || [];
  const complained = activeData?.complained_dishes || [];
  const cuisines = activeData?.cuisine_comparison || [];
  const recs = activeData?.recommendations || [];

  return (
    <div className="flex flex-col gap-6 pb-[90px]">
      {/* Header & Extraction Controls */}
      <Card as="section" className="flex flex-col gap-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex flex-col gap-1">
            <div className="flex items-center gap-2">
              <Icon name="restaurant_menu" size={22} className="text-[var(--accent-primary)]" />
              <h2 className="font-headline text-headline-md text-[var(--text-primary)]">
                Menu Item Intelligence
              </h2>
            </div>
            <p className="font-body text-body-md text-[var(--text-secondary)]">
              Dish-level sentiment, attribute quality (taste, freshness, portion, quality), and
              cuisine breakdown from real reviews for{' '}
              <strong className="text-[var(--text-primary)]">{data?.restaurant_name || restaurantName}</strong>.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {demoMode && (
              <Badge tone="neutral">Demo Mode - SAMPLE data</Badge>
            )}
            <Button
              variant={demoMode ? 'primary' : 'secondary'}
              size="sm"
              icon="science"
              onClick={() => {
                setDemoMode((p) => !p);
                setSelectedDish('');
                clearMenuFilters();
              }}
            >
              {demoMode ? 'Exit' : 'Demo Mode (30 Samples)'}
            </Button>
            {!demoMode && (
              <Button
                variant="primary"
                icon="refresh"
                onClick={handleExtractIncremental}
                disabled={extracting || !restaurantId}
              >
                {extracting ? 'Extracting Dishes...' : 'Analyze New Reviews'}
              </Button>
            )}
          </div>
        </div>

        {/* KPI Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-[var(--border-subtle)]">
          <div className="p-3 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
            <span className="font-label text-label-sm text-[var(--text-secondary)] block">Analyzed Reviews</span>
            <span className="font-headline text-title-lg text-[var(--text-primary)] tabular-nums">
              {(activeData?.analyzed_reviews ?? 0).toLocaleString()} / {(activeData?.total_reviews ?? 0).toLocaleString()}
            </span>
          </div>
          <div className="p-3 rounded-lg bg-[var(--accent-tint)] border border-[var(--border-subtle)]">
            <span className="font-label text-label-sm text-[var(--text-secondary)] block">Dish Mentions</span>
            <span className="font-headline text-title-lg text-[var(--accent-primary)] tabular-nums">
              {(activeData?.total_dish_mentions ?? 0).toLocaleString()}
            </span>
          </div>
          <div className="p-3 rounded-lg bg-emerald-50/60 border border-emerald-200/70">
            <span className="font-label text-label-sm text-[var(--text-secondary)] block">Top Appreciated</span>
            <span className="font-headline text-title-lg text-emerald-700 tabular-nums">
              {appreciated.length}
            </span>
          </div>
          <div className="p-3 rounded-lg bg-red-50/60 border border-red-200/70">
            <span className="font-label text-label-sm text-[var(--text-secondary)] block">
              Flagged Dishes (≥{activeData?.min_mentions_threshold ?? 3} mentions)
            </span>
            <span className="font-headline text-title-lg text-red-700 tabular-nums">
              {complained.length}
            </span>
          </div>
        </div>

        {jobProgress && (
          <div className="text-body-sm font-mono text-[var(--text-secondary)] bg-[var(--bg-elevated)] px-3 py-2 rounded border border-[var(--border-subtle)]">
            Model: {jobProgress.model_version} · Status: {jobProgress.status} · Processed:{' '}
            {jobProgress.processed_reviews} · Skipped Unchanged: {jobProgress.skipped_unchanged} ·
            Dishes Found: {jobProgress.dishes_found}
          </div>
        )}
      </Card>

      {/* Filters */}
      <Card padding="p-4" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
        <label className="flex flex-col gap-1">
          <span className="font-label text-label-sm text-[var(--text-secondary)]">Search Dish</span>
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="e.g. dosa, biryani..."
            className="px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] font-body text-body-sm"
          />
        </label>

        <label className="flex flex-col gap-1">
          <span className="font-label text-label-sm text-[var(--text-secondary)]">Cuisine</span>
          <select
            value={cuisine}
            onChange={(e) => setCuisine(e.target.value)}
            className="px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] font-body text-body-sm"
          >
            {CUISINES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1">
          <span className="font-label text-label-sm text-[var(--text-secondary)]">Sentiment</span>
          <select
            value={sentiment}
            onChange={(e) => setSentiment(e.target.value)}
            className="px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] font-body text-body-sm"
          >
            {SENTIMENTS.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1">
          <span className="font-label text-label-sm text-[var(--text-secondary)]">Attribute</span>
          <select
            value={attribute}
            onChange={(e) => setAttribute(e.target.value)}
            className="px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] font-body text-body-sm capitalize"
          >
            {(demoMode ? DEMO_ATTRIBUTES : ATTRIBUTES).map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1">
          <span className="font-label text-label-sm text-[var(--text-secondary)]">Min Rating</span>
          <select
            value={minRating}
            onChange={(e) => setMinRating(e.target.value)}
            className="px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] font-body text-body-sm"
          >
            <option value="">Any</option>
            <option value="4.0">4.0★+</option>
            <option value="3.0">3.0★+</option>
            <option value="2.0">2.0★+</option>
          </select>
        </label>

        <div className="grid grid-cols-2 gap-1.5">
          <label className="flex flex-col gap-1">
            <span className="font-label text-label-sm text-[var(--text-secondary)]">From</span>
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="px-2 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] font-body text-body-sm"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-label text-label-sm text-[var(--text-secondary)]">To</span>
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="px-2 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] font-body text-body-sm"
            />
          </label>
        </div>
      </Card>

      {errorMsg && (
        <div role="alert" className="px-4 py-3 rounded-lg bg-red-50 border border-red-200 text-red-800 font-body text-body-sm">
          {errorMsg}
        </div>
      )}
      {actionMsg && (
        <div className="px-4 py-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 font-body text-body-sm">
          {actionMsg}
        </div>
      )}

      {/* Cuisine Comparison */}
      {cuisines.length > 0 && (
        <Card className="flex flex-col gap-3">
          <h3 className="font-headline text-title-lg text-[var(--text-primary)]">
            Cuisine Comparison (Mentions & Sentiment)
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
            {cuisines.map((c) => (
              <button
                key={c.cuisine}
                type="button"
                onClick={() => setCuisine((prev) => (prev === c.cuisine ? 'All' : c.cuisine))}
                className="text-left p-3.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:bg-[var(--accent-tint)] transition-colors flex flex-col gap-2"
              >
                <div className="flex items-center justify-between">
                  <span className="font-headline text-title-md text-[var(--text-primary)]">{c.cuisine}</span>
                  <Badge tone="muted">{c.mentions} mentions</Badge>
                </div>
                <div className="w-full h-2.5 rounded-full overflow-hidden flex bg-stone-200">
                  <div className="bg-emerald-600 h-2.5" style={{ width: `${c.positive_pct}%` }} />
                  <div className="bg-[var(--bg-hero-end)]0 h-2.5" style={{ width: `${c.neutral_pct}%` }} />
                  <div className="bg-red-600 h-2.5" style={{ width: `${c.negative_pct}%` }} />
                </div>
                <span className="font-mono text-mono-sm text-[var(--text-secondary)]">
                  {c.dish_count} dishes · {c.avg_rating.toFixed(1)}★ · {c.positive_pct}% pos
                </span>
              </button>
            ))}
          </div>
        </Card>
      )}

      {/* Ranked Dishes + Stacked Sentiment Bar + Appreciated vs Complained */}
      {loading && !activeData ? (
        <Card>
          <p className="font-body text-body-md text-[var(--text-secondary)]">Loading extracted dishes...</p>
        </Card>
      ) : dishes.length === 0 ? (
        <Card className="flex flex-col items-start gap-3">
          <p className="font-body text-body-md text-[var(--text-secondary)]">
            No dishes match these filters. Click Clear filters
          </p>
          <Button variant="secondary" size="sm" onClick={clearMenuFilters}>
            Clear filters
          </Button>
        </Card>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <Card className="lg:col-span-7 flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <h3 className="font-headline text-title-lg text-[var(--text-primary)]">
                Top Mentioned Dishes & Sentiment Split
              </h3>
              <span className="font-mono text-mono-sm text-[var(--text-secondary)]">Click dish for details</span>
            </div>

            <div className="flex flex-col gap-3">
              {dishes.map((d) => (
                <div
                  key={d.dish_name}
                  className={`p-3 rounded-lg border transition-colors ${
                    selectedDish === d.dish_name
                      ? 'border-[var(--accent-primary)] bg-[var(--accent-tint)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-elevated)]'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                    <button
                      type="button"
                      onClick={() => setSelectedDish(d.dish_name)}
                      className="font-headline text-title-md text-[var(--text-primary)] hover:text-[var(--accent-primary)] text-left"
                    >
                      {d.dish_name}
                    </button>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge tone="teal">{d.cuisine}</Badge>
                      {d.low_data && <Badge tone="muted">Low Data</Badge>}
                      <span className="font-mono text-mono-sm text-[var(--text-secondary)] tabular-nums">
                        {d.mentions} mentions · {d.avg_rating.toFixed(1)}★
                      </span>
                    </div>
                  </div>

                  <div className="w-full h-3 rounded-full overflow-hidden flex bg-stone-100">
                    <div
                      className="bg-emerald-600 h-3"
                      style={{ width: `${d.positive_pct}%` }}
                      title={`Positive ${d.positive_pct}% (${d.positive_count})`}
                    />
                    <div
                      className="bg-[var(--bg-hero-end)]0 h-3"
                      style={{ width: `${d.neutral_pct}%` }}
                      title={`Neutral ${d.neutral_pct}% (${d.neutral_count})`}
                    />
                    <div
                      className="bg-red-600 h-3"
                      style={{ width: `${d.negative_pct}%` }}
                      title={`Negative ${d.negative_pct}% (${d.negative_count})`}
                    />
                  </div>
                  <div className="flex justify-between mt-1 font-mono text-mono-sm text-[var(--text-secondary)]">
                    <span>Pos {d.positive_pct}% ({d.positive_count})</span>
                    <span>Neu {d.neutral_pct}% ({d.neutral_count})</span>
                    <span>Neg {d.negative_pct}% ({d.negative_count})</span>
                  </div>
                </div>
              ))}
            </div>
          </Card>

          <div className="lg:col-span-5 flex flex-col gap-6">
            <Card className="flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <h3 className="font-headline text-title-lg text-[var(--text-primary)]">Most Appreciated Dishes</h3>
                <Badge tone="positive">Customer Favorites</Badge>
              </div>
              {appreciated.length === 0 ? (
                <p className="font-body text-body-sm text-[var(--text-secondary)]">
                  No dishes meet the appreciation threshold yet.
                </p>
              ) : (
                <ul className="flex flex-col gap-2">
                  {appreciated.map((d) => (
                    <li key={d.dish_name}>
                      <button
                        type="button"
                        onClick={() => setSelectedDish(d.dish_name)}
                        className="w-full text-left p-2.5 rounded-lg bg-emerald-50/60 border border-emerald-200/80 hover:bg-emerald-50 flex items-center justify-between gap-2"
                      >
                        <span className="font-label text-label-md text-[var(--text-primary)]">
                          {d.dish_name} <span className="text-[var(--text-secondary)]">({d.cuisine})</span>
                        </span>
                        <span className="font-mono text-mono-sm text-emerald-800 tabular-nums">
                          {d.positive_pct}% pos · {d.mentions} mentions
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            <Card className="flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <h3 className="font-headline text-title-lg text-[var(--text-primary)]">Repeated Complaints</h3>
                <Badge tone="negative">Needs Improvement</Badge>
              </div>
              {complained.length === 0 ? (
                <p className="font-body text-body-sm text-[var(--text-secondary)]">
                  No dishes exceed the complaint threshold.
                </p>
              ) : (
                <ul className="flex flex-col gap-2">
                  {complained.map((d) => (
                    <li key={d.dish_name}>
                      <button
                        type="button"
                        onClick={() => setSelectedDish(d.dish_name)}
                        className="w-full text-left p-2.5 rounded-lg bg-red-50/60 border border-red-200/80 hover:bg-red-50 flex items-center justify-between gap-2"
                      >
                        <span className="font-label text-label-md text-[var(--text-primary)]">
                          {d.dish_name} <span className="text-[var(--text-secondary)]">({d.cuisine})</span>
                        </span>
                        <span className="font-mono text-mono-sm text-red-800 tabular-nums">
                          {d.negative_pct}% neg ({d.negative_count}/{d.mentions})
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            {recs.length > 0 && (
              <Card className="flex flex-col gap-3">
                <div className="flex items-center justify-between">
                  <h3 className="font-headline text-title-lg text-[var(--text-primary)]">
                    Evidence-Based Dish Recommendations
                  </h3>
                  <Badge tone="violet">Grounded</Badge>
                </div>
                <div className="flex flex-col gap-3">
                  {recs.map((rec) => (
                    <div
                      key={rec.dish_name}
                      className="p-3 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] flex flex-col gap-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-label text-label-md text-[var(--text-primary)]">
                          {rec.dish_name} · {rec.focus_attribute}
                        </span>
                        <Badge tone={rec.priority === 'high' ? 'negative' : 'neutral'} className="uppercase">
                          {rec.priority}
                        </Badge>
                      </div>
                      <p className="font-body text-body-sm text-[var(--text-secondary)]">{rec.message}</p>
                      {(rec.evidence || []).slice(0, 2).map((ev) => (
                        <div key={ev.review_code} className="text-body-sm font-mono text-[var(--text-secondary)] bg-[var(--bg-elevated)] p-2 rounded border border-[var(--border-subtle)]">
                          [{ev.review_code} | {ev.rating}★] &ldquo;{ev.excerpt}&rdquo;
                        </div>
                      ))}
                    </div>
                  ))}
                </div>
              </Card>
            )}
          </div>
        </div>
      )}

      {/* Attribute Heatmap */}
      {dishes.length > 0 && (
        <Card className="flex flex-col gap-3">
          <h3 className="font-headline text-title-lg text-[var(--text-primary)]">
            Dish Attribute Quality Matrix (Taste, Freshness, Portion, Quality)
          </h3>
          <div className="overflow-x-auto border border-[var(--border-subtle)] rounded-lg">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[var(--bg-hero-end)] border-b border-[var(--border-subtle)]">
                  <th className="px-3 py-2 font-label text-label-sm text-[var(--text-secondary)]">Dish</th>
                  <th className="px-3 py-2 font-label text-label-sm text-[var(--text-secondary)]">Taste</th>
                  <th className="px-3 py-2 font-label text-label-sm text-[var(--text-secondary)]">Freshness</th>
                  <th className="px-3 py-2 font-label text-label-sm text-[var(--text-secondary)]">Portion</th>
                  <th className="px-3 py-2 font-label text-label-sm text-[var(--text-secondary)]">Quality</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {dishes.slice(0, 12).map((d) => (
                  <tr key={d.dish_name}>
                    <td className="px-3 py-2 font-body text-body-sm font-medium text-[var(--text-primary)]">
                      <button
                        type="button"
                        onClick={() => setSelectedDish(d.dish_name)}
                        className="hover:text-[var(--accent-primary)]"
                      >
                        {d.dish_name}
                      </button>
                    </td>
                    {ATTR_KEYS.map((ak) => {
                      const attr = d.attributes?.[ak];
                      return (
                        <td key={ak} className="px-2 py-2">
                          <span className={`inline-block px-2 py-1 rounded font-mono text-mono-sm ${heatCellClass(attr)}`}>
                            {attr && attr.mentions > 0
                              ? `${attr.score.toFixed(1)} (${attr.mentions})`
                              : '—'}
                          </span>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Dish Detail + Owner Merge/Hide/Cuisine Controls + Highlighted Reviews */}
      {activeDishDetail && (
        <Card as="section" className="flex flex-col gap-4 border-[var(--accent-primary)]">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pb-3 border-b border-[var(--border-subtle)]">
            <div>
              <div className="flex items-center gap-2">
                <h3 className="font-headline text-headline-md text-[var(--text-primary)]">
                  {activeDishDetail.summary.dish_name}
                </h3>
                {demoMode && <Badge tone="muted">SAMPLE</Badge>}
                <Badge tone="teal">{activeDishDetail.summary.cuisine}</Badge>
                {activeDishDetail.summary.low_data && <Badge tone="muted">Low Data</Badge>}
              </div>
              <span className="font-mono text-mono-sm text-[var(--text-secondary)]">
                {activeDishDetail.summary.mentions} mentions · Avg {activeDishDetail.summary.avg_rating.toFixed(1)}★ ·{' '}
                {activeDishDetail.summary.positive_pct}% pos / {activeDishDetail.summary.neutral_pct}% neu /{' '}
                {activeDishDetail.summary.negative_pct}% neg
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {!demoMode && (
                <>
                  <select
                    aria-label="Correct dish cuisine"
                    value={activeDishDetail.summary.cuisine}
                    onChange={(e) => handleCuisineChange(activeDishDetail.summary.dish_name, e.target.value)}
                    className="px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] font-body text-body-sm"
                  >
                    <option value="Indian">Indian</option>
                    <option value="Chinese">Chinese</option>
                    <option value="Italian">Italian</option>
                    <option value="Other">Other</option>
                  </select>

                  <form onSubmit={handleMerge} className="flex items-center gap-1.5">
                    <input
                      type="text"
                      value={mergeTarget}
                      onChange={(e) => setMergeTarget(e.target.value)}
                      placeholder="Merge into dish..."
                      className="px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] font-body text-body-sm w-36"
                    />
                    <Button type="submit" variant="secondary" size="sm">
                      Merge
                    </Button>
                  </form>

                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => handleHide(activeDishDetail.summary.dish_name)}
                  >
                    Hide Non-Dish
                  </Button>
                </>
              )}
              <Button variant="ghost" size="sm" onClick={() => setSelectedDish('')}>
                Close
              </Button>
            </div>
          </div>

          {/* Trend over time */}
          {activeDishDetail.trend.length > 0 && (
            <div className="flex flex-col gap-2">
              <span className="font-label text-label-sm text-[var(--text-secondary)] uppercase">
                Dish Mention & Rating Trend
              </span>
              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2">
                {activeDishDetail.trend.map((pt) => (
                  <div key={pt.period} className="p-2 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
                    <span className="font-mono text-mono-sm text-[var(--text-secondary)] block">{pt.period}</span>
                    <span className="font-label text-label-md text-[var(--text-primary)]">
                      {pt.avg_rating.toFixed(1)}★ ({pt.mentions})
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Supporting Reviews with Highlighted Dish Name */}
          <div className="flex flex-col gap-2">
            <span className="font-label text-label-sm text-[var(--text-secondary)] uppercase">
              Supporting Customer Reviews ({activeDishDetail.reviews.length})
            </span>
            <div className="flex flex-col gap-2 max-h-96 overflow-y-auto pr-1">
              {activeDishDetail.reviews.map((rev) => (
                <div
                  key={`${rev.review_code}-${rev.matched_text}`}
                  className="p-3 rounded-lg bg-light-surface-container-low border border-[var(--border-subtle)] flex flex-col gap-1.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-mono-sm text-[var(--accent-primary)]">{rev.review_code}</span>
                      {(rev.isSample || demoMode) && <Badge tone="muted">SAMPLE</Badge>}
                      <SentimentBadge sentiment={rev.dish_sentiment} />
                      <Badge tone="muted" mono>
                        {Number(rev.rating).toFixed(1)}★
                      </Badge>
                    </div>
                    <span className="font-mono text-mono-sm text-[var(--text-secondary)]">
                      {rev.review_date || 'N/A'}
                    </span>
                  </div>
                  <p className="font-body text-body-sm text-[var(--text-primary)]">
                    {highlightTerm(rev.review_text, rev.matched_text)}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </Card>
      )}

      {/* Customer Requests ("What customers want") */}
      <CustomerRequestsSection
        restaurantId={restaurantId}
        onViewRequestReviews={onViewRequestReviews}
        onCreateOfferFromRequest={onCreateOfferFromRequest}
      />
    </div>
  );
}
