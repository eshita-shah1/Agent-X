import {
  CartesianGrid,
  ComposedChart,
  ResponsiveContainer,
  Scatter,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Card } from '@/components/ui/card';
import { TONE_CLASS, num, tone, useFormat } from '@/hooks/useFormat';
import type { Trade } from '@/types/api';

/** Planned risk against realized result, for the closed trades whose risk decision is on record. */
export function RiskScatterChart({ trades }: { trades: Trade[] }) {
  const format = useFormat();
  const points = trades
    .map((t) => ({ trade: t, risk: num(t.risk_pct), result: num(t.r_multiple) }))
    .filter((p) => p.risk !== null && p.result !== null);
  const wins = points.filter((p) => p.trade.outcome === 'WIN');
  const losses = points.filter((p) => p.trade.outcome === 'LOSS');

  return (
    <Card className="p-5">
      <div className="mb-2 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-[15px] font-semibold text-[#18181B]">
            Risk vs Reward Scatter Plot
          </h3>
          <p className="mt-0.5 text-[11.5px] text-[#71717A]">
            Planned risk and realised result of each closed trade
          </p>
        </div>

        <div className="flex items-center gap-4 text-[11.5px] text-[#52525B]">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-[#16A34A]" />
            Winning Trade
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-[#DC2626]" />
            Losing Trade
          </span>
        </div>
      </div>

      <p className="mb-1 text-[10.5px] text-[#71717A]">Result (multiple of the planned risk)</p>

      <div className="h-[225px] w-full">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart margin={{ top: 8, right: 16, left: -8, bottom: 14 }}>
            <CartesianGrid stroke="#F4F4F5" />
            <XAxis
              type="number"
              dataKey="risk"
              tickFormatter={(v: number) => `${v.toFixed(2)}%`}
              axisLine={{ stroke: '#E4E4E7' }}
              tickLine={false}
              tick={{ fontSize: 10.5, fill: '#71717A' }}
              label={{
                value: 'Risk per trade (% of equity)',
                position: 'bottom',
                offset: 0,
                style: { fontSize: 10.5, fill: '#71717A' },
              }}
            />
            <YAxis
              type="number"
              dataKey="result"
              tickFormatter={(v: number) => `${v}R`}
              axisLine={false}
              tickLine={false}
              tick={{ fontSize: 10.5, fill: '#71717A' }}
            />
            <Tooltip
              cursor={{ strokeDasharray: '3 3', stroke: '#CBD5E1' }}
              content={({ active, payload }) => {
                if (!active || !payload || payload.length === 0) return null;
                const trade = (payload[0]?.payload as { trade?: Trade } | undefined)?.trade;
                if (!trade) return null;
                return (
                  <div className="rounded-lg border border-[#E4E4E7] bg-white px-3 py-2 text-xs shadow-md">
                    <p className="font-semibold text-[#18181B]">
                      {trade.symbol} · trade {trade.id}
                    </p>
                    <p className="mt-1 text-[#71717A]">
                      Risk {format.percent(trade.risk_pct)} · Result {format.ratio(trade.r_multiple)}R
                    </p>
                    <p className={`mt-0.5 font-medium ${TONE_CLASS[tone(trade.net_pnl)]}`}>
                      P&amp;L: {format.signedMoney(trade.net_pnl)}
                    </p>
                  </div>
                );
              }}
            />
            <Scatter name="Winning Trade" data={wins} fill="#16A34A" />
            <Scatter name="Losing Trade" data={losses} fill="#DC2626" />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </Card>
  );
}
