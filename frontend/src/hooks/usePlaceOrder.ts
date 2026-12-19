import { errorText } from '@/lib/api';
import { describeOrder, newClientOrderId } from '@/lib/orders';
import { useSubmitOrder, useSymbols } from '@/hooks/useTrading';
import { useAppStore } from '@/store/useAppStore';
import type { OrderRequest } from '@/types/api';

/** Submits an order and announces exactly what the backend reported about it. */
export function usePlaceOrder() {
  const submit = useSubmitOrder();
  const symbolOf = useSymbols();
  const pushToast = useAppStore((s) => s.pushToast);
  return {
    ...submit,
    place: async (order: OrderRequest) => {
      try {
        const result = await submit.mutateAsync(order);
        pushToast(describeOrder(result.order, symbolOf(result.order.instrument_id)));
        return result;
      } catch (e) {
        pushToast({ title: 'Order not placed', description: errorText(e), variant: 'destructive' });
        return null;
      }
    },
  };
}

/** Closing a long position is an ordinary market SELL through the same order service and risk engine. */
export const closingOrder = (position: { instrument_id: number; quantity: number }): OrderRequest => ({
  client_order_id: newClientOrderId(),
  instrument_id: position.instrument_id,
  side: 'SELL',
  order_type: 'MARKET',
  quantity: position.quantity,
});
