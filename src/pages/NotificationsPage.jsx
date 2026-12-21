import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { Button } from '../components/Button';
import {
  deleteNotificationApi,
  fetchNotificationPreferencesApi,
  fetchNotificationsApi,
  getStoredToken,
  markAllNotificationsReadApi,
  markNotificationReadApi,
  updateNotificationPreferencesApi,
} from '../api/client';

const FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'unread', label: 'Unread' },
  { id: 'critical', label: 'Critical' },
  { id: 'insights', label: 'Insights' },
];

const CATEGORY_LABELS = {
  negative_trend: 'Negative Trend',
  recurring_complaints: 'Recurring Complaints',
  pending_tasks: 'Pending Task',
};

function formatTimestamp(iso) {
  if (!iso) return '';
  try {
    const dt = new Date(iso);
    return dt.toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

export function NotificationsPage({ restaurantId, onUnreadCountChange }) {
  const navigate = useNavigate();
  const [filter, setFilter] = useState('all');
  const [items, setItems] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [showPrefs, setShowPrefs] = useState(false);
  const [prefs, setPrefs] = useState(null);
  const [savingPref, setSavingPref] = useState(false);

  const loadNotifications = useCallback(async () => {
    if (!getStoredToken()) {
      setItems([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setErrorMsg('');
    try {
      const res = await fetchNotificationsApi(filter, restaurantId);
      setItems(res?.items || []);
      const nextUnread = Number(res?.unread_count ?? 0);
      setUnreadCount(nextUnread);
      onUnreadCountChange?.(nextUnread);
    } catch (err) {
      setErrorMsg(err?.message || 'Unable to load notifications.');
    } finally {
      setLoading(false);
    }
  }, [filter, restaurantId, onUnreadCountChange]);

  useEffect(() => {
    loadNotifications();
  }, [loadNotifications]);

  useEffect(() => {
    if (!showPrefs || prefs !== null || !getStoredToken()) return;
    fetchNotificationPreferencesApi()
      .then((res) => setPrefs(res))
      .catch(() => {});
  }, [showPrefs, prefs]);

  const handleMarkRead = async (e, item) => {
    e?.stopPropagation();
    if (item.is_read) return;
    try {
      await markNotificationReadApi(item.id);
      setItems((prev) =>
        prev
          .map((n) => (n.id === item.id ? { ...n, is_read: true } : n))
          .filter((n) => (filter === 'unread' ? !n.is_read : true))
      );
      setUnreadCount((c) => {
        const next = Math.max(0, c - 1);
        onUnreadCountChange?.(next);
        return next;
      });
    } catch {
      // ignore
    }
  };

  const handleMarkAllRead = async () => {
    try {
      await markAllNotificationsReadApi();
      setItems((prev) =>
        filter === 'unread' ? [] : prev.map((n) => ({ ...n, is_read: true }))
      );
      setUnreadCount(0);
      onUnreadCountChange?.(0);
    } catch (err) {
      setErrorMsg(err?.message || 'Unable to mark all notifications as read.');
    }
  };

  const handleDelete = async (e, item) => {
    e.stopPropagation();
    try {
      await deleteNotificationApi(item.id);
      setItems((prev) => prev.filter((n) => n.id !== item.id));
      if (!item.is_read) {
        setUnreadCount((c) => {
          const next = Math.max(0, c - 1);
          onUnreadCountChange?.(next);
          return next;
        });
      }
    } catch (err) {
      setErrorMsg(err?.message || 'Unable to delete notification.');
    }
  };

  const handleTogglePref = async (key) => {
    if (!prefs || savingPref) return;
    setSavingPref(true);
    const nextVal = !prefs[key];
    try {
      const updated = await updateNotificationPreferencesApi({ [key]: nextVal });
      setPrefs(updated);
    } catch (err) {
      setErrorMsg(err?.message || 'Unable to update preferences.');
    } finally {
      setSavingPref(false);
    }
  };

  const handleOpenItem = async (item) => {
    if (!item.is_read) {
      await handleMarkRead(null, item);
    }
    navigate(item.link || '/dashboard');
  };

  return (
    <div className="flex flex-col gap-6">
      {/* Header & Controls */}
      <section className="ri-card p-5 sm:p-6 flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-headline text-title-lg text-[var(--text-primary)]">
              Smart Notification Center
            </h1>
            <p className="font-body text-body-sm text-[var(--text-secondary)]">
              Real-time alerts from negative review trends, recurring complaint themes, and upcoming action tasks.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              icon="tune"
              onClick={() => setShowPrefs((p) => !p)}
            >
              Preferences
            </Button>
            <Button
              variant="primary"
              size="sm"
              icon="done_all"
              disabled={unreadCount === 0}
              onClick={handleMarkAllRead}
            >
              Mark all read
            </Button>
          </div>
        </div>

        {/* Filter Pills */}
        <div className="flex flex-wrap items-center gap-2">
          {FILTERS.map((f) => {
            const active = filter === f.id;
            return (
              <button
                key={f.id}
                type="button"
                onClick={() => setFilter(f.id)}
                className={`px-3.5 py-1.5 rounded-full font-label text-label-sm border transition-colors ${
                  active
                    ? 'bg-[var(--accent)] text-[var(--bg)] border-[var(--accent)] font-semibold'
                    : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)] border-[var(--border-subtle)] hover:border-[var(--accent-border)] hover:text-[var(--text-primary)]'
                }`}
              >
                {f.label}
                {f.id === 'unread' && unreadCount > 0 ? ` (${unreadCount})` : ''}
              </button>
            );
          })}
        </div>

        {/* Preferences Panel */}
        {showPrefs && (
          <div className="p-4 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] flex flex-col gap-3">
            <span className="font-label text-label-sm uppercase tracking-wider text-[var(--accent-primary)]">
              Alert Categories
            </span>
            {!prefs ? (
              <div className="h-12 rounded-lg ri-shimmer bg-[var(--border-subtle)]/40" />
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {[
                  {
                    key: 'negative_trend_enabled',
                    label: 'Negative-Review Trends',
                    desc: '7-day spike vs 30-day baseline',
                  },
                  {
                    key: 'recurring_complaints_enabled',
                    label: 'Recurring Complaints',
                    desc: '3+ negative mentions in 14 days',
                  },
                  {
                    key: 'pending_tasks_enabled',
                    label: 'Pending Action Tasks',
                    desc: 'Overdue or due within 48h',
                  },
                ].map((opt) => (
                  <label
                    key={opt.key}
                    className="flex items-start justify-between gap-3 p-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] cursor-pointer"
                  >
                    <div className="min-w-0">
                      <span className="block font-label text-xs font-semibold text-[var(--text-primary)]">
                        {opt.label}
                      </span>
                      <span className="block text-[11px] text-[var(--text-secondary)]">
                        {opt.desc}
                      </span>
                    </div>
                    <input
                      type="checkbox"
                      checked={Boolean(prefs[opt.key])}
                      disabled={savingPref}
                      onChange={() => handleTogglePref(opt.key)}
                      className="mt-0.5 rounded border-[var(--border-subtle)] text-[var(--accent)] focus:ring-[var(--accent)]"
                    />
                  </label>
                ))}
              </div>
            )}
          </div>
        )}
      </section>

      {errorMsg && (
        <div
          role="alert"
          className="ri-card p-4 border border-[var(--sentiment-negative)]/40 text-sm text-[var(--sentiment-negative)]"
        >
          {errorMsg}
        </div>
      )}

      {/* Notification List */}
      {loading ? (
        <div className="flex flex-col gap-3" role="status" aria-live="polite">
          <div className="ri-card p-5 h-24 ri-shimmer bg-[var(--border-subtle)]/35" />
          <div className="ri-card p-5 h-24 ri-shimmer bg-[var(--border-subtle)]/35" />
        </div>
      ) : items.length === 0 ? (
        <section className="ri-card p-8 text-center flex flex-col items-center gap-2">
          <Icon name="notifications_none" size={32} className="text-[var(--text-secondary)]" />
          <p className="font-headline text-title-md text-[var(--text-primary)]">
            No notifications right now
          </p>
          <p className="font-body text-body-sm text-[var(--text-secondary)] max-w-md">
            Alerts only appear when real review trends, recurring complaint themes, or upcoming action tasks cross your thresholds.
          </p>
        </section>
      ) : (
        <section className="flex flex-col gap-3">
          {items.map((item) => {
            const isCritical = item.severity === 'critical';
            const catLabel = CATEGORY_LABELS[item.category] || item.category;
            return (
              <div
                key={item.id}
                role="button"
                tabIndex={0}
                onClick={() => handleOpenItem(item)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    handleOpenItem(item);
                  }
                }}
                className={`ri-card p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 cursor-pointer transition-colors ${
                  !item.is_read ? 'border-[var(--accent-border)]' : 'opacity-85'
                }`}
              >
                <div className="flex items-start gap-3.5 min-w-0">
                  <span
                    className={`mt-1 w-2.5 h-2.5 rounded-full shrink-0 ${
                      !item.is_read ? 'bg-[var(--accent)]' : 'bg-[var(--border-subtle)]'
                    }`}
                    aria-label={item.is_read ? 'Read' : 'Unread'}
                  />
                  <div className="flex flex-col gap-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-label font-semibold uppercase ${
                          isCritical
                            ? 'bg-[var(--sentiment-negative-bg)] text-[var(--sentiment-negative)]'
                            : 'bg-[var(--sentiment-neutral-bg)] text-[var(--sentiment-neutral)]'
                        }`}
                      >
                        {item.severity}
                      </span>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-label bg-[var(--accent-soft)] text-[var(--accent-primary)]">
                        {catLabel}
                      </span>
                      <span className="text-[11px] font-mono text-[var(--text-secondary)]">
                        {formatTimestamp(item.created_at)}
                      </span>
                    </div>
                    <h2 className="font-headline text-title-md text-[var(--text-primary)] break-words">
                      {item.title}
                    </h2>
                    <p className="font-body text-body-sm text-[var(--text-secondary)] break-words">
                      {item.description}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                  {!item.is_read && (
                    <button
                      type="button"
                      onClick={(e) => handleMarkRead(e, item)}
                      className="px-2.5 py-1.5 rounded-lg bg-[var(--bg-elevated)] hover:bg-[var(--accent-tint)] border border-[var(--border-subtle)] text-xs font-label text-[var(--text-primary)]"
                    >
                      Mark read
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={(e) => handleDelete(e, item)}
                    aria-label="Delete notification"
                    title="Delete notification"
                    className="p-1.5 rounded-lg bg-[var(--bg-elevated)] hover:bg-[var(--sentiment-negative-bg)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--sentiment-negative)] transition-colors"
                  >
                    <Icon name="delete_outline" size={17} />
                  </button>
                </div>
              </div>
            );
          })}
        </section>
      )}
    </div>
  );
}
