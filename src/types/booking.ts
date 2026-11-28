export type CabinClass = 'Economy' | 'Premium Economy' | 'Business' | 'First';
export type TripType = 'one-way' | 'round-trip';
export type SeatPreference = 'Window' | 'Aisle' | 'Middle' | 'No preference';
export type VoiceName = 'Zephyr' | 'Kore' | 'Puck' | 'Charon' | 'Fenrir';

export interface FlightOption {
  id: string;
  flightNumber: string;
  airline: string;
  originCode: string;
  originCity: string;
  destinationCode: string;
  destinationCity: string;
  departureTime: string;
  arrivalTime: string;
  duration: string;
  stops: number;
  aircraft: string;
  terminal: string;
  gate: string;
  /** Demo flights have every cabin; live offers only the cabin that was searched. */
  fares: Partial<Record<CabinClass, number>>;
  /** Unknown (null) for live offers. */
  seatsRemaining: number | null;
  source?: 'duffel';
  currency?: string;
  totalAmount?: number;
}

export interface BookingDraft {
  origin?: string;
  originCode?: string;
  destination?: string;
  destinationCode?: string;
  tripType?: TripType;
  departureDate?: string;
  returnDate?: string;
  passengers?: number;
  cabinClass?: CabinClass;
  selectedFlightId?: string;
  selectedFlight?: FlightOption | null;
  passengerName?: string;
  passengerEmail?: string;
  passengerPhone?: string;
  seatPreference?: SeatPreference;
  checkedBags?: number;
  specialRequests?: string;
}

export interface ConfirmationSummary {
  flight: FlightOption;
  tripType: TripType;
  departureDate: string;
  returnDate?: string;
  passengers: number;
  cabinClass: CabinClass;
  passengerName: string;
  passengerEmail: string;
  passengerPhone?: string;
  seatPreference: SeatPreference;
  checkedBags: number;
  specialRequests?: string;
  baseFarePerPassenger: number;
  baggageFee: number;
  taxesAndFees: number;
  totalPrice: number;
  currency: string;
  preparedAt: string;
}

export interface ConfirmedBooking {
  pnr: string;
  eTicketNumber: string;
  status: 'Confirmed' | 'Cancelled';
  bookedAt: string;
  seatAssignments: string[];
  boardingGroup: string;
  boardingTime: string;
  flight: FlightOption;
  tripType: TripType;
  departureDate: string;
  returnDate?: string;
  passengers: number;
  cabinClass: CabinClass;
  passengerName: string;
  passengerEmail: string;
  passengerPhone?: string;
  seatPreference: SeatPreference;
  checkedBags: number;
  specialRequests?: string;
  totalPrice: number;
  currency: string;
}

export type BookingToolName =
  | 'update_booking_draft'
  | 'search_flights'
  | 'prepare_booking_confirmation'
  | 'book_flight';

export interface ToolActivityEntry {
  id: string;
  toolName: BookingToolName;
  timestamp: string;
  durationMs: number;
  status: 'success' | 'blocked' | 'error';
  args: Record<string, unknown>;
  result: Record<string, unknown>;
  summary: string;
}

export interface TranscriptEntry {
  id: string;
  role: 'user' | 'agent' | 'tool';
  text: string;
  timestamp: string;
  isFinal?: boolean;
  toolEvent?: ToolActivityEntry;
}

export type VoiceSessionStatus =
  | 'disconnected'
  | 'connecting'
  | 'connected'
  | 'error';

export type AgentActivityState = 'idle' | 'listening' | 'thinking' | 'speaking';
