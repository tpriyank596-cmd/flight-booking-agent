import {
  FunctionResponseScheduling,
  GoogleGenAI,
  InteractionStatus,
  Modality,
  ThinkingLevel,
  type LiveServerMessage,
} from '@google/genai';
import type { IncomingMessage, Server as HttpServer } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import type { VoiceName } from '../src/types/booking.ts';
import {
  buildBookingSystemInstruction,
  createSessionBookingState,
  executeBookingTool,
  getAllBookings,
  getBookingToolDeclarations,
  getMissingRequiredFields,
} from './bookingEngine.ts';
import { findFlightByIdOrNumber } from './flightCatalog.ts';

const ALLOWED_VOICES: VoiceName[] = ['Zephyr', 'Kore', 'Puck', 'Charon', 'Fenrir'];

function createGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured. Please add your Gemini API key in Settings > Secrets.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function sendJson(ws: WebSocket, payload: Record<string, unknown>): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

export function attachLiveVoiceWebSocket(server: HttpServer): WebSocketServer {
  const wss = new WebSocketServer({ server, path: '/live' });

  wss.on('connection', async (clientWs: WebSocket, req: IncomingMessage) => {
    const reqUrl = new URL(req.url ?? '/live', 'http://localhost');
    const requestedVoice = reqUrl.searchParams.get('voice') as VoiceName | null;
    const voiceName: VoiceName =
      requestedVoice && ALLOWED_VOICES.includes(requestedVoice)
        ? requestedVoice
        : 'Zephyr';

    const sessionState = createSessionBookingState();
    const todayIso = new Date().toISOString().slice(0, 10);

    let ai: GoogleGenAI;
    try {
      ai = createGeminiClient();
    } catch (err) {
      sendJson(clientWs, {
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to initialize Gemini client.',
      });
      clientWs.close();
      return;
    }

    let closed = false;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let liveSession: any = null;

    const sessionPromise = ai.live
      .connect({
        model: 'gemini-3.8-live-extended-thinking',
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName },
            },
          },
          thinkingConfig: {
            thinkingLevel: ThinkingLevel.MEDIUM,
          },
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          tools: [{ functionDeclarations: getBookingToolDeclarations({ nonBlocking: true }) }],
          systemInstruction: buildBookingSystemInstruction(todayIso),
        },
        callbacks: {
          onopen: () => {
            sendJson(clientWs, {
              type: 'session_ready',
              voiceName,
              draft: sessionState.draft,
              missingFields: getMissingRequiredFields(sessionState.draft),
              bookings: getAllBookings(),
            });
          },
          onmessage: (message: LiveServerMessage) => {
            if (closed) return;

            const content = message.serverContent;

            // User input audio transcription
            if (content?.inputTranscription?.text) {
              sendJson(clientWs, {
                type: 'input_transcript',
                text: content.inputTranscription.text,
              });
            }

            // Agent output audio transcription
            if (content?.outputTranscription?.text) {
              sendJson(clientWs, {
                type: 'output_transcript',
                text: content.outputTranscription.text,
              });
            }

            // Model PCM audio chunks (24kHz)
            for (const part of content?.modelTurn?.parts ?? []) {
              if (part.inlineData?.data) {
                sendJson(clientWs, {
                  type: 'audio',
                  data: part.inlineData.data,
                });
              }
            }

            // Barge-in interruption
            if (content?.interrupted) {
              sendJson(clientWs, { type: 'interrupted' });
            }

            if (content?.turnComplete) {
              sendJson(clientWs, { type: 'turn_complete' });
            }

            // Extended thinking interaction lifecycle
            const interactionStatus = content?.interactionStatus;
            if (interactionStatus === InteractionStatus.IN_PROGRESS) {
              sendJson(clientWs, { type: 'interaction_status', status: 'IN_PROGRESS' });
            } else if (interactionStatus === InteractionStatus.IDLE) {
              sendJson(clientWs, { type: 'interaction_status', status: 'IDLE' });
            }

            // Handle function/tool calls
            const functionCalls = message.toolCall?.functionCalls ?? [];
            if (functionCalls.length > 0 && liveSession) {
              for (const call of functionCalls) {
                const callName = call.name ?? 'update_booking_draft';
                const callArgs = (call.args ?? {}) as Record<string, unknown>;
                const outcome = executeBookingTool(sessionState, callName, callArgs);

                sendJson(clientWs, {
                  type: 'tool_activity',
                  activity: outcome.activity,
                  draft: sessionState.draft,
                  missingFields: getMissingRequiredFields(sessionState.draft),
                  flights: outcome.flights,
                  confirmationSummary: sessionState.confirmationSummary,
                  confirmedBooking: outcome.confirmedBooking,
                });

                liveSession.sendToolResponse({
                  functionResponses: [
                    {
                      id: call.id,
                      name: callName,
                      response: outcome.response,
                      scheduling: FunctionResponseScheduling.WHEN_IDLE,
                    },
                  ],
                });
              }
            }
          },
          onerror: (err: unknown) => {
            const msg =
              err instanceof Error
                ? err.message
                : typeof err === 'object' && err !== null && 'message' in err
                  ? String((err as { message: unknown }).message)
                  : 'Gemini Live connection error occurred.';
            sendJson(clientWs, { type: 'error', message: msg });
          },
          onclose: () => {
            if (!closed) {
              sendJson(clientWs, { type: 'session_closed' });
            }
          },
        },
      })
      .then((session) => {
        liveSession = session;
        return session;
      })
      .catch((err) => {
        const msg =
          err instanceof Error
            ? err.message
            : 'Unable to establish Gemini Live voice session.';
        sendJson(clientWs, { type: 'error', message: msg });
        clientWs.close();
        return null;
      });

    clientWs.on('message', async (raw) => {
      if (closed) return;
      let parsed: Record<string, unknown>;
      try {
        parsed = JSON.parse(raw.toString());
      } catch {
        return;
      }

      const session = await sessionPromise;
      if (!session || closed) return;

      const msgType = parsed.type;

      if (msgType === 'audio' && typeof parsed.data === 'string') {
        session.sendRealtimeInput({
          audio: { data: parsed.data, mimeType: 'audio/pcm;rate=16000' },
        });
        return;
      }

      if (msgType === 'kickoff') {
        const routeHint =
          typeof parsed.routeHint === 'string' && parsed.routeHint.trim()
            ? ` The traveler already clicked on route interest: ${parsed.routeHint.trim()}. Acknowledge that route warmly and ask for their preferred travel dates, trip type, passenger count, and cabin class.`
            : '';
        session.sendClientContent({
          turns: [
            {
              role: 'user',
              parts: [
                {
                  text: `[Call connected. Greet the traveler warmly as Sarah from Meridian Air and ask how you can help book their flight today.${routeHint}]`,
                },
              ],
            },
          ],
          turnComplete: true,
        });
        return;
      }

      if (msgType === 'text' && typeof parsed.text === 'string' && parsed.text.trim()) {
        const text = parsed.text.trim();
        session.sendClientContent({
          turns: [{ role: 'user', parts: [{ text }] }],
          turnComplete: true,
        });
        return;
      }

      if (msgType === 'select_flight' && typeof parsed.flightId === 'string') {
        const flight =
          sessionState.lastSearchResults.find((f) => f.id === parsed.flightId) ??
          findFlightByIdOrNumber(parsed.flightId);

        if (flight) {
          const outcome = executeBookingTool(sessionState, 'update_booking_draft', {
            selectedFlightId: flight.id,
          });
          sendJson(clientWs, {
            type: 'tool_activity',
            activity: outcome.activity,
            draft: sessionState.draft,
            missingFields: getMissingRequiredFields(sessionState.draft),
            confirmationSummary: sessionState.confirmationSummary,
          });
          session.sendClientContent({
            turns: [
              {
                role: 'user',
                parts: [
                  {
                    text: `I have selected flight ${flight.flightNumber} from ${flight.originCity} (${flight.originCode}) to ${flight.destinationCity} (${flight.destinationCode}) departing at ${flight.departureTime}.`,
                  },
                ],
              },
            ],
            turnComplete: true,
          });
        }
        return;
      }

      if (msgType === 'confirm_booking_ui') {
        sessionState.uiConfirmed = true;
        session.sendClientContent({
          turns: [
            {
              role: 'user',
              parts: [
                {
                  text: 'Yes, I have reviewed every detail on the confirmation summary and I explicitly confirm. Please call book_flight now to complete my booking.',
                },
              ],
            },
          ],
          turnComplete: true,
        });
        return;
      }

      if (msgType === 'reset_draft') {
        const fresh = createSessionBookingState();
        sessionState.draft = fresh.draft;
        sessionState.lastSearchResults = [];
        sessionState.confirmationPrepared = false;
        sessionState.confirmationSummary = null;
        sessionState.uiConfirmed = false;
        sendJson(clientWs, {
          type: 'draft_reset',
          draft: sessionState.draft,
          missingFields: getMissingRequiredFields(sessionState.draft),
        });
      }
    });

    clientWs.on('close', async () => {
      closed = true;
      const session = await sessionPromise;
      if (session) {
        try {
          session.close();
        } catch {
          // Ignore already closed session
        }
      }
    });
  });

  return wss;
}
