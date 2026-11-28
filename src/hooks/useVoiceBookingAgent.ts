import { useCallback, useEffect, useRef, useState } from 'react';
import { LiveAudioPlaybackQueue, LiveMicCapture } from '../lib/audioEngine.ts';
import type {
  AgentActivityState,
  BookingDraft,
  ConfirmationSummary,
  ConfirmedBooking,
  FlightOption,
  ToolActivityEntry,
  TranscriptEntry,
  VoiceName,
  VoiceSessionStatus,
} from '../types/booking.ts';

const BAR_COUNT = 20;

const INITIAL_MISSING_FIELDS = [
  'departure city or airport',
  'destination city or airport',
  'trip type (one-way or round-trip)',
  'departure date',
  'number of passengers',
  'cabin class',
  'selected flight from search results',
  'passenger full name',
  'passenger email address',
];

function createId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

export function useVoiceBookingAgent() {
  const [voiceStatus, setVoiceStatus] = useState<VoiceSessionStatus>('disconnected');
  const [agentActivity, setAgentActivity] = useState<AgentActivityState>('idle');
  const [isMuted, setIsMuted] = useState(false);
  const [voiceName, setVoiceName] = useState<VoiceName>('Zephyr');
  const [isSendingText, setIsSendingText] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [transcript, setTranscript] = useState<TranscriptEntry[]>([]);
  const [draft, setDraft] = useState<BookingDraft>({});
  const [missingFields, setMissingFields] = useState<string[]>(INITIAL_MISSING_FIELDS);
  const [matchedFlights, setMatchedFlights] = useState<FlightOption[]>([]);
  const [confirmationSummary, setConfirmationSummary] =
    useState<ConfirmationSummary | null>(null);
  const [activeBoardingPass, setActiveBoardingPass] =
    useState<ConfirmedBooking | null>(null);
  const [bookings, setBookings] = useState<ConfirmedBooking[]>([]);
  const [toolActivities, setToolActivities] = useState<ToolActivityEntry[]>([]);
  const [spectrumBars, setSpectrumBars] = useState<number[]>(
    () => new Array<number>(BAR_COUNT).fill(0)
  );

  // Refs for WebSocket, audio engine, and session state to prevent stale closures
  const wsRef = useRef<WebSocket | null>(null);
  const micRef = useRef<LiveMicCapture | null>(null);
  const playbackRef = useRef<LiveAudioPlaybackQueue | null>(null);
  const voiceStatusRef = useRef<VoiceSessionStatus>('disconnected');
  const textSessionIdRef = useRef<string>(createId('sess'));
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    voiceStatusRef.current = voiceStatus;
  }, [voiceStatus]);

  // Fetch initial bookings from server
  const refreshBookings = useCallback(async () => {
    try {
      const res = await fetch('/api/bookings');
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.bookings)) {
          setBookings(data.bookings);
        }
      }
    } catch {
      // Ignore transient network errors on initial load
    }
  }, []);

  useEffect(() => {
    refreshBookings();
  }, [refreshBookings]);

  // Real-time spectrum visualization loop driven by AnalyserNodes
  useEffect(() => {
    if (voiceStatus !== 'connected') {
      setSpectrumBars(new Array<number>(BAR_COUNT).fill(0));
      return;
    }

    let cancelled = false;
    const tick = () => {
      if (cancelled) return;
      const agentPlaying = playbackRef.current?.isPlaying() ?? false;
      const bars = agentPlaying
        ? playbackRef.current!.getSpectrum(BAR_COUNT)
        : micRef.current
          ? micRef.current.getSpectrum(BAR_COUNT)
          : new Array<number>(BAR_COUNT).fill(0);
      setSpectrumBars(bars);
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);

    return () => {
      cancelled = true;
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [voiceStatus]);

  const appendStreamingTranscript = useCallback(
    (role: 'user' | 'agent', chunk: string) => {
      if (!chunk) return;
      setTranscript((prev) => {
        const last = prev[prev.length - 1];
        if (last && last.role === role && !last.isFinal) {
          const needsSpace =
            last.text.length > 0 &&
            !/\s$/.test(last.text) &&
            !/^[\s.,!?;:'")]/.test(chunk);
          const updated: TranscriptEntry = {
            ...last,
            text: `${last.text}${needsSpace ? ' ' : ''}${chunk}`,
          };
          return [...prev.slice(0, -1), updated];
        }
        return [
          ...prev,
          {
            id: createId(role),
            role,
            text: chunk.trimStart(),
            timestamp: new Date().toISOString(),
            isFinal: false,
          },
        ];
      });
    },
    []
  );

  const finalizeOpenTranscripts = useCallback((roleFilter?: 'user' | 'agent') => {
    setTranscript((prev) =>
      prev.map((item) => {
        if (!item.isFinal && (!roleFilter || item.role === roleFilter)) {
          return { ...item, isFinal: true };
        }
        return item;
      })
    );
  }, []);

  const pushToolEntry = useCallback((activity: ToolActivityEntry) => {
    setToolActivities((prev) => [activity, ...prev]);
    setTranscript((prev) => [
      ...prev.map((item) => (item.isFinal ? item : { ...item, isFinal: true })),
      {
        id: activity.id,
        role: 'tool',
        text: activity.summary,
        timestamp: activity.timestamp,
        isFinal: true,
        toolEvent: activity,
      },
    ]);
  }, []);

  const stopVoiceSession = useCallback(async () => {
    if (wsRef.current) {
      try {
        wsRef.current.close();
      } catch {
        // Ignore close error
      }
      wsRef.current = null;
    }
    if (micRef.current) {
      await micRef.current.stop();
      micRef.current = null;
    }
    if (playbackRef.current) {
      await playbackRef.current.dispose();
      playbackRef.current = null;
    }
    setVoiceStatus('disconnected');
    setAgentActivity('idle');
    setIsMuted(false);
    finalizeOpenTranscripts();
  }, [finalizeOpenTranscripts]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      void stopVoiceSession();
    };
  }, [stopVoiceSession]);

  const startVoiceSession = useCallback(
    async (routeHint?: string) => {
      setErrorMessage(null);
      await stopVoiceSession();
      setVoiceStatus('connecting');
      setAgentActivity('thinking');

      try {
        const playback = new LiveAudioPlaybackQueue();
        await playback.ensureReady();
        playbackRef.current = playback;

        const mic = new LiveMicCapture();
        await mic.start((base64Pcm16k) => {
          const ws = wsRef.current;
          if (ws && ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'audio', data: base64Pcm16k }));
          }
        });
        micRef.current = mic;

        const wsProto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const wsUrl = `${wsProto}//${window.location.host}/live?voice=${encodeURIComponent(voiceName)}`;
        const ws = new WebSocket(wsUrl);
        wsRef.current = ws;

        ws.onmessage = (event) => {
          let msg: Record<string, unknown>;
          try {
            msg = JSON.parse(String(event.data));
          } catch {
            return;
          }

          const type = msg.type;

          if (type === 'session_ready') {
            setVoiceStatus('connected');
            setAgentActivity('listening');
            if (Array.isArray(msg.bookings)) {
              setBookings(msg.bookings as ConfirmedBooking[]);
            }
            ws.send(JSON.stringify({ type: 'kickoff', routeHint }));
            return;
          }

          if (type === 'audio' && typeof msg.data === 'string') {
            setAgentActivity('speaking');
            const sampleRate = typeof msg.sampleRate === 'number' ? msg.sampleRate : 24000;
            playbackRef.current?.enqueuePcmBase64(msg.data, sampleRate, () => {
              if (voiceStatusRef.current === 'connected') {
                setAgentActivity('listening');
              }
            });
            return;
          }

          if (type === 'interrupted') {
            playbackRef.current?.interrupt();
            finalizeOpenTranscripts('agent');
            setAgentActivity('listening');
            return;
          }

          if (type === 'input_transcript' && typeof msg.text === 'string') {
            finalizeOpenTranscripts('agent');
            appendStreamingTranscript('user', msg.text);
            return;
          }

          if (type === 'output_transcript' && typeof msg.text === 'string') {
            finalizeOpenTranscripts('user');
            appendStreamingTranscript('agent', msg.text);
            return;
          }

          if (type === 'turn_complete') {
            finalizeOpenTranscripts();
            if (!playbackRef.current?.isPlaying()) {
              setAgentActivity('listening');
            }
            return;
          }

          if (type === 'interaction_status') {
            if (msg.status === 'IN_PROGRESS') {
              if (!playbackRef.current?.isPlaying()) {
                setAgentActivity('thinking');
              }
            } else if (msg.status === 'IDLE') {
              if (!playbackRef.current?.isPlaying()) {
                setAgentActivity('listening');
              }
            }
            return;
          }

          if (type === 'tool_activity' && msg.activity) {
            const activity = msg.activity as ToolActivityEntry;
            pushToolEntry(activity);

            if (msg.draft) {
              setDraft(msg.draft as BookingDraft);
            }
            if (Array.isArray(msg.missingFields)) {
              setMissingFields(msg.missingFields as string[]);
            }
            if (Array.isArray(msg.flights)) {
              setMatchedFlights(msg.flights as FlightOption[]);
            }
            if ('confirmationSummary' in msg) {
              setConfirmationSummary(
                (msg.confirmationSummary as ConfirmationSummary | null) ?? null
              );
            }
            if (msg.confirmedBooking) {
              const booked = msg.confirmedBooking as ConfirmedBooking;
              setActiveBoardingPass(booked);
              setConfirmationSummary(null);
              setBookings((prev) => [booked, ...prev]);
            }
            return;
          }

          if (type === 'draft_reset') {
            setDraft((msg.draft as BookingDraft) ?? {});
            setMissingFields(
              Array.isArray(msg.missingFields)
                ? (msg.missingFields as string[])
                : INITIAL_MISSING_FIELDS
            );
            setMatchedFlights([]);
            setConfirmationSummary(null);
            setActiveBoardingPass(null);
            return;
          }

          if (type === 'error') {
            setErrorMessage(
              typeof msg.message === 'string'
                ? msg.message
                : 'Voice session encountered an error.'
            );
            setVoiceStatus('error');
            setAgentActivity('idle');
            return;
          }

          if (type === 'session_closed') {
            void stopVoiceSession();
          }
        };

        ws.onerror = () => {
          setErrorMessage(
            'Unable to connect to the live voice server. Please check your connection and try again.'
          );
          setVoiceStatus('error');
          setAgentActivity('idle');
        };

        ws.onclose = () => {
          if (voiceStatusRef.current === 'connected' || voiceStatusRef.current === 'connecting') {
            void stopVoiceSession();
          }
        };
      } catch (err) {
        const msg =
          err instanceof DOMException && err.name === 'NotAllowedError'
            ? 'Microphone permission was denied. Allow microphone access in your browser, or use the text composer below.'
            : err instanceof Error
              ? err.message
              : 'Could not start microphone or voice session.';
        setErrorMessage(msg);
        setVoiceStatus('error');
        setAgentActivity('idle');
        if (micRef.current) {
          await micRef.current.stop();
          micRef.current = null;
        }
        if (playbackRef.current) {
          await playbackRef.current.dispose();
          playbackRef.current = null;
        }
      }
    },
    [
      voiceName,
      stopVoiceSession,
      appendStreamingTranscript,
      finalizeOpenTranscripts,
      pushToolEntry,
    ]
  );

  const toggleMute = useCallback(() => {
    setIsMuted((prev) => {
      const next = !prev;
      micRef.current?.setMuted(next);
      return next;
    });
  }, []);

  // Send a text message (works both during active Voice Call AND in standalone text mode!)
  const sendTextMessage = useCallback(
    async (text: string, options?: { uiConfirmed?: boolean }) => {
      const cleaned = text.trim();
      if (!cleaned) return;
      setErrorMessage(null);

      // If voice call is connected, inject directly into the live voice session
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        finalizeOpenTranscripts();
        setTranscript((prev) => [
          ...prev,
          {
            id: createId('user'),
            role: 'user',
            text: cleaned,
            timestamp: new Date().toISOString(),
            isFinal: true,
          },
        ]);
        setAgentActivity('thinking');
        if (options?.uiConfirmed) {
          wsRef.current.send(JSON.stringify({ type: 'confirm_booking_ui' }));
        } else {
          wsRef.current.send(JSON.stringify({ type: 'text', text: cleaned }));
        }
        return;
      }

      // Otherwise use REST /api/chat (NVIDIA chat model + identical booking tools)
      setIsSendingText(true);
      setAgentActivity('thinking');
      setTranscript((prev) => [
        ...prev,
        {
          id: createId('user'),
          role: 'user',
          text: cleaned,
          timestamp: new Date().toISOString(),
          isFinal: true,
        },
      ]);

      try {
        const res = await fetch('/api/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            sessionId: textSessionIdRef.current,
            message: cleaned,
            uiConfirmed: Boolean(options?.uiConfirmed),
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || 'Failed to send message.');
        }

        if (Array.isArray(data.toolActivities)) {
          for (const activity of data.toolActivities as ToolActivityEntry[]) {
            pushToolEntry(activity);
          }
        }
        if (data.draft) setDraft(data.draft as BookingDraft);
        if (Array.isArray(data.missingFields)) {
          setMissingFields(data.missingFields as string[]);
        }
        if (Array.isArray(data.flights)) {
          setMatchedFlights(data.flights as FlightOption[]);
        }
        if ('confirmationSummary' in data) {
          setConfirmationSummary(
            (data.confirmationSummary as ConfirmationSummary | null) ?? null
          );
        }
        if (data.confirmedBooking) {
          setActiveBoardingPass(data.confirmedBooking as ConfirmedBooking);
          setConfirmationSummary(null);
        }
        if (Array.isArray(data.bookings)) {
          setBookings(data.bookings as ConfirmedBooking[]);
        }
        if (typeof data.reply === 'string' && data.reply.trim()) {
          setTranscript((prev) => [
            ...prev,
            {
              id: createId('agent'),
              role: 'agent',
              text: data.reply.trim(),
              timestamp: new Date().toISOString(),
              isFinal: true,
            },
          ]);
        }
      } catch (err) {
        setErrorMessage(
          err instanceof Error ? err.message : 'Unable to reach booking assistant.'
        );
      } finally {
        setIsSendingText(false);
        setAgentActivity('idle');
      }
    },
    [finalizeOpenTranscripts, pushToolEntry]
  );

  const selectFlight = useCallback(
    async (flight: FlightOption) => {
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        wsRef.current.send(
          JSON.stringify({ type: 'select_flight', flightId: flight.id })
        );
        setTranscript((prev) => [
          ...prev,
          {
            id: createId('user'),
            role: 'user',
            text: `Selected flight ${flight.flightNumber} (${flight.originCode} → ${flight.destinationCode}, ${flight.departureTime}).`,
            timestamp: new Date().toISOString(),
            isFinal: true,
          },
        ]);
        return;
      }

      await sendTextMessage(
        `I would like to select flight ${flight.flightNumber} (${flight.id}) from ${flight.originCity} to ${flight.destinationCity} departing at ${flight.departureTime}.`
      );
    },
    [sendTextMessage]
  );

  const confirmAndBookFromUi = useCallback(async () => {
    await sendTextMessage(
      'Yes, I have reviewed all the itinerary details and total price. I confirm — please go ahead and book this flight now.',
      { uiConfirmed: true }
    );
  }, [sendTextMessage]);

  const requestChangesFromUi = useCallback(async () => {
    await sendTextMessage('Wait, before booking I would like to change one of the details.');
  }, [sendTextMessage]);

  const startNewBooking = useCallback(async () => {
    setDraft({});
    setMissingFields(INITIAL_MISSING_FIELDS);
    setMatchedFlights([]);
    setConfirmationSummary(null);
    setActiveBoardingPass(null);
    setErrorMessage(null);

    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'reset_draft' }));
    } else {
      await fetch('/api/chat/reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId: textSessionIdRef.current }),
      }).catch(() => {});
      setTranscript([]);
    }
  }, []);

  const cancelBooking = useCallback(async (pnr: string) => {
    try {
      const res = await fetch(`/api/bookings/${encodeURIComponent(pnr)}`, {
        method: 'DELETE',
      });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.bookings)) {
          setBookings(data.bookings as ConfirmedBooking[]);
        }
        setActiveBoardingPass((prev) =>
          prev && prev.pnr === pnr ? { ...prev, status: 'Cancelled' } : prev
        );
      }
    } catch {
      setErrorMessage('Could not cancel booking right now.');
    }
  }, []);

  return {
    voiceStatus,
    agentActivity,
    isMuted,
    voiceName,
    setVoiceName,
    isSendingText,
    errorMessage,
    setErrorMessage,
    transcript,
    draft,
    missingFields,
    matchedFlights,
    confirmationSummary,
    activeBoardingPass,
    setActiveBoardingPass,
    bookings,
    toolActivities,
    spectrumBars,
    startVoiceSession,
    stopVoiceSession,
    toggleMute,
    sendTextMessage,
    selectFlight,
    confirmAndBookFromUi,
    requestChangesFromUi,
    startNewBooking,
    cancelBooking,
  };
}
