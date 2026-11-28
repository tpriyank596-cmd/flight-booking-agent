import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Loader2,
  Mic,
  MicOff,
  PhoneOff,
  Plane,
  RotateCcw,
  Send,
  ShieldAlert,
  Volume2,
  Wrench,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type {
  AgentActivityState,
  ToolActivityEntry,
  TranscriptEntry,
  VoiceName,
  VoiceSessionStatus,
} from '../types/booking.ts';

const CONCIERGE_PORTRAIT_URL =
  '/src/assets/images/concierge_agent_portrait_1795847154250.jpg';
const HORIZON_BANNER_URL =
  '/src/assets/images/aviation_wing_horizon_1795847151438.jpg';

const VOICE_OPTIONS: { name: VoiceName; tone: string }[] = [
  { name: 'Zephyr', tone: 'Warm · Balanced' },
  { name: 'Kore', tone: 'Crisp · Clear' },
  { name: 'Puck', tone: 'Bright · Natural' },
  { name: 'Charon', tone: 'Calm · Deep' },
  { name: 'Fenrir', tone: 'Steady · Direct' },
];

const QUICK_STARTERS = [
  'Book a one-way flight from New York to London on December 14 in Business class for 1 passenger.',
  'I need a round-trip economy flight from San Francisco to Tokyo leaving January 10 and returning January 18.',
  'Check nonstop flights from JFK to Los Angeles tomorrow morning for 2 passengers.',
];

interface VoiceConsoleProps {
  voiceStatus: VoiceSessionStatus;
  agentActivity: AgentActivityState;
  isMuted: boolean;
  voiceName: VoiceName;
  onVoiceNameChange: (voice: VoiceName) => void;
  isSendingText: boolean;
  errorMessage: string | null;
  onDismissError: () => void;
  transcript: TranscriptEntry[];
  spectrumBars: number[];
  onStartVoice: () => void;
  onStopVoice: () => void;
  onToggleMute: () => void;
  onSendText: (text: string) => void;
  onResetBooking: () => void;
}

function formatClock(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  } catch {
    return '';
  }
}

function InlineToolCard({ event }: { event: ToolActivityEntry }) {
  const [expanded, setExpanded] = useState(false);

  const statusColor =
    event.status === 'success'
      ? 'text-[#15803D]'
      : event.status === 'blocked'
        ? 'text-[#B45309]'
        : 'text-[#B91C1C]';

  const statusLabel =
    event.status === 'success'
      ? 'Completed'
      : event.status === 'blocked'
        ? 'Confirmation Guard'
        : 'Error';

  return (
    <div className="my-2 border border-slate-200 rounded-lg bg-[#F7F8FA]">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="w-full px-3.5 py-2.5 flex items-center justify-between gap-3 text-left cursor-pointer hover:bg-slate-100/70 transition-colors rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8]"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          {event.status === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-[#15803D] shrink-0" />
          ) : event.status === 'blocked' ? (
            <ShieldAlert className="w-4 h-4 text-[#B45309] shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 text-[#B91C1C] shrink-0" />
          )}
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs text-slate-500 flex-wrap">
              <span className="font-mono font-medium text-slate-900">
                {event.toolName}
              </span>
              <span aria-hidden="true">·</span>
              <span className={`font-medium ${statusColor}`}>{statusLabel}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">{event.durationMs}ms</span>
            </div>
            <p className="text-xs text-slate-600 truncate mt-0.5">{event.summary}</p>
          </div>
        </div>
        {expanded ? (
          <ChevronUp className="w-4 h-4 text-slate-400 shrink-0" />
        ) : (
          <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
        )}
      </button>

      {expanded && (
        <div className="px-3.5 pb-3 pt-1 border-t border-slate-200 grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
          <div>
            <div className="text-slate-500 font-medium mb-1">Arguments</div>
            <pre className="font-mono text-[11px] leading-relaxed text-slate-700 bg-white border border-slate-200 rounded p-2.5 overflow-x-auto max-h-40 thin-scrollbar">
              {JSON.stringify(event.args, null, 2)}
            </pre>
          </div>
          <div>
            <div className="text-slate-500 font-medium mb-1">Tool Output</div>
            <pre className="font-mono text-[11px] leading-relaxed text-slate-700 bg-white border border-slate-200 rounded p-2.5 overflow-x-auto max-h-40 thin-scrollbar">
              {JSON.stringify(event.result, null, 2)}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
}

export function VoiceConsole({
  voiceStatus,
  agentActivity,
  isMuted,
  voiceName,
  onVoiceNameChange,
  isSendingText,
  errorMessage,
  onDismissError,
  transcript,
  spectrumBars,
  onStartVoice,
  onStopVoice,
  onToggleMute,
  onSendText,
  onResetBooking,
}: VoiceConsoleProps) {
  const [inputText, setInputText] = useState('');
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [bannerFailed, setBannerFailed] = useState(false);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [transcript.length, transcript[transcript.length - 1]?.text]);

  const isLive = voiceStatus === 'connected';
  const isConnecting = voiceStatus === 'connecting';

  const statusText = isConnecting
    ? 'Connecting voice channel...'
    : isLive
      ? agentActivity === 'speaking'
        ? 'Sarah is speaking'
        : agentActivity === 'thinking'
          ? 'Processing request and tools'
          : isMuted
            ? 'Microphone muted'
            : 'Listening for your voice'
      : isSendingText
        ? 'Checking flights and details...'
        : 'Ready for voice call or message';

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!inputText.trim() || isSendingText) return;
    onSendText(inputText);
    setInputText('');
  };

  return (
    <section
      aria-label="Voice concierge workspace"
      className="bg-white border border-slate-200 rounded-xl flex flex-col min-h-[680px] lg:h-[calc(100vh-116px)]"
    >
      {/* Concierge Header + Live Acoustic Stage */}
      <div className="p-5 border-b border-slate-200">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-12 h-12 rounded-lg overflow-hidden bg-slate-100 border border-slate-200 shrink-0 flex items-center justify-center">
              {!avatarFailed ? (
                <img
                  src={CONCIERGE_PORTRAIT_URL}
                  alt="Sarah, Meridian Air Voice Concierge"
                  referrerPolicy="no-referrer"
                  onError={() => setAvatarFailed(true)}
                  className="w-full h-full object-cover"
                />
              ) : (
                <Plane className="w-5 h-5 text-slate-600" />
              )}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="text-base font-semibold text-slate-900 truncate">
                  Sarah · Reservations Concierge
                </h1>
              </div>
              <div className="flex items-center gap-2 text-xs text-slate-500 mt-0.5">
                {isLive && (
                  <span
                    aria-hidden="true"
                    className="w-2 h-2 rounded-full bg-[#15803D] shrink-0"
                  />
                )}
                <span className={isLive ? 'text-slate-700 font-medium' : ''}>
                  {statusText}
                </span>
                <span aria-hidden="true">·</span>
                <span>Voice: {voiceName}</span>
              </div>
            </div>
          </div>

          {/* Concierge Controls */}
          <div className="flex items-center gap-2 shrink-0">
            <label className="sr-only" htmlFor="voice-select">
              Select concierge voice
            </label>
            <select
              id="voice-select"
              value={voiceName}
              disabled={isLive || isConnecting}
              onChange={(e) => onVoiceNameChange(e.target.value as VoiceName)}
              className="h-9 px-2.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8] disabled:opacity-50 cursor-pointer"
            >
              {VOICE_OPTIONS.map((v) => (
                <option key={v.name} value={v.name}>
                  {v.name} ({v.tone})
                </option>
              ))}
            </select>

            {isLive && (
              <button
                type="button"
                onClick={onToggleMute}
                aria-label={isMuted ? 'Unmute microphone' : 'Mute microphone'}
                className={`h-9 px-3 inline-flex items-center gap-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8] ${
                  isMuted
                    ? 'bg-amber-50 border-amber-300 text-[#B45309]'
                    : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                }`}
              >
                {isMuted ? (
                  <>
                    <MicOff className="w-3.5 h-3.5 shrink-0" />
                    <span>Muted</span>
                  </>
                ) : (
                  <>
                    <Mic className="w-3.5 h-3.5 shrink-0" />
                    <span>Mic On</span>
                  </>
                )}
              </button>
            )}

            <button
              type="button"
              onClick={onResetBooking}
              title="Reset current booking draft"
              className="h-9 px-3 inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 bg-white hover:bg-slate-50 border border-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8]"
            >
              <RotateCcw className="w-3.5 h-3.5 shrink-0" />
              <span>Reset</span>
            </button>
          </div>
        </div>

        {/* Live Acoustic Waveform Bar — visible when connected or connecting */}
        {(isLive || isConnecting) && (
          <div className="mt-4 pt-4 border-t border-slate-100 flex items-center justify-between gap-4">
            <div className="flex items-center gap-2 text-xs text-slate-600 shrink-0">
              {agentActivity === 'speaking' ? (
                <Volume2 className="w-4 h-4 text-[#1D4ED8]" />
              ) : agentActivity === 'thinking' ? (
                <Loader2 className="w-4 h-4 text-[#1D4ED8] animate-spin" />
              ) : (
                <Mic className="w-4 h-4 text-[#15803D]" />
              )}
              <span className="font-medium whitespace-nowrap">
                {agentActivity === 'speaking'
                  ? 'Agent Audio'
                  : agentActivity === 'thinking'
                    ? 'Executing'
                    : isMuted
                      ? 'Input Muted'
                      : 'Microphone Live'}
              </span>
            </div>

            <div
              aria-hidden="true"
              className="flex-1 flex items-center justify-center gap-1.5 h-9 px-2"
            >
              {spectrumBars.map((val, idx) => {
                const heightPct = isLive ? Math.max(14, Math.round(val * 100)) : 20;
                const barColor =
                  agentActivity === 'speaking'
                    ? 'bg-[#1D4ED8]'
                    : isMuted
                      ? 'bg-slate-300'
                      : 'bg-slate-700';
                return (
                  <span
                    key={idx}
                    style={{
                      transform: `scaleY(${heightPct / 100})`,
                    }}
                    className={`w-1 h-8 rounded-sm origin-center transition-transform duration-75 ${barColor}`}
                  />
                );
              })}
            </div>

            <button
              type="button"
              onClick={onStopVoice}
              className="px-3 py-1.5 text-xs font-medium text-[#B91C1C] hover:bg-red-50 border border-red-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span className="inline-flex items-center gap-1.5">
                <PhoneOff className="w-3.5 h-3.5" />
                Hang Up
              </span>
            </button>
          </div>
        )}

        {/* Error Alert */}
        {errorMessage && (
          <div
            role="alert"
            className="mt-4 px-3.5 py-2.5 rounded-lg bg-red-50 border border-red-200 flex items-start justify-between gap-3 text-xs text-[#B91C1C]"
          >
            <div className="flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMessage}</span>
            </div>
            <button
              type="button"
              onClick={onDismissError}
              className="font-medium underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}
      </div>

      {/* Live Conversation Transcript */}
      <div className="flex-1 overflow-y-auto p-5 space-y-4 thin-scrollbar">
        {transcript.length === 0 ? (
          <div className="space-y-6">
            {/* Editorial Aviation Welcome Card */}
            <div className="relative rounded-xl overflow-hidden border border-slate-200 bg-slate-900">
              {!bannerFailed ? (
                <img
                  src={HORIZON_BANNER_URL}
                  alt="View over an airliner wing above sunlit clouds"
                  referrerPolicy="no-referrer"
                  onError={() => setBannerFailed(true)}
                  className="w-full h-48 object-cover"
                />
              ) : (
                <div className="w-full h-48 bg-gradient-to-br from-slate-800 to-slate-900 flex items-center justify-center">
                  <Plane className="w-10 h-10 text-slate-400" />
                </div>
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-slate-950/85 via-slate-950/45 to-slate-950/15 p-5 flex flex-col justify-end">
                <h2 className="text-xl font-semibold text-white tracking-tight">
                  Book your flight by natural conversation
                </h2>
                <p className="text-sm text-slate-200 mt-1 max-w-xl">
                  Start a live voice call with Sarah. She collects your route, dates, cabin, and passenger details, reads back the itemized summary for your confirmation, and executes the reservation tool call.
                </p>
                <div className="mt-4 flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={onStartVoice}
                    disabled={isConnecting}
                    className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Mic className="w-4 h-4 shrink-0" />
                    <span>Start Voice Call</span>
                  </button>
                  <span className="text-xs text-slate-300">
                    Or type a request below to test without a microphone
                  </span>
                </div>
              </div>
            </div>

            {/* 4-Stage Booking Flow Summary */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
              <div className="p-3.5 border border-slate-200 rounded-lg bg-[#F7F8FA]">
                <div className="text-xs font-mono text-slate-500">01 · Requirements</div>
                <p className="text-sm font-medium text-slate-900 mt-1">
                  Collect route, dates & travelers
                </p>
                <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                  Speak naturally. The dossier captures origin, destination, trip type, cabin class, and passenger info as you talk.
                </p>
              </div>
              <div className="p-3.5 border border-slate-200 rounded-lg bg-[#F7F8FA]">
                <div className="text-xs font-mono text-slate-500">02 · Flight Search</div>
                <p className="text-sm font-medium text-slate-900 mt-1">
                  Live inventory lookup
                </p>
                <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                  Sarah queries matching schedules and fares via <span className="font-mono text-slate-800">search_flights</span> and lets you choose your preferred flight.
                </p>
              </div>
              <div className="p-3.5 border border-slate-200 rounded-lg bg-[#F7F8FA]">
                <div className="text-xs font-mono text-slate-500">03 · Confirmation Gate</div>
                <p className="text-sm font-medium text-slate-900 mt-1">
                  Explicit readback before booking
                </p>
                <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                  Before any ticket is issued, <span className="font-mono text-slate-800">prepare_booking_confirmation</span> locks the total fare and asks you to verify every detail.
                </p>
              </div>
              <div className="p-3.5 border border-slate-200 rounded-lg bg-[#F7F8FA]">
                <div className="text-xs font-mono text-slate-500">04 · Reservation Tool</div>
                <p className="text-sm font-medium text-slate-900 mt-1">
                  PNR & e-ticket issuance
                </p>
                <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                  Only after you confirm does Sarah invoke <span className="font-mono text-slate-800">book_flight</span> to generate your PNR, seat assignment, and boarding pass.
                </p>
              </div>
            </div>

            {/* Sample Prompts */}
            <div className="pt-2 border-t border-slate-200">
              <div className="text-xs font-medium text-slate-500 mb-2.5">
                Quick test requests (click to send or say aloud after starting a call)
              </div>
              <div className="space-y-2">
                {QUICK_STARTERS.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => onSendText(prompt)}
                    className="w-full text-left px-3.5 py-2.5 text-sm text-slate-700 hover:text-slate-900 bg-white hover:bg-[#F7F8FA] border border-slate-200 rounded-lg transition-colors cursor-pointer"
                  >
                    “{prompt}”
                  </button>
                ))}
              </div>
            </div>
          </div>
        ) : (
          transcript.map((entry) => {
            if (entry.role === 'tool' && entry.toolEvent) {
              return <InlineToolCard key={entry.id} event={entry.toolEvent} />;
            }

            const isUser = entry.role === 'user';
            return (
              <div
                key={entry.id}
                className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
              >
                <div className="flex items-center gap-2 text-xs text-slate-500 mb-1">
                  <span className="font-medium text-slate-700">
                    {isUser ? 'You' : 'Sarah'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">
                    {formatClock(entry.timestamp)}
                  </span>
                </div>
                <div
                  className={`max-w-[85%] px-4 py-2.5 rounded-xl text-sm leading-relaxed ${
                    isUser
                      ? 'bg-[#0F172A] text-white'
                      : 'bg-[#F7F8FA] text-slate-900 border border-slate-200'
                  }`}
                >
                  {entry.text}
                </div>
              </div>
            );
          })
        )}

        {(isSendingText || (isLive && agentActivity === 'thinking')) && (
          <div className="flex items-center gap-2 text-xs text-slate-500 pt-1">
            <Wrench className="w-3.5 h-3.5 text-[#1D4ED8] animate-pulse" />
            <span>Sarah is checking flight availability and updating your dossier...</span>
          </div>
        )}
        <div ref={scrollEndRef} />
      </div>

      {/* Bottom Text Composer (works in both Voice Call and Text Mode) */}
      <form
        onSubmit={handleSubmit}
        className="p-4 border-t border-slate-200 bg-white rounded-b-xl flex items-center gap-3"
      >
        <input
          type="text"
          value={inputText}
          onChange={(e) => setInputText(e.target.value)}
          placeholder={
            isLive
              ? 'Speak aloud anytime, or type exact details like an email address...'
              : 'Type a flight request (or click Start Voice Call above to speak)...'
          }
          className="flex-1 h-10 px-3.5 text-sm text-slate-900 placeholder:text-slate-400 bg-[#F7F8FA] border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:border-[#1D4ED8] focus:ring-2 focus:ring-[#1D4ED8]/15 transition-colors"
        />
        <button
          type="submit"
          disabled={!inputText.trim() || isSendingText}
          className="h-10 px-4 inline-flex items-center gap-2 text-sm font-medium text-white bg-[#0F172A] hover:bg-slate-800 disabled:opacity-40 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8]"
        >
          {isSendingText ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <Send className="w-4 h-4" />
          )}
          <span>Send</span>
        </button>
      </form>
    </section>
  );
}
