import { Loader2, Mic, PhoneOff } from 'lucide-react';
import type { VoiceSessionStatus } from '../types/booking.ts';

export type ActiveTab = 'desk' | 'flights' | 'bookings' | 'tools';

interface TopBarProps {
  activeTab: ActiveTab;
  onTabChange: (tab: ActiveTab) => void;
  voiceStatus: VoiceSessionStatus;
  onStartVoice: () => void;
  onStopVoice: () => void;
  bookingsCount: number;
  toolsCount: number;
}

export function TopBar({
  activeTab,
  onTabChange,
  voiceStatus,
  onStartVoice,
  onStopVoice,
  bookingsCount,
  toolsCount,
}: TopBarProps) {
  const navItems: { id: ActiveTab; label: string }[] = [
    { id: 'desk', label: 'Voice Desk' },
    { id: 'flights', label: 'Flights' },
    { id: 'bookings', label: bookingsCount > 0 ? `Bookings (${bookingsCount})` : 'Bookings' },
    { id: 'tools', label: toolsCount > 0 ? `Tool Activity (${toolsCount})` : 'Tool Activity' },
  ];

  const isLive = voiceStatus === 'connected';
  const isConnecting = voiceStatus === 'connecting';

  return (
    <header className="sticky top-0 z-30 bg-white border-b border-slate-200">
      <div className="max-w-[1440px] mx-auto px-6 h-16 flex items-center justify-between gap-8">
        {/* Zone 1: Single text element wordmark */}
        <button
          type="button"
          onClick={() => onTabChange('desk')}
          className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8] rounded"
          style={{ fontFamily: 'var(--font-display)' }}
        >
          Meridian Air
        </button>

        {/* Zone 2: 4 clean single-line text navigation links */}
        <nav
          aria-label="Primary navigation"
          className="flex items-center gap-6 overflow-x-auto no-scrollbar"
        >
          {navItems.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onTabChange(item.id)}
                className={`relative h-16 px-1 text-sm font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8] ${
                  active
                    ? 'text-slate-900'
                    : 'text-slate-500 hover:text-slate-900'
                }`}
              >
                {item.label}
                {active && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-0 bottom-0 h-0.5 bg-[#1D4ED8]"
                  />
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Single primary action button */}
        <div className="shrink-0">
          {isLive ? (
            <button
              type="button"
              onClick={onStopVoice}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-[#B91C1C] hover:bg-[#991B1B] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[#B91C1C]"
            >
              <PhoneOff className="w-4 h-4 shrink-0" />
              <span>End Voice Call</span>
            </button>
          ) : (
            <button
              type="button"
              disabled={isConnecting}
              onClick={onStartVoice}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[#1D4ED8]"
            >
              {isConnecting ? (
                <Loader2 className="w-4 h-4 shrink-0 animate-spin" />
              ) : (
                <Mic className="w-4 h-4 shrink-0" />
              )}
              <span>{isConnecting ? 'Connecting...' : 'Start Voice Call'}</span>
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
