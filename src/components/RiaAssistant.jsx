import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from './Icon';
import { RiaAvatar } from './RiaAvatar';
import { fetchBusinessHealthReportApi, getStoredToken, queryAssistantApi, queryPublicAssistantApi } from '../api/client';
import {
  getInstantQuestionAnswer,
  getOwnerVoiceAnswer,
  getRestaurantDataset,
  matchSpokenIntent,
  OWNER_VOICE_QUESTIONS,
  QUESTION_GROUPS,
} from '../utils/instantQuestionEngine';
import {
  getAvailableEnglishVoices,
  getSavedLanguage,
  getSavedMuteState,
  getSavedVoiceName,
  pickIndianFemaleVoice,
  saveLanguage,
  saveMuteState,
  saveVoiceName,
  speakKalpaText,
  SPEECH_LANG_CODES,
  stopKalpaSpeech,
} from '../utils/kalpaSpeech';

const LANGUAGE_OPTIONS = [
  { id: 'en', label: 'English' },
  { id: 'ta', label: 'தமிழ்' },
  { id: 'hi', label: 'हिन्दी' },
  { id: 'te', label: 'తెలుగు' },
  { id: 'kn', label: 'ಕನ್ನಡ' },
];

function detectClientScriptLang(text = '', fallback = 'en') {
  if (/[\u0B80-\u0BFF]/.test(text)) return 'ta';
  if (/[\u0900-\u097F]/.test(text)) return 'hi';
  if (/[\u0C00-\u0C7F]/.test(text)) return 'te';
  if (/[\u0C80-\u0CFF]/.test(text)) return 'kn';
  return fallback || 'en';
}
import {
  buildComparisonReport,
  buildOwnerGuidanceReport,
  buildReviewAnalysisReport,
  buildSentimentReport,
} from '../utils/assistantAnalyticsEngine';
import {
  getLoginTroubleshootAnswer,
  LOGIN_HELP_QUESTIONS,
  matchLoginTroubleshootIntent,
} from '../utils/loginDiagnostics';
import { getKalpanaStrings } from '../utils/kalpanaTranslations';

function resolveUserDisplayName(user) {
  if (!user) return '';
  const full = (user.fullName || user.full_name || '').trim();
  if (full) return full;
  const email = (user.email || '').trim();
  if (email.includes('@')) {
    return email.split('@')[0].trim();
  }
  return '';
}

function buildGreetingText(userName, lang = 'en') {
  const t = getKalpanaStrings(lang);
  return userName ? t.greetingWithName(userName) : t.greetingAnon;
}

const GREETING_SESSION_KEY = 'kalpa_greeted';

const QUICK_ACTIONS = [
  { id: 'guidance', label: 'Owner Action Plan', labelKn: 'ಮಾಲೀಕರ ಕಾರ್ಯ ಯೋಜನೆ', icon: 'assignment_turned_in' },
  { id: 'insights', label: 'View Restaurant Insights', labelKn: 'ರೆಸ್ಟೋರೆಂಟ್ ಒಳನೋಟ', icon: 'insights' },
  { id: 'analyze', label: 'Analyze Reviews', labelKn: 'ವಿಮರ್ಶೆ ವಿಶ್ಲೇಷಣೆ', icon: 'analytics' },
  { id: 'sentiment', label: 'Customer Sentiment', labelKn: 'ಗ್ರಾಹಕರ ಭಾವನೆ', icon: 'mood' },
  { id: 'compare', label: 'Restaurant Comparison', labelKn: 'ರೆಸ್ಟೋರೆಂಟ್ ಹೋಲಿಕೆ', icon: 'compare_arrows' },
  { id: 'ask', label: 'Ask a Question', labelKn: 'ಪ್ರಶ್ನೆ ಕೇಳಿ', icon: 'help_outline' },
];

function CollapsibleSection({ title, defaultOpen = false, children }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((p) => !p)}
        className="w-full px-3 py-2 flex items-center justify-between gap-2 text-left hover:bg-[var(--accent-tint)]/60 transition-colors"
      >
        <span className="font-label text-xs font-semibold text-[var(--text-primary)]">
          {title}
        </span>
        <Icon
          name={open ? 'expand_less' : 'expand_more'}
          size={16}
          className="text-[var(--text-secondary)] shrink-0"
        />
      </button>
      {open && (
        <div className="px-3 pb-2.5 pt-1 border-t border-[var(--border-subtle)] text-xs text-[var(--text-primary)] flex flex-col gap-2">
          {children}
        </div>
      )}
    </div>
  );
}

function SuggestionsBlock({ suggestions }) {
  if (!suggestions?.length) return null;
  return (
    <div className="p-2.5 rounded-xl bg-[var(--accent-tint)] border border-[var(--accent-border)] flex flex-col gap-1">
      <span className="font-label text-[11px] font-semibold uppercase tracking-wider text-[var(--accent-primary)]">
        Suggestions
      </span>
      <ul className="list-disc pl-4 flex flex-col gap-1 text-xs text-[var(--text-primary)]">
        {suggestions.map((s, idx) => (
          <li key={idx}>{s}</li>
        ))}
      </ul>
    </div>
  );
}

function QuoteList({ quotes, emptyText = 'Not enough data' }) {
  if (!quotes?.length) {
    return <span className="text-[var(--text-secondary)]">{emptyText}</span>;
  }
  return (
    <div className="flex flex-col gap-1.5">
      {quotes.map((q) => (
        <div
          key={q.id}
          className="p-2 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)]"
        >
          <span className="font-mono text-[11px] text-[var(--accent-primary)] block">
            {q.id} · {q.rating}
          </span>
          <p className="text-xs text-[var(--text-secondary)] italic">
            &ldquo;{q.quote}&rdquo;
          </p>
        </div>
      ))}
    </div>
  );
}

function AnalysisCard({ report }) {
  return (
    <div className="flex flex-col gap-2 w-full">
      <div className="p-3 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] flex flex-col gap-2">
        <h4 className="font-headline text-xs font-semibold text-[var(--accent-primary)]">
          Review Analysis — {report.restaurantName}
        </h4>
        <div className="grid grid-cols-2 gap-2">
          <div className="p-2 rounded-lg bg-[var(--bg-surface-subtle)]">
            <span className="text-[11px] text-[var(--text-secondary)] block">Total Reviews</span>
            <span className="font-headline text-sm font-bold tabular-nums">{report.totalReviews.toLocaleString()}</span>
          </div>
          <div className="p-2 rounded-lg bg-[var(--bg-surface-subtle)]">
            <span className="text-[11px] text-[var(--text-secondary)] block">Average Rating</span>
            <span className="font-headline text-sm font-bold text-[#ea580c] tabular-nums">{report.avgRating} ★</span>
          </div>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {report.starCounts.map((s) => (
            <span
              key={s.star}
              className="px-2 py-0.5 rounded-full bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] font-mono text-[11px] tabular-nums"
            >
              {s.star}★: {s.count}
            </span>
          ))}
        </div>
      </div>

      <CollapsibleSection title="Aspect Scores (Food, Taste, Service, Cleanliness, Price, Ambience)" defaultOpen>
        <div className="grid grid-cols-2 gap-1.5">
          {report.aspectStats.map((a) => (
            <div key={a.key} className="p-1.5 rounded-lg bg-[var(--bg-surface-subtle)] flex items-center justify-between gap-1">
              <span className="font-medium">{a.label}</span>
              <span className="font-mono text-[11px] text-[var(--text-secondary)] tabular-nums">
                {a.count > 0 ? `${a.avgRating}★ (${a.count})` : 'Not enough data'}
              </span>
            </div>
          ))}
        </div>
      </CollapsibleSection>

      <CollapsibleSection title="Top Keywords & Mentioned Dishes">
        <div>
          <span className="font-semibold block mb-1">Positive keywords:</span>
          {report.posKeywords.length ? (
            <div className="flex flex-wrap gap-1">
              {report.posKeywords.map((k) => (
                <span key={k.word} className="px-2 py-0.5 rounded-full bg-[var(--sentiment-positive-bg)] text-[var(--sentiment-positive)] text-[11px]">
                  {k.word} ({k.count})
                </span>
              ))}
            </div>
          ) : (
            <span className="text-[var(--text-secondary)]">Not enough data</span>
          )}
        </div>
        <div>
          <span className="font-semibold block mb-1">Negative keywords:</span>
          {report.negKeywords.length ? (
            <div className="flex flex-wrap gap-1">
              {report.negKeywords.map((k) => (
                <span key={k.word} className="px-2 py-0.5 rounded-full bg-[var(--sentiment-negative-bg)] text-[var(--sentiment-negative)] text-[11px]">
                  {k.word} ({k.count})
                </span>
              ))}
            </div>
          ) : (
            <span className="text-[var(--text-secondary)]">Not enough data</span>
          )}
        </div>
        <div>
          <span className="font-semibold block mb-1">Most mentioned dishes:</span>
          {report.topDishes.length ? (
            <div className="flex flex-wrap gap-1">
              {report.topDishes.map((d) => (
                <span key={d.name} className="px-2 py-0.5 rounded-full bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-[11px]">
                  {d.name} ({d.mentions})
                </span>
              ))}
            </div>
          ) : (
            <span className="text-[var(--text-secondary)]">Not enough data</span>
          )}
        </div>
      </CollapsibleSection>

      <CollapsibleSection title="3 Best & 3 Worst Review Quotes">
        <span className="font-semibold text-[var(--sentiment-positive)]">Best Quotes</span>
        <QuoteList quotes={report.bestQuotes} />
        <span className="font-semibold text-[var(--sentiment-negative)] mt-1">Worst Quotes</span>
        <QuoteList quotes={report.worstQuotes} />
      </CollapsibleSection>

      <SuggestionsBlock suggestions={report.suggestions} />
    </div>
  );
}

function SentimentCard({ report }) {
  return (
    <div className="flex flex-col gap-2 w-full">
      <div className="p-3 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] flex flex-col gap-2">
        <h4 className="font-headline text-xs font-semibold text-[var(--accent-primary)]">
          Customer Sentiment — {report.restaurantName}
        </h4>
        {/* Small Stacked Bar Chart */}
        <div className="w-full h-3 rounded-full overflow-hidden flex bg-[var(--bg-track)]">
          {report.positivePct > 0 && (
            <div style={{ width: `${report.positivePct}%` }} className="bg-[var(--sentiment-positive)] h-full" />
          )}
          {report.neutralPct > 0 && (
            <div style={{ width: `${report.neutralPct}%` }} className="bg-[var(--sentiment-neutral)] h-full" />
          )}
          {report.negativePct > 0 && (
            <div style={{ width: `${report.negativePct}%` }} className="bg-[var(--sentiment-negative)] h-full" />
          )}
        </div>
        <div className="flex flex-wrap gap-2 text-[11px] tabular-nums">
          <span className="text-[var(--sentiment-positive)] font-semibold">
            Positive: {report.positivePct}% ({report.positiveCount})
          </span>
          <span className="text-[var(--sentiment-neutral)] font-semibold">
            Neutral: {report.neutralPct}% ({report.neutralCount})
          </span>
          <span className="text-[var(--sentiment-negative)] font-semibold">
            Negative: {report.negativePct}% ({report.negativeCount})
          </span>
        </div>
      </div>

      <CollapsibleSection title="Sentiment by Aspect" defaultOpen>
        <div className="flex flex-col gap-1.5">
          {report.aspectStats.map((a) => (
            <div key={a.key} className="flex items-center justify-between gap-2 p-1.5 rounded-lg bg-[var(--bg-surface-subtle)]">
              <span className="font-medium">{a.label}</span>
              {a.count > 0 ? (
                <span className="font-mono text-[11px] tabular-nums">
                  <span className="text-[var(--sentiment-positive)]">+{a.positive}</span> /{' '}
                  <span className="text-[var(--sentiment-neutral)]">~{a.neutral}</span> /{' '}
                  <span className="text-[var(--sentiment-negative)]">-{a.negative}</span>
                </span>
              ) : (
                <span className="text-[11px] text-[var(--text-secondary)]">Not enough data</span>
              )}
            </div>
          ))}
        </div>
      </CollapsibleSection>

      <CollapsibleSection title="Reasons for Happiness & Complaints">
        <div>
          <span className="font-semibold text-[var(--sentiment-positive)] block mb-1">
            Top Appreciation:{' '}
            {report.happinessReasons.length
              ? report.happinessReasons.map((r) => `${r.name} (${r.count})`).join(', ')
              : 'Not enough data'}
          </span>
          <QuoteList quotes={report.happinessQuotes} />
        </div>
        <div>
          <span className="font-semibold text-[var(--sentiment-negative)] block mb-1 mt-1">
            Top Complaints:{' '}
            {report.complaintReasons.length
              ? report.complaintReasons.map((r) => `${r.name} (${r.count})`).join(', ')
              : 'Not enough data'}
          </span>
          <QuoteList quotes={report.complaintQuotes} />
        </div>
      </CollapsibleSection>

      <CollapsibleSection title="Trend Over Time">
        {report.trendPoints?.length ? (
          <div className="flex flex-col gap-1">
            {report.trendPoints.map((pt, idx) => (
              <div key={idx} className="flex justify-between font-mono text-[11px] tabular-nums">
                <span>{pt.period}</span>
                <span>{pt.avg_rating ? `${pt.avg_rating}★` : `${pt.mentions} mentions`}</span>
              </div>
            ))}
          </div>
        ) : (
          <span className="text-[var(--text-secondary)]">
            Not enough data (review dates are not available in this dataset).
          </span>
        )}
      </CollapsibleSection>

      <SuggestionsBlock suggestions={report.suggestions} />
    </div>
  );
}

function ComparisonCard({ report }) {
  return (
    <div className="flex flex-col gap-2 w-full">
      <CollapsibleSection title="Side-by-Side Comparison" defaultOpen>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-[11px]">
            <thead>
              <tr className="border-b border-[var(--border-subtle)] text-[var(--text-secondary)]">
                <th className="py-1.5 pr-2">Metric</th>
                {report.items.map((item) => (
                  <th key={item.id} className="py-1.5 px-1.5 font-semibold text-[var(--text-primary)]">
                    {item.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              <tr>
                <td className="py-1.5 pr-2 text-[var(--text-secondary)]">Rating</td>
                {report.items.map((it) => (
                  <td key={it.id} className="py-1.5 px-1.5 font-semibold tabular-nums">
                    {it.totalReviews > 0 ? `${it.avgRating.toFixed(1)}★` : 'Not enough data'}
                  </td>
                ))}
              </tr>
              <tr>
                <td className="py-1.5 pr-2 text-[var(--text-secondary)]">Reviews</td>
                {report.items.map((it) => (
                  <td key={it.id} className="py-1.5 px-1.5 tabular-nums">{it.totalReviews.toLocaleString()}</td>
                ))}
              </tr>
              <tr>
                <td className="py-1.5 pr-2 text-[var(--text-secondary)]">Positive %</td>
                {report.items.map((it) => (
                  <td key={it.id} className="py-1.5 px-1.5 text-[var(--sentiment-positive)] tabular-nums">
                    {it.positivePct}%
                  </td>
                ))}
              </tr>
              <tr>
                <td className="py-1.5 pr-2 text-[var(--text-secondary)]">Strengths</td>
                {report.items.map((it) => (
                  <td key={it.id} className="py-1.5 px-1.5">
                    {it.strengths.length ? it.strengths.join(', ') : 'Not enough data'}
                  </td>
                ))}
              </tr>
              <tr>
                <td className="py-1.5 pr-2 text-[var(--text-secondary)]">Weaknesses</td>
                {report.items.map((it) => (
                  <td key={it.id} className="py-1.5 px-1.5">
                    {it.weaknesses.length ? it.weaknesses.join(', ') : 'Not enough data'}
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
      </CollapsibleSection>

      <CollapsibleSection title="Winner by Aspect & Why">
        <div className="flex flex-col gap-1.5">
          {report.aspectWinners.map((w) => (
            <div key={w.label} className="p-1.5 rounded-lg bg-[var(--bg-surface-subtle)]">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold">{w.label}</span>
                <span className="font-label text-[11px] text-[var(--accent-primary)] font-semibold">
                  {w.winner}
                </span>
              </div>
              {w.reason && (
                <p className="text-[11px] text-[var(--text-secondary)]">{w.reason}</p>
              )}
            </div>
          ))}
        </div>
      </CollapsibleSection>

      <SuggestionsBlock suggestions={report.suggestions} />
    </div>
  );
}

function GuidanceCard({ report }) {
  return (
    <div className="flex flex-col gap-2 w-full">
      <div className="p-3 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
        <h4 className="font-headline text-xs font-semibold text-[var(--accent-primary)]">
          Owner Action Plan — {report.restaurantName}
        </h4>
        <p className="text-[11px] text-[var(--text-secondary)] mt-0.5 tabular-nums">
          Based on {report.totalReviews.toLocaleString()} reviews ({report.avgRating}★ avg)
        </p>
      </div>

      <CollapsibleSection title="Top Problems, Evidence & How to Check Improvement" defaultOpen>
        {report.actionPlan.length === 0 ? (
          <span className="text-[var(--text-secondary)]">
            No recurring complaint aspects found in this dataset yet.
          </span>
        ) : (
          <div className="flex flex-col gap-2.5">
            {report.actionPlan.map((item, idx) => (
              <div
                key={idx}
                className="p-2.5 rounded-lg bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] flex flex-col gap-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-xs text-[var(--text-primary)]">
                    {item.problem}
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                      item.priority === 'High'
                        ? 'bg-[var(--sentiment-negative-bg)] text-[var(--sentiment-negative)]'
                        : item.priority === 'Medium'
                        ? 'bg-[var(--sentiment-neutral-bg)] text-[var(--sentiment-neutral)]'
                        : 'bg-[var(--sentiment-positive-bg)] text-[var(--sentiment-positive)]'
                    }`}
                  >
                    {item.priority} Priority
                  </span>
                </div>
                <p className="text-xs text-[var(--text-primary)]">
                  <span className="font-semibold">What to do:</span> {item.whatToDo}
                </p>
                <p className="text-[11px] text-[var(--text-secondary)]">
                  <span className="font-semibold text-[var(--text-primary)]">How to check improvement:</span>{' '}
                  {item.howToCheck}
                </p>
                {item.evidence?.length > 0 && <QuoteList quotes={item.evidence} />}
              </div>
            ))}
          </div>
        )}
      </CollapsibleSection>

      <CollapsibleSection title="Similar Nearby Restaurants & What to Learn">
        {report.nearbyPeers.length === 0 ? (
          <span className="text-[var(--text-secondary)]">
            I don&apos;t have enough nearby restaurant data in my dataset.
          </span>
        ) : (
          <div className="flex flex-col gap-2">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-[11px]">
                <thead>
                  <tr className="border-b border-[var(--border-subtle)] text-[var(--text-secondary)]">
                    <th className="py-1 pr-2">Restaurant</th>
                    <th className="py-1 px-1.5">Rating</th>
                    <th className="py-1 px-1.5">Positive</th>
                    <th className="py-1 px-1.5">Reviews</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {report.nearbyPeers.map((peer) => (
                    <tr key={peer.id}>
                      <td className="py-1 pr-2 font-medium">{peer.name}</td>
                      <td className="py-1 px-1.5 tabular-nums">{Number(peer.avg_rating).toFixed(1)}★</td>
                      <td className="py-1 px-1.5 text-[var(--sentiment-positive)] tabular-nums">
                        {peer.positive_pct}%
                      </td>
                      <td className="py-1 px-1.5 tabular-nums">{peer.review_count}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {report.learnings.length > 0 && (
              <ul className="list-disc pl-4 flex flex-col gap-1 text-xs text-[var(--text-primary)]">
                {report.learnings.map((l, i) => (
                  <li key={i}>{l}</li>
                ))}
              </ul>
            )}
          </div>
        )}
      </CollapsibleSection>
    </div>
  );
}

export function RiaAssistant({
  user = null,
  restaurantId,
  restaurantName = 'Selected Restaurant',
  restaurants = [],
}) {
  const [lang, setLang] = useState(() => getSavedLanguage());
  const t = getKalpanaStrings(lang);
  const userName = resolveUserDisplayName(user);
  const greetingText = buildGreetingText(userName, lang);
  const [isOpen, setIsOpen] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);
  const [muted, setMuted] = useState(() => getSavedMuteState());
  const [showVoiceSettings, setShowVoiceSettings] = useState(false);
  const [voices, setVoices] = useState([]);
  const [selectedVoice, setSelectedVoice] = useState(() => getSavedVoiceName());
  const [isListening, setIsListening] = useState(false);
  const [listeningText, setListeningText] = useState('');
  const [micError, setMicError] = useState('');
  const [showGreeting, setShowGreeting] = useState(false);
  const [showQuestions, setShowQuestions] = useState(false);
  const [showComparePicker, setShowComparePicker] = useState(false);
  const [compareId1, setCompareId1] = useState('');
  const [compareId2, setCompareId2] = useState('');
  const [input, setInput] = useState('');
  const [loadingAi, setLoadingAi] = useState(false);
  const [voiceUnavailable, setVoiceUnavailable] = useState(false);
  const [healthSummary, setHealthSummary] = useState(null);
  const [healthBannerDismissed, setHealthBannerDismissed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setHealthBannerDismissed(false);
    if (!getStoredToken() || !restaurantId) {
      setHealthSummary(null);
      return undefined;
    }
    fetchBusinessHealthReportApi(restaurantId)
      .then((res) => {
        if (!cancelled && res) {
          const topRisk = (res.risks || []).find((r) => !r.limited_evidence);
          setHealthSummary({
            score: res.health_score,
            topRisk: topRisk ? `${topRisk.name} (${topRisk.risk_level})` : 'No major risks',
          });
        }
      })
      .catch(() => {
        if (!cancelled) setHealthSummary(null);
      });
    return () => {
      cancelled = true;
    };
  }, [restaurantId]);
  const recognitionRef = useRef(null);
  const fromMicRef = useRef(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [messages, setMessages] = useState([
    {
      id: 'welcome',
      role: 'assistant',
      text: WELCOME_MESSAGE,
      quotes: [],
    },
  ]);
  const endRef = useRef(null);

  const otherRestaurants = useMemo(
    () => restaurants.filter((r) => String(r.id) !== String(restaurantId)),
    [restaurants, restaurantId]
  );

  useEffect(() => {
    if (otherRestaurants.length > 0 && !otherRestaurants.some((r) => String(r.id) === String(compareId1))) {
      setCompareId1(String(otherRestaurants[0].id));
    }
  }, [otherRestaurants, compareId1]);

  useEffect(() => {
    if (isOpen && restaurantId) {
      getRestaurantDataset(restaurantId).catch(() => {});
    }
  }, [isOpen, restaurantId]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, showQuestions, showComparePicker, loadingAi, isListening]);

  // Load available English voices for the voice dropdown
  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return undefined;
    const syncVoices = () => {
      const list = getAvailableEnglishVoices();
      setVoices(list);
      if (!getSavedVoiceName() && list.length > 0) {
        const preferred = pickIndianFemaleVoice();
        if (preferred) setSelectedVoice(preferred.name);
      }
    };
    syncVoices();
    window.speechSynthesis.addEventListener?.('voiceschanged', syncVoices);
    return () => {
      window.speechSynthesis.removeEventListener?.('voiceschanged', syncVoices);
    };
  }, []);

  // Greet once per login session, with first-click fallback if browser blocks autoplay
  useEffect(() => {
    let cleanup = null;
    const sessionToken = userName ? `user:${userName}` : 'guest';
    try {
      const prev = sessionStorage.getItem(GREETING_SESSION_KEY);
      if (prev === sessionToken || (prev && !userName)) {
        return undefined;
      }
      sessionStorage.setItem(GREETING_SESSION_KEY, sessionToken);
    } catch {
      // continue even if sessionStorage is unavailable
    }

    setShowGreeting(true);
    setMessages((prev) =>
      prev.map((m) =>
        m.id === 'welcome'
          ? {
              ...m,
              text:
                lang === 'kn'
                  ? userName
                    ? `ನಮಸ್ಕಾರ ${userName}! ನಾನು ಕಲ್ಪನಾ. ನಿಮ್ಮ ರೆಸ್ಟೋರೆಂಟ್ ಬಗ್ಗೆ ನಾನು ಹೇಗೆ ಸಹಾಯ ಮಾಡಲಿ?`
                    : WELCOME_MESSAGE_KN
                  : userName
                  ? `Hi ${userName}! I'm Kalpana. How can I help you with your restaurant today?`
                  : WELCOME_MESSAGE,
            }
          : m
      )
    );

    const initialMuted = getSavedMuteState();
    if (!initialMuted) {
      const attachFirstClick = () => {
        const playOnClick = () => {
          window.removeEventListener('pointerdown', playOnClick);
          window.removeEventListener('keydown', playOnClick);
          if (!getSavedMuteState()) {
            speakKalpaText(greetingText, { muted: false, lang, voiceName: selectedVoice });
          }
        };
        window.addEventListener('pointerdown', playOnClick, { once: true });
        window.addEventListener('keydown', playOnClick, { once: true });
        cleanup = () => {
          window.removeEventListener('pointerdown', playOnClick);
          window.removeEventListener('keydown', playOnClick);
        };
      };
      speakKalpaText(greetingText, {
        muted: initialMuted,
        lang,
        voiceName: selectedVoice,
        onBlocked: attachFirstClick,
      });
    }

    return () => {
      cleanup?.();
    };
  }, [userName, greetingText]);

  const handleLanguageChange = (nextLang) => {
    setLang(nextLang);
    saveLanguage(nextLang);
    stopKalpaSpeech();
    setVoiceUnavailable(false);
    const nextT = getKalpanaStrings(nextLang);
    setMessages((prev) =>
      prev.map((m) =>
        m.id === 'welcome'
          ? {
              ...m,
              text: userName ? nextT.greetingWithName(userName) : nextT.welcome,
            }
          : m
      )
    );
  };

  const handleToggleMute = () => {
    setMuted((prev) => {
      const next = !prev;
      saveMuteState(next);
      if (next) stopKalpaSpeech();
      return next;
    });
  };

  const handleVoiceChange = (name) => {
    setSelectedVoice(name);
    saveVoiceName(name);
  };

  const handleTestVoice = () => {
    speakKalpaText("Hi! I'm Kalpa. This is how I sound.", {
      muted: false,
      voiceName: selectedVoice,
    });
  };

  const submitQuestion = async (rawText, { speakReply = false } = {}) => {
    const trimmed = (rawText || '').trim();
    if (!trimmed || loadingAi) return;

    setMessages((prev) => [...prev, { id: `u-${Date.now()}`, role: 'user', text: trimmed, quotes: [] }]);
    setLoadingAi(true);
    const hasToken = Boolean(getStoredToken());
    const effectiveLang = detectClientScriptLang(trimmed, lang);

    try {
      if (hasToken && restaurantId) {
        const intent = matchSpokenIntent(trimmed);
        if (intent) {
          if (intent.kind === 'guidance') {
            const report = await buildOwnerGuidanceReport(restaurantId);
            setMessages((prev) => [
              ...prev,
              {
                id: `a-${Date.now() + 1}`,
                role: 'assistant',
                text: report.type === 'empty' ? report.text : '',
                report: report.type === 'empty' ? null : report,
                quotes: [],
              },
            ]);
            if (speakReply && report.type === 'guidance') {
              const firstProb = report.actionPlan?.[0]?.problem || 'your top reviews';
              speakKalpaText(`Here is your owner action plan for ${report.restaurantName}, focusing first on ${firstProb}.`, {
                muted,
                lang: effectiveLang,
                voiceName: selectedVoice,
              });
            }
            return;
          }
          const answer =
            intent.kind === 'owner'
              ? await getOwnerVoiceAnswer(restaurantId, intent.id, effectiveLang)
              : await getInstantQuestionAnswer(restaurantId, intent.id, effectiveLang);
          setMessages((prev) => [
            ...prev,
            {
              id: `a-${Date.now() + 1}`,
              role: 'assistant',
              text: answer.text,
              quotes: answer.quotes || [],
            },
          ]);
          if (speakReply) {
            speakKalpaText(answer.spokenSummary || answer.text, {
              muted,
              lang: effectiveLang,
              voiceName: selectedVoice,
            });
          }
          return;
        }
      }

      if (!hasToken) {
        const troubleshootIntent = matchLoginTroubleshootIntent(trimmed);
        if (troubleshootIntent) {
          const diagAnswer = await getLoginTroubleshootAnswer(trimmed, effectiveLang);
          setMessages((prev) => [
            ...prev,
            {
              id: `a-${Date.now() + 1}`,
              role: 'assistant',
              text: diagAnswer.text,
              quotes: [],
            },
          ]);
          if (speakReply) {
            speakKalpaText(diagAnswer.spokenSummary || diagAnswer.text, {
              muted,
              lang: effectiveLang,
              voiceName: selectedVoice,
            });
          }
          return;
        }
      }

      const res = hasToken
        ? await queryAssistantApi(restaurantId, trimmed, effectiveLang)
        : await queryPublicAssistantApi(restaurantId, trimmed, effectiveLang);
      const bodyText =
        (res.sections || [])
          .map((s) => ((s.title || s.heading) ? `${s.title || s.heading}: ${s.body}` : s.body))
          .filter(Boolean)
          .join('\n\n') ||
        res.answer ||
        (effectiveLang === 'kn'
          ? 'ಲಭ್ಯವಿರುವ ವಿಮರ್ಶೆಗಳ ಆಧಾರದ ಮೇಲೆ, ಆಹಾರದ ಗುಣಮಟ್ಟ ಮತ್ತು ಸೇವೆಯ ವೇಗವನ್ನು ಸುಧಾರಿಸಲು ಗಮನಹರಿಸಿ.'
          : 'Based on available restaurant data, focus on your highest-praised dishes and resolving recent service or cleanliness feedback.');
      const quotes = (res.excerpts || []).slice(0, 2).map((ex) => ({
        id: ex.id,
        rating: ex.rating,
        quote: ex.quote,
      }));
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now() + 1}`,
          role: 'assistant',
          text: bodyText,
          quotes,
          suggestions: Array.isArray(res.suggestions) ? res.suggestions : [],
        },
      ]);
      if (speakReply) {
        setVoiceUnavailable(false);
        const firstSection = res.sections?.[0]?.body || bodyText;
        const shortSummary = firstSection.split(/(?<=[.!?।])\s+/).slice(0, 2).join(' ');
        try {
          speakKalpaText(shortSummary, {
            muted,
            lang: effectiveLang,
            voiceName: selectedVoice,
            onUnavailable: () => setVoiceUnavailable(true),
            onStart: () => setIsSpeaking(true),
            onEnd: () => setIsSpeaking(false),
          });
        } catch {
          setVoiceUnavailable(true);
        }
      }
    } catch (err) {
      if (!hasToken && err?.isNetworkError) {
        const diagAnswer = await getLoginTroubleshootAnswer(trimmed, effectiveLang);
        setMessages((prev) => [
          ...prev,
          {
            id: `a-${Date.now() + 1}`,
            role: 'assistant',
            text: diagAnswer.text,
            quotes: [],
          },
        ]);
        if (speakReply) {
          speakKalpaText(diagAnswer.spokenSummary || diagAnswer.text, {
            muted,
            lang: effectiveLang,
            voiceName: selectedVoice,
          });
        }
      } else {
        const friendlyError =
          effectiveLang === 'kn'
            ? `ಕ್ಷಮಿಸಿ, ಈಗ AI ಸಹಾಯಕನಿಂದ ಉತ್ತರ ಪಡೆಯಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ (${err?.message || 'ದೋಷ'}). ದಯವಿಟ್ಟು ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.`
            : err?.message || 'Unable to reach AI assistant right now. Please try again.';
        setMessages((prev) => [
          ...prev,
          {
            id: `a-${Date.now() + 1}`,
            role: 'assistant',
            text: friendlyError,
            quotes: [],
          },
        ]);
      }
    } finally {
      setLoadingAi(false);
    }
  };

  const handleMicToggle = () => {
    stopKalpaSpeech();
    setMicError('');

    if (isListening && recognitionRef.current) {
      recognitionRef.current.stop();
      setIsListening(false);
      return;
    }

    const SpeechRecognition =
      typeof window !== 'undefined' &&
      (window.SpeechRecognition || window.webkitSpeechRecognition);

    if (!SpeechRecognition) {
      setMicError('Voice input is not supported in this browser. Please try Chrome or Edge.');
      return;
    }

    try {
      const recognition = new SpeechRecognition();
      recognition.lang = SPEECH_LANG_CODES[lang] || 'en-IN';
      recognition.interimResults = true;
      recognition.continuous = false;

      let finalTranscript = '';

      recognition.onstart = () => {
        setIsListening(true);
        setListeningText('');
      };

      recognition.onresult = (event) => {
        let interim = '';
        for (let i = event.resultIndex; i < event.results.length; i += 1) {
          const piece = event.results[i][0]?.transcript || '';
          if (event.results[i].isFinal) {
            finalTranscript += `${piece} `;
          } else {
            interim += piece;
          }
        }
        const transcriptText = (finalTranscript + interim).trim();
        setListeningText(transcriptText);
        if (transcriptText) {
          setInput(transcriptText);
        }
      };

      recognition.onerror = (event) => {
        setIsListening(false);
        if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
          setMicError('Microphone access is blocked. Please allow microphone permission in your browser.');
        } else if (event.error === 'no-speech') {
          const repeatMsg =
            lang === 'kn'
              ? 'ನನಗೆ ಸ್ಪಷ್ಟವಾಗಿ ಕೇಳಿಸಲಿಲ್ಲ. ದಯವಿಟ್ಟು ಮತ್ತೊಮ್ಮೆ ಹೇಳಿ.'
              : "I didn't catch that. Could you please repeat your question?";
          setMessages((prev) => [
            ...prev,
            { id: `a-${Date.now()}`, role: 'assistant', text: repeatMsg, quotes: [] },
          ]);
          speakKalpaText(repeatMsg, { muted, lang, voiceName: selectedVoice });
        } else {
          setMicError(`Microphone error (${event.error}). Please try again.`);
        }
      };

      recognition.onend = () => {
        setIsListening(false);
        const spoken = finalTranscript.trim();
        setListeningText('');
        if (spoken) {
          fromMicRef.current = true;
          setInput(spoken);
        }
      };

      recognitionRef.current = recognition;
      recognition.start();
    } catch {
      setIsListening(false);
      setMicError('Unable to start voice recognition. Please check microphone permissions.');
    }
  };

  const handleLoginHelpQuestion = async (q) => {
    const labelText = lang === 'kn' ? q.labelKn : q.label;
    await submitQuestion(labelText, { speakReply: true });
  };

  const handleOwnerVoiceQuestion = async (q) => {
    const labelText = lang === 'kn' ? q.labelKn : q.label;
    if (!getStoredToken()) {
      await submitQuestion(labelText, { speakReply: true });
      return;
    }
    setMessages((prev) => [...prev, { id: `u-${Date.now()}`, role: 'user', text: labelText, quotes: [] }]);
    try {
      const answer = await getOwnerVoiceAnswer(restaurantId, q.id, lang);
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now() + 1}`,
          role: 'assistant',
          text: answer.text,
          quotes: answer.quotes || [],
        },
      ]);
      speakKalpaText(answer.spokenSummary || answer.text, {
        muted,
        lang,
        voiceName: selectedVoice,
      });
    } catch {
      const fallback = lang === 'kn' ? 'ಸಾಕಷ್ಟು ಡೇಟಾ ಲಭ್ಯವಿಲ್ಲ.' : 'Not enough data to answer that right now.';
      setMessages((prev) => [
        ...prev,
        { id: `a-${Date.now() + 1}`, role: 'assistant', text: fallback, quotes: [] },
      ]);
      speakKalpaText(fallback, { muted, lang, voiceName: selectedVoice });
    }
  };

  const handleInstantQuestion = async (questionId, label) => {
    if (!getStoredToken()) {
      await submitQuestion(label, { speakReply: false });
      return;
    }
    setMessages((prev) => [...prev, { id: `u-${Date.now()}`, role: 'user', text: label, quotes: [] }]);
    try {
      const answer = await getInstantQuestionAnswer(restaurantId, questionId, lang);
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now() + 1}`,
          role: 'assistant',
          text: answer.text,
          quotes: answer.quotes || [],
        },
      ]);
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now() + 1}`,
          role: 'assistant',
          text: 'Unable to load review data right now. Please try again.',
          quotes: [],
        },
      ]);
    }
  };

  const handleQuickAction = async (action) => {
    if (action.id === 'ask') {
      setShowComparePicker(false);
      setShowQuestions((prev) => !prev);
      return;
    }
    if (action.id === 'compare') {
      setShowQuestions(false);
      setShowComparePicker((prev) => !prev);
      return;
    }
    if (action.id === 'insights') {
      handleInstantQuestion('appreciate_most', action.label);
      return;
    }

    setMessages((prev) => [...prev, { id: `u-${Date.now()}`, role: 'user', text: action.label, quotes: [] }]);
    setLoadingAi(true);
    try {
      const report =
        action.id === 'guidance'
          ? await buildOwnerGuidanceReport(restaurantId)
          : action.id === 'analyze'
          ? await buildReviewAnalysisReport(restaurantId)
          : await buildSentimentReport(restaurantId);
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now() + 1}`,
          role: 'assistant',
          text: report.type === 'empty' ? report.text : '',
          report: report.type === 'empty' ? null : report,
          quotes: [],
        },
      ]);
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now() + 1}`,
          role: 'assistant',
          text: 'Not enough data to generate this report right now.',
          quotes: [],
        },
      ]);
    } finally {
      setLoadingAi(false);
    }
  };

  const handleRunComparison = async (e) => {
    e.preventDefault();
    const targets = [compareId1, compareId2].filter(Boolean);
    if (!targets.length) return;
    setShowComparePicker(false);
    setMessages((prev) => [
      ...prev,
      { id: `u-${Date.now()}`, role: 'user', text: 'Compare selected restaurants', quotes: [] },
    ]);
    setLoadingAi(true);
    try {
      const report = await buildComparisonReport(restaurantId, targets);
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now() + 1}`,
          role: 'assistant',
          text: report.type === 'empty' ? report.text : '',
          report: report.type === 'empty' ? null : report,
          quotes: [],
        },
      ]);
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now() + 1}`,
          role: 'assistant',
          text: 'Not enough data to compare the selected restaurants.',
          quotes: [],
        },
      ]);
    } finally {
      setLoadingAi(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || loadingAi) return;
    const shouldSpeak = fromMicRef.current;
    fromMicRef.current = false;
    setInput('');
    await submitQuestion(trimmed, { speakReply: shouldSpeak });
  };

  return (
    <div className="fixed bottom-3 right-3 z-40 flex flex-col items-end gap-2">
      {isOpen && (
        <section
          aria-label="Kalpa Virtual AI Assistant"
          className={`flex flex-col rounded-2xl overflow-hidden border border-[var(--border-subtle)] bg-[var(--bg-card)] shadow-2xl transition-all duration-200 ${
            isExpanded
              ? 'w-[calc(100vw-2rem)] sm:w-[680px] max-h-[88vh]'
              : 'w-[calc(100vw-2rem)] sm:w-[410px] max-h-[80vh]'
          }`}
        >
          {/* Plum + Gold Header */}
          <header
            className="px-4 py-3 text-[#F8F1F6] flex items-center justify-between gap-3 shrink-0 border-b border-[#E9B872]/25"
            style={{ background: 'linear-gradient(135deg, #2A1230 0%, #3E1848 55%, #5B2163 100%)' }}
          >
            <div className="flex items-center gap-3 min-w-0">
              <RiaAvatar size={40} className="shrink-0" />
              <div className="min-w-0">
                <h2 className="font-headline text-sm font-semibold text-white truncate">
                  Kalpana– Your ReviewIntel Assistant
                </h2>
                <p className="font-label text-[11px] text-white/80 truncate">
                  {restaurantName}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <select
                aria-label="Language switch"
                value={lang}
                onChange={(e) => handleLanguageChange(e.target.value)}
                className="rounded-lg bg-white/15 text-white border border-white/25 px-2 py-1 text-[11px] font-semibold focus:outline-none cursor-pointer mr-1"
              >
                {LANGUAGE_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id} className="bg-[#1b1220] text-white">
                    {opt.label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => setShowVoiceSettings((prev) => !prev)}
                aria-label="Voice settings"
                title="Voice settings"
                className="p-1.5 rounded-lg text-white/85 hover:text-white hover:bg-white/15 transition-colors"
              >
                <Icon name="tune" size={18} />
              </button>
              <button
                type="button"
                onClick={handleToggleMute}
                aria-label={muted ? 'Unmute Kalpa voice' : 'Mute Kalpa voice'}
                title={muted ? 'Unmute Kalpa voice' : 'Mute Kalpa voice'}
                className="p-1.5 rounded-lg text-white/85 hover:text-white hover:bg-white/15 transition-colors"
              >
                <Icon name={muted ? 'volume_off' : 'volume_up'} size={18} />
              </button>
              <button
                type="button"
                onClick={() => {
                  stopKalpaSpeech();
                  setIsSpeaking(false);
                }}
                aria-label="Stop speaking"
                title={isSpeaking ? 'Stop speaking' : 'Stop voice'}
                className={`p-1.5 rounded-lg transition-colors ${
                  isSpeaking
                    ? 'text-[#E9B872] bg-white/15 hover:bg-white/25'
                    : 'text-white/75 hover:text-white hover:bg-white/15'
                }`}
              >
                <Icon name="stop_circle" size={18} />
              </button>
              <button
                type="button"
                onClick={() => setIsExpanded((prev) => !prev)}
                aria-label={isExpanded ? 'Collapse window' : 'Expand window'}
                title={isExpanded ? 'Collapse window' : 'Expand window'}
                className="p-1.5 rounded-lg text-white/85 hover:text-white hover:bg-white/15 transition-colors"
              >
                <Icon name={isExpanded ? 'close_fullscreen' : 'open_in_full'} size={18} />
              </button>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                aria-label="Close Kalpa chat"
                className="p-1.5 rounded-lg text-white/85 hover:text-white hover:bg-white/15 transition-colors"
              >
                <Icon name="close" size={20} />
              </button>
            </div>
          </header>

          {/* Collapsible Voice Selector & Test Voice Bar */}
          {showVoiceSettings && (
            <div className="px-3.5 py-2.5 bg-[var(--bg-surface-subtle)] border-b border-[var(--border-subtle)] flex items-center gap-2 shrink-0">
              <select
                aria-label="Choose Kalpa voice"
                value={selectedVoice}
                onChange={(e) => handleVoiceChange(e.target.value)}
                className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)]"
              >
                {voices.length === 0 ? (
                  <option value="">Default English (India) voice</option>
                ) : (
                  voices.map((v) => (
                    <option key={v.name} value={v.name}>
                      {v.name} ({v.lang})
                    </option>
                  ))
                )}
              </select>
              <button
                type="button"
                onClick={handleTestVoice}
                className="px-2.5 py-1.5 rounded-lg bg-[#8b261d] hover:bg-[#701d16] text-white font-label text-xs font-semibold shrink-0 transition-colors"
              >
                Test voice
              </button>
            </div>
          )}

          {/* Messages */}
          <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-3 bg-[var(--bg-page)]/40">
            {messages.map((msg, idx) => {
              const isUser = msg.role === 'user';
              return (
                <div
                  key={msg.id}
                  className={`flex items-end gap-2 ${isUser ? 'justify-end' : 'justify-start'}`}
                >
                  {!isUser && <RiaAvatar size={28} />}
                  <div className={`max-w-[86%] flex flex-col gap-2 ${isUser ? 'items-end' : 'items-start'}`}>
                    {msg.text && (
                      <div className={`flex flex-col gap-1 ${isUser ? 'items-end' : 'items-start'}`}>
                        <div
                          className={`rounded-2xl px-3.5 py-2.5 font-body text-body-sm leading-relaxed whitespace-pre-line ${
                            isUser
                              ? 'bg-[#8b261d] text-white rounded-br-sm'
                              : 'bg-[var(--bg-elevated)] text-[var(--text-primary)] border border-[var(--border-subtle)] rounded-bl-sm shadow-sm'
                          }`}
                        >
                          {msg.text}
                        </div>
                        {!isUser && (
                          <button
                            type="button"
                            onClick={() => {
                              setVoiceUnavailable(false);
                              speakKalpaText(msg.text, {
                                muted: false,
                                lang: detectClientScriptLang(msg.text, lang),
                                voiceName: selectedVoice,
                                onUnavailable: () => setVoiceUnavailable(true),
                                onStart: () => setIsSpeaking(true),
                                onEnd: () => setIsSpeaking(false),
                              });
                            }}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] transition-colors"
                            title={t.listenLabel}
                          >
                            <span className="material-symbols-outlined text-[14px]">volume_up</span>
                            <span>{t.listenLabel}</span>
                          </button>
                        )}
                      </div>
                    )}

                    {!isUser && voiceUnavailable && idx === messages.length - 1 && (
                      <p className="text-[11px] text-[var(--text-secondary)] bg-[var(--bg-elevated)] px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)]">
                        {t.voiceMissingHint}
                      </p>
                    )}

                    {!isUser && Array.isArray(msg.suggestions) && msg.suggestions.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {msg.suggestions.map((chip) => (
                          <button
                            key={chip}
                            type="button"
                            onClick={() => submitQuestion(chip)}
                            className="px-2.5 py-1 rounded-full bg-[var(--bg-elevated)] hover:bg-[var(--accent-tint)] border border-[var(--border-subtle)] hover:border-[var(--accent-border)] text-[11px] font-label text-[var(--text-primary)] transition-colors"
                          >
                            {chip}
                          </button>
                        ))}
                      </div>
                    )}

                    {msg.report?.type === 'analysis' && <AnalysisCard report={msg.report} />}
                    {msg.report?.type === 'sentiment' && <SentimentCard report={msg.report} />}
                    {msg.report?.type === 'comparison' && <ComparisonCard report={msg.report} />}
                    {msg.report?.type === 'guidance' && <GuidanceCard report={msg.report} />}

                    {!isUser && healthSummary && !healthBannerDismissed && idx === messages.length - 1 && (
                      <div className="px-2.5 py-1.5 rounded-xl bg-[var(--accent-tint)] border border-[var(--accent-border)] flex items-center justify-between gap-2 text-[11px] text-[var(--text-primary)] w-full">
                        <span>
                          Health: <strong>{healthSummary.score}/100</strong> · {healthSummary.topRisk}
                        </span>
                        <button
                          type="button"
                          aria-label="Dismiss business health summary"
                          onClick={() => setHealthBannerDismissed(true)}
                          className="text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                        >
                          &times;
                        </button>
                      </div>
                    )}

                    {Array.isArray(msg.quotes) && msg.quotes.length > 0 && (
                      <div className="flex flex-col gap-1.5 w-full">
                        {msg.quotes.map((q) => (
                          <div
                            key={q.id}
                            className="p-2.5 rounded-xl bg-[var(--bg-surface-subtle)] border border-[var(--border-subtle)] text-left"
                          >
                            <span className="font-mono text-[11px] text-[var(--accent-primary)] block mb-0.5">
                              {q.id} · {q.rating}
                            </span>
                            <p className="font-body text-xs text-[var(--text-secondary)] italic">
                              &ldquo;{q.quote}&rdquo;
                            </p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}

            {loadingAi && (
              <div className="flex items-end gap-2 justify-start">
                <RiaAvatar size={28} />
                <div className="rounded-2xl rounded-bl-sm px-3.5 py-2.5 bg-[var(--bg-elevated)] border border-[var(--border-subtle)] font-body text-body-sm text-[var(--text-secondary)]">
                  {lang === 'kn' ? 'ವಿಮರ್ಶೆಗಳನ್ನು ವಿಶ್ಲೇಷಿಸಲಾಗುತ್ತಿದೆ...' : 'Analyzing reviews...'}
                </div>
              </div>
            )}

            {voiceUnavailable && !muted && (
              <div className="text-[11px] text-[var(--text-secondary)] px-1">
                Voice unavailable — showing text answer only.
              </div>
            )}

            {/* Quick-action buttons */}
            <div className="pt-1 flex flex-wrap gap-1.5">
              {QUICK_ACTIONS.map((action) => {
                const isActive =
                  (action.id === 'ask' && showQuestions) ||
                  (action.id === 'compare' && showComparePicker);
                return (
                  <button
                    key={action.id}
                    type="button"
                    onClick={() => handleQuickAction(action)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full border font-label text-label-sm transition-colors ${
                      isActive
                        ? 'bg-[#8b261d] text-white border-[#8b261d]'
                        : 'bg-[var(--bg-elevated)] border-[var(--border-subtle)] hover:border-[#8b261d] hover:bg-[var(--accent-tint)] text-[var(--text-primary)] hover:text-[var(--accent-primary)]'
                    }`}
                  >
                    <Icon
                      name={action.icon}
                      size={14}
                      className={isActive ? 'text-[#fed7aa]' : 'text-[#ea580c]'}
                    />
                    <span>{t.quickActions[action.id] || action.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Quick Questions: Login & Backend Help when logged out, Owner Quick Questions when logged in */}
            {!getStoredToken() ? (
              <div className="p-2.5 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] flex flex-col gap-1.5">
                <span className="font-label text-[11px] font-semibold uppercase tracking-wider text-[var(--accent-primary)] flex items-center gap-1">
                  <Icon name="build_circle" size={13} />
                  <span>{t.loginHelpHeading}</span>
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {LOGIN_HELP_QUESTIONS.map((q) => (
                    <button
                      key={q.id}
                      type="button"
                      onClick={() => handleLoginHelpQuestion(q)}
                      className="text-left px-2.5 py-1 rounded-lg bg-[var(--bg-surface-subtle)] hover:bg-[var(--accent-tint)] border border-[var(--border-subtle)] hover:border-[var(--accent-border)] font-body text-xs text-[var(--text-primary)] transition-colors"
                    >
                      {lang === 'kn' ? q.labelKn : q.label}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="p-2.5 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] flex flex-col gap-1.5">
                <span className="font-label text-[11px] font-semibold uppercase tracking-wider text-[var(--accent-primary)] flex items-center gap-1">
                  <Icon name="record_voice_over" size={13} />
                  <span>{t.ownerQuickHeading}</span>
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {OWNER_VOICE_QUESTIONS.map((q) => (
                    <button
                      key={q.id}
                      type="button"
                      onClick={() => handleOwnerVoiceQuestion(q)}
                      className="text-left px-2.5 py-1 rounded-lg bg-[var(--bg-surface-subtle)] hover:bg-[var(--accent-tint)] border border-[var(--border-subtle)] hover:border-[var(--accent-border)] font-body text-xs text-[var(--text-primary)] transition-colors"
                    >
                      {t.ownerQuestions[q.id] || q.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Restaurant Comparison Picker */}
            {showComparePicker && (
              <form
                onSubmit={handleRunComparison}
                className="p-3 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] flex flex-col gap-2.5"
              >
                <span className="font-label text-xs font-semibold text-[var(--accent-primary)]">
                  Compare {restaurantName} with:
                </span>
                <select
                  aria-label="First restaurant to compare"
                  value={compareId1}
                  onChange={(e) => setCompareId1(e.target.value)}
                  className="w-full px-3 py-1.5 rounded-lg bg-[var(--bg-card)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)]"
                >
                  {otherRestaurants.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.shortName || r.name}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Second restaurant to compare (optional)"
                  value={compareId2}
                  onChange={(e) => setCompareId2(e.target.value)}
                  className="w-full px-3 py-1.5 rounded-lg bg-[var(--bg-card)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)]"
                >
                  <option value="">Second restaurant (optional)</option>
                  {otherRestaurants
                    .filter((r) => String(r.id) !== String(compareId1))
                    .map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.shortName || r.name}
                      </option>
                    ))}
                </select>
                <button
                  type="submit"
                  disabled={!compareId1 || loadingAi}
                  className="px-3 py-1.5 rounded-lg bg-[#8b261d] hover:bg-[#701d16] disabled:opacity-50 text-white font-label text-xs font-semibold transition-colors"
                >
                  Compare Now
                </button>
              </form>
            )}

            {/* Grouped Instant Questions */}
            {showQuestions && (
              <div className="p-3 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] flex flex-col gap-3">
                {QUESTION_GROUPS.map((group) => (
                  <div key={group.heading} className="flex flex-col gap-1.5">
                    <h3 className="font-label text-[11px] font-semibold uppercase tracking-wider text-[var(--accent-primary)]">
                      {lang === 'kn' ? group.headingKn : group.heading}
                    </h3>
                    <div className="flex flex-col gap-1">
                      {group.questions.map((q) => (
                        <button
                          key={q.id}
                          type="button"
                          onClick={() => handleInstantQuestion(q.id, lang === 'kn' ? q.labelKn : q.label)}
                          className="text-left px-2.5 py-1.5 rounded-lg bg-[var(--bg-surface-subtle)]/70 hover:bg-[var(--accent-tint)] border border-transparent hover:border-[var(--accent-border)] font-body text-xs text-[var(--text-primary)] transition-colors"
                        >
                          {lang === 'kn' ? q.labelKn : q.label}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
            <div ref={endRef} />
          </div>

          {/* Listening / Mic Status */}
          {(isListening || micError) && (
            <div className="px-3.5 py-2 bg-[var(--bg-surface-subtle)] border-t border-[var(--border-subtle)] text-xs flex items-center justify-between gap-2 shrink-0">
              {isListening ? (
                <span className="text-[var(--accent-primary)] font-medium flex items-center gap-1.5 truncate">
                  <Icon name="graphic_eq" size={16} />
                  <span>
                    {t.listening}{' '}
                    {listeningText ? `"${listeningText}"` : ''}
                  </span>
                </span>
              ) : (
                <span className="text-[var(--sentiment-negative)]">{micError}</span>
              )}
            </div>
          )}

          {/* Free Typing & Voice Input Bar */}
          <form
            onSubmit={handleSubmit}
            className="p-3 bg-[var(--bg-card)] border-t border-[var(--border-subtle)] flex items-center gap-2 shrink-0"
          >
            <button
              type="button"
              onClick={handleMicToggle}
              aria-label={isListening ? 'Stop listening' : 'Speak a question'}
              title={isListening ? 'Stop listening' : 'Speak a question (en-IN)'}
              className={`w-9 h-9 rounded-xl border flex items-center justify-center transition-colors shrink-0 ${
                isListening
                  ? 'bg-[#ea580c] border-[#ea580c] text-white animate-pulse'
                  : 'bg-[var(--bg-elevated)] border-[var(--border-subtle)] text-[var(--text-primary)] hover:border-[#8b261d] hover:text-[var(--accent-primary)]'
              }`}
            >
              <Icon name={isListening ? 'mic_off' : 'mic'} size={18} />
            </button>
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={t.placeholder}
              aria-label="Ask Kalpana a question"
              disabled={loadingAi}
              className="flex-1 px-3.5 py-2 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] font-body text-body-sm text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:border-[#8b261d] focus:ring-1 focus:ring-[#8b261d]"
            />
            <button
              type="submit"
              disabled={loadingAi || !input.trim()}
              aria-label="Send message"
              className="w-9 h-9 rounded-xl bg-[#5B2163] hover:bg-[#46174D] dark:bg-[#E9B872] dark:hover:bg-[#F3CB8E] dark:text-[#160A17] disabled:opacity-50 text-[#F8F1F6] flex items-center justify-center transition-colors shrink-0"
            >
              <Icon name="send" size={18} />
            </button>
          </form>
        </section>
      )}

      {/* Small Post-Login Greeting Bubble */}
      {!isOpen && showGreeting && (
        <div
          role="status"
          className="max-w-[280px] p-3 rounded-2xl rounded-br-sm bg-[var(--bg-card)] border border-[var(--accent-border)] shadow-xl flex items-start gap-2.5"
        >
          <button
            type="button"
            onClick={() => {
              setShowGreeting(false);
              setIsOpen(true);
            }}
            className="text-left font-body text-xs text-[var(--text-primary)] leading-relaxed hover:text-[var(--accent-primary)] transition-colors"
          >
            {greetingText}
          </button>
          <div className="flex items-center gap-0.5 shrink-0">
            <button
              type="button"
              onClick={handleToggleMute}
              aria-label={muted ? 'Unmute Kalpa voice' : 'Mute Kalpa voice'}
              title={muted ? 'Unmute Kalpa voice' : 'Mute Kalpa voice'}
              className="p-1 rounded text-[var(--text-secondary)] hover:text-[var(--accent-primary)]"
            >
              <Icon name={muted ? 'volume_off' : 'volume_up'} size={15} />
            </button>
            <button
              type="button"
              onClick={() => setShowGreeting(false)}
              aria-label="Dismiss greeting"
              className="p-1 rounded text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              <Icon name="close" size={15} />
            </button>
          </div>
        </div>
      )}

      {/* Compact Floating Launcher Button (plum & gold, minimal footprint) */}
      <button
        type="button"
        onClick={() => {
          setShowGreeting(false);
          setIsOpen((prev) => !prev);
        }}
        aria-label={isOpen ? 'Close Kalpa Assistant' : 'Open Kalpa Assistant'}
        title="Ask Kalpana"
        className="group inline-flex items-center gap-1.5 p-1 pr-2.5 rounded-full bg-[#2A1230] hover:bg-[#371940] text-[#F8F1F6] border-2 border-[#E9B872] shadow-[0_6px_20px_rgba(22,10,23,0.5)] transition-transform hover:scale-[1.03]"
      >
        <RiaAvatar size={34} />
        <span className="hidden sm:inline font-label text-xs font-semibold text-[#F8F1F6]">
          Kalpana
        </span>
        <Icon name={isOpen ? 'expand_more' : 'chat'} size={15} className="text-[#E9B872]" />
      </button>
    </div>
  );
}
