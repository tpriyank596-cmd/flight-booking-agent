import {
  AlertCircle,
  CheckCircle2,
  ShieldAlert,
  Wrench,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import type { BookingToolName, ToolActivityEntry } from '../types/booking.ts';

interface ToolActivityViewProps {
  activities: ToolActivityEntry[];
  onGoToDesk: () => void;
}

const TOOL_FILTERS: { id: 'all' | BookingToolName; label: string }[] = [
  { id: 'all', label: 'All Tools' },
  { id: 'update_booking_draft', label: 'update_booking_draft' },
  { id: 'search_flights', label: 'search_flights' },
  { id: 'prepare_booking_confirmation', label: 'prepare_booking_confirmation' },
  { id: 'book_flight', label: 'book_flight' },
];

export function ToolActivityView({
  activities,
  onGoToDesk,
}: ToolActivityViewProps) {
  const [filter, setFilter] = useState<'all' | BookingToolName>('all');

  const filtered = useMemo(() => {
    if (filter === 'all') return activities;
    return activities.filter((a) => a.toolName === filter);
  }, [activities, filter]);

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
            Tool Call Audit Log
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Inspect every server-side tool invocation executed by the voice agent, including confirmation-gate validations and final reservation payloads.
          </p>
        </div>

        <div className="inline-flex items-center p-1 bg-[#F7F8FA] border border-slate-200 rounded-lg overflow-x-auto max-w-full">
          {TOOL_FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFilter(f.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                filter === f.id
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-12 text-center">
          <Wrench className="w-8 h-8 text-slate-300 mx-auto" />
          <h2 className="text-base font-semibold text-slate-900 mt-3">
            No tool executions recorded yet
          </h2>
          <p className="text-sm text-slate-500 mt-1 max-w-md mx-auto">
            As soon as Sarah updates your dossier, searches flights, prepares a confirmation quote, or books a flight, the complete JSON payload appears here.
          </p>
          <button
            type="button"
            onClick={onGoToDesk}
            className="mt-5 px-4 py-2 text-sm font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
          >
            Return to Voice Desk
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          {filtered.map((entry) => {
            const statusText =
              entry.status === 'success'
                ? 'Success'
                : entry.status === 'blocked'
                  ? 'Blocked by Confirmation Gate'
                  : 'Error';
            const statusColor =
              entry.status === 'success'
                ? 'text-[#15803D]'
                : entry.status === 'blocked'
                  ? 'text-[#B45309]'
                  : 'text-[#B91C1C]';

            return (
              <article
                key={entry.id}
                className="bg-white border border-slate-200 rounded-xl p-5 space-y-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
                  <div className="flex items-center gap-2.5">
                    {entry.status === 'success' ? (
                      <CheckCircle2 className="w-4 h-4 text-[#15803D] shrink-0" />
                    ) : entry.status === 'blocked' ? (
                      <ShieldAlert className="w-4 h-4 text-[#B45309] shrink-0" />
                    ) : (
                      <AlertCircle className="w-4 h-4 text-[#B91C1C] shrink-0" />
                    )}
                    <span className="font-mono text-sm font-semibold text-slate-900">
                      {entry.toolName}
                    </span>
                    <span aria-hidden="true" className="text-slate-300">
                      ·
                    </span>
                    <span className={`text-xs font-medium ${statusColor}`}>
                      {statusText}
                    </span>
                  </div>

                  <div className="flex items-center gap-2 text-xs font-mono text-slate-500 tabular-nums">
                    <span>{new Date(entry.timestamp).toLocaleTimeString()}</span>
                    <span aria-hidden="true">·</span>
                    <span>{entry.durationMs}ms</span>
                  </div>
                </div>

                <p className="text-sm text-slate-700">{entry.summary}</p>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <div>
                    <div className="text-xs font-medium text-slate-500 mb-1.5">
                      Input Arguments
                    </div>
                    <pre className="font-mono text-xs leading-relaxed text-slate-800 bg-[#F7F8FA] border border-slate-200 rounded-lg p-3.5 overflow-x-auto max-h-60 thin-scrollbar">
                      {JSON.stringify(entry.args, null, 2)}
                    </pre>
                  </div>
                  <div>
                    <div className="text-xs font-medium text-slate-500 mb-1.5">
                      Tool Response
                    </div>
                    <pre className="font-mono text-xs leading-relaxed text-slate-800 bg-[#F7F8FA] border border-slate-200 rounded-lg p-3.5 overflow-x-auto max-h-60 thin-scrollbar">
                      {JSON.stringify(entry.result, null, 2)}
                    </pre>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
