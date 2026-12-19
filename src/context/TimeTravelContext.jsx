import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  fetchAnalyticsSnapshotApi,
  fetchAnalyticsTimelineApi,
  getStoredToken,
} from '../api/client';

const TimeTravelContext = createContext(null);

const SPEED_INTERVAL_MS = {
  1: 650,
  2: 320,
  5: 130,
};

function addDaysIso(isoDate, deltaDays) {
  if (!isoDate) return '';
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  return dt.toISOString().slice(0, 10);
}

export function TimeTravelProvider({ restaurantId, children }) {
  const [minDate, setMinDate] = useState(null);
  const [maxDate, setMaxDate] = useState(null);
  const [selectedDate, setSelectedDateState] = useState(null);
  const [timelineDays, setTimelineDays] = useState([]);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isLive, setIsLive] = useState(true);
  const [speed, setSpeed] = useState(1);
  const [timelineLoading, setTimelineLoading] = useState(false);
  const [snapshotLoading, setSnapshotLoading] = useState(false);
  const [snapshot, setSnapshot] = useState(null);
  const [error, setError] = useState('');

  const snapshotAbortRef = useRef(null);
  const debounceTimerRef = useRef(null);

  const clampDate = useCallback(
    (isoDate) => {
      if (!isoDate || !minDate || !maxDate) return isoDate;
      if (isoDate < minDate) return minDate;
      if (isoDate > maxDate) return maxDate;
      return isoDate;
    },
    [minDate, maxDate]
  );

  const setSelectedDate = useCallback(
    (nextOrUpdater) => {
      setSelectedDateState((prev) => {
        const raw = typeof nextOrUpdater === 'function' ? nextOrUpdater(prev) : nextOrUpdater;
        const clamped = clampDate(raw);
        if (maxDate && clamped !== maxDate) {
          setIsLive(false);
        }
        return clamped;
      });
    },
    [clampDate, maxDate]
  );

  // Fetch /api/analytics/timeline once per selected restaurant
  useEffect(() => {
    const token = getStoredToken();
    if (!token || !restaurantId) {
      setMinDate(null);
      setMaxDate(null);
      setSelectedDateState(null);
      setTimelineDays([]);
      setSnapshot(null);
      setIsPlaying(false);
      return undefined;
    }

    const controller = new AbortController();
    let active = true;
    setTimelineLoading(true);
    setError('');
    setIsPlaying(false);

    fetchAnalyticsTimelineApi(restaurantId, { signal: controller.signal })
      .then((res) => {
        if (!active) return;
        const first = res?.first_date || null;
        const last = res?.last_date || null;
        setMinDate(first);
        setMaxDate(last);
        setSelectedDateState(last);
        setTimelineDays(Array.isArray(res?.days) ? res.days : []);
        setSnapshot(null);
      })
      .catch((err) => {
        if (!active || err?.isAborted) return;
        setMinDate(null);
        setMaxDate(null);
        setSelectedDateState(null);
        setTimelineDays([]);
        setError(err?.message || 'Unable to load timeline data.');
      })
      .finally(() => {
        if (active) setTimelineLoading(false);
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [restaurantId]);

  // Fetch /api/analytics/snapshot when selectedDate changes (150ms debounced + AbortController)
  useEffect(() => {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    if (snapshotAbortRef.current) {
      snapshotAbortRef.current.abort();
      snapshotAbortRef.current = null;
    }

    const token = getStoredToken();
    if (!token || !restaurantId || !selectedDate) {
      setSnapshotLoading(false);
      return undefined;
    }

    setSnapshotLoading(true);
    debounceTimerRef.current = setTimeout(() => {
      const controller = new AbortController();
      snapshotAbortRef.current = controller;

      fetchAnalyticsSnapshotApi(restaurantId, selectedDate, { signal: controller.signal })
        .then((res) => {
          if (snapshotAbortRef.current !== controller) return;
          setSnapshot(res);
          setError('');
          setSnapshotLoading(false);
        })
        .catch((err) => {
          if (err?.isAborted || snapshotAbortRef.current !== controller) return;
          setError(err?.message || 'Unable to load snapshot for selected date.');
          setSnapshotLoading(false);
        });
    }, 150);

    return () => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
      if (snapshotAbortRef.current) {
        snapshotAbortRef.current.abort();
        snapshotAbortRef.current = null;
      }
    };
  }, [restaurantId, selectedDate]);

  // Auto-playback stepping one day at a time
  useEffect(() => {
    if (!isPlaying || !minDate || !maxDate) return undefined;
    const intervalMs = SPEED_INTERVAL_MS[speed] || 650;
    const timer = setInterval(() => {
      setSelectedDateState((prev) => {
        if (!prev || prev >= maxDate) {
          setIsPlaying(false);
          return maxDate;
        }
        const next = addDaysIso(prev, 1);
        if (next >= maxDate) {
          setIsPlaying(false);
          return maxDate;
        }
        return next;
      });
    }, intervalMs);

    return () => clearInterval(timer);
  }, [isPlaying, speed, minDate, maxDate]);

  const togglePlay = useCallback(() => {
    if (!minDate || !maxDate) return;
    setIsPlaying((prev) => {
      if (!prev && selectedDate && selectedDate >= maxDate) {
        setSelectedDateState(minDate);
      }
      return !prev;
    });
  }, [minDate, maxDate, selectedDate]);

  const stepDay = useCallback(
    (delta) => {
      if (!selectedDate || !minDate || !maxDate) return;
      setIsPlaying(false);
      setSelectedDateState((prev) => clampDate(addDaysIso(prev || maxDate, delta)));
    },
    [selectedDate, minDate, maxDate, clampDate]
  );

  const resetToToday = useCallback(() => {
    if (!maxDate) return;
    setIsPlaying(false);
    setIsLive(true);
    setSelectedDateState(maxDate);
  }, [maxDate]);

  const toggleLive = useCallback(() => {
    if (!maxDate) return;
    setIsPlaying(false);
    setIsLive((prev) => {
      const next = !prev;
      if (next) setSelectedDateState(maxDate);
      return next;
    });
  }, [maxDate]);

  // Poll real snapshot API every 15s when LIVE mode is active
  useEffect(() => {
    const token = getStoredToken();
    if (!isLive || !token || !restaurantId || !maxDate) return undefined;
    const interval = setInterval(() => {
      fetchAnalyticsSnapshotApi(restaurantId, maxDate)
        .then((res) => {
          if (res) setSnapshot(res);
        })
        .catch(() => {});
    }, 15000);
    return () => clearInterval(interval);
  }, [isLive, restaurantId, maxDate]);

  const countByDate = useMemo(() => {
    const map = new Map();
    for (const d of timelineDays) {
      map.set(d.date, d.count || 0);
    }
    return map;
  }, [timelineDays]);

  const newReviewsOnSelectedDate = selectedDate ? (countByDate.get(selectedDate) ?? 0) : 0;

  const value = useMemo(
    () => ({
      selectedDate,
      setSelectedDate,
      minDate,
      maxDate,
      timelineDays,
      newReviewsOnSelectedDate,
      isPlaying,
      setIsPlaying,
      togglePlay,
      isLive,
      toggleLive,
      speed,
      setSpeed,
      loading: timelineLoading || snapshotLoading,
      timelineLoading,
      snapshotLoading,
      snapshot,
      error,
      stepDay,
      resetToToday,
    }),
    [
      selectedDate,
      setSelectedDate,
      minDate,
      maxDate,
      timelineDays,
      newReviewsOnSelectedDate,
      isPlaying,
      togglePlay,
      speed,
      timelineLoading,
      snapshotLoading,
      snapshot,
      error,
      stepDay,
      resetToToday,
    ]
  );

  return <TimeTravelContext.Provider value={value}>{children}</TimeTravelContext.Provider>;
}

export function useTimeTravel() {
  const ctx = useContext(TimeTravelContext);
  if (!ctx) {
    throw new Error('useTimeTravel must be used inside a TimeTravelProvider');
  }
  return ctx;
}
