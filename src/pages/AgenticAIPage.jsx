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

const PROGRESS_STORAGE_KEY = 'reviewintel_agentic_progress_v1';

const PROGRESS_OPTIONS = [
  { id: 'todo', label: 'To Do' },
  { id: 'in_progress', label: 'In Progress' },
  { id: 'done', label: 'Done' },
];

function loadProgressMap(restaurantId) {
  if (!restaurantId) return {};
  try {
    const raw = localStorage.getItem(PROGRESS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed?.[String(restaurantId)] || {};
  } catch {
    return {};
  }
}

function saveProgressEntry(restaurantId, taskId, progressStatus) {
  if (!restaurantId || !taskId) return;
  try {
    const raw = localStorage.getItem(PROGRESS_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    const key = String(restaurantId);
    parsed[key] = { ...(parsed[key] || {}), [String(taskId)]: progressStatus };
    localStorage.setItem(PROGRESS_STORAGE_KEY, JSON.stringify(parsed));
  } catch {
    // ignore storage quota errors
  }
}

function getActionSteps(task) {
  const cat = (task?.category || '').toLowerCase();
  if (cat === 'food') {
    return [
      'Review the cited customer quotes with the kitchen lead to pinpoint the affected dishes.',
      'Standardize portioning, freshness checks, and plating before dishes leave the pass.',
      'Monitor the next batch of reviews to verify food quality complaints drop.',
    ];
  }
  if (cat === 'taste') {
    return [
      'Audit recipe seasoning, spice balance, and temperature consistency for the mentioned items.',
      'Run a quick tasting check with chefs before peak service hours.',
      'Track follow-up taste ratings in ReviewIntel to confirm improvement.',
    ];
  }
  if (cat === 'price') {
    return [
      'Compare portion sizes and pricing of the cited dishes against customer expectations.',
      'Consider a value combo or highlight signature portions clearly on the menu.',
      'Check value-for-money mentions in upcoming reviews after the adjustment.',
    ];
  }
  if (cat === 'service') {
    return [
      'Brief front-of-house staff on the cited service delays or hospitality feedback.',
      'Adjust table-turn and order-handoff routines during peak hours to cut wait times.',
      'Follow up on recent guest feedback to confirm faster, warmer service.',
    ];
  }
  return [
    'Review the cited customer quotes with the responsible team.',
    'Apply a targeted operational fix for the recurring issue.',
    'Verify improvement in upcoming customer reviews.',
  ];
}

export function AgenticAIPage({ restaurantId, restaurantName = 'Selected Restaurant' }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [decidingId, setDecidingId] = useState(null);
  const [savingNoteId, setSavingNoteId] = useState(null);
  const [savedNoteId, setSavedNoteId] = useState(null);
  const [noteDrafts, setNoteDrafts] = useState({});
  const [progressMap, setProgressMap] = useState(() => loadProgressMap(restaurantId));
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
    setProgressMap(loadProgressMap(restaurantId));
    loadOverview();
  }, [restaurantId, loadOverview]);

  useEffect(() => {
    const nextNotes = {};
    (data?.tasks || []).forEach((t) => {
      nextNotes[t.id] = t.decision_note || '';
    });
    setNoteDrafts(nextNotes);
  }, [data]);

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
      const existingNote = noteDrafts[taskId] ?? '';
      await decideAgenticTaskApi(taskId, nextStatus, existingNote);
      const refreshed = await fetchAgenticOverviewApi(restaurantId);
      setData(refreshed);
    } catch (err) {
      setErrorMsg(err.message || 'Unable to update task status.');
    } finally {
      setDecidingId(null);
    }
  };

  const handleProgressChange = (taskId, nextProgress) => {
    setProgressMap((prev) => ({ ...prev, [String(taskId)]: nextProgress }));
    saveProgressEntry(restaurantId, taskId, nextProgress);
  };

  const handleSaveNote = async (task) => {
    setSavingNoteId(task.id);
    setErrorMsg('');
    try {
      await decideAgenticTaskApi(task.id, task.status, noteDrafts[task.id] ?? '');
      const refreshed = await fetchAgenticOverviewApi(restaurantId);
      setData(refreshed);
      setSavedNoteId(task.id);
      setTimeout(() => {
        setSavedNoteId((curr) => (curr === task.id ? null : curr));
      }, 2200);
    } catch (err) {
      setErrorMsg(err.message || 'Unable to save task note.');
    } finally {
      setSavingNoteId(null);
    }
  };

  const tasks = data?.tasks || [];
  const logs = data?.logs || [];
  const summary = data?.summary || { total_tasks: 0, pending: 0, approved: 0, rejected: 0 };

  const approvedTasks = useMemo(
    () => tasks.filter((t) => t.status === 'approved'),
    [tasks]
  );
  const completedApprovedCount = useMemo(
    () => approvedTasks.filter((t) => (progressMap[String(t.id)] || 'todo') === 'done').length,
    [approvedTasks, progressMap]
  );
  const completionPct =
    approvedTasks.length > 0 ? Math.round((completedApprovedCount / approvedTasks.length) * 100) : 0;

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
              <Icon name="smart_toy" size={22} className="text-[var(--accent-primary)]" />
              <h2 className="font-headline text-headline-md text-[var(--text-primary)]">
                Agentic AI Operations Agent
              </h2>
            </div>
            <p className="font-body text-body-md text-[var(--text-secondary)]">
              Automatically scans customer reviews for{' '}
              <span className="font-semibold text-[var(--text-primary)]">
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
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 pt-2 border-t border-[var(--border-subtle)]">
          <div className="p-3 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
            <span className="font-label text-label-sm text-[var(--text-secondary)] block">Reviews Scanned</span>
            <span className="font-headline text-title-lg text-[var(--text-primary)] tabular-nums">
              {(data?.total_reviews ?? 0).toLocaleString()}
            </span>
          </div>
          <div className="p-3 rounded-lg bg-[var(--sentiment-negative-bg)] border border-red-400/40">
            <span className="font-label text-label-sm text-[var(--text-primary)] block">Negative Reviews</span>
            <span className="font-headline text-title-lg text-[var(--sentiment-negative)] tabular-nums">
              {(data?.negative_reviews_count ?? 0).toLocaleString()}
            </span>
          </div>
          <div className="p-3 rounded-lg bg-[var(--sentiment-neutral-bg)] border border-amber-400/40">
            <span className="font-label text-label-sm text-[var(--text-primary)] block">Pending Approval</span>
            <span className="font-headline text-title-lg text-[var(--sentiment-neutral)] tabular-nums">
              {summary.pending}
            </span>
          </div>
          <div className="p-3 rounded-lg bg-[var(--sentiment-positive-bg)] border border-emerald-400/40">
            <span className="font-label text-label-sm text-[var(--text-primary)] block">Approved Tasks</span>
            <span className="font-headline text-title-lg text-[var(--sentiment-positive)] tabular-nums">
              {summary.approved}
            </span>
          </div>
          <div className="p-3 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
            <span className="font-label text-label-sm text-[var(--text-secondary)] block">Rejected Tasks</span>
            <span className="font-headline text-title-lg text-[var(--text-primary)] tabular-nums">
              {summary.rejected}
            </span>
          </div>
        </div>

        {/* Approved Tasks Progress Bar */}
        <div className="pt-3 border-t border-[var(--border-subtle)] flex flex-col gap-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-label text-label-sm text-[var(--text-primary)]">
              Approved Tasks Progress
            </span>
            <span className="font-mono text-mono-sm text-[var(--text-secondary)] tabular-nums">
              {approvedTasks.length > 0
                ? `${completedApprovedCount} of ${approvedTasks.length} Done (${completionPct}%)`
                : 'No approved tasks yet'}
            </span>
          </div>
          <div
            className="w-full h-2.5 rounded-full bg-[var(--bg-track)] overflow-hidden"
            role="progressbar"
            aria-valuenow={completionPct}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Approved tasks completion progress"
          >
            <div
              className="h-full rounded-full bg-[var(--sentiment-positive)] transition-all duration-300"
              style={{ width: `${completionPct}%` }}
            />
          </div>
        </div>
      </Card>

      {errorMsg && (
        <div
          role="alert"
          className="px-4 py-3 rounded-lg bg-[var(--sentiment-negative-bg)] border border-red-400/40 text-[var(--sentiment-negative)] font-body text-body-sm"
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
                      ? 'bg-[var(--accent-primary)] text-white'
                      : 'bg-[var(--accent-tint)] text-[var(--text-secondary)] hover:bg-[var(--bg-track)]'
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
                      ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                      : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)] border-[var(--border-subtle)] hover:bg-[var(--accent-tint)]'
                  }`}
                >
                  {CATEGORY_LABELS[cat]}
                </button>
              ))}
            </div>
          </Card>

          {loading && !data ? (
            <Card>
              <p className="font-body text-body-md text-[var(--text-secondary)]">
                Agent is analyzing customer reviews...
              </p>
            </Card>
          ) : filteredTasks.length === 0 ? (
            <Card>
              <p className="font-body text-body-md text-[var(--text-secondary)]">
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
                    <h3 className="font-headline text-title-lg text-[var(--text-primary)]">{task.title}</h3>
                  </div>

                  <div className="flex items-center gap-3 text-right shrink-0">
                    <div>
                      <span className="font-mono text-mono-sm text-[var(--text-secondary)] block">
                        Frequency
                      </span>
                      <span className="font-label text-label-lg text-[var(--text-primary)] tabular-nums">
                        {task.frequency} reviews
                      </span>
                    </div>
                    <div>
                      <span className="font-mono text-mono-sm text-[var(--text-secondary)] block">
                        Severity
                      </span>
                      <span className="font-label text-label-lg text-[var(--sentiment-negative)] tabular-nums">
                        {Number(task.severity_score).toFixed(1)}/5.0
                      </span>
                    </div>
                  </div>
                </div>

                {/* Why Suggested */}
                <div className="p-3 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] flex flex-col gap-1">
                  <span className="font-label text-label-sm uppercase tracking-wider text-[var(--accent-primary)]">
                    Why this was suggested
                  </span>
                  <p className="font-body text-body-sm text-[var(--text-primary)]">
                    Detected across <strong className="tabular-nums">{task.frequency}</strong> customer reviews in{' '}
                    <strong>{CATEGORY_LABELS[task.category] || task.category}</strong> (severity{' '}
                    <strong className="tabular-nums">{Number(task.severity_score).toFixed(1)}/5.0</strong>):{' '}
                    {task.description}
                  </p>
                </div>

                {/* Clear Action Steps */}
                <div className="flex flex-col gap-1.5">
                  <span className="font-label text-label-sm uppercase tracking-wider text-[var(--text-secondary)]">
                    Recommended Steps
                  </span>
                  <ol className="list-decimal list-inside flex flex-col gap-1 font-body text-body-sm text-[var(--text-primary)]">
                    {getActionSteps(task).map((step, idx) => (
                      <li key={`${task.id}-step-${idx}`}>{step}</li>
                    ))}
                  </ol>
                </div>

                {/* Supporting Review Evidence */}
                {Array.isArray(task.evidence) && task.evidence.length > 0 ? (
                  <div className="flex flex-col gap-2">
                    <span className="font-label text-label-sm uppercase tracking-wider text-[var(--text-secondary)]">
                      Real Customer Review Quotes ({task.evidence.length})
                    </span>
                    <div className="flex flex-col gap-2">
                      {task.evidence.map((ev) => (
                        <blockquote
                          key={`${task.id}-${ev.review_code}`}
                          className="p-3 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] font-body text-body-sm text-[var(--text-primary)]"
                        >
                          <div className="flex items-center justify-between gap-2 mb-1">
                            <span className="font-mono text-mono-sm text-[var(--accent-primary)]">
                              {ev.review_code}
                            </span>
                            <span className="font-mono text-mono-sm text-[var(--text-secondary)] tabular-nums">
                              {Number(ev.rating).toFixed(1)} ★
                            </span>
                          </div>
                          &ldquo;{ev.excerpt}&rdquo;
                        </blockquote>
                      ))}
                    </div>
                  </div>
                ) : (
                  <p className="font-body text-body-sm text-[var(--text-secondary)]">
                    No review quotes attached for this task.
                  </p>
                )}

                {/* Approved Task Execution Tracking (To Do / In Progress / Done + Owner Note) */}
                {task.status === 'approved' && (
                  <div className="p-3.5 rounded-xl bg-[var(--bg-elevated)] border border-[var(--accent-border)] flex flex-col gap-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-label text-label-sm uppercase tracking-wider text-[var(--accent-primary)]">
                        Task Progress
                      </span>
                      <div
                        role="group"
                        aria-label={`Progress for ${task.title}`}
                        className="inline-flex flex-wrap gap-1.5"
                      >
                        {PROGRESS_OPTIONS.map((opt) => {
                          const currentProgress = progressMap[String(task.id)] || 'todo';
                          const isSelected = currentProgress === opt.id;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => handleProgressChange(task.id, opt.id)}
                              className={`px-3 py-1 rounded-lg font-label text-label-sm border transition-colors ${
                                isSelected
                                  ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                                  : 'bg-[var(--bg-card)] text-[var(--text-primary)] border-[var(--border-subtle)] hover:bg-[var(--accent-tint)]'
                              }`}
                            >
                              {opt.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        type="text"
                        value={noteDrafts[task.id] ?? ''}
                        onChange={(e) =>
                          setNoteDrafts((prev) => ({ ...prev, [task.id]: e.target.value }))
                        }
                        placeholder="Add an owner note (e.g. assigned to kitchen lead)..."
                        aria-label={`Owner note for ${task.title}`}
                        maxLength={500}
                        className="flex-1 px-3 py-2 rounded-lg bg-[var(--bg-card)] border border-[var(--border-subtle)] font-body text-body-sm text-[var(--text-primary)] placeholder:text-[var(--text-secondary)]"
                      />
                      <Button
                        variant="secondary"
                        size="sm"
                        icon="save"
                        disabled={savingNoteId === task.id}
                        onClick={() => handleSaveNote(task)}
                      >
                        {savingNoteId === task.id
                          ? 'Saving...'
                          : savedNoteId === task.id
                          ? 'Saved'
                          : 'Save Note'}
                      </Button>
                    </div>
                  </div>
                )}

                {/* Owner Approval / Rejection Actions */}
                <footer className="pt-3 border-t border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-3">
                  <span className="font-mono text-mono-sm text-[var(--text-secondary)]">
                    Score {Number(task.priority_score).toFixed(1)} · Status:{' '}
                    <strong className="capitalize text-[var(--text-primary)]">{task.status}</strong>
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
              <h3 className="font-headline text-title-lg text-[var(--text-primary)]">Agent Activity Logs</h3>
              <Badge tone="muted">{logs.length}</Badge>
            </div>
            <p className="font-body text-body-sm text-[var(--text-secondary)]">
              Live trace of review scanning, prioritization, task generation, and owner decisions.
            </p>

            {logs.length === 0 ? (
              <p className="font-body text-body-sm text-[var(--text-secondary)] py-2">
                No agent runs recorded yet.
              </p>
            ) : (
              <ul className="flex flex-col gap-2.5 max-h-[640px] overflow-y-auto pr-1">
                {logs.map((log) => (
                  <li
                    key={log.id}
                    className="p-3 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] flex flex-col gap-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-label text-label-sm text-[var(--text-primary)]">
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
                    <p className="font-body text-body-sm text-[var(--text-secondary)]">{log.message}</p>
                    <span className="font-mono text-mono-sm text-[var(--text-secondary)]">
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
