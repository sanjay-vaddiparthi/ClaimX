import React, { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Bot,
  Globe2,
  Mic,
  Send,
  Sparkles,
  Square,
  Trash2,
  User as UserIcon,
} from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { SpeakAloud } from '../components/SpeakAloud';
import { StatusBadge } from '../components/StatusBadge';
import { assistantApi, claimsApi, extractErrorMessage } from '../services/api';
import type { AssistantQueryResponse, ClaimSummary } from '../types/api';
import { SUPPORTED_LANGUAGES, formatINR, formatLabel } from '../utils/format';

interface ChatTurn {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  language: string;
  isVoice?: boolean;
  response?: AssistantQueryResponse;
}

const SUGGESTED_QUESTIONS = [
  'What is my current claim status and why is it delayed yet?',
  'How much is covered by insurance and how much do I need to pay?',
  'Which documents are still missing from my claim?',
  'What policy clauses or deductions were applied?',
];

export const AssistantPage: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const [claims, setClaims] = useState<ClaimSummary[]>([]);
  const [selectedClaim, setSelectedClaim] = useState(searchParams.get('claim') || '');
  const [language, setLanguage] = useState(searchParams.get('lang') || 'en');
  const [isVoiceTranscript, setIsVoiceTranscript] = useState(false);
  const [recording, setRecording] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [question, setQuestion] = useState('');
  const [sending, setSending] = useState(false);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatTurn[]>([]);
  const [latestResponse, setLatestResponse] = useState<AssistantQueryResponse | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);

  useEffect(() => {
    claimsApi
      .list()
      .then((list) => {
        setClaims(list);
        if (!selectedClaim && list.length > 0) {
          setSelectedClaim(list[0].claim_number);
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!selectedClaim) {
      setMessages([]);
      return;
    }
    setLoadingHistory(true);
    assistantApi
      .getHistory(selectedClaim)
      .then((rows) => {
        setMessages(
          rows.map((row) => ({
            id: row.id,
            role: row.role,
            text: row.content,
            language: row.language,
            isVoice: row.is_voice,
          }))
        );
      })
      .catch(() => setMessages([]))
      .finally(() => setLoadingHistory(false));
  }, [selectedClaim]);

  const syncParams = (claimVal: string, langVal: string) => {
    const next = new URLSearchParams();
    if (claimVal) next.set('claim', claimVal);
    if (langVal) next.set('lang', langVal);
    setSearchParams(next);
  };

  const askAssistant = async (textToAsk: string, voiceMode = isVoiceTranscript) => {
    if (!selectedClaim || !textToAsk.trim()) return;
    setSending(true);
    setError(null);

    const userTurn: ChatTurn = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: textToAsk.trim(),
      language,
      isVoice: voiceMode,
    };
    setMessages((prev) => [...prev, userTurn]);
    setQuestion('');

    try {
      const res = await assistantApi.query({
        claim_number_or_id: selectedClaim,
        question: textToAsk.trim(),
        language,
        is_voice_transcript: voiceMode,
      });
      setLatestResponse(res);
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          text: res.answer,
          language: res.language,
          response: res,
        },
      ]);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setSending(false);
    }
  };

  const handleToggleRecording = async () => {
    setError(null);
    if (recording && mediaRecorderRef.current) {
      mediaRecorderRef.current.stop();
      setRecording(false);
      return;
    }

    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setError('Microphone recording is not supported in this browser.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      audioChunksRef.current = [];
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) audioChunksRef.current.push(event.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((track) => track.stop());
        const blob = new Blob(audioChunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        if (blob.size === 0) return;
        setTranscribing(true);
        setIsVoiceTranscript(true);
        try {
          const res = await assistantApi.transcribeAudio(blob, language);
          if (res.transcript.trim()) {
            setQuestion(res.transcript.trim());
            await askAssistant(res.transcript.trim(), true);
          }
        } catch (err) {
          setError(extractErrorMessage(err));
        } finally {
          setTranscribing(false);
        }
      };
      mediaRecorderRef.current = recorder;
      recorder.start();
      setRecording(true);
    } catch {
      setError('Could not access your microphone. Please allow microphone permission and try again.');
    }
  };

  const handleClearHistory = async () => {
    if (!selectedClaim) return;
    await assistantApi.clearHistory(selectedClaim);
    setMessages([]);
    setLatestResponse(null);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    askAssistant(question);
  };

  return (
    <div>
      <PageHeader
        title="Ask about a claim"
        subtitle="Speak or type in your preferred language. Conversations are saved per claim."
        breadcrumbs={[{ label: 'Dashboard', to: '/dashboard' }, { label: 'Claim help' }]}
        actions={
          selectedClaim ? (
            <Link to={`/claims/${selectedClaim}`} className="btn-secondary">
              Open claim
            </Link>
          ) : undefined
        }
      />

      {/* Config Bar */}
      <div className="card mb-6 grid gap-4 p-4 sm:grid-cols-3">
        <div>
          <label className="label-field">Choose a claim</label>
          <select
            value={selectedClaim}
            onChange={(e) => {
              setSelectedClaim(e.target.value);
              syncParams(e.target.value, language);
            }}
            className="input-field"
          >
            {claims.map((c) => (
              <option key={c.id} value={c.claim_number}>
                {c.claim_number} — {c.patient_name} ({formatLabel(c.stage)})
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="label-field">Answer language</label>
          <div className="relative">
            <Globe2 className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-900" />
            <select
              value={language}
              onChange={(e) => {
                setLanguage(e.target.value);
                syncParams(selectedClaim, e.target.value);
              }}
              className="input-field pl-9"
            >
              {SUPPORTED_LANGUAGES.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex items-end gap-2">
          <button
            type="button"
            onClick={handleToggleRecording}
            disabled={!selectedClaim || transcribing || sending}
            className={`flex-1 ${recording ? 'btn-navy bg-rose-700 hover:bg-rose-800' : 'btn-secondary'}`}
          >
            {recording ? <Square className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
            {recording ? 'Stop & transcribe' : transcribing ? 'Transcribing…' : 'Speak question'}
          </button>
          <button
            type="button"
            onClick={() => setIsVoiceTranscript((prev) => !prev)}
            className={`rounded-xl border px-3 py-2.5 text-xs font-bold ${
              isVoiceTranscript
                ? 'border-sky-700 bg-sky-50 text-brand-ink'
                : 'border-slate-200 bg-white text-slate-600'
            }`}
            title="Keep answers brief and natural for voice playback"
          >
            Voice style
          </button>
        </div>
      </div>

      {error && <div role="alert" className="mb-5 rounded-xl border border-rose-300 bg-rose-50 p-4 text-sm font-medium text-rose-800">{error}</div>}

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Chat Thread (7 cols) */}
        <div className="card flex h-[560px] flex-col overflow-hidden lg:col-span-7">
          <div className="flex items-center justify-between border-b border-blue-900 bg-gradient-to-r from-blue-700 to-blue-900 px-5 py-3.5 text-white">
            <div className="flex items-center gap-2">
              <Bot className="h-5 w-5 text-[#FFFFFF]" />
              <span className="text-sm font-bold">Claim support</span>
            </div>
            <div className="flex items-center gap-2">
              {messages.length > 0 && (
                <button
                  type="button"
                  onClick={handleClearHistory}
                  className="inline-flex items-center gap-1 rounded-lg border border-white/30 bg-white/10 px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-white/20"
                  title="Clear saved conversation"
                >
                  <Trash2 className="h-3 w-3" />
                  Clear
                </button>
              )}
              <span className="rounded-full border border-white/30 bg-white/15 px-2.5 py-0.5 text-[11px] font-bold uppercase text-white">
                {language}
              </span>
            </div>
          </div>

          <div className="flex-1 space-y-4 overflow-y-auto p-5">
            {loadingHistory ? (
              <p className="text-xs text-slate-500">Loading saved conversation…</p>
            ) : messages.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center text-center">
                <Sparkles className="h-9 w-9 text-slate-900" />
                <p className="mt-3 text-sm font-bold text-slate-900">
                  Ask about {selectedClaim || 'a claim'} in {language.toUpperCase()}
                </p>
                <p className="mt-1 max-w-md text-xs text-slate-600">
                  Answers use claim details, uploaded documents, and policy information. Use the microphone button to ask by voice.
                </p>
                <div className="mt-5 flex flex-wrap justify-center gap-2">
                  {SUGGESTED_QUESTIONS.map((q) => (
                    <button
                      key={q}
                      type="button"
                      onClick={() => askAssistant(q)}
                      disabled={sending}
                      className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-800 shadow-sm transition-all hover:-translate-y-0.5 hover:border-blue-300 hover:bg-blue-100 hover:shadow-card"
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}

            {messages.map((m) => (
              <div
                key={m.id}
                className={`flex gap-3 ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                {m.role === 'assistant' && (
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#1E405F] text-[#FFFFFF]">
                    <Bot className="h-4 w-4" />
                  </div>
                )}
                <div
                  className={`max-w-[82%] rounded-2xl px-4 py-3 text-sm leading-relaxed ${
                    m.role === 'user'
                      ? 'bg-[#1E405F] text-[#FFFFFF]'
                      : 'border border-blue-200 bg-blue-50 text-slate-900'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="whitespace-pre-line">{m.text}</p>
                    {m.role === 'assistant' && <SpeakAloud text={m.text} textLanguage={m.language} />}
                  </div>
                  {m.role === 'user' && m.isVoice && (
                    <p className="mt-1 text-[10px] font-semibold uppercase tracking-wider text-sky-200">
                      Voice question
                    </p>
                  )}
                  {m.role === 'assistant' && m.response && (
                    <p className="mt-2 text-[10px] font-semibold uppercase tracking-wider text-slate-600">
                      Based on claim and policy information ·{' '}
                      {m.response.structured_status.retrieved_rag_chunks?.length || 0} sources used
                    </p>
                  )}
                </div>
                {m.role === 'user' && (
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-blue-200 bg-blue-100 text-blue-800">
                    <UserIcon className="h-4 w-4" />
                  </div>
                )}
              </div>
            ))}
          </div>

          <form onSubmit={handleSubmit} className="flex gap-2 border-t border-[#1E405F]/15 bg-[#FFFFFF] p-4">
            <input
              type="text"
              required
              minLength={2}
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder={recording ? 'Listening… click Stop & transcribe when finished' : 'Ask what is happening with the claim or what information is still needed…'}
              className="input-field"
            />
            <button type="submit" disabled={sending || !selectedClaim} className="btn-primary shrink-0 px-5">
              <Send className="h-4 w-4" />
              {sending ? 'Thinking…' : 'Send'}
            </button>
          </form>
        </div>

        {/* Claim status and source information */}
        <div className="space-y-4 lg:col-span-5">
          <div className="card p-5">
            <h3 className="mb-3 text-sm font-bold uppercase tracking-wider text-slate-900">
              Claim at a glance
            </h3>
            {latestResponse ? (
              <div className="space-y-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold text-slate-900">
                    {latestResponse.structured_status.claim_number} — {latestResponse.structured_status.patient_name}
                  </span>
                  <StatusBadge value={latestResponse.structured_status.stage} />
                </div>
                <p className="text-slate-700">
                  <strong>Responsible team:</strong> {formatLabel(latestResponse.structured_status.current_owner)}
                </p>
                <p className="text-slate-700">
                  <strong>What's next:</strong> {latestResponse.structured_status.pending_action}
                </p>
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <div className="rounded-lg bg-slate-50 p-2.5">
                    <p className="font-bold text-slate-900">Requested</p>
                    <p className="text-sm font-extrabold text-slate-900">
                      {formatINR(latestResponse.structured_status.claimed_amount)}
                    </p>
                  </div>
                  <div className="rounded-lg border border-blue-100 bg-blue-50 p-2.5">
                    <p className="font-bold text-slate-900">You may owe</p>
                    <p className="text-sm font-extrabold text-slate-900">
                      {formatINR(latestResponse.structured_status.patient_payable_amount)}
                    </p>
                  </div>
                </div>
              </div>
            ) : (
              <p className="text-xs text-slate-600">
                Ask a question to see the claim status and information used for the answer.
              </p>
            )}
          </div>

          <div className="card p-5">
            <h3 className="mb-3 text-sm font-bold uppercase tracking-wider text-slate-900">
              Information used
            </h3>
            {latestResponse?.structured_status.retrieved_rag_chunks?.length ? (
              <div className="space-y-2.5">
                {latestResponse.structured_status.retrieved_rag_chunks.map((ch, idx) => (
                  <div key={idx} className="rounded-lg border border-[#1E405F]/15 bg-slate-50 p-3 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-slate-900">{formatLabel(ch.collection)}</span>
                      <span className="rounded-full bg-[#1E405F] px-2 py-0.5 text-[10px] font-bold text-[#FFFFFF]">
                        Match: {(ch.similarity_score * 100).toFixed(1)}%
                      </span>
                    </div>
                    <dl className="mt-2 space-y-1 text-[11px] text-slate-700">
                      {Object.entries(ch.metadata)
                        .filter(([key]) => /file|source|page|clause|document|title|category/i.test(key))
                        .map(([key, value]) => (
                          <div key={key} className="flex justify-between gap-2">
                            <dt className="font-semibold">{formatLabel(key)}</dt>
                            <dd className="text-right">{String(value)}</dd>
                          </div>
                        ))}
                    </dl>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-slate-600">No source information is available yet.</p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
