import { OrderStatusBadge } from '@/components/shared/StatusBadge';
import { errorText } from '@/lib/api';
import { dateTime, label, useFormat } from '@/hooks/useFormat';
import { useOrder } from '@/hooks/useTrading';

/** One order as the backend reports it, re-read while it is shown: status, risk decision, fills and charges. */
export function OrderDetails({ orderId }: { orderId: string }) {
  const format = useFormat();
  const { data: order, isError, error } = useOrder(orderId);

  if (isError) return <p className="text-[12px] text-[#DC2626]">{errorText(error)}</p>;
  if (!order) return <p className="text-[12px] text-[#71717A]">Loading order…</p>;
  const reasons = [...(order.risk_decision?.reasons ?? [])];
  for (const reason of [order.reject_reason, order.cancel_reason]) {
    if (reason && !reasons.includes(reason)) reasons.push(reason);
  }

  return (
    <div className="space-y-2 text-[12px] text-[#52525B]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="break-all font-mono text-[11px]">{order.id}</span>
        <OrderStatusBadge status={order.status} />
      </div>
      <p className="tabular-nums">
        {label(order.side)} {format.count(order.requested_quantity)} · {label(order.order_type)}
        {order.limit_price && ` at ${format.price(order.limit_price)}`} · filled {format.count(order.filled_quantity)} of{' '}
        {format.count(order.quantity)}
        {order.avg_fill_price && ` at ${format.price(order.avg_fill_price)}`}
      </p>
      {order.status === 'PENDING' && (
        <p>Not executed yet. It fills when an eligible market price is archived, or expires at the end of the session.</p>
      )}
      {order.risk_decision && <p>Risk engine: {label(order.risk_decision.outcome)}</p>}
      {reasons.length > 0 && (
        <ul className="list-disc space-y-0.5 pl-4 text-[#B45309]">
          {reasons.map((r) => (
            <li key={r}>{r}</li>
          ))}
        </ul>
      )}
      {order.fills.map((f) => (
        <p key={f.id} className="tabular-nums">
          Fill: {format.count(f.quantity)} at {format.price(f.price)} · charges {format.money(f.fee)} ·{' '}
          {dateTime(f.price_as_of)}
        </p>
      ))}
    </div>
  );
}
