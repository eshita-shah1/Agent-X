import { useState } from 'react';
import { PageHeader } from '@/components/layout/PageHeader';
import { PageFooter } from '@/components/layout/PageFooter';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { KpiCard } from '@/components/shared/KpiCard';
import { TimeframeSelector } from '@/components/shared/TimeframeSelector';
import { QueryStateWrapper } from '@/components/shared/QueryStateWrapper';
import { LineChartCard } from '@/components/charts/LineChartCard';
import { HoldingPerformanceChart } from '@/components/charts/HoldingPerformanceChart';
import { StockAllocationDonut } from '@/components/charts/StockAllocationDonut';
import { TradeHistoryTable } from '@/components/dashboard/TradeHistoryTable';
import { TradeDetailModal } from '@/components/dashboard/TradeDetailModal';
import { errorText } from '@/lib/api';
import { cn } from '@/lib/utils';
import { TONE_CLASS, dateTime, istDate, num, shortDate, tone, useFormat } from '@/hooks/useFormat';
import { useEquityCurve, usePortfolio } from '@/hooks/useTrading';
import type { Trade } from '@/types/api';

const PERIODS = { '1W': 7, '1M': 31, '3M': 92, '6M': 183, '1Y': 366, All: Infinity };
type Period = keyof typeof PERIODS;

export function PortfolioPage() {
  const [period, setPeriod] = useState<Period>('All');
  const [trade, setTrade] = useState<Trade | null>(null);
  const format = useFormat();
  const summary = usePortfolio();
  const curve = useEquityCurve();
  const p = summary.data;
  const holdings = p?.holdings ?? [];

  const from = Number.isFinite(PERIODS[period]) ? istDate(-PERIODS[period]) : '';
  const points = (curve.data?.points ?? [])
    .filter((point) => point.session_date >= from)
    .map((point) => ({ label: shortDate(point.session_date), equity: num(point.equity) }));

  return (
    <div className="space-y-4">
      <PageHeader
        title="Portfolio"
        subtitle="A clear view of your paper capital."
        actions={
          <Badge variant="slate" className="h-8 px-3.5 text-[11px] font-semibold tracking-wider">
            PAPER ACCOUNT
          </Badge>
        }
      />

      <QueryStateWrapper
        isLoading={summary.isLoading}
        isError={summary.isError && !p}
        errorMessage={errorText(summary.error)}
        onRetry={() => summary.refetch()}
      >
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
          <KpiCard compact label="Equity" value={format.money(p?.equity)}
                   subtext={p?.valued_as_of ? `Valued at ${dateTime(p.valued_as_of)}` : 'Cash and holdings'} />
          <KpiCard compact label="Available cash" value={format.money(p?.available_cash)}
                   subtext={`${format.money(p?.reserved_cash)} reserved for orders`} />
          <KpiCard compact label="Holdings value" value={format.money(p?.positions_value)}
                   subtext={`Cost basis ${format.money(p?.cost_basis)}`} />
          <KpiCard compact label="Realised P&L" value={format.signedMoney(p?.realized_pnl)} tone={tone(p?.realized_pnl)}
                   subtext={`Charges paid ${format.money(p?.fees_paid)}`} />
          <KpiCard compact label="Unrealised P&L" value={format.signedMoney(p?.unrealized_pnl)}
                   tone={tone(p?.unrealized_pnl)} subtext={`${holdings.length} holdings`} />
          <KpiCard compact label="Total P&L" value={format.signedMoney(p?.total_pnl)} tone={tone(p?.total_pnl)}
                   subtext={`${format.signedPercent(p?.total_return_pct)} on ${format.money(p?.initial_capital)}`} />
        </div>
      </QueryStateWrapper>

      <QueryStateWrapper
        isLoading={curve.isLoading}
        isError={curve.isError && !curve.data}
        errorMessage={errorText(curve.error)}
        onRetry={() => curve.refetch()}
        isEmpty={curve.data?.points.length === 0}
        emptyTitle="No equity history yet"
        emptyDescription="The equity curve starts with the first completed trading session of your account."
      >
        <LineChartCard
          title="Portfolio performance"
          subtitle="Account equity at each session close · INR"
          showLegend={false}
          headerRight={
            <TimeframeSelector options={Object.keys(PERIODS) as Period[]} value={period} onChange={setPeriod} />
          }
          data={points}
          xKey="label"
          series={[{ dataKey: 'equity', name: 'Account equity', color: '#52647A', strokeWidth: 1.9 }]}
          yFormatter={(v) => `₹${format.count(Math.round(v))}`}
          tooltipFormatter={format.money}
          height={250}
        />
      </QueryStateWrapper>

      <Card className="p-5">
        <h3 className="mb-3 text-[15px] font-semibold text-[#18181B]">Holdings</h3>
        <div className="overflow-hidden rounded-lg border border-[#E4E4E7]">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Symbol</TableHead>
                <TableHead className="text-right">Quantity</TableHead>
                <TableHead className="text-right">Avg. entry</TableHead>
                <TableHead className="text-right">Last price</TableHead>
                <TableHead className="text-right">Cost basis</TableHead>
                <TableHead className="text-right">Market value</TableHead>
                <TableHead className="text-right">Unrealised P&amp;L</TableHead>
                <TableHead>Priced at (IST)</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {holdings.length === 0 && (
                <TableRow>
                  <TableCell colSpan={8} className="py-8 text-center text-xs text-[#71717A]">
                    {p ? 'No open holdings.' : summary.isError ? 'Holdings are unavailable.' : 'Loading holdings…'}
                  </TableCell>
                </TableRow>
              )}
              {holdings.map((h) => (
                <TableRow key={h.position_id}>
                  <TableCell className="font-semibold">{h.symbol}</TableCell>
                  <TableCell className="text-right tabular-nums">{format.count(h.quantity)}</TableCell>
                  <TableCell className="text-right tabular-nums">{format.price(h.avg_entry_price)}</TableCell>
                  <TableCell className="text-right tabular-nums">{format.price(h.mark_price)}</TableCell>
                  <TableCell className="text-right tabular-nums">{format.money(h.cost_basis)}</TableCell>
                  <TableCell className="text-right tabular-nums">{format.money(h.market_value)}</TableCell>
                  <TableCell className={cn('text-right font-medium tabular-nums', TONE_CLASS[tone(h.unrealized_pnl)])}>
                    {format.signedMoney(h.unrealized_pnl)} ({format.signedPercent(h.unrealized_pct)})
                  </TableCell>
                  <TableCell className="text-[#71717A]">{h.mark_note ?? dateTime(h.mark_as_of)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </Card>

      {p && holdings.length > 0 && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <HoldingPerformanceChart holdings={holdings} />
          <StockAllocationDonut holdings={holdings} positionsValue={p.positions_value} />
        </div>
      )}

      <TradeHistoryTable onSelectTrade={setTrade} />
      <TradeDetailModal trade={trade} onClose={() => setTrade(null)} />

      <PageFooter leftText="Virtual capital only · All values in INR" />
    </div>
  );
}
