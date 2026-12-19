import { fetchCompetitorsApi } from '../api/client';
import { getRestaurantDataset } from './instantQuestionEngine';

const STOPWORDS = new Set([
  'the', 'and', 'for', 'that', 'this', 'with', 'was', 'were', 'are', 'but',
  'not', 'have', 'had', 'has', 'they', 'their', 'them', 'very', 'good',
  'great', 'nice', 'food', 'place', 'here', 'there', 'from', 'just', 'been',
  'you', 'your', 'our', 'out', 'all', 'one', 'too', 'also', 'can', 'will',
  'about', 'when', 'what', 'which', 'some', 'more', 'only', 'really', 'even',
  'ordered', 'order', 'visited', 'restaurant', 'mane', 'thindi', 'bangalore',
]);

const ASPECT_GROUPS = [
  { key: 'food', label: 'Food', aspects: ['Food Quality'] },
  { key: 'taste', label: 'Taste', aspects: ['Taste'] },
  { key: 'service', label: 'Service', aspects: ['Staff Behaviour', 'Waiting Time', 'Delivery'] },
  { key: 'cleanliness', label: 'Cleanliness', aspects: ['Cleanliness'] },
  { key: 'price', label: 'Price', aspects: ['Price'] },
  { key: 'ambience', label: 'Ambience', aspects: ['Ambience'] },
];

function extractTopKeywords(reviews, sentiment, limit = 6) {
  const counts = new Map();
  for (const r of reviews) {
    if (r.sentiment !== sentiment) continue;
    const words = (r.text || '').toLowerCase().match(/[a-z]{4,}/g) || [];
    for (const w of words) {
      if (STOPWORDS.has(w)) continue;
      counts.set(w, (counts.get(w) || 0) + 1);
    }
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([word, count]) => ({ word, count }));
}

function computeAspectStats(reviews) {
  return ASPECT_GROUPS.map((grp) => {
    const matched = reviews.filter(
      (r) => Array.isArray(r.aspects) && r.aspects.some((a) => grp.aspects.includes(a))
    );
    if (!matched.length) {
      return {
        key: grp.key,
        label: grp.label,
        count: 0,
        avgRating: null,
        positive: 0,
        neutral: 0,
        negative: 0,
        positivePct: null,
      };
    }
    const avg =
      matched.reduce((sum, r) => sum + Number(r.rating ?? 0), 0) / matched.length;
    const pos = matched.filter((r) => r.sentiment === 'Positive').length;
    const neu = matched.filter((r) => r.sentiment === 'Neutral').length;
    const neg = matched.filter((r) => r.sentiment === 'Negative').length;
    return {
      key: grp.key,
      label: grp.label,
      count: matched.length,
      avgRating: Number(avg.toFixed(1)),
      positive: pos,
      neutral: neu,
      negative: neg,
      positivePct: Math.round((pos / matched.length) * 100),
    };
  });
}

function toQuote(r) {
  return {
    id: r.id,
    rating: `${Number(r.rating ?? 0).toFixed(1)}★`,
    quote: r.text.length > 180 ? `${r.text.slice(0, 177).trim()}...` : r.text,
  };
}

function buildSuggestions(summary, aspectStats, menu) {
  const suggestions = [];
  const complained = summary?.complainedAspects || [];
  if (complained.length > 0) {
    suggestions.push(
      `Prioritize fixing ${complained[0].name} (${complained[0].count} negative mentions).`
    );
  }
  const weakestAspect = [...aspectStats]
    .filter((a) => a.count > 0 && a.avgRating !== null)
    .sort((a, b) => a.avgRating - b.avgRating)[0];
  if (weakestAspect && weakestAspect.avgRating < 4.0) {
    suggestions.push(
      `Review ${weakestAspect.label.toLowerCase()} feedback (avg ${weakestAspect.avgRating}★ across ${weakestAspect.count} mentions).`
    );
  }
  const weakDish = [...(menu?.top_dishes || [])]
    .filter((d) => (d.negative_pct ?? 0) >= 30)
    .sort((a, b) => (b.negative_pct ?? 0) - (a.negative_pct ?? 0))[0];
  if (weakDish) {
    suggestions.push(
      `Inspect recipe or consistency for "${weakDish.dish_name}" (${weakDish.negative_pct}% negative).`
    );
  }
  const appreciated = summary?.appreciatedAspects || [];
  if (suggestions.length < 2 && appreciated.length > 0) {
    suggestions.push(
      `Highlight ${appreciated[0].name} strength (${appreciated[0].count} positive mentions) in promotions.`
    );
  }
  if (suggestions.length === 0) {
    suggestions.push('Collect more customer reviews to unlock deeper aspect-level recommendations.');
  }
  return suggestions.slice(0, 3);
}

export async function buildReviewAnalysisReport(restaurantId) {
  const dataset = await getRestaurantDataset(restaurantId);
  if (!dataset || !dataset.summary) {
    return { type: 'empty', text: 'Not enough data to analyze reviews for this restaurant.' };
  }
  const { summary, reviews, menu } = dataset;
  const rest = summary.restaurant;
  const totalReviews = rest.totalReviews ?? 0;

  if (totalReviews === 0) {
    return { type: 'empty', text: 'Not enough data: this restaurant has 0 reviews.' };
  }

  const starCounts = [5, 4, 3, 2, 1].map((star) => {
    const bucket = (summary.ratingDistribution || []).find(
      (b) => String(b.star || b.label || '').startsWith(String(star))
    );
    const fallbackCount = reviews.filter((r) => Math.round(Number(r.rating ?? 0)) === star).length;
    return {
      star,
      count: bucket ? bucket.count : fallbackCount,
    };
  });

  const aspectStats = computeAspectStats(reviews);
  const posKeywords = extractTopKeywords(reviews, 'Positive');
  const negKeywords = extractTopKeywords(reviews, 'Negative');
  const topDishes = (menu?.top_dishes || []).slice(0, 5).map((d) => ({
    name: d.dish_name,
    mentions: d.mentions,
    positivePct: d.positive_pct,
  }));

  const sortedByRating = [...reviews].sort((a, b) => Number(b.rating ?? 0) - Number(a.rating ?? 0));
  const bestQuotes = sortedByRating.filter((r) => Number(r.rating ?? 0) >= 3.5).slice(0, 3).map(toQuote);
  const worstQuotes = [...sortedByRating].reverse().filter((r) => Number(r.rating ?? 0) <= 3.0).slice(0, 3).map(toQuote);

  return {
    type: 'analysis',
    restaurantName: rest.shortName || rest.name,
    totalReviews,
    avgRating: Number(rest.avgRating ?? 0).toFixed(1),
    starCounts,
    aspectStats,
    posKeywords,
    negKeywords,
    topDishes,
    bestQuotes,
    worstQuotes,
    suggestions: buildSuggestions(summary, aspectStats, menu),
  };
}

export async function buildSentimentReport(restaurantId) {
  const dataset = await getRestaurantDataset(restaurantId);
  if (!dataset || !dataset.summary) {
    return { type: 'empty', text: 'Not enough data to compute customer sentiment.' };
  }
  const { summary, reviews, menu } = dataset;
  const rest = summary.restaurant;
  const totalReviews = rest.totalReviews ?? 0;

  if (totalReviews === 0) {
    return { type: 'empty', text: 'Not enough data: this restaurant has 0 reviews.' };
  }

  const aspectStats = computeAspectStats(reviews);
  const posReviews = reviews.filter((r) => r.sentiment === 'Positive');
  const negReviews = reviews.filter((r) => r.sentiment === 'Negative');

  const trendPoints = (menu?.dish_trends || []).slice(-6);

  return {
    type: 'sentiment',
    restaurantName: rest.shortName || rest.name,
    totalReviews,
    positivePct: rest.positivePct ?? 0,
    positiveCount: rest.positiveCount ?? 0,
    neutralPct: rest.neutralPct ?? 0,
    neutralCount: rest.neutralCount ?? 0,
    negativePct: rest.negativePct ?? 0,
    negativeCount: rest.negativeCount ?? 0,
    aspectStats,
    happinessReasons: (summary.appreciatedAspects || []).slice(0, 3),
    complaintReasons: (summary.complainedAspects || []).slice(0, 3),
    happinessQuotes: posReviews.slice(0, 2).map(toQuote),
    complaintQuotes: negReviews.slice(0, 2).map(toQuote),
    trendPoints,
    suggestions: buildSuggestions(summary, aspectStats, menu),
  };
}

export async function buildComparisonReport(primaryId, otherIds) {
  const ids = [primaryId, ...otherIds].filter(Boolean);
  const uniqueIds = [...new Set(ids.map(String))];
  if (uniqueIds.length < 2) {
    return { type: 'empty', text: 'Please select at least 1 other restaurant to compare.' };
  }

  const datasets = await Promise.all(uniqueIds.map((id) => getRestaurantDataset(id)));
  const items = datasets
    .filter((d) => d && d.summary)
    .map((d) => {
      const rest = d.summary.restaurant;
      const aspects = computeAspectStats(d.reviews);
      return {
        id: rest.id,
        name: rest.shortName || rest.name,
        totalReviews: rest.totalReviews ?? 0,
        avgRating: Number(rest.avgRating ?? 0),
        positivePct: rest.positivePct ?? 0,
        negativePct: rest.negativePct ?? 0,
        aspects,
        strengths: (d.summary.appreciatedAspects || []).slice(0, 2).map((a) => `${a.name} (${a.count})`),
        weaknesses: (d.summary.complainedAspects || []).slice(0, 2).map((a) => `${a.name} (${a.count})`),
      };
    });

  if (items.length < 2) {
    return { type: 'empty', text: 'Not enough data to compare the selected restaurants.' };
  }

  const aspectWinners = ASPECT_GROUPS.map((grp) => {
    const candidates = items
      .map((item) => {
        const st = item.aspects.find((a) => a.key === grp.key);
        return { name: item.name, st };
      })
      .filter((c) => c.st && c.st.count > 0 && c.st.avgRating !== null);

    if (candidates.length < 2) {
      return { label: grp.label, winner: 'Not enough data', reason: '' };
    }
    candidates.sort((a, b) => b.st.avgRating - a.st.avgRating || b.st.positivePct - a.st.positivePct);
    const best = candidates[0];
    const second = candidates[1];
    if (best.st.avgRating === second.st.avgRating && best.st.positivePct === second.st.positivePct) {
      return {
        label: grp.label,
        winner: 'Tie',
        reason: `Both average ${best.st.avgRating}★ (${best.st.positivePct}% positive).`,
      };
    }
    return {
      label: grp.label,
      winner: best.name,
      reason: `${best.st.avgRating}★ (${best.st.positivePct}% positive) vs ${second.st.avgRating}★ (${second.st.positivePct}% positive).`,
    };
  });

  const primary = items[0];
  const leader = [...items].sort((a, b) => b.avgRating - a.avgRating)[0];
  const suggestions = [];
  if (leader.id !== primary.id) {
    suggestions.push(
      `Close the ${(leader.avgRating - primary.avgRating).toFixed(1)}★ rating gap with ${leader.name} by focusing on your top complaint areas.`
    );
  } else {
    suggestions.push(`Maintain your rating lead (${primary.avgRating.toFixed(1)}★) by protecting your top strengths.`);
  }
  if (primary.weaknesses.length > 0) {
    suggestions.push(`Address ${primary.weaknesses[0]} to improve sentiment against competitors.`);
  }
  const lostAspect = aspectWinners.find((w) => w.winner !== 'Not enough data' && w.winner !== 'Tie' && w.winner !== primary.name);
  if (lostAspect) {
    suggestions.push(`Benchmark ${lostAspect.label} against ${lostAspect.winner} (${lostAspect.reason}).`);
  }

  return {
    type: 'comparison',
    items,
    aspectWinners,
    suggestions: suggestions.slice(0, 3),
  };
}

const ASPECT_ACTION_GUIDE = {
  'Food Quality': {
    whatToDo: 'Standardize prep temperatures, batch freshness checks, and plating inspection before dispatch.',
    howToCheck: 'Monitor Food Quality positive % in Sentiment Analysis and weekly Reports over the next 2–4 weeks.',
  },
  Taste: {
    whatToDo: 'Audit seasoning consistency and top-complained dishes in Menu Intelligence with kitchen leads.',
    howToCheck: 'Track dish-level negative % in Menu Intelligence and aim for fewer Taste complaints in new reviews.',
  },
  'Staff Behaviour': {
    whatToDo: 'Run a brief hospitality & peak-hour communication refresher and acknowledge negative feedback politely.',
    howToCheck: 'Check Staff Behaviour sentiment in Reviews and target a higher positive % in the next monthly report.',
  },
  'Waiting Time': {
    whatToDo: 'Streamline peak-hour order queue, prep bottlenecks, and set clear wait-time expectations.',
    howToCheck: 'Track Waiting Time complaint counts in Reviews and compare period-over-period in Reports.',
  },
  Delivery: {
    whatToDo: 'Verify packaging seals, handoff speed, and courier coordination for hot/crispy items.',
    howToCheck: 'Filter Reviews by Delivery aspect and confirm negative delivery mentions trend downward.',
  },
  Price: {
    whatToDo: 'Review portion-to-price perception on criticized items and highlight value combos.',
    howToCheck: 'Monitor Price aspect sentiment and overall average rating after menu/portion adjustments.',
  },
  Cleanliness: {
    whatToDo: 'Enforce hourly dining-area, table, and washroom hygiene checklists during busy shifts.',
    howToCheck: 'Verify zero new Cleanliness complaints in Review Explorer over the next 30 days.',
  },
  Ambience: {
    whatToDo: 'Improve seating comfort, noise control, and lighting during peak dining hours.',
    howToCheck: 'Track Ambience mentions and rating distribution shifts in Overview.',
  },
};

export async function buildOwnerGuidanceReport(restaurantId) {
  const [dataset, competitorsRes] = await Promise.all([
    getRestaurantDataset(restaurantId),
    fetchCompetitorsApi(restaurantId).catch(() => []),
  ]);

  if (!dataset || !dataset.summary) {
    return { type: 'empty', text: "I don't have that in my dataset for this restaurant." };
  }

  const { summary, reviews, recommendations } = dataset;
  const rest = summary.restaurant;
  const totalReviews = rest.totalReviews ?? 0;

  if (totalReviews === 0) {
    return { type: 'empty', text: "I don't have that in my dataset: this restaurant has 0 reviews." };
  }

  const negReviews = reviews.filter((r) => r.sentiment === 'Negative');
  const complained = summary.complainedAspects || [];

  const actionPlan = complained.slice(0, 4).map((asp) => {
    const count = asp.count ?? 0;
    const priority = count >= 5 ? 'High' : count >= 2 ? 'Medium' : 'Low';
    const matchingEvidence = negReviews
      .filter((r) => Array.isArray(r.aspects) && r.aspects.includes(asp.name))
      .slice(0, 2)
      .map(toQuote);
    const recMatch = recommendations.find(
      (rec) => (rec.aspect || '').toLowerCase() === asp.name.toLowerCase()
    );
    const guide = ASPECT_ACTION_GUIDE[asp.name] || {
      whatToDo: `Review customer feedback mentioning ${asp.name} and resolve recurring root causes.`,
      howToCheck: `Track ${asp.name} negative mentions in Reviews and Reports over the next 30 days.`,
    };
    return {
      problem: `${asp.name} (${count} complaint${count === 1 ? '' : 's'})`,
      priority,
      evidence: matchingEvidence.length ? matchingEvidence : negReviews.slice(0, 1).map(toQuote),
      whatToDo: recMatch ? `${recMatch.title}: ${recMatch.description}` : guide.whatToDo,
      howToCheck: guide.howToCheck,
    };
  });

  const comps = Array.isArray(competitorsRes) ? competitorsRes : [];
  const selfComp = comps.find((c) => c.is_self);
  const nearbyPeers = comps
    .filter((c) => !c.is_self)
    .sort((a, b) => Number(b.avg_rating) - Number(a.avg_rating))
    .slice(0, 4);

  const learnings = [];
  if (nearbyPeers.length > 0 && selfComp) {
    const topPeer = nearbyPeers[0];
    const ratingDiff = Number(topPeer.avg_rating) - Number(selfComp.avg_rating);
    if (ratingDiff > 0) {
      learnings.push(
        `${topPeer.name} leads nearby peers at ${Number(topPeer.avg_rating).toFixed(1)}★ (${topPeer.positive_pct}% positive) — ${ratingDiff.toFixed(1)}★ ahead of ${selfComp.name}.`
      );
    } else {
      learnings.push(
        `${selfComp.name} leads or ties nearby peers at ${Number(selfComp.avg_rating).toFixed(1)}★ (${selfComp.positive_pct}% positive).`
      );
    }
    const highestPosPeer = [...nearbyPeers].sort((a, b) => (b.positive_pct ?? 0) - (a.positive_pct ?? 0))[0];
    if (highestPosPeer && (highestPosPeer.positive_pct ?? 0) > (selfComp.positive_pct ?? 0)) {
      learnings.push(
        `Benchmark ${highestPosPeer.name}'s consistency (${highestPosPeer.positive_pct}% positive across ${highestPosPeer.review_count} reviews).`
      );
    }
  }

  return {
    type: 'guidance',
    restaurantName: rest.shortName || rest.name,
    avgRating: Number(rest.avgRating ?? 0).toFixed(1),
    totalReviews,
    actionPlan,
    nearbyPeers,
    learnings,
  };
}
