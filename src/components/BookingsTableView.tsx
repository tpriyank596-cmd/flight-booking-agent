import {
  CheckCircle2,
  Mic,
  Plane,
  Search,
  XCircle,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import type { ConfirmedBooking } from '../types/booking.ts';

interface BookingsTableViewProps {
  bookings: ConfirmedBooking[];
  onCancelBooking: (pnr: string) => void;
  onStartBookingDesk: () => void;
  onInspectBoardingPass: (booking: ConfirmedBooking) => void;
}

export function BookingsTableView({
  bookings,
  onCancelBooking,
  onStartBookingDesk,
  onInspectBoardingPass,
}: BookingsTableViewProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'Confirmed' | 'Cancelled'>('all');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return bookings.filter((b) => {
      if (statusFilter !== 'all' && b.status !== statusFilter) return false;
      if (!q) return true;
      return (
        b.pnr.toLowerCase().includes(q) ||
        b.passengerName.toLowerCase().includes(q) ||
        b.passengerEmail.toLowerCase().includes(q) ||
        b.flight.flightNumber.toLowerCase().includes(q) ||
        b.flight.originCode.toLowerCase().includes(q) ||
        b.flight.destinationCode.toLowerCase().includes(q)
      );
    });
  }, [bookings, search, statusFilter]);

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
            Confirmed Reservations
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Every reservation issued through the <span className="font-mono text-slate-800">book_flight</span> tool appears here with its PNR, seat assignments, and e-ticket number.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search PNR, passenger, or route..."
              className="h-9 w-64 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 bg-[#F7F8FA] border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:border-[#1D4ED8]"
            />
          </div>

          <div className="inline-flex items-center p-1 bg-[#F7F8FA] border border-slate-200 rounded-lg">
            {(['all', 'Confirmed', 'Cancelled'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  statusFilter === st
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {st === 'all' ? 'All' : st}
              </button>
            ))}
          </div>
        </div>
      </div>

      {bookings.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-12 text-center">
          <Plane className="w-8 h-8 text-slate-300 mx-auto" />
          <h2 className="text-base font-semibold text-slate-900 mt-3">
            No bookings issued yet
          </h2>
          <p className="text-sm text-slate-500 mt-1 max-w-md mx-auto">
            Complete a voice or text conversation on the Voice Desk and confirm your itinerary summary to issue your first PNR and boarding pass.
          </p>
          <button
            type="button"
            onClick={onStartBookingDesk}
            className="mt-5 inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
          >
            <Mic className="w-4 h-4 shrink-0" />
            <span>Go to Voice Desk</span>
          </button>
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-[#F7F8FA] text-xs font-medium text-slate-500">
                  <th className="py-3 px-4">PNR</th>
                  <th className="py-3 px-4">Passenger</th>
                  <th className="py-3 px-4">Flight & Route</th>
                  <th className="py-3 px-4">Date</th>
                  <th className="py-3 px-4">Cabin & Seats</th>
                  <th className="py-3 px-4 text-right">Total</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filtered.map((b) => (
                  <tr key={b.pnr} className="hover:bg-[#F7F8FA] transition-colors">
                    <td className="py-3 px-4 font-mono font-semibold text-slate-900 whitespace-nowrap tabular-nums">
                      {b.pnr}
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-900">{b.passengerName}</div>
                      <div className="text-xs font-mono text-slate-500">{b.passengerEmail}</div>
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <span className="font-mono font-medium text-slate-900">
                        {b.flight.flightNumber}
                      </span>
                      <span className="text-slate-400 mx-1.5">·</span>
                      <span className="font-mono text-slate-700">
                        {b.flight.originCode} → {b.flight.destinationCode}
                      </span>
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-700 whitespace-nowrap tabular-nums">
                      {b.departureDate}
                      {b.returnDate ? ` / ${b.returnDate}` : ''}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-700 whitespace-nowrap">
                      {b.cabinClass} ·{' '}
                      <span className="font-mono font-medium">
                        {b.seatAssignments.join(', ')}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right font-mono font-semibold text-slate-900 whitespace-nowrap tabular-nums">
                      {b.currency && b.currency !== 'USD'
                        ? `${b.totalPrice.toLocaleString('en-US')} ${b.currency}`
                        : `$${b.totalPrice.toLocaleString('en-US')}`}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      {b.status === 'Confirmed' ? (
                        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#15803D]">
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                          Confirmed
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#B91C1C]">
                          <XCircle className="w-3.5 h-3.5 shrink-0" />
                          Cancelled
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap space-x-2">
                      <button
                        type="button"
                        onClick={() => onInspectBoardingPass(b)}
                        className="px-2.5 py-1 text-xs font-medium text-[#1D4ED8] hover:underline cursor-pointer"
                      >
                        Boarding Pass
                      </button>
                      {b.status === 'Confirmed' && (
                        <button
                          type="button"
                          onClick={() => onCancelBooking(b.pnr)}
                          className="px-2.5 py-1 text-xs font-medium text-[#B91C1C] hover:underline cursor-pointer"
                        >
                          Cancel
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
