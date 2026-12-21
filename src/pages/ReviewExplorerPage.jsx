import React, { useCallback, useEffect, useState } from 'react';
import { ASPECT_OPTIONS } from '../data/mockData';
import { Icon } from '../components/Icon';
import { SentimentBadge, Badge, StatusPill } from '../components/Badge';
import { getRatingTone } from '../utils/colorCoding';
import {
  buildSmartReplyDraft,
  getEligibleOffers,
  matchOfferForReview,
} from '../utils/offerMatcher';
import { Button } from '../components/Button';
import {
  createReviewApi,
  deleteReplyApi,
  fetchOffersApi,
  fetchRepliesApi,
  fetchReviewsApi,
  generateAiRepliesBatchApi,
  generateAiReviewReplyApi,
  getStoredToken,
  saveReplyApi,
  updateReplyApi,
  updateReviewApi,
} from '../api/client';

const DEFAULT_PAGE_SIZE = 50;
const PAGE_SIZE_OPTIONS = [15, 50, 60];
const SORT_STORAGE_KEY = 'reviewintel_reviews_sort';
const TOPIC_FILTER_OPTIONS = Array.from(new Set([...ASPECT_OPTIONS, 'Hygiene']));

function getStoredSort() {
  try {
    return sessionStorage.getItem(SORT_STORAGE_KEY) || 'highest_rated';
  } catch {
    return 'highest_rated';
  }
}

function buildPageNumbers(current, total) {
  if (total <= 7) {
    return Array.from({ length: total }, (_, i) => i + 1);
  }
  const pages = [1];
  if (current > 3) pages.push('...');
  const start = Math.max(2, current - 1);
  const end = Math.min(total - 1, current + 1);
  for (let p = start; p <= end; p += 1) pages.push(p);
  if (current < total - 2) pages.push('...');
  pages.push(total);
  return pages;
}

export function ReviewExplorerPage({
  restaurantId,
  initialAspect = 'All Aspects (8)',
  initialReviewIds = [],
  onClearReviewIds,
  pendingOfferText = '',
  onClearPendingOffer,
  onAskAboutReview,
  onReviewsChanged,
}) {
  const [search, setSearch] = useState('');
  const [sentimentFilter, setSentimentFilter] = useState('All');
  const [aspectFilter, setAspectFilter] = useState(initialAspect);
  const [ratingFilter, setRatingFilter] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [replyStatusFilter, setReplyStatusFilter] = useState('All');
  const [reviewIdsFilter, setReviewIdsFilter] = useState(initialReviewIds);
  const [sortOption, setSortOption] = useState(getStoredSort);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const [selectedReview, setSelectedReview] = useState(null);
  const [expandedTextIds, setExpandedTextIds] = useState({});
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const [exportingCsv, setExportingCsv] = useState(false);

  const [apiItems, setApiItems] = useState([]);
  const [apiTotal, setApiTotal] = useState(0);
  const [apiCounts, setApiCounts] = useState({ All: 0, Positive: 0, Negative: 0, Neutral: 0, needs_reply: 0 });
  const [repliesByReviewId, setRepliesByReviewId] = useState({});
  const [eligibleOffers, setEligibleOffers] = useState([]);
  const [suggestedMatch, setSuggestedMatch] = useState({ offer: null, reason: '' });
  const [selectedOfferId, setSelectedOfferId] = useState(null);
  const [offerCleared, setOfferCleared] = useState(false);
  const [showOfferChooser, setShowOfferChooser] = useState(false);
  const [replyModalReview, setReplyModalReview] = useState(null);
  const [replyDraft, setReplyDraft] = useState('');
  const [replyError, setReplyError] = useState('');
  const [replySaving, setReplySaving] = useState(false);
  const [aiReplyLoading, setAiReplyLoading] = useState(false);
  const [aiReplyMeta, setAiReplyMeta] = useState({ sentiment: '', topics: [], language: '' });
  const [replyCopied, setReplyCopied] = useState(false);
  const [batchRunning, setBatchRunning] = useState(false);
  const [batchProgress, setBatchProgress] = useState(null);
  const [rowBusyId, setRowBusyId] = useState(null);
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
    setReviewIdsFilter(initialReviewIds || []);
    setPage(1);
  }, [initialReviewIds]);

  useEffect(() => {
    setPage(1);
  }, [restaurantId]);

  const sortOrder = sortOption === 'lowest_rated' || sortOption === 'oldest' ? 'asc' : 'desc';

  const handleSortChange = (nextSort) => {
    setSortOption(nextSort);
    setPage(1);
    try {
      sessionStorage.setItem(SORT_STORAGE_KEY, nextSort);
    } catch {
      // ignore storage errors
    }
  };

  const loadFromApi = useCallback(async () => {
    if (!getStoredToken() || !restaurantId) {
      setApiItems([]);
      setApiTotal(0);
      setApiCounts({ All: 0, Positive: 0, Negative: 0, Neutral: 0, needs_reply: 0 });
      return;
    }
    setLoading(true);
    try {
      const [res, repliesRes, offersRes] = await Promise.all([
        fetchReviewsApi({
          restaurantId,
          search,
          sentiment: sentimentFilter,
          aspect: aspectFilter,
          ratingBucket: ratingFilter,
          replyStatus: replyStatusFilter,
          startDate,
          endDate,
          reviewIds: reviewIdsFilter,
          sortBy: sortOption,
          sortOrder,
          page,
          pageSize,
        }),
        fetchRepliesApi(restaurantId).catch(() => []),
        fetchOffersApi(restaurantId).catch(() => []),
      ]);
      setApiItems(res.items || []);
      setApiTotal(res.total || 0);
      setApiCounts(res.sentimentCounts || { All: 0, Positive: 0, Negative: 0, Neutral: 0, needs_reply: 0 });
      const replyMap = {};
      for (const rep of repliesRes || []) {
        replyMap[rep.review_id] = rep;
      }
      setRepliesByReviewId(replyMap);
      setEligibleOffers(getEligibleOffers(offersRes || []));
    } catch {
      setApiItems([]);
      setApiTotal(0);
    } finally {
      setLoading(false);
    }
  }, [restaurantId, search, sentimentFilter, aspectFilter, ratingFilter, replyStatusFilter, startDate, endDate, reviewIdsFilter, sortOption, sortOrder, page, pageSize]);

  useEffect(() => {
    loadFromApi();
  }, [loadFromApi]);

  useEffect(() => {
    if (
      pendingOfferText &&
      reviewIdsFilter &&
      reviewIdsFilter.length > 0 &&
      apiItems.length > 0 &&
      !replyModalReview
    ) {
      openReplyModal(apiItems[0]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingOfferText, reviewIdsFilter, apiItems]);

  const displayedItems = apiItems;

  const runAiReplyAgent = async (review, { regenerate = false } = {}) => {
    if (!review?.dbId) return;
    setAiReplyLoading(true);
    setReplyError('');
    setReplyCopied(false);
    try {
      const res = await generateAiReviewReplyApi(review.dbId, { regenerate });
      setReplyDraft(res?.reply || '');
      setAiReplyMeta({
        sentiment: res?.sentiment || review.sentiment || '',
        topics: Array.isArray(res?.topics) && res.topics.length > 0 ? res.topics : (review.aspects || []),
        language: res?.language || 'English',
      });
    } catch (err) {
      setReplyError(err?.message || 'Unable to generate AI reply right now.');
    } finally {
      setAiReplyLoading(false);
    }
  };

  const openReplyModal = (review) => {
    const existing = repliesByReviewId[review.dbId];
    const match = matchOfferForReview(review, eligibleOffers);
    setSuggestedMatch(match);
    setShowOfferChooser(false);
    setOfferCleared(false);
    setReplyModalReview(review);
    setReplyError('');
    setReplyCopied(false);
    setAiReplyMeta({
      sentiment: review.sentiment || '',
      topics: Array.isArray(review.aspects) ? review.aspects : [],
      language: '',
    });

    if (existing) {
      setSelectedOfferId(existing.offer_id || null);
      setOfferCleared(!existing.offer_id);
      setReplyDraft(existing.reply_text);
    } else if (pendingOfferText) {
      setSelectedOfferId(match.offer?.id || null);
      setReplyDraft(pendingOfferText);
    } else if (review.aiReplyDraft) {
      setSelectedOfferId(null);
      setReplyDraft(review.aiReplyDraft);
      setAiReplyMeta({
        sentiment: review.aiClassification || review.sentiment || '',
        topics: review.aiTopics?.length ? review.aiTopics : (review.aspects || []),
        language: review.aiLanguage || '',
      });
    } else {
      setSelectedOfferId(null);
      setReplyDraft('');
      runAiReplyAgent(review, { regenerate: false });
    }
  };

  const handleGenerateAllReplies = async ({ retryIds = null, regenerateAll = false } = {}) => {
    if (!restaurantId || batchRunning) return;
    const isRetry = Array.isArray(retryIds) && retryIds.length > 0;
    setBatchRunning(true);
    setBatchProgress({
      processed: 0,
      total: isRetry ? retryIds.length : (apiCounts.All || apiTotal || 0),
      failedIds: [],
      done: false,
      mode: regenerateAll ? 'regenerate' : 'pending',
    });
    let cumulative = 0;
    let initialTotal = isRetry ? retryIds.length : null;
    let cursorAfterId = 0;
    const allFailedIds = [];
    try {
      let done = false;
      let targetIds = isRetry ? [...retryIds] : null;
      while (!done) {
        let res = null;
        let lastErr = null;
        for (let attempt = 0; attempt < 2; attempt += 1) {
          try {
            res = await generateAiRepliesBatchApi(restaurantId, 10, {
              reviewIds: targetIds,
              regenerateAll,
              cursorAfterId,
            });
            lastErr = null;
            break;
          } catch (err) {
            lastErr = err;
          }
        }
        if (lastErr || !res) {
          break;
        }
        const newly = res?.newly_processed ?? 0;
        const rem = res?.remaining ?? 0;
        const batchFailed = Array.isArray(res?.failed_ids) ? res.failed_ids : [];
        if (batchFailed.length > 0) {
          allFailedIds.push(...batchFailed);
        }
        if (initialTotal === null) {
          initialTotal = newly + batchFailed.length + rem;
        }
        cumulative += newly;
        cursorAfterId = res?.next_cursor_id ?? cursorAfterId;
        setBatchProgress({
          processed: cumulative,
          total: initialTotal,
          failedIds: [...allFailedIds],
          done: false,
          mode: regenerateAll ? 'regenerate' : 'pending',
        });
        done = Boolean(res?.completed);
        if (!done && newly === 0 && batchFailed.length === 0) break;
        if (isRetry && targetIds) {
          targetIds = targetIds.slice(10);
          if (targetIds.length === 0) done = true;
        }
      }
      setBatchProgress((prev) => ({
        processed: cumulative,
        total: initialTotal ?? prev?.total ?? cumulative,
        failedIds: allFailedIds,
        done: true,
        mode: regenerateAll ? 'regenerate' : 'pending',
      }));
      await loadFromApi();
    } finally {
      setBatchRunning(false);
    }
  };

  const handleRowRegenerate = async (review) => {
    if (!review?.dbId || rowBusyId) return;
    setRowBusyId(review.dbId);
    try {
      const res = await generateAiReviewReplyApi(review.dbId, { regenerate: true });
      setApiItems((prev) =>
        prev.map((item) =>
          item.dbId === review.dbId
            ? {
                ...item,
                sentiment: res?.classification || res?.sentiment || item.sentiment,
                aiClassification: res?.classification || res?.sentiment || item.aiClassification,
                aiReplyDraft: res?.reply || '',
                aiTopics: res?.topics || item.aiTopics,
                aiLanguage: res?.language || item.aiLanguage,
              }
            : item
        )
      );
    } finally {
      setRowBusyId(null);
    }
  };

  const handleRowPost = async (review) => {
    const draft = (review?.aiReplyDraft || '').trim();
    if (!review?.dbId || !draft || rowBusyId) return;
    setRowBusyId(review.dbId);
    try {
      const saved = await saveReplyApi(review.dbId, draft, null);
      setRepliesByReviewId((prev) => ({ ...prev, [review.dbId]: saved }));
      await loadFromApi();
    } finally {
      setRowBusyId(null);
    }
  };

  const handleCopyReply = async () => {
    const text = replyDraft.trim();
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setReplyCopied(true);
      setTimeout(() => setReplyCopied(false), 2000);
    } catch {
      setReplyError('Unable to copy to clipboard.');
    }
  };

  const applyOfferToDraft = (offer) => {
    if (!replyModalReview) return;
    setOfferCleared(!offer);
    setSelectedOfferId(offer ? offer.id : null);
    setReplyDraft(buildSmartReplyDraft(replyModalReview, offer, replyModalReview.restaurantName || 'our restaurant'));
    setShowOfferChooser(false);
    setReplyError('');
  };

  const handleSuggestReply = () => {
    if (!replyModalReview) return;
    const chosen = offerCleared
      ? null
      : eligibleOffers.find((o) => String(o.id) === String(selectedOfferId)) ||
        suggestedMatch.offer ||
        null;
    setSelectedOfferId(chosen ? chosen.id : null);
    setReplyDraft(buildSmartReplyDraft(replyModalReview, chosen, replyModalReview.restaurantName || 'our restaurant'));
    setReplyError('');
  };

  const handleSendReply = async (e) => {
    e.preventDefault();
    if (!replyModalReview) return;
    const trimmed = replyDraft.trim();
    if (!trimmed) {
      setReplyError('Reply cannot be empty.');
      return;
    }
    setReplySaving(true);
    setReplyError('');
    try {
      const existing = repliesByReviewId[replyModalReview.dbId];
      const saved = existing
        ? await updateReplyApi(replyModalReview.dbId, trimmed, selectedOfferId)
        : await saveReplyApi(replyModalReview.dbId, trimmed, selectedOfferId);
      setRepliesByReviewId((prev) => ({ ...prev, [replyModalReview.dbId]: saved }));
      setReplyModalReview(null);
      setReplyDraft('');
      onClearPendingOffer?.();
      await loadFromApi();
    } catch (err) {
      setReplyError(err.message || 'Unable to save reply.');
    } finally {
      setReplySaving(false);
    }
  };

  const handleDeleteReply = async (reviewId) => {
    try {
      await deleteReplyApi(reviewId);
      setRepliesByReviewId((prev) => {
        const next = { ...prev };
        delete next[reviewId];
        return next;
      });
      await loadFromApi();
    } catch {
      // ignore
    }
  };

  const totalPages = Math.max(1, Math.ceil(apiTotal / pageSize));
  const safePage = Math.min(page, totalPages);
  const startIndex = apiTotal === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const endIndex = Math.min(safePage * pageSize, apiTotal);

  const pillLabels = {
    All: `All (${(apiCounts.All ?? 0).toLocaleString()})`,
    Positive: `Positive (${(apiCounts.Positive ?? 0).toLocaleString()})`,
    Negative: `Negative (${(apiCounts.Negative ?? 0).toLocaleString()})`,
    Neutral: `Neutral (${(apiCounts.Neutral ?? 0).toLocaleString()})`,
    Spam: `Spam (${(apiCounts.Spam ?? 0).toLocaleString()})`,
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

  const hasActiveFilters = Boolean(
    search.trim() ||
      sentimentFilter !== 'All' ||
      aspectFilter !== 'All Aspects (8)' ||
      ratingFilter ||
      startDate ||
      endDate ||
      replyStatusFilter !== 'All' ||
      (reviewIdsFilter && reviewIdsFilter.length > 0)
  );

  const clearAllFilters = () => {
    setSearch('');
    setSentimentFilter('All');
    setAspectFilter('All Aspects (8)');
    setRatingFilter('');
    setStartDate('');
    setEndDate('');
    setReplyStatusFilter('All');
    setReviewIdsFilter([]);
    onClearReviewIds?.();
    setPage(1);
  };

  const handleDownloadCsv = async () => {
    if (!restaurantId || exportingCsv) return;
    setExportingCsv(true);
    try {
      const allRows = [];
      let p = 1;
      let total = 1;
      while (allRows.length < total && p <= 200) {
        const res = await fetchReviewsApi({
          restaurantId,
          search,
          sentiment: sentimentFilter,
          aspect: aspectFilter,
          ratingBucket: ratingFilter,
          replyStatus: replyStatusFilter,
          startDate,
          endDate,
          reviewIds: reviewIdsFilter,
          sortBy: sortOption,
          sortOrder,
          page: p,
          pageSize: 100,
        });
        total = res.total || 0;
        if (!res.items || res.items.length === 0) break;
        allRows.push(...res.items);
        if (allRows.length >= total) break;
        p += 1;
      }
      const headers = ['ID', 'Date', 'Rating', 'Sentiment', 'Topics', 'Reply Status', 'Review Text'];
      const csvRows = allRows.map((rev) => [
        rev.id,
        rev.reviewDate || '',
        rev.rating,
        rev.sentiment,
        (rev.aspects || []).join('; '),
        repliesByReviewId[rev.dbId] ? 'Replied' : 'Not replied',
        (rev.text || '').replace(/\r?\n/g, ' '),
      ]);
      const csv = [headers, ...csvRows]
        .map((cols) => cols.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(','))
        .join('\n');
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `reviews-${restaurantId}-filtered.csv`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } finally {
      setExportingCsv(false);
    }
  };

  const needsReplyCount = apiCounts.needs_reply ?? 0;

  return (
    <div className="flex flex-col gap-5 pb-[90px]">
      {/* Needs Reply Banner + Top Actions */}
      {batchProgress && (batchRunning || batchProgress.failedIds?.length > 0 || batchProgress.done) && (
        <div className="ri-card p-3.5 flex flex-col gap-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-label text-[var(--text-primary)]">
            <span>
              {batchRunning
                ? 'Replying to pending reviews...'
                : batchProgress.failedIds?.length > 0
                  ? `Replied ${batchProgress.processed} of ${batchProgress.total}, ${batchProgress.failedIds.length} failed`
                  : `Replied ${batchProgress.processed} of ${batchProgress.total}`}
            </span>
            <div className="flex items-center gap-3">
              <span className="font-mono text-[var(--accent-primary)]">
                Replied {batchProgress.processed} of {batchProgress.total}
              </span>
              {!batchRunning && batchProgress.failedIds?.length > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    handleGenerateAllReplies({
                      retryIds: batchProgress.failedIds,
                      regenerateAll: batchProgress.mode === 'regenerate',
                    })
                  }
                  className="px-2.5 py-1 rounded-lg bg-[var(--accent-primary)] text-white font-semibold hover:opacity-90"
                >
                  Retry
                </button>
              )}
            </div>
          </div>
          {batchRunning && (
            <div className="w-full h-2 rounded-full bg-[var(--chart-track)] overflow-hidden">
              <div
                className="h-full bg-[var(--accent-primary)] transition-all duration-300"
                style={{
                  width: `${
                    batchProgress.total > 0
                      ? Math.min(100, Math.round((batchProgress.processed / batchProgress.total) * 100))
                      : 0
                  }%`,
                }}
              />
            </div>
          )}
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          {needsReplyCount > 0 ? (
            <button
              type="button"
              onClick={() => {
                setSentimentFilter('Negative');
                setReplyStatusFilter('Not replied');
                setPage(1);
              }}
              className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[var(--sentiment-negative-bg)] text-[var(--sentiment-negative)] border border-red-500/30 font-label text-label-sm hover:opacity-90 transition-opacity"
            >
              <Icon name="priority_high" size={15} />
              <span>
                {needsReplyCount} {needsReplyCount === 1 ? 'review needs' : 'reviews need'} a reply
              </span>
            </button>
          ) : (
            <span className="font-body text-body-sm text-[var(--text-secondary)]">
              All negative reviews have been addressed.
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            icon="filter_list"
            onClick={() => setMobileFiltersOpen((p) => !p)}
            className="md:hidden"
          >
            Filters
          </Button>
          <Button
            variant="secondary"
            size="sm"
            icon="auto_awesome"
            onClick={() => handleGenerateAllReplies({ regenerateAll: false })}
            disabled={!restaurantId || apiTotal === 0 || batchRunning}
          >
            {batchRunning && batchProgress?.mode !== 'regenerate'
              ? `Replied ${batchProgress?.processed ?? 0} of ${batchProgress?.total ?? 0}...`
              : 'Reply to all pending reviews'}
          </Button>
          <Button
            variant="secondary"
            size="sm"
            icon="refresh"
            onClick={() => handleGenerateAllReplies({ regenerateAll: true })}
            disabled={!restaurantId || apiTotal === 0 || batchRunning}
          >
            {batchRunning && batchProgress?.mode === 'regenerate'
              ? `Regenerated ${batchProgress?.processed ?? 0} of ${batchProgress?.total ?? 0}...`
              : 'Regenerate all replies'}
          </Button>
          <Button
            variant="secondary"
            size="sm"
            icon="download"
            onClick={handleDownloadCsv}
            disabled={!restaurantId || apiTotal === 0 || exportingCsv}
          >
            {exportingCsv ? 'Exporting...' : 'Download CSV'}
          </Button>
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
      </div>

      {/* Search & Filter Bar */}
      <section className={`ri-card p-5 flex-col gap-4 ${mobileFiltersOpen ? 'flex' : 'hidden md:flex'}`}>
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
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
                activeCls: 'bg-[var(--accent-primary)] text-white',
                idleCls: 'bg-[var(--bg-elevated)] text-[var(--text-primary)] border border-[var(--border-subtle)]',
              },
              {
                key: 'Positive',
                label: pillLabels.Positive,
                activeCls: 'bg-positive text-on-positive dark:text-[#160a17] font-semibold',
                idleCls: 'bg-positive-container text-on-positive-container',
              },
              {
                key: 'Negative',
                label: pillLabels.Negative,
                activeCls: 'bg-negative text-on-negative dark:text-[#160a17] font-semibold',
                idleCls: 'bg-negative-container text-on-negative-container',
              },
              {
                key: 'Neutral',
                label: pillLabels.Neutral,
                activeCls: 'bg-neutral-sentiment text-on-neutral-sentiment dark:text-[#160a17] font-semibold',
                idleCls: 'bg-neutral-sentiment-container text-on-neutral-sentiment-container',
              },
              {
                key: 'Spam',
                label: pillLabels.Spam,
                activeCls: 'bg-negative text-on-negative dark:text-[#160a17] font-semibold',
                idleCls: 'bg-negative-container text-on-negative-container',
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
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            aria-label="Filter by rating"
            value={ratingFilter}
            onChange={(e) => {
              setRatingFilter(e.target.value);
              setPage(1);
            }}
            className="px-3 py-1.5 rounded bg-light-surface-container-low border border-light-outline-variant font-label text-label-sm text-light-on-surface"
          >
            <option value="">Rating: All</option>
            <option value="5">5 ★</option>
            <option value="4">4 ★</option>
            <option value="3">3 ★</option>
            <option value="2">2 ★</option>
            <option value="1">1 ★</option>
          </select>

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
            {TOPIC_FILTER_OPTIONS.map((asp) => (
              <option key={asp}>{asp}</option>
            ))}
          </select>

          <select
            aria-label="Filter by reply status"
            value={replyStatusFilter}
            onChange={(e) => {
              setReplyStatusFilter(e.target.value);
              setPage(1);
            }}
            className="px-3 py-1.5 rounded bg-light-surface-container-low border border-light-outline-variant font-label text-label-sm text-light-on-surface focus:border-teal-accent focus:ring-1 focus:ring-teal-accent"
          >
            <option value="All">Reply status: All</option>
            <option value="Replied">Replied</option>
            <option value="Not replied">Not replied</option>
          </select>

          <div className="flex items-center gap-1.5">
            <input
              type="date"
              aria-label="Filter start date"
              value={startDate}
              onChange={(e) => {
                setStartDate(e.target.value);
                setPage(1);
              }}
              className="px-2.5 py-1.5 rounded bg-light-surface-container-low border border-light-outline-variant font-label text-label-sm text-light-on-surface"
            />
            <span className="text-xs text-[var(--text-secondary)]">to</span>
            <input
              type="date"
              aria-label="Filter end date"
              value={endDate}
              onChange={(e) => {
                setEndDate(e.target.value);
                setPage(1);
              }}
              className="px-2.5 py-1.5 rounded bg-light-surface-container-low border border-light-outline-variant font-label text-label-sm text-light-on-surface"
            />
          </div>

          <select
            aria-label="Sort reviews"
            value={sortOption}
            onChange={(e) => handleSortChange(e.target.value)}
            className="px-3 py-1.5 rounded bg-light-surface-container-low border border-light-outline-variant font-label text-label-sm text-light-on-surface ml-auto"
          >
            <option value="highest_rated">Sort: Highest rating</option>
            <option value="lowest_rated">Sort: Lowest rating</option>
            <option value="newest">Sort: Newest</option>
            <option value="oldest">Sort: Oldest</option>
          </select>
        </div>

        {/* Active Filter Chips */}
        {hasActiveFilters && (
          <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-[var(--border-subtle)]">
            <span className="font-label text-xs text-[var(--text-secondary)]">Active filters:</span>
            {sentimentFilter !== 'All' && (
              <button
                type="button"
                onClick={() => { setSentimentFilter('All'); setPage(1); }}
                className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[var(--accent-tint)] text-[var(--accent-primary)] font-label text-xs"
              >
                Sentiment: {sentimentFilter} &times;
              </button>
            )}
            {ratingFilter && (
              <button
                type="button"
                onClick={() => { setRatingFilter(''); setPage(1); }}
                className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[var(--accent-tint)] text-[var(--accent-primary)] font-label text-xs"
              >
                Rating: {ratingFilter} ★ &times;
              </button>
            )}
            {aspectFilter !== 'All Aspects (8)' && (
              <button
                type="button"
                onClick={() => { setAspectFilter('All Aspects (8)'); setPage(1); }}
                className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[var(--accent-tint)] text-[var(--accent-primary)] font-label text-xs"
              >
                Topic: {aspectFilter} &times;
              </button>
            )}
            {replyStatusFilter !== 'All' && (
              <button
                type="button"
                onClick={() => { setReplyStatusFilter('All'); setPage(1); }}
                className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[var(--accent-tint)] text-[var(--accent-primary)] font-label text-xs"
              >
                Reply: {replyStatusFilter} &times;
              </button>
            )}
            {(startDate || endDate) && (
              <button
                type="button"
                onClick={() => { setStartDate(''); setEndDate(''); setPage(1); }}
                className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[var(--accent-tint)] text-[var(--accent-primary)] font-label text-xs"
              >
                Dates: {startDate || '...'} to {endDate || '...'} &times;
              </button>
            )}
            {search.trim() && (
              <button
                type="button"
                onClick={() => { setSearch(''); setPage(1); }}
                className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[var(--accent-tint)] text-[var(--accent-primary)] font-label text-xs"
              >
                &ldquo;{search.trim()}&rdquo; &times;
              </button>
            )}
            {reviewIdsFilter && reviewIdsFilter.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setReviewIdsFilter([]);
                  onClearReviewIds?.();
                  setPage(1);
                }}
                className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[var(--accent-tint)] text-[var(--accent-primary)] font-label text-xs"
              >
                Selected reviews ({reviewIdsFilter.length}) &times;
              </button>
            )}
            <button
              type="button"
              onClick={clearAllFilters}
              className="font-label text-xs text-[var(--accent-primary)] hover:underline ml-1"
            >
              Clear all
            </button>
          </div>
        )}
      </section>

      {/* Reviews Table (No fake Date column) */}
      <section className="ri-card overflow-hidden">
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
                      handleSortChange(sortOption === 'highest_rated' ? 'lowest_rated' : 'highest_rated')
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
                <th
                  scope="col"
                  className="px-4 py-3 font-label text-label-sm uppercase tracking-wider text-light-on-surface-variant"
                >
                  Action
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-light-outline-variant">
              {loading ? (
                Array.from({ length: 5 }).map((_, idx) => (
                  <tr key={`skel-${idx}`}>
                    <td colSpan={6} className="px-4 py-3.5">
                      <div className="h-5 w-full animate-pulse rounded bg-[var(--border-subtle)]/60" />
                    </td>
                  </tr>
                ))
              ) : displayedItems.length === 0 ? (
                <tr>
                  <td
                    colSpan={6}
                    className="px-4 py-10 text-center font-body text-body-md text-light-on-surface-variant"
                  >
                    {restaurantHasZeroReviews ? (
                      <span>No reviews available</span>
                    ) : (
                      <>
                        No reviews match the current filters.{' '}
                        <button
                          type="button"
                          onClick={clearAllFilters}
                          className="text-[var(--accent-primary)] font-label hover:underline ml-1"
                        >
                          Clear filters
                        </button>
                      </>
                    )}
                  </td>
                </tr>
              ) : (
                displayedItems.map((review) => {
                  const ownerReply = repliesByReviewId[review.dbId];
                  const isSpam = review.sentiment === 'Spam' || review.aiClassification === 'Spam';
                  const isUrgent = !isSpam && !ownerReply && (review.sentiment === 'Negative' || Number(review.rating) <= 2.5);
                  const isExpanded = Boolean(expandedTextIds[review.dbId]);
                  const isLong =
                    (review.text || '').length > 120 ||
                    (review.text || '').split('\n').length > 3;
                  return (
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
                    <td className="px-3.5 py-2.5 font-mono text-mono-sm text-light-on-surface-variant whitespace-nowrap align-top">
                      <div>{review.id}</div>
                      {review.reviewDate && (
                        <div className="text-[11px] opacity-75">{review.reviewDate}</div>
                      )}
                    </td>
                    <td className="px-3.5 py-2.5 font-body text-body-sm text-light-on-surface max-w-lg leading-snug align-top">
                      <p className={!isExpanded && isLong ? 'line-clamp-3' : ''}>{review.text}</p>
                      {isLong && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setExpandedTextIds((prev) => ({
                              ...prev,
                              [review.dbId]: !prev[review.dbId],
                            }));
                          }}
                          className="mt-1 font-label text-xs text-[var(--accent-primary)] hover:underline"
                        >
                          {isExpanded ? 'Show less' : 'Read more'}
                        </button>
                      )}
                      {isSpam ? (
                        <div className="mt-2 px-2.5 py-1.5 rounded-lg bg-[var(--sentiment-negative-bg)] border border-red-500/25 text-xs font-label text-[var(--sentiment-negative)]">
                          Marked as spam - no reply needed
                        </div>
                      ) : ownerReply ? (
                        <div
                          onClick={(e) => e.stopPropagation()}
                          className="mt-2 p-2.5 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] flex flex-col gap-1"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <Badge tone="muted">Replied</Badge>
                              {ownerReply.offer_id && <Badge tone="muted">Offer sent</Badge>}
                              <span className="font-label text-xs font-semibold text-[var(--text-primary)]">
                                {ownerReply.owner_name}
                              </span>
                              <span className="font-mono text-[11px] text-[var(--text-secondary)]">
                                {String(ownerReply.replied_at).slice(0, 10)}
                              </span>
                            </div>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => openReplyModal(review)}
                                className="font-label text-xs text-[var(--accent-primary)] hover:underline"
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteReply(review.dbId)}
                                className="font-label text-xs text-[var(--text-secondary)] hover:underline"
                              >
                                Delete
                              </button>
                            </div>
                          </div>
                          <p className="font-body text-xs text-[var(--text-primary)]">
                            {ownerReply.reply_text}
                          </p>
                        </div>
                      ) : review.aiReplyDraft ? (
                        <div
                          onClick={(e) => e.stopPropagation()}
                          className="mt-2 p-2.5 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--accent-border)] flex flex-col gap-1.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <Badge tone="violet">AI Draft</Badge>
                              {review.aiLanguage && (
                                <span className="font-mono text-[11px] text-[var(--text-secondary)]">
                                  {review.aiLanguage}
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-2.5">
                              <button
                                type="button"
                                onClick={() => openReplyModal(review)}
                                className="font-label text-xs text-[var(--accent-primary)] hover:underline"
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                disabled={rowBusyId === review.dbId}
                                onClick={() => handleRowRegenerate(review)}
                                className="font-label text-xs text-[var(--text-primary)] hover:underline disabled:opacity-50"
                              >
                                {rowBusyId === review.dbId ? 'Regenerating...' : 'Regenerate'}
                              </button>
                              <button
                                type="button"
                                disabled={rowBusyId === review.dbId}
                                onClick={() => handleRowPost(review)}
                                className="font-label text-xs font-semibold text-[var(--accent-primary)] hover:underline disabled:opacity-50"
                              >
                                Post
                              </button>
                            </div>
                          </div>
                          <p className="font-body text-xs text-[var(--text-primary)]">
                            {review.aiReplyDraft}
                          </p>
                        </div>
                      ) : null}
                    </td>
                    <td className="px-3.5 py-2.5 whitespace-nowrap align-top">
                      <StatusPill toneInfo={getRatingTone(review.rating)} />
                    </td>
                    <td className="px-3.5 py-2.5 align-top">
                      <div className="flex flex-col items-start gap-1">
                        <SentimentBadge sentiment={review.sentiment} />
                        {isUrgent && <Badge tone="negative">Urgent</Badge>}
                      </div>
                    </td>
                    <td className="px-3.5 py-2.5 font-body text-body-sm text-light-on-surface-variant align-top">
                      <div className="flex flex-wrap gap-1.5">
                        {(review.aspects || []).length > 0 ? (
                          review.aspects.map((asp) => (
                            <button
                              key={asp}
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setAspectFilter(asp);
                                setPage(1);
                              }}
                              className={`px-2 py-0.5 rounded-full border text-xs transition-colors ${
                                aspectFilter === asp
                                  ? 'bg-[var(--accent-tint)] border-[var(--accent-primary)] text-[var(--accent-primary)] font-semibold'
                                  : 'bg-[var(--bg-elevated)] border-[var(--border-subtle)] text-[var(--text-primary)] hover:border-[var(--accent-primary)]'
                              }`}
                            >
                              {asp}
                            </button>
                          ))
                        ) : (
                          <span>{review.aspectSummary}</span>
                        )}
                      </div>
                    </td>
                    <td
                      className="px-3.5 py-2.5 whitespace-nowrap align-top"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {!isSpam && (
                        <Button
                          variant="primary"
                          size="sm"
                          icon="reply"
                          onClick={() => openReplyModal(review)}
                          className="min-h-[40px]"
                        >
                          {ownerReply ? 'Edit reply' : 'Reply'}
                        </Button>
                      )}
                    </td>
                  </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <footer className="px-4 py-3 border-t border-light-outline-variant flex flex-wrap items-center justify-start gap-3.5 bg-light-surface-container-low">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="min-h-[40px] px-4 py-2 rounded-lg bg-light-surface-container-lowest border border-light-outline-variant font-label text-label-sm text-light-on-surface disabled:opacity-40 disabled:cursor-not-allowed hover:bg-light-surface-container focus:outline-none focus:ring-2 focus:ring-[var(--accent-primary)] transition-colors duration-state-change"
            >
              Previous
            </button>
            {buildPageNumbers(safePage, totalPages).map((pg, idx) =>
              pg === '...' ? (
                <span key={`ell-${idx}`} className="px-1.5 font-mono text-xs text-[var(--text-secondary)]">
                  ...
                </span>
              ) : (
                <button
                  key={`pg-${pg}`}
                  type="button"
                  onClick={() => setPage(pg)}
                  className={`min-h-[40px] min-w-[36px] px-2.5 py-1.5 rounded-lg border font-label text-label-sm transition-colors ${
                    pg === safePage
                      ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                      : 'bg-light-surface-container-lowest border-light-outline-variant text-light-on-surface hover:bg-light-surface-container'
                  }`}
                >
                  {pg}
                </button>
              )
            )}
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="min-h-[40px] px-4 py-2 rounded-lg bg-light-surface-container-lowest border border-light-outline-variant font-label text-label-sm text-light-on-surface disabled:opacity-40 disabled:cursor-not-allowed hover:bg-light-surface-container focus:outline-none focus:ring-2 focus:ring-[var(--accent-primary)] transition-colors duration-state-change"
            >
              Next
            </button>
          </div>
          <label className="inline-flex items-center gap-2 font-body text-body-sm text-light-on-surface-variant">
            <span>Reviews per page</span>
            <select
              aria-label="Reviews per page"
              value={pageSize}
              onChange={(e) => {
                setPageSize(Number(e.target.value));
                setPage(1);
              }}
              className="min-h-[40px] px-3 py-2 rounded-lg bg-light-surface-container-lowest border border-light-outline-variant font-label text-label-sm text-light-on-surface hover:bg-light-surface-container focus:outline-none focus:ring-2 focus:ring-[var(--accent-primary)] transition-colors duration-state-change cursor-pointer"
            >
              {PAGE_SIZE_OPTIONS.map((size) => (
                <option key={size} value={size}>
                  {size}
                </option>
              ))}
            </select>
          </label>
          <span className="font-body text-body-sm text-light-on-surface-variant tabular-nums">
            Showing {startIndex}–{endIndex} of {apiTotal.toLocaleString()}{' '}
            {hasActiveFilters ? 'filtered reviews' : 'reviews'}
          </span>
        </footer>
      </section>

      {/* Owner Reply Modal */}
      {replyModalReview && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50"
          role="dialog"
          aria-modal="true"
          aria-label={`Reply to review ${replyModalReview.id}`}
        >
          <div className="w-full max-w-lg ri-card p-6 flex flex-col gap-4">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-[var(--border-subtle)]">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="font-headline text-title-lg text-[var(--text-primary)]">
                  Reply to {replyModalReview.id}
                </h3>
                <SentimentBadge sentiment={aiReplyMeta.sentiment || replyModalReview.sentiment} />
                {aiReplyMeta.language && (
                  <Badge tone="muted">{aiReplyMeta.language}</Badge>
                )}
              </div>
              <button
                type="button"
                onClick={() => setReplyModalReview(null)}
                aria-label="Close reply modal"
                className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:bg-[var(--accent-tint)]"
              >
                <Icon name="close" size={20} />
              </button>
            </div>

            <div className="p-3 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] flex flex-col gap-2">
              <p className="font-body text-body-sm text-[var(--text-secondary)] italic">
                &ldquo;{replyModalReview.text}&rdquo;
              </p>
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-label text-[11px] text-[var(--text-secondary)] mr-1">
                  Topics:
                </span>
                {(aiReplyMeta.topics && aiReplyMeta.topics.length > 0
                  ? aiReplyMeta.topics
                  : replyModalReview.aspects || []
                ).map((topic) => (
                  <span
                    key={topic}
                    className="px-2 py-0.5 rounded-full text-[11px] font-label bg-[var(--accent-soft)] text-[var(--accent-primary)] border border-[var(--accent-border)]"
                  >
                    {topic}
                  </span>
                ))}
              </div>
            </div>

            {/* Smart Offer Suggestion Card */}
            {suggestedMatch.offer ? (
              <div className="p-3.5 rounded-xl bg-[var(--accent-tint)] border border-[var(--accent-border)] flex flex-col gap-2">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <span className="font-label text-xs font-semibold text-[var(--accent-primary)] block">
                      Suggested offer: {suggestedMatch.offer.title} ({suggestedMatch.offer.price_or_discount}, {suggestedMatch.offer.start_date} to {suggestedMatch.offer.end_date})
                    </span>
                    <span className="font-body text-xs text-[var(--text-secondary)]">
                      {suggestedMatch.reason}
                    </span>
                  </div>
                  <Badge tone="muted">{suggestedMatch.offer.status}</Badge>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    onClick={() => applyOfferToDraft(suggestedMatch.offer)}
                    className="min-h-[40px]"
                  >
                    Use this offer
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => setShowOfferChooser((p) => !p)}
                    className="min-h-[40px]"
                  >
                    Choose another
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => applyOfferToDraft(null)}
                    className="min-h-[40px]"
                  >
                    No offer
                  </Button>
                </div>

                {showOfferChooser && eligibleOffers.length > 0 && (
                  <select
                    aria-label="Choose another active or upcoming offer"
                    value={selectedOfferId || ''}
                    onChange={(e) => {
                      const picked = eligibleOffers.find((o) => String(o.id) === e.target.value) || null;
                      applyOfferToDraft(picked);
                    }}
                    className="w-full min-h-[40px] px-3 py-1.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)]"
                  >
                    <option value="">Select an offer...</option>
                    {eligibleOffers.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.title} ({o.price_or_discount}) · {o.status}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            ) : (
              <div className="p-3 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-xs text-[var(--text-secondary)]">
                No active or upcoming offers available — sending reply without an offer.
              </div>
            )}

            <form onSubmit={handleSendReply} className="flex flex-col gap-3">
              {aiReplyLoading && (
                <div className="flex items-center gap-2 text-xs font-label text-[var(--accent-primary)]">
                  <Icon name="auto_awesome" size={15} />
                  <span>Analyzing review &amp; generating reply...</span>
                </div>
              )}
              <textarea
                rows={4}
                value={replyDraft}
                disabled={aiReplyLoading}
                onChange={(e) => {
                  setReplyDraft(e.target.value);
                  setReplyError('');
                }}
                placeholder={aiReplyLoading ? 'Generating personalized reply...' : 'Write your reply to the customer...'}
                aria-label="Owner reply text"
                className="w-full p-3 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-body-md text-[var(--text-primary)] disabled:opacity-60"
              />
              {replyError && (
                <p role="alert" className="text-xs text-[var(--sentiment-negative)]">
                  {replyError}
                </p>
              )}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    icon="auto_awesome"
                    disabled={aiReplyLoading}
                    onClick={() => runAiReplyAgent(replyModalReview, { regenerate: true })}
                    className="min-h-[40px]"
                  >
                    {aiReplyLoading ? 'Generating...' : 'Regenerate'}
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    icon="content_copy"
                    disabled={aiReplyLoading || !replyDraft.trim()}
                    onClick={handleCopyReply}
                    className="min-h-[40px]"
                  >
                    {replyCopied ? 'Copied!' : 'Copy'}
                  </Button>
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => setReplyModalReview(null)}
                    className="min-h-[40px]"
                  >
                    Cancel
                  </Button>
                  <Button
                    type="submit"
                    variant="primary"
                    size="sm"
                    disabled={replySaving || aiReplyLoading}
                    className="min-h-[40px]"
                  >
                    {replySaving ? 'Posting...' : 'Post reply'}
                  </Button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Review Detail Side Panel */}
      {selectedReview && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-black/50 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
          aria-label={`Review ${selectedReview.id} details`}
          onClick={() => setSelectedReview(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg h-full overflow-y-auto bg-[var(--bg-card)] border-l border-[var(--border-subtle)] p-6 shadow-xl flex flex-col gap-4"
          >
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-[var(--border-subtle)]">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-mono-sm text-[var(--accent-primary)]">
                  {selectedReview.id}
                </span>
                {selectedReview.reviewDate && (
                  <span className="font-mono text-xs text-[var(--text-secondary)]">
                    {selectedReview.reviewDate}
                  </span>
                )}
                <SentimentBadge sentiment={selectedReview.sentiment} />
                <Badge tone="muted" mono>
                  {Number(selectedReview.rating).toFixed(1)}★
                </Badge>
                <Badge tone={selectedReview.qualityStatus && selectedReview.qualityStatus !== 'Verified' ? 'neutral' : 'muted'}>
                  {selectedReview.qualityStatus || 'Verified'}
                </Badge>
              </div>
              <button
                type="button"
                onClick={() => setSelectedReview(null)}
                aria-label="Close review details"
                className="text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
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

                {repliesByReviewId[selectedReview.dbId] ? (
                  <div className="p-3 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] flex flex-col gap-1">
                    <div className="flex items-center gap-2">
                      <Badge tone="muted">Replied</Badge>
                      {repliesByReviewId[selectedReview.dbId].offer_id && (
                        <Badge tone="muted">Offer sent</Badge>
                      )}
                    </div>
                    <p className="font-body text-body-sm text-[var(--text-primary)]">
                      {repliesByReviewId[selectedReview.dbId].reply_text}
                    </p>
                  </div>
                ) : (() => {
                  const detailMatch = matchOfferForReview(selectedReview, eligibleOffers);
                  return detailMatch.offer ? (
                    <div className="p-3 rounded-xl bg-[var(--accent-tint)] border border-[var(--accent-border)] flex flex-col gap-1">
                      <span className="font-label text-xs font-semibold text-[var(--accent-primary)]">
                        Suggested offer: {detailMatch.offer.title} ({detailMatch.offer.price_or_discount})
                      </span>
                      <span className="font-body text-xs text-[var(--text-secondary)]">
                        {detailMatch.reason}
                      </span>
                    </div>
                  ) : null;
                })()}

                <div className="pt-3 border-t border-light-outline-variant flex flex-wrap items-center justify-between gap-3">
                  <span className="font-mono text-mono-sm text-light-on-surface-variant">
                    Zomato Record
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      variant="primary"
                      size="sm"
                      icon="reply"
                      onClick={() => {
                        const target = selectedReview;
                        setSelectedReview(null);
                        openReplyModal(target);
                      }}
                    >
                      {repliesByReviewId[selectedReview.dbId] ? 'Edit reply' : 'Reply'}
                    </Button>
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
