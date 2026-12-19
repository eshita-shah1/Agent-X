import { useState } from 'react';
import { Check, SlidersHorizontal, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { errorText } from '@/lib/api';
import { useFormat } from '@/hooks/useFormat';
import { useSaveLimits } from '@/hooks/useTrading';
import { useAppStore } from '@/store/useAppStore';
import type { RiskLimits } from '@/types/api';

const PCT_LIMITS = [
  ['max_risk_per_trade_pct', 'Risk per trade', 'Most an entry may lose at its stop-loss, % of equity'],
  ['max_position_allocation_pct', 'Maximum position allocation', 'Largest single position, % of equity'],
  ['max_portfolio_exposure_pct', 'Maximum portfolio exposure', 'All positions together, % of equity'],
  ['max_daily_loss_pct', 'Daily loss limit', 'Blocks new entries for the day, % of the day’s starting equity'],
  ['max_drawdown_pct', 'Maximum drawdown', 'Blocks new entries, % below the peak equity'],
] as const;
type PctLimit = (typeof PCT_LIMITS)[number][0];
type Draft = Record<PctLimit | 'max_position_quantity', string> & { resize_allowed: boolean };

// Empty until the user decides: the app proposes no risk limits of its own.
const draftOf = (limits: RiskLimits | null): Draft => ({
  max_risk_per_trade_pct: limits?.max_risk_per_trade_pct ?? '',
  max_position_allocation_pct: limits?.max_position_allocation_pct ?? '',
  max_portfolio_exposure_pct: limits?.max_portfolio_exposure_pct ?? '',
  max_daily_loss_pct: limits?.max_daily_loss_pct ?? '',
  max_drawdown_pct: limits?.max_drawdown_pct ?? '',
  max_position_quantity: limits?.max_position_quantity?.toString() ?? '',
  resize_allowed: limits?.resize_allowed ?? false,
});

/** The limits stored by the backend. It validates every change and applies it to the next risk decision. */
export function RiskLimitsCard({ limits }: { limits: RiskLimits | null }) {
  const format = useFormat();
  const pushToast = useAppStore((s) => s.pushToast);
  const save = useSaveLimits();
  const [draft, setDraft] = useState<Draft | null>(null);

  const close = () => {
    setDraft(null);
    save.reset();
  };
  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!draft) return;
    save.mutate(
      { ...draft, max_position_quantity: draft.max_position_quantity ? Number(draft.max_position_quantity) : null },
      {
        onSuccess: () => {
          pushToast({ title: 'Risk limits saved', description: 'They apply to every new order.', variant: 'success' });
          close();
        },
      }
    );
  };

  return (
    <Card className="p-5">
      <form onSubmit={submit}>
        <div className="mb-4 flex items-center justify-between gap-2">
          <h3 className="text-[15px] font-semibold text-[#18181B]">Risk Limits &amp; Controls</h3>
          {draft ? (
            <div className="flex items-center gap-1.5">
              <Button type="button" variant="outline" size="sm" onClick={close} className="h-7 px-2 text-xs">
                <X className="h-3 w-3" />
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={save.isPending} className="h-7 px-2.5 text-xs">
                <Check className="h-3 w-3" />
                {save.isPending ? 'Saving…' : 'Save'}
              </Button>
            </div>
          ) : (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setDraft(draftOf(limits))}
              className="h-7 gap-1.5 px-2.5 text-xs"
            >
              <SlidersHorizontal className="h-3 w-3 text-[#71717A]" />
              {limits ? 'Edit Limits' : 'Set Limits'}
            </Button>
          )}
        </div>

        {!limits && !draft && (
          <p className="mb-3 text-[12px] text-[#B45309]">
            No limits are set. The risk engine rejects every entry until you set them.
          </p>
        )}
        {save.isError && (
          <p role="alert" className="mb-3 text-[12px] text-[#DC2626]">
            {errorText(save.error)}
          </p>
        )}

        <div className="space-y-3">
          {PCT_LIMITS.map(([key, name, help]) => (
            <div key={key} className="flex items-center justify-between gap-3">
              <div>
                <Label htmlFor={key}>{name}</Label>
                <p className="text-[11px] text-[#71717A]">{help}</p>
              </div>
              {draft ? (
                <Input id={key} type="number" step="any" required className="w-24 text-right" value={draft[key]}
                       onChange={(e) => setDraft({ ...draft, [key]: e.target.value })} />
              ) : (
                <span className="text-[12.5px] font-semibold text-[#18181B] tabular-nums">
                  {format.percent(limits?.[key])}
                </span>
              )}
            </div>
          ))}
          <div className="flex items-center justify-between gap-3">
            <div>
              <Label htmlFor="max_position_quantity">Maximum shares per position</Label>
              <p className="text-[11px] text-[#71717A]">Leave empty for no share limit</p>
            </div>
            {draft ? (
              <Input id="max_position_quantity" type="number" step="1" className="w-24 text-right"
                     value={draft.max_position_quantity}
                     onChange={(e) => setDraft({ ...draft, max_position_quantity: e.target.value })} />
            ) : (
              <span className="text-[12.5px] font-semibold text-[#18181B] tabular-nums">
                {limits ? (limits.max_position_quantity === null ? 'No limit' : format.count(limits.max_position_quantity)) : '—'}
              </span>
            )}
          </div>
          <div className="flex items-center justify-between gap-3">
            <div>
              <Label htmlFor="resize_allowed">Reduce oversized orders</Label>
              <p className="text-[11px] text-[#71717A]">Off: an order above a limit is rejected instead.</p>
            </div>
            {draft ? (
              <Switch id="resize_allowed" checked={draft.resize_allowed}
                      onCheckedChange={(v) => setDraft({ ...draft, resize_allowed: v })} />
            ) : (
              <span className="text-[12.5px] font-semibold text-[#18181B]">
                {limits ? (limits.resize_allowed ? 'On' : 'Off') : '—'}
              </span>
            )}
          </div>
        </div>
      </form>
    </Card>
  );
}
