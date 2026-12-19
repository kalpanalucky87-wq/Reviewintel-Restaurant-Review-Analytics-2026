import React, { useCallback, useMemo, useRef, useState } from 'react';
import { Icon } from './Icon';
import { useTimeTravel } from '../context/TimeTravelContext';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function formatDisplayDate(isoDate) {
  if (!isoDate || typeof isoDate !== 'string') return '--';
  const parts = isoDate.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return isoDate;
  const [y, m, d] = parts;
  const dd = String(d).padStart(2, '0');
  const mmm = MONTHS[m - 1] || '';
  return `${dd} ${mmm} ${y}`;
}

export function TimeTravelBar() {
  const {
    selectedDate,
    setSelectedDate,
    minDate,
    maxDate,
    timelineDays,
    newReviewsOnSelectedDate,
    isPlaying,
    togglePlay,
    isLive,
    toggleLive,
    speed,
    setSpeed,
    loading,
    timelineLoading,
    snapshotLoading,
    snapshot,
    error,
    stepDay,
    resetToToday,
  } = useTimeTravel();

  const trackRef = useRef(null);
  const [isDragging, setIsDragging] = useState(false);

  const totalDays = timelineDays.length;
  const currentIndex = useMemo(() => {
    if (!selectedDate || totalDays === 0) return 0;
    const idx = timelineDays.findIndex((d) => d.date === selectedDate);
    return idx >= 0 ? idx : totalDays - 1;
  }, [timelineDays, selectedDate, totalDays]);

  const progressPct = totalDays > 1 ? (currentIndex / (totalDays - 1)) * 100 : 100;

  // Up to 90 daily bars (or recent 90 days if range > 90) with selected date highlighted
  const visualBars = useMemo(() => {
    if (totalDays === 0) return [];
    const slice = totalDays <= 90 ? timelineDays : timelineDays.slice(-90);
    return slice.map((d) => ({
      key: d.date,
      label: formatDisplayDate(d.date),
      count: d.count || 0,
      isSelected: d.date === selectedDate,
    }));
  }, [timelineDays, totalDays, selectedDate]);

  const maxBarCount = useMemo(
    () => Math.max(1, ...visualBars.map((b) => b.count)),
    [visualBars]
  );

  const trackLabels = useMemo(() => {
    if (totalDays === 0) return [];
    if (totalDays === 1) return [{ pct: 0, text: formatDisplayDate(timelineDays[0].date) }];
    const midIdx = Math.floor((totalDays - 1) / 2);
    return [
      { pct: 0, text: formatDisplayDate(timelineDays[0].date) },
      { pct: 50, text: formatDisplayDate(timelineDays[midIdx].date) },
      { pct: 100, text: formatDisplayDate(timelineDays[totalDays - 1].date) },
    ];
  }, [timelineDays, totalDays]);

  const selectByClientX = useCallback(
    (clientX) => {
      if (!trackRef.current || totalDays <= 1) return;
      const rect = trackRef.current.getBoundingClientRect();
      const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
      const nextIdx = Math.round(ratio * (totalDays - 1));
      const target = timelineDays[nextIdx];
      if (target?.date) {
        setSelectedDate(target.date);
      }
    },
    [timelineDays, totalDays, setSelectedDate]
  );

  const handlePointerDown = (e) => {
    if (totalDays <= 1) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    setIsDragging(true);
    selectByClientX(e.clientX);
  };

  const handlePointerMove = (e) => {
    if (!isDragging) return;
    selectByClientX(e.clientX);
  };

  const handlePointerUp = () => {
    if (isDragging) setIsDragging(false);
  };

  if (timelineLoading) {
    return (
      <section
        aria-label="Time-Travel Timeline"
        className="ri-card p-4 shadow-lg"
      >
        <div className="flex flex-col gap-3 animate-pulse">
          <div className="flex items-center justify-between">
            <div className="h-5 w-44 rounded bg-[var(--accent-soft)]" />
            <div className="h-7 w-56 rounded bg-[var(--accent-soft)]" />
          </div>
          <div className="h-10 w-full rounded-xl bg-[var(--accent-soft)]" />
        </div>
      </section>
    );
  }

  if (!minDate || !maxDate || totalDays === 0) {
    return (
      <section
        aria-label="Time-Travel Timeline"
        className="ri-card p-4 flex items-center justify-between gap-3"
      >
        <div className="flex items-center gap-2.5 text-[var(--text-secondary)]">
          <Icon name="history_toggle_off" size={20} className="text-[var(--accent)]" />
          <span className="font-body text-body-sm font-medium">Historical data unavailable</span>
        </div>
        {error && <span className="text-xs text-[var(--negative)]">{error}</span>}
      </section>
    );
  }

  const isAtStart = selectedDate <= minDate;
  const isAtEnd = selectedDate >= maxDate;

  return (
    <section
      aria-label="Time-Travel Timeline"
      className="ri-card p-4 sm:p-5 text-[var(--text-primary)]"
    >
      {/* Top Row: Selected Date, Status & Playback Controls */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 mb-4">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[var(--accent-soft)] border border-[var(--accent-border)]">
            <Icon name="schedule" size={16} className="text-[var(--accent)]" />
            <span className="text-xs uppercase tracking-wider text-[var(--accent)] font-semibold">
              As of
            </span>
            <span
              data-testid="timetravel-selected-date"
              className="font-display text-sm sm:text-base font-bold text-[var(--text-primary)]"
            >
              {formatDisplayDate(selectedDate)}
            </span>
          </div>

          {newReviewsOnSelectedDate === 0 ? (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-xs text-[var(--text-secondary)]">
              <Icon name="info" size={13} className="text-[var(--accent)]" />
              No new reviews on this day
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[var(--accent-soft)] border border-[var(--accent-border)] text-xs text-[var(--text-primary)] font-medium">
              +{newReviewsOnSelectedDate} {newReviewsOnSelectedDate === 1 ? 'review' : 'reviews'} on this day
            </span>
          )}

          {snapshot && (
            <span className="text-xs text-[var(--text-secondary)]">
              Cumulative: <strong className="text-[var(--text-primary)]">{snapshot.total_reviews}</strong> reviews
            </span>
          )}

          {(loading || snapshotLoading) && (
            <span className="inline-flex items-center gap-1 text-xs text-[var(--accent)]">
              <span className="w-2 h-2 rounded-full bg-[var(--accent)] animate-ping" />
              Updating...
            </span>
          )}
        </div>

        {/* Controls */}
        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
          <button
            type="button"
            onClick={toggleLive}
            aria-pressed={isLive}
            title="Live sync with latest reviews"
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-bold tracking-wide transition-all border ${
              isLive
                ? 'bg-[#ef4444] text-white border-[#ef4444] shadow-[0_0_14px_rgba(239,68,68,0.45)]'
                : 'bg-[#ef4444]/15 text-[#ef4444] border-[#ef4444]/40 hover:bg-[#ef4444]/25'
            }`}
          >
            <span className={`w-2 h-2 rounded-full bg-current ${isLive ? 'animate-pulse' : ''}`} />
            <span>LIVE</span>
          </button>

          <button
            type="button"
            onClick={() => stepDay(-1)}
            disabled={isAtStart}
            aria-label="Previous day"
            title="Previous day"
            className="inline-flex items-center justify-center w-8 h-8 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] text-[var(--text-primary)] hover:border-[var(--accent)] hover:text-[var(--accent)] disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
          >
            <Icon name="chevron_left" size={18} />
          </button>

          <button
            type="button"
            onClick={togglePlay}
            aria-label={isPlaying ? 'Pause' : 'Play'}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--accent)] text-[var(--bg)] font-semibold text-xs hover:opacity-90 transition-opacity shadow-sm"
            style={{ color: 'var(--bg)' }}
          >
            <Icon name={isPlaying ? 'pause' : 'play_arrow'} size={16} />
            <span>{isPlaying ? 'Pause' : 'Play'}</span>
          </button>

          <button
            type="button"
            onClick={() => stepDay(1)}
            disabled={isAtEnd}
            aria-label="Next day"
            title="Next day"
            className="inline-flex items-center justify-center w-8 h-8 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] text-[var(--text-primary)] hover:border-[var(--accent)] hover:text-[var(--accent)] disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
          >
            <Icon name="chevron_right" size={18} />
          </button>

          {/* Speed selector */}
          <div
            role="group"
            aria-label="Playback speed"
            className="inline-flex items-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] p-0.5 ml-1"
          >
            {[1, 2, 5].map((opt) => (
              <button
                key={opt}
                type="button"
                onClick={() => setSpeed(opt)}
                className={`px-2 py-1 rounded-md text-xs font-semibold transition-colors ${
                  speed === opt
                    ? 'bg-[var(--accent)] text-[var(--bg)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {opt}x
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={resetToToday}
            disabled={isAtEnd && !isPlaying}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent)] text-xs font-medium hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed transition-opacity ml-1"
          >
            <Icon name="restart_alt" size={15} />
            <span>Reset</span>
          </button>
        </div>
      </div>

      {/* Activity Bars + Draggable Playhead */}
      <div className="relative pt-2 pb-1 select-none">
        {/* Up to 90 daily review-activity bars */}
        <div
          aria-hidden="true"
          className="h-9 flex items-end gap-[2px] px-1 mb-1.5 overflow-hidden"
        >
          {visualBars.map((bar) => {
            const heightPct = bar.count > 0 ? Math.max(18, Math.round((bar.count / maxBarCount) * 100)) : 8;
            return (
              <div
                key={bar.key}
                title={`${bar.label}: ${bar.count} reviews`}
                className={`flex-1 rounded-t-sm transition-all ${
                  bar.isSelected
                    ? 'bg-[var(--accent)] shadow-[0_0_8px_var(--accent-soft)]'
                    : bar.count > 0
                    ? 'bg-[var(--accent)]/45'
                    : 'bg-[var(--chart-track)]'
                }`}
                style={{ height: `${heightPct}%` }}
              />
            );
          })}
        </div>

        {/* Interactive Slider Track */}
        <div
          ref={trackRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className="relative h-6 flex items-center cursor-pointer touch-none"
        >
          <div className="w-full h-1.5 rounded-full bg-[var(--chart-track)] overflow-hidden">
            <div
              className="h-full rounded-full transition-[width] duration-75"
              style={{
                width: `${progressPct}%`,
                background: 'linear-gradient(90deg, var(--accent-2), var(--accent))',
              }}
            />
          </div>

          <input
            type="range"
            aria-label="Select timeline date"
            min={0}
            max={Math.max(0, totalDays - 1)}
            step={1}
            value={currentIndex}
            onChange={(e) => {
              const idx = Number(e.target.value);
              const target = timelineDays[idx];
              if (target?.date) setSelectedDate(target.date);
            }}
            className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10"
          />

          {/* Draggable Theme-Accent Playhead */}
          <div
            aria-hidden="true"
            className={`absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-5 h-5 rounded-full bg-[var(--accent)] border-2 border-[var(--bg)] shadow-[0_0_14px_var(--accent-soft)] pointer-events-none transition-transform ${
              isDragging ? 'scale-125' : 'scale-100'
            }`}
            style={{ left: `${progressPct}%` }}
          />
        </div>

        {/* Date Labels along the track */}
        <div className="flex items-center justify-between text-[11px] text-[var(--text-secondary)] mt-1">
          {trackLabels.map((lbl, idx) => (
            <span key={lbl.pct} className={idx === 1 ? 'hidden sm:inline' : ''}>
              {lbl.text}
            </span>
          ))}
        </div>
      </div>

      {error && (
        <p className="mt-2 text-xs text-[var(--negative)]">{error}</p>
      )}
    </section>
  );
}
