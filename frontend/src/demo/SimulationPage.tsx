import { useQueries, useQuery } from '@tanstack/react-query';
import { PageFooter } from '@/components/layout/PageFooter';
import { PageHeader } from '@/components/layout/PageHeader';
import { KpiCard } from '@/components/shared/KpiCard';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { TONE_CLASS, label, tone, useFormat } from '@/hooks/useFormat';
import { useOrders, usePortfolio, useRecentFills, useSymbols } from '@/hooks/useTrading';
import { api } from '@/lib/api';
import type { AgentDecision } from '@/types/agent';

// The whole story on one page: what the agent saw, what it ordered, what filled, and the result. Everything is read
// from the application's own records through its ordinary endpoints.

const SIGNALS = ['ENTRY_SUBMITTED', 'EXIT_OWED', 'SUPPRESSED_PAUSED', 'SUPPRESSED_KILL_SWITCH'] as const;
const SOURCE: Record<string, string> = { AGENT: 'Agent', RISK_EXIT: 'Stop / target', MANUAL: 'You' };
const STATUS_VARIANT: Record<string, 'positive' | 'negative' | 'warning'> = { FILLED: 'positive', REJECTED: 'negative', PENDING: 'warning' };
const strategyName = (code: string | null) => (code?.toUpperCase() === 'ORB' ? 'Opening range breakout' : label(code));
const TH = 'py-1.5 pr-3 font-medium';
const TD = 'py-1.5 pr-3 tabular-nums';

const clock = (iso: string | null) =>
  iso ? new Date(iso).toLocaleTimeString('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' }) : '—';

const readDecisions = (filter: string) => api.get<AgentDecision[]>(`/agent/decisions?limit=100&${filter}`);

function Panel({ title, note, empty, children }: { title: string; note: string; empty: string | null; children: React.ReactNode }) {
  return (
    <Card className="min-w-0 p-5">
      <h2 className="text-[15px] font-semibold text-[#18181B]">{title}</h2>
      <p className="mt-0.5 text-[11.5px] text-[#71717A]">{note}</p>
      <div className="mt-3 overflow-x-auto">
        {empty ? <p className="py-4 text-[12.5px] text-[#71717A]">{empty}</p>
          : <table className="w-full whitespace-nowrap text-left text-[12.5px] text-[#18181B]">{children}</table>}
      </div>
    </Card>
  );
}

export function SimulationPage() {
  const format = useFormat();
  const symbolOf = useSymbols();
  const portfolio = usePortfolio().data;
  const orders = useOrders().data ?? [];
  const fills = useRecentFills().data ?? [];
  const signals = useQueries({
    queries: SIGNALS.map((outcome) => ({ queryKey: ['agent', 'signals', outcome], queryFn: () => readDecisions(`outcome=${outcome}`) })),
  }).flatMap((q) => q.data ?? []).sort((a, b) => b.id - a.id);
  const selections = useQuery({ queryKey: ['agent', 'selections'], queryFn: () => readDecisions('outcome=SELECTED') }).data ?? [];
  const holdings = portfolio?.holdings ?? [];
  const fillOf = new Map(fills.map((f) => [f.order_id, f]));
  const row = 'border-t border-[#F4F4F5]';

  return (
    <div className="space-y-4">
      <PageHeader title="Simulation" subtitle="The agent trading a past session: signals, orders, fills and P&L as they happen." />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard label="Equity" value={format.money(portfolio?.equity)} subtext={`Available cash ${format.money(portfolio?.available_cash)}`} />
        <KpiCard label="Total P&L" value={format.signedMoney(portfolio?.total_pnl)} tone={tone(portfolio?.total_pnl)}
                 subtext={`After charges of ${format.money(portfolio?.fees_paid)}`} />
        <KpiCard label="Realised P&L" value={format.signedMoney(portfolio?.realized_pnl)} tone={tone(portfolio?.realized_pnl)}
                 subtext="Closed trades, before charges" />
        <KpiCard label="Unrealised P&L" value={format.signedMoney(portfolio?.unrealized_pnl)} tone={tone(portfolio?.unrealized_pnl)}
                 subtext={`${holdings.length} open position${holdings.length === 1 ? '' : 's'}`} />
      </div>

      <Panel title="Orders and fills" note="The risk engine checks every order. Fills use the next candle's opening price, plus slippage and charges."
             empty={orders.length ? null : 'No orders yet. The first signals usually come about 30 minutes into the session.'}>
        <thead className="text-[#71717A]"><tr>
          <th className={TH}>Ordered</th><th className={TH}>Share</th><th className={TH}>Side</th><th className={TH}>Placed by</th>
          <th className={`${TH} text-right`}>Quantity</th><th className={TH}>Status</th><th className={TH}>Filled</th>
          <th className={`${TH} text-right`}>Fill price</th><th className={`${TH} text-right`}>Charges</th><th className={`${TH} text-right`}>Realised P&L</th>
        </tr></thead>
        <tbody>{orders.map((o) => {
          const fill = fillOf.get(o.id);
          const sold = o.side === 'SELL' ? fill?.realized_pnl : null;
          return (
            <tr key={o.id} className={row} title={o.reject_reason ?? undefined}>
              <td className={TD}>{clock(o.accepted_at)}</td><td className={`${TD} font-semibold`}>{symbolOf(o.instrument_id)}</td>
              <td className={TD}>{label(o.side)}</td><td className={TD}>{SOURCE[o.source] ?? label(o.source)}</td>
              <td className={`${TD} text-right`}>{format.count(o.quantity || o.requested_quantity)}</td>
              <td className={TD}><Badge variant={STATUS_VARIANT[o.status] ?? 'default'}>{label(o.status)}</Badge></td>
              <td className={TD}>{clock(fill?.price_as_of ?? null)}</td><td className={`${TD} text-right`}>{format.price(o.avg_fill_price)}</td>
              <td className={`${TD} text-right`}>{format.price(fill?.fee)}</td>
              <td className={`${TD} text-right ${TONE_CLASS[tone(sold)]}`}>{format.signedMoney(sold)}</td>
            </tr>
          );
        })}</tbody>
      </Panel>

      <div className="grid gap-4 xl:grid-cols-[3fr_2fr]">
        <Panel title="Signals" note="Buy and sell signals from the strategies, newest first." empty={signals.length ? null : 'No signals yet.'}>
          <thead className="text-[#71717A]"><tr>
            <th className={TH}>Candle</th><th className={TH}>Share</th><th className={TH}>Signal</th><th className={TH}>Strategy</th><th className={TH}>Reason</th><th className={TH}>Result</th>
          </tr></thead>
          <tbody>{signals.map((d) => (
            <tr key={d.id} className={row}>
              <td className={TD}>{clock(d.bar_start)}</td><td className={`${TD} font-semibold`}>{symbolOf(d.instrument_id)}</td>
              <td className={TD}><Badge variant={d.action === 'ENTER_LONG' ? 'positive' : 'slate'}>{d.action === 'ENTER_LONG' ? 'Buy' : 'Sell'}</Badge></td>
              <td className={TD}>{strategyName(d.strategy_id)}</td><td className={TD}>{label(d.reason).replace(/^Orb /, 'Range ')}</td>
              <td className={TD}>{d.outcome.startsWith('SUPPRESSED') ? 'Not traded' : 'Ordered'}</td>
            </tr>
          ))}</tbody>
        </Panel>

        <div className="min-w-0 space-y-4">
          <Panel title="Open positions" note="Marked at the latest replayed candle." empty={holdings.length ? null : 'No open positions.'}>
            <thead className="text-[#71717A]"><tr>
              <th className={TH}>Share</th><th className={`${TH} text-right`}>Quantity</th><th className={`${TH} text-right`}>Entry</th>
              <th className={`${TH} text-right`}>Last</th><th className={`${TH} text-right`}>Stop</th><th className={`${TH} text-right`}>Unrealised P&L</th>
            </tr></thead>
            <tbody>{holdings.map((h) => (
              <tr key={h.position_id} className={row}>
                <td className={`${TD} font-semibold`}>{h.symbol}</td><td className={`${TD} text-right`}>{format.count(h.quantity)}</td>
                <td className={`${TD} text-right`}>{format.price(h.avg_entry_price)}</td><td className={`${TD} text-right`}>{format.price(h.mark_price)}</td>
                <td className={`${TD} text-right`}>{format.price(h.stop_loss_price)}</td>
                <td className={`${TD} text-right ${TONE_CLASS[tone(h.unrealized_pnl)]}`}>{format.signedMoney(h.unrealized_pnl)}</td>
              </tr>
            ))}</tbody>
          </Panel>

          <Panel title="Strategy chosen for each share" note="Picked from the share's own market conditions, then locked for the day."
                 empty={selections.length ? null : 'Chosen once enough candles have arrived.'}>
            <tbody>{[...selections].reverse().map((d) => (
              <tr key={d.id} className={row}>
                <td className={`${TD} font-semibold`}>{symbolOf(d.instrument_id)}</td><td className={TD}>{strategyName(d.config_id)}</td>
                <td className={TD}>from {clock(d.bar_start)}</td>
              </tr>
            ))}</tbody>
          </Panel>
        </div>
      </div>

      <PageFooter />
    </div>
  );
}
