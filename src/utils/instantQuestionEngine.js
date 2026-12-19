import {
  fetchCompetitorsApi,
  fetchDashboardSummaryApi,
  fetchMenuDashboardApi,
  fetchRecommendationsApi,
  fetchReviewsApi,
} from '../api/client';

export const OWNER_VOICE_QUESTIONS = [
  { id: 'owner_reviews', label: 'How are my reviews?', labelKn: 'ನನ್ನ ರಿವ್ಯೂಗಳು ಹೇಗಿವೆ?' },
  { id: 'owner_improve', label: 'What should I improve?', labelKn: 'ನಾನು ಏನು ಸುಧಾರಿಸಬೇಕು?' },
  { id: 'owner_negative', label: 'How do I manage negative reviews?', labelKn: 'ಋಣಾತ್ಮಕ ರಿವ್ಯೂಗಳನ್ನು ಹೇಗೆ ನಿರ್ವಹಿಸಬೇಕು?' },
  { id: 'owner_recommend', label: 'What do you recommend for my restaurant?', labelKn: 'ನನ್ನ ರೆಸ್ಟೋರೆಂಟ್‌ಗೆ ನಿಮ್ಮ ಸಲಹೆ ಏನು?' },
  { id: 'owner_competitors', label: 'How do I compare with competitors?', labelKn: 'ಪ್ರತಿಸ್ಪರ್ಧಿಗಳೊಂದಿಗೆ ನನ್ನ ಹೋಲಿಕೆ ಹೇಗಿದೆ?' },
  { id: 'owner_food', label: 'How is my food quality?', labelKn: 'ನನ್ನ ಆಹಾರದ ಗುಣಮಟ್ಟ ಹೇಗಿದೆ?' },
  { id: 'owner_clean', label: 'How clean is my restaurant?', labelKn: 'ನನ್ನ ರೆಸ್ಟೋರೆಂಟ್ ಎಷ್ಟು ಸ್ವಚ್ಛವಾಗಿದೆ?' },
];

export const QUESTION_GROUPS = [
  {
    heading: 'Food',
    headingKn: 'ಆಹಾರ',
    questions: [
      { id: 'dishes_liked', label: 'Which dishes do customers like the most?', labelKn: 'ಗ್ರಾಹಕರಿಗೆ ಯಾವ ತಿಂಡಿಗಳು ಹೆಚ್ಚು ಇಷ್ಟ?' },
      { id: 'dishes_complaints', label: 'Which dishes get complaints?', labelKn: 'ಯಾವ ತಿಂಡಿಗಳ ಬಗ್ಗೆ ದೂರುಗಳಿವೆ?' },
      { id: 'taste_freshness', label: 'How are the taste and freshness?', labelKn: 'ರುಚಿ ಮತ್ತು ತಾಜಾತನ ಹೇಗಿದೆ?' },
      { id: 'portions', label: 'Are the portions enough?', labelKn: 'ಆಹಾರದ ಪ್ರಮಾಣ ಸಾಕಾಗುತ್ತದೆಯೇ?' },
    ],
  },
  {
    heading: 'Service',
    headingKn: 'ಸೇವೆ',
    questions: [
      { id: 'staff_behaviour', label: 'How is the staff behaviour?', labelKn: 'ಸಿಬ್ಬಂದಿಯ ವರ್ತನೆ ಹೇಗಿದೆ?' },
      { id: 'service_fast', label: 'Is the service fast?', labelKn: 'ಸೇವೆ ವೇಗವಾಗಿದೆಯೇ?' },
      { id: 'waiting_time', label: 'Are there complaints about waiting time?', labelKn: 'ಕಾಯುವ ಸಮಯದ ಬಗ್ಗೆ ದೂರುಗಳಿವೆಯೇ?' },
    ],
  },
  {
    heading: 'Place and price',
    headingKn: 'ಸ್ಥಳ ಮತ್ತು ಬೆಲೆ',
    questions: [
      { id: 'cleanliness', label: 'How is the cleanliness?', labelKn: 'ಶುಚಿತ್ವ ಹೇಗಿದೆ?' },
      { id: 'seating_ambience', label: 'How are the seating and ambience?', labelKn: 'ಆಸನ ಮತ್ತು ವಾತಾವರಣ ಹೇಗಿದೆ?' },
      { id: 'parking', label: 'Is parking mentioned?', labelKn: 'ಪಾರ್ಕಿಂಗ್ ಬಗ್ಗೆ ಉಲ್ಲೇಖವಿದೆಯೇ?' },
      { id: 'value_for_money', label: 'Is it value for money?', labelKn: 'ಬೆಲೆಗೆ ತಕ್ಕ ಮೌಲ್ಯವಿದೆಯೇ?' },
    ],
  },
  {
    heading: 'Overall',
    headingKn: 'ಒಟ್ಟಾರೆ',
    questions: [
      { id: 'appreciate_most', label: 'What do customers appreciate the most?', labelKn: 'ಗ್ರಾಹಕರು ಹೆಚ್ಚು ಮೆಚ್ಚುವುದು ಏನು?' },
      { id: 'main_complaints', label: 'What are the main complaints?', labelKn: 'ಮುಖ್ಯ ದೂರುಗಳು ಯಾವುವು?' },
      { id: 'overall_sentiment', label: 'What is the overall sentiment?', labelKn: 'ಒಟ್ಟಾರೆ ಭಾವನೆ ಹೇಗಿದೆ?' },
      { id: 'average_rating', label: 'What is the average rating?', labelKn: 'ಸರಾಸರಿ ರೇಟಿಂಗ್ ಎಷ್ಟು?' },
      { id: 'improved_first', label: 'What should be improved first?', labelKn: 'ಮೊದಲು ಏನು ಸುಧಾರಿಸಬೇಕು?' },
    ],
  },
];

// In-memory caches keyed by restaurantId
const datasetCache = new Map();
const answerCache = new Map();

export async function getRestaurantDataset(restaurantId) {
  if (!restaurantId) return null;
  const key = String(restaurantId);
  if (datasetCache.has(key)) {
    return datasetCache.get(key);
  }

  const [summaryRes, reviewsRes, menuRes, recsRes] = await Promise.allSettled([
    fetchDashboardSummaryApi(restaurantId),
    fetchReviewsApi({ restaurantId, page: 1, pageSize: 100, sortBy: 'rating', sortOrder: 'desc' }),
    fetchMenuDashboardApi(restaurantId),
    fetchRecommendationsApi(restaurantId),
  ]);

  const data = {
    summary: summaryRes.status === 'fulfilled' ? summaryRes.value : null,
    reviews: reviewsRes.status === 'fulfilled' ? reviewsRes.value?.items || [] : [],
    menu: menuRes.status === 'fulfilled' ? menuRes.value : null,
    recommendations: recsRes.status === 'fulfilled' ? recsRes.value?.items || [] : [],
  };

  datasetCache.set(key, data);
  return data;
}

function toQuotes(reviews, limit = 2) {
  return reviews.slice(0, limit).map((r) => ({
    id: r.id,
    rating: `${Number(r.rating ?? 0).toFixed(1)}★`,
    quote: r.text.length > 180 ? `${r.text.slice(0, 177).trim()}...` : r.text,
  }));
}

function matchByKeywordsOrAspect(reviews, keywords, aspectNames = []) {
  return reviews.filter((r) => {
    const lower = (r.text || '').toLowerCase();
    const hasKw = keywords.some((kw) => lower.includes(kw));
    const hasAsp =
      aspectNames.length > 0 &&
      Array.isArray(r.aspects) &&
      r.aspects.some((a) => aspectNames.includes(a));
    return hasKw || hasAsp;
  });
}

function computeTopicAnswer(questionId, dataset) {
  const { summary, reviews, menu, recommendations } = dataset;
  const rest = summary?.restaurant;
  const totalReviews = rest?.totalReviews ?? reviews.length;

  if (!reviews.length && totalReviews === 0) {
    return {
      text: 'No reviews mention this yet.',
      quotes: [],
    };
  }

  switch (questionId) {
    case 'dishes_liked': {
      const topDishes = (menu?.top_dishes || []).filter((d) => (d.positive_pct ?? 0) >= 50);
      const posReviews = reviews.filter((r) => r.sentiment === 'Positive');
      if (topDishes.length > 0) {
        const names = topDishes
          .slice(0, 3)
          .map((d) => `${d.dish_name} (${d.positive_pct}% positive, ${d.mentions} mentions)`)
          .join(', ');
        return {
          text: `Most liked dishes from reviews: ${names}.`,
          quotes: toQuotes(posReviews.length ? posReviews : reviews),
        };
      }
      if (!posReviews.length) {
        return { text: 'No reviews mention this yet.', quotes: [] };
      }
      return {
        text: `${posReviews.length} positive review(s) highlight dishes customers enjoyed.`,
        quotes: toQuotes(posReviews),
      };
    }

    case 'dishes_complaints': {
      const complainedDishes = (menu?.top_dishes || []).filter((d) => (d.negative_pct ?? 0) > 0);
      const negReviews = reviews.filter((r) => r.sentiment === 'Negative');
      if (complainedDishes.length > 0) {
        const sorted = [...complainedDishes].sort((a, b) => (b.negative_pct ?? 0) - (a.negative_pct ?? 0));
        const names = sorted
          .slice(0, 3)
          .map((d) => `${d.dish_name} (${d.negative_pct}% negative)`)
          .join(', ');
        return {
          text: `Dishes with negative feedback: ${names}.`,
          quotes: toQuotes(negReviews.length ? negReviews : reviews),
        };
      }
      if (!negReviews.length) {
        return { text: 'No reviews mention this yet.', quotes: [] };
      }
      return {
        text: `${negReviews.length} negative review(s) mention food or dish complaints.`,
        quotes: toQuotes(negReviews),
      };
    }

    case 'taste_freshness': {
      const matched = matchByKeywordsOrAspect(
        reviews,
        ['taste', 'tasty', 'flavor', 'flavour', 'fresh', 'stale', 'cold', 'delicious', 'yummy', 'bland'],
        ['Taste', 'Food Quality']
      );
      if (!matched.length) return { text: 'No reviews mention this yet.', quotes: [] };
      const pos = matched.filter((r) => r.sentiment === 'Positive').length;
      const neg = matched.filter((r) => r.sentiment === 'Negative').length;
      return {
        text: `${matched.length} review(s) mention taste or freshness (${pos} positive, ${neg} negative).`,
        quotes: toQuotes(matched),
      };
    }

    case 'portions': {
      const matched = matchByKeywordsOrAspect(
        reviews,
        ['portion', 'quantity', 'serving', 'filling', 'small', 'less', 'generous', 'huge', 'enough']
      );
      if (!matched.length) return { text: 'No reviews mention this yet.', quotes: [] };
      const pos = matched.filter((r) => r.sentiment === 'Positive').length;
      const neg = matched.filter((r) => r.sentiment === 'Negative').length;
      return {
        text: `${matched.length} review(s) mention portion size or quantity (${pos} positive, ${neg} negative).`,
        quotes: toQuotes(matched),
      };
    }

    case 'staff_behaviour': {
      const matched = matchByKeywordsOrAspect(
        reviews,
        ['staff', 'waiter', 'server', 'manager', 'behaviour', 'behavior', 'polite', 'rude', 'friendly', 'courteous'],
        ['Staff Behaviour']
      );
      if (!matched.length) return { text: 'No reviews mention this yet.', quotes: [] };
      const pos = matched.filter((r) => r.sentiment === 'Positive').length;
      const neg = matched.filter((r) => r.sentiment === 'Negative').length;
      return {
        text: `${matched.length} review(s) comment on staff behaviour (${pos} positive, ${neg} negative).`,
        quotes: toQuotes(matched),
      };
    }

    case 'service_fast': {
      const matched = matchByKeywordsOrAspect(
        reviews,
        ['service', 'fast', 'quick', 'prompt', 'slow', 'speed', 'efficient'],
        ['Staff Behaviour', 'Delivery']
      );
      if (!matched.length) return { text: 'No reviews mention this yet.', quotes: [] };
      const pos = matched.filter((r) => r.sentiment === 'Positive').length;
      const neg = matched.filter((r) => r.sentiment === 'Negative').length;
      return {
        text: `${matched.length} review(s) mention service speed (${pos} positive, ${neg} negative).`,
        quotes: toQuotes(matched),
      };
    }

    case 'waiting_time': {
      const matched = matchByKeywordsOrAspect(
        reviews,
        ['wait', 'waiting', 'delay', 'late', 'queue', 'crowded', 'slow', 'minutes', 'long time'],
        ['Waiting Time']
      );
      if (!matched.length) return { text: 'No reviews mention this yet.', quotes: [] };
      const neg = matched.filter((r) => r.sentiment === 'Negative').length;
      return {
        text: `${matched.length} review(s) mention waiting time or delays (${neg} negative).`,
        quotes: toQuotes(matched.filter((r) => r.sentiment === 'Negative').length ? matched.filter((r) => r.sentiment === 'Negative') : matched),
      };
    }

    case 'cleanliness': {
      const matched = matchByKeywordsOrAspect(
        reviews,
        ['clean', 'cleanliness', 'hygiene', 'hygienic', 'dirty', 'neat', 'tidy', 'washroom', 'kitchen'],
        ['Cleanliness']
      );
      if (!matched.length) return { text: 'No reviews mention this yet.', quotes: [] };
      const pos = matched.filter((r) => r.sentiment === 'Positive').length;
      const neg = matched.filter((r) => r.sentiment === 'Negative').length;
      return {
        text: `${matched.length} review(s) mention cleanliness or hygiene (${pos} positive, ${neg} negative).`,
        quotes: toQuotes(matched),
      };
    }

    case 'seating_ambience': {
      const matched = matchByKeywordsOrAspect(
        reviews,
        ['ambience', 'ambiance', 'seating', 'seat', 'table', 'standing', 'space', 'crowd', 'decor', 'interior', 'noise', 'loud'],
        ['Ambience']
      );
      if (!matched.length) return { text: 'No reviews mention this yet.', quotes: [] };
      const pos = matched.filter((r) => r.sentiment === 'Positive').length;
      const neg = matched.filter((r) => r.sentiment === 'Negative').length;
      return {
        text: `${matched.length} review(s) mention seating or ambience (${pos} positive, ${neg} negative).`,
        quotes: toQuotes(matched),
      };
    }

    case 'parking': {
      const matched = matchByKeywordsOrAspect(reviews, ['parking', 'park', 'valet', 'car', 'bike']);
      if (!matched.length) return { text: 'No reviews mention this yet.', quotes: [] };
      const neg = matched.filter((r) => r.sentiment === 'Negative').length;
      return {
        text: `${matched.length} review(s) mention parking (${neg} negative).`,
        quotes: toQuotes(matched),
      };
    }

    case 'value_for_money': {
      const matched = matchByKeywordsOrAspect(
        reviews,
        ['price', 'pricing', 'cost', 'expensive', 'cheap', 'affordable', 'worth', 'value', 'money', 'overpriced', 'budget'],
        ['Price']
      );
      if (!matched.length) return { text: 'No reviews mention this yet.', quotes: [] };
      const pos = matched.filter((r) => r.sentiment === 'Positive').length;
      const neg = matched.filter((r) => r.sentiment === 'Negative').length;
      return {
        text: `${matched.length} review(s) mention pricing or value for money (${pos} positive, ${neg} negative).`,
        quotes: toQuotes(matched),
      };
    }

    case 'appreciate_most': {
      const appreciated = summary?.appreciatedAspects || [];
      const posReviews = reviews.filter((r) => r.sentiment === 'Positive');
      if (appreciated.length > 0) {
        const top = appreciated
          .slice(0, 3)
          .map((a) => `${a.name} (${a.count} mentions)`)
          .join(', ');
        return {
          text: `Top appreciated aspects: ${top}.`,
          quotes: toQuotes(posReviews.length ? posReviews : reviews),
        };
      }
      if (!posReviews.length) return { text: 'No reviews mention this yet.', quotes: [] };
      return {
        text: `Customers left ${posReviews.length} positive review(s) highlighting good experiences.`,
        quotes: toQuotes(posReviews),
      };
    }

    case 'main_complaints': {
      const complained = summary?.complainedAspects || [];
      const negReviews = reviews.filter((r) => r.sentiment === 'Negative');
      if (complained.length > 0) {
        const top = complained
          .slice(0, 3)
          .map((a) => `${a.name} (${a.count} complaints)`)
          .join(', ');
        return {
          text: `Main complaint areas: ${top}.`,
          quotes: toQuotes(negReviews.length ? negReviews : reviews),
        };
      }
      if (!negReviews.length) return { text: 'No reviews mention this yet.', quotes: [] };
      return {
        text: `There are ${negReviews.length} negative review(s) in the current dataset.`,
        quotes: toQuotes(negReviews),
      };
    }

    case 'overall_sentiment': {
      const pos = rest?.positivePct ?? 0;
      const neu = rest?.neutralPct ?? 0;
      const neg = rest?.negativePct ?? 0;
      return {
        text: `Across ${totalReviews.toLocaleString()} reviews: ${pos}% Positive, ${neu}% Neutral, and ${neg}% Negative.`,
        quotes: toQuotes(reviews),
      };
    }

    case 'average_rating': {
      const avg = rest?.avgRating ?? 0;
      return {
        text: `Average rating is ${Number(avg).toFixed(1)} / 5.0 across ${totalReviews.toLocaleString()} reviews.`,
        quotes: toQuotes(reviews),
      };
    }

    case 'improved_first': {
      if (recommendations.length > 0) {
        const top = recommendations[0];
        const negReviews = reviews.filter((r) => r.sentiment === 'Negative');
        return {
          text: `Top priority (${top.aspect}): ${top.title} — ${top.description}`,
          quotes: toQuotes(negReviews.length ? negReviews : reviews),
        };
      }
      const complained = summary?.complainedAspects || [];
      const negReviews = reviews.filter((r) => r.sentiment === 'Negative');
      if (complained.length > 0) {
        return {
          text: `Start by addressing ${complained[0].name} (${complained[0].count} negative mentions).`,
          quotes: toQuotes(negReviews.length ? negReviews : reviews),
        };
      }
      return { text: 'No reviews mention this yet.', quotes: [] };
    }

    default:
      return { text: 'No reviews mention this yet.', quotes: [] };
  }
}

export async function getInstantQuestionAnswer(restaurantId, questionId, lang = 'en') {
  if (!restaurantId) {
    return {
      text: lang === 'kn' ? 'ದಯವಿಟ್ಟು ಮೊದಲು ಒಂದು ರೆಸ್ಟೋರೆಂಟ್ ಆಯ್ಕೆಮಾಡಿ.' : 'Please select a restaurant first.',
      quotes: [],
    };
  }
  const cacheKey = `${restaurantId}:${lang}:${questionId}`;
  if (answerCache.has(cacheKey)) {
    return answerCache.get(cacheKey);
  }
  const dataset = await getRestaurantDataset(restaurantId);
  const enResult = computeTopicAnswer(questionId, dataset);
  if (lang !== 'kn') {
    answerCache.set(cacheKey, enResult);
    return enResult;
  }

  const knText =
    enResult.text === 'No reviews mention this yet.'
      ? 'ನನ್ನ ಡೇಟಾಸೆಟ್‌ನಲ್ಲಿ ಇದಕ್ಕೆ ಮಾಹಿತಿ ಇಲ್ಲ.'
      : toSimpleKannadaTopicText(questionId, dataset, enResult.text);
  const result = { text: knText, quotes: enResult.quotes };
  answerCache.set(cacheKey, result);
  return result;
}

function toSimpleKannadaTopicText(questionId, dataset, fallbackText) {
  const { summary, reviews, menu } = dataset || {};
  const rest = summary?.restaurant;
  const total = rest?.totalReviews ?? reviews?.length ?? 0;

  switch (questionId) {
    case 'overall_sentiment':
      return `ಒಟ್ಟು ${total} ವಿಮರ್ಶೆಗಳಲ್ಲಿ: ${rest?.positivePct ?? 0}% ಧನಾತ್ಮಕ, ${rest?.neutralPct ?? 0}% ತಟಸ್ಥ ಮತ್ತು ${rest?.negativePct ?? 0}% ಋಣಾತ್ಮಕ.`;
    case 'average_rating':
      return `ಒಟ್ಟು ${total} ವಿಮರ್ಶೆಗಳ ಆಧಾರದ ಮೇಲೆ ಸರಾಸರಿ ರೇಟಿಂಗ್ ${Number(rest?.avgRating ?? 0).toFixed(1)} / 5.0 ಆಗಿದೆ.`;
    case 'appreciate_most': {
      const top = (summary?.appreciatedAspects || []).slice(0, 3).map((a) => `${a.name} (${a.count})`).join(', ');
      return top ? `ಗ್ರಾಹಕರು ಹೆಚ್ಚು ಮೆಚ್ಚುವ ಅಂಶಗಳು: ${top}.` : fallbackText;
    }
    case 'main_complaints': {
      const top = (summary?.complainedAspects || []).slice(0, 3).map((a) => `${a.name} (${a.count})`).join(', ');
      return top ? `ಮುಖ್ಯ ದೂರುಗಳಿರುವ ಅಂಶಗಳು: ${top}.` : fallbackText;
    }
    case 'dishes_liked': {
      const top = (menu?.top_dishes || []).filter((d) => (d.positive_pct ?? 0) >= 50).slice(0, 3).map((d) => `${d.dish_name} (${d.positive_pct}% ಧನಾತ್ಮಕ)`).join(', ');
      return top ? `ಗ್ರಾಹಕರಿಗೆ ಹೆಚ್ಚು ಇಷ್ಟವಾದ ತಿಂಡಿಗಳು: ${top}.` : fallbackText;
    }
    case 'dishes_complaints': {
      const bad = (menu?.top_dishes || []).filter((d) => (d.negative_pct ?? 0) > 0).slice(0, 3).map((d) => `${d.dish_name} (${d.negative_pct}% ಋಣಾತ್ಮಕ)`).join(', ');
      return bad ? `ದೂರುಗಳಿರುವ ತಿಂಡಿಗಳು: ${bad}.` : fallbackText;
    }
    default:
      return `${rest?.shortName || rest?.name || 'ಈ ರೆಸ್ಟೋರೆಂಟ್'} ವಿಮರ್ಶೆಗಳ ಆಧಾರದ ಮೇಲೆ: ${fallbackText}`;
  }
}

export async function getOwnerVoiceAnswer(restaurantId, questionId, lang = 'en') {
  if (!restaurantId) {
    const msg = lang === 'kn' ? 'ದಯವಿಟ್ಟು ಮೊದಲು ಒಂದು ರೆಸ್ಟೋರೆಂಟ್ ಆಯ್ಕೆಮಾಡಿ.' : 'Please select a restaurant first.';
    return { text: msg, spokenSummary: msg, quotes: [] };
  }
  const cacheKey = `${restaurantId}:voice:${lang}:${questionId}`;
  if (answerCache.has(cacheKey)) {
    return answerCache.get(cacheKey);
  }

  const dataset = await getRestaurantDataset(restaurantId);
  const { summary, reviews, recommendations } = dataset || {};
  const rest = summary?.restaurant;
  const totalReviews = rest?.totalReviews ?? 0;

  let result;
  if (!rest || totalReviews === 0) {
    result = {
      text: 'There is not enough review data for this restaurant yet.',
      spokenSummary: 'There is not enough review data for this restaurant yet.',
      quotes: [],
    };
    answerCache.set(cacheKey, result);
    return result;
  }

  switch (questionId) {
    case 'owner_reviews': {
      const avg = Number(rest.avgRating ?? 0).toFixed(1);
      const pos = rest.positivePct ?? 0;
      const neg = rest.negativePct ?? 0;
      const text = `You have ${totalReviews.toLocaleString()} reviews with an average rating of ${avg} out of 5. ${pos}% are positive and ${neg}% are negative.`;
      result = { text, spokenSummary: text, quotes: toQuotes(reviews) };
      break;
    }

    case 'owner_improve': {
      const complained = summary?.complainedAspects || [];
      const negReviews = reviews.filter((r) => r.sentiment === 'Negative');
      if (!complained.length && !negReviews.length) {
        result = {
          text: 'There are not enough negative reviews to identify specific improvement areas yet.',
          spokenSummary: 'There are not enough negative reviews to identify specific improvement areas yet.',
          quotes: [],
        };
      } else {
        const topList = complained.slice(0, 3).map((c) => `${c.name} (${c.count})`).join(', ');
        const text = complained.length
          ? `Your top areas to improve are: ${topList}.`
          : `You have ${negReviews.length} negative review(s) to review for improvements.`;
        result = { text, spokenSummary: text, quotes: toQuotes(negReviews) };
      }
      break;
    }

    case 'owner_negative': {
      const negReviews = reviews.filter((r) => r.sentiment === 'Negative');
      const complained = summary?.complainedAspects || [];
      if (!negReviews.length) {
        result = {
          text: 'There are no negative reviews in the current dataset for this restaurant.',
          spokenSummary: 'There are no negative reviews in the current dataset for this restaurant.',
          quotes: [],
        };
      } else {
        const focus = complained.length ? complained[0].name : 'the raised issue';
        const text = `You have ${negReviews.length} negative review(s) (${rest.negativePct ?? 0}%). Respond promptly, acknowledge ${focus}, and share concrete fixes with guests.`;
        result = { text, spokenSummary: text, quotes: toQuotes(negReviews) };
      }
      break;
    }

    case 'owner_recommend': {
      if (recommendations?.length) {
        const top = recommendations.slice(0, 2);
        const text = top.map((r, i) => `${i + 1}. ${r.title}: ${r.description}`).join('\n');
        const spokenSummary = `My top recommendation is ${top[0].title}. ${top[0].description}`;
        const negReviews = reviews.filter((r) => r.sentiment === 'Negative');
        result = { text, spokenSummary, quotes: toQuotes(negReviews.length ? negReviews : reviews) };
      } else {
        result = {
          text: 'Not enough review data to generate specific recommendations yet.',
          spokenSummary: 'Not enough review data to generate specific recommendations yet.',
          quotes: [],
        };
      }
      break;
    }

    case 'owner_competitors': {
      try {
        const comps = await fetchCompetitorsApi(restaurantId);
        const self = comps.find((c) => c.is_self) || comps[0];
        const peers = comps.filter((c) => !c.is_self);
        if (!self || !peers.length) {
          result = {
            text: 'Not enough competitor data available for comparison yet.',
            spokenSummary: 'Not enough competitor data available for comparison yet.',
            quotes: [],
          };
        } else {
          const sorted = [...comps].sort((a, b) => Number(b.avg_rating) - Number(a.avg_rating));
          const rank = sorted.findIndex((c) => c.is_self) + 1;
          const topPeer = [...peers].sort((a, b) => Number(b.avg_rating) - Number(a.avg_rating))[0];
          const text = `You rank #${rank} of ${comps.length} local restaurants with ${Number(self.avg_rating).toFixed(1)}★ (${self.positive_pct}% positive). Top peer is ${topPeer.name} at ${Number(topPeer.avg_rating).toFixed(1)}★ (${topPeer.positive_pct}% positive).`;
          result = { text, spokenSummary: text, quotes: [] };
        }
      } catch {
        result = {
          text: 'Not enough competitor data available right now.',
          spokenSummary: 'Not enough competitor data available right now.',
          quotes: [],
        };
      }
      break;
    }

    case 'owner_food': {
      const matched = matchByKeywordsOrAspect(
        reviews,
        ['food', 'taste', 'tasty', 'fresh', 'delicious', 'dish', 'meal', 'quality'],
        ['Food Quality', 'Taste']
      );
      if (!matched.length) {
        result = {
          text: 'Not enough reviews mention food quality yet.',
          spokenSummary: 'Not enough reviews mention food quality yet.',
          quotes: [],
        };
      } else {
        const pos = matched.filter((r) => r.sentiment === 'Positive').length;
        const neg = matched.filter((r) => r.sentiment === 'Negative').length;
        const pct = Math.round((pos / matched.length) * 100);
        const text = `Food quality is mentioned in ${matched.length} review(s): ${pct}% positive (${pos} positive, ${neg} negative).`;
        result = { text, spokenSummary: text, quotes: toQuotes(matched) };
      }
      break;
    }

    case 'owner_clean': {
      const matched = matchByKeywordsOrAspect(
        reviews,
        ['clean', 'cleanliness', 'hygiene', 'hygienic', 'dirty', 'neat', 'tidy', 'washroom'],
        ['Cleanliness']
      );
      if (!matched.length) {
        result = {
          text: 'Not enough reviews mention cleanliness yet.',
          spokenSummary: 'Not enough reviews mention cleanliness yet.',
          quotes: [],
        };
      } else {
        const pos = matched.filter((r) => r.sentiment === 'Positive').length;
        const neg = matched.filter((r) => r.sentiment === 'Negative').length;
        const text = `Cleanliness is mentioned in ${matched.length} review(s) (${pos} positive, ${neg} negative).`;
        result = { text, spokenSummary: text, quotes: toQuotes(matched) };
      }
      break;
    }

    default:
      result = {
        text: 'Not enough data to answer that yet.',
        spokenSummary: 'Not enough data to answer that yet.',
        quotes: [],
      };
  }

  if (lang === 'kn') {
    const knMap = {
      owner_reviews: `ನಿಮ್ಮ ರೆಸ್ಟೋರೆಂಟ್‌ಗೆ ಒಟ್ಟು ${totalReviews} ವಿಮರ್ಶೆಗಳಿವೆ. ಸರಾಸರಿ ರೇಟಿಂಗ್ ${Number(rest.avgRating ?? 0).toFixed(1)} ಆಗಿದ್ದು, ${rest.positivePct ?? 0}% ಧನಾತ್ಮಕ ಮತ್ತು ${rest.negativePct ?? 0}% ಋಣಾತ್ಮಕವಾಗಿವೆ.`,
      owner_improve: (summary?.complainedAspects || []).length
        ? `ಸುಧಾರಿಸಬೇಕಾದ ಪ್ರಮುಖ ಅಂಶಗಳು: ${(summary.complainedAspects || []).slice(0, 3).map((c) => `${c.name} (${c.count})`).join(', ')}.`
        : 'ಸುಧಾರಣೆ ಅಂಶಗಳನ್ನು ತೋರಿಸಲು ಸಾಕಷ್ಟು ಋಣಾತ್ಮಕ ವಿಮರ್ಶೆಗಳು ಇಲ್ಲ.',
      owner_negative: `ನಿಮ್ಮಲ್ಲಿ ${reviews.filter((r) => r.sentiment === 'Negative').length} ಋಣಾತ್ಮಕ ವಿಮರ್ಶೆಗಳಿವೆ. ದಯವಿಟ್ಟು ಶೀಘ್ರವಾಗಿ ಪ್ರತಿಕ್ರಿಯಿಸಿ ಮತ್ತು ಗ್ರಾಹಕರ ಸಮಸ್ಯೆಯನ್ನು ಸರಿಪಡಿಸಿ.`,
      owner_recommend: recommendations?.length
        ? `ನನ್ನ ಮುಖ್ಯ ಸಲಹೆ: ${recommendations[0].title} — ${recommendations[0].description}`
        : 'ನಿರ್ದಿಷ್ಟ ಸಲಹೆ ನೀಡಲು ಸಾಕಷ್ಟು ಡೇಟಾ ಇಲ್ಲ.',
      owner_food: `ಆಹಾರದ ಗುಣಮಟ್ಟದ ಬಗ್ಗೆ ವಿಮರ್ಶೆಗಳ ಸಾರಾಂಶ: ${result.text}`,
      owner_clean: `ಶುಚಿತ್ವದ ಬಗ್ಗೆ ವಿಮರ್ಶೆಗಳ ಸಾರಾಂಶ: ${result.text}`,
      owner_competitors: `ಪ್ರತಿಸ್ಪರ್ಧಿಗಳ ಹೋಲಿಕೆ: ${result.text}`,
    };
    const knText = knMap[questionId] || result.text;
    result = { text: knText, spokenSummary: knText, quotes: result.quotes || [] };
  }

  answerCache.set(cacheKey, result);
  return result;
}

export function matchSpokenIntent(transcript) {
  const q = (transcript || '').toLowerCase().trim();
  if (!q) return null;

  if (/(negative|bad|complaint|complain|unhappy|angry|ಋಣಾತ್ಮಕ|ದೂರು)/.test(q) && /manage|handle|deal|respond|reply|ನಿರ್ವಹಿಸ/.test(q)) {
    return { kind: 'owner', id: 'owner_negative' };
  }
  if (/action plan|guidance|how to improve|check improvement|ಕಾರ್ಯ ಯೋಜನೆ/.test(q)) {
    return { kind: 'guidance', id: 'owner_guidance' };
  }
  if (/competitor|compare|versus|\bvs\b|other restaurant|rank|ಪ್ರತಿಸ್ಪರ್ಧಿ|ಹೋಲಿಕೆ/.test(q)) {
    return { kind: 'owner', id: 'owner_competitors' };
  }
  if (/recommend|suggest|advice|what should i do|ಸಲಹೆ|salaha/.test(q)) {
    return { kind: 'owner', id: 'owner_recommend' };
  }
  if (/improve|fix|better|weak|problem|issue|ಸುಧಾರಿಸ|ಸಮಸ್ಯೆ|samasye/.test(q)) {
    return { kind: 'owner', id: 'owner_improve' };
  }
  if (/clean|hygien|neat|dirty|washroom|ಶುಚಿ|ಸ್ವಚ್ಛ|shuchi/.test(q)) {
    return { kind: 'owner', id: 'owner_clean' };
  }
  if (/food quality|how is.*food|quality of food|ಆಹಾರ|ಊಟ|oota|ಗುಣಮಟ್ಟ/.test(q)) {
    return { kind: 'owner', id: 'owner_food' };
  }
  if (/how are my reviews|how.*restaurant doing|summary|overview|ರಿವ್ಯೂಗಳು ಹೇಗಿವೆ|ವಿಮರ್ಶೆ/.test(q)) {
    return { kind: 'owner', id: 'owner_reviews' };
  }
  if (/dish.*like|best dish|favorite|favourite|popular dish|ಇಷ್ಟವಾದ ತಿಂಡಿ/.test(q)) {
    return { kind: 'topic', id: 'dishes_liked' };
  }
  if (/dish.*complain|worst dish/.test(q)) {
    return { kind: 'topic', id: 'dishes_complaints' };
  }
  if (/taste|fresh|ರುಚಿ|ತಾಜಾ|ruchi/.test(q)) {
    return { kind: 'topic', id: 'taste_freshness' };
  }
  if (/portion|quantity|serving|ಪ್ರಮಾಣ/.test(q)) {
    return { kind: 'topic', id: 'portions' };
  }
  if (/staff|waiter|server|behav|ಸಿಬ್ಬಂದಿ|ವರ್ತನೆ/.test(q)) {
    return { kind: 'topic', id: 'staff_behaviour' };
  }
  if (/fast|quick|speed|slow|ಸೇವೆ|seve|ವೇಗ/.test(q)) {
    return { kind: 'topic', id: 'service_fast' };
  }
  if (/wait|delay|queue|ಕಾಯುವ/.test(q)) {
    return { kind: 'topic', id: 'waiting_time' };
  }
  if (/seating|ambience|ambiance|decor|ಆಸನ|ವಾತಾವರಣ/.test(q)) {
    return { kind: 'topic', id: 'seating_ambience' };
  }
  if (/parking|park|ಪಾರ್ಕಿಂಗ್/.test(q)) {
    return { kind: 'topic', id: 'parking' };
  }
  if (/value|price|expensive|cheap|worth|ಬೆಲೆ|bele/.test(q)) {
    return { kind: 'topic', id: 'value_for_money' };
  }
  if (/average rating|rating|ರೇಟಿಂಗ್/.test(q)) {
    return { kind: 'topic', id: 'average_rating' };
  }
  if (/sentiment|ಭಾವನೆ/.test(q)) {
    return { kind: 'topic', id: 'overall_sentiment' };
  }
  return null;
}
