import { useState } from 'react';
import { HelpCircle } from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { PageFooter } from '@/components/layout/PageFooter';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { AgentControlPanel } from '@/components/agent/AgentControlPanel';
import { LiveMarketChart } from '@/components/charts/LiveMarketChart';
import { TradeHistoryTable } from '@/components/dashboard/TradeHistoryTable';
import { TradeDetailModal } from '@/components/dashboard/TradeDetailModal';
import { KpiCard } from '@/components/shared/KpiCard';
import { tone, useFormat } from '@/hooks/useFormat';
import { usePerformance, usePortfolio, useRisk } from '@/hooks/useTrading';
import type { Trade } from '@/types/api';

export function DashboardPage() {
  const [helpOpen, setHelpOpen] = useState(false);
  const [selectedTrade, setSelectedTrade] = useState<Trade | null>(null);

  const format = useFormat();
  const portfolio = usePortfolio().data;
  const performance = usePerformance().data;
  const risk = useRisk().data;

  return (
    <div className="space-y-4">
      <PageHeader
        title="Dashboard"
        subtitle="Your strategies. A risk-free proving ground."
        actions={
          <button
            type="button"
            onClick={() => setHelpOpen(true)}
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#E4E4E7] bg-white text-[#71717A] transition-colors hover:bg-[#F9FAFB] hover:text-[#18181B]"
            aria-label="Dashboard help"
            title="About AgentX Dashboard"
          >
            <HelpCircle className="h-4 w-4" />
          </button>
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard label="Equity" value={format.money(portfolio?.equity)}
                 subtext={`Available cash ${format.money(portfolio?.available_cash)}`} />
        <KpiCard label="Total P&L" value={format.signedMoney(portfolio?.total_pnl)} tone={tone(portfolio?.total_pnl)}
                 subtext={`${format.signedPercent(portfolio?.total_return_pct)} on starting capital`} />
        <KpiCard label="Win rate" value={format.percent(performance?.win_rate_pct)}
                 subtext={performance && `${performance.closed_trades} closed trades`} />
        <KpiCard label="Current drawdown" value={format.percent(risk?.drawdown_pct)}
                 subtext={`Exposure ${format.percent(risk?.exposure_pct)}`} />
      </div>

      {/* Agent state and controls (Phase 5 backend) */}
      <AgentControlPanel />

      {/* Delayed live market data from the backend archive (Yahoo Finance), with the agent's signals and fills */}
      <LiveMarketChart height={380} />

      {/* Round trips from the account's own fills */}
      <TradeHistoryTable onSelectTrade={setSelectedTrade} />

      <PageFooter />

      {/* Trade View Details Dialog */}
      <TradeDetailModal
        trade={selectedTrade}
        onClose={() => setSelectedTrade(null)}
      />

      {/* Help Modal */}
      <Dialog open={helpOpen} onOpenChange={setHelpOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>AgentX Paper Trading Controls</DialogTitle>
            <DialogDescription className="pt-1 leading-relaxed">
              Simulated environment — zero real capital is at risk.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2.5 text-[12.5px] leading-relaxed text-[#52525B]">
            <p>
              <strong className="text-[#18181B]">Agent control:</strong> the real agent state from the backend. Start,
              pause, resume and stop change it; the panel shows the state the backend reports. While simulated
              execution is disabled the agent runs SIGNALS_ONLY and never submits an order.
            </p>
            <p>
              <strong className="text-[#18181B]">Pause vs stop:</strong> a paused agent keeps evaluating and exiting
              but opens nothing new; a stopped agent evaluates nothing. Neither sells your positions, and their
              stop-loss/take-profit monitoring continues.
            </p>
            <p>
              <strong className="text-[#18181B]">Kill switch:</strong> blocks entries, cancels open orders and pauses
              the agent. It never liquidates positions, and releasing it does not restart the agent.
            </p>
            <p>
              <strong className="text-[#18181B]">Live chart:</strong> delayed Yahoo Finance 5-minute bars from the
              archive (refreshed every 5 minutes; unverified provider prices), with the agent's signals and simulated
              fills marked on them. <strong className="text-[#18181B]">Trade history:</strong> the
              round trips booked by the backend for your account, from the agent and from manual orders.
            </p>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
