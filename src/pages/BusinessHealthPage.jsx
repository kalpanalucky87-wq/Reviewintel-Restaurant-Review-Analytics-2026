import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Card } from '../components/Card';
import { Badge } from '../components/Badge';
import { Button } from '../components/Button';
import { Icon } from '../components/Icon';
import {
  askHealthAdvisorQaApi,
  createActionTaskApi,
  deleteActionTaskApi,
  downloadActionPlanCsvApi,
  explainAssumptionApi,
  fetchBusinessHealthReportApi,
  getStoredToken,
  saveAssumptionVerdictApi,
  toggleChecklistItemApi,
  updateActionTaskApi,
} from '../api/client';

const TABS = [
  { id: 'risks', label: 'Risks', icon: 'warning' },
  { id: 'assumptions', label: 'Assumptions', icon: 'fact_check' },
  { id: 'outsider', label: 'Outsider View', icon: 'visibility' },
  { id: 'suggestions', label: 'Suggestions', icon: 'lightbulb' },
  { id: 'plan', label: 'Action Plan', icon: 'checklist' },
];

const RISK_TONE = {
  High: 'negative',
  Medium: 'neutral',
  Low: 'positive',
  'Limited evidence': 'muted',
};

const ASSIGNEE_OPTIONS = ['Owner', 'Manager', 'Chef', 'Waiter', 'Cleaner', 'Marketing'];
const TASK_STATUSES = ['To do', 'In progress', 'Done', 'Blocked'];

const HEALTH_PROMPTS = [
  'Why might my restaurant fail?',
  'What are my biggest risks?',
  'What assumptions are you making?',
  'How do I compare with nearby restaurants?',
  'What should I fix first?',
  'Give me an action plan for this month.',
  'What is overdue in my plan?',
  'Has my hygiene improved since I fixed it?',
];

export function BusinessHealthPage({
  restaurantId,
  restaurantName = 'Selected Restaurant',
  onViewHealthReviews,
  onNavigateFeature,
}) {
  const [activeTab, setActiveTab] = useState('risks');
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [noticeMsg, setNoticeMsg] = useState('');

  // Assumption draft notes, AI explanations & collapsible explainer
  const [assumpNotes, setAssumpNotes] = useState({});
  const [assumpExplanations, setAssumpExplanations] = useState({});
  const [explainingKey, setExplainingKey] = useState('');
  const [explainErrors, setExplainErrors] = useState({});
  const [explainerOpen, setExplainerOpen] = useState(() => {
    try {
      const saved = localStorage.getItem('ri_assumptions_explainer_open');
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
    }
  });

  const toggleExplainer = () => {
    setExplainerOpen((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('ri_assumptions_explainer_open', String(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  // Action plan filters & form
  const [statusFilter, setStatusFilter] = useState('All');
  const [personFilter, setPersonFilter] = useState('All');
  const [dueFilter, setDueFilter] = useState('');
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [newTaskRisk, setNewTaskRisk] = useState('');
  const [newTaskAssignee, setNewTaskAssignee] = useState('Owner');
  const [newTaskDue, setNewTaskDue] = useState('');
  const [newTaskPriority, setNewTaskPriority] = useState('Medium');
  const [confirmRemoveTask, setConfirmRemoveTask] = useState(null);

  // Q&A box
  const [qaInput, setQaInput] = useState('');
  const [qaTurns, setQaTurns] = useState([]);
  const [qaLoading, setQaLoading] = useState(false);
  const [qaError, setQaError] = useState('');

  const loadReport = useCallback(async () => {
    if (!getStoredToken() || !restaurantId) {
      setReport(null);
      return;
    }
    setLoading(true);
    setErrorMsg('');
    try {
      const res = await fetchBusinessHealthReportApi(restaurantId);
      setReport(res);
      const nextNotes = {};
      for (const a of res?.assumptions || []) {
        nextNotes[a.assumption_key] = a.owner_note || '';
      }
      setAssumpNotes(nextNotes);
    } catch (err) {
      setErrorMsg(err.message || 'Unable to load Business Health Advisor.');
    } finally {
      setLoading(false);
    }
  }, [restaurantId]);

  useEffect(() => {
    setQaTurns([]);
    setQaError('');
    setNoticeMsg('');
    loadReport();
  }, [loadReport]);

  const handleExplainAssumption = async (assumptionKey) => {
    if (!restaurantId || explainingKey) return;
    setExplainingKey(assumptionKey);
    setExplainErrors((prev) => ({ ...prev, [assumptionKey]: '' }));
    try {
      const res = await explainAssumptionApi(restaurantId, assumptionKey);
      setAssumpExplanations((prev) => ({ ...prev, [assumptionKey]: res }));
    } catch (err) {
      setExplainErrors((prev) => ({
        ...prev,
        [assumptionKey]: err?.message || 'Unable to explain this assumption right now. Please try again.',
      }));
    } finally {
      setExplainingKey('');
    }
  };

  const handleVerdict = async (assumption, verdict) => {
    if (!restaurantId) return;
    setNoticeMsg('');
    try {
      await saveAssumptionVerdictApi({
        restaurantId,
        assumptionKey: assumption.assumption_key,
        ownerVerdict: verdict,
        ownerNote: assumpNotes[assumption.assumption_key] || '',
      });
      setNoticeMsg(`Saved assumption verdict: ${verdict}.`);
      await loadReport();
    } catch (err) {
      setErrorMsg(err.message || 'Unable to save assumption.');
    }
  };

  const handleAddToActionPlan = async (sug) => {
    if (!restaurantId) return;
    setNoticeMsg('');
    try {
      await createActionTaskApi({
        restaurantId,
        title: sug.title,
        linkedRisk: sug.linked_risk || sug.linkedRisk || '',
        linkedSuggestion: sug.title,
        assignedTo: 'Owner',
        priority: sug.tier === 'Fix first' || sug.priority === 'High' ? 'High' : 'Medium',
        status: 'To do',
        reviewIds: sug.review_ids || [],
      });
      setNoticeMsg(`Added "${sug.title.slice(0, 50)}" to Action Plan.`);
      await loadReport();
    } catch (err) {
      setErrorMsg(err.message || 'Unable to add task.');
    }
  };

  const handleCreateCustomTask = async (e) => {
    e.preventDefault();
    if (!restaurantId || newTaskTitle.trim().length < 2) return;
    try {
      await createActionTaskApi({
        restaurantId,
        title: newTaskTitle.trim(),
        linkedRisk: newTaskRisk || null,
        assignedTo: newTaskAssignee.trim() || 'Owner',
        dueDate: newTaskDue || null,
        priority: newTaskPriority,
        status: 'To do',
      });
      setNewTaskTitle('');
      setNewTaskDue('');
      setNoticeMsg('Task added to Action Plan.');
      await loadReport();
    } catch (err) {
      setErrorMsg(err.message || 'Unable to create task.');
    }
  };

  const handleTaskStatus = async (taskId, nextStatus) => {
    try {
      await updateActionTaskApi(taskId, { status: nextStatus });
      await loadReport();
    } catch (err) {
      setErrorMsg(err.message || 'Unable to update task.');
    }
  };

  const handleDeleteTask = async (taskId) => {
    try {
      await deleteActionTaskApi(taskId);
      setConfirmRemoveTask(null);
      setNoticeMsg('Task removed from Action Plan.');
      await loadReport();
    } catch (err) {
      setErrorMsg(err.message || 'Unable to remove task.');
    }
  };

  const handleChecklistToggle = async (itemKey, nextChecked) => {
    try {
      await toggleChecklistItemApi(restaurantId, itemKey, nextChecked);
      await loadReport();
    } catch {
      // ignore
    }
  };

  const handleDownloadCsv = async () => {
    if (!restaurantId) return;
    try {
      const blob = await downloadActionPlanCsvApi(restaurantId);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `action-plan-${restaurantId}.csv`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (err) {
      setErrorMsg(err.message || 'Unable to download action plan CSV.');
    }
  };

  const handleAskHealth = async (rawQ) => {
    const q = (rawQ ?? qaInput).trim();
    if (!q || !restaurantId || qaLoading) return;
    setQaInput(q);
    setQaLoading(true);
    setQaError('');
    try {
      const history = qaTurns.map((t) => ({ question: t.question }));
      const res = await askHealthAdvisorQaApi({ restaurantId, question: q, history });
      setQaTurns((prev) => [...prev, res]);
    } catch (err) {
      setQaError(err.message || 'Unable to answer Business Health question.');
    } finally {
      setQaLoading(false);
    }
  };

  const tasks = report?.tasks || [];
  const filteredTasks = useMemo(() => {
    return tasks.filter((t) => {
      if (statusFilter !== 'All' && t.status !== statusFilter) return false;
      if (personFilter !== 'All' && t.assigned_to !== personFilter) return false;
      if (dueFilter && t.due_date !== dueFilter) return false;
      return true;
    });
  }, [tasks, statusFilter, personFilter, dueFilter]);

  const doneCount = tasks.filter((t) => t.status === 'Done').length;
  const progressPct = tasks.length ? Math.round((doneCount / tasks.length) * 100) : 0;
  const assigneesInTasks = Array.from(new Set([...ASSIGNEE_OPTIONS, ...tasks.map((t) => t.assigned_to)]));

  const score = report?.health_score ?? 0;
  const scoreTone = score >= 75 ? 'positive' : score >= 50 ? 'neutral' : 'negative';
  const scoreRiskLabel = score >= 75 ? 'Low Risk' : score >= 50 ? 'Medium Risk' : 'High Risk';
  const scoreColorCls =
    score >= 75
      ? 'dark:text-[var(--sentiment-positive)]'
      : score >= 50
      ? 'dark:text-[var(--sentiment-neutral)]'
      : 'dark:text-[var(--sentiment-negative)]';

  return (
    <div className="bh-dark-scope flex flex-col gap-6 pb-[90px]">
      {/* Header + Business Health Score */}
      <Card as="section" className="flex flex-col gap-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex flex-col gap-1">
            <div className="flex items-center gap-2">
              <Icon name="health_and_safety" size={22} className="text-[var(--accent-primary)]" />
              <h2 className="font-headline text-headline-md text-[var(--text-primary)]">
                Business Health Advisor
              </h2>
            </div>
            <p className="font-body text-body-md text-[var(--text-secondary)]">
              Failure risks, transparent assumptions, outsider competitor view, and action plan for{' '}
              <strong className="text-[var(--text-primary)]">{report?.restaurant_name || restaurantName}</strong>.
            </p>
          </div>

          <div className="flex items-center gap-3 p-3 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
            <div>
              <span className="font-label text-xs text-[var(--text-secondary)] block">
                Business Health Score
              </span>
              <span className={`font-headline text-2xl font-bold text-[var(--text-primary)] tabular-nums ${scoreColorCls}`}>
                {score} / 100
              </span>
            </div>
            <Badge tone={scoreTone}>
              {scoreRiskLabel}
            </Badge>
          </div>
        </div>

        {report && (
          <div className="flex flex-col gap-1.5 pt-3 border-t border-[var(--border-subtle)]">
            <p className="font-body text-body-sm text-[var(--text-primary)]">{report.risk_summary}</p>
            <p className="font-mono text-xs text-[var(--text-secondary)]">{report.score_explanation}</p>
          </div>
        )}

        {/* 5 Tabs */}
        <div className="flex flex-wrap gap-2 pt-2">
          {TABS.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl font-label text-label-sm transition-colors ${
                  active
                    ? 'bg-[var(--accent-primary)] text-white'
                    : 'bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-primary)] hover:border-[var(--accent-primary)]'
                }`}
              >
                <Icon name={tab.icon} size={16} />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </Card>

      {errorMsg && (
        <div role="alert" className="p-3 rounded-xl bg-[var(--sentiment-negative-bg)] text-[var(--sentiment-negative)] text-body-sm">
          {errorMsg}
        </div>
      )}
      {noticeMsg && (
        <div className="p-3 rounded-xl bg-[var(--accent-tint)] border border-[var(--accent-border)] text-[var(--accent-primary)] text-body-sm">
          {noticeMsg}
        </div>
      )}

      {loading && !report ? (
        <div className="flex flex-col gap-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-24 animate-pulse rounded-2xl bg-[var(--border-subtle)]/50" />
          ))}
        </div>
      ) : (
        <>
          {/* TAB 1: RISKS */}
          {activeTab === 'risks' && (
            <div className="flex flex-col gap-4">
              {(report?.risks || []).map((r) => (
                <Card key={r.key} className="flex flex-col gap-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-headline text-title-lg text-[var(--text-primary)]">
                        {r.name}
                      </h3>
                      <Badge tone={RISK_TONE[r.risk_level] || 'muted'}>
                        {['High', 'Medium', 'Low'].includes(r.risk_level) ? `${r.risk_level} Risk` : r.risk_level}
                      </Badge>
                      {r.review_needed && <Badge tone="neutral">Review needed</Badge>}
                      {!r.limited_evidence && (
                        <Badge tone="muted">
                          {r.trend === 'rising' ? '↑ Rising' : r.trend === 'falling' ? '↓ Falling' : '→ Steady'}
                        </Badge>
                      )}
                    </div>
                    {r.review_ids?.length > 0 && (
                      <Button
                        variant="secondary"
                        size="sm"
                        icon="rate_review"
                        onClick={() => onViewHealthReviews?.({ reviewIds: r.review_ids })}
                      >
                        View reviews
                      </Button>
                    )}
                  </div>

                  <span className="font-mono text-xs text-[var(--text-secondary)]">
                    {r.limited_evidence
                      ? `Only ${r.total_topic_mentions} mention(s) found — under 3 mentions, so no risk level assigned.`
                      : `${r.affected_count} negative review(s) out of ${r.total_topic_mentions} topic mentions`}
                  </span>

                  {r.quotes?.length > 0 && (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                      {r.quotes.map((q) => (
                        <div
                          key={q.review_code}
                          className="p-2.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-xs text-[var(--text-secondary)]"
                        >
                          <span className="font-mono text-[var(--accent-primary)] mr-1.5">
                            [{q.review_code} · {q.rating}★]
                          </span>
                          &ldquo;{q.quote}&rdquo;
                        </div>
                      ))}
                    </div>
                  )}
                </Card>
              ))}
            </div>
          )}

          {/* TAB 2: ASSUMPTIONS */}
          {activeTab === 'assumptions' && (
            <div className="flex flex-col gap-6">
              {/* Collapsible Explainer Panel */}
              <Card className="flex flex-col gap-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Icon name="info" size={18} className="text-[var(--accent-primary)]" />
                    <span className="font-headline text-title-md text-[var(--text-primary)]">
                      About the Assumptions Register
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={toggleExplainer}
                    className="inline-flex items-center gap-1 font-label text-xs text-[var(--accent-primary)] hover:underline"
                  >
                    <span>{explainerOpen ? 'Hide guide' : 'Show guide'}</span>
                    <Icon name={explainerOpen ? 'expand_less' : 'expand_more'} size={16} />
                  </button>
                </div>

                {report?.assumptions_meta && (
                  <p className="font-mono text-xs text-[var(--text-secondary)]">
                    {report.assumptions_meta.total_assumptions} assumptions:{' '}
                    {report.assumptions_meta.confirmed_count} confirmed by data,{' '}
                    {report.assumptions_meta.unverified_count} unverified,{' '}
                    {report.assumptions_meta.wrong_count} marked wrong by you.
                  </p>
                )}

                {explainerOpen && (
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-2 border-t border-[var(--border-subtle)] text-xs">
                    <div className="p-3 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] flex flex-col gap-1">
                      <span className="font-label font-semibold text-[var(--accent-primary)]">
                        What is this?
                      </span>
                      <p className="text-[var(--text-secondary)]">
                        Assumptions are the things this advice takes for granted. Check each one so you can trust the recommendations.
                      </p>
                    </div>
                    <div className="p-3 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] flex flex-col gap-1">
                      <span className="font-label font-semibold text-[var(--accent-primary)]">
                        Where does the data come from?
                      </span>
                      <p className="text-[var(--text-secondary)]">
                        {report?.assumptions_meta?.sources
                          ? `${report.assumptions_meta.sources.reviews_count} reviews, ${report.assumptions_meta.sources.competitors_count} competitors, ${report.assumptions_meta.sources.sales_records_count} sales records, ${report.assumptions_meta.sources.offers_count} offers, last review dated ${report.assumptions_meta.sources.latest_review_date}.`
                          : 'Computed live from your reviews, competitors, and offers.'}
                      </p>
                    </div>
                    <div className="p-3 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] flex flex-col gap-1">
                      <span className="font-label font-semibold text-[var(--accent-primary)]">
                        Why does it matter?
                      </span>
                      <p className="text-[var(--text-secondary)]">
                        If an assumption is wrong, advice built on it may be wrong. Mark it Wrong and the related advice is flagged &lsquo;Review needed&rsquo;.
                      </p>
                    </div>
                  </div>
                )}
              </Card>

              <Card className="flex flex-col gap-4">
                <h3 className="font-headline text-title-lg text-[var(--text-primary)]">
                  Assumptions Register
                </h3>
                <div className="flex flex-col gap-3">
                  {(report?.assumptions || []).map((a) => (
                    <div
                      key={a.assumption_key}
                      className="p-4 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] flex flex-col gap-2.5"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="flex flex-col gap-1">
                          <div className="flex flex-wrap items-center gap-2">
                            {a.category && <Badge tone="muted">{a.category}</Badge>}
                            <span className="font-body text-body-md text-[var(--text-primary)]">
                              {a.statement}
                            </span>
                          </div>
                          {a.evidence_detail && (
                            <span className="font-mono text-xs text-[var(--text-secondary)]">
                              {a.evidence_detail} · Linked: {a.linked_risk}
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge tone={a.data_status === 'Confirmed by data' ? 'positive' : 'muted'}>
                            {a.data_status}
                          </Badge>
                          {a.owner_verdict !== 'Unreviewed' && (
                            <Badge tone={a.owner_verdict === 'Wrong' ? 'negative' : 'positive'}>
                              Owner: {a.owner_verdict}
                            </Badge>
                          )}
                          {a.review_needed && <Badge tone="neutral">Review needed</Badge>}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="text"
                          value={assumpNotes[a.assumption_key] ?? ''}
                          onChange={(e) =>
                            setAssumpNotes((prev) => ({ ...prev, [a.assumption_key]: e.target.value }))
                          }
                          placeholder="Add owner note..."
                          aria-label={`Note for ${a.assumption_key}`}
                          className="flex-1 min-w-[200px] px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] text-xs text-[var(--text-primary)]"
                        />
                        <Button
                          variant="secondary"
                          size="sm"
                          icon="auto_awesome"
                          disabled={explainingKey === a.assumption_key}
                          onClick={() => handleExplainAssumption(a.assumption_key)}
                        >
                          {explainingKey === a.assumption_key ? 'Explaining...' : 'Explain with AI'}
                        </Button>
                        <Button variant="secondary" size="sm" onClick={() => handleVerdict(a, 'Correct')}>
                          Correct
                        </Button>
                        <Button variant="secondary" size="sm" onClick={() => handleVerdict(a, 'Wrong')}>
                          Wrong
                        </Button>
                      </div>

                      {explainErrors[a.assumption_key] && (
                        <p role="alert" className="text-xs text-[var(--sentiment-negative)]">
                          {explainErrors[a.assumption_key]}
                        </p>
                      )}

                      {assumpExplanations[a.assumption_key] && (() => {
                        const exp = assumpExplanations[a.assumption_key];
                        return (
                          <div className="p-3 rounded-xl bg-[var(--accent-tint)] border border-[var(--accent-border)] flex flex-col gap-1.5 text-xs text-[var(--text-primary)]">
                            <p><strong>1. What this assumption means:</strong> {exp.what_it_means}</p>
                            <p><strong>2. What my data shows:</strong> {exp.what_data_shows}</p>
                            <p>
                              <strong>3. Suggested verdict:</strong> {exp.suggested_verdict} — {exp.verdict_reason}
                            </p>
                            <p><strong>4. Suggested owner note:</strong> &ldquo;{exp.suggested_note}&rdquo;</p>
                            <p><strong>5. One action you can take:</strong> {exp.one_action}</p>
                            <div className="pt-1">
                              <Button
                                variant="primary"
                                size="sm"
                                onClick={() =>
                                  setAssumpNotes((prev) => ({
                                    ...prev,
                                    [a.assumption_key]: exp.suggested_note,
                                  }))
                                }
                              >
                                Use this note
                              </Button>
                            </div>
                          </div>
                        );
                      })()}
                    </div>
                  ))}
                </div>
              </Card>

              <Card className="flex flex-col gap-3">
                <h3 className="font-headline text-title-lg text-[var(--text-primary)]">
                  Data Gaps
                </h3>
                {(report?.data_gaps || []).map((g, i) => (
                  <div
                    key={i}
                    className="p-3 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] flex flex-col gap-1"
                  >
                    <span className="font-label text-label-md text-[var(--text-primary)]">{g.gap}</span>
                    <span className="font-body text-xs text-[var(--text-secondary)]">
                      How to fill: {g.how_to_fill}
                    </span>
                  </div>
                ))}
              </Card>
            </div>
          )}

          {/* TAB 3: OUTSIDER VIEW */}
          {activeTab === 'outsider' && (
            <Card className="flex flex-col gap-4">
              <div className="p-3 rounded-xl bg-[var(--accent-tint)] border border-[var(--accent-border)] text-xs font-label text-[var(--accent-primary)]">
                {report?.outsider_view?.disclaimer}
              </div>
              <h3 className="font-headline text-title-lg text-[var(--text-primary)]">
                How a neutral outsider sees your restaurant
              </h3>
              <p className="font-body text-body-md text-[var(--text-primary)]">
                {report?.outsider_view?.summary}
              </p>

              {report?.outsider_view?.has_competitor_data && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="p-4 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] flex flex-col gap-2">
                    <h4 className="font-headline text-title-md text-[var(--text-primary)]">
                      {(report.outsider_view.competitor_leads || []).length > 0
                        ? 'What competitors do better'
                        : 'Where you can still improve'}
                    </h4>
                    {(report.outsider_view.competitor_leads || []).length > 0 ? (
                      <ul className="list-disc pl-4 text-xs text-[var(--text-secondary)] flex flex-col gap-1.5">
                        {report.outsider_view.competitor_leads.map((item, idx) => (
                          <li key={idx}>
                            <strong className="text-[var(--text-primary)]">{item.area}</strong> —{' '}
                            <strong className="text-[var(--text-primary)]">{item.competitor_name}</strong>:{' '}
                            {item.competitor_score} ({item.competitor_reviews} reviews) vs yours:{' '}
                            {item.your_score} ({item.your_reviews} reviews)
                          </li>
                        ))}
                      </ul>
                    ) : (report.outsider_view.where_you_can_improve || []).length > 0 ? (
                      <ul className="list-disc pl-4 text-xs text-[var(--text-secondary)] flex flex-col gap-1.5">
                        {report.outsider_view.where_you_can_improve.map((item, idx) => (
                          <li key={idx}>
                            <strong className="text-[var(--text-primary)]">{item.area}</strong> ({item.your_score}{' '}
                            across {item.your_reviews} reviews): {item.suggestion}
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-xs text-[var(--text-secondary)]">No clear competitor lead detected.</p>
                    )}
                  </div>

                  <div className="p-4 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] flex flex-col gap-2">
                    <h4 className="font-headline text-title-md text-[var(--text-primary)]">
                      What you do better
                    </h4>
                    {(report.outsider_view.what_you_do_better || []).length === 0 ? (
                      <p className="text-xs text-[var(--text-secondary)]">No clear lead detected yet.</p>
                    ) : (
                      <ul className="list-disc pl-4 text-xs text-[var(--text-secondary)] flex flex-col gap-1">
                        {report.outsider_view.what_you_do_better.map((item, idx) => (
                          <li key={idx}>{item}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              )}
            </Card>
          )}

          {/* TAB 4: SUGGESTIONS */}
          {activeTab === 'suggestions' && (
            <div className="flex flex-col gap-4">
              {(report?.suggestions || []).map((s) => (
                <Card key={s.id} className="flex flex-col gap-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone={s.tier === 'Fix first' ? 'negative' : s.tier === 'Fix next' ? 'neutral' : 'positive'}>
                        {s.tier}
                      </Badge>
                      <span className="font-headline text-title-md text-[var(--text-primary)]">
                        {s.linked_risk}
                      </span>
                      {s.quick_win && <Badge tone="primary">Quick win</Badge>}
                      {s.review_needed && <Badge tone="neutral">Review needed</Badge>}
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge tone="muted">Effort: {s.effort}</Badge>
                      <Badge tone="muted">Impact: {s.impact}</Badge>
                    </div>
                  </div>
                  <p className="font-body text-body-md text-[var(--text-primary)]">{s.title}</p>
                  <p className="font-body text-xs text-[var(--text-secondary)]">{s.expected_benefit}</p>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button variant="primary" size="sm" icon="add_task" onClick={() => handleAddToActionPlan(s)}>
                      Add to action plan
                    </Button>
                    {s.feature_link && (
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => onNavigateFeature?.(s.feature_link)}
                      >
                        Open {s.feature_link}
                      </Button>
                    )}
                  </div>
                </Card>
              ))}
            </div>
          )}

          {/* TAB 5: ACTION PLAN (EXECUTOR) */}
          {activeTab === 'plan' && (
            <div className="flex flex-col gap-6">
              <Card className="flex flex-col gap-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="font-headline text-title-lg text-[var(--text-primary)]">
                      Action Plan ({doneCount}/{tasks.length} done · {progressPct}%)
                    </h3>
                    <div className="w-64 h-2 rounded-full bg-[var(--bg-track)] overflow-hidden mt-1.5">
                      <div
                        className="h-2 bg-[var(--accent-primary)] transition-all"
                        style={{ width: `${progressPct}%` }}
                      />
                    </div>
                  </div>
                  <Button variant="secondary" size="sm" icon="download" onClick={handleDownloadCsv}>
                    Download action plan
                  </Button>
                </div>

                {/* Add task form */}
                <form
                  onSubmit={handleCreateCustomTask}
                  className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2 p-3 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
                >
                  <input
                    type="text"
                    value={newTaskTitle}
                    onChange={(e) => setNewTaskTitle(e.target.value)}
                    placeholder="New action task title..."
                    aria-label="New action task title"
                    className="lg:col-span-2 px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-xs text-[var(--text-primary)]"
                  />
                  <select
                    aria-label="Assign to role"
                    value={newTaskAssignee}
                    onChange={(e) => setNewTaskAssignee(e.target.value)}
                    className="px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-xs text-[var(--text-primary)]"
                  >
                    {ASSIGNEE_OPTIONS.map((p) => (
                      <option key={p} value={p}>{p}</option>
                    ))}
                  </select>
                  <input
                    type="date"
                    aria-label="Task due date"
                    value={newTaskDue}
                    onChange={(e) => setNewTaskDue(e.target.value)}
                    className="px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-xs text-[var(--text-primary)]"
                  />
                  <Button type="submit" variant="primary" size="sm">
                    Add Task
                  </Button>
                </form>

                {/* Filters */}
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label="Filter tasks by status"
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value)}
                    className="px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-xs text-[var(--text-primary)]"
                  >
                    <option value="All">Status: All</option>
                    {TASK_STATUSES.map((st) => (
                      <option key={st} value={st}>{st}</option>
                    ))}
                  </select>
                  <select
                    aria-label="Filter tasks by person"
                    value={personFilter}
                    onChange={(e) => setPersonFilter(e.target.value)}
                    className="px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-xs text-[var(--text-primary)]"
                  >
                    <option value="All">Assigned: All</option>
                    {assigneesInTasks.map((p) => (
                      <option key={p} value={p}>{p}</option>
                    ))}
                  </select>
                  <input
                    type="date"
                    aria-label="Filter tasks by due date"
                    value={dueFilter}
                    onChange={(e) => setDueFilter(e.target.value)}
                    className="px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-xs text-[var(--text-primary)]"
                  />
                </div>

                {/* Task list */}
                {filteredTasks.length === 0 ? (
                  <p className="text-xs text-[var(--text-secondary)]">
                    No tasks match the current filters. Add one above or from Suggestions.
                  </p>
                ) : (
                  <div className="flex flex-col gap-2.5">
                    {filteredTasks.map((t) => (
                      <div
                        key={t.id}
                        className="p-3.5 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] flex flex-col gap-2"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-label text-label-md text-[var(--text-primary)]">
                              {t.title}
                            </span>
                            {t.linked_risk && <Badge tone="muted">{t.linked_risk}</Badge>}
                            {t.is_overdue && <Badge tone="negative">Overdue</Badge>}
                            <Badge tone={t.priority === 'High' ? 'negative' : t.priority === 'Medium' ? 'neutral' : 'positive'}>
                              {t.priority}
                            </Badge>
                          </div>
                          <div className="flex items-center gap-2">
                            <select
                              aria-label={`Status for ${t.title}`}
                              value={t.status}
                              onChange={(e) => handleTaskStatus(t.id, e.target.value)}
                              className="px-2.5 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] text-xs text-[var(--text-primary)]"
                            >
                              {TASK_STATUSES.map((st) => (
                                <option key={st} value={st}>{st}</option>
                              ))}
                            </select>
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => setConfirmRemoveTask(t)}
                            >
                              Remove
                            </Button>
                          </div>
                        </div>
                        <span className="font-mono text-[11px] text-[var(--text-secondary)]">
                          Assigned: {t.assigned_to} {t.due_date ? `· Due: ${t.due_date}` : ''}
                        </span>
                        {t.before_after && (
                          <div className="p-2.5 rounded-lg bg-[var(--accent-tint)] border border-[var(--accent-border)] text-xs text-[var(--text-primary)]">
                            {t.before_after.summary}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </Card>

              {/* Weekly Checklist */}
              <Card className="flex flex-col gap-3">
                <h3 className="font-headline text-title-md text-[var(--text-primary)]">
                  Weekly Operations Checklist
                </h3>
                {(report?.checklist || []).map((c) => (
                  <label key={c.item_key} className="flex items-center gap-2.5 text-sm text-[var(--text-primary)] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={c.is_checked}
                      onChange={(e) => handleChecklistToggle(c.item_key, e.target.checked)}
                      className="rounded border-[var(--border-subtle)]"
                    />
                    <span>{c.label}</span>
                  </label>
                ))}
              </Card>
            </div>
          )}
        </>
      )}

      {/* Business Health Q&A Box */}
      <Card as="section" className="flex flex-col gap-4">
        <div className="flex items-center gap-2">
          <Icon name="auto_awesome" size={20} className="text-[var(--accent-primary)]" />
          <h3 className="font-headline text-title-lg text-[var(--text-primary)]">
            Ask the Business Health Advisor
          </h3>
        </div>

        <div className="flex flex-wrap gap-2">
          {HEALTH_PROMPTS.map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => handleAskHealth(p)}
              className="px-3 py-1.5 rounded-full bg-[var(--bg-elevated)] border border-[var(--border-subtle)] hover:border-[var(--accent-primary)] font-label text-xs text-[var(--text-primary)]"
            >
              {p}
            </button>
          ))}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleAskHealth();
          }}
          className="flex flex-col sm:flex-row gap-2"
        >
          <input
            type="text"
            value={qaInput}
            onChange={(e) => setQaInput(e.target.value)}
            placeholder="Ask about failure risks, assumptions, competitors, or your action plan..."
            aria-label="Ask Business Health Advisor"
            className="flex-1 px-3.5 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-body-md text-[var(--text-primary)]"
          />
          <Button type="submit" variant="primary" disabled={qaLoading || !qaInput.trim()}>
            {qaLoading ? 'Analyzing...' : 'Ask'}
          </Button>
        </form>

        {qaError && (
          <div role="alert" className="p-3 rounded-xl bg-[var(--sentiment-negative-bg)] text-[var(--sentiment-negative)] text-body-sm">
            {qaError}
          </div>
        )}

        {qaTurns.map((t, idx) => (
          <div
            key={`${t.question}-${idx}`}
            className="p-4 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] flex flex-col gap-3"
          >
            <span className="font-headline text-title-md text-[var(--text-primary)]">{t.question}</span>
            {t.not_enough_data && (
              <Badge tone="neutral">{t.not_enough_data_note}</Badge>
            )}
            <p className="font-body text-body-md text-[var(--text-primary)]">{t.direct_answer}</p>

            {t.customer_evidence?.length > 0 && (
              <div className="flex flex-col gap-1">
                <span className="font-label text-xs uppercase text-[var(--text-secondary)]">
                  Customer evidence
                </span>
                {t.customer_evidence.map((ev) => (
                  <p key={ev.review_code} className="text-xs text-[var(--text-secondary)]">
                    <span className="font-mono text-[var(--accent-primary)] mr-1">[{ev.review_code}]</span>
                    &ldquo;{ev.quote}&rdquo;
                  </p>
                ))}
              </div>
            )}

            {t.competitor_data && (
              <div className="text-xs text-[var(--text-secondary)]">
                <strong className="text-[var(--text-primary)]">Competitor data:</strong> {t.competitor_data}
              </div>
            )}

            {t.assumptions?.length > 0 && (
              <div className="text-xs text-[var(--text-secondary)]">
                <strong className="text-[var(--text-primary)]">AI assumption:</strong> {t.assumptions.join(' · ')}
              </div>
            )}

            {t.ai_suggestions?.length > 0 && (
              <div className="p-2.5 rounded-lg bg-[var(--accent-tint)] border border-[var(--accent-border)] text-xs text-[var(--text-primary)]">
                <strong>AI suggestion:</strong> {t.ai_suggestions.join(' · ')}
              </div>
            )}

            <div className="flex flex-wrap gap-2">
              {t.action_suggestion && (
                <Button
                  variant="primary"
                  size="sm"
                  icon="add_task"
                  onClick={() =>
                    handleAddToActionPlan({
                      title: t.action_suggestion.title,
                      linked_risk: t.action_suggestion.linked_risk,
                      priority: t.action_suggestion.priority,
                      review_ids: t.review_ids || [],
                    })
                  }
                >
                  Add to action plan
                </Button>
              )}
              {t.review_ids?.length > 0 && (
                <Button
                  variant="secondary"
                  size="sm"
                  icon="rate_review"
                  onClick={() => onViewHealthReviews?.({ reviewIds: t.review_ids })}
                >
                  View reviews
                </Button>
              )}
            </div>
          </div>
        ))}
      </Card>
      {/* Confirm Remove Task Modal */}
      {confirmRemoveTask && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50"
          role="dialog"
          aria-modal="true"
          aria-label="Remove task confirmation"
        >
          <div className="w-full max-w-sm ri-card p-5 flex flex-col gap-4">
            <h3 className="font-headline text-title-md text-[var(--text-primary)]">
              Remove this task?
            </h3>
            <p className="font-body text-xs text-[var(--text-secondary)]">
              {confirmRemoveTask.title}
            </p>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" size="sm" onClick={() => setConfirmRemoveTask(null)}>
                Cancel
              </Button>
              <Button
                variant="primary"
                size="sm"
                onClick={() => handleDeleteTask(confirmRemoveTask.id)}
              >
                Remove
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
