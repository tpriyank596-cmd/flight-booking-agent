import { useState } from 'react';
import { BookingDossier } from './components/BookingDossier.tsx';
import { BookingsTableView } from './components/BookingsTableView.tsx';
import { FlightsCatalogView } from './components/FlightsCatalogView.tsx';
import { ToolActivityView } from './components/ToolActivityView.tsx';
import { TopBar, type ActiveTab } from './components/TopBar.tsx';
import { VoiceConsole } from './components/VoiceConsole.tsx';
import { useVoiceBookingAgent } from './hooks/useVoiceBookingAgent.ts';
import type { CabinClass, ConfirmedBooking, FlightOption } from './types/booking.ts';

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('desk');
  const agent = useVoiceBookingAgent();

  const handleBookRouteByVoice = (flight: FlightOption, cabin: CabinClass) => {
    setActiveTab('desk');
    const routeHint = `${flight.flightNumber} from ${flight.originCity} (${flight.originCode}) to ${flight.destinationCity} (${flight.destinationCode}) in ${cabin} class`;
    if (agent.voiceStatus === 'connected') {
      void agent.sendTextMessage(
        `I want to book flight ${routeHint}.`
      );
    } else {
      void agent.startVoiceSession(routeHint);
    }
  };

  const handleInspectBoardingPass = (booking: ConfirmedBooking) => {
    agent.setActiveBoardingPass(booking);
    setActiveTab('desk');
  };

  return (
    <div className="min-h-screen bg-[#F7F8FA] text-[#0F172A] flex flex-col">
      <TopBar
        activeTab={activeTab}
        onTabChange={setActiveTab}
        voiceStatus={agent.voiceStatus}
        onStartVoice={() => {
          setActiveTab('desk');
          void agent.startVoiceSession();
        }}
        onStopVoice={() => void agent.stopVoiceSession()}
        bookingsCount={agent.bookings.length}
        toolsCount={agent.toolActivities.length}
      />

      <main className="flex-1 w-full max-w-[1440px] mx-auto px-6 py-6">
        {activeTab === 'desk' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
            <div className="lg:col-span-7">
              <VoiceConsole
                voiceStatus={agent.voiceStatus}
                agentActivity={agent.agentActivity}
                isMuted={agent.isMuted}
                voiceName={agent.voiceName}
                onVoiceNameChange={agent.setVoiceName}
                isSendingText={agent.isSendingText}
                errorMessage={agent.errorMessage}
                onDismissError={() => agent.setErrorMessage(null)}
                transcript={agent.transcript}
                spectrumBars={agent.spectrumBars}
                onStartVoice={() => void agent.startVoiceSession()}
                onStopVoice={() => void agent.stopVoiceSession()}
                onToggleMute={agent.toggleMute}
                onSendText={(text) => void agent.sendTextMessage(text)}
                onResetBooking={() => void agent.startNewBooking()}
              />
            </div>

            <div className="lg:col-span-5">
              <BookingDossier
                draft={agent.draft}
                missingFields={agent.missingFields}
                matchedFlights={agent.matchedFlights}
                confirmationSummary={agent.confirmationSummary}
                activeBoardingPass={agent.activeBoardingPass}
                isLiveVoice={agent.voiceStatus === 'connected'}
                isBusy={
                  agent.isSendingText || agent.agentActivity === 'thinking'
                }
                onSelectFlight={(flight) => void agent.selectFlight(flight)}
                onConfirmAndBook={() => void agent.confirmAndBookFromUi()}
                onRequestChanges={() => void agent.requestChangesFromUi()}
                onStartNewBooking={() => void agent.startNewBooking()}
              />
            </div>
          </div>
        )}

        {activeTab === 'flights' && (
          <FlightsCatalogView onBookRouteByVoice={handleBookRouteByVoice} />
        )}

        {activeTab === 'bookings' && (
          <BookingsTableView
            bookings={agent.bookings}
            onCancelBooking={(pnr) => void agent.cancelBooking(pnr)}
            onStartBookingDesk={() => setActiveTab('desk')}
            onInspectBoardingPass={handleInspectBoardingPass}
          />
        )}

        {activeTab === 'tools' && (
          <ToolActivityView
            activities={agent.toolActivities}
            onGoToDesk={() => setActiveTab('desk')}
          />
        )}
      </main>
    </div>
  );
}
