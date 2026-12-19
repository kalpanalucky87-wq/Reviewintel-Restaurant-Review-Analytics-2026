import React, { useCallback, useEffect, useState } from 'react';
import { Card } from '../components/Card';
import { Badge } from '../components/Badge';
import { Button } from '../components/Button';
import { Icon } from '../components/Icon';
import {
  askAmbienceQaApi,
  createAmbienceSuggestionApi,
  deleteAmbienceSuggestionApi,
  fetchAmbienceAnalysisApi,
  fetchAmbienceSuggestionsApi,
  getStoredToken,
  updateAmbienceSuggestionStatusApi,
} from '../api/client';

const EXAMPLE_QUESTIONS = [
  'Which spot do customers like most?',
  'Which spot do customers dislike?',
  'Are customers complaining about cleanliness?',
  'Which area looks attractive for photos?',
  'Why do customers say the place feels dull or uncomfortable?',
  'What should I fix first?',
  'Is my ambience improving over time?',
  'What do customers appreciate most about the environment?',
];

const AREA_LABEL_TONE = {
  'Customers love it': 'positive',
  Mixed: 'neutral',
  'Needs attention': 'negative',
  'No feedback yet': 'muted',
};

const SUGGESTION_STATUSES = ['To do', 'In progress', 'Done'];

export function AmbiencePage({
  restaurantId,
  restaurantName = 'Selected Restaurant',
  onViewAmbienceReviews,
}) {
  const [analysis, setAnalysis] = useState(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const [question, setQuestion] = useState('');
  const [qaTurns, setQaTurns] = useState([]);
  const [qaLoading, setQaLoading] = useState(false);
  const [qaError, setQaError] = useState('');
  const [copiedIdx, setCopiedIdx] = useState(null);

  const [suggestions, setSuggestions] = useState([]);
  const [suggestionNotice, setSuggestionNotice] = useState('');

  const loadAll = useCallback(async () => {
    if (!getStoredToken() || !restaurantId) {
      setAnalysis(null);
      setSuggestions([]);
      return;
    }
    setLoading(true);
    setErrorMsg('');
    try {
      const [anaRes, sugRes] = await Promise.all([
        fetchAmbienceAnalysisApi(restaurantId),
        fetchAmbienceSuggestionsApi(restaurantId).catch(() => []),
      ]);
      setAnalysis(anaRes);
      setSuggestions(sugRes || []);
    } catch (err) {
      setErrorMsg(err.message || 'Unable to load ambience analysis.');
    } finally {
      setLoading(false);
    }
  }, [restaurantId]);

  useEffect(() => {
    setQaTurns([]);
    setQaError('');
    setSuggestionNotice('');
    loadAll();
  }, [loadAll]);

  const handleAsk = async (rawQ) => {
    const q = (rawQ ?? question).trim();
    if (!q || !restaurantId || qaLoading) return;
    setQuestion(q);
    setQaLoading(true);
    setQaError('');
    try {
      const history = qaTurns.map((t) => ({ question: t.question }));
      const ans = await askAmbienceQaApi({ restaurantId, question: q, history });
      setQaTurns((prev) => [...prev, ans]);
    } catch (err) {
      setQaError(err.message || 'Ambience Q&A failed. Please try again.');
    } finally {
      setQaLoading(false);
    }
  };

  const handleCopyAnswer = async (turn, idx) => {
    const said = turn.what_customers_said || {};
    const text = [
      `Q: ${turn.question}`,
      `Direct Answer: ${turn.direct_answer}`,
      `What Customers Said (${said.total_mentions || 0} mentions): ${(said.quotes || [])
        .map((q) => `[${q.review_code}] "${q.quote}"`)
        .join(' | ')}`,
      turn.ai_suggestion,
    ].join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopiedIdx(idx);
      setTimeout(() => setCopiedIdx(null), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleAddToImprovementList = async (turn) => {
    if (!restaurantId) return;
    setSuggestionNotice('');
    try {
      const created = await createAmbienceSuggestionApi({
        restaurantId,
        title: `${turn.area_or_aspect || 'Ambience'}: ${turn.direct_answer.slice(0, 140)}`,
        suggestionText: turn.ai_suggestion,
        sourceQuestion: turn.question,
        areaOrAspect: turn.area_or_aspect,
        reviewIds: turn.review_ids || [],
      });
      setSuggestions((prev) => [created, ...prev]);
      setSuggestionNotice('Added to Ambience improvement list.');
    } catch (err) {
      setQaError(err.message || 'Unable to save suggestion.');
    }
  };

  const handleStatusChange = async (id, nextStatus) => {
    try {
      const updated = await updateAmbienceSuggestionStatusApi(id, nextStatus);
      setSuggestions((prev) => prev.map((s) => (s.id === id ? updated : s)));
    } catch {
      // ignore
    }
  };

  const handleDeleteSuggestion = async (id) => {
    try {
      await deleteAmbienceSuggestionApi(id);
      setSuggestions((prev) => prev.filter((s) => s.id !== id));
    } catch {
      // ignore
    }
  };

  const likes = analysis?.likes || [];
  const dislikes = analysis?.dislikes || [];
  const areas = analysis?.areas || [];
  const cleanliness = analysis?.cleanliness || [];

  return (
    <div className="flex flex-col gap-6 pb-[90px]">
      {/* Header */}
      <Card as="section" className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Icon name="weekend" size={22} className="text-[var(--accent-primary)]" />
            <h2 className="font-headline text-headline-md text-[var(--text-primary)]">
              Ambience &amp; Spot Analyzer
            </h2>
          </div>
          {analysis && (
            <Badge tone="muted">
              {analysis.total_environment_mentions} environment reviews out of {analysis.total_reviews}
            </Badge>
          )}
        </div>
        <p className="font-body text-body-md text-[var(--text-secondary)]">
          Good vs Bad environment breakdown, spot-by-spot comparison, and grounded Ambience Q&amp;A for{' '}
          <strong className="text-[var(--text-primary)]">{analysis?.restaurant_name || restaurantName}</strong>.
        </p>
      </Card>

      {errorMsg && (
        <div role="alert" className="p-3 rounded-xl bg-[var(--sentiment-negative-bg)] text-[var(--sentiment-negative)] text-body-sm">
          {errorMsg}
        </div>
      )}

      {/* PART 1: GOOD VS BAD VIEW */}
      {loading ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="h-56 animate-pulse rounded-2xl bg-[var(--border-subtle)]/50" />
          <div className="h-56 animate-pulse rounded-2xl bg-[var(--border-subtle)]/50" />
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* What customers like */}
            <Card as="section" className="flex flex-col gap-4">
              <div className="flex items-center justify-between">
                <h3 className="font-headline text-title-lg text-[var(--text-primary)]">
                  What customers like
                </h3>
                <Badge tone="positive">Positive</Badge>
              </div>
              {likes.length === 0 ? (
                <p className="font-body text-body-sm text-[var(--text-secondary)]">
                  No positive environment mentions found yet.
                </p>
              ) : (
                <div className="flex flex-col gap-3">
                  {likes.map((item) => (
                    <div
                      key={item.aspect}
                      className="p-3.5 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] flex flex-col gap-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="font-label text-label-md text-[var(--text-primary)]">
                            {item.aspect}
                          </span>
                          <Badge tone="positive">{item.count} customers</Badge>
                        </div>
                        <button
                          type="button"
                          onClick={() => onViewAmbienceReviews?.({ reviewIds: item.review_ids })}
                          className="font-label text-xs text-[var(--accent-primary)] hover:underline"
                        >
                          View reviews
                        </button>
                      </div>
                      <div className="flex flex-col gap-1">
                        {(item.quotes || []).slice(0, 2).map((q) => (
                          <p key={q.review_code} className="font-body text-xs text-[var(--text-secondary)]">
                            <span className="font-mono text-[var(--accent-primary)] mr-1">[{q.review_code}]</span>
                            &ldquo;{q.quote}&rdquo;
                          </p>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Card>

            {/* What customers dislike */}
            <Card as="section" className="flex flex-col gap-4">
              <div className="flex items-center justify-between">
                <h3 className="font-headline text-title-lg text-[var(--text-primary)]">
                  What customers dislike
                </h3>
                <Badge tone="negative">Negative</Badge>
              </div>
              {dislikes.length === 0 ? (
                <p className="font-body text-body-sm text-[var(--text-secondary)]">
                  No negative environment mentions found yet.
                </p>
              ) : (
                <div className="flex flex-col gap-3">
                  {dislikes.map((item) => (
                    <div
                      key={item.aspect}
                      className="p-3.5 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] flex flex-col gap-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="font-label text-label-md text-[var(--text-primary)]">
                            {item.aspect}
                          </span>
                          <Badge tone="negative">{item.count} customers</Badge>
                        </div>
                        <button
                          type="button"
                          onClick={() => onViewAmbienceReviews?.({ reviewIds: item.review_ids })}
                          className="font-label text-xs text-[var(--accent-primary)] hover:underline"
                        >
                          View reviews
                        </button>
                      </div>
                      <div className="flex flex-col gap-1">
                        {(item.quotes || []).slice(0, 2).map((q) => (
                          <p key={q.review_code} className="font-body text-xs text-[var(--text-secondary)]">
                            <span className="font-mono text-[var(--accent-primary)] mr-1">[{q.review_code}]</span>
                            &ldquo;{q.quote}&rdquo;
                          </p>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </div>

          {/* Per-Area Comparison */}
          <Card as="section" className="flex flex-col gap-4">
            <h3 className="font-headline text-title-lg text-[var(--text-primary)]">
              Per-Area Comparison
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {areas.map((area) => (
                <div
                  key={area.area}
                  className="p-3.5 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] flex flex-col gap-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-label text-label-md text-[var(--text-primary)]">
                      {area.area}
                    </span>
                    <Badge tone={AREA_LABEL_TONE[area.label] || 'muted'}>{area.label}</Badge>
                  </div>
                  {area.total > 0 ? (
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-mono text-[var(--text-secondary)] tabular-nums">
                        {area.positive_count} positive, {area.negative_count} negative
                      </span>
                      <button
                        type="button"
                        onClick={() => onViewAmbienceReviews?.({ reviewIds: area.review_ids })}
                        className="font-label text-[var(--accent-primary)] hover:underline"
                      >
                        View reviews
                      </button>
                    </div>
                  ) : (
                    <span className="font-body text-xs text-[var(--text-secondary)]">
                      No feedback yet
                    </span>
                  )}
                </div>
              ))}
            </div>
          </Card>

          {/* Cleanliness Block */}
          <Card as="section" className="flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <h3 className="font-headline text-title-lg text-[var(--text-primary)]">
                Cleanliness Breakdown
              </h3>
              <span className="font-body text-xs text-[var(--text-secondary)]">
                Tables, Floors, Washrooms &amp; Kitchen
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {cleanliness.map((c) => (
                <div
                  key={c.area}
                  className="p-3.5 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] flex flex-col gap-1.5"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-label text-label-md text-[var(--text-primary)]">
                      {c.area}
                    </span>
                    <Badge tone={c.complaint_count > 0 ? 'negative' : 'muted'}>
                      {c.complaint_count} {c.complaint_count === 1 ? 'complaint' : 'complaints'}
                    </Badge>
                  </div>
                  <span className="font-mono text-[11px] text-[var(--text-secondary)]">
                    {c.latest_date ? `Latest: ${c.latest_date}` : 'No complaints'}
                  </span>
                  {c.review_ids.length > 0 && (
                    <button
                      type="button"
                      onClick={() => onViewAmbienceReviews?.({ reviewIds: c.review_ids })}
                      className="text-left font-label text-xs text-[var(--accent-primary)] hover:underline mt-1"
                    >
                      View reviews
                    </button>
                  )}
                </div>
              ))}
            </div>
          </Card>
        </>
      )}

      {/* PART 2: AMBIENCE Q&A AGENT */}
      <Card as="section" className="flex flex-col gap-4">
        <div className="flex items-center gap-2">
          <Icon name="auto_awesome" size={20} className="text-[var(--accent-primary)]" />
          <h3 className="font-headline text-title-lg text-[var(--text-primary)]">
            Ask about your ambience
          </h3>
        </div>

        <div className="flex flex-wrap gap-2">
          {EXAMPLE_QUESTIONS.map((ex) => (
            <button
              key={ex}
              type="button"
              onClick={() => handleAsk(ex)}
              className="px-3 py-1.5 rounded-full bg-[var(--bg-elevated)] border border-[var(--border-subtle)] hover:border-[var(--accent-primary)] font-label text-xs text-[var(--text-primary)] transition-colors"
            >
              {ex}
            </button>
          ))}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleAsk();
          }}
          className="flex flex-col sm:flex-row gap-2"
        >
          <input
            type="text"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Ask a question or follow-up (e.g. 'and what about the washroom?')..."
            aria-label="Ask about your ambience"
            className="flex-1 px-3.5 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-body-md text-[var(--text-primary)]"
          />
          <Button type="submit" variant="primary" disabled={qaLoading || !question.trim()}>
            {qaLoading ? 'Analyzing...' : 'Ask'}
          </Button>
        </form>

        {qaError && (
          <div role="alert" className="p-3 rounded-xl bg-[var(--sentiment-negative-bg)] text-[var(--sentiment-negative)] text-body-sm">
            {qaError}
          </div>
        )}

        {suggestionNotice && (
          <div className="p-3 rounded-xl bg-[var(--accent-tint)] border border-[var(--accent-border)] text-[var(--accent-primary)] text-body-sm">
            {suggestionNotice}
          </div>
        )}

        {qaTurns.length > 0 && (
          <div className="flex flex-col gap-4">
            {qaTurns.map((turn, idx) => {
              const said = turn.what_customers_said || {};
              return (
                <div
                  key={`${turn.question}-${idx}`}
                  className="p-4 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] flex flex-col gap-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[var(--border-subtle)]">
                    <span className="font-headline text-title-md text-[var(--text-primary)]">
                      {turn.question}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleCopyAnswer(turn, idx)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] font-label text-xs text-[var(--text-primary)] hover:border-[var(--accent-primary)]"
                    >
                      <Icon name="content_copy" size={14} />
                      <span>{copiedIdx === idx ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>

                  {turn.not_enough_data && (
                    <div className="px-3 py-1.5 rounded-lg bg-[var(--sentiment-neutral-bg)] text-[var(--sentiment-neutral)] font-label text-xs">
                      {turn.not_enough_data_note || 'Not enough data'}
                    </div>
                  )}

                  <div>
                    <span className="font-label text-xs uppercase text-[var(--text-secondary)] block">
                      Direct Answer
                    </span>
                    <p className="font-body text-body-md text-[var(--text-primary)]">
                      {turn.direct_answer}
                    </p>
                  </div>

                  <div>
                    <span className="font-label text-xs uppercase text-[var(--text-secondary)] block mb-1">
                      What customers said ({said.total_mentions || 0} mentions · {said.positive_count || 0} pos /{' '}
                      {said.negative_count || 0} neg)
                    </span>
                    {(said.quotes || []).length === 0 ? (
                      <p className="font-body text-xs text-[var(--text-secondary)]">
                        No matching customer quotes found.
                      </p>
                    ) : (
                      <div className="flex flex-col gap-1.5">
                        {said.quotes.map((q) => (
                          <div
                            key={q.review_code}
                            className="p-2 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-xs text-[var(--text-secondary)]"
                          >
                            <span className="font-mono text-[var(--accent-primary)] mr-1.5">
                              [{q.review_code} · {q.sentiment}]
                            </span>
                            &ldquo;{q.quote}&rdquo;
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="p-3 rounded-lg bg-[var(--accent-tint)] border border-[var(--accent-border)]">
                    <span className="font-label text-xs font-semibold text-[var(--accent-primary)] block">
                      AI suggestion (not customer feedback)
                    </span>
                    <p className="font-body text-xs text-[var(--text-primary)]">
                      {turn.ai_suggestion}
                    </p>
                  </div>

                  {/* PART 3: ACTIONS FROM ANSWERS */}
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <Button
                      variant="secondary"
                      size="sm"
                      icon="playlist_add"
                      onClick={() => handleAddToImprovementList(turn)}
                    >
                      Add to improvement list
                    </Button>
                    {turn.review_ids && turn.review_ids.length > 0 && (
                      <Button
                        variant="secondary"
                        size="sm"
                        icon="reply"
                        onClick={() =>
                          onViewAmbienceReviews?.({
                            reviewIds: turn.review_ids,
                            suggestedReply: turn.suggested_reply,
                          })
                        }
                      >
                        Reply to these reviews
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {/* Ambience Suggestions List */}
      <Card as="section" className="flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <h3 className="font-headline text-title-lg text-[var(--text-primary)]">
            Ambience Improvement List
          </h3>
          <Badge tone="muted">{suggestions.length}</Badge>
        </div>

        {suggestions.length === 0 ? (
          <p className="font-body text-body-sm text-[var(--text-secondary)]">
            No ambience suggestions saved yet. Ask a question above and click &ldquo;Add to improvement list&rdquo;.
          </p>
        ) : (
          <div className="flex flex-col gap-2.5">
            {suggestions.map((s) => (
              <div
                key={s.id}
                className="p-3.5 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="flex flex-col gap-0.5">
                  <span className="font-label text-label-md text-[var(--text-primary)]">
                    {s.title}
                  </span>
                  <span className="font-body text-xs text-[var(--text-secondary)]">
                    {s.suggestion_text}
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <select
                    aria-label={`Status for ${s.title}`}
                    value={s.status}
                    onChange={(e) => handleStatusChange(s.id, e.target.value)}
                    className="px-2.5 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] text-xs text-[var(--text-primary)]"
                  >
                    {SUGGESTION_STATUSES.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    aria-label={`Delete ${s.title}`}
                    onClick={() => handleDeleteSuggestion(s.id)}
                    className="p-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  >
                    <Icon name="close" size={16} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
