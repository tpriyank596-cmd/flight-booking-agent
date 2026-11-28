import type { CabinClass, FlightOption } from '../src/types/booking.ts';

interface AirportInfo {
  code: string;
  city: string;
  country: string;
  aliases: string[];
  hubTerminal: string;
}

export const AIRPORTS: AirportInfo[] = [
  { code: 'JFK', city: 'New York', country: 'USA', aliases: ['new york', 'nyc', 'manhattan', 'jfk', 'john f kennedy', 'ewr', 'lga'], hubTerminal: 'Terminal 4' },
  { code: 'LAX', city: 'Los Angeles', country: 'USA', aliases: ['los angeles', 'la', 'lax'], hubTerminal: 'Terminal B' },
  { code: 'SFO', city: 'San Francisco', country: 'USA', aliases: ['san francisco', 'sf', 'bay area', 'sfo'], hubTerminal: 'International Terminal' },
  { code: 'ORD', city: 'Chicago', country: 'USA', aliases: ['chicago', 'ohare', "o'hare", 'ord'], hubTerminal: 'Terminal 1' },
  { code: 'MIA', city: 'Miami', country: 'USA', aliases: ['miami', 'mia'], hubTerminal: 'Concourse D' },
  { code: 'SEA', city: 'Seattle', country: 'USA', aliases: ['seattle', 'sea', 'seatac'], hubTerminal: 'South Satellite' },
  { code: 'BOS', city: 'Boston', country: 'USA', aliases: ['boston', 'bos', 'logan'], hubTerminal: 'Terminal E' },
  { code: 'ATL', city: 'Atlanta', country: 'USA', aliases: ['atlanta', 'atl'], hubTerminal: 'Concourse F' },
  { code: 'DFW', city: 'Dallas', country: 'USA', aliases: ['dallas', 'fort worth', 'dfw'], hubTerminal: 'Terminal D' },
  { code: 'LHR', city: 'London', country: 'UK', aliases: ['london', 'heathrow', 'lhr', 'gatwick', 'uk'], hubTerminal: 'Terminal 5' },
  { code: 'CDG', city: 'Paris', country: 'France', aliases: ['paris', 'charles de gaulle', 'cdg', 'orly'], hubTerminal: 'Terminal 2E' },
  { code: 'FRA', city: 'Frankfurt', country: 'Germany', aliases: ['frankfurt', 'fra'], hubTerminal: 'Terminal 1' },
  { code: 'AMS', city: 'Amsterdam', country: 'Netherlands', aliases: ['amsterdam', 'schiphol', 'ams'], hubTerminal: 'Departure Hall 2' },
  { code: 'ZRH', city: 'Zurich', country: 'Switzerland', aliases: ['zurich', 'zrh'], hubTerminal: 'Airside Center' },
  { code: 'NRT', city: 'Tokyo', country: 'Japan', aliases: ['tokyo', 'narita', 'haneda', 'nrt', 'hnd'], hubTerminal: 'Terminal 1' },
  { code: 'SIN', city: 'Singapore', country: 'Singapore', aliases: ['singapore', 'changi', 'sin'], hubTerminal: 'Terminal 3' },
  { code: 'DXB', city: 'Dubai', country: 'UAE', aliases: ['dubai', 'dxb'], hubTerminal: 'Terminal 3' },
  { code: 'DEL', city: 'New Delhi', country: 'India', aliases: ['delhi', 'new delhi', 'del'], hubTerminal: 'Terminal 3' },
  { code: 'BOM', city: 'Mumbai', country: 'India', aliases: ['mumbai', 'bombay', 'bom'], hubTerminal: 'Terminal 2' },
  { code: 'BLR', city: 'Bengaluru', country: 'India', aliases: ['bengaluru', 'bangalore', 'blr'], hubTerminal: 'Terminal 2' },
  { code: 'SYD', city: 'Sydney', country: 'Australia', aliases: ['sydney', 'syd'], hubTerminal: 'Terminal 1' },
  { code: 'YYZ', city: 'Toronto', country: 'Canada', aliases: ['toronto', 'pearson', 'yyz'], hubTerminal: 'Terminal 1' },
];

export const FEATURED_FLIGHTS: FlightOption[] = [
  {
    id: 'MR-102-JFK-LHR',
    flightNumber: 'MR 102',
    airline: 'Meridian Air',
    originCode: 'JFK',
    originCity: 'New York',
    destinationCode: 'LHR',
    destinationCity: 'London',
    departureTime: '19:15',
    arrivalTime: '07:20',
    duration: '7h 05m',
    stops: 0,
    aircraft: 'Airbus A350-900',
    terminal: 'Terminal 4',
    gate: 'B22',
    fares: { Economy: 540, 'Premium Economy': 980, Business: 2650, First: 4900 },
    seatsRemaining: 14,
  },
  {
    id: 'MR-108-JFK-LHR',
    flightNumber: 'MR 108',
    airline: 'Meridian Air',
    originCode: 'JFK',
    originCity: 'New York',
    destinationCode: 'LHR',
    destinationCity: 'London',
    departureTime: '22:05',
    arrivalTime: '10:15',
    duration: '7h 10m',
    stops: 0,
    aircraft: 'Boeing 787-9',
    terminal: 'Terminal 4',
    gate: 'B18',
    fares: { Economy: 495, 'Premium Economy': 910, Business: 2490, First: 4650 },
    seatsRemaining: 9,
  },
  {
    id: 'MR-214-SFO-NRT',
    flightNumber: 'MR 214',
    airline: 'Meridian Air',
    originCode: 'SFO',
    originCity: 'San Francisco',
    destinationCode: 'NRT',
    destinationCity: 'Tokyo',
    departureTime: '11:30',
    arrivalTime: '15:15',
    duration: '10h 45m',
    stops: 0,
    aircraft: 'Boeing 787-10',
    terminal: 'International Terminal',
    gate: 'G6',
    fares: { Economy: 780, 'Premium Economy': 1390, Business: 3420, First: 6200 },
    seatsRemaining: 11,
  },
  {
    id: 'MR-305-JFK-LAX',
    flightNumber: 'MR 305',
    airline: 'Meridian Air',
    originCode: 'JFK',
    originCity: 'New York',
    destinationCode: 'LAX',
    destinationCity: 'Los Angeles',
    departureTime: '08:00',
    arrivalTime: '11:15',
    duration: '6h 15m',
    stops: 0,
    aircraft: 'Airbus A321neo',
    terminal: 'Terminal 4',
    gate: 'A14',
    fares: { Economy: 285, 'Premium Economy': 510, Business: 1180, First: 1950 },
    seatsRemaining: 19,
  },
  {
    id: 'MR-319-JFK-LAX',
    flightNumber: 'MR 319',
    airline: 'Meridian Air',
    originCode: 'JFK',
    originCity: 'New York',
    destinationCode: 'LAX',
    destinationCity: 'Los Angeles',
    departureTime: '14:40',
    arrivalTime: '18:05',
    duration: '6h 25m',
    stops: 0,
    aircraft: 'Boeing 787-9',
    terminal: 'Terminal 4',
    gate: 'A19',
    fares: { Economy: 315, 'Premium Economy': 560, Business: 1290, First: 2150 },
    seatsRemaining: 7,
  },
  {
    id: 'MR-412-LHR-CDG',
    flightNumber: 'MR 412',
    airline: 'Meridian Air',
    originCode: 'LHR',
    originCity: 'London',
    destinationCode: 'CDG',
    destinationCity: 'Paris',
    departureTime: '09:45',
    arrivalTime: '12:05',
    duration: '1h 20m',
    stops: 0,
    aircraft: 'Airbus A220-300',
    terminal: 'Terminal 5',
    gate: 'A8',
    fares: { Economy: 145, 'Premium Economy': 260, Business: 480, First: 890 },
    seatsRemaining: 22,
  },
  {
    id: 'MR-520-DXB-SIN',
    flightNumber: 'MR 520',
    airline: 'Meridian Air',
    originCode: 'DXB',
    originCity: 'Dubai',
    destinationCode: 'SIN',
    destinationCity: 'Singapore',
    departureTime: '03:10',
    arrivalTime: '14:40',
    duration: '7h 30m',
    stops: 0,
    aircraft: 'Airbus A350-1000',
    terminal: 'Terminal 3',
    gate: 'C12',
    fares: { Economy: 460, 'Premium Economy': 840, Business: 2150, First: 3980 },
    seatsRemaining: 12,
  },
  {
    id: 'MR-618-DEL-BOM',
    flightNumber: 'MR 618',
    airline: 'Meridian Air',
    originCode: 'DEL',
    originCity: 'New Delhi',
    destinationCode: 'BOM',
    destinationCity: 'Mumbai',
    departureTime: '07:20',
    arrivalTime: '09:35',
    duration: '2h 15m',
    stops: 0,
    aircraft: 'Airbus A321neo',
    terminal: 'Terminal 3',
    gate: 'D4',
    fares: { Economy: 115, 'Premium Economy': 210, Business: 440, First: 790 },
    seatsRemaining: 16,
  },
  {
    id: 'MR-704-SFO-JFK',
    flightNumber: 'MR 704',
    airline: 'Meridian Air',
    originCode: 'SFO',
    originCity: 'San Francisco',
    destinationCode: 'JFK',
    destinationCity: 'New York',
    departureTime: '07:45',
    arrivalTime: '16:15',
    duration: '5h 30m',
    stops: 0,
    aircraft: 'Boeing 787-9',
    terminal: 'Terminal 2',
    gate: 'D11',
    fares: { Economy: 295, 'Premium Economy': 540, Business: 1240, First: 2100 },
    seatsRemaining: 15,
  },
  {
    id: 'MR-812-ORD-CDG',
    flightNumber: 'MR 812',
    airline: 'Meridian Air',
    originCode: 'ORD',
    originCity: 'Chicago',
    destinationCode: 'CDG',
    destinationCity: 'Paris',
    departureTime: '17:30',
    arrivalTime: '08:45',
    duration: '8h 15m',
    stops: 0,
    aircraft: 'Airbus A350-900',
    terminal: 'Terminal 1',
    gate: 'C20',
    fares: { Economy: 590, 'Premium Economy': 1050, Business: 2780, First: 5100 },
    seatsRemaining: 8,
  },
];

// Cache synthesized route flights by ID so book_flight can always look them up reliably
const dynamicFlightCache = new Map<string, FlightOption>();

export function resolveAirport(query: string): { code: string; city: string; terminal: string } {
  const cleaned = query.trim();
  const lower = cleaned.toLowerCase();

  for (const ap of AIRPORTS) {
    if (
      ap.code.toLowerCase() === lower ||
      ap.city.toLowerCase() === lower ||
      ap.aliases.some((alias) => lower === alias || lower.includes(alias))
    ) {
      return { code: ap.code, city: ap.city, terminal: ap.hubTerminal };
    }
  }

  // Fallback for any arbitrary city/IATA code spoken by the traveler
  const lettersOnly = cleaned.replace(/[^a-zA-Z]/g, '').toUpperCase();
  const code = lettersOnly.length === 3 ? lettersOnly : (lettersOnly.slice(0, 3) || 'INT').padEnd(3, 'X');
  const city = cleaned.length === 3 && cleaned === cleaned.toUpperCase()
    ? cleaned
    : cleaned
        .split(/\s+/)
        .map((w) => (w ? w[0].toUpperCase() + w.slice(1).toLowerCase() : ''))
        .join(' ');

  return { code, city: city || code, terminal: 'Terminal 1' };
}

function hashSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function addMinutesToTime(hh: number, mm: number, addMins: number): string {
  const total = (hh * 60 + mm + addMins) % (24 * 60);
  return `${pad2(Math.floor(total / 60))}:${pad2(total % 60)}`;
}

export function searchFlightInventory(params: {
  origin: string;
  destination: string;
  cabinClass?: CabinClass;
  nonstopOnly?: boolean;
}): FlightOption[] {
  const orig = resolveAirport(params.origin);
  const dest = resolveAirport(params.destination);

  // Check featured catalog first
  const directMatches = FEATURED_FLIGHTS.filter(
    (f) => f.originCode === orig.code && f.destinationCode === dest.code
  );

  const results: FlightOption[] = [...directMatches];

  // Ensure every route returns 3 realistic scheduled options (morning, afternoon, evening)
  const seed = hashSeed(`${orig.code}-${dest.code}`);
  const baseDurationMins = 115 + (seed % 440); // between ~2h and ~9h15m
  const baseEconomy = Math.round((130 + (baseDurationMins * 0.92)) / 5) * 5;

  const templates = [
    {
      slot: 'MORN',
      depH: 7 + (seed % 3),
      depM: [10, 25, 40, 55][seed % 4],
      extraMins: 0,
      stops: 0,
      priceMult: 1.0,
      aircraft: baseDurationMins > 340 ? 'Airbus A350-900' : 'Airbus A321neo',
      airline: 'Meridian Air',
      codePrefix: 'MR',
      numBase: 140 + (seed % 210),
    },
    {
      slot: 'AFTN',
      depH: 13 + (seed % 3),
      depM: [0, 15, 35, 50][(seed + 1) % 4],
      extraMins: 10,
      stops: 0,
      priceMult: 1.08,
      aircraft: baseDurationMins > 300 ? 'Boeing 787-9' : 'Airbus A220-300',
      airline: 'Meridian Air',
      codePrefix: 'MR',
      numBase: 410 + (seed % 290),
    },
    {
      slot: 'EVNG',
      depH: 18 + (seed % 4),
      depM: [5, 20, 45][(seed + 2) % 3],
      extraMins: 95,
      stops: 1,
      priceMult: 0.84,
      aircraft: 'Boeing 737 MAX 9',
      airline: 'Meridian Connect',
      codePrefix: 'MC',
      numBase: 710 + (seed % 240),
    },
  ];

  for (const tpl of templates) {
    if (results.length >= 3) break;
    if (params.nonstopOnly && tpl.stops > 0) continue;

    const totalMins = baseDurationMins + tpl.extraMins;
    const durH = Math.floor(totalMins / 60);
    const durM = totalMins % 60;
    const econFare = Math.round((baseEconomy * tpl.priceMult) / 5) * 5;
    const id = `${tpl.codePrefix}-${tpl.numBase}-${orig.code}-${dest.code}`;

    if (results.some((r) => r.id === id)) continue;

    const option: FlightOption = {
      id,
      flightNumber: `${tpl.codePrefix} ${tpl.numBase}`,
      airline: tpl.airline,
      originCode: orig.code,
      originCity: orig.city,
      destinationCode: dest.code,
      destinationCity: dest.city,
      departureTime: `${pad2(tpl.depH)}:${pad2(tpl.depM)}`,
      arrivalTime: addMinutesToTime(tpl.depH, tpl.depM, totalMins),
      duration: `${durH}h ${pad2(durM)}m`,
      stops: tpl.stops,
      aircraft: tpl.aircraft,
      terminal: orig.terminal,
      gate: `${['A', 'B', 'C', 'D'][seed % 4]}${4 + ((tpl.numBase + seed) % 24)}`,
      fares: {
        Economy: econFare,
        'Premium Economy': Math.round((econFare * 1.75) / 5) * 5,
        Business: Math.round((econFare * 4.1) / 10) * 10,
        First: Math.round((econFare * 6.9) / 10) * 10,
      },
      seatsRemaining: 5 + ((seed + tpl.numBase) % 18),
    };

    dynamicFlightCache.set(option.id, option);
    results.push(option);
  }

  return results;
}

export function findFlightByIdOrNumber(query: string): FlightOption | undefined {
  const normalized = query.trim().toLowerCase().replace(/\s+/g, '');

  for (const f of FEATURED_FLIGHTS) {
    if (
      f.id.toLowerCase() === query.trim().toLowerCase() ||
      f.flightNumber.toLowerCase().replace(/\s+/g, '') === normalized
    ) {
      return f;
    }
  }

  for (const f of dynamicFlightCache.values()) {
    if (
      f.id.toLowerCase() === query.trim().toLowerCase() ||
      f.flightNumber.toLowerCase().replace(/\s+/g, '') === normalized
    ) {
      return f;
    }
  }

  return undefined;
}
