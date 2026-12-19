import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Card } from './Card';
import { Badge } from './Badge';
import { Button } from './Button';
import { Icon } from './Icon';
import {
  addDishIdeaApi,
  deleteDishIdeaApi,
  fetchCustomerRequestsApi,
  fetchDishIdeasApi,
  getStoredToken,
  saveCustomerRequestStatusApi,
} from '../api/client';

const STATUS_OPTIONS = ['New', 'Considering', 'Trying it', 'Done', 'Not doing'];

const REQUEST_TYPE_ORDER = [
  'Taste change',
  'New dish request',
  'Quantity or portion',
  'Price or combo',
  'Temperature or freshness',
  'Variety or menu option',
  'Service or timing',
];

function buildSuggestedOfferPrefill(item) {
  const dish = item.dish_name || 'our specialty dish';
  if (item.request_type === 'Taste change' && item.direction && item.direction !== 'improve') {
    return {
      title: `Try our new ${item.direction} ${dish}`,
      description: `You asked for ${item.direction} ${dish} — come taste our updated recipe!`,
      priceOrDiscount: '15% off',
    };
  }
  if (item.request_type === 'New dish request') {
    return {
      title: `New on the menu: ${dish}`,
      description: `Customers requested ${dish} — now available to try!`,
      priceOrDiscount: 'Special launch price',
    };
  }
  return {
    title: `Customer-inspired special: ${dish}`,
    description: `${item.title} — try our refreshed offering.`,
    priceOrDiscount: '15% off',
  };
}

function buildPublicReplySuggestion(item) {
  if (item.request_type === 'New dish request' && item.dish_name) {
    return `Thank you for the suggestion! We're exploring adding ${item.dish_name} to our menu. Visit us again soon.`;
  }
  if (item.request_type === 'Taste change' && item.dish_name && item.direction && item.direction !== 'improve') {
    return `Thank you for the suggestion! We're trying a ${item.direction} recipe for ${item.dish_name}. Visit us again.`;
  }
  return `Thank you for the suggestion! We're trying a new recipe. Visit us again.`;
}

export function CustomerRequestsSection({
  restaurantId,
  onViewRequestReviews,
  onCreateOfferFromRequest,
}) {
  const [reqType, setReqType] = useState('All');
  const [dishFilter, setDishFilter] = useState('All');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [search, setSearch] = useState('');

  const [payload, setPayload] = useState(null);
  const [ideas, setIdeas] = useState([]);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [noticeMsg, setNoticeMsg] = useState('');
  const [draftStates, setDraftStates] = useState({});
  const [savingKey, setSavingKey] = useState('');

  const loadData = useCallback(async () => {
    if (!getStoredToken() || !restaurantId) {
      setPayload(null);
      setIdeas([]);
      return;
    }
    setLoading(true);
    setErrorMsg('');
    try {
      const [reqRes, ideasRes] = await Promise.all([
        fetchCustomerRequestsApi({
          restaurantId,
          requestType: reqType,
          dish: dishFilter,
          startDate,
          endDate,
          search,
        }),
        fetchDishIdeasApi(restaurantId).catch(() => []),
      ]);
      setPayload(reqRes);
      setIdeas(ideasRes || []);
      const nextDrafts = {};
      for (const it of reqRes?.items || []) {
        nextDrafts[it.request_key] = {
          status: it.status || 'New',
          ownerNote: it.owner_note || '',
          actionDate: it.action_date || '',
        };
      }
      setDraftStates(nextDrafts);
    } catch (err) {
      setErrorMsg(err.message || 'Unable to load customer requests.');
    } finally {
      setLoading(false);
    }
  }, [restaurantId, reqType, dishFilter, startDate, endDate, search]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const items = payload?.items || [];
  const summary = payload?.summary || {};
  const tasteChart = payload?.taste_chart || [];
  const availableDishes = payload?.available_dishes || [];
  const requestTypes = payload?.request_types || REQUEST_TYPE_ORDER;

  const groupedByType = useMemo(() => {
    const map = {};
    for (const it of items) {
      if (!map[it.request_type]) map[it.request_type] = [];
      map[it.request_type].push(it);
    }
    return REQUEST_TYPE_ORDER.filter((t) => map[t]?.length).map((t) => ({
      type: t,
      rows: map[t],
    }));
  }, [items]);

  const updateDraft = (key, field, value) => {
    setDraftStates((prev) => ({
      ...prev,
      [key]: {
        ...(prev[key] || { status: 'New', ownerNote: '', actionDate: '' }),
        [field]: value,
      },
    }));
  };

  const handleSaveStatus = async (item) => {
    const draft = draftStates[item.request_key] || {
      status: item.status || 'New',
      ownerNote: item.owner_note || '',
      actionDate: item.action_date || '',
    };
    setSavingKey(item.request_key);
    setNoticeMsg('');
    setErrorMsg('');
    try {
      await saveCustomerRequestStatusApi({
        restaurantId,
        requestKey: item.request_key,
        status: draft.status,
        ownerNote: draft.ownerNote,
        actionDate: draft.actionDate || null,
      });
      setNoticeMsg(`Saved "${item.title}" as ${draft.status}.`);
      await loadData();
    } catch (err) {
      setErrorMsg(err.message || 'Unable to save request status.');
    } finally {
      setSavingKey('');
    }
  };

  const handleAddIdea = async (item) => {
    setNoticeMsg('');
    setErrorMsg('');
    try {
      await addDishIdeaApi({
        restaurantId,
        requestKey: item.request_key,
        title: item.dish_name || item.title,
        requestType: item.request_type,
        dishName: item.dish_name,
        direction: item.direction,
        notes: item.title,
        supportCount: item.customer_count,
      });
      setNoticeMsg(`Added "${item.dish_name || item.title}" to My ideas.`);
      const ideasRes = await fetchDishIdeasApi(restaurantId).catch(() => []);
      setIdeas(ideasRes || []);
    } catch (err) {
      setErrorMsg(err.message || 'Unable to add to My ideas.');
    }
  };

  const handleDeleteIdea = async (ideaId) => {
    try {
      await deleteDishIdeaApi(ideaId);
      setIdeas((prev) => prev.filter((i) => i.id !== ideaId));
    } catch {
      // ignore
    }
  };

  const handleDownloadCsv = () => {
    if (!items.length) return;
    const headers = [
      'Request',
      'Type',
      'Dish',
      'Direction',
      'Customers Asking',
      'Priority',
      'Trend',
      'Status',
      'Owner Note',
      'Review IDs',
    ];
    const rows = items.map((it) => [
      it.title,
      it.request_type,
      it.dish_name || 'General',
      it.direction || '',
      it.customer_count,
      it.priority,
      it.trend,
      it.status,
      it.owner_note || '',
      (it.review_codes || []).join('; '),
    ]);
    const csv = [headers, ...rows]
      .map((cols) => cols.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `customer-requests-${restaurantId}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const clearFilters = () => {
    setReqType('All');
    setDishFilter('All');
    setStartDate('');
    setEndDate('');
    setSearch('');
  };

  const hasFilters = Boolean(
    reqType !== 'All' || dishFilter !== 'All' || startDate || endDate || search.trim()
  );

  return (
    <Card as="section" className="flex flex-col gap-5">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-3 border-b border-[var(--border-subtle)]">
        <div className="flex flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <Icon name="forum" size={20} className="text-[var(--accent-primary)]" />
            <h3 className="font-headline text-headline-md text-[var(--text-primary)]">
              What customers want
            </h3>
            <span
              title="Requests are detected from review text. Counts show how many customers mentioned it."
              aria-label="Requests are detected from review text. Counts show how many customers mentioned it."
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[var(--bg-elevated)] border border-[var(--border-subtle)] font-label text-xs text-[var(--text-secondary)] cursor-help"
            >
              <Icon name="info" size={14} />
              <span>How requests are detected</span>
            </span>
          </div>
          <p className="font-body text-body-sm text-[var(--text-secondary)]">
            Requests are detected from review text. Counts show how many customers mentioned it.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {(summary.done_requests_count ?? 0) > 0 && (
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[var(--accent-tint)] border border-[var(--accent-border)] font-label text-xs text-[var(--accent-primary)]">
              <Icon name="check_circle" size={14} />
              <span>
                {summary.done_customers_helped} customers asked, we changed it ({summary.done_requests_count} done)
              </span>
            </span>
          )}
          <Button
            variant="secondary"
            size="sm"
            icon="download"
            onClick={handleDownloadCsv}
            disabled={!items.length}
          >
            Download requests
          </Button>
        </div>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="p-3.5 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
          <span className="font-label text-xs text-[var(--text-secondary)] block">
            Total requests found
          </span>
          <span className="font-headline text-title-lg text-[var(--accent-primary)] tabular-nums">
            {(summary.total_requests ?? 0).toLocaleString()}
          </span>
          <span className="font-body text-xs text-[var(--text-secondary)] block">
            {summary.unique_requests ?? 0} grouped topics
          </span>
        </div>

        <div className="p-3.5 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
          <span className="font-label text-xs text-[var(--text-secondary)] block">
            Most requested change
          </span>
          <span className="font-headline text-title-md text-[var(--text-primary)] line-clamp-2">
            {summary.most_requested_change || 'None yet'}
          </span>
        </div>

        <div className="p-3.5 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
          <span className="font-label text-xs text-[var(--text-secondary)] block">
            Most requested new dish
          </span>
          <span className="font-headline text-title-md text-[var(--text-primary)] line-clamp-2">
            {summary.most_requested_new_dish || 'None yet'}
          </span>
        </div>

        <div className="p-3.5 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
          <span className="font-label text-xs text-[var(--text-secondary)] block">
            Dish with most taste requests
          </span>
          <span className="font-headline text-title-md text-[var(--text-primary)] line-clamp-2">
            {summary.top_taste_dish || 'None yet'}
          </span>
        </div>
      </div>

      {/* Filters */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 p-3 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]">
        <input
          type="search"
          aria-label="Search requests by dish or keyword"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search dish or keyword..."
          className="px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-body-sm text-[var(--text-primary)]"
        />
        <select
          aria-label="Filter by request type"
          value={reqType}
          onChange={(e) => setReqType(e.target.value)}
          className="px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-body-sm text-[var(--text-primary)]"
        >
          <option value="All">All request types</option>
          {requestTypes.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
        <select
          aria-label="Filter by dish"
          value={dishFilter}
          onChange={(e) => setDishFilter(e.target.value)}
          className="px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-body-sm text-[var(--text-primary)]"
        >
          <option value="All">All dishes</option>
          {availableDishes.map((d) => (
            <option key={d} value={d}>
              {d}
            </option>
          ))}
        </select>
        <input
          type="date"
          aria-label="Requests from date"
          value={startDate}
          onChange={(e) => setStartDate(e.target.value)}
          className="px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-body-sm text-[var(--text-primary)]"
        />
        <div className="flex items-center gap-1.5">
          <input
            type="date"
            aria-label="Requests to date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-body-sm text-[var(--text-primary)]"
          />
          {hasFilters && (
            <button
              type="button"
              onClick={clearFilters}
              className="px-2.5 py-1.5 rounded-lg text-xs font-label text-[var(--accent-primary)] hover:underline whitespace-nowrap"
            >
              Clear
            </button>
          )}
        </div>
      </div>

      {errorMsg && (
        <div role="alert" className="px-3.5 py-2.5 rounded-lg bg-[var(--sentiment-negative-bg)] text-[var(--sentiment-negative)] text-body-sm">
          {errorMsg}
        </div>
      )}
      {noticeMsg && (
        <div className="px-3.5 py-2.5 rounded-lg bg-[var(--accent-tint)] border border-[var(--accent-border)] text-[var(--accent-primary)] text-body-sm">
          {noticeMsg}
        </div>
      )}

      {/* Taste Change Chart */}
      {tasteChart.length > 0 && (
        <div className="p-4 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] flex flex-col gap-3">
          <h4 className="font-headline text-title-md text-[var(--text-primary)]">
            Taste Change Requests by Dish
          </h4>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {tasteChart.map((row) => (
              <div
                key={row.dish_name}
                className="p-3 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] flex flex-col gap-2"
              >
                <div className="flex items-center justify-between">
                  <span className="font-label text-label-md text-[var(--text-primary)]">
                    {row.dish_name}
                  </span>
                  <span className="font-mono text-xs text-[var(--text-secondary)]">
                    {row.total} total
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {row.directions.map((dir) => (
                    <span
                      key={dir.direction}
                      className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[var(--accent-tint)] border border-[var(--accent-border)] font-label text-xs text-[var(--accent-primary)]"
                    >
                      <span>{dir.direction}</span>
                      <strong className="tabular-nums">{dir.count}</strong>
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Loading / Few / Empty / Grouped List */}
      {loading ? (
        <div className="flex flex-col gap-3">
          {[1, 2, 3].map((idx) => (
            <div
              key={idx}
              className="h-24 w-full animate-pulse rounded-xl bg-[var(--border-subtle)]/50"
            />
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="p-8 text-center rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] flex flex-col items-center gap-2">
          <p className="font-body text-body-md text-[var(--text-secondary)]">
            No customer requests found for the current filters.
          </p>
          {hasFilters && (
            <Button variant="secondary" size="sm" onClick={clearFilters}>
              Clear filters
            </Button>
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-5">
          {items.length < 3 && (
            <div className="px-3.5 py-2 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] font-label text-xs text-[var(--text-secondary)]">
              Few requests found ({items.length}) — showing all detected requests below.
            </div>
          )}

          {groupedByType.map((group) => (
            <div key={group.type} className="flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <h4 className="font-headline text-title-md text-[var(--text-primary)]">
                  {group.type}
                </h4>
                <Badge tone="muted">{group.rows.length}</Badge>
              </div>

              <div className="flex flex-col gap-3">
                {group.rows.map((item) => {
                  const draft = draftStates[item.request_key] || {
                    status: item.status || 'New',
                    ownerNote: item.owner_note || '',
                    actionDate: item.action_date || '',
                  };
                  return (
                    <div
                      key={item.request_key}
                      className="p-4 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] flex flex-col gap-3"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="flex flex-col gap-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-headline text-title-md text-[var(--text-primary)]">
                              {item.title}
                            </span>
                            {item.dish_name && (
                              <Badge tone="teal">{item.dish_name}</Badge>
                            )}
                            <Badge tone={item.priority === 'High' ? 'neutral' : 'muted'}>
                              {item.priority} priority
                            </Badge>
                            {item.status === 'Done' && (
                              <Badge tone="primary">Done</Badge>
                            )}
                            {item.trend !== 'steady' && (
                              <Badge tone="muted">
                                {item.trend === 'rising' ? '↑ Rising' : '↓ Falling'}
                              </Badge>
                            )}
                          </div>
                          <span className="font-mono text-xs text-[var(--text-secondary)] tabular-nums">
                            {item.customer_count} {item.customer_count === 1 ? 'customer' : 'customers'} asking
                          </span>
                        </div>

                        <Button
                          variant="secondary"
                          size="sm"
                          icon="rate_review"
                          onClick={() =>
                            onViewRequestReviews?.({ reviewIds: item.review_ids })
                          }
                        >
                          View reviews
                        </Button>
                      </div>

                      {/* Quotes */}
                      {item.quotes && item.quotes.length > 0 && (
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                          {item.quotes.slice(0, 2).map((q) => (
                            <div
                              key={q.review_code}
                              className="p-2.5 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] font-body text-xs text-[var(--text-secondary)]"
                            >
                              <span className="font-mono text-[var(--accent-primary)] mr-1.5">
                                [{q.review_code}]
                              </span>
                              &ldquo;{q.quote}&rdquo;
                            </div>
                          ))}
                        </div>
                      )}

                      {/* Done Before/After Impact */}
                      {item.impact && (
                        <div className="p-3 rounded-lg bg-[var(--accent-tint)] border border-[var(--accent-border)] flex flex-col gap-1">
                          <span className="font-label text-xs font-semibold text-[var(--accent-primary)]">
                            Impact after change ({item.impact.action_date})
                          </span>
                          <p className="font-body text-xs text-[var(--text-primary)]">
                            {item.impact.summary} (Positive sentiment: {item.impact.before_positive_pct}% before &rarr; {item.impact.after_positive_pct}% after)
                          </p>
                        </div>
                      )}

                      {/* Owner Status + Note + Date */}
                      <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[var(--border-subtle)]">
                        <select
                          aria-label={`Status for ${item.title}`}
                          value={draft.status}
                          onChange={(e) => updateDraft(item.request_key, 'status', e.target.value)}
                          className="px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] text-xs text-[var(--text-primary)]"
                        >
                          {STATUS_OPTIONS.map((st) => (
                            <option key={st} value={st}>
                              {st}
                            </option>
                          ))}
                        </select>

                        <input
                          type="text"
                          aria-label={`Owner note for ${item.title}`}
                          value={draft.ownerNote}
                          onChange={(e) => updateDraft(item.request_key, 'ownerNote', e.target.value)}
                          placeholder="Optional note..."
                          className="flex-1 min-w-[160px] px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] text-xs text-[var(--text-primary)]"
                        />

                        <input
                          type="date"
                          aria-label={`Action date for ${item.title}`}
                          value={draft.actionDate}
                          onChange={(e) => updateDraft(item.request_key, 'actionDate', e.target.value)}
                          className="px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] text-xs text-[var(--text-primary)]"
                        />

                        <Button
                          variant="primary"
                          size="sm"
                          disabled={savingKey === item.request_key}
                          onClick={() => handleSaveStatus(item)}
                        >
                          {savingKey === item.request_key ? 'Saving...' : 'Save'}
                        </Button>
                      </div>

                      {/* Owner Quick Actions */}
                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          variant="secondary"
                          size="sm"
                          icon="lightbulb"
                          onClick={() => handleAddIdea(item)}
                        >
                          Add to new dish ideas
                        </Button>
                        <Button
                          variant="secondary"
                          size="sm"
                          icon="local_offer"
                          onClick={() =>
                            onCreateOfferFromRequest?.(buildSuggestedOfferPrefill(item))
                          }
                        >
                          Create offer
                        </Button>
                        <Button
                          variant="secondary"
                          size="sm"
                          icon="reply"
                          onClick={() =>
                            onViewRequestReviews?.({
                              reviewIds: item.review_ids,
                              suggestedReply: buildPublicReplySuggestion(item),
                            })
                          }
                        >
                          Reply to these customers
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* My ideas list */}
      <div className="pt-4 border-t border-[var(--border-subtle)] flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Icon name="lightbulb" size={18} className="text-[var(--accent-primary)]" />
            <h4 className="font-headline text-title-md text-[var(--text-primary)]">
              My ideas
            </h4>
          </div>
          <Badge tone="muted">{ideas.length}</Badge>
        </div>

        {ideas.length === 0 ? (
          <p className="font-body text-xs text-[var(--text-secondary)]">
            No saved ideas yet. Use &ldquo;Add to new dish ideas&rdquo; on any customer request above.
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {ideas.map((idea) => (
              <div
                key={idea.id}
                className="p-3 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] flex items-start justify-between gap-2"
              >
                <div className="flex flex-col gap-0.5">
                  <span className="font-label text-label-md text-[var(--text-primary)]">
                    {idea.title}
                  </span>
                  <span className="font-mono text-[11px] text-[var(--text-secondary)]">
                    {idea.request_type} · {idea.support_count} asking
                  </span>
                  {idea.notes && (
                    <span className="font-body text-xs text-[var(--text-secondary)]">
                      {idea.notes}
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  aria-label={`Remove ${idea.title}`}
                  onClick={() => handleDeleteIdea(idea.id)}
                  className="text-[var(--text-secondary)] hover:text-[var(--text-primary)] p-1"
                >
                  <Icon name="close" size={16} />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </Card>
  );
}
