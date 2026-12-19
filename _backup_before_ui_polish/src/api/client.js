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

  let response;
  try {
    response = await fetch(path, { ...options, headers });
  } catch (err) {
    const networkErr = new Error('Backend server is unreachable.');
    networkErr.isNetworkError = true;
    networkErr.cause = err;
    throw networkErr;
  }

  if (response.status === 204) {
    return null;
  }

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const apiErr = new Error(data.detail || `Request failed (${response.status})`);
    apiErr.status = response.status;
    throw apiErr;
  }
  return data;
}

export function normalizeUser(apiUser) {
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
    sentiment: apiReview.sentiment,
    aspects: apiReview.aspects || [],
    aspectSummary: apiReview.aspect_summary || 'General',
    qualityStatus: apiReview.quality_status || 'Verified',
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
  const user = normalizeUser(res.user);
  setStoredSession(res.access_token, user);
  return { token: res.access_token, user };
}

export async function registerApi(payload) {
  const res = await request('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      full_name: payload.fullName,
      restaurant_name: payload.restaurantName,
      email: payload.email,
      password: payload.password,
      region: payload.region || 'Bangalore, IN',
    }),
  });
  const user = normalizeUser(res.user);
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

export async function fetchDashboardSummaryApi(restaurantId) {
  const qs = restaurantId ? `?restaurant_id=${encodeURIComponent(restaurantId)}` : '';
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
  sortBy = 'rating',
  sortOrder = 'desc',
  page = 1,
  pageSize = 5,
}) {
  const params = new URLSearchParams();
  if (restaurantId) params.set('restaurant_id', String(restaurantId));
  if (search) params.set('search', search);
  if (sentiment) params.set('sentiment', sentiment);
  if (aspect) params.set('aspect', aspect);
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

export async function queryAssistantApi(restaurantId, question) {
  return request('/api/assistant/query', {
    method: 'POST',
    body: JSON.stringify({
      restaurant_id: restaurantId ? Number(restaurantId) : null,
      question,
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
  const endpoint = `/api/reports/${reportId}/export/${format}`;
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
