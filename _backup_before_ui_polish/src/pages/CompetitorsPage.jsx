import React, { useEffect, useMemo, useState } from 'react';
import { Badge } from '../components/Badge';
import { Icon } from '../components/Icon';
import { fetchCompetitorsApi, getStoredToken } from '../api/client';

// 6-Mo Trend column omitted because Zomato reviews lack dates.
const COLUMNS = [
  { key: 'name', label: 'Restaurant' },
  { key: 'region', label: 'Area' },
  { key: 'review_count', label: 'Review Count' },
  { key: 'avg_rating', label: 'Avg Rating' },
  { key: 'food_sentiment', label: 'Food Sentiment' },
  { key: 'service_sentiment', label: 'Service Sentiment' },
  { key: 'cleanliness', label: 'Cleanliness' },
];

export function CompetitorsPage({ restaurantId }) {
  const [rowsData, setRowsData] = useState([]);
  const [loading, setLoading] = useState(false);
  const [sortKey, setSortKey] = useState(null);
  const [sortDir, setSortDir] = useState('desc');

  useEffect(() => {
    let cancelled = false;
    async function load() {
      if (!getStoredToken() || !restaurantId) {
        setRowsData([]);
        return;
      }
      setLoading(true);
      try {
        const res = await fetchCompetitorsApi(restaurantId);
        if (!cancelled) setRowsData(res || []);
      } catch {
        if (!cancelled) setRowsData([]);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    load();
    return () => {
      cancelled = true;
    };
  }, [restaurantId]);

  const handleSort = (key) => {
    if (sortKey === key) {
      setSortDir((d) => (d === 'desc' ? 'asc' : 'desc'));
    } else {
      setSortKey(key);
      setSortDir('desc');
    }
  };

  const rows = useMemo(() => {
    if (!sortKey) return rowsData;
    return [...rowsData].sort((a, b) => {
      const av = a[sortKey];
      const bv = b[sortKey];
      if (typeof av === 'number' && typeof bv === 'number') {
        return sortDir === 'desc' ? bv - av : av - bv;
      }
      return sortDir === 'desc'
        ? String(bv).localeCompare(String(av))
        : String(av).localeCompare(String(bv));
    });
  }, [rowsData, sortKey, sortDir]);

  return (
    <section className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md overflow-hidden">
      <div className="w-full overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-light-outline-variant bg-light-surface-container-low">
              {COLUMNS.map((col) => {
                const isSorted = sortKey === col.key;
                return (
                  <th
                    key={col.key}
                    scope="col"
                    className="px-4 py-3.5 font-label text-label-sm uppercase tracking-wider text-light-on-surface-variant whitespace-nowrap"
                  >
                    <button
                      type="button"
                      onClick={() => handleSort(col.key)}
                      className="inline-flex items-center gap-1 uppercase hover:text-light-on-surface transition-colors duration-state-change"
                    >
                      <span>{col.label}</span>
                      {isSorted && (
                        <Icon
                          name={sortDir === 'desc' ? 'arrow_downward' : 'arrow_upward'}
                          size={14}
                        />
                      )}
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody className="divide-y divide-light-outline-variant">
            {loading ? (
              <tr>
                <td colSpan={7} className="px-5 py-8 text-center font-body text-body-md text-light-on-surface-variant">
                  Loading nearby Zomato competitors...
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-5 py-8 text-center font-body text-body-md text-light-on-surface-variant">
                  No peer restaurants available for comparison.
                </td>
              </tr>
            ) : (
              rows.map((row) => (
                <tr key={row.restaurant_id} className={row.is_self ? 'bg-teal-surface/30' : ''}>
                  <td className="px-5 py-4 font-title text-title-md text-light-on-surface whitespace-nowrap">
                    {row.name}
                    {row.is_self && (
                      <Badge tone="teal" className="ml-2">
                        Selected
                      </Badge>
                    )}
                  </td>
                  <td className="px-5 py-4 font-body text-body-sm text-light-on-surface-variant whitespace-nowrap">
                    {row.region}
                  </td>
                  <td className="px-5 py-4 font-mono text-mono-sm tabular-nums">
                    {row.review_count.toLocaleString()}
                  </td>
                  <td className="px-5 py-4 font-headline text-title-lg tabular-nums">
                    {row.review_count > 0 ? row.avg_rating.toFixed(1) : 'N/A'}
                  </td>
                  <td
                    className={`px-5 py-4 font-label text-label-lg tabular-nums ${
                      row.food_sentiment >= 80 ? 'text-positive' : 'text-light-on-surface'
                    }`}
                  >
                    {row.review_count > 0 ? `${row.food_sentiment}%` : 'N/A'}
                  </td>
                  <td
                    className={`px-5 py-4 font-label text-label-lg tabular-nums ${
                      row.service_sentiment >= 80
                        ? 'text-positive'
                        : row.service_sentiment > 0 && row.service_sentiment < 65
                        ? 'text-negative'
                        : 'text-light-on-surface'
                    }`}
                  >
                    {row.review_count > 0 ? `${row.service_sentiment}%` : 'N/A'}
                  </td>
                  <td
                    className={`px-5 py-4 font-label text-label-lg tabular-nums ${
                      row.cleanliness >= 84 ? 'text-positive' : 'text-light-on-surface'
                    }`}
                  >
                    {row.review_count > 0 ? `${row.cleanliness}%` : 'N/A'}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
