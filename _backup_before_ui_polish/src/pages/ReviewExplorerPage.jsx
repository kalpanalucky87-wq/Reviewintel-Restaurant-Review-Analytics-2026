import React, { useCallback, useEffect, useState } from 'react';
import { ASPECT_OPTIONS } from '../data/mockData';
import { Icon } from '../components/Icon';
import { SentimentBadge, Badge } from '../components/Badge';
import { Button } from '../components/Button';
import {
  createReviewApi,
  fetchReviewsApi,
  getStoredToken,
  updateReviewApi,
} from '../api/client';

const PAGE_SIZE = 5;

export function ReviewExplorerPage({
  restaurantId,
  initialAspect = 'All Aspects (8)',
  onAskAboutReview,
  onReviewsChanged,
}) {
  const [search, setSearch] = useState('');
  const [sentimentFilter, setSentimentFilter] = useState('All');
  const [aspectFilter, setAspectFilter] = useState(initialAspect);
  const [sortOrder, setSortOrder] = useState('desc');
  const [page, setPage] = useState(1);
  const [selectedReview, setSelectedReview] = useState(null);

  const [apiItems, setApiItems] = useState([]);
  const [apiTotal, setApiTotal] = useState(0);
  const [apiCounts, setApiCounts] = useState({ All: 0, Positive: 0, Negative: 0, Neutral: 0 });
  const [loading, setLoading] = useState(false);

  const [addOpen, setAddOpen] = useState(false);
  const [newCustomerName, setNewCustomerName] = useState('');
  const [newText, setNewText] = useState('');
  const [newRating, setNewRating] = useState('5.0');
  const [newSentiment, setNewSentiment] = useState('Positive');
  const [newAspects, setNewAspects] = useState(['Food Quality']);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  const [editMode, setEditMode] = useState(false);
  const [editText, setEditText] = useState('');
  const [editRating, setEditRating] = useState('5.0');

  useEffect(() => {
    setAspectFilter(initialAspect);
    setPage(1);
  }, [initialAspect]);

  useEffect(() => {
    setPage(1);
  }, [restaurantId]);

  const loadFromApi = useCallback(async () => {
    if (!getStoredToken() || !restaurantId) {
      setApiItems([]);
      setApiTotal(0);
      setApiCounts({ All: 0, Positive: 0, Negative: 0, Neutral: 0 });
      return;
    }
    setLoading(true);
    try {
      const res = await fetchReviewsApi({
        restaurantId,
        search,
        sentiment: sentimentFilter,
        aspect: aspectFilter,
        sortBy: 'rating',
        sortOrder,
        page,
        pageSize: PAGE_SIZE,
      });
      setApiItems(res.items || []);
      setApiTotal(res.total || 0);
      setApiCounts(res.sentimentCounts || { All: 0, Positive: 0, Negative: 0, Neutral: 0 });
    } catch {
      setApiItems([]);
      setApiTotal(0);
    } finally {
      setLoading(false);
    }
  }, [restaurantId, search, sentimentFilter, aspectFilter, sortOrder, page]);

  useEffect(() => {
    loadFromApi();
  }, [loadFromApi]);

  const totalPages = Math.max(1, Math.ceil(apiTotal / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const startIndex = apiTotal === 0 ? 0 : (safePage - 1) * PAGE_SIZE + 1;
  const endIndex = Math.min(safePage * PAGE_SIZE, apiTotal);

  const pillLabels = {
    All: `All (${(apiCounts.All ?? 0).toLocaleString()})`,
    Positive: `Positive (${(apiCounts.Positive ?? 0).toLocaleString()})`,
    Negative: `Negative (${(apiCounts.Negative ?? 0).toLocaleString()})`,
    Neutral: `Neutral (${(apiCounts.Neutral ?? 0).toLocaleString()})`,
  };

  const toggleNewAspect = (asp) => {
    setNewAspects((prev) =>
      prev.includes(asp) ? prev.filter((item) => item !== asp) : [...prev, asp]
    );
  };

  const handleCreateReview = async (e) => {
    e.preventDefault();
    setFormError('');
    if (newText.trim().length < 5) {
      setFormError('Please enter at least 5 characters for the review text.');
      return;
    }
    setSaving(true);
    try {
      await createReviewApi({
        restaurantId,
        customerName: newCustomerName.trim() || null,
        reviewText: newText.trim(),
        overallRating: parseFloat(newRating),
        sentiment: newSentiment,
        aspects: newAspects,
      });
      await loadFromApi();
      onReviewsChanged?.();
      setAddOpen(false);
      setNewCustomerName('');
      setNewText('');
      setNewRating('5.0');
      setNewSentiment('Positive');
      setNewAspects(['Food Quality']);
    } catch (err) {
      setFormError(err.message || 'Unable to save review.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveEdit = async (e) => {
    e.preventDefault();
    if (!selectedReview?.dbId) return;
    setSaving(true);
    try {
      const updated = await updateReviewApi(selectedReview.dbId, {
        review_text: editText.trim(),
        overall_rating: parseFloat(editRating),
      });
      setSelectedReview(updated);
      await loadFromApi();
      onReviewsChanged?.();
      setEditMode(false);
    } finally {
      setSaving(false);
    }
  };

  const restaurantHasZeroReviews = (apiCounts.All ?? 0) === 0;

  return (
    <div className="flex flex-col gap-6">
      {/* Search & Filter Bar */}
      <section className="bg-white border border-orange-200/70 rounded-xl shadow-sm p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex-1 max-w-md relative flex items-center">
          <Icon
            name="search"
            size={18}
            className="text-light-outline absolute left-3 pointer-events-none"
          />
          <input
            type="search"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search review text, dishes, or staff mentions..."
            className="w-full pl-9 pr-3 py-2 rounded bg-light-surface-container-low border border-light-outline-variant text-body-md text-light-on-surface placeholder:text-light-outline focus:border-teal-accent focus:ring-1 focus:ring-teal-accent"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {[
            {
              key: 'All',
              label: pillLabels.All,
              activeCls: 'bg-orange-600 text-white',
              idleCls: 'bg-orange-50/60 text-stone-800 border border-orange-200/80',
            },
            {
              key: 'Positive',
              label: pillLabels.Positive,
              activeCls: 'bg-positive text-on-positive',
              idleCls: 'bg-positive-container text-on-positive-container',
            },
            {
              key: 'Negative',
              label: pillLabels.Negative,
              activeCls: 'bg-negative text-on-negative',
              idleCls: 'bg-negative-container text-on-negative-container',
            },
            {
              key: 'Neutral',
              label: pillLabels.Neutral,
              activeCls: 'bg-neutral-sentiment text-on-neutral-sentiment',
              idleCls: 'bg-neutral-sentiment-container text-on-neutral-sentiment-container',
            },
          ].map((pill) => {
            const active = sentimentFilter === pill.key;
            return (
              <button
                key={pill.key}
                type="button"
                onClick={() => {
                  setSentimentFilter(pill.key);
                  setPage(1);
                }}
                className={`px-3 py-1.5 rounded-full font-label text-label-sm transition-colors duration-state-change ${
                  active ? pill.activeCls : pill.idleCls
                }`}
              >
                {pill.label}
              </button>
            );
          })}

          <select
            aria-label="Filter by aspect"
            value={aspectFilter}
            onChange={(e) => {
              setAspectFilter(e.target.value);
              setPage(1);
            }}
            className="px-3 py-1.5 rounded bg-light-surface-container-low border border-light-outline-variant font-label text-label-sm text-light-on-surface focus:border-teal-accent focus:ring-1 focus:ring-teal-accent"
          >
            <option>All Aspects (8)</option>
            {ASPECT_OPTIONS.map((asp) => (
              <option key={asp}>{asp}</option>
            ))}
          </select>

          <Button
            variant="primary"
            size="sm"
            icon="add"
            onClick={() => setAddOpen(true)}
            disabled={!restaurantId}
          >
            Add Review
          </Button>
        </div>
      </section>

      {/* Reviews Table (No fake Date column) */}
      <section className="bg-white border border-orange-200/70 rounded-xl shadow-sm overflow-hidden">
        <div className="w-full overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-light-outline-variant bg-light-surface-container-low">
                <th
                  scope="col"
                  className="px-4 py-3 font-label text-label-sm uppercase tracking-wider text-light-on-surface-variant"
                >
                  ID
                </th>
                <th
                  scope="col"
                  className="px-4 py-3 font-label text-label-sm uppercase tracking-wider text-light-on-surface-variant"
                >
                  Customer Review
                </th>
                <th
                  scope="col"
                  aria-sort={sortOrder === 'desc' ? 'descending' : 'ascending'}
                  className="px-4 py-3 font-label text-label-sm uppercase tracking-wider text-light-on-surface"
                >
                  <button
                    type="button"
                    onClick={() =>
                      setSortOrder((prev) => (prev === 'desc' ? 'asc' : 'desc'))
                    }
                    className="inline-flex items-center gap-1 uppercase hover:text-light-secondary"
                  >
                    <span>Rating</span>
                    <Icon
                      name={sortOrder === 'desc' ? 'arrow_downward' : 'arrow_upward'}
                      size={14}
                    />
                  </button>
                </th>
                <th
                  scope="col"
                  className="px-4 py-3 font-label text-label-sm uppercase tracking-wider text-light-on-surface-variant"
                >
                  Sentiment
                </th>
                <th
                  scope="col"
                  className="px-4 py-3 font-label text-label-sm uppercase tracking-wider text-light-on-surface-variant"
                >
                  Detected Aspects
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-light-outline-variant">
              {loading ? (
                <tr>
                  <td
                    colSpan={5}
                    className="px-4 py-10 text-center font-body text-body-md text-light-on-surface-variant"
                  >
                    Loading reviews...
                  </td>
                </tr>
              ) : apiItems.length === 0 ? (
                <tr>
                  <td
                    colSpan={5}
                    className="px-4 py-10 text-center font-body text-body-md text-light-on-surface-variant"
                  >
                    {restaurantHasZeroReviews ? (
                      <span>No reviews available</span>
                    ) : (
                      <>
                        No reviews match the current filters.{' '}
                        <button
                          type="button"
                          onClick={() => {
                            setSearch('');
                            setSentimentFilter('All');
                            setAspectFilter('All Aspects (8)');
                            setPage(1);
                          }}
                          className="text-light-secondary font-label hover:underline ml-1"
                        >
                          Reset filters
                        </button>
                      </>
                    )}
                  </td>
                </tr>
              ) : (
                apiItems.map((review) => (
                  <tr
                    key={review.id}
                    onClick={() => {
                      setSelectedReview(review);
                      setEditText(review.text);
                      setEditRating(String(review.rating));
                      setEditMode(false);
                    }}
                    className="hover:bg-light-surface-container-low cursor-pointer transition-colors duration-state-change"
                  >
                    <td className="px-4 py-4 font-mono text-mono-sm text-light-on-surface-variant whitespace-nowrap">
                      {review.id}
                    </td>
                    <td className="px-4 py-4 font-body text-body-md text-light-on-surface max-w-lg">
                      {review.text}
                    </td>
                    <td className="px-4 py-4 font-title text-title-md text-light-on-surface tabular-nums">
                      {Number(review.rating).toFixed(1)}
                    </td>
                    <td className="px-4 py-4">
                      <SentimentBadge sentiment={review.sentiment} />
                    </td>
                    <td className="px-4 py-4 font-body text-body-sm text-light-on-surface-variant">
                      {review.aspectSummary}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <footer className="px-4 py-3 border-t border-light-outline-variant flex items-center justify-between bg-light-surface-container-low">
          <span className="font-body text-body-sm text-light-on-surface-variant tabular-nums">
            Showing {startIndex}–{endIndex} of {apiTotal.toLocaleString()} reviews
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="px-3 py-1 rounded bg-light-surface-container-lowest border border-light-outline-variant font-label text-label-sm text-light-on-surface disabled:opacity-40 hover:bg-light-surface-container transition-colors duration-state-change"
            >
              Previous
            </button>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="px-3 py-1 rounded bg-light-surface-container-lowest border border-light-outline-variant font-label text-label-sm text-light-on-surface disabled:opacity-40 hover:bg-light-surface-container transition-colors duration-state-change"
            >
              Next
            </button>
          </div>
        </footer>
      </section>

      {/* Review Inspection / Edit Modal */}
      {selectedReview && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-light-primary/40"
          role="dialog"
          aria-modal="true"
          aria-label={`Review ${selectedReview.id} details`}
        >
          <div className="w-full max-w-lg bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-6 shadow-sm flex flex-col gap-4">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-light-outline-variant">
              <div className="flex items-center gap-2.5">
                <span className="font-mono text-mono-sm text-violet-accent">
                  {selectedReview.id}
                </span>
                <SentimentBadge sentiment={selectedReview.sentiment} />
                <Badge tone="muted" mono>
                  {Number(selectedReview.rating).toFixed(1)}★
                </Badge>
              </div>
              <button
                type="button"
                onClick={() => setSelectedReview(null)}
                aria-label="Close review details"
                className="text-light-outline hover:text-light-on-surface"
              >
                <Icon name="close" size={20} />
              </button>
            </div>

            {editMode ? (
              <form onSubmit={handleSaveEdit} className="flex flex-col gap-3">
                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-sm text-light-on-surface">
                    Review Text
                  </span>
                  <textarea
                    rows={3}
                    value={editText}
                    onChange={(e) => setEditText(e.target.value)}
                    className="w-full px-3 py-2 rounded bg-light-surface-container-low border border-light-outline-variant text-body-md"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-sm text-light-on-surface">
                    Rating (1.0 – 5.0)
                  </span>
                  <input
                    type="number"
                    min="1"
                    max="5"
                    step="0.5"
                    value={editRating}
                    onChange={(e) => setEditRating(e.target.value)}
                    className="w-32 px-3 py-1.5 rounded bg-light-surface-container-low border border-light-outline-variant text-body-md"
                  />
                </label>
                <div className="flex justify-end gap-2 pt-2">
                  <Button variant="secondary" size="sm" onClick={() => setEditMode(false)}>
                    Cancel
                  </Button>
                  <Button type="submit" variant="primary" size="sm" disabled={saving}>
                    {saving ? 'Saving...' : 'Save Changes'}
                  </Button>
                </div>
              </form>
            ) : (
              <>
                <p className="font-body text-body-lg text-light-on-surface">
                  &ldquo;{selectedReview.text}&rdquo;
                </p>
                <div className="flex flex-wrap gap-2">
                  {selectedReview.aspects.map((asp) => (
                    <Badge key={asp} tone="teal">
                      {asp}
                    </Badge>
                  ))}
                </div>
                <div className="pt-3 border-t border-light-outline-variant flex flex-wrap items-center justify-between gap-3">
                  <span className="font-mono text-mono-sm text-light-on-surface-variant">
                    Zomato Record
                  </span>
                  <div className="flex items-center gap-2">
                    <Button variant="secondary" size="sm" onClick={() => setEditMode(true)}>
                      Edit
                    </Button>
                    <Button
                      variant="violet"
                      size="sm"
                      icon="auto_awesome"
                      onClick={() => {
                        const text = `Analyze feedback: "${selectedReview.text}"`;
                        setSelectedReview(null);
                        onAskAboutReview(text);
                      }}
                    >
                      Ask ReviewIntel
                    </Button>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* Add Review Modal */}
      {addOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-light-primary/40"
          role="dialog"
          aria-modal="true"
          aria-label="Add customer review"
        >
          <form
            onSubmit={handleCreateReview}
            className="w-full max-w-lg bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-6 shadow-sm flex flex-col gap-4"
          >
            <div className="flex items-center justify-between pb-3 border-b border-light-outline-variant">
              <h3 className="font-headline text-title-lg text-light-on-surface">
                Add Customer Review
              </h3>
              <button
                type="button"
                onClick={() => setAddOpen(false)}
                aria-label="Close modal"
                className="text-light-outline hover:text-light-on-surface"
              >
                <Icon name="close" size={20} />
              </button>
            </div>

            {formError && (
              <div className="p-2.5 rounded bg-negative-container text-on-negative-container font-body text-body-sm">
                {formError}
              </div>
            )}

            <label className="flex flex-col gap-1.5">
              <span className="font-label text-label-lg text-light-on-surface">
                Customer Name (Optional)
              </span>
              <input
                type="text"
                maxLength={100}
                value={newCustomerName}
                onChange={(e) => setNewCustomerName(e.target.value)}
                placeholder="e.g. Priya Sharma"
                className="w-full px-3 py-2 rounded bg-light-surface-container-low border border-light-outline-variant text-body-md focus:border-teal-accent focus:ring-1 focus:ring-teal-accent"
              />
            </label>

            <label className="flex flex-col gap-1.5">
              <span className="font-label text-label-lg text-light-on-surface">
                Review Text
              </span>
              <textarea
                rows={3}
                value={newText}
                onChange={(e) => setNewText(e.target.value)}
                placeholder="Describe dish quality, service pacing, ambience, or delivery experience..."
                className="w-full px-3 py-2 rounded bg-light-surface-container-low border border-light-outline-variant text-body-md focus:border-teal-accent focus:ring-1 focus:ring-teal-accent"
              />
            </label>

            <div className="grid grid-cols-2 gap-4">
              <label className="flex flex-col gap-1.5">
                <span className="font-label text-label-lg text-light-on-surface">
                  Overall Rating
                </span>
                <select
                  value={newRating}
                  onChange={(e) => setNewRating(e.target.value)}
                  className="px-3 py-2 rounded bg-light-surface-container-low border border-light-outline-variant text-body-md"
                >
                  <option value="5.0">5.0 ★</option>
                  <option value="4.5">4.5 ★</option>
                  <option value="4.0">4.0 ★</option>
                  <option value="3.5">3.5 ★</option>
                  <option value="3.0">3.0 ★</option>
                  <option value="2.0">2.0 ★</option>
                  <option value="1.0">1.0 ★</option>
                </select>
              </label>

              <label className="flex flex-col gap-1.5">
                <span className="font-label text-label-lg text-light-on-surface">
                  Sentiment
                </span>
                <select
                  value={newSentiment}
                  onChange={(e) => setNewSentiment(e.target.value)}
                  className="px-3 py-2 rounded bg-light-surface-container-low border border-light-outline-variant text-body-md"
                >
                  <option value="Positive">Positive</option>
                  <option value="Neutral">Neutral</option>
                  <option value="Negative">Negative</option>
                </select>
              </label>
            </div>

            <div className="flex flex-col gap-1.5">
              <span className="font-label text-label-lg text-light-on-surface">
                Detected Aspects
              </span>
              <div className="flex flex-wrap gap-1.5">
                {ASPECT_OPTIONS.map((asp) => {
                  const selected = newAspects.includes(asp);
                  return (
                    <button
                      key={asp}
                      type="button"
                      onClick={() => toggleNewAspect(asp)}
                      className={`px-2.5 py-1 rounded-full font-label text-label-sm border transition-colors ${
                        selected
                          ? 'bg-teal-surface text-on-teal-surface border-teal-accent'
                          : 'bg-light-surface-container-low text-light-on-surface-variant border-light-outline-variant'
                      }`}
                    >
                      {asp}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="pt-3 border-t border-light-outline-variant flex justify-end gap-2">
              <Button variant="secondary" size="sm" onClick={() => setAddOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" size="sm" disabled={saving}>
                {saving ? 'Saving...' : 'Save Review'}
              </Button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
