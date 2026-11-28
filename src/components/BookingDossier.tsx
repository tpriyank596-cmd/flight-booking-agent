import {
  ArrowRight,
  Check,
  CheckCircle2,
  Clock,
  Plane,
  Printer,
  RotateCcw,
  ShieldCheck,
} from 'lucide-react';
import type {
  BookingDraft,
  CabinClass,
  ConfirmationSummary,
  ConfirmedBooking,
  FlightOption,
} from '../types/booking.ts';

interface BookingDossierProps {
  draft: BookingDraft;
  missingFields: string[];
  matchedFlights: FlightOption[];
  confirmationSummary: ConfirmationSummary | null;
  activeBoardingPass: ConfirmedBooking | null;
  isLiveVoice: boolean;
  isBusy: boolean;
  onSelectFlight: (flight: FlightOption) => void;
  onConfirmAndBook: () => void;
  onRequestChanges: () => void;
  onStartNewBooking: () => void;
}

function formatMoney(amount: number | undefined, currency = 'USD'): string {
  if (typeof amount !== 'number') return '—';
  try {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(amount);
  } catch {
    return `${amount.toLocaleString('en-US')} ${currency}`;
  }
}

export function BookingDossier({
  draft,
  missingFields,
  matchedFlights,
  confirmationSummary,
  activeBoardingPass,
  isLiveVoice,
  isBusy,
  onSelectFlight,
  onConfirmAndBook,
  onRequestChanges,
  onStartNewBooking,
}: BookingDossierProps) {
  // Determine active workflow stage (1 to 4)
  const currentStage = activeBoardingPass
    ? 4
    : confirmationSummary
      ? 3
      : draft.selectedFlight || matchedFlights.length > 0
        ? 2
        : 1;

  const stages = [
    { num: 1, label: 'Requirements' },
    { num: 2, label: 'Flight' },
    { num: 3, label: 'Confirm' },
    { num: 4, label: 'Booked' },
  ];

  const activeCabin: CabinClass = draft.cabinClass ?? 'Economy';

  const requiredRows: { label: string; value?: string; mono?: boolean }[] = [
    {
      label: 'Departure',
      value: draft.origin
        ? `${draft.origin}${draft.originCode ? ` (${draft.originCode})` : ''}`
        : undefined,
    },
    {
      label: 'Destination',
      value: draft.destination
        ? `${draft.destination}${draft.destinationCode ? ` (${draft.destinationCode})` : ''}`
        : undefined,
    },
    {
      label: 'Trip Type',
      value: draft.tripType
        ? draft.tripType === 'round-trip'
          ? 'Round-trip'
          : 'One-way'
        : undefined,
    },
    {
      label: 'Departure Date',
      value: draft.departureDate,
      mono: true,
    },
    ...(draft.tripType === 'round-trip'
      ? [{ label: 'Return Date', value: draft.returnDate, mono: true }]
      : []),
    {
      label: 'Passengers',
      value: draft.passengers
        ? `${draft.passengers} ${draft.passengers === 1 ? 'Traveler' : 'Travelers'}`
        : undefined,
    },
    {
      label: 'Cabin Class',
      value: draft.cabinClass,
    },
    {
      label: 'Selected Flight',
      value: draft.selectedFlight
        ? `${draft.selectedFlight.flightNumber} · ${draft.selectedFlight.departureTime}–${draft.selectedFlight.arrivalTime}`
        : undefined,
      mono: true,
    },
    {
      label: 'Passenger Name',
      value: draft.passengerName,
    },
    {
      label: 'Email Address',
      value: draft.passengerEmail,
      mono: true,
    },
    {
      label: 'Seat & Bags',
      value:
        draft.seatPreference || draft.checkedBags !== undefined
          ? `${draft.seatPreference ?? 'No preference'} · ${draft.checkedBags ?? 1} checked bag${(draft.checkedBags ?? 1) === 1 ? '' : 's'}`
          : undefined,
    },
  ];

  const collectedCount = requiredRows.filter((r) => Boolean(r.value)).length;

  return (
    <aside
      aria-label="Live booking dossier"
      className="bg-white border border-slate-200 rounded-xl flex flex-col min-h-[680px] lg:h-[calc(100vh-116px)]"
    >
      {/* Progress Strip */}
      <div className="px-5 pt-4 pb-3 border-b border-slate-200">
        <div className="flex items-center justify-between gap-2 mb-3">
          <h2 className="text-sm font-semibold text-slate-900">
            Live Booking Dossier
          </h2>
          <span className="text-xs font-mono tabular-nums text-slate-500">
            {activeBoardingPass
              ? `PNR ${activeBoardingPass.pnr}`
              : confirmationSummary
                ? 'Ready for confirmation'
                : `${collectedCount}/${requiredRows.length} fields`}
          </span>
        </div>

        <ol className="grid grid-cols-4 gap-2">
          {stages.map((st) => {
            const done = currentStage > st.num;
            const active = currentStage === st.num;
            return (
              <li key={st.num} className="space-y-1.5">
                <div
                  className={`h-1 rounded-full transition-colors ${
                    done
                      ? 'bg-[#15803D]'
                      : active
                        ? 'bg-[#1D4ED8]'
                        : 'bg-slate-200'
                  }`}
                />
                <div
                  className={`text-xs truncate ${
                    active
                      ? 'text-slate-900 font-semibold'
                      : done
                        ? 'text-[#15803D] font-medium'
                        : 'text-slate-400'
                  }`}
                >
                  {st.num}. {st.label}
                </div>
              </li>
            );
          })}
        </ol>
      </div>

      {/* Main Dossier Body */}
      <div className="flex-1 overflow-y-auto p-5 space-y-6 thin-scrollbar">
        {/* STATE A: ISSUED BOARDING PASS */}
        {activeBoardingPass && (
          <div className="space-y-5">
            <div className="flex items-start justify-between gap-3 pb-4 border-b border-slate-200">
              <div className="flex items-start gap-2.5">
                <CheckCircle2 className="w-5 h-5 text-[#15803D] shrink-0 mt-0.5" />
                <div>
                  <div className="text-sm font-semibold text-[#15803D]">
                    {activeBoardingPass.status === 'Cancelled'
                      ? 'Reservation Cancelled'
                      : 'Flight Booking Confirmed'}
                  </div>
                  <p className="text-xs text-slate-600 mt-0.5">
                    Booked via <span className="font-mono">book_flight</span> tool · Receipt sent to{' '}
                    <span className="font-mono text-slate-800">
                      {activeBoardingPass.passengerEmail}
                    </span>
                  </p>
                </div>
              </div>
            </div>

            {/* Boarding Pass Surface */}
            <div className="border border-slate-200 rounded-xl overflow-hidden bg-white">
              <div className="px-5 py-4 bg-[#0F172A] text-white flex items-center justify-between gap-4">
                <div>
                  <div className="text-xs text-slate-300">Meridian Air · Boarding Pass</div>
                  <div className="text-base font-semibold mt-0.5">
                    {activeBoardingPass.passengerName}
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-xs text-slate-300">Booking Reference</div>
                  <div className="text-lg font-mono font-semibold tracking-wider tabular-nums">
                    {activeBoardingPass.pnr}
                  </div>
                </div>
              </div>

              {/* Route IATA Display */}
              <div className="px-5 py-5 border-b border-dashed border-slate-300">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <div className="text-3xl font-mono font-semibold text-slate-900 tabular-nums">
                      {activeBoardingPass.flight.originCode}
                    </div>
                    <div className="text-xs text-slate-500 mt-0.5">
                      {activeBoardingPass.flight.originCity}
                    </div>
                    <div className="text-sm font-mono font-medium text-slate-900 mt-1 tabular-nums">
                      {activeBoardingPass.flight.departureTime}
                    </div>
                  </div>

                  <div className="flex-1 flex flex-col items-center px-2">
                    <div className="text-xs font-mono text-slate-500 tabular-nums">
                      {activeBoardingPass.flight.duration}
                    </div>
                    <div className="w-full flex items-center gap-2 my-1">
                      <span className="h-px flex-1 bg-slate-300" />
                      <Plane className="w-4 h-4 text-[#1D4ED8] shrink-0" />
                      <span className="h-px flex-1 bg-slate-300" />
                    </div>
                    <div className="text-xs text-slate-500">
                      {activeBoardingPass.flight.stops === 0
                        ? 'Nonstop'
                        : `${activeBoardingPass.flight.stops} stop`}
                    </div>
                  </div>

                  <div className="text-right">
                    <div className="text-3xl font-mono font-semibold text-slate-900 tabular-nums">
                      {activeBoardingPass.flight.destinationCode}
                    </div>
                    <div className="text-xs text-slate-500 mt-0.5">
                      {activeBoardingPass.flight.destinationCity}
                    </div>
                    <div className="text-sm font-mono font-medium text-slate-900 mt-1 tabular-nums">
                      {activeBoardingPass.flight.arrivalTime}
                    </div>
                  </div>
                </div>
              </div>

              {/* Structured Flight Metadata Grid */}
              <div className="px-5 py-4 grid grid-cols-3 gap-y-4 gap-x-3 text-xs">
                <div>
                  <div className="text-slate-500">Flight</div>
                  <div className="font-mono font-semibold text-slate-900 mt-0.5 tabular-nums">
                    {activeBoardingPass.flight.flightNumber}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Date</div>
                  <div className="font-mono font-semibold text-slate-900 mt-0.5 tabular-nums">
                    {activeBoardingPass.departureDate}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Boarding</div>
                  <div className="font-mono font-semibold text-slate-900 mt-0.5 tabular-nums">
                    {activeBoardingPass.boardingTime}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Terminal / Gate</div>
                  <div className="font-mono font-semibold text-slate-900 mt-0.5 tabular-nums">
                    {activeBoardingPass.flight.terminal} · {activeBoardingPass.flight.gate}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Seat(s)</div>
                  <div className="font-mono font-semibold text-slate-900 mt-0.5 tabular-nums">
                    {activeBoardingPass.seatAssignments.join(', ')}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Cabin / Group</div>
                  <div className="font-medium text-slate-900 mt-0.5">
                    {activeBoardingPass.cabinClass} · {activeBoardingPass.boardingGroup}
                  </div>
                </div>
              </div>

              <div className="px-5 py-3 bg-[#F7F8FA] border-t border-slate-200 flex items-center justify-between text-xs">
                <span className="text-slate-500 font-mono tabular-nums">
                  E-Ticket {activeBoardingPass.eTicketNumber}
                </span>
                <span className="font-mono font-semibold text-slate-900 tabular-nums">
                  Total Paid {formatMoney(activeBoardingPass.totalPrice, activeBoardingPass.currency)}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => window.print()}
                className="flex-1 h-10 px-4 inline-flex items-center justify-center gap-2 text-sm font-medium text-slate-700 hover:text-slate-900 bg-white hover:bg-slate-50 border border-slate-200 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                <Printer className="w-4 h-4 shrink-0" />
                <span>Print Boarding Pass</span>
              </button>
              <button
                type="button"
                onClick={onStartNewBooking}
                className="flex-1 h-10 px-4 inline-flex items-center justify-center gap-2 text-sm font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                <RotateCcw className="w-4 h-4 shrink-0" />
                <span>Book Another Flight</span>
              </button>
            </div>
          </div>
        )}

        {/* STATE B: EXPLICIT CONFIRMATION PANEL */}
        {!activeBoardingPass && confirmationSummary && (
          <div className="space-y-5">
            <div className="p-4 rounded-xl bg-amber-50/70 border border-amber-200">
              <div className="flex items-start gap-2.5">
                <ShieldCheck className="w-5 h-5 text-[#B45309] shrink-0 mt-0.5" />
                <div>
                  <div className="text-sm font-semibold text-[#92400E]">
                    Confirmation required before booking
                  </div>
                  <p className="text-xs text-[#92400E]/90 mt-1 leading-relaxed">
                    {isLiveVoice
                      ? 'Review every detail below while Sarah reads them back. Say “Yes, confirm and book it” or click Confirm & Book Flight.'
                      : 'Verify every itinerary detail and the total fare below, then reply “Yes, confirm” or click Confirm & Book Flight.'}
                  </p>
                </div>
              </div>
            </div>

            {/* Flight Summary Header */}
            <div className="pb-4 border-b border-slate-200">
              <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                <span className="font-mono font-semibold text-slate-900">
                  {confirmationSummary.flight.flightNumber}
                </span>
                <span>
                  {confirmationSummary.flight.airline} · {confirmationSummary.flight.aircraft}
                </span>
              </div>
              <div className="mt-2 flex items-center gap-3 text-lg font-semibold text-slate-900">
                <span className="font-mono">{confirmationSummary.flight.originCode}</span>
                <ArrowRight className="w-4 h-4 text-slate-400 shrink-0" />
                <span className="font-mono">{confirmationSummary.flight.destinationCode}</span>
                <span className="text-sm font-normal text-slate-500 ml-auto font-mono tabular-nums">
                  {confirmationSummary.flight.departureTime} – {confirmationSummary.flight.arrivalTime}
                </span>
              </div>
              <div className="mt-1 text-xs text-slate-500">
                {confirmationSummary.flight.originCity} to {confirmationSummary.flight.destinationCity} ·{' '}
                {confirmationSummary.tripType === 'round-trip' ? 'Round-trip' : 'One-way'} ·{' '}
                {confirmationSummary.departureDate}
                {confirmationSummary.returnDate ? ` → ${confirmationSummary.returnDate}` : ''}
              </div>
            </div>

            {/* Passenger & Preferences */}
            <dl className="grid grid-cols-2 gap-y-3 gap-x-4 text-xs pb-4 border-b border-slate-200">
              <div>
                <dt className="text-slate-500">Passenger</dt>
                <dd className="text-slate-900 font-medium mt-0.5">
                  {confirmationSummary.passengerName}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Email</dt>
                <dd className="text-slate-900 font-mono mt-0.5 truncate">
                  {confirmationSummary.passengerEmail}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Cabin & Travelers</dt>
                <dd className="text-slate-900 font-medium mt-0.5">
                  {confirmationSummary.cabinClass} · {confirmationSummary.passengers}{' '}
                  {confirmationSummary.passengers === 1 ? 'Adult' : 'Adults'}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Seat & Baggage</dt>
                <dd className="text-slate-900 font-medium mt-0.5">
                  {confirmationSummary.seatPreference} · {confirmationSummary.checkedBags} checked bag
                  {confirmationSummary.checkedBags === 1 ? '' : 's'}
                </dd>
              </div>
            </dl>

            {/* Itemized Fare Table */}
            <div className="space-y-2 text-xs">
              <div className="flex items-center justify-between text-slate-600">
                <span>
                  Base fare (
                  {formatMoney(confirmationSummary.baseFarePerPassenger, confirmationSummary.currency)} ×{' '}
                  {confirmationSummary.passengers})
                </span>
                <span className="font-mono tabular-nums text-slate-900">
                  {formatMoney(
                    confirmationSummary.baseFarePerPassenger *
                      confirmationSummary.passengers,
                    confirmationSummary.currency
                  )}
                </span>
              </div>
              <div className="flex items-center justify-between text-slate-600">
                <span>Checked baggage fee</span>
                <span className="font-mono tabular-nums text-slate-900">
                  {confirmationSummary.baggageFee > 0
                    ? formatMoney(confirmationSummary.baggageFee, confirmationSummary.currency)
                    : 'Included'}
                </span>
              </div>
              <div className="flex items-center justify-between text-slate-600">
                <span>Taxes & airport fees</span>
                <span className="font-mono tabular-nums text-slate-900">
                  {formatMoney(confirmationSummary.taxesAndFees, confirmationSummary.currency)}
                </span>
              </div>
              <div className="pt-2.5 mt-2 border-t border-slate-200 flex items-center justify-between text-sm font-semibold text-slate-900">
                <span>Total Due</span>
                <span className="font-mono text-base tabular-nums">
                  {formatMoney(confirmationSummary.totalPrice, confirmationSummary.currency)}
                </span>
              </div>
            </div>

            {/* Confirmation CTA Buttons */}
            <div className="flex items-center gap-3 pt-1">
              <button
                type="button"
                disabled={isBusy}
                onClick={onConfirmAndBook}
                className="flex-1 h-10 px-4 inline-flex items-center justify-center gap-2 text-sm font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[#1D4ED8]"
              >
                <Check className="w-4 h-4 shrink-0" />
                <span>Confirm & Book Flight</span>
              </button>
              <button
                type="button"
                disabled={isBusy}
                onClick={onRequestChanges}
                className="h-10 px-4 text-sm font-medium text-slate-700 hover:text-slate-900 bg-white hover:bg-slate-50 border border-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Edit Details
              </button>
            </div>
          </div>
        )}

        {/* STATE C: LIVE REQUIREMENTS CHECKLIST + MATCHING FLIGHTS */}
        {!activeBoardingPass && !confirmationSummary && (
          <>
            <div>
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-xs font-semibold text-slate-500">
                  Required Booking Information
                </h3>
                {missingFields.length > 0 && (
                  <span className="text-xs text-slate-500 font-mono tabular-nums">
                    {missingFields.length} remaining
                  </span>
                )}
              </div>

              <dl className="divide-y divide-slate-100 border-t border-b border-slate-200">
                {requiredRows.map((row) => {
                  const captured = Boolean(row.value);
                  return (
                    <div
                      key={row.label}
                      className="py-2.5 flex items-center justify-between gap-4 text-xs"
                    >
                      <dt className="flex items-center gap-2 text-slate-500 shrink-0">
                        {captured ? (
                          <Check className="w-3.5 h-3.5 text-[#15803D] shrink-0" />
                        ) : (
                          <Clock className="w-3.5 h-3.5 text-slate-300 shrink-0" />
                        )}
                        <span>{row.label}</span>
                      </dt>
                      <dd
                        className={`text-right truncate ${
                          captured
                            ? `text-slate-900 font-medium ${row.mono ? 'font-mono tabular-nums' : ''}`
                            : 'text-slate-400'
                        }`}
                      >
                        {row.value ?? 'Pending'}
                      </dd>
                    </div>
                  );
                })}
              </dl>
            </div>

            {/* Matching Flight Search Results */}
            <div>
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-xs font-semibold text-slate-500">
                  Matching Flights ({activeCabin})
                </h3>
                {matchedFlights.length > 0 && (
                  <span className="text-xs text-slate-500">
                    Click to select or tell Sarah
                  </span>
                )}
              </div>

              {matchedFlights.length === 0 ? (
                <div className="p-5 rounded-lg border border-dashed border-slate-200 bg-[#F7F8FA] text-center">
                  <Plane className="w-5 h-5 text-slate-400 mx-auto" />
                  <p className="text-xs font-medium text-slate-700 mt-2">
                    No route searched yet
                  </p>
                  <p className="text-xs text-slate-500 mt-1">
                    Tell Sarah your departure and destination cities to populate live flight options here.
                  </p>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {matchedFlights.map((flight) => {
                    const isSelected = draft.selectedFlightId === flight.id;
                    const price =
                      flight.fares[activeCabin] ??
                      flight.fares.Economy ??
                      Object.values(flight.fares)[0];
                    return (
                      <button
                        key={flight.id}
                        type="button"
                        onClick={() => onSelectFlight(flight)}
                        className={`w-full text-left p-3.5 rounded-lg border transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8] ${
                          isSelected
                            ? 'border-[#1D4ED8] bg-[#1D4ED8]/[0.04]'
                            : 'border-slate-200 bg-white hover:bg-[#F7F8FA]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 text-xs">
                            <span className="font-mono font-semibold text-slate-900">
                              {flight.flightNumber}
                            </span>
                            <span aria-hidden="true" className="text-slate-300">
                              ·
                            </span>
                            <span className="text-slate-600">{flight.airline}</span>
                            {isSelected && (
                              <>
                                <span aria-hidden="true" className="text-slate-300">
                                  ·
                                </span>
                                <span className="font-medium text-[#1D4ED8]">Selected</span>
                              </>
                            )}
                          </div>
                          <span className="font-mono text-sm font-semibold text-slate-900 tabular-nums">
                            {formatMoney(price, flight.currency)}
                          </span>
                        </div>

                        <div className="mt-2 flex items-center justify-between gap-3">
                          <div className="font-mono text-sm font-medium text-slate-900 tabular-nums">
                            {flight.departureTime} {flight.originCode} → {flight.arrivalTime}{' '}
                            {flight.destinationCode}
                          </div>
                          <div className="text-xs text-slate-500 font-mono tabular-nums">
                            {flight.duration} · {flight.stops === 0 ? 'Nonstop' : `${flight.stops} stop`}
                          </div>
                        </div>

                        <div className="mt-1.5 text-xs text-slate-500">
                          {[
                            flight.aircraft,
                            flight.seatsRemaining != null ? `${flight.seatsRemaining} seats left` : null,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </aside>
  );
}
