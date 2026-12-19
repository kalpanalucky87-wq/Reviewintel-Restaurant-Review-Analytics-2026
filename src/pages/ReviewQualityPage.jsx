import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Card } from '../components/Card';
import { Badge } from '../components/Badge';
import { Button } from '../components/Button';
import { Icon } from '../components/Icon';
import {
  fetchQualitySummaryApi,
  getStoredToken,
  updateReviewApi,
} from '../api/client';

const PAGE_SIZE = 15;
const SEVERITY_ORDER = { High: 3, Medium: 2, Low: 1 };

const DEMO_SAMPLE_REVIEWS = [
  // Good (4-5 stars) - 6 reviews
  { db_id: -1, id: 'SAMPLE-01', category: 'Good', rating: 5.0, review_date: '2026-11-10', text: 'Crispy masala dosa and authentic filter coffee. Quick, polite service.', signal: 'Good', severity: 'Low', reasons: [], status: 'Verified', isSample: true },
  { db_id: -2, id: 'SAMPLE-02', category: 'Good', rating: 4.5, review_date: '2026-11-09', text: 'Loved the window seats and warm lighting. Paneer tikka was fresh.', signal: 'Good', severity: 'Low', reasons: [], status: 'Verified', isSample: true },
  { db_id: -3, id: 'SAMPLE-03', category: 'Good', rating: 5.0, review_date: '2026-11-08', text: 'Spotless tables, clean dining hall, and generous thali portions.', signal: 'Good', severity: 'Low', reasons: [], status: 'Verified', isSample: true },
  { db_id: -4, id: 'SAMPLE-04', category: 'Good', rating: 4.0, review_date: '2026-11-07', text: 'Great biryani aroma and reasonable prices for family dinner.', signal: 'Good', severity: 'Low', reasons: [], status: 'Verified', isSample: true },
  { db_id: -5, id: 'SAMPLE-05', category: 'Good', rating: 4.5, review_date: '2026-11-06', text: 'Fresh idli and sambar, served piping hot in the morning rush.', signal: 'Good', severity: 'Low', reasons: [], status: 'Verified', isSample: true },
  { db_id: -6, id: 'SAMPLE-06', category: 'Good', rating: 5.0, review_date: '2026-11-05', text: 'Calm atmosphere and attentive staff who checked on us twice.', signal: 'Good', severity: 'Low', reasons: [], status: 'Verified', isSample: true },
  // Average (3 stars) - 4 reviews
  { db_id: -7, id: 'SAMPLE-07', category: 'Average', rating: 3.0, review_date: '2026-11-04', text: 'Dosa was tasty, though sambar felt slightly too sweet for my liking.', signal: 'Average', severity: 'Low', reasons: [], status: 'Verified', isSample: true },
  { db_id: -8, id: 'SAMPLE-08', category: 'Average', rating: 3.0, review_date: '2026-11-03', text: 'Decent food and fair price, but waiting time on Sunday was 25 minutes.', signal: 'Average', severity: 'Low', reasons: [], status: 'Verified', isSample: true },
  { db_id: -9, id: 'SAMPLE-09', category: 'Average', rating: 3.0, review_date: '2026-11-02', text: 'Good location and okay ambience; nothing stood out as special.', signal: 'Average', severity: 'Low', reasons: [], status: 'Verified', isSample: true },
  { db_id: -10, id: 'SAMPLE-10', category: 'Average', rating: 3.0, review_date: '2026-11-01', text: 'Chutney was fresh, coffee was lukewarm. Overall average visit.', signal: 'Average', severity: 'Low', reasons: [], status: 'Verified', isSample: true },
  // Bad (1-2 stars) - 5 reviews
  { db_id: -11, id: 'SAMPLE-11', category: 'Bad', rating: 1.5, review_date: '2026-10-30', text: 'Washroom was dirty and tables were sticky when we sat down.', signal: 'Bad', severity: 'Low', reasons: [], status: 'Verified', isSample: true },
  { db_id: -12, id: 'SAMPLE-12', category: 'Bad', rating: 2.0, review_date: '2026-10-29', text: 'Very oily fried rice and slow counter service.', signal: 'Bad', severity: 'Low', reasons: [], status: 'Verified', isSample: true },
  { db_id: -13, id: 'SAMPLE-13', category: 'Bad', rating: 1.0, review_date: '2026-10-28', text: 'Rude behaviour at the billing desk and cold parotta.', signal: 'Bad', severity: 'Low', reasons: [], status: 'Verified', isSample: true },
  { db_id: -14, id: 'SAMPLE-14', category: 'Bad', rating: 2.0, review_date: '2026-10-27', text: 'Too noisy and cramped seating; hard to have a conversation.', signal: 'Bad', severity: 'Low', reasons: [], status: 'Verified', isSample: true },
  { db_id: -15, id: 'SAMPLE-15', category: 'Bad', rating: 1.5, review_date: '2026-10-26', text: 'Overpriced combo meal and small portion size.', signal: 'Bad', severity: 'Low', reasons: [], status: 'Verified', isSample: true },
  // Suspected Fake - 5 reviews with explicit reasons
  { db_id: -16, id: 'SAMPLE-16', category: 'Suspected Fake', rating: 5.0, review_date: '2026-10-25', text: 'Best food ever best food ever visit now!', signal: 'Duplicate Text', severity: 'High', reasons: ['Exact repeated review text within this restaurant.'], status: 'Suspicious', isSample: true },
  { db_id: -17, id: 'SAMPLE-17', category: 'Suspected Fake', rating: 5.0, review_date: '2026-10-25', text: 'Best food ever best food ever visit now!', signal: 'Duplicate Text', severity: 'High', reasons: ['Exact repeated review text within this restaurant (matches SAMPLE-16).'], status: 'Excluded Duplicate', isSample: true },
  { db_id: -18, id: 'SAMPLE-18', category: 'Suspected Fake', rating: 5.0, review_date: '2026-10-24', text: 'Check out our promo deal at http://spam-offers.example.com call 9999999999', signal: 'Promotional / Spam', severity: 'High', reasons: ['Contains promotional wording, link, or phone number.'], status: 'Suspicious', isSample: true },
  { db_id: -19, id: 'SAMPLE-19', category: 'Suspected Fake', rating: 5.0, review_date: '2026-10-23', text: 'Terrible service and worst stale food.', signal: 'Rating Mismatch', severity: 'Medium', reasons: ['5.0★ rating conflicts with negative review text.'], status: 'Suspicious', isSample: true },
  { db_id: -20, id: 'SAMPLE-20', category: 'Suspected Fake', rating: 4.0, review_date: '2026-10-22', text: 'aaaaabbbbbccccc zzzzz', signal: 'Gibberish Text', severity: 'High', reasons: ['Contains repeated characters or non-word gibberish.'], status: 'Suspicious', isSample: true },
];

function severityBadgeClass(severity) {
  if (severity === 'High') {
    return 'bg-[var(--sentiment-negative-bg)] text-[var(--sentiment-negative)] border border-red-500/30';
  }
  return 'bg-[var(--accent-orange-tint)] text-[var(--accent-orange)] border border-amber-500/30';
}

function decisionBadge(status) {
  if (status === 'Marked Authentic') {
    return { label: 'Reviewed', tone: 'positive' };
  }
  if (status === 'Excluded Duplicate') {
    return { label: 'Excluded', tone: 'negative' };
  }
  if (status === 'Suspicious') {
    return { label: 'Suspicious', tone: 'neutral' };
  }
  return null;
}

export function ReviewQualityPage({ restaurantId, onReviewsChanged }) {
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [demoMode, setDemoMode] = useState(false);
  const [groupFilter, setGroupFilter] = useState('All'); // 'All' | 'Good' | 'Average' | 'Bad' | 'Suspected Fake'
  const [examining, setExamining] = useState(null);
  const [confirmExclude, setConfirmExclude] = useState(false);
  const [savingId, setSavingId] = useState(null);
  const [showScoreTooltip, setShowScoreTooltip] = useState(false);

  // Table tools state
  const [cardFilter, setCardFilter] = useState('all'); // 'all' | 'duplicate' | 'needs_detail' | 'suspicious'
  const [signalFilter, setSignalFilter] = useState('All');
  const [severityFilter, setSeverityFilter] = useState('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState('severity'); // 'severity' | 'date'
  const [page, setPage] = useState(1);

  const loadQuality = useCallback(async () => {
    if (!getStoredToken() || !restaurantId) {
      setSummary(null);
      setErrorMsg(!getStoredToken() ? 'Please sign in to view review quality checks.' : '');
      return;
    }
    setLoading(true);
    setErrorMsg('');
    try {
      const res = await fetchQualitySummaryApi(restaurantId);
      setSummary(res);
    } catch (err) {
      setSummary(null);
      setErrorMsg(err?.message || 'Unable to load review quality checks. Please retry.');
    } finally {
      setLoading(false);
    }
  }, [restaurantId]);

  useEffect(() => {
    loadQuality();
    setPage(1);
    setCardFilter('all');
    setSignalFilter('All');
    setSeverityFilter('All');
    setSearchQuery('');
  }, [loadQuality]);

  const handleResolve = async (record, nextStatus) => {
    setSavingId(record.db_id);
    try {
      await updateReviewApi(record.db_id, { quality_status: nextStatus });
      await loadQuality();
      onReviewsChanged?.();
      setExamining(null);
      setConfirmExclude(false);
    } finally {
      setSavingId(null);
    }
  };

  const demoSummary = useMemo(() => {
    const flagged = DEMO_SAMPLE_REVIEWS.filter((r) => r.category === 'Suspected Fake');
    const dupCount = flagged.filter((r) => ['Duplicate Text', 'Near-Duplicate Text'].includes(r.signal)).length;
    const shortCount = flagged.filter((r) => r.signal === 'Needs detail').length;
    const suspCount = flagged.filter((r) =>
      ['Gibberish Text', 'Promotional / Spam', 'Rating Mismatch', 'Repeat Reviewer', 'Same-Day Burst'].includes(r.signal)
    ).length;
    const total = DEMO_SAMPLE_REVIEWS.length;
    return {
      total_reviews: total,
      duplicate_matches: dupCount,
      short_generic_flags: shortCount,
      suspicious_flags: suspCount,
      corpus_quality_pct: ((total - flagged.length) / total) * 100,
      quality_trend_delta: null,
      records: flagged.map((r) => ({
        ...r,
        full_text: r.text,
        matched_id: r.signal,
        similarity: 'Sample',
        notes: (r.reasons && r.reasons[0]) || r.signal,
      })),
    };
  }, []);

  const activeSummary = demoMode ? demoSummary : summary;
  const totalReviews = activeSummary?.total_reviews ?? 0;
  const records = activeSummary?.records || [];

  const uniqueSignals = useMemo(() => {
    const set = new Set(records.map((r) => r.signal).filter(Boolean));
    return ['All', ...Array.from(set)];
  }, [records]);

  const filteredRecords = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = records.filter((rec) => {
      if (cardFilter === 'duplicate') {
        if (!['Duplicate Text', 'Near-Duplicate Text'].includes(rec.signal)) return false;
      } else if (cardFilter === 'needs_detail') {
        if (rec.signal !== 'Needs detail') return false;
      } else if (cardFilter === 'suspicious') {
        if (
          ![
            'Gibberish Text',
            'Promotional / Spam',
            'Rating Mismatch',
            'Repeat Reviewer',
            'Same-Day Burst',
          ].includes(rec.signal) &&
          rec.status !== 'Suspicious'
        ) {
          return false;
        }
      }

      if (signalFilter !== 'All' && rec.signal !== signalFilter) return false;
      if (severityFilter !== 'All' && (rec.severity || 'Low') !== severityFilter) return false;
      if (q) {
        const hay = `${rec.id} ${rec.full_text || rec.text} ${rec.signal} ${rec.notes}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    list.sort((a, b) => {
      if (sortBy === 'date') {
        return String(b.review_date || '').localeCompare(String(a.review_date || ''));
      }
      return (SEVERITY_ORDER[b.severity] || 1) - (SEVERITY_ORDER[a.severity] || 1);
    });
    return list;
  }, [records, cardFilter, signalFilter, severityFilter, searchQuery, sortBy]);

  useEffect(() => {
    setPage(1);
  }, [cardFilter, signalFilter, severityFilter, searchQuery, sortBy]);

  const totalPages = Math.max(1, Math.ceil(filteredRecords.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pagedRecords = filteredRecords.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const handleExportCsv = () => {
    const headers = ['ID', 'Signal', 'Severity', 'Status', 'Date', 'Rating', 'Reason', 'Review Text'];
    const rows = filteredRecords.map((r) => [
      r.id,
      r.signal,
      r.severity || 'Low',
      r.status,
      r.review_date || '',
      r.rating ?? '',
      (r.reasons && r.reasons.join('; ')) || r.notes,
      (r.full_text || r.text || '').replace(/\r?\n/g, ' '),
    ]);
    const csv = [headers, ...rows]
      .map((cols) => cols.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `review-quality-flagged-${restaurantId || 'all'}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  if (loading && !demoMode) {
    return (
      <Card>
        <p className="font-body text-body-md text-[var(--text-secondary)]">
          Running quality checks on reviews...
        </p>
      </Card>
    );
  }

  const activeCategorized = demoMode
    ? DEMO_SAMPLE_REVIEWS
    : summary?.categorized_reviews || [];

  const groupCounts = demoMode
    ? {
        Good: DEMO_SAMPLE_REVIEWS.filter((r) => r.category === 'Good').length,
        Average: DEMO_SAMPLE_REVIEWS.filter((r) => r.category === 'Average').length,
        Bad: DEMO_SAMPLE_REVIEWS.filter((r) => r.category === 'Bad').length,
        'Suspected Fake': DEMO_SAMPLE_REVIEWS.filter((r) => r.category === 'Suspected Fake').length,
      }
    : {
        Good: summary?.good_count ?? 0,
        Average: summary?.average_count ?? 0,
        Bad: summary?.bad_count ?? 0,
        'Suspected Fake': summary?.suspected_fake_count ?? 0,
      };

  const visibleGroupReviews =
    groupFilter === 'All'
      ? activeCategorized
      : activeCategorized.filter((r) => r.category === groupFilter);

  if (!demoMode && errorMsg) {
    return (
      <Card className="flex flex-col gap-3">
        <p role="alert" className="font-body text-body-md text-[var(--sentiment-negative)]">
          {errorMsg}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" size="sm" onClick={loadQuality}>
            Retry
          </Button>
          <Button variant="secondary" size="sm" onClick={() => setDemoMode(true)}>
            Try Demo Mode (20 sample reviews)
          </Button>
        </div>
      </Card>
    );
  }

  const hasRealData = totalReviews > 0;
  const qualityPct = hasRealData ? (activeSummary?.corpus_quality_pct ?? 0).toFixed(1) : null;
  const trendDelta = activeSummary?.quality_trend_delta;
  const trendLabel = !hasRealData
    ? 'No reviews available for this restaurant yet'
    : trendDelta === null || trendDelta === undefined
    ? `${qualityPct}% (no previous month data)`
    : trendDelta > 0
    ? `${qualityPct}%, up ${trendDelta}% vs last month`
    : trendDelta < 0
    ? `${qualityPct}%, down ${Math.abs(trendDelta)}% vs last month`
    : `${qualityPct}%, unchanged vs last month`;

  return (
    <div className="flex flex-col gap-6 pb-[90px]">
      {/* Demo Mode Toggle Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {demoMode && (
            <Badge tone="neutral">
              Demo Mode Active — 20 SAMPLE reviews (isolated from real data)
            </Badge>
          )}
        </div>
        <Button
          variant={demoMode ? 'primary' : 'secondary'}
          size="sm"
          icon="science"
          onClick={() => {
            setDemoMode((p) => !p);
            setGroupFilter('All');
          }}
        >
          {demoMode ? 'Exit Demo Mode' : 'Demo Mode (20 Samples)'}
        </Button>
      </div>

      {/* Review Quality Groups: Good / Average / Bad / Suspected Fake */}
      <Card className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-headline text-title-lg text-[var(--text-primary)]">
            Reviews by Quality Group {demoMode ? '(Demo Sample)' : ''}
          </h3>
          <div className="flex flex-wrap gap-2">
            {[
              { key: 'All', label: `All (${activeCategorized.length})` },
              { key: 'Good', label: `Good 4–5★ (${groupCounts.Good})` },
              { key: 'Average', label: `Average 3★ (${groupCounts.Average})` },
              { key: 'Bad', label: `Bad 1–2★ (${groupCounts.Bad})` },
              { key: 'Suspected Fake', label: `Suspected Fake (${groupCounts['Suspected Fake']})` },
            ].map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setGroupFilter(tab.key)}
                className={`px-3 py-1.5 rounded-full font-label text-xs transition-colors ${
                  groupFilter === tab.key
                    ? 'bg-[var(--accent-primary)] text-white'
                    : 'bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-primary)] hover:border-[var(--accent-primary)]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 max-h-[380px] overflow-y-auto pr-1">
          {visibleGroupReviews.slice(0, 40).map((rev) => (
            <div
              key={rev.id}
              className="p-3 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] flex flex-col gap-1.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-mono text-xs text-[var(--accent-primary)]">{rev.id}</span>
                  {(rev.isSample || demoMode) && <Badge tone="muted">SAMPLE</Badge>}
                  <Badge
                    tone={
                      rev.category === 'Good'
                        ? 'positive'
                        : rev.category === 'Average'
                        ? 'neutral'
                        : 'negative'
                    }
                  >
                    {rev.category}
                  </Badge>
                  {rev.rating != null && (
                    <Badge tone="muted" mono>
                      {Number(rev.rating).toFixed(1)}★
                    </Badge>
                  )}
                </div>
                <span className="font-mono text-[11px] text-[var(--text-secondary)]">
                  {rev.review_date || ''}
                </span>
              </div>
              <p className="font-body text-xs text-[var(--text-primary)]">{rev.text}</p>
              {rev.category === 'Suspected Fake' && (rev.reasons?.length > 0 || rev.notes) && (
                <p className="font-label text-xs text-[var(--sentiment-negative)]">
                  Reason: {rev.reasons?.join('; ') || rev.notes}
                </p>
              )}
            </div>
          ))}
        </div>
      </Card>

      {/* Summary Cards (clickable to filter table) */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <button
          type="button"
          onClick={() => setCardFilter((p) => (p === 'duplicate' ? 'all' : 'duplicate'))}
          className={`text-left rounded-[16px] transition-all ${
            cardFilter === 'duplicate' ? 'ring-2 ring-[var(--accent-primary)]' : ''
          }`}
        >
          <Card padding="p-5" className="h-full">
            <div className="flex items-center justify-between gap-2">
              <span className="font-title text-title-md text-[var(--text-secondary)] block">
                Duplicate Text Matches
              </span>
              {demoMode && <Badge tone="muted">Demo</Badge>}
            </div>
            <span className="font-headline text-display-lg text-[var(--text-primary)] tabular-nums">
              {activeSummary?.duplicate_matches ?? 0}
            </span>
          </Card>
        </button>

        <button
          type="button"
          onClick={() => setCardFilter((p) => (p === 'needs_detail' ? 'all' : 'needs_detail'))}
          className={`text-left rounded-[16px] transition-all ${
            cardFilter === 'needs_detail' ? 'ring-2 ring-[var(--accent-primary)]' : ''
          }`}
        >
          <Card padding="p-5" className="h-full">
            <div className="flex items-center justify-between gap-2">
              <span className="font-title text-title-md text-[var(--text-secondary)] block">
                Needs detail
              </span>
              {demoMode && <Badge tone="muted">Demo</Badge>}
            </div>
            <span className="font-headline text-display-lg text-[var(--accent-orange)] tabular-nums">
              {activeSummary?.short_generic_flags ?? 0}
            </span>
          </Card>
        </button>

        <button
          type="button"
          onClick={() => setCardFilter((p) => (p === 'suspicious' ? 'all' : 'suspicious'))}
          className={`text-left rounded-[16px] transition-all ${
            cardFilter === 'suspicious' ? 'ring-2 ring-[var(--accent-primary)]' : ''
          }`}
        >
          <Card padding="p-5" className="h-full">
            <div className="flex items-center justify-between gap-2">
              <span className="font-title text-title-md text-[var(--text-secondary)] block">
                Suspicious
              </span>
              {demoMode && <Badge tone="muted">Demo</Badge>}
            </div>
            <span className="font-headline text-display-lg text-[var(--sentiment-negative)] tabular-nums">
              {activeSummary?.suspicious_flags ?? 0}
            </span>
          </Card>
        </button>

        <button
          type="button"
          onClick={() => setCardFilter('all')}
          className="text-left rounded-[16px]"
        >
          <Card padding="p-5" className="h-full">
            <div className="flex items-center justify-between gap-2 relative">
              <div className="flex items-center gap-2">
                <span className="font-title text-title-md text-[var(--text-secondary)]">
                  Review Quality Score
                </span>
                {demoMode && <Badge tone="muted">Demo</Badge>}
              </div>
              <span
                role="button"
                tabIndex={0}
                onClick={(e) => {
                  e.stopPropagation();
                  setShowScoreTooltip((p) => !p);
                }}
                onMouseEnter={() => setShowScoreTooltip(true)}
                onMouseLeave={() => setShowScoreTooltip(false)}
                aria-label="How Review Quality Score is calculated"
                className="text-[var(--text-secondary)] hover:text-[var(--accent-primary)]"
              >
                <Icon name="info" size={16} />
              </span>
              {showScoreTooltip && (
                <div
                  role="tooltip"
                  className="absolute right-0 top-7 z-30 w-72 p-3 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] shadow-lg text-xs text-[var(--text-primary)] leading-relaxed"
                >
                  Quality Score = (reviews with no flags &divide; total reviews) &times; 100.
                  Checks include Duplicate/Near-Duplicate text, Needs detail (&le;4 words, valid feedback),
                  Gibberish, Promotional/Spam, Rating Mismatch, Repeat Reviewer, and Same-Day Bursts.
                </div>
              )}
            </div>
            <span
              className={`font-headline text-display-lg tabular-nums block ${
                hasRealData ? 'text-[var(--sentiment-positive)]' : 'text-[var(--text-secondary)]'
              }`}
            >
              {hasRealData ? `${qualityPct}%` : 'No data'}
            </span>
            <span className="font-body text-xs text-[var(--text-secondary)] block mt-1">
              {trendLabel}
            </span>
          </Card>
        </button>
      </section>

      <section className="ri-card overflow-hidden">
        <header className="px-5 py-4 border-b border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-headline text-title-lg text-[var(--text-primary)]">
              Reviews to check
            </h2>
            <p className="font-body text-body-sm text-[var(--text-secondary)]">
              Checked for repeated text, very short reviews and suspicious patterns across{' '}
              {totalReviews.toLocaleString()} reviews.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="neutral">{filteredRecords.length} Flagged</Badge>
            {filteredRecords.length > 0 && (
              <Button variant="secondary" size="sm" icon="download" onClick={handleExportCsv}>
                Export CSV
              </Button>
            )}
          </div>
        </header>

        {/* Table Filter & Search Tools */}
        {records.length > 0 && (
          <div className="px-5 py-3 border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)]/40 flex flex-wrap items-center gap-2.5">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search review text or ID..."
              aria-label="Search flagged reviews"
              className="flex-1 min-w-[180px] px-3 py-1.5 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] font-body text-body-sm text-[var(--text-primary)] placeholder:text-[var(--text-secondary)]/70"
            />
            <select
              value={signalFilter}
              onChange={(e) => setSignalFilter(e.target.value)}
              aria-label="Filter by signal"
              className="px-3 py-1.5 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] font-body text-body-sm text-[var(--text-primary)]"
            >
              {uniqueSignals.map((sig) => (
                <option key={sig} value={sig}>
                  Signal: {sig}
                </option>
              ))}
            </select>
            <select
              value={severityFilter}
              onChange={(e) => setSeverityFilter(e.target.value)}
              aria-label="Filter by severity"
              className="px-3 py-1.5 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] font-body text-body-sm text-[var(--text-primary)]"
            >
              <option value="All">Severity: All</option>
              <option value="High">High</option>
              <option value="Medium">Medium</option>
              <option value="Low">Low</option>
            </select>
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value)}
              aria-label="Sort flagged reviews"
              className="px-3 py-1.5 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] font-body text-body-sm text-[var(--text-primary)]"
            >
              <option value="severity">Sort: Severity</option>
              <option value="date">Sort: Date</option>
            </select>
            {cardFilter !== 'all' && (
              <button
                type="button"
                onClick={() => setCardFilter('all')}
                className="font-label text-label-sm text-[var(--accent-primary)] hover:underline"
              >
                Clear card filter
              </button>
            )}
          </div>
        )}

        {records.length === 0 ? (
          <div className="p-8 text-center font-body text-body-md text-[var(--text-secondary)]">
            No issues found. All {totalReviews.toLocaleString()} reviews look genuine.
          </div>
        ) : filteredRecords.length === 0 ? (
          <div className="p-8 text-center font-body text-body-md text-[var(--text-secondary)]">
            No flagged reviews match the current filters.
          </div>
        ) : (
          <>
            <div className="w-full overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)]">
                    <th scope="col" className="px-4 py-3 font-label text-label-sm uppercase text-[var(--text-secondary)]">
                      ID
                    </th>
                    <th scope="col" className="px-4 py-3 font-label text-label-sm uppercase text-[var(--text-secondary)]">
                      Review Text
                    </th>
                    <th scope="col" className="px-4 py-3 font-label text-label-sm uppercase text-[var(--text-secondary)]">
                      Signal &amp; Reason
                    </th>
                    <th scope="col" className="px-4 py-3 font-label text-label-sm uppercase text-[var(--text-secondary)]">
                      Severity
                    </th>
                    <th scope="col" className="px-4 py-3 font-label text-label-sm uppercase text-[var(--text-secondary)]">
                      Action
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {pagedRecords.map((rec) => {
                    const decision = decisionBadge(rec.status);
                    const isNeedsDetail = rec.signal === 'Needs detail';
                    return (
                      <tr key={rec.id}>
                        <td className="px-4 py-3.5 font-mono text-mono-sm text-[var(--text-secondary)] whitespace-nowrap">
                          {rec.id}
                          {rec.review_date && (
                            <span className="block text-[11px] opacity-80">{rec.review_date}</span>
                          )}
                        </td>
                        <td className="px-4 py-3.5 font-body text-body-md text-[var(--text-primary)] max-w-md">
                          {rec.text}
                        </td>
                        <td className="px-4 py-3.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`inline-flex items-center px-2.5 py-0.5 rounded-full font-label text-label-sm ${
                                isNeedsDetail
                                  ? 'bg-[var(--accent-orange-tint)] text-[var(--accent-orange)] border border-amber-500/30'
                                  : 'bg-[var(--bg-elevated)] text-[var(--text-primary)] border border-[var(--border-subtle)]'
                              }`}
                            >
                              {rec.signal}
                            </span>
                            {decision && <Badge tone={decision.tone}>{decision.label}</Badge>}
                          </div>
                          <p className="font-body text-xs text-[var(--text-secondary)] mt-1">
                            {rec.notes}
                          </p>
                        </td>
                        <td className="px-4 py-3.5 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center px-2.5 py-0.5 rounded-full font-label text-label-sm ${severityBadgeClass(
                              rec.severity || 'Low'
                            )}`}
                          >
                            {rec.severity || 'Low'}
                          </span>
                        </td>
                        <td className="px-4 py-3.5 whitespace-nowrap">
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setExamining(rec);
                                setConfirmExclude(false);
                              }}
                              className="px-3 py-1 rounded-lg border border-[var(--border-subtle)] font-label text-label-sm text-[var(--text-primary)] hover:bg-[var(--accent-tint)] transition-colors duration-state-change"
                            >
                              Review
                            </button>
                            {decision && (
                              <button
                                type="button"
                                disabled={savingId === rec.db_id}
                                onClick={() => handleResolve(rec, 'Verified')}
                                className="font-label text-label-sm text-[var(--text-secondary)] hover:text-[var(--accent-primary)] underline"
                              >
                                Undo
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {filteredRecords.length > PAGE_SIZE && (
              <div className="px-5 py-3 border-t border-[var(--border-subtle)] flex items-center justify-between gap-3">
                <span className="font-body text-body-sm text-[var(--text-secondary)]">
                  Page {safePage} of {totalPages} ({filteredRecords.length} total)
                </span>
                <div className="flex items-center gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={safePage <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                  >
                    Previous
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={safePage >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  >
                    Next
                  </Button>
                </div>
              </div>
            )}
          </>
        )}
      </section>

      {/* Review Moderation Panel */}
      {examining && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
          aria-label={`Examine flagged record ${examining.id}`}
        >
          <div className="w-full max-w-lg bg-[var(--bg-card)] border border-[var(--border-subtle)] rounded-2xl p-6 shadow-xl flex flex-col gap-4">
            <div className="flex items-center justify-between pb-3 border-b border-[var(--border-subtle)]">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-mono-sm text-[var(--text-primary)]">
                  {examining.id}
                </span>
                <span className={`px-2.5 py-0.5 rounded-full font-label text-label-sm ${severityBadgeClass(examining.severity || 'Low')}`}>
                  {examining.severity || 'Low'}
                </span>
                <Badge tone="neutral">{examining.signal}</Badge>
              </div>
              <button
                type="button"
                onClick={() => {
                  setExamining(null);
                  setConfirmExclude(false);
                }}
                aria-label="Close examination dialog"
                className="text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                <Icon name="close" size={20} />
              </button>
            </div>

            <p className="font-body text-body-md text-[var(--text-primary)] leading-relaxed">
              &ldquo;{examining.full_text || examining.text}&rdquo;
            </p>

            <div className="p-3.5 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] flex flex-col gap-1.5 font-body text-body-sm text-[var(--text-secondary)]">
              <div>
                <strong className="text-[var(--text-primary)]">Comparison / Trigger:</strong>{' '}
                <span className="font-mono">{examining.matched_id}</span> ({examining.similarity})
              </div>
              <div>
                <strong className="text-[var(--text-primary)]">Reasons flagged:</strong>
                <ul className="list-disc pl-5 mt-1 space-y-0.5">
                  {(examining.reasons && examining.reasons.length > 0
                    ? examining.reasons
                    : [examining.notes]
                  ).map((reason, idx) => (
                    <li key={idx}>{reason}</li>
                  ))}
                </ul>
              </div>
            </div>

            {confirmExclude ? (
              <div className="p-3 rounded-xl bg-[var(--sentiment-negative-bg)] border border-red-500/30 flex flex-col gap-2">
                <p className="font-body text-body-sm text-[var(--sentiment-negative)]">
                  Exclude {examining.id} from ratings, sentiment, and charts? You can undo this later.
                </p>
                <div className="flex justify-end gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setConfirmExclude(false)}
                  >
                    Cancel
                  </Button>
                  <Button
                    variant="primary"
                    size="sm"
                    disabled={savingId === examining.db_id}
                    onClick={() => handleResolve(examining, 'Excluded Duplicate')}
                  >
                    Confirm Exclude
                  </Button>
                </div>
              </div>
            ) : (
              <div className="pt-3 border-t border-[var(--border-subtle)] flex flex-wrap items-center justify-end gap-2">
                {examining.status !== 'Verified' && (
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={savingId === examining.db_id}
                    onClick={() => handleResolve(examining, 'Verified')}
                  >
                    Undo
                  </Button>
                )}
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={savingId === examining.db_id}
                  onClick={() => setConfirmExclude(true)}
                >
                  Exclude from analysis
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={savingId === examining.db_id}
                  onClick={() => handleResolve(examining, 'Suspicious')}
                >
                  Mark as suspicious
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  disabled={savingId === examining.db_id}
                  onClick={() => handleResolve(examining, 'Marked Authentic')}
                >
                  Keep
                </Button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
