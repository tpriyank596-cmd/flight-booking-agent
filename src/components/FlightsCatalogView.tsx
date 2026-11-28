import { Mic, Plane, Search } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { CabinClass, FlightOption } from '../types/booking.ts';

const TERMINAL_IMAGE_URL =
  '/src/assets/images/terminal_architecture_lounge_1795847153680.jpg';

const CABINS: CabinClass[] = ['Economy', 'Premium Economy', 'Business', 'First'];

interface FlightsCatalogViewProps {
  onBookRouteByVoice: (flight: FlightOption, cabin: CabinClass) => void;
}

export function FlightsCatalogView({ onBookRouteByVoice }: FlightsCatalogViewProps) {
  const [flights, setFlights] = useState<FlightOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [cabin, setCabin] = useState<CabinClass>('Economy');
  const [heroFailed, setHeroFailed] = useState(false);

  useEffect(() => {
    let active = true;
    fetch('/api/flights')
      .then((res) => res.json())
      .then((data) => {
        if (active && Array.isArray(data.flights)) {
          setFlights(data.flights);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return flights;
    return flights.filter(
      (f) =>
        f.flightNumber.toLowerCase().includes(q) ||
        f.originCity.toLowerCase().includes(q) ||
        f.originCode.toLowerCase().includes(q) ||
        f.destinationCity.toLowerCase().includes(q) ||
        f.destinationCode.toLowerCase().includes(q) ||
        f.aircraft.toLowerCase().includes(q)
    );
  }, [flights, query]);

  return (
    <div className="space-y-6">
      {/* Editorial Header Split */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden grid grid-cols-1 lg:grid-cols-12 items-stretch">
        <div className="lg:col-span-7 p-6 flex flex-col justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
              Scheduled Flight Network
            </h1>
            <p className="text-sm text-slate-600 mt-1.5 max-w-xl leading-relaxed">
              Browse Meridian Air’s featured nonstop routes below, or ask Sarah by voice for any city pair worldwide — dynamic route schedules are generated on demand during your call.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-2">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Filter by city, IATA code, or flight number..."
                className="w-full h-10 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 bg-[#F7F8FA] border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:border-[#1D4ED8]"
              />
            </div>

            <div
              role="group"
              aria-label="Cabin fare view"
              className="inline-flex items-center p-1 bg-[#F7F8FA] border border-slate-200 rounded-lg"
            >
              {CABINS.map((c) => {
                const active = cabin === c;
                return (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setCabin(c)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      active
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {c}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="lg:col-span-5 relative min-h-[180px] bg-slate-100">
          {!heroFailed ? (
            <img
              src={TERMINAL_IMAGE_URL}
              alt="Modern airport departure terminal bathed in daylight"
              referrerPolicy="no-referrer"
              onError={() => setHeroFailed(true)}
              className="w-full h-full object-cover"
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center bg-slate-100">
              <Plane className="w-8 h-8 text-slate-400" />
            </div>
          )}
        </div>
      </div>

      {/* High-Density Schedule Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-[#F7F8FA] text-xs font-medium text-slate-500">
                <th className="py-3 px-4">Flight</th>
                <th className="py-3 px-4">Route</th>
                <th className="py-3 px-4">Schedule</th>
                <th className="py-3 px-4">Duration</th>
                <th className="py-3 px-4">Aircraft</th>
                <th className="py-3 px-4 text-right">{cabin} Fare</th>
                <th className="py-3 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {loading ? (
                Array.from({ length: 5 }).map((_, idx) => (
                  <tr key={idx} className="h-14">
                    <td colSpan={7} className="px-4 py-3">
                      <div className="h-4 bg-slate-100 rounded animate-pulse w-full" />
                    </td>
                  </tr>
                ))
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-12 text-center text-sm text-slate-500">
                    No featured flights match “{query}”. Start a voice call and Sarah can search any global route on demand.
                  </td>
                </tr>
              ) : (
                filtered.map((flight) => (
                  <tr
                    key={flight.id}
                    className="hover:bg-[#F7F8FA] transition-colors"
                  >
                    <td className="py-3 px-4 font-mono font-semibold text-slate-900 whitespace-nowrap tabular-nums">
                      {flight.flightNumber}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <span className="font-mono font-medium text-slate-900">
                        {flight.originCode} → {flight.destinationCode}
                      </span>
                      <span className="text-xs text-slate-500 ml-2">
                        {flight.originCity} to {flight.destinationCity}
                      </span>
                    </td>
                    <td className="py-3 px-4 font-mono text-slate-700 whitespace-nowrap tabular-nums">
                      {flight.departureTime} – {flight.arrivalTime}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600 whitespace-nowrap font-mono tabular-nums">
                      {flight.duration} · {flight.stops === 0 ? 'Nonstop' : `${flight.stops} stop`}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600 whitespace-nowrap">
                      {flight.aircraft}
                    </td>
                    <td className="py-3 px-4 text-right font-mono font-semibold text-slate-900 whitespace-nowrap tabular-nums">
                      ${(flight.fares[cabin] ?? 0).toLocaleString('en-US')}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => onBookRouteByVoice(flight, cabin)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#1D4ED8] hover:text-white bg-[#1D4ED8]/[0.06] hover:bg-[#1D4ED8] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Mic className="w-3.5 h-3.5 shrink-0" />
                        <span>Book by Voice</span>
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
