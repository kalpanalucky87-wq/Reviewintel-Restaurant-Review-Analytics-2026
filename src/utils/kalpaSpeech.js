import { API_BASE } from '../api/client';

const MUTE_STORAGE_KEY = 'kalpa_muted';
const VOICE_STORAGE_KEY = 'kalpa_voice_name';
const LANG_STORAGE_KEY = 'kalpa_lang';

const FEMALE_VOICE_HINTS = [
  'neerja',
  'heera',
  'priya',
  'aditi',
  'raveena',
  'veena',
  'swara',
  'kavya',
  'aria',
  'jenny',
  'emma',
  'libby',
  'sonia',
  'natasha',
  'samantha',
  'victoria',
  'karen',
  'zira',
  'female',
  'woman',
];

let activeAudioElement = null;
let activeAudioUrl = null;

export function getSavedMuteState() {
  try {
    return localStorage.getItem(MUTE_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function saveMuteState(muted) {
  try {
    localStorage.setItem(MUTE_STORAGE_KEY, muted ? 'true' : 'false');
  } catch {
    // ignore storage errors
  }
}

export function getSavedVoiceName() {
  try {
    return localStorage.getItem(VOICE_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

export function saveVoiceName(voiceName) {
  try {
    if (voiceName) {
      localStorage.setItem(VOICE_STORAGE_KEY, voiceName);
    } else {
      localStorage.removeItem(VOICE_STORAGE_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

const VALID_LANGS = new Set(['en', 'ta', 'hi', 'te', 'kn']);

export const SPEECH_LANG_CODES = {
  en: 'en-IN',
  ta: 'ta-IN',
  hi: 'hi-IN',
  te: 'te-IN',
  kn: 'kn-IN',
};

export function getSavedLanguage() {
  try {
    const saved = localStorage.getItem(LANG_STORAGE_KEY) || 'en';
    return VALID_LANGS.has(saved) ? saved : 'en';
  } catch {
    return 'en';
  }
}

export function saveLanguage(lang) {
  try {
    localStorage.setItem(LANG_STORAGE_KEY, VALID_LANGS.has(lang) ? lang : 'en');
  } catch {
    // ignore storage errors
  }
}

export function isSpeechSupported() {
  return (
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    typeof SpeechSynthesisUtterance !== 'undefined'
  );
}

export function getAvailableEnglishVoices() {
  if (!isSpeechSupported()) return [];
  const voices = window.speechSynthesis.getVoices() || [];
  return voices.filter((v) => (v.lang || '').toLowerCase().startsWith('en'));
}

export function pickVoiceForLang(lang = 'en') {
  if (!isSpeechSupported()) return null;
  const voices = window.speechSynthesis.getVoices() || [];
  const prefix = (lang || 'en').toLowerCase();
  return (
    voices.find((v) => (v.lang || '').toLowerCase().replace('_', '-').startsWith(`${prefix}-in`)) ||
    voices.find((v) => (v.lang || '').toLowerCase().startsWith(prefix)) ||
    null
  );
}

export function pickKannadaVoice() {
  return pickVoiceForLang('kn');
}

export function pickIndianFemaleVoice(preferredName = '') {
  if (!isSpeechSupported()) return null;
  const voices = window.speechSynthesis.getVoices() || [];
  if (!voices.length) return null;

  const chosenName = preferredName || getSavedVoiceName();
  if (chosenName) {
    const exact = voices.find((v) => v.name === chosenName);
    if (exact) return exact;
  }

  const isFemale = (v) =>
    FEMALE_VOICE_HINTS.some((hint) => (v.name || '').toLowerCase().includes(hint));

  const enInVoices = voices.filter((v) =>
    (v.lang || '').toLowerCase().replace('_', '-').startsWith('en-in')
  );
  const enInFemale = enInVoices.find(isFemale);
  if (enInFemale) return enInFemale;

  const enFemale = voices.find(
    (v) => (v.lang || '').toLowerCase().startsWith('en') && isFemale(v)
  );
  if (enFemale) return enFemale;

  if (enInVoices.length) return enInVoices[0];

  return voices.find((v) => (v.lang || '').toLowerCase().startsWith('en')) || voices[0];
}

export function stopKalpaSpeech() {
  if (isSpeechSupported()) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // ignore
    }
  }
  if (activeAudioElement) {
    try {
      activeAudioElement.pause();
      activeAudioElement.currentTime = 0;
    } catch {
      // ignore
    }
    activeAudioElement = null;
  }
  if (activeAudioUrl) {
    try {
      URL.revokeObjectURL(activeAudioUrl);
    } catch {
      // ignore
    }
    activeAudioUrl = null;
  }
}

async function playBackendTts(text, lang = 'kn', onBlocked, onUnavailable) {
  try {
    const res = await fetch(`${API_BASE}/api/assistant/tts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: text.slice(0, 500), lang }),
    });
    if (!res.ok) {
      onUnavailable?.();
      return;
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const audio = new Audio(url);
    activeAudioElement = audio;
    activeAudioUrl = url;
    audio.onended = () => {
      stopKalpaSpeech();
    };
    await audio.play();
  } catch {
    onUnavailable?.();
    onBlocked?.();
  }
}

export function stripMarkdownForSpeech(raw = '') {
  return String(raw || '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[`*_~>#]+/g, ' ')
    .replace(/^\s*[-+•]\s+/gm, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function waitForVoices(timeoutMs = 500) {
  if (!isSpeechSupported()) return Promise.resolve([]);
  const existing = window.speechSynthesis.getVoices() || [];
  if (existing.length > 0) return Promise.resolve(existing);

  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      window.speechSynthesis.removeEventListener?.('voiceschanged', onChanged);
      resolve(window.speechSynthesis.getVoices() || []);
    };
    const onChanged = () => finish();
    window.speechSynthesis.addEventListener?.('voiceschanged', onChanged);
    window.setTimeout(finish, timeoutMs);
  });
}

export async function speakKalpaText(
  text,
  { muted = false, lang = 'en', voiceName = '', onBlocked, onUnavailable, onStart, onEnd } = {}
) {
  const cleanText = stripMarkdownForSpeech(text);
  if (muted || !cleanText) return;
  stopKalpaSpeech();

  if (lang && lang !== 'en') {
    const voices = await waitForVoices();
    const matchedVoice = voices.length ? pickVoiceForLang(lang) : null;
    if (!matchedVoice) {
      playBackendTts(cleanText, lang, onBlocked, onUnavailable);
      return;
    }
    try {
      const utterance = new SpeechSynthesisUtterance(cleanText);
      utterance.voice = matchedVoice;
      utterance.lang = matchedVoice.lang || SPEECH_LANG_CODES[lang] || 'en-IN';
      utterance.rate = 0.95;
      utterance.pitch = 1.05;
      utterance.onstart = () => onStart?.();
      utterance.onend = () => onEnd?.();
      utterance.onerror = () => onEnd?.();
      window.speechSynthesis.speak(utterance);
      return;
    } catch {
      playBackendTts(cleanText, lang, onBlocked, onUnavailable);
      return;
    }
  }

  if (!isSpeechSupported()) {
    onUnavailable?.();
    return;
  }

  try {
    await waitForVoices();
    window.speechSynthesis.cancel();

    const utterance = new SpeechSynthesisUtterance(cleanText);
    const voice = pickIndianFemaleVoice(voiceName);
    if (voice) {
      utterance.voice = voice;
      utterance.lang = voice.lang || 'en-IN';
    } else {
      utterance.lang = 'en-IN';
    }
    utterance.rate = 0.95;
    utterance.pitch = 1.1;

    let started = false;
    utterance.onstart = () => {
      started = true;
      onStart?.();
    };
    utterance.onend = () => {
      onEnd?.();
    };
    utterance.onerror = (event) => {
      onEnd?.();
      if (!started && (event?.error === 'not-allowed' || event?.error === 'interrupted')) {
        onBlocked?.();
      }
    };

    window.speechSynthesis.speak(utterance);

    if (onBlocked) {
      window.setTimeout(() => {
        if (!started && !window.speechSynthesis.speaking) {
          onBlocked();
        }
      }, 350);
    }
  } catch {
    onEnd?.();
    onBlocked?.();
  }
}
