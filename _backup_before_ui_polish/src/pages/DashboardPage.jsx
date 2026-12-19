import React from 'react';
import { Card } from '../components/Card';
import { Icon } from '../components/Icon';
import { Badge, SentimentBadge } from '../components/Badge';

export function DashboardPage({
  restaurant,
  summaryData = null,
  loading = false,
  onNavigate,
  onInspectAspect,
}) {
  const activeStats = summaryData?.restaurant || restaurant || {};
  const totalReviews = activeStats.totalReviews ?? 0;
  const ratingDistribution = summaryData?.ratingDistribution || [];
  const appreciated = summaryData?.appreciatedAspects || [];
  const complained = summaryData?.complainedAspects || [];
  const recentReviews = summaryData?.recentReviews || [];

  return (
    <div className="flex flex-col gap-6">
      {/* KPI Row */}
      <section
        aria-label="Key Performance Metrics"
        className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 items-stretch"
      >
        <Card padding="p-5" className="flex flex-col justify-between gap-2 h-full">
          <header className="flex items-center justify-between gap-2">
            <span className="font-title text-title-md text-light-on-surface-variant">
              Total Reviews
            </span>
            <Icon name="forum" size={20} className="text-teal-accent" />
          </header>
          <div className="flex items-baseline gap-3">
            <span className="font-headline text-display-lg text-light-on-surface tabular-nums">
              {loading ? '...' : totalReviews.toLocaleString()}
            </span>
            <Badge tone={totalReviews > 0 ? 'positive' : 'neutral'}>
              {totalReviews > 0 ? 'Zomato Dataset' : 'No reviews'}
            </Badge>
          </div>
        </Card>

        <Card padding="p-5" className="flex flex-col justify-between gap-2 h-full">
          <header className="flex items-center justify-between gap-2">
            <span className="font-title text-title-md text-light-on-surface-variant">
              Average Rating
            </span>
            <Icon name="star" size={20} className="text-neutral-sentiment" />
          </header>
          <div className="flex items-baseline gap-3">
            <span className="font-headline text-display-lg text-light-on-surface tabular-nums">
              {totalReviews > 0 ? Number(activeStats.avgRating ?? 0).toFixed(1) : 'N/A'}
            </span>
            <span className="font-body text-body-sm text-light-on-surface-variant tabular-nums">
              out of 5.0
            </span>
          </div>
        </Card>

        <Card padding="p-5" className="flex flex-col justify-between gap-2 h-full">
          <header className="flex items-center justify-between gap-2">
            <span className="font-title text-title-md text-light-on-surface-variant">
              Positive Sentiment
            </span>
            <Icon name="thumb_up" size={20} className="text-positive" />
          </header>
          <div className="flex items-baseline gap-3">
            <span className="font-headline text-display-lg text-positive tabular-nums">
              {activeStats.positivePct ?? 0}%
            </span>
            <span className="font-body text-body-sm text-light-on-surface-variant tabular-nums">
              {(activeStats.positiveCount ?? 0).toLocaleString()} reviews
            </span>
          </div>
        </Card>

        <Card padding="p-5" className="flex flex-col justify-between gap-2 h-full">
          <header className="flex items-center justify-between gap-2">
            <span className="font-title text-title-md text-light-on-surface-variant">
              Negative / Neutral
            </span>
            <Icon name="warning" size={20} className="text-negative" />
          </header>
          <div className="flex items-baseline gap-3">
            <span className="font-headline text-display-lg text-negative tabular-nums">
              {activeStats.negativePct ?? 0}%
            </span>
            <Badge tone="neutral">{activeStats.neutralPct ?? 0}% neutral</Badge>
          </div>
        </Card>
      </section>

      {/* Rating Distribution + Aspect Highlights (No fake monthly dates) */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <Card className="lg:col-span-7 flex flex-col gap-4">
          <header className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-headline text-title-lg text-light-on-surface">
                Rating Distribution
              </h2>
              <p className="font-body text-body-sm text-light-on-surface-variant">
                Breakdown of real customer ratings for the selected restaurant
              </p>
            </div>
            <Badge tone="muted">Verified Zomato Ratings</Badge>
          </header>

          {totalReviews === 0 ? (
            <div className="py-10 text-center font-body text-body-md text-light-on-surface-variant">
              No reviews available
            </div>
          ) : (
            <div className="flex flex-col gap-3 pt-2">
              {ratingDistribution.map((row) => (
                <div key={row.star} className="flex items-center gap-3">
                  <span className="font-mono text-mono-sm w-10 text-light-on-surface tabular-nums">
                    {row.star}
                  </span>
                  <div className="flex-1 h-3 rounded-full bg-light-surface-container overflow-hidden">
                    <div
                      className="h-3 rounded-full bg-orange-600 transition-all duration-state-change"
                      style={{ width: `${row.pct}%` }}
                    />
                  </div>
                  <span className="font-mono text-mono-sm w-24 text-right text-light-on-surface-variant tabular-nums">
                    {row.pct}% ({row.count})
                  </span>
                </div>
              ))}
            </div>
          )}
        </Card>

        {/* Appreciated vs Complained Aspects */}
        <div className="lg:col-span-5 flex flex-col gap-4">
          <Card padding="p-5" className="flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-headline text-title-lg text-light-on-surface">
                Most Appreciated Aspects
              </h2>
              <Badge tone="positive">Top Strengths</Badge>
            </div>
            {appreciated.length === 0 ? (
              <p className="font-body text-body-sm text-light-on-surface-variant">
                {totalReviews === 0 ? 'No reviews available' : 'No positive aspect highlights yet.'}
              </p>
            ) : (
              <div className="flex flex-col gap-2.5">
                {appreciated.map((item) => (
                  <button
                    key={item.name}
                    type="button"
                    onClick={() => onInspectAspect(item.name)}
                    className="text-left group flex flex-col gap-1.5 rounded p-1 -m-1 hover:bg-light-surface-container-low transition-colors duration-state-change"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <span className="font-body text-body-md text-light-on-surface group-hover:text-light-secondary">
                        {item.name}
                      </span>
                      <span className="font-label text-label-lg text-positive tabular-nums">
                        {item.pct}% positive ({item.count})
                      </span>
                    </div>
                    <div className="w-full h-2 rounded-full bg-light-surface-container">
                      <div
                        className="h-2 rounded-full bg-positive"
                        style={{ width: `${item.pct}%` }}
                      />
                    </div>
                  </button>
                ))}
              </div>
            )}
          </Card>

          <Card padding="p-5" className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-headline text-title-lg text-light-on-surface">
                Most Complained-About Aspects
              </h2>
              <Badge tone="negative">Needs Attention</Badge>
            </div>
            {complained.length === 0 ? (
              <p className="font-body text-body-sm text-light-on-surface-variant">
                {totalReviews === 0 ? 'No reviews available' : 'No negative aspect complaints found.'}
              </p>
            ) : (
              <div className="flex flex-col gap-2.5">
                {complained.map((item) => (
                  <button
                    key={item.name}
                    type="button"
                    onClick={() => onInspectAspect(item.name)}
                    className="text-left group flex flex-col gap-1.5 rounded p-1 -m-1 hover:bg-light-surface-container-low transition-colors duration-state-change"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <span className="font-body text-body-md text-light-on-surface group-hover:text-light-secondary">
                        {item.name}
                      </span>
                      <span className="font-label text-label-lg text-negative tabular-nums">
                        {item.pct}% negative ({item.count})
                      </span>
                    </div>
                    <div className="w-full h-2 rounded-full bg-light-surface-container">
                      <div
                        className="h-2 rounded-full bg-negative"
                        style={{ width: `${item.pct}%` }}
                      />
                    </div>
                  </button>
                ))}
              </div>
            )}
          </Card>
        </div>
      </section>

      {/* Customer Feedback Table (No fake dates column) */}
      <Card as="section" className="flex flex-col gap-4">
        <header className="flex items-center justify-between gap-4">
          <div>
            <h2 className="font-headline text-title-lg text-light-on-surface">
              Customer Feedback Sample
            </h2>
            <p className="font-body text-body-sm text-light-on-surface-variant">
              Real Zomato reviews with sentiment and aspect classification
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('explorer')}
            className="font-label text-label-lg text-light-secondary hover:underline whitespace-nowrap"
          >
            View all {totalReviews.toLocaleString()}
          </button>
        </header>

        {recentReviews.length === 0 ? (
          <div className="py-10 text-center font-body text-body-md text-light-on-surface-variant border border-light-outline-variant rounded-md bg-light-surface-container-lowest">
            No reviews available
          </div>
        ) : (
          <div className="w-full overflow-x-auto bg-light-surface-container-lowest border border-light-outline-variant rounded-md">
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
                    Review Excerpt
                  </th>
                  <th
                    scope="col"
                    className="px-4 py-3 font-label text-label-sm uppercase tracking-wider text-light-on-surface-variant"
                  >
                    Rating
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
                    Aspects
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-light-outline-variant">
                {recentReviews.map((review) => (
                  <tr
                    key={review.id}
                    onClick={() => onNavigate('explorer')}
                    className="hover:bg-light-surface-container-low cursor-pointer transition-colors duration-state-change"
                  >
                    <td className="px-4 py-3.5 font-mono text-mono-sm text-light-on-surface-variant whitespace-nowrap">
                      {review.id}
                    </td>
                    <td className="px-4 py-3.5 font-body text-body-md text-light-on-surface max-w-md">
                      {review.text}
                    </td>
                    <td className="px-4 py-3.5 font-title text-title-md text-light-on-surface tabular-nums">
                      {Number(review.rating).toFixed(1)}
                    </td>
                    <td className="px-4 py-3.5">
                      <SentimentBadge sentiment={review.sentiment} />
                    </td>
                    <td className="px-4 py-3.5 font-body text-body-sm text-light-on-surface-variant">
                      {review.aspectSummary}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
