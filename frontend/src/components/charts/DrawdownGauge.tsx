import { Cell, Pie, PieChart, ResponsiveContainer } from 'recharts';
import { Card } from '@/components/ui/card';
import { num, useFormat } from '@/hooks/useFormat';

interface DrawdownGaugeProps {
  drawdownPct: string | null; // decline from the peak, positive
  limitPct: string | null;
  peakEquity: string | null;
  equity: string | null;
}

const GAUGE_SEGMENTS = [
  { name: 'Safe', value: 40, color: '#16A34A' },
  { name: 'Elevated', value: 30, color: '#EAB308' },
  { name: 'Critical', value: 30, color: '#EF4444' },
];

export function DrawdownGauge({ drawdownPct, limitPct, peakEquity, equity }: DrawdownGaugeProps) {
  const format = useFormat();
  const limit = num(limitPct);
  const used = num(drawdownPct);
  // Needle position only: 0% on the left, the user's limit on the right.
  const ratio = limit && used !== null ? Math.min(1, used / limit) : 0;
  const angleDeg = -90 + ratio * 180;
  const rows: [string, string][] = [
    ['Drawdown from the peak', format.percent(drawdownPct)],
    ['Drawdown limit', format.percent(limitPct)],
    ['Peak equity', format.money(peakEquity)],
    ['Current equity', format.money(equity)],
  ];

  return (
    <Card className="p-5">
      <div className="mb-3">
        <h3 className="text-[15px] font-semibold text-[#18181B]">Drawdown</h3>
      </div>

      <div className="grid grid-cols-1 items-center gap-6 sm:grid-cols-2">
        {/* Semi-circular gauge */}
        <div className="flex flex-col items-center">
          <div className="relative h-[130px] w-[220px]">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={GAUGE_SEGMENTS}
                  dataKey="value"
                  cx="50%"
                  cy="88%"
                  startAngle={180}
                  endAngle={0}
                  innerRadius={70}
                  outerRadius={90}
                  paddingAngle={0}
                  stroke="none"
                  isAnimationActive={false}
                >
                  {GAUGE_SEGMENTS.map((seg) => (
                    <Cell key={seg.name} fill={seg.color} />
                  ))}
                </Pie>
              </PieChart>
            </ResponsiveContainer>

            {/* Needle */}
            <div
              className="pointer-events-none absolute left-1/2 bottom-[16px] h-[54px] w-[3px] -translate-x-1/2 origin-bottom rounded-full bg-[#18181B] transition-transform duration-300"
              style={{ transform: `translateX(-50%) rotate(${angleDeg}deg)` }}
            />

            {/* Center readout */}
            <div className="pointer-events-none absolute inset-x-0 bottom-1 text-center">
              <p
                className={
                  ratio >= 1
                    ? 'text-[22px] font-semibold tabular-nums text-[#DC2626]'
                    : ratio >= 0.7
                      ? 'text-[22px] font-semibold tabular-nums text-[#D97706]'
                      : 'text-[22px] font-semibold tabular-nums text-[#16A34A]'
                }
              >
                {format.percent(drawdownPct)}
              </p>
              <p className="text-[11px] text-[#71717A]">Current Drawdown</p>
            </div>
          </div>

          <div className="mt-1 flex w-[184px] justify-between text-[11px] text-[#71717A] tabular-nums">
            <span>0%</span>
            <span>{format.percent(limitPct)}</span>
          </div>
        </div>

        <div className="space-y-2.5 text-[12.5px]">
          {rows.map(([name, value]) => (
            <div key={name} className="flex items-center justify-between">
              <span className="text-[#71717A]">{name}</span>
              <span className="font-semibold text-[#18181B] tabular-nums">{value}</span>
            </div>
          ))}
        </div>
      </div>
    </Card>
  );
}
