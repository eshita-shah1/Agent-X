import { useEffect, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Info } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ConfirmDialog } from '@/components/shared/ConfirmDialog';
import { OrderDetails } from '@/components/trading/OrderDetails';
import { errorText } from '@/lib/api';
import { newClientOrderId } from '@/lib/orders';
import { cn } from '@/lib/utils';
import { label, useFormat } from '@/hooks/useFormat';
import { usePlaceOrder } from '@/hooks/usePlaceOrder';
import { usePreferences } from '@/hooks/useSession';
import { useExchangeStatus, useOrderPreview } from '@/hooks/useTrading';
import type { OrderRequest, Preferences, Quote } from '@/types/api';

// The form checks only that the fields are well formed. Price rules, sizing, charges, cash and risk limits are the
// backend's: the estimate below the form is the answer of POST /orders/preview, which runs the real order path.

const price = z.string().trim().regex(/^\d+(\.\d+)?$/, 'Enter a price');
const schema = z
  .object({
    side: z.enum(['BUY', 'SELL']),
    orderType: z.enum(['MARKET', 'LIMIT']),
    quantity: z.string().trim().regex(/^[1-9]\d*$/, 'Enter a whole number of shares'),
    limitPrice: price.or(z.literal('')),
    stopLoss: price.or(z.literal('')),
    target: price.or(z.literal('')),
  })
  .superRefine((v, ctx) => {
    if (v.orderType === 'LIMIT' && !v.limitPrice) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['limitPrice'], message: 'A limit order needs a limit price' });
    }
    if (v.side === 'BUY' && !v.stopLoss) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['stopLoss'],
        message: 'A buy order needs a stop-loss: it decides how much is at risk',
      });
    }
  });
type FormValues = z.infer<typeof schema>;

function toRequest(v: FormValues, instrumentId: number, clientOrderId: string): OrderRequest {
  const buy = v.side === 'BUY';
  return {
    client_order_id: clientOrderId,
    instrument_id: instrumentId,
    side: v.side,
    order_type: v.orderType,
    quantity: Number(v.quantity),
    limit_price: v.orderType === 'LIMIT' ? v.limitPrice : null,
    stop_loss_price: buy && v.stopLoss ? v.stopLoss : null,
    take_profit_price: buy && v.target ? v.target : null,
  };
}

const FIELDS = ['limitPrice', 'stopLoss', 'target'] as const;
const FIELD_LABEL = { limitPrice: 'Limit price (₹)', stopLoss: 'Stop loss (₹)', target: 'Target (₹, optional)' };

export function OrderTicket({ quote }: { quote: Quote }) {
  const preferences = usePreferences();
  if (preferences.isLoading) return <Card className="p-5 text-[12px] text-[#71717A]">Loading order ticket…</Card>;
  // Remounted per instrument: prices typed for one share must never be sent for another.
  return <Ticket key={quote.instrument_id} quote={quote} preferences={preferences.data} />;
}

function Ticket({ quote, preferences }: { quote: Quote; preferences: Preferences | undefined }) {
  const format = useFormat();
  const exchange = useExchangeStatus();
  const order = usePlaceOrder();
  const [pending, setPending] = useState<FormValues | null>(null);
  const [lastOrderId, setLastOrderId] = useState<string | null>(null);

  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      side: 'BUY',
      orderType: preferences?.default_order_type ?? 'MARKET',
      quantity: preferences?.default_order_quantity?.toString() ?? '',
      limitPrice: '',
      stopLoss: '',
      target: '',
    },
  });
  const values = form.watch();
  const { side, orderType } = values;
  const errors = form.formState.errors;

  // The backend estimates the order once the user stops typing.
  const serialized = JSON.stringify(values);
  const [settled, setSettled] = useState(serialized);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(serialized), 400);
    return () => clearTimeout(timer);
  }, [serialized]);
  const parsed = schema.safeParse(JSON.parse(settled));
  const preview = useOrderPreview(parsed.success ? toRequest(parsed.data, quote.instrument_id, 'preview') : null);
  const estimate = preview.isError ? undefined : preview.data;

  // Re-sending an order whose answer was lost re-uses its key, so it cannot be booked twice.
  const attempt = useRef({ order: '', id: '' });
  const send = async (v: FormValues) => {
    const content = JSON.stringify(v);
    if (attempt.current.order !== content) attempt.current = { order: content, id: newClientOrderId() };
    const result = await order.place(toRequest(v, quote.instrument_id, attempt.current.id));
    if (result) {
      attempt.current = { order: '', id: '' };
      setLastOrderId(result.order.id);
    }
  };
  const onSubmit = (v: FormValues) => (preferences?.confirm_orders === false ? send(v) : setPending(v));

  const visible = FIELDS.filter((f) => (f === 'limitPrice' ? orderType === 'LIMIT' : side === 'BUY'));
  const lines: [string, string][] = estimate
    ? [
        ['Last price', format.price(estimate.reference_price)],
        ['Estimated price', format.price(estimate.estimated_price)],
        ['Order value', format.money(estimate.estimated_value)],
        ...Object.entries(estimate.estimated_charges).map(([k, v]): [string, string] => [label(k), format.money(v)]),
        ['Total charges', format.money(estimate.estimated_total_charges)],
        ...(side === 'BUY'
          ? ([
              ['Cash required', format.money(estimate.required_cash)],
              ['Loss if stopped', format.money(estimate.risk_amount)],
              ['Largest quantity allowed', format.count(estimate.max_quantity)],
            ] as [string, string][])
          : []),
        ['Available cash', format.money(estimate.available_cash)],
      ]
    : [];

  return (
    <Card className="p-5">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-[15px] font-semibold text-[#18181B]">Order Ticket</h3>
          <p className="mt-0.5 text-[11.5px] text-[#71717A]">Paper execution · {quote.symbol}</p>
        </div>
        <span className="rounded-md bg-[#F4F4F5] px-2 py-0.5 text-[11px] font-medium text-[#52525B]">Virtual INR</span>
      </div>

      {exchange.data && !exchange.data.execution_enabled && (
        <div className="mt-3 rounded-lg border border-amber-200 bg-[#FFFBEB] px-3 py-2 text-[11.5px] text-[#B45309]">
          Simulated execution is switched off on the backend.
          {exchange.data.blocking_reasons.map((r) => (
            <span key={r} className="block">
              {r}
            </span>
          ))}
        </div>
      )}

      <form onSubmit={form.handleSubmit(onSubmit)} className="mt-4 space-y-4">
        <div className="grid grid-cols-2 gap-1.5 rounded-lg border border-[#E4E4E7] bg-[#F9FAFB] p-1">
          {(['BUY', 'SELL'] as const).map((dir) => (
            <button
              key={dir}
              type="button"
              aria-pressed={side === dir}
              onClick={() => form.setValue('side', dir)}
              className={cn(
                'rounded-md py-1.5 text-[13px] font-semibold transition-all',
                side !== dir
                  ? 'text-[#52525B] hover:text-[#18181B]'
                  : dir === 'BUY'
                    ? 'bg-[#16A34A] text-white shadow-xs'
                    : 'bg-[#DC2626] text-white shadow-xs'
              )}
            >
              {label(dir)}
            </button>
          ))}
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="order-type">Order type</Label>
          <Select value={orderType} onValueChange={(v) => form.setValue('orderType', v as FormValues['orderType'])}>
            <SelectTrigger id="order-type">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="MARKET">Market</SelectItem>
              <SelectItem value="LIMIT">Limit</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="order-qty">Quantity (shares)</Label>
          <Input id="order-qty" inputMode="numeric" {...form.register('quantity')} />
          {errors.quantity && <p className="text-[11.5px] text-[#DC2626]">{errors.quantity.message}</p>}
        </div>

        <div className="grid grid-cols-2 gap-3">
          {visible.map((name) => (
            <div key={name} className={cn('space-y-1.5', name === 'limitPrice' && 'col-span-2')}>
              <Label htmlFor={`order-${name}`}>{FIELD_LABEL[name]}</Label>
              <Input id={`order-${name}`} inputMode="decimal" {...form.register(name)} />
              {errors[name] && <p className="text-[11px] text-[#DC2626]">{errors[name]?.message}</p>}
            </div>
          ))}
        </div>

        <div className="space-y-2 rounded-lg border border-[#E4E4E7] bg-[#F9FAFB] p-3 text-[12px]" aria-live="polite">
          {lines.map(([name, value]) => (
            <div key={name} className="flex items-center justify-between">
              <span className="text-[#71717A]">{name}</span>
              <span className="font-medium text-[#18181B] tabular-nums">{value}</span>
            </div>
          ))}
          {!estimate && (
            <p className={preview.isError ? 'text-[#DC2626]' : 'text-[#71717A]'}>
              {preview.isError
                ? errorText(preview.error)
                : parsed.success
                  ? 'Checking the order with the risk engine…'
                  : 'Complete the order to see its price, charges and risk check.'}
            </p>
          )}
        </div>

        {estimate && (!estimate.accepted || estimate.outcome === 'RESIZED') && (
          <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-[#FFFBEB] px-3 py-2 text-[11.5px] text-[#B45309]">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <div>
              {estimate.accepted
                ? `The risk engine would reduce this order to ${format.count(estimate.approved_quantity)} shares.`
                : 'This order would be rejected:'}
              {estimate.reasons.map((r) => (
                <span key={r} className="block">
                  {r}
                </span>
              ))}
            </div>
          </div>
        )}

        <div className="flex items-center gap-2 pt-1">
          <Button type="button" variant="outline" onClick={() => form.reset()} className="w-24">
            Reset
          </Button>
          <Button
            type="submit"
            disabled={order.isPending}
            className={cn(
              'flex-1 text-white',
              side === 'BUY' ? 'bg-[#16A34A] hover:bg-[#15803D]' : 'bg-[#DC2626] hover:bg-[#B91C1C]'
            )}
          >
            {order.isPending ? 'Sending…' : `Place ${label(side)} Order`}
          </Button>
        </div>
        {order.isError && (
          <p role="alert" className="text-[12px] text-[#DC2626]">
            {errorText(order.error)}
          </p>
        )}
      </form>

      {lastOrderId && (
        <div className="mt-4 rounded-lg border border-[#E4E4E7] p-3">
          <h4 className="mb-1.5 text-[12.5px] font-semibold text-[#18181B]">Your last order</h4>
          <OrderDetails orderId={lastOrderId} />
        </div>
      )}

      <ConfirmDialog
        open={pending !== null}
        onOpenChange={(open) => !open && setPending(null)}
        title="Send this paper order?"
        description={
          pending
            ? `${label(pending.side)} ${pending.quantity} ${quote.symbol}, ${pending.orderType === 'LIMIT' ? `limit ₹${pending.limitPrice}` : 'at market'}` +
              (pending.side === 'BUY'
                ? `, stop-loss ₹${pending.stopLoss}${pending.target ? `, target ₹${pending.target}` : ''}`
                : '') +
              '. The risk engine makes the final decision when it receives the order.'
            : ''
        }
        confirmLabel="Send order"
        onConfirm={() => {
          if (pending) void send(pending);
        }}
      />
    </Card>
  );
}
