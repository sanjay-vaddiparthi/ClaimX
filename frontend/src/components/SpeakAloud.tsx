import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Languages, LoaderCircle, Pause, Play, Square, Volume2 } from 'lucide-react';
import { assistantApi, extractErrorMessage } from '../services/api';

interface SpeakAloudProps {
  text: string;
  className?: string;
}

type SpeechState = 'idle' | 'speaking' | 'paused';

interface SpeechLanguage {
  value: string;
  locale: string;
  label: string;
  ariaLabel: string;
}

const LANGUAGE_KEY = 'claimx:speech-language';
const LANGUAGE_EVENT = 'claimx:speech-language-change';

export function setSpeechLanguagePreference(language: string): boolean {
  try {
    window.sessionStorage.setItem(LANGUAGE_KEY, language);
  } catch {
    return false;
  }
  window.dispatchEvent(new CustomEvent<string>(LANGUAGE_EVENT, { detail: language }));
  return true;
}

const CORE_LANGUAGES: SpeechLanguage[] = [
  { value: 'en', locale: 'en-IN', label: 'English (EN)', ariaLabel: 'Read aloud in English' },
  { value: 'hi', locale: 'hi-IN', label: 'Hindi — हिन्दी (HI)', ariaLabel: 'हिन्दी में पढ़ें' },
  { value: 'ta', locale: 'ta-IN', label: 'Tamil — தமிழ் (TA)', ariaLabel: 'தமிழில் வாசிக்கவும்' },
  { value: 'te', locale: 'te-IN', label: 'Telugu — తెలుగు (TE)', ariaLabel: 'తెలుగులో చదవండి' },
  { value: 'kn', locale: 'kn-IN', label: 'Kannada — ಕನ್ನಡ (KN)', ariaLabel: 'ಕನ್ನಡದಲ್ಲಿ ಓದಿ' },
  { value: 'mr', locale: 'mr-IN', label: 'Marathi — मराठी (MR)', ariaLabel: 'मराठीत वाचा' },
  { value: 'bn', locale: 'bn-IN', label: 'Bengali — বাংলা (BN)', ariaLabel: 'বাংলায় পড়ুন' },
];

const ADDITIONAL_INDIAN_LANGUAGES: Record<string, string> = {
  as: 'Assamese — অসমীয়া',
  gu: 'Gujarati — ગુજરાતી',
  ml: 'Malayalam — മലയാളം',
  or: 'Odia — ଓଡ଼ିଆ',
  pa: 'Punjabi — ਪੰਜਾਬੀ',
  ur: 'Urdu — اردو',
  ne: 'Nepali — नेपाली',
  sd: 'Sindhi — سنڌي',
};

function getStoredLanguage(): string {
  try {
    return window.sessionStorage.getItem(LANGUAGE_KEY) || 'en';
  } catch {
    return 'en';
  }
}

function getLocale(language: string, options: SpeechLanguage[]): string {
  return options.find((option) => option.value === language)?.locale || language;
}

function getRegionalLanguageOptions(voices: SpeechSynthesisVoice[]): SpeechLanguage[] {
  const coreValues = new Set(CORE_LANGUAGES.map((language) => language.locale.toLowerCase()));
  const uniqueVoices = new Map<string, SpeechSynthesisVoice>();
  voices
    .filter((voice) => /-[a-z]{2}$/i.test(voice.lang) && /-IN$/i.test(voice.lang))
    .forEach((voice) => {
      if (!coreValues.has(voice.lang.toLowerCase())) uniqueVoices.set(voice.lang.toLowerCase(), voice);
    });

  return Array.from(uniqueVoices.values()).map((voice) => {
    const languageCode = voice.lang.split('-')[0].toLowerCase();
    const name = ADDITIONAL_INDIAN_LANGUAGES[languageCode] || `${voice.lang} voice`;
    return {
      value: voice.lang,
      locale: voice.lang,
      label: `${name} (${voice.lang})`,
      ariaLabel: `Read aloud in ${name}`,
    };
  });
}

export const SpeakAloud: React.FC<SpeakAloudProps> = ({ text, className = '' }) => {
  const [state, setState] = useState<SpeechState>('idle');
  const [language, setLanguage] = useState(getStoredLanguage);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [languageMenuOpen, setLanguageMenuOpen] = useState(false);
  const [message, setMessage] = useState('');
  const [translating, setTranslating] = useState(false);
  const requestGeneration = useRef(0);
  const translationCache = useRef(new Map<string, string>());
  const supported = typeof window !== 'undefined'
    && 'speechSynthesis' in window
    && 'SpeechSynthesisUtterance' in window;

  const languages = useMemo(() => {
    const options = [...CORE_LANGUAGES, ...getRegionalLanguageOptions(voices)];
    if (!options.some((option) => option.value === language) && language !== 'en') {
      const code = language.split('-')[0].toLowerCase();
      const label = ADDITIONAL_INDIAN_LANGUAGES[code] || `${language} voice`;
      options.push({
        value: language,
        locale: language,
        label: `${label} (${language}) — unavailable`,
        ariaLabel: `Read aloud in ${label}`,
      });
    }
    return options;
  }, [voices, language]);
  const selectedLanguage = languages.find((option) => option.value === language) || CORE_LANGUAGES[0];

  useEffect(() => {
    if (!supported) return undefined;
    const updateVoices = () => setVoices(window.speechSynthesis.getVoices());
    updateVoices();
    window.speechSynthesis.addEventListener('voiceschanged', updateVoices);
    return () => window.speechSynthesis.removeEventListener('voiceschanged', updateVoices);
  }, [supported]);

  useEffect(() => {
    const handleLanguageChange = (event: Event) => {
      const selected = (event as CustomEvent<string>).detail;
      if (selected) {
        requestGeneration.current += 1;
        setTranslating(false);
        setLanguage(selected);
      }
    };
    window.addEventListener(LANGUAGE_EVENT, handleLanguageChange);
    return () => window.removeEventListener(LANGUAGE_EVENT, handleLanguageChange);
  }, []);

  useEffect(() => {
    return () => {
      if (supported) window.speechSynthesis.cancel();
    };
  }, [supported]);

  const changeLanguage = (nextLanguage: string) => {
    setLanguage(nextLanguage);
    setLanguageMenuOpen(false);
    setMessage('');
    if (!setSpeechLanguagePreference(nextLanguage)) {
      setMessage('Language preference could not be saved for this session.');
    }
  };

  const start = async () => {
    if (!supported || !text.trim()) return;
    const requestId = ++requestGeneration.current;
    const targetLanguage = language;
    let speechText = text.trim();
    setTranslating(targetLanguage !== 'en');
    setMessage('');
    if (targetLanguage !== 'en') {
      const cacheKey = `${targetLanguage}\u0000${speechText}`;
      try {
        let translated = translationCache.current.get(cacheKey);
        if (!translated) {
          const result = await assistantApi.translateText({
            text: speechText,
            language: targetLanguage,
          });
          translated = result.translated_text.trim();
          if (!translated) throw new Error('The translation service returned an empty result.');
          translationCache.current.set(cacheKey, translated);
        }
        if (requestId !== requestGeneration.current) return;
        speechText = translated;
      } catch (error) {
        if (requestId !== requestGeneration.current) return;
        setTranslating(false);
        setMessage(`Translation failed: ${extractErrorMessage(error)}`);
        return;
      }
    }
    if (requestId !== requestGeneration.current) return;
    setTranslating(false);
    window.speechSynthesis.cancel();
    const requestedLocale = getLocale(language, languages);
    const availableVoices = window.speechSynthesis.getVoices();
    const currentVoices = availableVoices.length > 0 ? availableVoices : voices;
    const languageVoices = currentVoices.filter((voice) =>
      voice.lang.toLowerCase().startsWith(requestedLocale.split('-')[0].toLowerCase()),
    );
    const voice = languageVoices.find((candidate) =>
      candidate.lang.toLowerCase() === requestedLocale.toLowerCase(),
    ) || languageVoices[0];
    const fallbackVoice = currentVoices.find((candidate) => candidate.lang.toLowerCase().startsWith('en-')) || currentVoices[0];

    const utterance = new SpeechSynthesisUtterance(speechText);
    if (voice) {
      utterance.voice = voice;
      utterance.lang = voice.lang;
    } else {
      utterance.lang = requestedLocale;
      if (currentVoices.length > 0) {
        if (fallbackVoice) {
          utterance.voice = fallbackVoice;
          utterance.lang = fallbackVoice.lang;
        }
        setMessage(`No ${selectedLanguage.label} voice is available on this device. Using a device voice instead.`);
      } else {
        setMessage(`No installed voices were reported. Trying ${selectedLanguage.label} with the browser's default voice.`);
      }
    }
    utterance.onend = () => setState('idle');
    utterance.onerror = () => {
      setState('idle');
      setMessage('Speech playback was not available. Try another language or browser voice.');
    };
    window.speechSynthesis.speak(utterance);
    setState('speaking');
  };

  const pauseOrResume = () => {
    if (state === 'paused') {
      window.speechSynthesis.resume();
      setState('speaking');
    } else if (state === 'speaking') {
      window.speechSynthesis.pause();
      setState('paused');
    }
  };

  const stop = () => {
    requestGeneration.current += 1;
    setTranslating(false);
    window.speechSynthesis.cancel();
    setState('idle');
  };

  if (!text.trim()) return null;

  return (
    <div className={`inline-flex flex-wrap items-center gap-1 ${className}`} aria-label="Read aloud controls">
      {state === 'idle' ? (
        <button
          type="button"
          onClick={start}
          disabled={!supported || translating}
          className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 shadow-sm transition hover:border-sky-300 hover:bg-sky-50 hover:text-brand-ink disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-700"
          aria-label={selectedLanguage.ariaLabel}
          title={!supported ? 'Speech is not supported in this browser' : translating ? 'Translating text before playback' : selectedLanguage.ariaLabel}
        >
          {translating
            ? <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
            : <Volume2 className="h-4 w-4" aria-hidden="true" />}
        </button>
      ) : (
        <>
          <span className="mr-1 inline-flex items-center gap-1 text-xs font-medium text-brand-ink" role="status">
            <Volume2 className="h-4 w-4 animate-pulse" aria-hidden="true" />
            {state === 'paused' ? 'Paused' : 'Reading'}
          </span>
          <button
            type="button"
            onClick={pauseOrResume}
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 shadow-sm hover:bg-slate-50"
            aria-label={state === 'paused' ? 'Resume speech' : 'Pause speech'}
          >
            {state === 'paused' ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}
          </button>
          <button
            type="button"
            onClick={stop}
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 shadow-sm hover:bg-slate-50"
            aria-label="Stop speech"
          >
            <Square className="h-4 w-4" />
          </button>
        </>
      )}
      <div className="relative">
        <button
          type="button"
          onClick={() => setLanguageMenuOpen((open) => !open)}
          aria-label="Change read aloud language"
          aria-expanded={languageMenuOpen}
          aria-haspopup="listbox"
          title="Change language"
          className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 shadow-sm transition hover:border-sky-300 hover:bg-sky-50 hover:text-brand-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-700"
        >
          <Languages className="h-4 w-4" aria-hidden="true" />
        </button>
        {languageMenuOpen && (
          <div className="absolute right-0 top-full z-50 mt-1.5 w-64 rounded-xl border border-slate-200 bg-white p-2 shadow-elevated">
            <label htmlFor="speech-language" className="mb-1 block px-2 text-xs font-semibold text-slate-600">
              Read aloud language
            </label>
            <select
              id="speech-language"
              autoFocus
              value={language}
              onChange={(event) => changeLanguage(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Escape') setLanguageMenuOpen(false);
              }}
              className="w-full rounded-lg border border-slate-200 bg-white p-1 text-sm text-slate-800 focus:border-sky-700 focus:outline-none focus:ring-2 focus:ring-sky-100"
            >
              <optgroup label="Requested languages">
                {CORE_LANGUAGES.map((option) => (
                  <option key={option.value} value={option.value}>{option.label}</option>
                ))}
              </optgroup>
              {languages.length > CORE_LANGUAGES.length && (
                <optgroup label="Other Indian voices on this device">
                  {languages.slice(CORE_LANGUAGES.length).map((option) => (
                    <option key={option.value} value={option.value}>{option.label}</option>
                  ))}
                </optgroup>
              )}
            </select>
          </div>
        )}
      </div>
      {message && (
        <span className="w-full text-right text-[11px] leading-4 text-amber-800" role="status" aria-live="polite">
          {message}
        </span>
      )}
      {translating && (
        <span className="w-full text-right text-[11px] leading-4 text-slate-600" role="status" aria-live="polite">
          Translating for playback…
        </span>
      )}
    </div>
  );
};
