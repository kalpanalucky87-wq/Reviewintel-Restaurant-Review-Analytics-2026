export const API_BASE = (import.meta.env.VITE_API_URL || '').replace(/\/+$/, '');

const TOKEN_KEY = 'reviewintel_access_token';
const USER_KEY = 'reviewintel_cached_user';

export function getStoredToken() {
  try {
    return localStorage.getItem(TOKEN_KEY) || '';
  } catch {
    return '';
  }
}

export function setStoredSession(token, user) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    if (user) localStorage.setItem(USER_KEY, JSON.stringify(user));
  } catch {
    // ignore storage quota errors
  }
}

export function clearStoredSession() {
  try {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
  } catch {
    // ignore
  }
}

export function getStoredUser() {
  try {
    const raw = localStorage.getItem(USER_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

async function request(path, options = {}) {
  const token = getStoredToken();
  const headers = {
    'Content-Type': 'application/json',
    ...(options.headers || {}),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const timeoutMs = options.timeoutMs ?? 12000;
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  let timedOut = false;
  const onExternalAbort = () => {
    if (controller) controller.abort();
  };
  if (options.signal && controller) {
    if (options.signal.aborted) {
      controller.abort();
    } else {
      options.signal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }
  const timer = controller
    ? setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, timeoutMs)
    : null;

  const url = path.startsWith('/') ? `${API_BASE}${path}` : path;

  let response;
  try {
    response = await fetch(url, {
      ...options,
      headers,
      signal: controller ? controller.signal : options.signal,
    });
  } catch (err) {
    if (err && err.name === 'AbortError') {
      if (!timedOut && options.signal?.aborted) {
        const cancelErr = new Error('Request cancelled');
        cancelErr.isAborted = true;
        throw cancelErr;
      }
      const timeoutErr = new Error('Server not reachable (request timed out). Please try again.');
      timeoutErr.isNetworkError = true;
      throw timeoutErr;
    }
    const networkErr = new Error('Server not reachable. Please make sure the backend server is running.');
    networkErr.isNetworkError = true;
    networkErr.cause = err;
    throw networkErr;
  } finally {
    if (timer) clearTimeout(timer);
    if (options.signal && controller) {
      options.signal.removeEventListener('abort', onExternalAbort);
    }
  }

  if (response.status === 204) {
    return null;
  }

  const contentType = (response.headers.get('content-type') || '').toLowerCase();
  if (contentType && !contentType.includes('application/json') && response.ok) {
    const htmlErr = new Error(
      'Server not reachable or VITE_API_URL is not configured.'
    );
    htmlErr.isNetworkError = true;
    throw htmlErr;
  }

  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const detail =
      response.status === 409 && !data?.detail
        ? 'Email already registered.'
        : data?.detail || `Request failed (${response.status})`;
    const apiErr = new Error(detail);
    apiErr.status = response.status;
    throw apiErr;
  }
  if (!data || typeof data !== 'object') {
    const emptyErr = new Error('Server not reachable (empty or invalid response).');
    emptyErr.isNetworkError = true;
    throw emptyErr;
  }
  return data;
}

export function normalizeUser(apiUser) {
  if (!apiUser || typeof apiUser !== 'object') {
    return null;
  }
  return {
    id: apiUser.id,
    fullName: apiUser.full_name,
    initials: apiUser.initials,
    email: apiUser.email,
    region: apiUser.region,
    restaurantName: apiUser.restaurant_name,
    shortRestaurantName: apiUser.short_restaurant_name,
  };
}

export function normalizeReview(apiReview) {
  return {
    dbId: apiReview.id,
    id: apiReview.review_code,
    restaurantId: apiReview.restaurant_id,
    text: apiReview.review_text,
    rating: apiReview.rating,
    sentiment: apiReview.ai_classification || apiReview.sentiment,
    aiClassification: apiReview.ai_classification || null,
    aiReplyDraft: apiReview.ai_reply_draft || '',
    aiTopics: apiReview.ai_topics || [],
    aiLanguage: apiReview.ai_language || '',
    aiIsPosted: Boolean(apiReview.ai_is_posted),
    aspects: apiReview.aspects || [],
    aspectSummary: apiReview.aspect_summary || 'General',
    qualityStatus: apiReview.quality_status || 'Verified',
    reviewDate: apiReview.review_date || '',
  };
}

export async function checkHealth() {
  return request('/api/health');
}

export async function loginApi(email, password) {
  const res = await request('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  });
  const user = normalizeUser(res?.user);
  if (!res?.access_token || !user || !user.id) {
    throw new Error('Server not reachable. Please check backend connection and try again.');
  }
  setStoredSession(res.access_token, user);
  return { token: res.access_token, user };
}

export async function registerApi(payload) {
  const res = await request('/api/auth/register', {
    method: 'POST',
    timeoutMs: 15000,
    body: JSON.stringify({
      full_name: payload.fullName,
      restaurant_name: payload.restaurantName,
      email: payload.email,
      password: payload.password,
      region: payload.region || 'Bangalore, IN',
    }),
  });
  const user = normalizeUser(res?.user);
  if (!res?.access_token || !user || !user.id) {
    throw new Error('Server not reachable. Please check backend connection and try again.');
  }
  setStoredSession(res.access_token, user);
  return { token: res.access_token, user };
}

export async function logoutApi() {
  try {
    await request('/api/auth/logout', { method: 'POST' });
  } catch {
    // client session still cleared
  } finally {
    clearStoredSession();
  }
}

export async function fetchMeApi() {
  const res = await request('/api/auth/me');
  const user = normalizeUser(res);
  setStoredSession(null, user);
  return user;
}

export async function updateProfileApi(payload) {
  const res = await request('/api/auth/me', {
    method: 'PATCH',
    body: JSON.stringify({
      full_name: payload.fullName,
      email: payload.email,
      restaurant_name: payload.restaurantName,
      region: payload.region,
    }),
  });
  const user = normalizeUser(res);
  setStoredSession(null, user);
  return user;
}

export async function fetchRestaurantsApi(query = '') {
  const qs = query.trim() ? `?q=${encodeURIComponent(query.trim())}` : '';
  const rows = await request(`/api/restaurants${qs}`);
  return rows.map((r) => ({
    id: String(r.id),
    dbId: r.id,
    slug: r.slug,
    name: r.name,
    shortName: r.short_name,
    region: r.region,
  }));
}

export async function searchRestaurantsApi(query = '', limit = 30) {
  const params = new URLSearchParams();
  if (query.trim()) params.set('q', query.trim());
  params.set('limit', String(limit));
  const rows = await request(`/api/restaurants/search?${params.toString()}`);
  return rows.map((r) => ({
    id: String(r.id),
    dbId: r.id,
    slug: r.slug,
    name: r.name,
    shortName: r.short_name,
    region: r.region,
    reviewCount: r.review_count,
    avgRating: r.avg_rating,
  }));
}

export async function fetchDashboardSummaryApi(
  restaurantId,
  { dateRange = 'all', startDate = '', endDate = '' } = {}
) {
  const params = new URLSearchParams();
  if (restaurantId) params.set('restaurant_id', String(restaurantId));
  if (dateRange && dateRange !== 'all') params.set('date_range', dateRange);
  if (dateRange === 'custom' && startDate) params.set('start_date', startDate);
  if (dateRange === 'custom' && endDate) params.set('end_date', endDate);
  const qs = params.toString() ? `?${params.toString()}` : '';
  const data = await request(`/api/dashboard/summary${qs}`);
  return {
    restaurant: {
      id: String(data.restaurant.id),
      dbId: data.restaurant.id,
      slug: data.restaurant.slug,
      name: data.restaurant.name,
      shortName: data.restaurant.short_name,
      region: data.restaurant.region,
      totalReviews: data.total_reviews,
      totalReviewsGrowth: 'Zomato Dataset',
      avgRating: data.avg_rating,
      positivePct: data.positive_pct,
      positiveCount: data.positive_count,
      negativePct: data.negative_pct,
      negativeCount: data.negative_count,
      neutralPct: data.neutral_pct,
      neutralCount: data.neutral_count,
    },
    ratingDistribution: data.rating_distribution || [],
    sentimentTrends: data.sentiment_trends || [],
    monthlyRatingTrend: data.monthly_rating_trend || [],
    excludedCount: data.excluded_count ?? 0,
    trends: data.trends
      ? {
          hasPreviousData: Boolean(data.trends.has_previous_data),
          avgRatingDelta: data.trends.avg_rating_delta,
          positivePctDelta: data.trends.positive_pct_delta,
          negativePctDelta: data.trends.negative_pct_delta,
          totalReviewsDelta: data.trends.total_reviews_delta,
        }
      : null,
    appreciatedAspects: data.appreciated_aspects || [],
    complainedAspects: data.complained_aspects || [],
    recentReviews: (data.recent_reviews || []).map(normalizeReview),
  };
}

export async function fetchReviewsApi({
  restaurantId,
  search = '',
  sentiment = 'All',
  aspect = 'All Aspects (8)',
  ratingBucket = '',
  replyStatus = 'All',
  startDate = '',
  endDate = '',
  reviewIds = [],
  sortBy = 'rating',
  sortOrder = 'desc',
  page = 1,
  pageSize = 50,
}) {
  const params = new URLSearchParams();
  if (restaurantId) params.set('restaurant_id', String(restaurantId));
  if (search) params.set('search', search);
  if (sentiment) params.set('sentiment', sentiment);
  if (aspect) params.set('aspect', aspect);
  if (ratingBucket) params.set('rating_bucket', String(ratingBucket));
  if (replyStatus && replyStatus !== 'All') params.set('reply_status', replyStatus);
  if (startDate) params.set('start_date', startDate);
  if (endDate) params.set('end_date', endDate);
  if (Array.isArray(reviewIds) && reviewIds.length > 0) {
    params.set('review_ids', reviewIds.join(','));
  }
  params.set('sort_by', sortBy);
  params.set('sort_order', sortOrder);
  params.set('page', String(page));
  params.set('page_size', String(pageSize));

  const res = await request(`/api/reviews?${params.toString()}`);
  return {
    items: res.items.map(normalizeReview),
    total: res.total,
    page: res.page,
    pageSize: res.page_size,
    sentimentCounts: res.sentiment_counts,
  };
}

export async function createReviewApi(payload) {
  const res = await request('/api/reviews', {
    method: 'POST',
    body: JSON.stringify({
      restaurant_id: Number(payload.restaurantId),
      review_text: payload.reviewText,
      customer_name: payload.customerName || null,
      category: payload.category || null,
      overall_rating: Number(payload.overallRating),
      sentiment: payload.sentiment || null,
      aspects: payload.aspects || [],
    }),
  });
  return normalizeReview(res);
}

export async function updateReviewApi(reviewDbId, payload) {
  const res = await request(`/api/reviews/${reviewDbId}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
  return normalizeReview(res);
}

export async function fetchSentimentSummaryApi(restaurantId) {
  const qs = restaurantId ? `?restaurant_id=${encodeURIComponent(restaurantId)}` : '';
  return request(`/api/sentiment/summary${qs}`);
}

export async function queryAssistantApi(restaurantId, question, language = 'en') {
  return request('/api/assistant/query', {
    method: 'POST',
    timeoutMs: 35000,
    body: JSON.stringify({
      restaurant_id: restaurantId ? Number(restaurantId) : null,
      question,
      language,
    }),
  });
}

export async function queryPublicAssistantApi(restaurantId, question, language = 'en') {
  return request('/api/assistant/public-query', {
    method: 'POST',
    timeoutMs: 35000,
    body: JSON.stringify({
      restaurant_id: restaurantId ? Number(restaurantId) : null,
      question,
      language,
    }),
  });
}

export async function fetchRecommendationsApi(restaurantId) {
  const qs = restaurantId ? `?restaurant_id=${encodeURIComponent(restaurantId)}` : '';
  return request(`/api/recommendations${qs}`);
}

export async function fetchCompetitorsApi(restaurantId) {
  const qs = restaurantId ? `?restaurant_id=${encodeURIComponent(restaurantId)}` : '';
  return request(`/api/competitors${qs}`);
}

export async function fetchCompetitorsSummaryApi(restaurantId) {
  const qs = restaurantId ? `?restaurant_id=${encodeURIComponent(restaurantId)}` : '';
  return request(`/api/competitors/summary${qs}`);
}

export async function fetchQualitySummaryApi(restaurantId) {
  const qs = restaurantId ? `?restaurant_id=${encodeURIComponent(restaurantId)}` : '';
  return request(`/api/quality${qs}`);
}

export async function fetchAgenticOverviewApi(restaurantId, status = '') {
  const params = new URLSearchParams();
  if (restaurantId) params.set('restaurant_id', String(restaurantId));
  if (status) params.set('status', status);
  const qs = params.toString();
  return request(`/api/agent/overview${qs ? `?${qs}` : ''}`);
}

export async function runAgenticAnalysisApi(restaurantId) {
  return request('/api/agent/analyze', {
    method: 'POST',
    body: JSON.stringify({
      restaurant_id: restaurantId ? Number(restaurantId) : null,
    }),
  });
}

export async function decideAgenticTaskApi(taskId, status, note = '') {
  return request(`/api/agent/tasks/${taskId}`, {
    method: 'PATCH',
    body: JSON.stringify({
      status,
      note: note.trim() || null,
    }),
  });
}

export async function generateBusinessReportApi({
  restaurantId,
  reportType = 'monthly',
  startDate = '',
  endDate = '',
}) {
  return request('/api/reports/generate', {
    method: 'POST',
    body: JSON.stringify({
      restaurant_id: restaurantId ? Number(restaurantId) : null,
      report_type: reportType,
      start_date: startDate || null,
      end_date: endDate || null,
    }),
  });
}

export async function fetchReportHistoryApi(restaurantId) {
  const qs = restaurantId ? `?restaurant_id=${encodeURIComponent(restaurantId)}` : '';
  return request(`/api/reports/history${qs}`);
}

export async function fetchReportDetailApi(reportId) {
  return request(`/api/reports/${reportId}`);
}

export async function downloadReportFileApi(reportId, format = 'pdf') {
  const ext = format === 'excel' ? 'xlsx' : 'pdf';
  const endpoint = `${API_BASE}/api/reports/${reportId}/export/${format}`;
  const token = getStoredToken();
  const res = await fetch(endpoint, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!res.ok) {
    throw new Error(`Failed to export ${ext.toUpperCase()} report (${res.status})`);
  }
  const blob = await res.blob();
  const url = window.URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `reviewintel-report-${reportId}.${ext}`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.URL.revokeObjectURL(url);
}

export async function submitCustomerFeedbackApi({
  restaurantId,
  customerName = '',
  rating,
  commentText,
  category = '',
}) {
  return request('/api/reports/feedback', {
    method: 'POST',
    body: JSON.stringify({
      restaurant_id: Number(restaurantId),
      customer_name: customerName.trim() || null,
      rating: Number(rating),
      comment_text: commentText.trim(),
      category: category.trim() || null,
    }),
  });
}

export async function fetchCustomerFeedbackApi(restaurantId) {
  const qs = restaurantId ? `?restaurant_id=${encodeURIComponent(restaurantId)}` : '';
  return request(`/api/reports/feedback${qs}`);
}

export async function fetchReportSchedulesApi(restaurantId) {
  const qs = restaurantId ? `?restaurant_id=${encodeURIComponent(restaurantId)}` : '';
  return request(`/api/reports/schedules${qs}`);
}

export async function updateReportScheduleApi({ restaurantId, frequency, enabled }) {
  return request('/api/reports/schedules', {
    method: 'PUT',
    body: JSON.stringify({
      restaurant_id: Number(restaurantId),
      frequency,
      enabled: Boolean(enabled),
    }),
  });
}

export async function runDueSchedulesApi(restaurantId, force = true) {
  const params = new URLSearchParams();
  if (restaurantId) params.set('restaurant_id', String(restaurantId));
  params.set('force', String(force));
  return request(`/api/reports/schedules/run-due?${params.toString()}`, {
    method: 'POST',
  });
}

export async function fetchMenuDashboardApi({
  restaurantId,
  cuisine = 'All',
  sentiment = 'All',
  attribute = 'All',
  minRating = '',
  startDate = '',
  endDate = '',
  search = '',
}) {
  const params = new URLSearchParams();
  if (restaurantId) params.set('restaurant_id', String(restaurantId));
  if (cuisine && cuisine !== 'All') params.set('cuisine', cuisine);
  if (sentiment && sentiment !== 'All') params.set('sentiment', sentiment);
  if (attribute && attribute !== 'All') params.set('attribute', attribute);
  if (minRating) params.set('min_rating', String(minRating));
  if (startDate) params.set('start_date', startDate);
  if (endDate) params.set('end_date', endDate);
  if (search.trim()) params.set('search', search.trim());
  return request(`/api/menu/dashboard?${params.toString()}`);
}

export async function extractMenuItemsApi(restaurantId, background = false) {
  return request('/api/menu/extract', {
    method: 'POST',
    body: JSON.stringify({
      restaurant_id: restaurantId ? Number(restaurantId) : null,
      background,
    }),
  });
}

export async function fetchMenuJobApi(jobId) {
  return request(`/api/menu/jobs/${jobId}`);
}

export async function fetchDishDetailApi({
  restaurantId,
  dishName,
  sentiment = 'All',
  attribute = 'All',
  minRating = '',
  startDate = '',
  endDate = '',
}) {
  const params = new URLSearchParams();
  if (restaurantId) params.set('restaurant_id', String(restaurantId));
  if (sentiment && sentiment !== 'All') params.set('sentiment', sentiment);
  if (attribute && attribute !== 'All') params.set('attribute', attribute);
  if (minRating) params.set('min_rating', String(minRating));
  if (startDate) params.set('start_date', startDate);
  if (endDate) params.set('end_date', endDate);
  return request(`/api/menu/dishes/${encodeURIComponent(dishName)}?${params.toString()}`);
}

export async function mergeDishesApi(restaurantId, sourceDish, targetDish) {
  return request('/api/menu/dishes/merge', {
    method: 'POST',
    body: JSON.stringify({
      restaurant_id: Number(restaurantId),
      source_dish: sourceDish,
      target_dish: targetDish,
    }),
  });
}

export async function hideDishApi(restaurantId, dishName, hidden = true) {
  return request('/api/menu/dishes/hide', {
    method: 'POST',
    body: JSON.stringify({
      restaurant_id: Number(restaurantId),
      dish_name: dishName,
      hidden,
    }),
  });
}

export async function correctDishCuisineApi(restaurantId, dishName, cuisine) {
  return request('/api/menu/dishes/cuisine', {
    method: 'PATCH',
    body: JSON.stringify({
      restaurant_id: Number(restaurantId),
      dish_name: dishName,
      cuisine,
    }),
  });
}


export async function fetchRepliesApi(restaurantId) {
  const qs = restaurantId ? `?restaurant_id=${encodeURIComponent(restaurantId)}` : '';
  return request(`/api/replies${qs}`);
}

export async function saveReplyApi(reviewId, replyText, offerId = null) {
  return request('/api/replies', {
    method: 'POST',
    body: JSON.stringify({
      review_id: Number(reviewId),
      reply_text: replyText,
      offer_id: offerId ? Number(offerId) : null,
    }),
  });
}

export async function updateReplyApi(reviewId, replyText, offerId = null) {
  return request(`/api/replies/${reviewId}`, {
    method: 'PATCH',
    body: JSON.stringify({
      reply_text: replyText,
      offer_id: offerId ? Number(offerId) : null,
    }),
  });
}

export async function deleteReplyApi(reviewId) {
  return request(`/api/replies/${reviewId}`, { method: 'DELETE' });
}

export async function fetchOffersApi(restaurantId) {
  const qs = restaurantId ? `?restaurant_id=${encodeURIComponent(restaurantId)}` : '';
  return request(`/api/offers${qs}`);
}

export async function createOfferApi(payload) {
  return request('/api/offers', {
    method: 'POST',
    body: JSON.stringify({
      restaurant_id: Number(payload.restaurantId),
      title: payload.title,
      description: payload.description,
      price_or_discount: payload.priceOrDiscount,
      festival_name: payload.festivalName || null,
      start_date: payload.startDate,
      end_date: payload.endDate,
      terms: payload.terms || null,
    }),
  });
}

export async function updateOfferApi(offerId, payload) {
  return request(`/api/offers/${offerId}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export async function deleteOfferApi(offerId) {
  return request(`/api/offers/${offerId}`, { method: 'DELETE' });
}

export async function fetchCustomerRequestsApi({
  restaurantId,
  requestType = 'All',
  dish = 'All',
  startDate = '',
  endDate = '',
  search = '',
}) {
  const params = new URLSearchParams();
  if (restaurantId) params.set('restaurant_id', String(restaurantId));
  if (requestType && requestType !== 'All') params.set('request_type', requestType);
  if (dish && dish !== 'All') params.set('dish', dish);
  if (startDate) params.set('start_date', startDate);
  if (endDate) params.set('end_date', endDate);
  if (search) params.set('search', search);
  return request(`/api/menu/requests?${params.toString()}`);
}

export async function saveCustomerRequestStatusApi(payload) {
  return request('/api/menu/requests/status', {
    method: 'PUT',
    body: JSON.stringify({
      restaurant_id: Number(payload.restaurantId),
      request_key: payload.requestKey,
      status: payload.status,
      owner_note: payload.ownerNote || null,
      action_date: payload.actionDate || null,
    }),
  });
}

export async function fetchDishIdeasApi(restaurantId) {
  return request(`/api/menu/ideas?restaurant_id=${encodeURIComponent(restaurantId)}`);
}

export async function addDishIdeaApi(payload) {
  return request('/api/menu/ideas', {
    method: 'POST',
    body: JSON.stringify({
      restaurant_id: Number(payload.restaurantId),
      request_key: payload.requestKey || null,
      title: payload.title,
      request_type: payload.requestType || 'New dish request',
      dish_name: payload.dishName || null,
      direction: payload.direction || null,
      notes: payload.notes || null,
      support_count: Number(payload.supportCount || 1),
    }),
  });
}

export async function deleteDishIdeaApi(ideaId) {
  return request(`/api/menu/ideas/${ideaId}`, { method: 'DELETE' });
}

export async function fetchAmbienceAnalysisApi(restaurantId) {
  return request(`/api/ambience/analysis?restaurant_id=${encodeURIComponent(restaurantId)}`);
}

export async function askAmbienceQaApi({ restaurantId, question, history = [] }) {
  return request('/api/ambience/qa', {
    method: 'POST',
    body: JSON.stringify({
      restaurant_id: Number(restaurantId),
      question,
      history,
    }),
  });
}

export async function fetchAmbienceSuggestionsApi(restaurantId) {
  return request(`/api/ambience/suggestions?restaurant_id=${encodeURIComponent(restaurantId)}`);
}

export async function createAmbienceSuggestionApi(payload) {
  return request('/api/ambience/suggestions', {
    method: 'POST',
    body: JSON.stringify({
      restaurant_id: Number(payload.restaurantId),
      title: payload.title,
      suggestion_text: payload.suggestionText,
      source_question: payload.sourceQuestion || null,
      area_or_aspect: payload.areaOrAspect || null,
      review_ids: payload.reviewIds || [],
    }),
  });
}

export async function updateAmbienceSuggestionStatusApi(suggestionId, status) {
  return request(`/api/ambience/suggestions/${suggestionId}`, {
    method: 'PATCH',
    body: JSON.stringify({ status }),
  });
}

export async function deleteAmbienceSuggestionApi(suggestionId) {
  return request(`/api/ambience/suggestions/${suggestionId}`, { method: 'DELETE' });
}

export async function fetchBusinessHealthReportApi(restaurantId) {
  return request(`/api/health-advisor/report?restaurant_id=${encodeURIComponent(restaurantId)}`);
}

export async function saveAssumptionVerdictApi(payload) {
  return request('/api/health-advisor/assumptions', {
    method: 'PUT',
    body: JSON.stringify({
      restaurant_id: Number(payload.restaurantId),
      assumption_key: payload.assumptionKey,
      owner_verdict: payload.ownerVerdict,
      owner_note: payload.ownerNote || null,
    }),
  });
}

export async function explainAssumptionApi(restaurantId, assumptionKey) {
  return request('/api/health-advisor/assumptions/explain', {
    method: 'POST',
    body: JSON.stringify({
      restaurant_id: Number(restaurantId),
      assumption_key: assumptionKey,
    }),
  });
}

export async function createActionTaskApi(payload) {
  return request('/api/health-advisor/tasks', {
    method: 'POST',
    body: JSON.stringify({
      restaurant_id: Number(payload.restaurantId),
      title: payload.title,
      linked_risk: payload.linkedRisk || null,
      linked_suggestion: payload.linkedSuggestion || null,
      assigned_to: payload.assignedTo || 'Owner',
      due_date: payload.dueDate || null,
      priority: payload.priority || 'Medium',
      status: payload.status || 'To do',
      notes: payload.notes || null,
      review_ids: payload.reviewIds || [],
    }),
  });
}

export async function updateActionTaskApi(taskId, payload) {
  return request(`/api/health-advisor/tasks/${taskId}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export async function deleteActionTaskApi(taskId) {
  return request(`/api/health-advisor/tasks/${taskId}`, { method: 'DELETE' });
}

export async function toggleChecklistItemApi(restaurantId, itemKey, isChecked) {
  return request('/api/health-advisor/checklist', {
    method: 'PUT',
    body: JSON.stringify({
      restaurant_id: Number(restaurantId),
      item_key: itemKey,
      is_checked: Boolean(isChecked),
    }),
  });
}

export async function askHealthAdvisorQaApi({ restaurantId, question, history = [] }) {
  return request('/api/health-advisor/qa', {
    method: 'POST',
    body: JSON.stringify({
      restaurant_id: Number(restaurantId),
      question,
      history,
    }),
  });
}

export async function downloadActionPlanCsvApi(restaurantId) {
  const token = getStoredToken();
  const res = await fetch(
    `${API_BASE}/api/health-advisor/export-csv?restaurant_id=${encodeURIComponent(restaurantId)}`,
    { headers: token ? { Authorization: `Bearer ${token}` } : {} }
  );
  if (!res.ok) throw new Error('Unable to export action plan CSV.');
  return res.blob();
}

export async function fetchAnalyticsTimelineApi(restaurantId, { signal } = {}) {
  const qs = restaurantId ? `?restaurant_id=${encodeURIComponent(restaurantId)}` : '';
  return request(`/api/analytics/timeline${qs}`, { signal });
}

export async function fetchAnalyticsSnapshotApi(restaurantId, dateStr, { signal } = {}) {
  const params = new URLSearchParams();
  if (restaurantId) params.set('restaurant_id', String(restaurantId));
  if (dateStr) params.set('date', dateStr);
  return request(`/api/analytics/snapshot?${params.toString()}`, { signal });
}

export async function fetchNotificationsApi(filter = 'all', restaurantId = '') {
  const params = new URLSearchParams();
  params.set('filter', filter || 'all');
  if (restaurantId) params.set('restaurant_id', String(restaurantId));
  return request(`/api/notifications?${params.toString()}`);
}

export async function fetchUnreadNotificationsCountApi(restaurantId = '') {
  const qs = restaurantId ? `?restaurant_id=${encodeURIComponent(restaurantId)}` : '';
  return request(`/api/notifications/unread-count${qs}`);
}

export async function markNotificationReadApi(notificationId) {
  return request(`/api/notifications/${encodeURIComponent(notificationId)}/read`, {
    method: 'PATCH',
  });
}

export async function markAllNotificationsReadApi() {
  return request('/api/notifications/mark-all-read', {
    method: 'POST',
  });
}

export async function deleteNotificationApi(notificationId) {
  return request(`/api/notifications/${encodeURIComponent(notificationId)}`, {
    method: 'DELETE',
  });
}

export async function fetchNotificationPreferencesApi() {
  return request('/api/notifications/preferences');
}

export async function updateNotificationPreferencesApi(payload) {
  return request('/api/notifications/preferences', {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export async function generateAiReviewReplyApi(reviewId, { regenerate = false } = {}) {
  return request(`/api/reviews/${encodeURIComponent(reviewId)}/ai-reply`, {
    method: 'POST',
    body: JSON.stringify({ regenerate: Boolean(regenerate) }),
  });
}

export async function generateAiRepliesBatchApi(
  restaurantId,
  batchSize = 10,
  { reviewIds = null, regenerateAll = false, cursorAfterId = 0 } = {}
) {
  const body = {
    restaurant_id: Number(restaurantId),
    batch_size: Number(batchSize),
    regenerate_all: Boolean(regenerateAll),
    cursor_after_id: Number(cursorAfterId || 0),
  };
  if (Array.isArray(reviewIds) && reviewIds.length > 0) {
    body.review_ids = reviewIds.map((id) => Number(id));
  }
  return request('/api/reviews/ai-batch', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}
