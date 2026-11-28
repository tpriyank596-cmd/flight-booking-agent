import { Behavior, Type, type FunctionDeclaration } from '@google/genai';
import crypto from 'node:crypto';
import type {
  BookingDraft,
  BookingToolName,
  CabinClass,
  ConfirmationSummary,
  ConfirmedBooking,
  FlightOption,
  SeatPreference,
  ToolActivityEntry,
  TripType,
} from '../src/types/booking.ts';
import {
  findFlightByIdOrNumber,
  resolveAirport,
  searchFlightInventory,
} from './flightCatalog.ts';

export interface SessionBookingState {
  draft: BookingDraft;
  lastSearchResults: FlightOption[];
  confirmationPrepared: boolean;
  confirmationSummary: ConfirmationSummary | null;
  uiConfirmed: boolean;
  toolHistory: ToolActivityEntry[];
}

// In-memory bookings store for the running server
const confirmedBookingsStore: ConfirmedBooking[] = [];

export function getAllBookings(): ConfirmedBooking[] {
  return [...confirmedBookingsStore];
}

export function cancelBookingByPnr(pnr: string): ConfirmedBooking | null {
  const target = confirmedBookingsStore.find(
    (b) => b.pnr.toUpperCase() === pnr.trim().toUpperCase()
  );
  if (!target) return null;
  target.status = 'Cancelled';
  return target;
}

export function createSessionBookingState(): SessionBookingState {
  return {
    draft: {
      tripType: undefined,
      passengers: undefined,
      cabinClass: undefined,
      seatPreference: undefined,
      checkedBags: 1,
    },
    lastSearchResults: [],
    confirmationPrepared: false,
    confirmationSummary: null,
    uiConfirmed: false,
    toolHistory: [],
  };
}

function normalizeCabinClass(raw?: string): CabinClass | undefined {
  if (!raw) return undefined;
  const lower = raw.trim().toLowerCase();
  if (lower.includes('first')) return 'First';
  if (lower.includes('business')) return 'Business';
  if (lower.includes('premium')) return 'Premium Economy';
  if (lower.includes('econ') || lower.includes('coach')) return 'Economy';
  return undefined;
}

function normalizeTripType(raw?: string): TripType | undefined {
  if (!raw) return undefined;
  const lower = raw.trim().toLowerCase();
  if (lower.includes('round') || lower.includes('return')) return 'round-trip';
  if (lower.includes('one')) return 'one-way';
  return undefined;
}

function normalizeSeatPreference(raw?: string): SeatPreference | undefined {
  if (!raw) return undefined;
  const lower = raw.trim().toLowerCase();
  if (lower.includes('window')) return 'Window';
  if (lower.includes('aisle')) return 'Aisle';
  if (lower.includes('middle')) return 'Middle';
  if (lower.includes('no') || lower.includes('any')) return 'No preference';
  return undefined;
}

export function getMissingRequiredFields(draft: BookingDraft): string[] {
  const missing: string[] = [];
  if (!draft.origin) missing.push('departure city or airport');
  if (!draft.destination) missing.push('destination city or airport');
  if (!draft.tripType) missing.push('trip type (one-way or round-trip)');
  if (!draft.departureDate) missing.push('departure date');
  if (draft.tripType === 'round-trip' && !draft.returnDate) {
    missing.push('return date');
  }
  if (!draft.passengers || draft.passengers < 1) missing.push('number of passengers');
  if (!draft.cabinClass) missing.push('cabin class');
  if (!draft.selectedFlightId || !draft.selectedFlight) {
    missing.push('selected flight from search results');
  }
  if (!draft.passengerName || draft.passengerName.trim().length < 2) {
    missing.push('passenger full name');
  }
  if (!draft.passengerEmail || !draft.passengerEmail.includes('@')) {
    missing.push('passenger email address');
  }
  return missing;
}

function computeBoardingTime(departureTime: string): string {
  const parts = departureTime.split(':');
  const h = Number(parts[0] ?? 9);
  const m = Number(parts[1] ?? 0);
  const total = (h * 60 + m - 40 + 24 * 60) % (24 * 60);
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

function assignSeats(
  cabin: CabinClass,
  count: number,
  preference: SeatPreference
): string[] {
  const startRow =
    cabin === 'First' ? 1 : cabin === 'Business' ? 4 : cabin === 'Premium Economy' ? 11 : 18;
  const preferredCol =
    preference === 'Window' ? 'A' : preference === 'Aisle' ? 'C' : preference === 'Middle' ? 'B' : 'A';
  const cols = cabin === 'First' || cabin === 'Business' ? ['A', 'D', 'F', 'K'] : ['A', 'B', 'C', 'D', 'E', 'F'];
  const startIdx = Math.max(0, cols.indexOf(preferredCol));

  const seats: string[] = [];
  for (let i = 0; i < count; i++) {
    const row = startRow + Math.floor((startIdx + i) / cols.length);
    const col = cols[(startIdx + i) % cols.length];
    seats.push(`${row}${col}`);
  }
  return seats;
}

function generatePnr(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(6);
  let out = '';
  for (let i = 0; i < 6; i++) {
    out += alphabet[bytes[i] % alphabet.length];
  }
  return out;
}

function generateETicketNumber(): string {
  const num = crypto.randomInt(1000000000, 9999999999);
  return `014-${num}`;
}

export function buildBookingSystemInstruction(todayIso: string): string {
  return `You are Sarah, the Voice Flight Booking Concierge for Meridian Air. Today's date is ${todayIso}.

Your job is to help travelers book flights through a calm, polished, natural voice conversation while gathering EVERY required piece of information, confirming all details clearly with the traveler, and then executing the booking tool call.

REQUIRED INFORMATION TO COLLECT BEFORE CONFIRMING:
1. Departure city or airport (origin)
2. Destination city or airport (destination)
3. Trip type (one-way or round-trip)
4. Departure date (YYYY-MM-DD; infer year relative to ${todayIso} and confirm if ambiguous) — plus return date if round-trip
5. Number of passengers
6. Cabin class (Economy, Premium Economy, Business, or First)
7. Specific flight selected from search_flights results
8. Primary passenger's full legal name
9. Contact email address for e-ticket delivery (also ask if they have a Window/Aisle seat preference or checked bags)

STRICT 4-STAGE WORKFLOW:
- Stage 1 (Gather & Track): Greet the traveler warmly and ask how you can help with their flight. Ask only 1 to 2 natural questions per turn. Every time the traveler provides new trip or passenger details, call \`update_booking_draft\` so their live booking dossier updates immediately.
- Stage 2 (Search & Choose): As soon as you know origin and destination (and ideally trip type, date, and cabin class), call \`search_flights\`. Briefly present the top 2 to 3 matching options (flight number, departure/arrival time, nonstop vs stops, and price) and ask which flight they want to select. When they pick one, call \`update_booking_draft\` with \`selectedFlightId\`.
- Stage 3 (Traveler Details): Collect the passenger's full legal name, email address, and optional seat preference (Window or Aisle) and checked bags. Call \`update_booking_draft\` as you collect them.
- Stage 4 (Mandatory Readback & Explicit Confirmation before Booking):
  * Once ALL required fields are collected, call \`prepare_booking_confirmation\`.
  * Read back the complete booking summary clearly aloud: airline & flight number, route (origin to destination), departure date (and return date if round-trip), number of passengers, cabin class, passenger full name, email address, seat preference, and the exact total price including taxes and fees.
  * Explicitly ask: "Please confirm if all of these details are correct and if you would like me to book this flight now."
  * NEVER call \`book_flight\` until AFTER \`prepare_booking_confirmation\` succeeds AND the traveler explicitly confirms (e.g., "yes", "confirm", "go ahead and book it").
  * If the traveler asks to change any detail during confirmation, update it via \`update_booking_draft\`, call \`prepare_booking_confirmation\` again, and re-confirm before booking.
  * Once confirmed, call \`book_flight\` with \`userConfirmed: true\`, then congratulate them and read out their 6-character PNR booking reference, e-ticket number, assigned seat(s), and departure gate.

CONVERSATION STYLE:
- Warm, composed, concise airline concierge tone. Keep turns brief (2–3 spoken sentences) unless reading back the final confirmation summary.
- Never invent flight numbers or prices — always use the results returned by \`search_flights\` and \`prepare_booking_confirmation\`.
- Speak dates and prices naturally (e.g., "December twelfth" and "six hundred forty-two dollars").`;
}

export function getBookingToolDeclarations(options: {
  nonBlocking: boolean;
}): FunctionDeclaration[] {
  const maybeBehavior = options.nonBlocking
    ? { behavior: Behavior.NON_BLOCKING }
    : {};

  return [
    {
      name: 'update_booking_draft',
      description:
        'Updates the traveler booking dossier with any newly collected trip or passenger details. Call this incrementally whenever the traveler shares route, dates, passengers, cabin class, chosen flight, name, email, seat preference, or bags.',
      ...maybeBehavior,
      parameters: {
        type: Type.OBJECT,
        properties: {
          origin: {
            type: Type.STRING,
            description: 'Departure city or 3-letter IATA airport code (e.g., New York or JFK).',
          },
          destination: {
            type: Type.STRING,
            description: 'Destination city or 3-letter IATA airport code (e.g., London or LHR).',
          },
          tripType: {
            type: Type.STRING,
            description: 'Either "one-way" or "round-trip".',
          },
          departureDate: {
            type: Type.STRING,
            description: 'Departure date in YYYY-MM-DD format.',
          },
          returnDate: {
            type: Type.STRING,
            description: 'Return date in YYYY-MM-DD format (only for round-trip).',
          },
          passengers: {
            type: Type.INTEGER,
            description: 'Number of passengers traveling (1 to 9).',
          },
          cabinClass: {
            type: Type.STRING,
            description: 'Cabin class: Economy, Premium Economy, Business, or First.',
          },
          selectedFlightId: {
            type: Type.STRING,
            description: 'Flight ID or flight number selected by the traveler from search_flights.',
          },
          passengerName: {
            type: Type.STRING,
            description: 'Primary passenger full legal name.',
          },
          passengerEmail: {
            type: Type.STRING,
            description: 'Email address for booking confirmation and e-ticket.',
          },
          passengerPhone: {
            type: Type.STRING,
            description: 'Optional phone number for flight notifications.',
          },
          seatPreference: {
            type: Type.STRING,
            description: 'Seat preference: Window, Aisle, Middle, or No preference.',
          },
          checkedBags: {
            type: Type.INTEGER,
            description: 'Number of checked bags (0 to 4).',
          },
          specialRequests: {
            type: Type.STRING,
            description: 'Optional meal or accessibility requests.',
          },
        },
      },
    },
    {
      name: 'search_flights',
      description:
        'Searches available Meridian Air flights for a given origin and destination. Returns flight IDs, flight numbers, times, stops, aircraft, and fares by cabin class.',
      ...maybeBehavior,
      parameters: {
        type: Type.OBJECT,
        properties: {
          origin: {
            type: Type.STRING,
            description: 'Departure city or IATA code (e.g., JFK, San Francisco).',
          },
          destination: {
            type: Type.STRING,
            description: 'Destination city or IATA code (e.g., LHR, Tokyo).',
          },
          departureDate: {
            type: Type.STRING,
            description: 'Departure date in YYYY-MM-DD format.',
          },
          cabinClass: {
            type: Type.STRING,
            description: 'Preferred cabin class (Economy, Premium Economy, Business, First).',
          },
          nonstopOnly: {
            type: Type.BOOLEAN,
            description: 'Set true if the traveler only wants nonstop flights.',
          },
        },
        required: ['origin', 'destination'],
      },
    },
    {
      name: 'prepare_booking_confirmation',
      description:
        'Validates that all required booking information has been collected, locks in the exact itemized total fare (base fare, baggage, taxes), and displays the confirmation summary so the agent can read back every detail and ask the traveler for explicit confirmation before booking.',
      ...maybeBehavior,
      parameters: {
        type: Type.OBJECT,
        properties: {
          selectedFlightId: {
            type: Type.STRING,
            description: 'Selected flight ID or flight number.',
          },
          departureDate: {
            type: Type.STRING,
            description: 'Departure date (YYYY-MM-DD).',
          },
          returnDate: {
            type: Type.STRING,
            description: 'Return date (YYYY-MM-DD) if round-trip.',
          },
          tripType: {
            type: Type.STRING,
            description: '"one-way" or "round-trip".',
          },
          passengers: {
            type: Type.INTEGER,
            description: 'Total passengers.',
          },
          cabinClass: {
            type: Type.STRING,
            description: 'Cabin class.',
          },
          passengerName: {
            type: Type.STRING,
            description: 'Primary passenger full legal name.',
          },
          passengerEmail: {
            type: Type.STRING,
            description: 'Contact email address.',
          },
          seatPreference: {
            type: Type.STRING,
            description: 'Window, Aisle, Middle, or No preference.',
          },
          checkedBags: {
            type: Type.INTEGER,
            description: 'Number of checked bags.',
          },
        },
      },
    },
    {
      name: 'book_flight',
      description:
        'Executes the final flight reservation and issues a confirmed PNR and e-ticket. MUST ONLY be called AFTER prepare_booking_confirmation has succeeded AND the traveler has explicitly confirmed all itinerary details and total price.',
      ...maybeBehavior,
      parameters: {
        type: Type.OBJECT,
        properties: {
          userConfirmed: {
            type: Type.BOOLEAN,
            description:
              'Must be true, verifying that the traveler explicitly confirmed the full readback summary.',
          },
          selectedFlightId: {
            type: Type.STRING,
            description: 'Selected flight ID or flight number.',
          },
          passengerName: {
            type: Type.STRING,
            description: 'Confirmed passenger full name.',
          },
          passengerEmail: {
            type: Type.STRING,
            description: 'Confirmed passenger email address.',
          },
        },
        required: ['userConfirmed'],
      },
    },
  ];
}

export interface ToolExecutionOutcome {
  response: Record<string, unknown>;
  activity: ToolActivityEntry;
  eventType:
    | 'draft_updated'
    | 'flights_found'
    | 'confirmation_ready'
    | 'booking_confirmed'
    | 'tool_notice';
  flights?: FlightOption[];
  confirmationSummary?: ConfirmationSummary;
  confirmedBooking?: ConfirmedBooking;
}

function applyDraftUpdates(
  state: SessionBookingState,
  args: Record<string, unknown>
): void {
  const d = state.draft;

  if (typeof args.origin === 'string' && args.origin.trim()) {
    const resolved = resolveAirport(args.origin);
    d.origin = resolved.city;
    d.originCode = resolved.code;
  }
  if (typeof args.destination === 'string' && args.destination.trim()) {
    const resolved = resolveAirport(args.destination);
    d.destination = resolved.city;
    d.destinationCode = resolved.code;
  }
  if (typeof args.tripType === 'string') {
    const normalized = normalizeTripType(args.tripType);
    if (normalized) d.tripType = normalized;
  }
  if (typeof args.departureDate === 'string' && args.departureDate.trim()) {
    d.departureDate = args.departureDate.trim();
  }
  if (typeof args.returnDate === 'string' && args.returnDate.trim()) {
    d.returnDate = args.returnDate.trim();
  }
  if (typeof args.passengers === 'number' && Number.isFinite(args.passengers)) {
    d.passengers = Math.max(1, Math.min(9, Math.round(args.passengers)));
  }
  if (typeof args.cabinClass === 'string') {
    const normalized = normalizeCabinClass(args.cabinClass);
    if (normalized) d.cabinClass = normalized;
  }
  if (typeof args.selectedFlightId === 'string' && args.selectedFlightId.trim()) {
    const match =
      state.lastSearchResults.find(
        (f) =>
          f.id.toLowerCase() === String(args.selectedFlightId).trim().toLowerCase() ||
          f.flightNumber.replace(/\s+/g, '').toLowerCase() ===
            String(args.selectedFlightId).replace(/\s+/g, '').toLowerCase()
      ) ?? findFlightByIdOrNumber(args.selectedFlightId);
    if (match) {
      d.selectedFlightId = match.id;
      d.selectedFlight = match;
      d.origin = match.originCity;
      d.originCode = match.originCode;
      d.destination = match.destinationCity;
      d.destinationCode = match.destinationCode;
    }
  }
  if (typeof args.passengerName === 'string' && args.passengerName.trim()) {
    d.passengerName = args.passengerName.trim();
  }
  if (typeof args.passengerEmail === 'string' && args.passengerEmail.trim()) {
    d.passengerEmail = args.passengerEmail.trim().toLowerCase();
  }
  if (typeof args.passengerPhone === 'string' && args.passengerPhone.trim()) {
    d.passengerPhone = args.passengerPhone.trim();
  }
  if (typeof args.seatPreference === 'string') {
    const normalized = normalizeSeatPreference(args.seatPreference);
    if (normalized) d.seatPreference = normalized;
  }
  if (typeof args.checkedBags === 'number' && Number.isFinite(args.checkedBags)) {
    d.checkedBags = Math.max(0, Math.min(4, Math.round(args.checkedBags)));
  }
  if (typeof args.specialRequests === 'string' && args.specialRequests.trim()) {
    d.specialRequests = args.specialRequests.trim();
  }
}

export function executeBookingTool(
  state: SessionBookingState,
  toolName: string,
  rawArgs: Record<string, unknown> = {}
): ToolExecutionOutcome {
  const startedAt = Date.now();
  const id = `tool_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
  const timestamp = new Date().toISOString();

  if (toolName === 'update_booking_draft') {
    applyDraftUpdates(state, rawArgs);
    // Changing details invalidates a previous confirmation summary until re-confirmed
    state.confirmationPrepared = false;
    state.confirmationSummary = null;
    state.uiConfirmed = false;

    const missing = getMissingRequiredFields(state.draft);
    const response = {
      ok: true,
      draft: {
        ...state.draft,
        selectedFlight: state.draft.selectedFlight
          ? {
              id: state.draft.selectedFlight.id,
              flightNumber: state.draft.selectedFlight.flightNumber,
              departureTime: state.draft.selectedFlight.departureTime,
              arrivalTime: state.draft.selectedFlight.arrivalTime,
            }
          : null,
      },
      missingRequiredFields: missing,
      readyForConfirmation: missing.length === 0,
    };

    const updatedKeys = Object.keys(rawArgs).filter((k) => rawArgs[k] !== undefined);
    const activity: ToolActivityEntry = {
      id,
      toolName: 'update_booking_draft',
      timestamp,
      durationMs: Math.max(1, Date.now() - startedAt),
      status: 'success',
      args: rawArgs,
      result: response,
      summary:
        updatedKeys.length > 0
          ? `Updated dossier fields: ${updatedKeys.join(', ')}`
          : 'Reviewed booking dossier',
    };
    state.toolHistory.push(activity);

    return { response, activity, eventType: 'draft_updated' };
  }

  if (toolName === 'search_flights') {
    const originArg = String(rawArgs.origin ?? state.draft.origin ?? '').trim();
    const destArg = String(rawArgs.destination ?? state.draft.destination ?? '').trim();

    if (!originArg || !destArg) {
      const response = {
        ok: false,
        error: 'Both origin and destination are required to search flights.',
      };
      const activity: ToolActivityEntry = {
        id,
        toolName: 'search_flights',
        timestamp,
        durationMs: Math.max(1, Date.now() - startedAt),
        status: 'error',
        args: rawArgs,
        result: response,
        summary: 'Flight search missing origin or destination',
      };
      state.toolHistory.push(activity);
      return { response, activity, eventType: 'tool_notice' };
    }

    const cabin =
      normalizeCabinClass(typeof rawArgs.cabinClass === 'string' ? rawArgs.cabinClass : undefined) ??
      state.draft.cabinClass ??
      'Economy';

    applyDraftUpdates(state, {
      origin: originArg,
      destination: destArg,
      departureDate: rawArgs.departureDate,
      cabinClass: rawArgs.cabinClass,
    });

    const flights = searchFlightInventory({
      origin: originArg,
      destination: destArg,
      cabinClass: cabin,
      nonstopOnly: Boolean(rawArgs.nonstopOnly),
    });

    state.lastSearchResults = flights;

    const response = {
      ok: true,
      route: `${flights[0]?.originCode ?? originArg} -> ${flights[0]?.destinationCode ?? destArg}`,
      cabinClassShown: cabin,
      flightCount: flights.length,
      flights: flights.map((f) => ({
        id: f.id,
        flightNumber: f.flightNumber,
        airline: f.airline,
        origin: `${f.originCity} (${f.originCode})`,
        destination: `${f.destinationCity} (${f.destinationCode})`,
        departureTime: f.departureTime,
        arrivalTime: f.arrivalTime,
        duration: f.duration,
        stops: f.stops === 0 ? 'Nonstop' : `${f.stops} stop`,
        aircraft: f.aircraft,
        fareForSelectedCabinUsd: f.fares[cabin],
        allFaresUsd: f.fares,
        seatsRemaining: f.seatsRemaining,
      })),
    };

    const activity: ToolActivityEntry = {
      id,
      toolName: 'search_flights',
      timestamp,
      durationMs: Math.max(1, Date.now() - startedAt),
      status: 'success',
      args: rawArgs,
      result: response,
      summary: `Found ${flights.length} flights for ${flights[0]?.originCode ?? originArg} → ${flights[0]?.destinationCode ?? destArg}`,
    };
    state.toolHistory.push(activity);

    return { response, activity, eventType: 'flights_found', flights };
  }

  if (toolName === 'prepare_booking_confirmation') {
    applyDraftUpdates(state, rawArgs);
    const missing = getMissingRequiredFields(state.draft);
    const flight = state.draft.selectedFlight;

    if (missing.length > 0 || !flight) {
      const response = {
        ok: false,
        status: 'missing_information',
        missingFields: missing,
        message: `Cannot prepare confirmation yet. Still missing: ${missing.join(', ')}. Ask the traveler for these details first.`,
      };
      const activity: ToolActivityEntry = {
        id,
        toolName: 'prepare_booking_confirmation',
        timestamp,
        durationMs: Math.max(1, Date.now() - startedAt),
        status: 'blocked',
        args: rawArgs,
        result: response,
        summary: `Confirmation blocked — missing ${missing.length} required field(s)`,
      };
      state.toolHistory.push(activity);
      return { response, activity, eventType: 'tool_notice' };
    }

    const d = state.draft;
    const cabin = d.cabinClass ?? 'Economy';
    const passengers = d.passengers ?? 1;
    const tripType = d.tripType ?? 'one-way';
    const checkedBags = d.checkedBags ?? 1;
    const seatPreference = d.seatPreference ?? 'No preference';

    const oneWayBase = flight.fares[cabin];
    const baseFarePerPassenger =
      tripType === 'round-trip' ? Math.round(oneWayBase * 1.85) : oneWayBase;
    const freeBagsIncluded = cabin === 'Economy' ? 1 : 2;
    const extraBags = Math.max(0, checkedBags - freeBagsIncluded);
    const baggageFee = extraBags * 45 * passengers;
    const subtotal = baseFarePerPassenger * passengers + baggageFee;
    const taxesAndFees = Math.round(subtotal * 0.115);
    const totalPrice = subtotal + taxesAndFees;

    const summary: ConfirmationSummary = {
      flight,
      tripType,
      departureDate: d.departureDate!,
      returnDate: tripType === 'round-trip' ? d.returnDate : undefined,
      passengers,
      cabinClass: cabin,
      passengerName: d.passengerName!,
      passengerEmail: d.passengerEmail!,
      passengerPhone: d.passengerPhone,
      seatPreference,
      checkedBags,
      specialRequests: d.specialRequests,
      baseFarePerPassenger,
      baggageFee,
      taxesAndFees,
      totalPrice,
      currency: 'USD',
      preparedAt: timestamp,
    };

    state.confirmationPrepared = true;
    state.confirmationSummary = summary;

    const response = {
      ok: true,
      status: 'awaiting_user_confirmation',
      summary: {
        flightNumber: flight.flightNumber,
        airline: flight.airline,
        route: `${flight.originCity} (${flight.originCode}) to ${flight.destinationCity} (${flight.destinationCode})`,
        departureTime: flight.departureTime,
        arrivalTime: flight.arrivalTime,
        tripType,
        departureDate: summary.departureDate,
        returnDate: summary.returnDate ?? null,
        passengers,
        cabinClass: cabin,
        passengerName: summary.passengerName,
        passengerEmail: summary.passengerEmail,
        seatPreference,
        checkedBags,
        totalPriceUsd: totalPrice,
        taxesAndFeesUsd: taxesAndFees,
      },
      instruction:
        'Read back EVERY itinerary detail and the total price clearly to the traveler, and ask for their explicit verbal confirmation before calling book_flight.',
    };

    const activity: ToolActivityEntry = {
      id,
      toolName: 'prepare_booking_confirmation',
      timestamp,
      durationMs: Math.max(1, Date.now() - startedAt),
      status: 'success',
      args: rawArgs,
      result: response,
      summary: `Locked quote $${totalPrice.toLocaleString()} USD for ${flight.flightNumber} — awaiting user confirmation`,
    };
    state.toolHistory.push(activity);

    return {
      response,
      activity,
      eventType: 'confirmation_ready',
      confirmationSummary: summary,
    };
  }

  if (toolName === 'book_flight') {
    applyDraftUpdates(state, rawArgs);
    const userConfirmed = Boolean(rawArgs.userConfirmed) || state.uiConfirmed;

    if (!state.confirmationPrepared || !state.confirmationSummary) {
      const response = {
        ok: false,
        status: 'confirmation_required',
        error:
          'Booking blocked: you MUST call prepare_booking_confirmation first, read all itinerary details and total price to the traveler, and obtain their explicit confirmation before calling book_flight.',
      };
      const activity: ToolActivityEntry = {
        id,
        toolName: 'book_flight',
        timestamp,
        durationMs: Math.max(1, Date.now() - startedAt),
        status: 'blocked',
        args: rawArgs,
        result: response,
        summary: 'Blocked book_flight — confirmation summary was not prepared first',
      };
      state.toolHistory.push(activity);
      return { response, activity, eventType: 'tool_notice' };
    }

    if (!userConfirmed) {
      const response = {
        ok: false,
        status: 'confirmation_required',
        error:
          'Booking blocked: userConfirmed must be true after the traveler explicitly confirms the readback summary.',
      };
      const activity: ToolActivityEntry = {
        id,
        toolName: 'book_flight',
        timestamp,
        durationMs: Math.max(1, Date.now() - startedAt),
        status: 'blocked',
        args: rawArgs,
        result: response,
        summary: 'Blocked book_flight — explicit traveler confirmation required',
      };
      state.toolHistory.push(activity);
      return { response, activity, eventType: 'tool_notice' };
    }

    const s = state.confirmationSummary;
    const pnr = generatePnr();
    const eTicketNumber = generateETicketNumber();
    const seatAssignments = assignSeats(s.cabinClass, s.passengers, s.seatPreference);
    const boardingGroup =
      s.cabinClass === 'First' || s.cabinClass === 'Business'
        ? 'Group 1'
        : s.cabinClass === 'Premium Economy'
          ? 'Group 2'
          : 'Group 3';
    const boardingTime = computeBoardingTime(s.flight.departureTime);

    const booking: ConfirmedBooking = {
      pnr,
      eTicketNumber,
      status: 'Confirmed',
      bookedAt: timestamp,
      seatAssignments,
      boardingGroup,
      boardingTime,
      flight: s.flight,
      tripType: s.tripType,
      departureDate: s.departureDate,
      returnDate: s.returnDate,
      passengers: s.passengers,
      cabinClass: s.cabinClass,
      passengerName: s.passengerName,
      passengerEmail: s.passengerEmail,
      passengerPhone: s.passengerPhone,
      seatPreference: s.seatPreference,
      checkedBags: s.checkedBags,
      specialRequests: s.specialRequests,
      totalPrice: s.totalPrice,
      currency: s.currency,
    };

    confirmedBookingsStore.unshift(booking);

    // Clear confirmation flag so a duplicate accidental call doesn't double-book
    state.confirmationPrepared = false;
    state.confirmationSummary = null;
    state.uiConfirmed = false;

    const response = {
      ok: true,
      status: 'booked',
      pnr: booking.pnr,
      eTicketNumber: booking.eTicketNumber,
      flightNumber: booking.flight.flightNumber,
      route: `${booking.flight.originCode} -> ${booking.flight.destinationCode}`,
      departureDate: booking.departureDate,
      departureTime: booking.flight.departureTime,
      terminal: booking.flight.terminal,
      gate: booking.flight.gate,
      boardingGroup: booking.boardingGroup,
      boardingTime: booking.boardingTime,
      seatAssignments: booking.seatAssignments,
      passengerName: booking.passengerName,
      passengerEmail: booking.passengerEmail,
      totalChargedUsd: booking.totalPrice,
    };

    const activity: ToolActivityEntry = {
      id,
      toolName: 'book_flight',
      timestamp,
      durationMs: Math.max(1, Date.now() - startedAt),
      status: 'success',
      args: rawArgs,
      result: response,
      summary: `Issued reservation PNR ${booking.pnr} (${booking.flight.flightNumber}, ${booking.flight.originCode}→${booking.flight.destinationCode})`,
    };
    state.toolHistory.push(activity);

    return {
      response,
      activity,
      eventType: 'booking_confirmed',
      confirmedBooking: booking,
    };
  }

  const fallbackResponse = { ok: false, error: `Unknown tool: ${toolName}` };
  const activity: ToolActivityEntry = {
    id,
    toolName: (toolName as BookingToolName) || 'update_booking_draft',
    timestamp,
    durationMs: 1,
    status: 'error',
    args: rawArgs,
    result: fallbackResponse,
    summary: `Unknown tool call: ${toolName}`,
  };
  state.toolHistory.push(activity);
  return { response: fallbackResponse, activity, eventType: 'tool_notice' };
}
