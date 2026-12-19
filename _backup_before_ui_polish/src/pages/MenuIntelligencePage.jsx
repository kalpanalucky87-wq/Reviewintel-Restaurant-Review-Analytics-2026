import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Card } from '../components/Card';
import { Badge, SentimentBadge } from '../components/Badge';
import { Button } from '../components/Button';
import { Icon } from '../components/Icon';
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
const SENTIMENTS = ['All', 'Positive', 'Neutral', 'Negative'];
const ATTRIBUTES = ['All', 'taste', 'freshness', 'portion', 'quality'];
const ATTR_KEYS = ['taste', 'freshness', 'portion', 'quality'];

function highlightTerm(text, term) {
  if (!text || !term) return text;
  const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const parts = text.split(new RegExp(`(${escaped})`, 'gi'));
  return parts.map((part, idx) =>
    part.toLowerCase() === term.toLowerCase() ? (
      <mark key={idx} className="bg-amber-200 text-stone-900 px-0.5 rounded">
        {part}
      </mark>
    ) : (
      part
    )
  );
}

function heatCellClass(attr) {
  if (!attr || attr.mentions === 0) return 'bg-stone-50 text-stone-400';
  if (attr.score >= 3.8) return 'bg-emerald-50 text-emerald-800 border border-emerald-200';
  if (attr.score >= 2.8) return 'bg-amber-50 text-amber-800 border border-amber-200';
  return 'bg-red-50 text-red-800 border border-red-200';
}

export function MenuIntelligencePage({ restaurantId, restaurantName = 'Selected Restaurant' }) {
  const [cuisine, setCuisine] = useState('All');
  const [sentiment, setSentiment] = useState('All');
  const [attribute, setAttribute] = useState('All');
  const [minRating, setMinRating] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [search, setSearch] = useState('');

  const [data, setData] = useState(null);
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
        res.analyzed_reviews === 0 &&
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

  const dishes = data?.top_dishes || [];
  const appreciated = data?.appreciated_dishes || [];
  const complained = data?.complained_dishes || [];
  const cuisines = data?.cuisine_comparison || [];
  const recs = data?.recommendations || [];

  return (
    <div className="flex flex-col gap-6">
      {/* Header & Extraction Controls */}
      <Card as="section" className="flex flex-col gap-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex flex-col gap-1">
            <div className="flex items-center gap-2">
              <Icon name="restaurant_menu" size={22} className="text-orange-600" />
              <h2 className="font-headline text-headline-md text-stone-900">
                Menu Item Intelligence
              </h2>
            </div>
            <p className="font-body text-body-md text-stone-600">
              Dish-level sentiment, attribute quality (taste, freshness, portion, quality), and
              cuisine breakdown from real reviews for{' '}
              <strong className="text-stone-900">{data?.restaurant_name || restaurantName}</strong>.
            </p>
          </div>

          <Button
            variant="primary"
            icon="refresh"
            onClick={handleExtractIncremental}
            disabled={extracting || !restaurantId}
          >
            {extracting ? 'Extracting Dishes...' : 'Analyze New Reviews'}
          </Button>
        </div>

        {/* KPI Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-orange-100">
          <div className="p-3 rounded-lg bg-amber-50/70 border border-orange-200/70">
            <span className="font-label text-label-sm text-stone-500 block">Analyzed Reviews</span>
            <span className="font-headline text-title-lg text-stone-900 tabular-nums">
              {(data?.analyzed_reviews ?? 0).toLocaleString()} / {(data?.total_reviews ?? 0).toLocaleString()}
            </span>
          </div>
          <div className="p-3 rounded-lg bg-orange-50/60 border border-orange-200/70">
            <span className="font-label text-label-sm text-stone-500 block">Dish Mentions</span>
            <span className="font-headline text-title-lg text-orange-800 tabular-nums">
              {(data?.total_dish_mentions ?? 0).toLocaleString()}
            </span>
          </div>
          <div className="p-3 rounded-lg bg-emerald-50/60 border border-emerald-200/70">
            <span className="font-label text-label-sm text-stone-500 block">Top Appreciated</span>
            <span className="font-headline text-title-lg text-emerald-700 tabular-nums">
              {appreciated.length}
            </span>
          </div>
          <div className="p-3 rounded-lg bg-red-50/60 border border-red-200/70">
            <span className="font-label text-label-sm text-stone-500 block">
              Flagged Dishes (≥{data?.min_mentions_threshold ?? 3} mentions)
            </span>
            <span className="font-headline text-title-lg text-red-700 tabular-nums">
              {complained.length}
            </span>
          </div>
        </div>

        {jobProgress && (
          <div className="text-body-sm font-mono text-stone-600 bg-amber-50/60 px-3 py-2 rounded border border-orange-200/60">
            Model: {jobProgress.model_version} · Status: {jobProgress.status} · Processed:{' '}
            {jobProgress.processed_reviews} · Skipped Unchanged: {jobProgress.skipped_unchanged} ·
            Dishes Found: {jobProgress.dishes_found}
          </div>
        )}
      </Card>

      {/* Filters */}
      <Card padding="p-4" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
        <label className="flex flex-col gap-1">
          <span className="font-label text-label-sm text-stone-600">Search Dish</span>
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="e.g. dosa, biryani..."
            className="px-3 py-1.5 rounded-lg border border-orange-200 bg-white font-body text-body-sm"
          />
        </label>

        <label className="flex flex-col gap-1">
          <span className="font-label text-label-sm text-stone-600">Cuisine</span>
          <select
            value={cuisine}
            onChange={(e) => setCuisine(e.target.value)}
            className="px-3 py-1.5 rounded-lg border border-orange-200 bg-white font-body text-body-sm"
          >
            {CUISINES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1">
          <span className="font-label text-label-sm text-stone-600">Sentiment</span>
          <select
            value={sentiment}
            onChange={(e) => setSentiment(e.target.value)}
            className="px-3 py-1.5 rounded-lg border border-orange-200 bg-white font-body text-body-sm"
          >
            {SENTIMENTS.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1">
          <span className="font-label text-label-sm text-stone-600">Attribute</span>
          <select
            value={attribute}
            onChange={(e) => setAttribute(e.target.value)}
            className="px-3 py-1.5 rounded-lg border border-orange-200 bg-white font-body text-body-sm capitalize"
          >
            {ATTRIBUTES.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1">
          <span className="font-label text-label-sm text-stone-600">Min Rating</span>
          <select
            value={minRating}
            onChange={(e) => setMinRating(e.target.value)}
            className="px-3 py-1.5 rounded-lg border border-orange-200 bg-white font-body text-body-sm"
          >
            <option value="">Any</option>
            <option value="4.0">4.0★+</option>
            <option value="3.0">3.0★+</option>
            <option value="2.0">2.0★+</option>
          </select>
        </label>

        <div className="grid grid-cols-2 gap-1.5">
          <label className="flex flex-col gap-1">
            <span className="font-label text-label-sm text-stone-600">From</span>
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="px-2 py-1.5 rounded-lg border border-orange-200 bg-white font-body text-body-sm"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-label text-label-sm text-stone-600">To</span>
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="px-2 py-1.5 rounded-lg border border-orange-200 bg-white font-body text-body-sm"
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
          <h3 className="font-headline text-title-lg text-stone-900">
            Cuisine Comparison (Mentions & Sentiment)
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
            {cuisines.map((c) => (
              <button
                key={c.cuisine}
                type="button"
                onClick={() => setCuisine((prev) => (prev === c.cuisine ? 'All' : c.cuisine))}
                className="text-left p-3.5 rounded-xl border border-orange-200/80 bg-amber-50/40 hover:bg-orange-50 transition-colors flex flex-col gap-2"
              >
                <div className="flex items-center justify-between">
                  <span className="font-headline text-title-md text-stone-900">{c.cuisine}</span>
                  <Badge tone="muted">{c.mentions} mentions</Badge>
                </div>
                <div className="w-full h-2.5 rounded-full overflow-hidden flex bg-stone-200">
                  <div className="bg-emerald-600 h-2.5" style={{ width: `${c.positive_pct}%` }} />
                  <div className="bg-amber-500 h-2.5" style={{ width: `${c.neutral_pct}%` }} />
                  <div className="bg-red-600 h-2.5" style={{ width: `${c.negative_pct}%` }} />
                </div>
                <span className="font-mono text-mono-sm text-stone-600">
                  {c.dish_count} dishes · {c.avg_rating.toFixed(1)}★ · {c.positive_pct}% pos
                </span>
              </button>
            ))}
          </div>
        </Card>
      )}

      {/* Ranked Dishes + Stacked Sentiment Bar + Appreciated vs Complained */}
      {loading && !data ? (
        <Card>
          <p className="font-body text-body-md text-stone-600">Loading extracted dishes...</p>
        </Card>
      ) : dishes.length === 0 ? (
        <Card>
          <p className="font-body text-body-md text-stone-600">
            No dish mentions found for the current filters. Try clearing filters or running extraction.
          </p>
        </Card>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <Card className="lg:col-span-7 flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <h3 className="font-headline text-title-lg text-stone-900">
                Top Mentioned Dishes & Sentiment Split
              </h3>
              <span className="font-mono text-mono-sm text-stone-500">Click dish for details</span>
            </div>

            <div className="flex flex-col gap-3">
              {dishes.map((d) => (
                <div
                  key={d.dish_name}
                  className={`p-3 rounded-lg border transition-colors ${
                    selectedDish === d.dish_name
                      ? 'border-orange-500 bg-orange-50/70'
                      : 'border-orange-200/70 bg-white hover:bg-amber-50/40'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                    <button
                      type="button"
                      onClick={() => setSelectedDish(d.dish_name)}
                      className="font-headline text-title-md text-stone-900 hover:text-orange-700 text-left"
                    >
                      {d.dish_name}
                    </button>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge tone="teal">{d.cuisine}</Badge>
                      {d.low_data && <Badge tone="muted">Low Data</Badge>}
                      <span className="font-mono text-mono-sm text-stone-700 tabular-nums">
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
                      className="bg-amber-500 h-3"
                      style={{ width: `${d.neutral_pct}%` }}
                      title={`Neutral ${d.neutral_pct}% (${d.neutral_count})`}
                    />
                    <div
                      className="bg-red-600 h-3"
                      style={{ width: `${d.negative_pct}%` }}
                      title={`Negative ${d.negative_pct}% (${d.negative_count})`}
                    />
                  </div>
                  <div className="flex justify-between mt-1 font-mono text-mono-sm text-stone-500">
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
                <h3 className="font-headline text-title-lg text-stone-900">Most Appreciated Dishes</h3>
                <Badge tone="positive">Customer Favorites</Badge>
              </div>
              {appreciated.length === 0 ? (
                <p className="font-body text-body-sm text-stone-500">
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
                        <span className="font-label text-label-md text-stone-900">
                          {d.dish_name} <span className="text-stone-500">({d.cuisine})</span>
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
                <h3 className="font-headline text-title-lg text-stone-900">Repeated Complaints</h3>
                <Badge tone="negative">Needs Improvement</Badge>
              </div>
              {complained.length === 0 ? (
                <p className="font-body text-body-sm text-stone-500">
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
                        <span className="font-label text-label-md text-stone-900">
                          {d.dish_name} <span className="text-stone-500">({d.cuisine})</span>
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
                  <h3 className="font-headline text-title-lg text-stone-900">
                    Evidence-Based Dish Recommendations
                  </h3>
                  <Badge tone="violet">Grounded</Badge>
                </div>
                <div className="flex flex-col gap-3">
                  {recs.map((rec) => (
                    <div
                      key={rec.dish_name}
                      className="p-3 rounded-lg bg-amber-50/50 border border-orange-200/80 flex flex-col gap-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-label text-label-md text-stone-900">
                          {rec.dish_name} · {rec.focus_attribute}
                        </span>
                        <Badge tone={rec.priority === 'high' ? 'negative' : 'neutral'} className="uppercase">
                          {rec.priority}
                        </Badge>
                      </div>
                      <p className="font-body text-body-sm text-stone-700">{rec.message}</p>
                      {(rec.evidence || []).slice(0, 2).map((ev) => (
                        <div key={ev.review_code} className="text-body-sm font-mono text-stone-600 bg-white p-2 rounded border border-orange-100">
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
          <h3 className="font-headline text-title-lg text-stone-900">
            Dish Attribute Quality Matrix (Taste, Freshness, Portion, Quality)
          </h3>
          <div className="overflow-x-auto border border-orange-200/70 rounded-lg">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-amber-50 border-b border-orange-200/70">
                  <th className="px-3 py-2 font-label text-label-sm text-stone-700">Dish</th>
                  <th className="px-3 py-2 font-label text-label-sm text-stone-700">Taste</th>
                  <th className="px-3 py-2 font-label text-label-sm text-stone-700">Freshness</th>
                  <th className="px-3 py-2 font-label text-label-sm text-stone-700">Portion</th>
                  <th className="px-3 py-2 font-label text-label-sm text-stone-700">Quality</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-orange-100">
                {dishes.slice(0, 12).map((d) => (
                  <tr key={d.dish_name}>
                    <td className="px-3 py-2 font-body text-body-sm font-medium text-stone-900">
                      <button
                        type="button"
                        onClick={() => setSelectedDish(d.dish_name)}
                        className="hover:text-orange-700"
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
      {dishDetail && (
        <Card as="section" className="flex flex-col gap-4 border-orange-400">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pb-3 border-b border-orange-100">
            <div>
              <div className="flex items-center gap-2">
                <h3 className="font-headline text-headline-md text-stone-900">
                  {dishDetail.summary.dish_name}
                </h3>
                <Badge tone="teal">{dishDetail.summary.cuisine}</Badge>
                {dishDetail.summary.low_data && <Badge tone="muted">Low Data</Badge>}
              </div>
              <span className="font-mono text-mono-sm text-stone-600">
                {dishDetail.summary.mentions} mentions · Avg {dishDetail.summary.avg_rating.toFixed(1)}★ ·{' '}
                {dishDetail.summary.positive_pct}% pos / {dishDetail.summary.neutral_pct}% neu /{' '}
                {dishDetail.summary.negative_pct}% neg
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Correct dish cuisine"
                value={dishDetail.summary.cuisine}
                onChange={(e) => handleCuisineChange(dishDetail.summary.dish_name, e.target.value)}
                className="px-2.5 py-1.5 rounded-lg border border-orange-200 bg-white font-body text-body-sm"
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
                  className="px-2.5 py-1.5 rounded-lg border border-orange-200 bg-white font-body text-body-sm w-36"
                />
                <Button type="submit" variant="secondary" size="sm">
                  Merge
                </Button>
              </form>

              <Button
                variant="secondary"
                size="sm"
                onClick={() => handleHide(dishDetail.summary.dish_name)}
              >
                Hide Non-Dish
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setSelectedDish('')}>
                Close
              </Button>
            </div>
          </div>

          {/* Trend over time */}
          {dishDetail.trend.length > 0 && (
            <div className="flex flex-col gap-2">
              <span className="font-label text-label-sm text-stone-600 uppercase">
                Dish Mention & Rating Trend
              </span>
              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2">
                {dishDetail.trend.map((pt) => (
                  <div key={pt.period} className="p-2 rounded bg-amber-50/60 border border-orange-200/70">
                    <span className="font-mono text-mono-sm text-stone-500 block">{pt.period}</span>
                    <span className="font-label text-label-md text-stone-900">
                      {pt.avg_rating.toFixed(1)}★ ({pt.mentions})
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Supporting Reviews with Highlighted Dish Name */}
          <div className="flex flex-col gap-2">
            <span className="font-label text-label-sm text-stone-600 uppercase">
              Supporting Customer Reviews ({dishDetail.reviews.length})
            </span>
            <div className="flex flex-col gap-2 max-h-96 overflow-y-auto pr-1">
              {dishDetail.reviews.map((rev) => (
                <div
                  key={`${rev.review_code}-${rev.matched_text}`}
                  className="p-3 rounded-lg bg-light-surface-container-low border border-orange-200/60 flex flex-col gap-1.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-mono-sm text-orange-800">{rev.review_code}</span>
                      <SentimentBadge sentiment={rev.dish_sentiment} />
                      <Badge tone="muted" mono>
                        {Number(rev.rating).toFixed(1)}★
                      </Badge>
                    </div>
                    <span className="font-mono text-mono-sm text-stone-500">
                      {rev.review_date || 'N/A'}
                    </span>
                  </div>
                  <p className="font-body text-body-sm text-stone-800">
                    {highlightTerm(rev.review_text, rev.matched_text)}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </Card>
      )}
    </div>
  );
}
