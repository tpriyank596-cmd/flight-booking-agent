import { GoogleGenAI, ThinkingLevel, type Content } from '@google/genai';
import dotenv from 'dotenv';
import express from 'express';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildBookingSystemInstruction,
  cancelBookingByPnr,
  createSessionBookingState,
  executeBookingTool,
  getAllBookings,
  getBookingToolDeclarations,
  getMissingRequiredFields,
  type SessionBookingState,
} from './server/bookingEngine.ts';
import { FEATURED_FLIGHTS, searchFlightInventory } from './server/flightCatalog.ts';
import { attachLiveVoiceWebSocket } from './server/liveAgent.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT ?? 3000);

interface TextChatSession {
  history: Content[];
  state: SessionBookingState;
}

const textSessions = new Map<string, TextChatSession>();

function getOrCreateTextSession(sessionId: string): TextChatSession {
  let existing = textSessions.get(sessionId);
  if (!existing) {
    existing = {
      history: [],
      state: createSessionBookingState(),
    };
    textSessions.set(sessionId, existing);
  }
  return existing;
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured. Please check Settings > Secrets.'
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

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  // Health check
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, hasApiKey: Boolean(process.env.GEMINI_API_KEY) });
  });

  // Browse or search flight catalog
  app.get('/api/flights', (req, res) => {
    const origin = typeof req.query.origin === 'string' ? req.query.origin.trim() : '';
    const destination =
      typeof req.query.destination === 'string' ? req.query.destination.trim() : '';
    if (origin && destination) {
      const results = searchFlightInventory({ origin, destination });
      res.json({ flights: results });
      return;
    }
    res.json({ flights: FEATURED_FLIGHTS });
  });

  // List confirmed bookings
  app.get('/api/bookings', (_req, res) => {
    res.json({ bookings: getAllBookings() });
  });

  // Cancel booking by PNR
  app.delete('/api/bookings/:pnr', (req, res) => {
    const updated = cancelBookingByPnr(req.params.pnr);
    if (!updated) {
      res.status(404).json({ error: 'Booking reference not found.' });
      return;
    }
    res.json({ booking: updated, bookings: getAllBookings() });
  });

  // Reset a text chat session
  app.post('/api/chat/reset', (req, res) => {
    const sessionId =
      typeof req.body?.sessionId === 'string' && req.body.sessionId.trim()
        ? req.body.sessionId.trim()
        : 'default';
    textSessions.delete(sessionId);
    const fresh = getOrCreateTextSession(sessionId);
    res.json({
      ok: true,
      draft: fresh.state.draft,
      missingFields: getMissingRequiredFields(fresh.state.draft),
    });
  });

  // Text-mode booking agent (uses the exact same 4 booking tools & confirmation guardrails)
  app.post('/api/chat', async (req, res) => {
    try {
      const sessionId =
        typeof req.body?.sessionId === 'string' && req.body.sessionId.trim()
          ? req.body.sessionId.trim()
          : 'default';
      const userMessage =
        typeof req.body?.message === 'string' ? req.body.message.trim() : '';
      const uiConfirmed = Boolean(req.body?.uiConfirmed);

      if (!userMessage) {
        res.status(400).json({ error: 'Message is required.' });
        return;
      }

      const ai = getGeminiClient();
      const chatSession = getOrCreateTextSession(sessionId);
      if (uiConfirmed) {
        chatSession.state.uiConfirmed = true;
      }

      const todayIso = new Date().toISOString().slice(0, 10);
      const tools = [{ functionDeclarations: getBookingToolDeclarations({ nonBlocking: false }) }];

      chatSession.history.push({
        role: 'user',
        parts: [{ text: userMessage }],
      });

      const newActivities = [];
      let latestFlights = undefined;
      let latestBooking = undefined;
      let replyText = '';

      // Tool-calling loop (max 6 hops per turn)
      for (let step = 0; step < 6; step++) {
        const response = await ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: chatSession.history,
          config: {
            systemInstruction: buildBookingSystemInstruction(todayIso),
            tools,
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          },
        });

        const modelContent = response.candidates?.[0]?.content;
        if (modelContent) {
          chatSession.history.push(modelContent);
        }

        const calls = response.functionCalls ?? [];
        if (calls.length === 0) {
          replyText = (response.text ?? '').trim();
          break;
        }

        const responseParts = [];
        for (const call of calls) {
          const callName = call.name ?? 'update_booking_draft';
          const callArgs = (call.args ?? {}) as Record<string, unknown>;
          const outcome = executeBookingTool(chatSession.state, callName, callArgs);
          newActivities.push(outcome.activity);
          if (outcome.flights) latestFlights = outcome.flights;
          if (outcome.confirmedBooking) latestBooking = outcome.confirmedBooking;

          responseParts.push({
            functionResponse: {
              id: call.id,
              name: callName,
              response: outcome.response,
            },
          });
        }

        chatSession.history.push({
          role: 'user',
          parts: responseParts,
        });
      }

      res.json({
        reply: replyText || 'I have updated your reservation details.',
        draft: chatSession.state.draft,
        missingFields: getMissingRequiredFields(chatSession.state.draft),
        flights: latestFlights,
        confirmationSummary: chatSession.state.confirmationSummary,
        confirmedBooking: latestBooking,
        toolActivities: newActivities,
        bookings: getAllBookings(),
      });
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to process chat turn.';
      res.status(500).json({ error: msg });
    }
  });

  const server = http.createServer(app);
  attachLiveVoiceWebSocket(server);

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Meridian Air server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Meridian Air server:', err);
  process.exit(1);
});
