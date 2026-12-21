/**
 * Shared dynamic colour-coding rules for ReviewIntel.
 * Colours:
 *   Red:    #ef4444
 *   Orange: #f59e0b
 *   Green:  #22c55e
 *   Grey:   #94a3b8 (No data)
 */

export const DATASET_AVG_RATING = 3.58;

export const STATUS_COLORS = {
  red: {
    hex: 'var(--status-red)',
    bg: 'rgba(248, 113, 113, 0.14)',
    border: 'rgba(248, 113, 113, 0.35)',
  },
  orange: {
    hex: 'var(--status-amber)',
    bg: 'rgba(251, 169, 76, 0.14)',
    border: 'rgba(251, 169, 76, 0.35)',
  },
  green: {
    hex: 'var(--status-green)',
    bg: 'rgba(74, 222, 128, 0.14)',
    border: 'rgba(74, 222, 128, 0.35)',
  },
  grey: {
    hex: 'var(--status-grey)',
    bg: 'rgba(148, 163, 184, 0.14)',
    border: 'rgba(148, 163, 184, 0.35)',
  },
};

function makeTone(key, label) {
  const palette = STATUS_COLORS[key] || STATUS_COLORS.grey;
  return {
    key,
    label,
    color: palette.hex,
    bg: palette.bg,
    border: palette.border,
  };
}

/**
 * Average rating (0-5 scale, rounded to 1 decimal first):
 *   4.0 - 5.0  -> green (#22c55e)
 *   2.9 - 3.9  -> orange (#f59e0b)
 *   below 2.9  -> red (#ef4444)
 * Shows only the formatted number (or "No data").
 */
export function getRatingTone(rating, count = 1) {
  if (count === 0 || rating === null || rating === undefined || Number.isNaN(Number(rating))) {
    return makeTone('grey', 'No data');
  }
  const rounded = Math.round(Number(rating) * 10) / 10;
  const text = rounded.toFixed(1);
  if (rounded >= 4.0) return makeTone('green', text);
  if (rounded >= 2.9) return makeTone('orange', text);
  return makeTone('red', text);
}

/**
 * Sentiment labels:
 *   Negative -> red
 *   Neutral  -> orange
 *   Positive -> green
 */
export function getSentimentTone(sentiment) {
  const norm = String(sentiment || '').trim().toLowerCase();
  if (norm === 'negative') return makeTone('red', 'Negative');
  if (norm === 'neutral') return makeTone('orange', 'Neutral');
  if (norm === 'mixed') return makeTone('orange', 'Mixed');
  if (norm === 'spam') return makeTone('red', 'Spam');
  if (norm === 'positive') return makeTone('green', 'Positive');
  return makeTone('grey', 'No data');
}

/**
 * Food, service, and cleanliness % positive (0-100 scale):
 *   < 50    -> Poor (red)
 *   50 - 69 -> Average (orange)
 *   70 - 84 -> Good (green)
 *   85+     -> Excellent (green)
 */
export function getAspectPositiveTone(pct, count = 1) {
  if (count === 0 || pct === null || pct === undefined || Number.isNaN(Number(pct))) {
    return makeTone('grey', 'No data');
  }
  const val = Number(pct);
  if (val < 50) return makeTone('red', 'Poor');
  if (val < 70) return makeTone('orange', 'Average');
  if (val < 85) return makeTone('green', 'Good');
  return makeTone('green', 'Excellent');
}

/**
 * Performance vs dataset-wide average rating:
 *   ((rating - average) / average) * 100
 * Uses the same colour as that restaurant's rating.
 */
export function getPerformanceTone(rating, benchmarkAvg = DATASET_AVG_RATING, count = 1) {
  if (
    count === 0 ||
    rating === null ||
    rating === undefined ||
    benchmarkAvg === null ||
    benchmarkAvg === undefined ||
    Number(benchmarkAvg) <= 0 ||
    Number.isNaN(Number(rating))
  ) {
    return makeTone('grey', 'No data');
  }
  const ratingTone = getRatingTone(rating, count);
  const pct = Math.round(((Number(rating) - Number(benchmarkAvg)) / Number(benchmarkAvg)) * 100);
  if (pct > 0) return makeTone(ratingTone.key, `${pct}% above`);
  if (pct < 0) return makeTone(ratingTone.key, `${Math.abs(pct)}% below`);
  return makeTone(ratingTone.key, 'At average');
}

/**
 * Revenue vs target or average revenue (5% rule).
 * Returns grey "No data" when revenue is unavailable.
 */
export function getRevenueTone(revenue, targetOrAvg) {
  if (
    revenue === null ||
    revenue === undefined ||
    targetOrAvg === null ||
    targetOrAvg === undefined ||
    Number(targetOrAvg) <= 0 ||
    Number.isNaN(Number(revenue))
  ) {
    return makeTone('grey', 'No data');
  }
  const diffRatio = (Number(revenue) - Number(targetOrAvg)) / Number(targetOrAvg);
  if (diffRatio < -0.05) return makeTone('red', 'Below average');
  if (diffRatio <= 0.05) return makeTone('orange', 'Average');
  return makeTone('green', 'Above average');
}
