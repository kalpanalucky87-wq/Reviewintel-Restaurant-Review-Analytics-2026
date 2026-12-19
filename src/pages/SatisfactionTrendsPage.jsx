import React from 'react';
import { Card } from '../components/Card';

/**
 * Preserved page file: hidden from active navigation because the Zomato dataset
 * does not include real review timestamps/dates.
 */
export function SatisfactionTrendsPage() {
  return (
    <Card className="flex flex-col gap-2">
      <h2 className="font-headline text-title-lg text-light-on-surface">
        Satisfaction Trends Unavailable
      </h2>
      <p className="font-body text-body-md text-light-on-surface-variant">
        Monthly satisfaction trends are hidden because the Zomato dataset does not
        contain review dates. Use Rating Distribution on Overview for real rating breakdowns.
      </p>
    </Card>
  );
}
