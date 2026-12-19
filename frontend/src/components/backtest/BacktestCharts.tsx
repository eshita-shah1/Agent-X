import { useMemo, useState } from 'react';
import { AreaDrawdownChart } from '@/components/charts/AreaDrawdownChart';
import { LineChartCard } from '@/components/charts/LineChartCard';
import { PnlBarChart } from '@/components/charts/PnlBarChart';
import { ChartToggleTabs, type BacktestChartTab } from '@/components/shared/ChartToggleTabs';
import { cn } from '@/lib/utils';
import { TONE_CLASS, num, shortDate, tone, useFormat } from '@/hooks/useFormat';
import type { BacktestMetrics } from '@/types/api';

const STRATEGY = { color: '#52647A', strokeWidth: 1.9 };
const BENCHMARK = { name: 'Buy-and-hold', color: '#9CA3AF', dashed: true, strokeWidth: 1.5 };

/** The charts of one finished run: every series is a column of the backend's metrics. */
export function BacktestCharts({ metrics, strategy }: { metrics: BacktestMetrics; strategy: string }) {
  const [tab, setTab] = useState<BacktestChartTab>('equity');
  const format = useFormat();

  const daily = useMemo(() => {
    const below = (v: string | null) => (num(v) === null ? null : -num(v)!); // drawn downwards from the peak
    return metrics.daily.map((d) => ({
      date: shortDate(d.session_date),
      equity: num(d.equity),
      benchmarkEquity: num(d.benchmark_equity),
      returnPct: num(d.return_pct),
      benchmarkReturnPct: num(d.benchmark_return_pct),
      drawdownPct: below(d.drawdown_pct),
      benchmarkDrawdownPct: below(d.benchmark_drawdown_pct),
      rollingSharpe: d.rolling_sharpe,
    }));
  }, [metrics]);
  const monthly = metrics.trades.monthly_net_pnl.map((m) => ({ month: m.month, pnl: num(m.net_pnl) }));
  const { rolling_window_sessions: window, risk_free_rate_pct: riskFree } = metrics.method;
  const hasSharpe = daily.some((d) => d.rollingSharpe !== null);

  return (
    <div className="space-y-4">
      <ChartToggleTabs value={tab} onChange={setTab} />

      {tab === 'equity' && (
        <LineChartCard
          title="Equity Curve"
          subtitle="Equity at each session close, after costs · INR"
          data={daily}
          xKey="date"
          series={[
            { dataKey: 'equity', name: strategy, ...STRATEGY },
            { dataKey: 'benchmarkEquity', ...BENCHMARK },
          ]}
          yFormatter={(v) => `₹${format.count(Math.round(v))}`}
          tooltipFormatter={format.money}
        />
      )}
      {tab === 'comparison' && (
        <LineChartCard
          title="Strategy vs Buy-and-Hold"
          subtitle="Cumulative return · same instrument, period, capital and costs"
          data={daily}
          xKey="date"
          series={[
            { dataKey: 'returnPct', name: strategy, ...STRATEGY },
            { dataKey: 'benchmarkReturnPct', ...BENCHMARK },
          ]}
          yFormatter={(v) => `${v}%`}
          tooltipFormatter={format.signedPercent}
        />
      )}
      {tab === 'sharpe' &&
        (hasSharpe ? (
          <LineChartCard
            title="Rolling Sharpe Ratio"
            subtitle={`${window}-session rolling window · annualised · risk-free rate ${riskFree}%`}
            data={daily}
            xKey="date"
            series={[{ dataKey: 'rollingSharpe', name: 'Rolling Sharpe', ...STRATEGY }]}
            yFormatter={format.ratio}
          />
        ) : (
          <p className="rounded-[10px] border border-[#E4E4E7] bg-white p-5 text-[12.5px] text-[#71717A]">
            The rolling Sharpe ratio is unavailable: it needs at least {window} sessions of varying returns.
          </p>
        ))}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <AreaDrawdownChart
          subtitle="Decline from the previous peak at session closes · %"
          data={daily}
          xKey="date"
          series={[
            { dataKey: 'drawdownPct', name: strategy, color: '#DC2626' },
            { dataKey: 'benchmarkDrawdownPct', name: 'Buy-and-hold', color: '#9CA3AF', dashed: true },
          ]}
        />
        <PnlBarChart
          title="Trading P&L"
          subtitle="Net result by month of exit · INR"
          headerRight={
            <span className={cn('text-[12px] font-semibold tabular-nums', TONE_CLASS[tone(metrics.trades.net_pnl)])}>
              Net {format.signedMoney(metrics.trades.net_pnl)}
            </span>
          }
          data={monthly}
          xKey="month"
          valueKey="pnl"
        />
      </div>
    </div>
  );
}
