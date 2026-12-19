import type { ToastMessage } from '@/store/useAppStore';
import type { Order } from '@/types/api';

/** A fresh idempotency key: re-sending the same order with it can never create a second one. */
export function newClientOrderId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return `ui-${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`;
}

/** What the backend reports about an order. An order is called executed only when the backend says FILLED. */
export function describeOrder(order: Order, symbol: string): Omit<ToastMessage, 'id'> {
  const what = `${order.side} ${order.quantity} ${symbol}`;
  const price = order.avg_fill_price ? ` at an average of ₹${Number(order.avg_fill_price).toFixed(2)}` : '';
  switch (order.status) {
    case 'FILLED':
      return { title: `Order filled: ${what}`, description: `Simulated execution${price}.`, variant: 'success' };
    case 'PARTIALLY_FILLED':
      return {
        title: `Order partly filled: ${what}`,
        description: `${order.filled_quantity} of ${order.quantity} filled${price}.`,
        variant: 'success',
      };
    case 'PENDING':
      return {
        title: `Order accepted: ${what}`,
        description: 'Not executed yet. It fills when an eligible market price is archived.',
      };
    case 'REJECTED':
      return {
        title: `Order rejected: ${order.side} ${order.requested_quantity} ${symbol}`,
        description: order.reject_reason ?? undefined,
        variant: 'destructive',
      };
    default:
      return {
        title: `Order ${order.status.toLowerCase()}: ${what}`,
        description: order.cancel_reason ?? undefined,
        variant: 'warning',
      };
  }
}
