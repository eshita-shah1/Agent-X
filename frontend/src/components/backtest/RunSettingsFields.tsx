import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type { RunSettings } from '@/components/backtest/runSettings';
import { useFormat } from '@/hooks/useFormat';
import { useAccount } from '@/hooks/useSession';
import type { CostModel, StrategyCatalogue } from '@/types/api';

const COSTS: [keyof CostModel, string][] = [
  ['fee_per_order', 'Fee per order (₹)'],
  ['fee_bps_per_side', 'Fee per side (bps)'],
  ['sell_side_bps', 'Extra on sells (bps)'],
  ['slippage_bps', 'Slippage (bps)'],
];

interface RunSettingsFieldsProps {
  idPrefix: string;
  value: RunSettings;
  onChange: (value: RunSettings) => void;
  engine: StrategyCatalogue['engine'];
}

export function RunSettingsFields({ idPrefix, value, onChange, engine }: RunSettingsFieldsProps) {
  const account = useAccount().data;
  const format = useFormat();
  const set = (key: 'start' | 'end' | 'capital' | 'warmup') => (e: React.ChangeEvent<HTMLInputElement>) =>
    onChange({ ...value, [key]: e.target.value });

  return (
    <>
      <div className="space-y-1.5">
        <Label htmlFor={`${idPrefix}-start`}>Start date</Label>
        <Input id={`${idPrefix}-start`} type="date" required value={value.start} onChange={set('start')} />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={`${idPrefix}-end`}>End date</Label>
        <Input id={`${idPrefix}-end`} type="date" required value={value.end} onChange={set('end')} />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={`${idPrefix}-capital`}>Capital (₹)</Label>
        <Input id={`${idPrefix}-capital`} type="number" step="0.01" value={value.capital} onChange={set('capital')}
               placeholder={account && `${format.price(account.initial_capital)} (account)`} />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={`${idPrefix}-warmup`}>Lookback (warm-up sessions)</Label>
        <Input id={`${idPrefix}-warmup`} type="number" required min={0} max={engine.max_warmup_sessions}
               value={value.warmup} onChange={set('warmup')} />
      </div>
      {COSTS.map(([key, name]) => (
        <div key={key} className="space-y-1.5">
          <Label htmlFor={`${idPrefix}-${key}`}>{name}</Label>
          <Input id={`${idPrefix}-${key}`} type="number" step="any" min={0} required value={value.costs[key]}
                 onChange={(e) => onChange({ ...value, costs: { ...value.costs, [key]: e.target.value } })} />
        </div>
      ))}
    </>
  );
}
