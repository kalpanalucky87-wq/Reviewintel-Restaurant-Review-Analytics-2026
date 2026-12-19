import React, { useCallback, useEffect, useState } from 'react';
import { ASPECT_OPTIONS } from '../data/mockData';
import { Card } from '../components/Card';
import { Badge, SentimentBadge } from '../components/Badge';
import { Button } from '../components/Button';
import { Icon } from '../components/Icon';
import {
  downloadReportFileApi,
  fetchCustomerFeedbackApi,
  fetchReportDetailApi,
  fetchReportHistoryApi,
  fetchReportSchedulesApi,
  generateBusinessReportApi,
  getStoredToken,
  runDueSchedulesApi,
  submitCustomerFeedbackApi,
  updateReportScheduleApi,
} from '../api/client';

const REPORT_TYPES = [
  { id: 'daily', label: 'Daily' },
  { id: 'weekly', label: 'Weekly' },
  { id: 'monthly', label: 'Monthly' },
  { id: 'custom', label: 'Custom Range' },
];

function formatDelta(val, suffix = '') {
  if (val === 0) return `0${suffix}`;
  return `${val > 0 ? '+' : ''}${val}${suffix}`;
}

function DeltaBadge({ value, suffix = '' }) {
  const tone = value > 0 ? 'positive' : value < 0 ? 'negative' : 'neutral';
  return <Badge tone={tone}>{formatDelta(value, suffix)} vs prev</Badge>;
}

export function ReportsPage({
  restaurantId,
  restaurantName = 'Selected Restaurant',
  onFeedbackSubmitted,
  onNavigateExplorer,
}) {
  const todayIso = new Date().toISOString().slice(0, 10);
  const [reportType, setReportType] = useState('monthly');
  const [startDate, setStartDate] = useState('2026-01-01');
  const [endDate, setEndDate] = useState(todayIso);

  const [report, setReport] = useState(null);
  const [history, setHistory] = useState([]);
  const [schedules, setSchedules] = useState([]);
  const [feedbackList, setFeedbackList] = useState([]);

  const [loading, setLoading] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [exporting, setExporting] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  // Customer feedback form state
  const [fbName, setFbName] = useState('');
  const [fbRating, setFbRating] = useState('5.0');
  const [fbCategory, setFbCategory] = useState(ASPECT_OPTIONS[0]);
  const [fbComment, setFbComment] = useState('');
  const [fbSaving, setFbSaving] = useState(false);
  const [fbNotice, setFbNotice] = useState('');
  const [fbError, setFbError] = useState('');

  const loadWorkspaceData = useCallback(async () => {
    if (!getStoredToken() || !restaurantId) return;
    setLoading(true);
    setErrorMsg('');
    try {
      const [histRows, schedRows, fbRows] = await Promise.all([
        fetchReportHistoryApi(restaurantId),
        fetchReportSchedulesApi(restaurantId),
        fetchCustomerFeedbackApi(restaurantId),
      ]);
      setHistory(histRows || []);
      setSchedules(schedRows || []);
      setFeedbackList(fbRows || []);

      if (histRows && histRows.length > 0) {
        const latest = await fetchReportDetailApi(histRows[0].id);
        setReport(latest);
      } else {
        const initial = await generateBusinessReportApi({
          restaurantId,
          reportType: 'monthly',
        });
        setReport(initial);
        const updatedHist = await fetchReportHistoryApi(restaurantId);
        setHistory(updatedHist || []);
      }
    } catch (err) {
      setErrorMsg(err.message || 'Failed to load business reports.');
    } finally {
      setLoading(false);
    }
  }, [restaurantId]);

  useEffect(() => {
    loadWorkspaceData();
  }, [loadWorkspaceData]);

  const handleGenerateReport = async (e) => {
    e?.preventDefault();
    if (!restaurantId) return;
    if (reportType === 'custom' && (!startDate || !endDate || startDate > endDate)) {
      setErrorMsg('Please select a valid custom date range where Start Date is on or before End Date.');
      return;
    }
    setGenerating(true);
    setErrorMsg('');
    try {
      const generated = await generateBusinessReportApi({
        restaurantId,
        reportType,
        startDate: reportType === 'custom' ? startDate : '',
        endDate: reportType === 'custom' ? endDate : '',
      });
      setReport(generated);
      const updatedHist = await fetchReportHistoryApi(restaurantId);
      setHistory(updatedHist || []);
    } catch (err) {
      setErrorMsg(err.message || 'Unable to generate report.');
    } finally {
      setGenerating(false);
    }
  };

  const handleSelectHistory = async (reportId) => {
    setLoading(true);
    setErrorMsg('');
    try {
      const detail = await fetchReportDetailApi(reportId);
      setReport(detail);
    } catch (err) {
      setErrorMsg(err.message || 'Unable to load saved report.');
    } finally {
      setLoading(false);
    }
  };

  const handleExport = async (targetReportId, format) => {
    setExporting(`${targetReportId}-${format}`);
    setErrorMsg('');
    try {
      await downloadReportFileApi(targetReportId, format);
    } catch (err) {
      setErrorMsg(err.message || `Export failed for ${format}.`);
    } finally {
      setExporting('');
    }
  };

  const handleToggleSchedule = async (frequency, currentEnabled) => {
    try {
      const updated = await updateReportScheduleApi({
        restaurantId,
        frequency,
        enabled: !currentEnabled,
      });
      setSchedules((prev) =>
        prev.map((row) => (row.frequency === frequency ? updated : row))
      );
    } catch (err) {
      setErrorMsg(err.message || 'Unable to update schedule.');
    }
  };

  const handleRunSchedulesNow = async () => {
    setGenerating(true);
    setErrorMsg('');
    try {
      const res = await runDueSchedulesApi(restaurantId, true);
      const updatedHist = await fetchReportHistoryApi(restaurantId);
      setHistory(updatedHist || []);
      const schedRows = await fetchReportSchedulesApi(restaurantId);
      setSchedules(schedRows || []);
      if (res.generated_report_ids && res.generated_report_ids.length > 0) {
        const latest = await fetchReportDetailApi(res.generated_report_ids[0]);
        setReport(latest);
      }
    } catch (err) {
      setErrorMsg(err.message || 'Failed to run scheduled reports.');
    } finally {
      setGenerating(false);
    }
  };

  const handleFeedbackSubmit = async (e) => {
    e.preventDefault();
    setFbError('');
    setFbNotice('');
    if (fbComment.trim().length < 5) {
      setFbError('Please enter at least 5 characters for customer feedback.');
      return;
    }
    setFbSaving(true);
    try {
      const created = await submitCustomerFeedbackApi({
        restaurantId,
        customerName: fbName,
        rating: parseFloat(fbRating),
        commentText: fbComment,
        category: fbCategory,
      });
      setFbName('');
      setFbComment('');
      setFbRating('5.0');
      setFbNotice(
        `Saved feedback (${created.review_code || `#${created.id}`}) to PostgreSQL and synced to Reviews.`
      );
      const fbRows = await fetchCustomerFeedbackApi(restaurantId);
      setFeedbackList(fbRows || []);
      if (report?.id) {
        const refreshed = await fetchReportDetailApi(report.id);
        setReport(refreshed);
      }
      onFeedbackSubmitted?.();
    } catch (err) {
      setFbError(err.message || 'Unable to submit customer feedback.');
    } finally {
      setFbSaving(false);
    }
  };

  const comp = report?.comparison || {};
  const trend = report?.rating_trend || [];
  const aspectScores = report?.aspect_scores || [];

  return (
    <div className="flex flex-col gap-6">
      {/* Report Controls & Generator Bar */}
      <Card as="section" className="flex flex-col gap-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex flex-col gap-1">
            <div className="flex items-center gap-2">
              <Icon name="assessment" size={22} className="text-[var(--accent-primary)]" />
              <h2 className="font-headline text-headline-md text-[var(--text-primary)]">
                Automated Business Reports
              </h2>
            </div>
            <p className="font-body text-body-md text-[var(--text-secondary)]">
              Generate performance reports from real PostgreSQL review & feedback data for{' '}
              <strong className="text-[var(--text-primary)]">{report?.restaurant_name || restaurantName}</strong>{' '}
              and export as PDF or Excel.
            </p>
          </div>

          {report?.id && (
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                icon="picture_as_pdf"
                disabled={exporting === `${report.id}-pdf`}
                onClick={() => handleExport(report.id, 'pdf')}
              >
                {exporting === `${report.id}-pdf` ? 'Exporting PDF...' : 'Download PDF'}
              </Button>
              <Button
                variant="secondary"
                size="sm"
                icon="table_view"
                disabled={exporting === `${report.id}-excel`}
                onClick={() => handleExport(report.id, 'excel')}
              >
                {exporting === `${report.id}-excel` ? 'Exporting Excel...' : 'Download Excel (.xlsx)'}
              </Button>
            </div>
          )}
        </div>

        <form
          onSubmit={handleGenerateReport}
          className="pt-3 border-t border-[var(--border-subtle)] flex flex-wrap items-end gap-3"
        >
          <div className="flex flex-col gap-1">
            <span className="font-label text-label-sm text-[var(--text-secondary)]">Report Period</span>
            <div className="flex flex-wrap gap-1.5">
              {REPORT_TYPES.map((rt) => (
                <button
                  key={rt.id}
                  type="button"
                  onClick={() => setReportType(rt.id)}
                  className={`px-3 py-1.5 rounded-lg font-label text-label-sm transition-colors ${
                    reportType === rt.id
                      ? 'bg-[var(--accent-primary)] text-white'
                      : 'bg-[var(--accent-tint)] text-[var(--text-secondary)] border border-[var(--border-subtle)] hover:bg-[var(--bg-track)]'
                  }`}
                >
                  {rt.label}
                </button>
              ))}
            </div>
          </div>

          {reportType === 'custom' && (
            <>
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-sm text-[var(--text-secondary)]">Start Date</span>
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] font-body text-body-sm text-[var(--text-primary)]"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-sm text-[var(--text-secondary)]">End Date</span>
                <input
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] font-body text-body-sm text-[var(--text-primary)]"
                />
              </label>
            </>
          )}

          <Button
            type="submit"
            variant="primary"
            icon="analytics"
            disabled={generating || !restaurantId}
          >
            {generating ? 'Generating Report...' : 'Generate Report'}
          </Button>
        </form>
      </Card>

      {errorMsg && (
        <div
          role="alert"
          className="px-4 py-3 rounded-lg bg-red-50 border border-red-200 text-red-800 font-body text-body-sm"
        >
          {errorMsg}
        </div>
      )}

      {/* Active Report Preview */}
      {loading && !report ? (
        <Card>
          <p className="font-body text-body-md text-[var(--text-secondary)]">Loading business report...</p>
        </Card>
      ) : report && !report.has_data ? (
        <Card className="flex flex-col gap-2 bg-[var(--bg-elevated)]">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-headline text-title-lg text-[var(--text-primary)]">{report.title}</h3>
            <Badge tone="neutral">
              {report.start_date} to {report.end_date}
            </Badge>
          </div>
          <p className="font-body text-body-md text-[var(--text-secondary)]">
            {report.message || 'No review or feedback data available for the selected date range.'}
          </p>
        </Card>
      ) : report ? (
        <div className="flex flex-col gap-6">
          {/* Active Report Header + KPIs with Comparison */}
          <div className="flex flex-wrap items-center justify-between gap-2 px-1">
            <div>
              <h3 className="font-headline text-title-lg text-[var(--text-primary)]">{report.title}</h3>
              <span className="font-mono text-mono-sm text-[var(--text-secondary)]">
                Window: {report.start_date} to {report.end_date} · Compared vs{' '}
                {comp.prev_start_date} to {comp.prev_end_date}
              </span>
            </div>
            <Badge tone={report.is_scheduled ? 'violet' : 'muted'}>
              {report.is_scheduled ? 'Auto-Scheduled' : 'Manual Run'}
            </Badge>
          </div>

          <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
            <Card padding="p-4" className="flex flex-col gap-1.5">
              <span className="font-label text-label-sm text-[var(--text-secondary)]">Total Reviews</span>
              <span className="font-headline text-headline-md text-[var(--text-primary)] tabular-nums">
                {report.total_reviews.toLocaleString()}
              </span>
              <DeltaBadge value={comp.delta_reviews ?? 0} />
            </Card>

            <Card padding="p-4" className="flex flex-col gap-1.5">
              <span className="font-label text-label-sm text-[var(--text-secondary)]">Average Rating</span>
              <span className="font-headline text-headline-md text-[var(--text-primary)] tabular-nums">
                {Number(report.avg_rating).toFixed(1)} ★
              </span>
              <DeltaBadge value={comp.delta_rating ?? 0} />
            </Card>

            <Card padding="p-4" className="flex flex-col gap-1.5">
              <span className="font-label text-label-sm text-[var(--text-secondary)]">Positive Sentiment</span>
              <span className="font-headline text-headline-md text-positive tabular-nums">
                {report.positive_pct}%
              </span>
              <DeltaBadge value={comp.delta_positive_pct ?? 0} suffix=" pts" />
            </Card>

            <Card padding="p-4" className="flex flex-col gap-1.5">
              <span className="font-label text-label-sm text-[var(--text-secondary)]">Food & Service</span>
              <span className="font-headline text-title-lg text-[var(--text-primary)] tabular-nums">
                Food {Number(report.food_quality_score).toFixed(1)} · Service{' '}
                {Number(report.service_score).toFixed(1)}
              </span>
              <span className="font-mono text-mono-sm text-[var(--text-secondary)]">
                {report.food_quality_pct}% / {report.service_pct}% positive
              </span>
            </Card>

            <Card padding="p-4" className="flex flex-col gap-1.5">
              <span className="font-label text-label-sm text-[var(--text-secondary)]">Satisfaction Index</span>
              <span className="font-headline text-headline-md text-[var(--accent-primary)] tabular-nums">
                {report.customer_satisfaction_score}/100
              </span>
              <Badge
                tone={
                  report.customer_satisfaction_score >= 75
                    ? 'positive'
                    : report.customer_satisfaction_score >= 55
                    ? 'neutral'
                    : 'negative'
                }
              >
                {report.satisfaction_label}
              </Badge>
            </Card>
          </section>

          {/* Charts: Rating Trend + Sentiment Distribution + Aspect Scores */}
          <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Rating Trend Bar Chart */}
            <Card className="lg:col-span-6 flex flex-col gap-4">
              <div className="flex items-center justify-between">
                <h3 className="font-headline text-title-lg text-[var(--text-primary)]">Rating Trend</h3>
                <Badge tone="muted">{trend.length} period points</Badge>
              </div>
              {trend.length === 0 ? (
                <p className="font-body text-body-sm text-[var(--text-secondary)]">No trend points in range.</p>
              ) : (
                <div className="flex flex-col gap-2.5">
                  {trend.slice(-10).map((pt) => (
                    <div key={pt.label} className="flex items-center gap-3">
                      <span className="font-mono text-mono-sm w-24 text-[var(--text-secondary)] truncate">
                        {pt.label}
                      </span>
                      <div className="flex-1 h-3 rounded-full bg-[var(--bg-track)] overflow-hidden">
                        <div
                          className="h-3 rounded-full bg-[var(--accent-primary)]"
                          style={{ width: `${Math.min(100, (pt.avg_rating / 5) * 100)}%` }}
                        />
                      </div>
                      <span className="font-mono text-mono-sm w-24 text-right text-[var(--text-secondary)] tabular-nums">
                        {pt.avg_rating.toFixed(1)}★ ({pt.review_count})
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </Card>

            {/* Sentiment Distribution + Top Highlights */}
            <Card className="lg:col-span-6 flex flex-col gap-4">
              <h3 className="font-headline text-title-lg text-[var(--text-primary)]">
                Sentiment Distribution & Highlights
              </h3>
              <div className="w-full h-4 rounded-full overflow-hidden flex bg-stone-100">
                <div
                  className="bg-emerald-600 h-4"
                  style={{ width: `${report.positive_pct}%` }}
                  title={`Positive ${report.positive_pct}%`}
                />
                <div
                  className="bg-[var(--bg-hero-end)]0 h-4"
                  style={{ width: `${report.neutral_pct}%` }}
                  title={`Neutral ${report.neutral_pct}%`}
                />
                <div
                  className="bg-red-600 h-4"
                  style={{ width: `${report.negative_pct}%` }}
                  title={`Negative ${report.negative_pct}%`}
                />
              </div>

              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200">
                  <span className="font-label text-label-sm text-emerald-800 block">Positive</span>
                  <span className="font-headline text-title-md text-emerald-900 tabular-nums">
                    {report.positive_pct}% ({report.positive_count})
                  </span>
                </div>
                <div className="p-2.5 rounded-lg bg-[var(--bg-hero-end)] border border-amber-200">
                  <span className="font-label text-label-sm text-amber-800 block">Neutral</span>
                  <span className="font-headline text-title-md text-amber-900 tabular-nums">
                    {report.neutral_pct}% ({report.neutral_count})
                  </span>
                </div>
                <div className="p-2.5 rounded-lg bg-red-50 border border-red-200">
                  <span className="font-label text-label-sm text-red-800 block">Negative</span>
                  <span className="font-headline text-title-md text-red-900 tabular-nums">
                    {report.negative_pct}% ({report.negative_count})
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div>
                  <span className="font-label text-label-sm text-emerald-700 block mb-1">
                    Most Appreciated
                  </span>
                  {(report.appreciated_aspects || []).length === 0 ? (
                    <span className="font-body text-body-sm text-[var(--text-secondary)]">None in range</span>
                  ) : (
                    <ul className="flex flex-col gap-1 font-body text-body-sm text-[var(--text-secondary)]">
                      {report.appreciated_aspects.map((a) => (
                        <li key={a.name}>
                          {a.name}: <strong>{a.pct}%</strong> ({a.count})
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                <div>
                  <span className="font-label text-label-sm text-red-700 block mb-1">
                    Most Common Complaints
                  </span>
                  {(report.complained_aspects || []).length === 0 ? (
                    <span className="font-body text-body-sm text-[var(--text-secondary)]">None in range</span>
                  ) : (
                    <ul className="flex flex-col gap-1 font-body text-body-sm text-[var(--text-secondary)]">
                      {report.complained_aspects.map((c) => (
                        <li key={c.name}>
                          {c.name}: <strong>{c.pct}%</strong> ({c.count})
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            </Card>
          </section>

          {/* Aspect Scores Table + AI Recommendations */}
          <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <Card className="lg:col-span-7 flex flex-col gap-3">
              <h3 className="font-headline text-title-lg text-[var(--text-primary)]">
                Aspect Scores Summary Table
              </h3>
              {aspectScores.length === 0 ? (
                <p className="font-body text-body-sm text-[var(--text-secondary)]">No aspect mentions found.</p>
              ) : (
                <div className="overflow-x-auto border border-[var(--border-subtle)] rounded-lg">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-[var(--bg-hero-end)] border-b border-[var(--border-subtle)]">
                        <th className="px-3 py-2 font-label text-label-sm text-[var(--text-secondary)]">Aspect</th>
                        <th className="px-3 py-2 font-label text-label-sm text-[var(--text-secondary)]">Mentions</th>
                        <th className="px-3 py-2 font-label text-label-sm text-[var(--text-secondary)]">Avg ★</th>
                        <th className="px-3 py-2 font-label text-label-sm text-[var(--text-secondary)]">Positive</th>
                        <th className="px-3 py-2 font-label text-label-sm text-[var(--text-secondary)]">Negative</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-subtle)]">
                      {aspectScores.map((asp) => (
                        <tr key={asp.name}>
                          <td className="px-3 py-2 font-body text-body-sm text-[var(--text-primary)]">
                            {asp.name}
                          </td>
                          <td className="px-3 py-2 font-mono text-mono-sm text-[var(--text-secondary)] tabular-nums">
                            {asp.total}
                          </td>
                          <td className="px-3 py-2 font-mono text-mono-sm text-[var(--text-secondary)] tabular-nums">
                            {asp.avg_rating.toFixed(2)}
                          </td>
                          <td className="px-3 py-2 font-mono text-mono-sm text-emerald-700 tabular-nums">
                            {asp.positive_pct}%
                          </td>
                          <td className="px-3 py-2 font-mono text-mono-sm text-red-700 tabular-nums">
                            {asp.negative_pct}%
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>

            <Card className="lg:col-span-5 flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <h3 className="font-headline text-title-lg text-[var(--text-primary)]">
                  AI Recommendations
                </h3>
                <Badge tone="violet">Evidence-Based</Badge>
              </div>
              <ul className="list-disc pl-5 flex flex-col gap-2 font-body text-body-sm text-[var(--text-secondary)]">
                {(report.recommendations || []).map((rec, idx) => (
                  <li key={idx}>{rec}</li>
                ))}
              </ul>
            </Card>
          </section>
        </div>
      ) : null}

      {/* Customer Feedback Submission & Sync Section */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <Card className="lg:col-span-5 flex flex-col gap-3">
          <h3 className="font-headline text-title-lg text-[var(--text-primary)]">
            Submit Customer Feedback
          </h3>
          <p className="font-body text-body-sm text-[var(--text-secondary)]">
            Saves directly to PostgreSQL, updates the Reviews comments section immediately, and
            exports to the Excel &ldquo;Customer Feedback&rdquo; sheet.
          </p>

          {fbError && (
            <div className="p-2.5 rounded bg-red-50 border border-red-200 text-red-800 font-body text-body-sm">
              {fbError}
            </div>
          )}
          {fbNotice && (
            <div className="p-2.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-800 font-body text-body-sm flex items-center justify-between gap-2">
              <span>{fbNotice}</span>
              {onNavigateExplorer && (
                <button
                  type="button"
                  onClick={onNavigateExplorer}
                  className="font-label text-label-sm underline shrink-0"
                >
                  View in Reviews
                </button>
              )}
            </div>
          )}

          <form onSubmit={handleFeedbackSubmit} className="flex flex-col gap-3">
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-sm text-[var(--text-secondary)]">
                Customer Name (optional)
              </span>
              <input
                type="text"
                maxLength={100}
                value={fbName}
                onChange={(e) => setFbName(e.target.value)}
                placeholder="e.g. Karthik Rao"
                className="px-3 py-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] font-body text-body-sm"
              />
            </label>

            <div className="grid grid-cols-2 gap-3">
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-sm text-[var(--text-secondary)]">Rating</span>
                <select
                  value={fbRating}
                  onChange={(e) => setFbRating(e.target.value)}
                  className="px-3 py-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] font-body text-body-sm"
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

              <label className="flex flex-col gap-1">
                <span className="font-label text-label-sm text-[var(--text-secondary)]">Category</span>
                <select
                  value={fbCategory}
                  onChange={(e) => setFbCategory(e.target.value)}
                  className="px-3 py-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] font-body text-body-sm"
                >
                  {ASPECT_OPTIONS.map((asp) => (
                    <option key={asp} value={asp}>
                      {asp}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <label className="flex flex-col gap-1">
              <span className="font-label text-label-sm text-[var(--text-secondary)]">Comment Text</span>
              <textarea
                rows={3}
                minLength={5}
                maxLength={2000}
                value={fbComment}
                onChange={(e) => setFbComment(e.target.value)}
                placeholder="Enter real customer feedback..."
                className="px-3 py-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] font-body text-body-sm"
              />
            </label>

            <Button type="submit" variant="primary" disabled={fbSaving || !restaurantId}>
              {fbSaving ? 'Submitting Feedback...' : 'Save Customer Feedback'}
            </Button>
          </form>
        </Card>

        <Card className="lg:col-span-7 flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <h3 className="font-headline text-title-lg text-[var(--text-primary)]">
              Latest Customer Feedback Entries
            </h3>
            <Badge tone="muted">{feedbackList.length}</Badge>
          </div>
          {feedbackList.length === 0 ? (
            <p className="font-body text-body-sm text-[var(--text-secondary)]">
              No direct feedback submitted yet for this restaurant.
            </p>
          ) : (
            <div className="overflow-x-auto border border-[var(--border-subtle)] rounded-lg max-h-72 overflow-y-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-[var(--bg-hero-end)] border-b border-[var(--border-subtle)]">
                    <th className="px-3 py-2 font-label text-label-sm text-[var(--text-secondary)]">Customer</th>
                    <th className="px-3 py-2 font-label text-label-sm text-[var(--text-secondary)]">Rating</th>
                    <th className="px-3 py-2 font-label text-label-sm text-[var(--text-secondary)]">Category</th>
                    <th className="px-3 py-2 font-label text-label-sm text-[var(--text-secondary)]">Sentiment</th>
                    <th className="px-3 py-2 font-label text-label-sm text-[var(--text-secondary)]">Comment</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {feedbackList.map((fb) => (
                    <tr key={fb.id}>
                      <td className="px-3 py-2 font-body text-body-sm text-[var(--text-primary)] whitespace-nowrap">
                        {fb.customer_name || 'Anonymous'}
                      </td>
                      <td className="px-3 py-2 font-mono text-mono-sm text-[var(--text-primary)] tabular-nums">
                        {Number(fb.rating).toFixed(1)}★
                      </td>
                      <td className="px-3 py-2 font-body text-body-sm text-[var(--text-secondary)]">
                        {fb.category}
                      </td>
                      <td className="px-3 py-2">
                        <SentimentBadge sentiment={fb.sentiment} />
                      </td>
                      <td className="px-3 py-2 font-body text-body-sm text-[var(--text-secondary)]">
                        {fb.comment_text}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </section>

      {/* Automated Schedules + Report History */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <Card className="lg:col-span-4 flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <h3 className="font-headline text-title-lg text-[var(--text-primary)]">
              Scheduled Auto-Reports
            </h3>
            <Badge tone="teal">Automated</Badge>
          </div>
          <p className="font-body text-body-sm text-[var(--text-secondary)]">
            Automatically generate and archive daily, weekly, or monthly reports.
          </p>

          <div className="flex flex-col gap-2">
            {schedules.map((sched) => (
              <div
                key={sched.frequency}
                className="p-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] flex items-center justify-between gap-2"
              >
                <div>
                  <span className="font-label text-label-md text-[var(--text-primary)] capitalize block">
                    {sched.frequency} Report
                  </span>
                  <span className="font-mono text-mono-sm text-[var(--text-secondary)]">
                    {sched.enabled ? 'Enabled' : 'Disabled'}
                  </span>
                </div>
                <Button
                  variant={sched.enabled ? 'primary' : 'secondary'}
                  size="sm"
                  onClick={() => handleToggleSchedule(sched.frequency, sched.enabled)}
                >
                  {sched.enabled ? 'On' : 'Off'}
                </Button>
              </div>
            ))}
          </div>

          <Button
            variant="secondary"
            size="sm"
            icon="schedule"
            disabled={generating || !schedules.some((s) => s.enabled)}
            onClick={handleRunSchedulesNow}
          >
            Run Enabled Schedules Now
          </Button>
        </Card>

        <Card className="lg:col-span-8 flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <h3 className="font-headline text-title-lg text-[var(--text-primary)]">Report History</h3>
            <Badge tone="muted">{history.length} saved</Badge>
          </div>
          {history.length === 0 ? (
            <p className="font-body text-body-sm text-[var(--text-secondary)]">No reports saved yet.</p>
          ) : (
            <div className="overflow-x-auto border border-[var(--border-subtle)] rounded-lg">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-[var(--bg-hero-end)] border-b border-[var(--border-subtle)]">
                    <th className="px-3 py-2 font-label text-label-sm text-[var(--text-secondary)]">Report</th>
                    <th className="px-3 py-2 font-label text-label-sm text-[var(--text-secondary)]">Range</th>
                    <th className="px-3 py-2 font-label text-label-sm text-[var(--text-secondary)]">Reviews</th>
                    <th className="px-3 py-2 font-label text-label-sm text-[var(--text-secondary)]">Rating</th>
                    <th className="px-3 py-2 font-label text-label-sm text-[var(--text-secondary)]">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {history.map((item) => (
                    <tr
                      key={item.id}
                      className={report?.id === item.id ? 'bg-[var(--accent-tint)]' : ''}
                    >
                      <td className="px-3 py-2 font-body text-body-sm text-[var(--text-primary)]">
                        <span className="capitalize font-semibold">{item.report_type}</span>{' '}
                        {item.is_scheduled && <Badge tone="violet">Auto</Badge>}
                      </td>
                      <td className="px-3 py-2 font-mono text-mono-sm text-[var(--text-secondary)] whitespace-nowrap">
                        {item.start_date} → {item.end_date}
                      </td>
                      <td className="px-3 py-2 font-mono text-mono-sm text-[var(--text-secondary)] tabular-nums">
                        {item.total_reviews}
                      </td>
                      <td className="px-3 py-2 font-mono text-mono-sm text-[var(--text-secondary)] tabular-nums">
                        {Number(item.avg_rating).toFixed(1)}★
                      </td>
                      <td className="px-3 py-2 flex items-center gap-1.5">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => handleSelectHistory(item.id)}
                        >
                          View
                        </Button>
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => handleExport(item.id, 'pdf')}
                        >
                          PDF
                        </Button>
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => handleExport(item.id, 'excel')}
                        >
                          Excel
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </section>
    </div>
  );
}
