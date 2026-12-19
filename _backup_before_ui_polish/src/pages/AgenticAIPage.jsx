import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Card } from '../components/Card';
import { Badge } from '../components/Badge';
import { Button } from '../components/Button';
import { Icon } from '../components/Icon';
import {
  decideAgenticTaskApi,
  fetchAgenticOverviewApi,
  getStoredToken,
  runAgenticAnalysisApi,
} from '../api/client';

const CATEGORY_LABELS = {
  all: 'All Categories',
  food: 'Food',
  taste: 'Taste',
  price: 'Price',
  service: 'Service',
};

const PRIORITY_TONE = {
  high: 'negative',
  medium: 'neutral',
  low: 'teal',
};

const STATUS_TONE = {
  pending: 'neutral',
  approved: 'positive',
  rejected: 'negative',
};

const LOG_STEP_LABEL = {
  scan_reviews: 'Scan Reviews',
  detect_negative_patterns: 'Detect Negative Patterns',
  categorize_problems: 'Categorize Problems',
  prioritize_problems: 'Prioritize Risks',
  generate_tasks: 'Generate Tasks',
  owner_decision: 'Owner Decision',
};

export function AgenticAIPage({ restaurantId, restaurantName = 'Selected Restaurant' }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [decidingId, setDecidingId] = useState(null);
  const [statusFilter, setStatusFilter] = useState('all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [errorMsg, setErrorMsg] = useState('');
  const autoAnalyzedRef = useRef(new Set());

  const loadOverview = useCallback(async () => {
    if (!getStoredToken() || !restaurantId) {
      setData(null);
      return;
    }
    setLoading(true);
    setErrorMsg('');
    try {
      const overview = await fetchAgenticOverviewApi(restaurantId);
      const hasNeverRun =
        (overview.tasks || []).length === 0 && (overview.logs || []).length === 0;
      if (hasNeverRun && !autoAnalyzedRef.current.has(String(restaurantId))) {
        autoAnalyzedRef.current.add(String(restaurantId));
        setAnalyzing(true);
        const fresh = await runAgenticAnalysisApi(restaurantId);
        setData(fresh);
      } else {
        setData(overview);
      }
    } catch (err) {
      setErrorMsg(err.message || 'Unable to load Agentic AI data.');
    } finally {
      setLoading(false);
      setAnalyzing(false);
    }
  }, [restaurantId]);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  const handleRunAnalysis = async () => {
    if (!restaurantId) return;
    setAnalyzing(true);
    setErrorMsg('');
    try {
      const res = await runAgenticAnalysisApi(restaurantId);
      setData(res);
    } catch (err) {
      setErrorMsg(err.message || 'Agent analysis failed.');
    } finally {
      setAnalyzing(false);
    }
  };

  const handleDecision = async (taskId, nextStatus) => {
    setDecidingId(taskId);
    setErrorMsg('');
    try {
      await decideAgenticTaskApi(taskId, nextStatus);
      const refreshed = await fetchAgenticOverviewApi(restaurantId);
      setData(refreshed);
    } catch (err) {
      setErrorMsg(err.message || 'Unable to update task status.');
    } finally {
      setDecidingId(null);
    }
  };

  const tasks = data?.tasks || [];
  const logs = data?.logs || [];
  const summary = data?.summary || { total_tasks: 0, pending: 0, approved: 0, rejected: 0 };

  const filteredTasks = useMemo(() => {
    return tasks.filter((t) => {
      if (statusFilter !== 'all' && t.status !== statusFilter) return false;
      if (categoryFilter !== 'all' && t.category !== categoryFilter) return false;
      return true;
    });
  }, [tasks, statusFilter, categoryFilter]);

  return (
    <div className="flex flex-col gap-6">
      {/* Agent Control Header */}
      <Card as="section" className="flex flex-col gap-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex flex-col gap-1">
            <div className="flex items-center gap-2">
              <Icon name="smart_toy" size={22} className="text-orange-600" />
              <h2 className="font-headline text-headline-md text-stone-900">
                Agentic AI Operations Agent
              </h2>
            </div>
            <p className="font-body text-body-md text-stone-600">
              Automatically scans customer reviews for{' '}
              <span className="font-semibold text-stone-800">
                {data?.restaurant_name || restaurantName}
              </span>
              , detects repeated complaints across Food, Taste, Price, and Service, and proposes
              prioritized tasks for your approval.
            </p>
          </div>

          <Button
            variant="primary"
            icon="play_arrow"
            onClick={handleRunAnalysis}
            disabled={analyzing || loading || !restaurantId}
          >
            {analyzing ? 'Analyzing Reviews...' : 'Run Agent Analysis'}
          </Button>
        </div>

        {/* Summary KPI Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 pt-2 border-t border-orange-100">
          <div className="p-3 rounded-lg bg-amber-50/70 border border-orange-200/70">
            <span className="font-label text-label-sm text-stone-500 block">Reviews Scanned</span>
            <span className="font-headline text-title-lg text-stone-900 tabular-nums">
              {(data?.total_reviews ?? 0).toLocaleString()}
            </span>
          </div>
          <div className="p-3 rounded-lg bg-red-50/60 border border-red-200/70">
            <span className="font-label text-label-sm text-stone-500 block">Negative Reviews</span>
            <span className="font-headline text-title-lg text-red-700 tabular-nums">
              {(data?.negative_reviews_count ?? 0).toLocaleString()}
            </span>
          </div>
          <div className="p-3 rounded-lg bg-amber-50/60 border border-amber-200/70">
            <span className="font-label text-label-sm text-stone-500 block">Pending Approval</span>
            <span className="font-headline text-title-lg text-amber-800 tabular-nums">
              {summary.pending}
            </span>
          </div>
          <div className="p-3 rounded-lg bg-emerald-50/60 border border-emerald-200/70">
            <span className="font-label text-label-sm text-stone-500 block">Approved Tasks</span>
            <span className="font-headline text-title-lg text-emerald-700 tabular-nums">
              {summary.approved}
            </span>
          </div>
          <div className="p-3 rounded-lg bg-stone-50 border border-stone-200">
            <span className="font-label text-label-sm text-stone-500 block">Rejected Tasks</span>
            <span className="font-headline text-title-lg text-stone-700 tabular-nums">
              {summary.rejected}
            </span>
          </div>
        </div>
      </Card>

      {errorMsg && (
        <div
          role="alert"
          className="px-4 py-3 rounded-lg bg-red-50 border border-red-200 text-red-800 font-body text-body-sm"
        >
          {errorMsg}
        </div>
      )}

      {/* Main Split: Actionable Tasks (left) + Agent Activity Logs (right) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-8 flex flex-col gap-4">
          {/* Filters */}
          <Card padding="p-4" className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter by status">
              {['all', 'pending', 'approved', 'rejected'].map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`px-3 py-1.5 rounded-lg font-label text-label-sm capitalize transition-colors ${
                    statusFilter === st
                      ? 'bg-orange-600 text-white'
                      : 'bg-orange-50/70 text-stone-700 hover:bg-orange-100'
                  }`}
                >
                  {st === 'all' ? `All (${tasks.length})` : `${st} (${summary[st] ?? 0})`}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter by category">
              {['all', 'food', 'taste', 'price', 'service'].map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategoryFilter(cat)}
                  className={`px-2.5 py-1 rounded-full font-label text-label-sm border transition-colors ${
                    categoryFilter === cat
                      ? 'bg-stone-900 text-white border-stone-900'
                      : 'bg-white text-stone-700 border-orange-200 hover:bg-orange-50'
                  }`}
                >
                  {CATEGORY_LABELS[cat]}
                </button>
              ))}
            </div>
          </Card>

          {loading && !data ? (
            <Card>
              <p className="font-body text-body-md text-stone-600">
                Agent is analyzing customer reviews...
              </p>
            </Card>
          ) : filteredTasks.length === 0 ? (
            <Card>
              <p className="font-body text-body-md text-stone-600">
                {data?.total_reviews === 0
                  ? 'No reviews available for this restaurant yet.'
                  : 'No recurring problem tasks match the active filter. Try clearing filters or click "Run Agent Analysis".'}
              </p>
            </Card>
          ) : (
            filteredTasks.map((task) => (
              <Card key={task.id} className="flex flex-col gap-4">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div className="flex flex-col gap-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone="violet" className="uppercase">
                        {task.category}
                      </Badge>
                      <Badge tone={PRIORITY_TONE[task.priority] || 'muted'} className="uppercase">
                        {task.priority} priority
                      </Badge>
                      <Badge tone={STATUS_TONE[task.status] || 'muted'} className="capitalize">
                        {task.status}
                      </Badge>
                    </div>
                    <h3 className="font-headline text-title-lg text-stone-900">{task.title}</h3>
                  </div>

                  <div className="flex items-center gap-3 text-right shrink-0">
                    <div>
                      <span className="font-mono text-mono-sm text-stone-500 block">
                        Frequency
                      </span>
                      <span className="font-label text-label-lg text-stone-900 tabular-nums">
                        {task.frequency} reviews
                      </span>
                    </div>
                    <div>
                      <span className="font-mono text-mono-sm text-stone-500 block">
                        Severity
                      </span>
                      <span className="font-label text-label-lg text-red-700 tabular-nums">
                        {Number(task.severity_score).toFixed(1)}/5.0
                      </span>
                    </div>
                  </div>
                </div>

                <p className="font-body text-body-md text-stone-700">{task.description}</p>

                {/* Supporting Review Evidence */}
                {Array.isArray(task.evidence) && task.evidence.length > 0 && (
                  <div className="flex flex-col gap-2">
                    <span className="font-label text-label-sm uppercase tracking-wider text-stone-500">
                      Cited Customer Review Evidence ({task.evidence.length})
                    </span>
                    <div className="flex flex-col gap-2">
                      {task.evidence.map((ev) => (
                        <blockquote
                          key={`${task.id}-${ev.review_code}`}
                          className="p-3 rounded-lg bg-amber-50/50 border border-orange-200/70 font-body text-body-sm text-stone-700"
                        >
                          <div className="flex items-center justify-between gap-2 mb-1">
                            <span className="font-mono text-mono-sm text-orange-800">
                              {ev.review_code}
                            </span>
                            <span className="font-mono text-mono-sm text-stone-600 tabular-nums">
                              {Number(ev.rating).toFixed(1)} ★
                            </span>
                          </div>
                          &ldquo;{ev.excerpt}&rdquo;
                        </blockquote>
                      ))}
                    </div>
                  </div>
                )}

                {/* Owner Approval / Rejection Actions */}
                <footer className="pt-3 border-t border-orange-100 flex flex-wrap items-center justify-between gap-3">
                  <span className="font-mono text-mono-sm text-stone-500">
                    Score {Number(task.priority_score).toFixed(1)} · Status:{' '}
                    <strong className="capitalize text-stone-800">{task.status}</strong>
                  </span>

                  <div className="flex items-center gap-2">
                    <Button
                      variant={task.status === 'approved' ? 'primary' : 'secondary'}
                      size="sm"
                      icon="check_circle"
                      disabled={decidingId === task.id || task.status === 'approved'}
                      onClick={() => handleDecision(task.id, 'approved')}
                    >
                      {task.status === 'approved' ? 'Approved' : 'Approve'}
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      icon="cancel"
                      disabled={decidingId === task.id || task.status === 'rejected'}
                      onClick={() => handleDecision(task.id, 'rejected')}
                    >
                      {task.status === 'rejected' ? 'Rejected' : 'Reject'}
                    </Button>
                  </div>
                </footer>
              </Card>
            ))
          )}
        </div>

        {/* Agent Activity Logs */}
        <aside className="lg:col-span-4 flex flex-col gap-4">
          <Card className="flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <h3 className="font-headline text-title-lg text-stone-900">Agent Activity Logs</h3>
              <Badge tone="muted">{logs.length}</Badge>
            </div>
            <p className="font-body text-body-sm text-stone-500">
              Live trace of review scanning, prioritization, task generation, and owner decisions.
            </p>

            {logs.length === 0 ? (
              <p className="font-body text-body-sm text-stone-500 py-2">
                No agent runs recorded yet.
              </p>
            ) : (
              <ul className="flex flex-col gap-2.5 max-h-[640px] overflow-y-auto pr-1">
                {logs.map((log) => (
                  <li
                    key={log.id}
                    className="p-3 rounded-lg bg-light-surface-container-low border border-orange-200/60 flex flex-col gap-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-label text-label-sm text-stone-900">
                        {LOG_STEP_LABEL[log.step] || log.step}
                      </span>
                      <Badge
                        tone={
                          log.status === 'approved' || log.status === 'completed'
                            ? 'positive'
                            : log.status === 'rejected'
                            ? 'negative'
                            : 'muted'
                        }
                        className="capitalize"
                      >
                        {log.status}
                      </Badge>
                    </div>
                    <p className="font-body text-body-sm text-stone-700">{log.message}</p>
                    <span className="font-mono text-mono-sm text-stone-400">
                      {log.run_id} · {new Date(log.created_at).toLocaleString()}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </aside>
      </div>
    </div>
  );
}
