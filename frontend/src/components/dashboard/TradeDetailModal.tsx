import { useNavigate } from 'react-router-dom';
import { ArrowUpRight } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { TradeStatusBadge } from '@/components/shared/StatusBadge';
import { errorText } from '@/lib/api';
import { cn } from '@/lib/utils';
import { TONE_CLASS, dateTime, label, tone, useFormat } from '@/hooks/useFormat';
import { closingOrder, usePlaceOrder } from '@/hooks/usePlaceOrder';
import { useTrade } from '@/hooks/useTrading';
import type { Trade } from '@/types/api';

interface TradeDetailModalProps {
  trade: Trade | null;
  onClose: () => void;
}

export function TradeDetailModal({ trade: selected, onClose }: TradeDetailModalProps) {
  const navigate = useNavigate();
  const format = useFormat();
  const detail = useTrade(selected?.id ?? null);
  const order = usePlaceOrder();

  const trade = detail.data?.trade ?? selected;
  if (!trade) return null;
  const open = trade.status === 'OPEN';
  const pnl = open ? trade.unrealized_pnl : trade.net_pnl;

  const facts: [string, string, string?][] = [
    ['Entry price', format.price(trade.entry_price)],
    ['Exit price', open ? 'Active position' : format.price(trade.exit_price)],
    ['Quantity', format.count(trade.quantity)],
    [open ? 'Unrealized P&L' : 'Net P&L', format.signedMoney(pnl), TONE_CLASS[tone(pnl)]],
    ['Stop loss', format.price(trade.stop_loss_price)],
    ['Target', format.price(trade.take_profit_price)],
    ['Charges', format.money(trade.fees)],
    ['Return', format.signedPercent(trade.return_pct)],
    ['Risk at entry', format.money(trade.risk_amount)],
    ['Result in R', format.ratio(trade.r_multiple)],
    [open ? 'Last price' : 'Closed', open ? format.price(trade.mark_price) : dateTime(trade.closed_at)],
    ['Exit reason', label(trade.exit_reason)],
  ];

  return (
    <Dialog open onOpenChange={(isOpen) => !isOpen && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <div className="flex flex-wrap items-center gap-2">
            <DialogTitle className="text-lg">
              {trade.symbol} · Trade {trade.id}
            </DialogTitle>
            <TradeStatusBadge trade={trade} />
          </div>
          <DialogDescription>
            {label(trade.source)}
            {trade.strategy_id && ` · ${trade.strategy_id}`} · opened {dateTime(trade.opened_at)} IST
          </DialogDescription>
        </DialogHeader>

        <div className="grid grid-cols-2 gap-3 rounded-lg border border-[#E4E4E7] bg-[#F9FAFB] p-3.5 text-[12.5px]">
          {facts.map(([name, value, toneClass]) => (
            <div key={name}>
              <p className="text-[11px] text-[#71717A]">{name}</p>
              <p className={cn('mt-0.5 font-semibold text-[#18181B] tabular-nums', toneClass)}>{value}</p>
            </div>
          ))}
        </div>

        <div>
          <h3 className="text-[12.5px] font-semibold text-[#18181B]">Simulated fills</h3>
          {detail.isLoading && <p className="mt-1 text-[12px] text-[#71717A]">Loading fills…</p>}
          {detail.isError && <p className="mt-1 text-[12px] text-[#DC2626]">{errorText(detail.error)}</p>}
          <ul className="mt-1 divide-y divide-[#F4F4F5] text-[12px] text-[#52525B] tabular-nums">
            {detail.data?.fills.map((f) => (
              <li key={f.id} className="flex flex-wrap justify-between gap-2 py-1.5">
                <span>
                  {label(f.side)} {format.count(f.quantity)} at {format.price(f.price)}
                </span>
                <span>
                  charges {format.money(f.fee)} · {dateTime(f.price_as_of)}
                </span>
              </li>
            ))}
          </ul>
        </div>

        <DialogFooter className="flex-wrap">
          {open && (
            <Button
              variant="dangerOutline"
              disabled={order.isPending}
              onClick={async () => {
                if (await order.place(closingOrder(trade))) onClose();
              }}
            >
              Sell at Market
            </Button>
          )}
          <Button
            variant="outline"
            onClick={() => {
              onClose();
              navigate(`/journal?instrument_id=${trade.instrument_id}`);
            }}
          >
            Open Journal
            <ArrowUpRight className="h-3.5 w-3.5" />
          </Button>
          <Button onClick={onClose}>Done</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
