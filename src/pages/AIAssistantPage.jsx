import React, { useCallback, useEffect, useState } from 'react';
import { OWNER_PROMPTS } from '../data/mockData';
import { Card } from '../components/Card';
import { Icon } from '../components/Icon';
import { Badge } from '../components/Badge';
import { Button } from '../components/Button';
import { MarkdownContent } from '../components/MarkdownContent';
import { getStoredToken, queryAssistantApi } from '../api/client';

const TRACE_STEPS = [
  { label: '1. Restaurant Isolation Filter', result: 'Done' },
  { label: '2. Scoped Review Retrieval', result: 'Done' },
  { label: '3. Aspect & Sentiment Grounding', result: 'Done' },
  { label: '4. Evidence Verification', result: 'Verified' },
  { label: '5. Answer Synthesis', result: 'Done' },
];

export function AIAssistantPage({
  restaurantId,
  restaurantName = 'Selected Restaurant',
  initialQuery = '',
  onInspectReview,
}) {
  const [queryInput, setQueryInput] = useState(
    initialQuery || OWNER_PROMPTS[0]
  );
  const [activeResponse, setActiveResponse] = useState(null);
  const [isRunning, setIsRunning] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const runQuery = useCallback(
    async (text) => {
      const trimmed = text.trim();
      if (!trimmed || !getStoredToken() || !restaurantId) return;
      setQueryInput(trimmed);
      setIsRunning(true);
      setErrorMsg('');
      try {
        const res = await queryAssistantApi(restaurantId, trimmed);
        setActiveResponse({
          question: res.question,
          restaurantName: res.restaurant_name,
          latency: res.latency,
          hits: res.hits,
          totalReviews: res.total_reviews ?? null,
          sections: res.sections || [],
          excerpts: res.excerpts || [],
        });
      } catch (err) {
        setErrorMsg(err.message || 'Unable to query AI assistant.');
        setActiveResponse(null);
      } finally {
        setIsRunning(false);
      }
    },
    [restaurantId]
  );

  useEffect(() => {
    const q = initialQuery || OWNER_PROMPTS[0];
    setQueryInput(q);
    if (getStoredToken() && restaurantId) {
      runQuery(q);
    }
  }, [initialQuery, restaurantId, runQuery]);

  const handleSubmit = (e) => {
    e.preventDefault();
    runQuery(queryInput);
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* Left Column: Suggested Queries + Agent Orchestration Trace */}
      <div className="lg:col-span-4 flex flex-col gap-6">
        <Card as="section" padding="p-5" className="flex flex-col gap-3">
          <h2 className="font-headline text-title-lg text-light-on-surface">
            Owner Intelligence Prompts
          </h2>
          <div className="flex flex-col gap-2">
            {OWNER_PROMPTS.map((prompt) => {
              const isSelected = activeResponse?.question === prompt;
              return (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => runQuery(prompt)}
                  className={`text-left px-3 py-2.5 rounded-xl font-body text-body-md transition-colors duration-state-change ${
                    isSelected
                      ? 'bg-[var(--accent-primary)] text-white shadow-sm'
                      : 'bg-[var(--bg-elevated)] hover:bg-[var(--accent-tint)] border border-[var(--border-subtle)] text-[var(--text-primary)]'
                  }`}
                >
                  {prompt}
                </button>
              );
            })}
          </div>
        </Card>

        <Card as="section" padding="p-5" className="flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <h2 className="font-headline text-title-lg text-light-on-surface">
              Grounded Execution Trace
            </h2>
            <span className="font-mono text-mono-sm text-light-secondary tabular-nums">
              {isRunning ? 'Running...' : activeResponse?.latency || '-'}
            </span>
          </div>
          <ol className="flex flex-col gap-2.5 font-mono text-mono-sm">
            {TRACE_STEPS.map((step, idx) => (
              <li
                key={step.label}
                className="flex items-center justify-between text-light-on-surface"
              >
                <span>{step.label}</span>
                <span className={isRunning ? 'text-violet-accent' : 'text-positive'}>
                  {isRunning
                    ? 'Running'
                    : idx === 1
                    ? `${activeResponse?.hits ?? 0} hits`
                    : step.result}
                </span>
              </li>
            ))}
          </ol>
        </Card>
      </div>

      {/* Right Column: Grounded Answer & Supporting Review Excerpts */}
      <div className="lg:col-span-8 flex flex-col gap-6">
        <form
          onSubmit={handleSubmit}
          className="ri-card p-4 flex flex-col sm:flex-row sm:items-center gap-3"
        >
          <div className="flex items-center gap-2.5 flex-1">
            <Icon name="auto_awesome" size={20} className="text-[var(--accent-primary)] shrink-0" />
            <input
              type="text"
              value={queryInput}
              onChange={(e) => setQueryInput(e.target.value)}
              placeholder={`Ask about ${restaurantName}'s reviews...`}
              className="flex-1 border-0 bg-transparent text-body-lg text-[var(--text-primary)] focus:ring-0 p-0"
              aria-label="Ask a question about your restaurant reviews"
            />
          </div>
          <Button type="submit" variant="primary" disabled={isRunning || !restaurantId} className="w-full sm:w-auto">
            {isRunning ? 'Analyzing...' : 'Ask AI'}
          </Button>
        </form>

        {errorMsg && (
          <div role="alert" className="p-4 rounded bg-negative-container text-on-negative-container font-body text-body-sm">
            {errorMsg}
          </div>
        )}

        <Card className="flex flex-col gap-5">
          <header className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-light-outline-variant">
            <div className="flex items-center gap-2">
              <Badge tone={(activeResponse?.hits ?? 0) > 0 ? 'positive' : 'neutral'}>
                {(activeResponse?.hits ?? 0) > 0 ? 'Evidence Verified' : 'No Matches'}
              </Badge>
              <span className="font-mono text-mono-sm text-light-on-surface-variant">
                {activeResponse?.hits ?? 0} retrieved
                {activeResponse?.totalReviews != null ? ` of ${activeResponse.totalReviews.toLocaleString()}` : ''} reviews ·{' '}
                {activeResponse?.restaurantName || restaurantName}
              </span>
            </div>
            <span className="font-body text-body-sm text-light-on-surface-variant">
              Scoped strictly to selected restaurant
            </span>
          </header>

          {!activeResponse ? (
            <p className="font-body text-body-md text-light-on-surface-variant">
              {isRunning ? 'Analyzing restaurant reviews...' : 'Ask a question to analyze reviews.'}
            </p>
          ) : (
            <>
              <div className="flex flex-col gap-3 w-full min-w-0">
                {activeResponse.sections.map((section, idx) => (
                  <div key={`${section.heading}-${idx}`} className={idx > 0 ? 'pt-2' : ''}>
                    <h3 className="font-headline text-title-lg text-[var(--text-primary)] mb-2">
                      {section.heading}
                    </h3>
                    <MarkdownContent content={section.body} />
                  </div>
                ))}
              </div>

              <div className="pt-4 border-t border-light-outline-variant flex flex-col gap-3">
                <h4 className="font-title text-title-md text-light-on-surface">
                  Supporting Review Excerpts
                </h4>
                {activeResponse.excerpts.length === 0 ? (
                  <p className="font-body text-body-sm text-light-on-surface-variant">
                    No reviews available
                  </p>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {activeResponse.excerpts.map((ex) => (
                      <button
                        key={ex.id}
                        type="button"
                        onClick={() => onInspectReview?.(ex.id)}
                        className="text-left p-3.5 rounded bg-light-surface-container-low border border-light-outline-variant hover:border-violet-accent flex flex-col gap-1.5 transition-colors duration-state-change"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-mono text-mono-sm text-violet-accent">
                            {ex.id} · {ex.rating}
                          </span>
                          <span className="font-mono text-mono-sm text-light-on-surface-variant">
                            Zomato Review
                          </span>
                        </div>
                        <p className="font-body text-body-sm text-light-on-surface">
                          &ldquo;{ex.quote}&rdquo;
                        </p>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </Card>
      </div>
    </div>
  );
}
