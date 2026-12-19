import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Card } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import { TONE_CLASS, num, tone, useFormat } from '@/hooks/useFormat';
import type { Holding } from '@/types/api';

/** Unrealised return of each holding that has a price. */
export function HoldingPerformanceChart({ holdings }: { holdings: Holding[] }) {
  const format = useFormat();
  const rows = holdings.map((h) => ({ ...h, returnPct: num(h.unrealized_pct) }));
  return (
    <Card className="p-5">
      <div className="mb-3">
        <h3 className="text-[15px] font-semibold text-[#18181B]">Holding performance</h3>
        <p className="mt-0.5 text-[11.5px] text-[#71717A]">
          Unrealised return by individual stock
        </p>
      </div>

      <div className="flex items-stretch gap-3">
        <div className="h-[220px] flex-1 min-w-0">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={rows}
              layout="vertical"
              margin={{ top: 6, right: 10, left: 6, bottom: 4 }}
            >
              <CartesianGrid horizontal={false} stroke="#F4F4F5" />
              <XAxis
                type="number"
                tickFormatter={(v: number) => (v > 0 ? `+${v}%` : `${v}%`)}
                axisLine={false}
                tickLine={false}
                tick={{ fontSize: 11, fill: '#71717A' }}
              />
              <YAxis
                type="category"
                dataKey="symbol"
                axisLine={false}
                tickLine={false}
                width={82}
                tick={{ fontSize: 11.5, fontWeight: 500, fill: '#18181B' }}
              />
              <ReferenceLine x={0} stroke="#D4D4D8" />
              <Tooltip
                cursor={{ fill: 'rgba(244,244,245,0.6)' }}
                contentStyle={{
                  backgroundColor: '#FFFFFF',
                  border: '1px solid #E4E4E7',
                  borderRadius: '8px',
                  fontSize: '12px',
                }}
                formatter={(value: number) => [format.signedPercent(value), 'Return']}
              />
              <Bar dataKey="returnPct" barSize={16} radius={[3, 3, 3, 3]}>
                {rows.map((item) => (
                  <Cell
                    key={item.position_id}
                    fill={(item.returnPct ?? 0) >= 0 ? '#16A34A' : '#DC2626'}
                  />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>

        {/* Right-aligned return and P&L readout */}
        <div className="flex w-[92px] shrink-0 flex-col justify-between py-2.5 pb-7 text-right tabular-nums">
          {holdings.map((item) => (
            <div key={item.position_id} className="leading-tight">
              <p className={cn('text-[11.5px] font-semibold', TONE_CLASS[tone(item.unrealized_pnl)])}>
                {format.signedPercent(item.unrealized_pct)}
              </p>
              <p className="text-[10px] text-[#71717A]">{format.signedMoney(item.unrealized_pnl)}</p>
            </div>
          ))}
        </div>
      </div>
    </Card>
  );
}
