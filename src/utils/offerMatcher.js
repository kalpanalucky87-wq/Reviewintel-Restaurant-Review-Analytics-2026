/**
 * Smart Offer Suggestion matcher for customer reviews.
 * Uses only Active or Upcoming offers (never Expired or Paused) and picks
 * the offer that ends soonest when multiple offers match.
 */

export function getEligibleOffers(offers = []) {
  return (offers || [])
    .filter((o) => o && (o.status === 'Active' || o.status === 'Upcoming'))
    .sort((a, b) => String(a.end_date || '').localeCompare(String(b.end_date || '')));
}

function offerText(offer) {
  return `${offer.title || ''} ${offer.description || ''} ${offer.price_or_discount || ''} ${offer.festival_name || ''}`.toLowerCase();
}

function findBestMatchingOffer(eligible, keywords) {
  if (!eligible.length) return null;
  return (
    eligible.find((o) => keywords.some((kw) => offerText(o).includes(kw))) || null
  );
}

export function matchOfferForReview(review, offers = []) {
  const eligible = getEligibleOffers(offers);
  if (!review || !eligible.length) {
    return { offer: null, reason: '' };
  }

  const sentiment = String(review.sentiment || '').toLowerCase();
  const rating = Number(review.rating ?? 0);
  const aspects = Array.isArray(review.aspects) ? review.aspects : [];
  const textLower = String(review.text || '').toLowerCase();

  const hasAspect = (...targets) => targets.some((t) => aspects.includes(t));
  const isFrequentVisitor = /(every weekend|regular|always|often|every week|frequent)/.test(textLower);

  // 1. Positive + frequent visitor -> loyalty reward
  if (sentiment === 'positive' && isFrequentVisitor) {
    const match = findBestMatchingOffer(eligible, ['loyalty', 'regular', 'repeat', 'member', 'off', 'combo']) || eligible[0];
    return {
      offer: match,
      reason: 'Matched because the reviewer is a frequent visitor',
    };
  }

  // 2. Positive + Price -> value or combo offer
  if (sentiment === 'positive' && hasAspect('Price')) {
    const match = findBestMatchingOffer(eligible, ['unlimited', 'combo', 'thali', 'value', 'meal', 'off', '%', '₹']) || eligible[0];
    return {
      offer: match,
      reason: 'Matched because the review mentions Price',
    };
  }

  // 3. Positive + Food Quality or Taste -> festival special or new-dish offer
  if (sentiment === 'positive' && hasAspect('Food Quality', 'Taste')) {
    const match =
      eligible.find((o) => Boolean(o.festival_name)) ||
      findBestMatchingOffer(eligible, ['special', 'feast', 'platter', 'dish', 'new', 'combo']) ||
      eligible[0];
    return {
      offer: match,
      reason: `Matched because the review mentions ${hasAspect('Taste') ? 'Taste' : 'Food Quality'}`,
    };
  }

  // 4. Negative + Service / Staff Behaviour -> apology + visit-again discount
  if (sentiment === 'negative' && hasAspect('Staff Behaviour', 'Waiting Time', 'Delivery')) {
    const match = findBestMatchingOffer(eligible, ['visit again', 'off', '%', 'discount', 'welcome']) || eligible[0];
    return {
      offer: match,
      reason: 'Matched because the review mentions Service / Staff Behaviour',
    };
  }

  // 5. Negative + Food Quality or Taste -> apology + complimentary dish / special offer
  if (sentiment === 'negative' && hasAspect('Food Quality', 'Taste')) {
    const match = findBestMatchingOffer(eligible, ['complimentary', 'free', 'special', 'dish', 'feast', 'off']) || eligible[0];
    return {
      offer: match,
      reason: `Matched because the review mentions ${hasAspect('Taste') ? 'Taste' : 'Food Quality'}`,
    };
  }

  // 6. Negative + Price -> apology + budget combo or discount
  if (sentiment === 'negative' && hasAspect('Price')) {
    const match = findBestMatchingOffer(eligible, ['combo', 'budget', 'unlimited', 'value', 'off', '%', '₹']) || eligible[0];
    return {
      offer: match,
      reason: 'Matched because the review mentions Price',
    };
  }

  // 7. Neutral (3 stars) -> small welcome-back offer
  if (sentiment === 'neutral' || Math.round(rating) === 3) {
    return {
      offer: eligible[0],
      reason: 'Matched for a neutral 3-star review',
    };
  }

  // 8. Fallback: best general active/upcoming offer (ending soonest)
  return {
    offer: eligible[0],
    reason: 'Best active or upcoming offer (ending soonest)',
  };
}

export function buildOfferLine(offer, restaurantName = 'our restaurant') {
  if (!offer) return '';
  const name = offer.restaurant_name || restaurantName;
  return `Join us for ${offer.title} (${offer.price_or_discount}) from ${offer.start_date} to ${offer.end_date} at ${name}.`;
}

export function buildSmartReplyDraft(review, offer, restaurantName = 'our restaurant') {
  if (!review) return '';
  const sentiment = String(review.sentiment || '').toLowerCase();
  const aspects = Array.isArray(review.aspects) ? review.aspects : [];
  const topic = aspects.length > 0 ? aspects[0].toLowerCase() : 'your experience';
  const offerLine = offer ? ` ${buildOfferLine(offer, restaurantName)}` : '';

  if (sentiment === 'negative') {
    return `We're sorry about ${topic}. Please contact us so we can make it right.${offerLine}`;
  }
  if (sentiment === 'positive') {
    return `Thank you so much for your kind review! We're delighted you enjoyed your visit.${offerLine}`;
  }
  return `Thank you for sharing your feedback! We appreciate your visit and hope to welcome you back soon.${offerLine}`;
}
