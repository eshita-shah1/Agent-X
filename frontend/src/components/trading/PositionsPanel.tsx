import { useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ConfirmDialog } from '@/components/shared/ConfirmDialog';
import { OrderStatusBadge } from '@/components/shared/StatusBadge';
import { OrderDetails } from '@/components/trading/OrderDetails';
import { errorText } from '@/lib/api';
import { describeOrder } from '@/lib/orders';
import { cn } from '@/lib/utils';
import { TONE_CLASS, dateTime, label, tone, useFormat } from '@/hooks/useFormat';
import { closingOrder, usePlaceOrder } from '@/hooks/usePlaceOrder';
import {
  isOpen,
  useCancelOrder,
  useOrders,
  usePortfolio,
  useProcessOrders,
  useQuotes,
  useSymbols,
} from '@/hooks/useTrading';
import { useAppStore } from '@/store/useAppStore';
import type { Holding } from '@/types/api';

export function PositionsPanel() {
  const format = useFormat();
  const symbolOf = useSymbols();
  const pushToast = useAppStore((s) => s.pushToast);
  const portfolio = usePortfolio();
  const orders = useOrders();
  const marketOpen = useQuotes().data?.market_open ?? false;
  const place = usePlaceOrder();
  const cancel = useCancelOrder();
  const process = useProcessOrders();
  const [closing, setClosing] = useState<Holding | null>(null);
  const [shownOrder, setShownOrder] = useState<string | null>(null);

  const holdings = portfolio.data?.holdings ?? [];
  const list = orders.data ?? [];
  const fail = (title: string) => (e: unknown) =>
    pushToast({ title, description: errorText(e), variant: 'destructive' });

  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
      <Card className="min-w-0 p-5">
        <div className="mb-3 flex items-center justify-between">
          <div>
            <h3 className="text-[15px] font-semibold text-[#18181B]">Open Paper Positions</h3>
            <p className="text-[11.5px] text-[#71717A]">Positions opened by you and by the agent</p>
          </div>
          <span className="rounded-md bg-[#F1F5F9] px-2 py-0.5 text-[11px] font-medium text-[#475569]">
            {portfolio.data ? holdings.length : '—'} Open
          </span>
        </div>

        <div className="overflow-hidden rounded-lg border border-[#E4E4E7]">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Symbol</TableHead>
                <TableHead className="text-right">Qty</TableHead>
                <TableHead className="text-right">Entry</TableHead>
                <TableHead className="text-right">Last</TableHead>
                <TableHead className="text-right">Stop</TableHead>
                <TableHead className="text-right">Target</TableHead>
                <TableHead className="text-right">Unrealized P&amp;L</TableHead>
                <TableHead className="text-right">Action</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {holdings.length === 0 && (
                <TableRow>
                  <TableCell colSpan={8} className="py-8 text-center text-xs text-[#71717A]">
                    {portfolio.isError
                      ? errorText(portfolio.error)
                      : portfolio.isLoading
                        ? 'Loading positions…'
                        : 'No open paper positions.'}
                  </TableCell>
                </TableRow>
              )}
              {holdings.map((h) => (
                <TableRow key={h.position_id}>
                  <TableCell className="font-semibold">{h.symbol}</TableCell>
                  <TableCell className="text-right tabular-nums">{format.count(h.quantity)}</TableCell>
                  <TableCell className="text-right tabular-nums">{format.price(h.avg_entry_price)}</TableCell>
                  <TableCell className="text-right tabular-nums" title={h.mark_note ?? dateTime(h.mark_as_of)}>
                    {format.price(h.mark_price)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{format.price(h.stop_loss_price)}</TableCell>
                  <TableCell className="text-right tabular-nums">{format.price(h.take_profit_price)}</TableCell>
                  <TableCell className={cn('text-right font-medium tabular-nums', TONE_CLASS[tone(h.unrealized_pnl)])}>
                    {format.signedMoney(h.unrealized_pnl)}
                  </TableCell>
                  <TableCell className="text-right">
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={place.isPending}
                      onClick={() => setClosing(h)}
                      className="h-7 px-2.5 text-[11.5px]"
                    >
                      Close
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </Card>

      <Card className="min-w-0 p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-[15px] font-semibold text-[#18181B]">Orders</h3>
            <p className="text-[11.5px] text-[#71717A]">The latest 100 orders of your account</p>
          </div>
          <Button
            variant="outline"
            size="sm"
            disabled={process.isPending}
            title="Ask the backend to evaluate open orders, stops and targets now"
            onClick={() =>
              process.mutate(marketOpen && holdings.length > 0, {
                onSuccess: ({ changed, exits }) =>
                  pushToast({
                    title: 'Orders checked',
                    description: `Orders updated: ${changed.length}. Stop or target exits sent: ${exits.length}.`,
                  }),
                onError: fail('Orders could not be checked'),
              })
            }
          >
            <RefreshCw className={cn('h-3.5 w-3.5', process.isPending && 'animate-spin')} />
            Check for fills
          </Button>
        </div>

        <div className="max-h-[420px] overflow-auto rounded-lg border border-[#E4E4E7]">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Order</TableHead>
                <TableHead>Type</TableHead>
                <TableHead>Source</TableHead>
                <TableHead className="text-right">Filled</TableHead>
                <TableHead className="text-right">Avg. fill</TableHead>
                <TableHead>Placed (IST)</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Action</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {list.length === 0 && (
                <TableRow>
                  <TableCell colSpan={8} className="py-8 text-center text-xs text-[#71717A]">
                    {orders.isError
                      ? errorText(orders.error)
                      : orders.isLoading
                        ? 'Loading orders…'
                        : 'No orders placed yet.'}
                  </TableCell>
                </TableRow>
              )}
              {list.map((o) => (
                <TableRow key={o.id}>
                  <TableCell>
                    <button
                      type="button"
                      onClick={() => setShownOrder(o.id)}
                      className="text-left font-semibold text-[#18181B] hover:underline"
                    >
                      {label(o.side)} {symbolOf(o.instrument_id)}
                      <span className="block font-mono text-[10.5px] font-normal text-[#71717A]">{o.id.slice(0, 8)}</span>
                    </button>
                  </TableCell>
                  <TableCell className="text-[#52525B]">
                    {label(o.order_type)}
                    {o.limit_price && ` ${format.price(o.limit_price)}`}
                  </TableCell>
                  <TableCell className="text-[#52525B]">{label(o.source)}</TableCell>
                  <TableCell className="text-right tabular-nums">
                    {format.count(o.filled_quantity)} / {format.count(o.quantity)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{format.price(o.avg_fill_price)}</TableCell>
                  <TableCell className="whitespace-nowrap text-[#71717A]">{dateTime(o.accepted_at)}</TableCell>
                  <TableCell title={o.reject_reason ?? o.cancel_reason ?? undefined}>
                    <OrderStatusBadge status={o.status} />
                  </TableCell>
                  <TableCell className="text-right">
                    {isOpen(o.status) && (
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-7 px-2.5 text-[11.5px]"
                        disabled={cancel.isPending}
                        onClick={() =>
                          cancel.mutate(o.id, {
                            onSuccess: (updated) => pushToast(describeOrder(updated, symbolOf(updated.instrument_id))),
                            onError: fail('Order not cancelled'),
                          })
                        }
                      >
                        Cancel
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </Card>

      <ConfirmDialog
        open={closing !== null}
        onOpenChange={(open) => !open && setClosing(null)}
        title={`Sell ${closing?.quantity ?? ''} ${closing?.symbol ?? ''} at market?`}
        description="This sends a market sell order for the whole position. It fills at the next eligible market price, which can differ from the last price shown."
        confirmLabel="Send sell order"
        onConfirm={() => {
          if (closing) void place.place(closingOrder(closing));
        }}
      />

      <Dialog open={shownOrder !== null} onOpenChange={(open) => !open && setShownOrder(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Order details</DialogTitle>
            <DialogDescription>As recorded by the backend.</DialogDescription>
          </DialogHeader>
          {shownOrder && <OrderDetails orderId={shownOrder} />}
        </DialogContent>
      </Dialog>
    </div>
  );
}
