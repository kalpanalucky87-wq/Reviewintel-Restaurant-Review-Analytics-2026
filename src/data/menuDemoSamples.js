/**
 * Isolated 30 SAMPLE reviews for Menu Intelligence Demo Mode.
 * Never mixed with real reviews, ratings, or backend advice.
 */

function isoDaysAgo(days) {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return d.toISOString().slice(0, 10);
}

export const MENU_DEMO_REVIEWS = [
  // Chinese (10 reviews)
  { id: 'SAMPLE-M01', dish: 'Veg Fried Rice', cuisine: 'Chinese', sentiment: 'Positive', rating: 4.5, attributes: { Taste: 4.6, Service: 4.2, Price: 4.3, Cleanliness: 4.5 }, daysAgo: 2, text: 'Veg Fried Rice had great wok aroma and fresh veggies, quick service too.' },
  { id: 'SAMPLE-M02', dish: 'Veg Fried Rice', cuisine: 'Chinese', sentiment: 'Mixed', rating: 3.5, attributes: { Taste: 4.0, Service: 3.0, Price: 3.5, Cleanliness: 4.0 }, daysAgo: 8, text: 'Veg Fried Rice tasted nice, though service was a bit slow during dinner.' },
  { id: 'SAMPLE-M03', dish: 'Veg Fried Rice', cuisine: 'Chinese', sentiment: 'Positive', rating: 5.0, attributes: { Taste: 4.8, Service: 4.7, Price: 4.5, Cleanliness: 4.8 }, daysAgo: 15, text: 'Light, non-greasy Veg Fried Rice at a very fair price and spotless tables.' },

  { id: 'SAMPLE-M04', dish: 'Gobi Manchurian', cuisine: 'Chinese', sentiment: 'Negative', rating: 2.0, attributes: { Taste: 2.2, Service: 2.5, Price: 2.5, Cleanliness: 2.8 }, daysAgo: 4, text: 'Gobi Manchurian was soggy and overly salty; table cleanliness needed work.' },
  { id: 'SAMPLE-M05', dish: 'Gobi Manchurian', cuisine: 'Chinese', sentiment: 'Negative', rating: 1.5, attributes: { Taste: 1.8, Service: 2.0, Price: 2.0, Cleanliness: 2.5 }, daysAgo: 19, text: 'Cold Gobi Manchurian and overpriced for the small portion.' },
  { id: 'SAMPLE-M06', dish: 'Gobi Manchurian', cuisine: 'Chinese', sentiment: 'Mixed', rating: 3.0, attributes: { Taste: 3.6, Service: 2.6, Price: 3.0, Cleanliness: 3.5 }, daysAgo: 31, text: 'Crispy Gobi Manchurian sauce was good, but counter service took too long.' },

  { id: 'SAMPLE-M07', dish: 'Hakka Noodles', cuisine: 'Chinese', sentiment: 'Positive', rating: 4.5, attributes: { Taste: 4.7, Service: 4.4, Price: 4.2, Cleanliness: 4.5 }, daysAgo: 11, text: 'Hakka Noodles were smoky, well-seasoned, and served hot.' },
  { id: 'SAMPLE-M08', dish: 'Hakka Noodles', cuisine: 'Chinese', sentiment: 'Neutral', rating: 3.0, attributes: { Taste: 3.2, Service: 3.1, Price: 3.0, Cleanliness: 3.5 }, daysAgo: 44, text: 'Hakka Noodles were decent and average, nothing standout.' },

  { id: 'SAMPLE-M09', dish: 'Schezwan Noodles', cuisine: 'Chinese', sentiment: 'Negative', rating: 2.0, attributes: { Taste: 2.1, Service: 2.4, Price: 2.5, Cleanliness: 2.8 }, daysAgo: 6, text: 'Schezwan Noodles were way too oily and fiery; not worth the price.' },
  { id: 'SAMPLE-M10', dish: 'Schezwan Noodles', cuisine: 'Chinese', sentiment: 'Positive', rating: 4.0, attributes: { Taste: 4.2, Service: 4.0, Price: 3.8, Cleanliness: 4.2 }, daysAgo: 62, text: 'Bold Schezwan Noodles with crisp bell peppers and clean plating.' },

  // Italian (10 reviews)
  { id: 'SAMPLE-M11', dish: 'Margherita Pizza', cuisine: 'Italian', sentiment: 'Positive', rating: 5.0, attributes: { Taste: 4.9, Service: 4.6, Price: 4.3, Cleanliness: 4.8 }, daysAgo: 3, text: 'Margherita Pizza had blistered crust, fresh basil, and clean dining area.' },
  { id: 'SAMPLE-M12', dish: 'Margherita Pizza', cuisine: 'Italian', sentiment: 'Positive', rating: 4.5, attributes: { Taste: 4.6, Service: 4.5, Price: 4.0, Cleanliness: 4.6 }, daysAgo: 14, text: 'Authentic Margherita Pizza with bubbly mozzarella and friendly staff.' },
  { id: 'SAMPLE-M13', dish: 'Margherita Pizza', cuisine: 'Italian', sentiment: 'Mixed', rating: 3.5, attributes: { Taste: 4.2, Service: 3.0, Price: 2.8, Cleanliness: 4.0 }, daysAgo: 28, text: 'Margherita Pizza tasted great, though slightly expensive for the size.' },

  { id: 'SAMPLE-M14', dish: 'Pasta Alfredo', cuisine: 'Italian', sentiment: 'Negative', rating: 2.0, attributes: { Taste: 2.0, Service: 2.5, Price: 2.2, Cleanliness: 3.0 }, daysAgo: 5, text: 'Pasta Alfredo sauce was watery and bland, overpriced for the bowl.' },
  { id: 'SAMPLE-M15', dish: 'Pasta Alfredo', cuisine: 'Italian', sentiment: 'Negative', rating: 1.5, attributes: { Taste: 1.7, Service: 2.2, Price: 2.0, Cleanliness: 2.4 }, daysAgo: 22, text: 'Overcooked Pasta Alfredo and sticky menu cards on the table.' },
  { id: 'SAMPLE-M16', dish: 'Pasta Alfredo', cuisine: 'Italian', sentiment: 'Neutral', rating: 3.0, attributes: { Taste: 3.1, Service: 3.0, Price: 3.0, Cleanliness: 3.5 }, daysAgo: 50, text: 'Pasta Alfredo was okay if you like mild cream sauce.' },

  { id: 'SAMPLE-M17', dish: 'Garlic Bread', cuisine: 'Italian', sentiment: 'Positive', rating: 4.5, attributes: { Taste: 4.6, Service: 4.4, Price: 4.5, Cleanliness: 4.5 }, daysAgo: 9, text: 'Warm, buttery Garlic Bread arrived fast and crisp.' },
  { id: 'SAMPLE-M18', dish: 'Garlic Bread', cuisine: 'Italian', sentiment: 'Positive', rating: 4.0, attributes: { Taste: 4.2, Service: 4.1, Price: 4.2, Cleanliness: 4.3 }, daysAgo: 37, text: 'Great value Garlic Bread starter with generous herb butter.' },

  { id: 'SAMPLE-M19', dish: 'Lasagna', cuisine: 'Italian', sentiment: 'Mixed', rating: 3.5, attributes: { Taste: 4.1, Service: 3.0, Price: 3.2, Cleanliness: 4.0 }, daysAgo: 17, text: 'Lasagna layers were rich and cheesy, but took 35 minutes to arrive.' },
  { id: 'SAMPLE-M20', dish: 'Lasagna', cuisine: 'Italian', sentiment: 'Negative', rating: 2.0, attributes: { Taste: 2.2, Service: 2.5, Price: 2.1, Cleanliness: 3.0 }, daysAgo: 74, text: 'Lasagna was lukewarm in the centre and pricey.' },

  // Other (10 reviews)
  { id: 'SAMPLE-M21', dish: 'Butter Naan', cuisine: 'Other', sentiment: 'Positive', rating: 5.0, attributes: { Taste: 4.8, Service: 4.6, Price: 4.6, Cleanliness: 4.7 }, daysAgo: 1, text: 'Soft, flaky Butter Naan straight from the tandoor, great value.' },
  { id: 'SAMPLE-M22', dish: 'Butter Naan', cuisine: 'Other', sentiment: 'Positive', rating: 4.5, attributes: { Taste: 4.6, Service: 4.4, Price: 4.5, Cleanliness: 4.6 }, daysAgo: 12, text: 'Butter Naan was pillowy and paired well with curry; clean service.' },
  { id: 'SAMPLE-M23', dish: 'Butter Naan', cuisine: 'Other', sentiment: 'Neutral', rating: 3.0, attributes: { Taste: 3.3, Service: 3.0, Price: 3.2, Cleanliness: 3.5 }, daysAgo: 40, text: 'Butter Naan was decent, slightly chewy once it cooled.' },

  { id: 'SAMPLE-M24', dish: 'Paneer Tikka', cuisine: 'Other', sentiment: 'Positive', rating: 5.0, attributes: { Taste: 4.9, Service: 4.7, Price: 4.4, Cleanliness: 4.8 }, daysAgo: 7, text: 'Smoky Paneer Tikka melt-in-mouth texture and attentive staff.' },
  { id: 'SAMPLE-M25', dish: 'Paneer Tikka', cuisine: 'Other', sentiment: 'Positive', rating: 4.5, attributes: { Taste: 4.7, Service: 4.5, Price: 4.2, Cleanliness: 4.6 }, daysAgo: 25, text: 'Charred Paneer Tikka with fresh mint chutney and spotless plates.' },
  { id: 'SAMPLE-M26', dish: 'Paneer Tikka', cuisine: 'Other', sentiment: 'Mixed', rating: 3.5, attributes: { Taste: 4.2, Service: 3.1, Price: 3.0, Cleanliness: 4.0 }, daysAgo: 58, text: 'Paneer Tikka tasted awesome, though portion felt small for the price.' },

  { id: 'SAMPLE-M27', dish: 'Biryani', cuisine: 'Other', sentiment: 'Negative', rating: 1.0, attributes: { Taste: 1.5, Service: 1.8, Price: 2.0, Cleanliness: 1.8 }, daysAgo: 10, text: 'Biryani was stale and lukewarm; floor near our table was dirty.' },
  { id: 'SAMPLE-M28', dish: 'Biryani', cuisine: 'Other', sentiment: 'Negative', rating: 2.0, attributes: { Taste: 2.1, Service: 2.2, Price: 2.0, Cleanliness: 2.6 }, daysAgo: 29, text: 'Overpriced Biryani with dry rice and slow waiter response.' },
  { id: 'SAMPLE-M29', dish: 'Biryani', cuisine: 'Other', sentiment: 'Negative', rating: 2.0, attributes: { Taste: 2.0, Service: 2.5, Price: 2.3, Cleanliness: 2.5 }, daysAgo: 66, text: 'Biryani lacked spices and arrived 30 minutes late.' },
  { id: 'SAMPLE-M30', dish: 'Biryani', cuisine: 'Other', sentiment: 'Positive', rating: 4.0, attributes: { Taste: 4.3, Service: 4.0, Price: 4.0, Cleanliness: 4.2 }, daysAgo: 84, text: 'Fragrant Biryani with good raita and polite service.' },
];

export function buildMenuDemoDashboard({
  cuisine = 'All',
  sentiment = 'All',
  attribute = 'All',
  minRating = '',
  startDate = '',
  endDate = '',
  search = '',
}) {
  const dated = MENU_DEMO_REVIEWS.map((r) => ({
    ...r,
    review_date: isoDaysAgo(r.daysAgo),
  }));

  const minR = minRating ? parseFloat(minRating) : null;
  const q = (search || '').trim().toLowerCase();
  const attrKey =
    attribute && attribute !== 'All'
      ? attribute.charAt(0).toUpperCase() + attribute.slice(1).toLowerCase()
      : null;

  const filtered = dated.filter((r) => {
    if (cuisine !== 'All' && r.cuisine !== cuisine) return false;
    if (sentiment !== 'All' && r.sentiment !== sentiment) return false;
    if (minR !== null && r.rating < minR) return false;
    if (startDate && r.review_date < startDate) return false;
    if (endDate && r.review_date > endDate) return false;
    if (q && !r.dish.toLowerCase().includes(q) && !r.text.toLowerCase().includes(q)) return false;
    if (attrKey && r.attributes[attrKey] == null) {
      // Allow legacy lowercase keys too
      return true;
    }
    return true;
  });

  const byDish = {};
  const byCuisine = {};

  for (const r of filtered) {
    if (!byDish[r.dish]) {
      byDish[r.dish] = {
        dish_name: r.dish,
        cuisine: r.cuisine,
        mentions: 0,
        ratingSum: 0,
        pos: 0,
        neu: 0,
        neg: 0,
        attrs: {
          taste: { sum: 0, count: 0 },
          freshness: { sum: 0, count: 0 },
          portion: { sum: 0, count: 0 },
          quality: { sum: 0, count: 0 },
        },
        reviews: [],
      };
    }
    const d = byDish[r.dish];
    d.mentions += 1;
    d.ratingSum += r.rating;
    if (r.sentiment === 'Positive') d.pos += 1;
    else if (r.sentiment === 'Negative') d.neg += 1;
    else d.neu += 1; // Neutral & Mixed

    d.attrs.taste.sum += r.attributes.Taste;
    d.attrs.taste.count += 1;
    d.attrs.freshness.sum += r.attributes.Cleanliness;
    d.attrs.freshness.count += 1;
    d.attrs.portion.sum += r.attributes.Price;
    d.attrs.portion.count += 1;
    d.attrs.quality.sum += r.attributes.Service;
    d.attrs.quality.count += 1;

    d.reviews.push({
      review_code: r.id,
      matched_text: r.dish,
      dish_sentiment: r.sentiment,
      rating: r.rating,
      review_date: r.review_date,
      review_text: r.text,
      isSample: true,
    });

    if (!byCuisine[r.cuisine]) {
      byCuisine[r.cuisine] = { cuisine: r.cuisine, mentions: 0, dishes: new Set(), ratingSum: 0, pos: 0, neu: 0, neg: 0 };
    }
    const c = byCuisine[r.cuisine];
    c.mentions += 1;
    c.dishes.add(r.dish);
    c.ratingSum += r.rating;
    if (r.sentiment === 'Positive') c.pos += 1;
    else if (r.sentiment === 'Negative') c.neg += 1;
    else c.neu += 1;
  }

  const topDishes = Object.values(byDish)
    .map((d) => ({
      dish_name: d.dish_name,
      cuisine: d.cuisine,
      mentions: d.mentions,
      avg_rating: d.ratingSum / d.mentions,
      positive_count: d.pos,
      neutral_count: d.neu,
      negative_count: d.neg,
      positive_pct: Math.round((d.pos / d.mentions) * 100),
      neutral_pct: Math.round((d.neu / d.mentions) * 100),
      negative_pct: Math.max(0, 100 - Math.round((d.pos / d.mentions) * 100) - Math.round((d.neu / d.mentions) * 100)),
      low_data: d.mentions < 3,
      attributes: {
        taste: { score: d.attrs.taste.sum / d.attrs.taste.count, mentions: d.attrs.taste.count },
        freshness: { score: d.attrs.freshness.sum / d.attrs.freshness.count, mentions: d.attrs.freshness.count },
        portion: { score: d.attrs.portion.sum / d.attrs.portion.count, mentions: d.attrs.portion.count },
        quality: { score: d.attrs.quality.sum / d.attrs.quality.count, mentions: d.attrs.quality.count },
      },
      _reviews: d.reviews,
    }))
    .sort((a, b) => b.mentions - a.mentions || b.avg_rating - a.avg_rating);

  const appreciated = topDishes.filter((d) => d.mentions >= 3 && d.positive_pct >= 60);
  const complained = topDishes.filter((d) => d.mentions >= 3 && d.negative_pct >= 50);

  const cuisineComparison = Object.values(byCuisine).map((c) => ({
    cuisine: c.cuisine,
    mentions: c.mentions,
    dish_count: c.dishes.size,
    avg_rating: c.ratingSum / c.mentions,
    positive_pct: Math.round((c.pos / c.mentions) * 100),
    neutral_pct: Math.round((c.neu / c.mentions) * 100),
    negative_pct: Math.max(0, 100 - Math.round((c.pos / c.mentions) * 100) - Math.round((c.neu / c.mentions) * 100)),
  }));

  return {
    restaurant_name: 'Demo Mode (30 Sample Reviews)',
    total_reviews: MENU_DEMO_REVIEWS.length,
    analyzed_reviews: MENU_DEMO_REVIEWS.length,
    total_dish_mentions: filtered.length,
    min_mentions_threshold: 3,
    top_dishes: topDishes,
    appreciated_dishes: appreciated,
    complained_dishes: complained,
    cuisine_comparison: cuisineComparison,
    recommendations: complained.map((d) => ({
      dish_name: d.dish_name,
      focus_attribute: 'Taste & Quality',
      priority: 'high',
      message: `SAMPLE: ${d.negative_count} of ${d.mentions} sample mentions flagged ${d.dish_name}.`,
      evidence: d._reviews.slice(0, 2).map((r) => ({
        review_code: r.review_code,
        rating: r.rating,
        excerpt: r.review_text,
      })),
    })),
  };
}
