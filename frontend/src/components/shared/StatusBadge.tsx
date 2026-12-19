import { ArrowDownRight, ArrowUpRight } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { label } from '@/hooks/useFormat';
import type { OrderSide, Trade, Utilisation } from '@/types/api';

export function SideBadge({ side }: { side: OrderSide }) {
  const Icon = side === 'BUY' ? ArrowUpRight : ArrowDownRight;
  return (
    <Badge variant={side === 'BUY' ? 'positive' : 'negative'} className="gap-1 font-medium">
      <Icon className="h-3 w-3" />
      {label(side)}
    </Badge>
  );
}

const ORDER_VARIANT: Record<string, 'positive' | 'negative' | 'warning' | 'slate'> = {
  FILLED: 'positive',
  REJECTED: 'negative',
  PENDING: 'warning',
  PARTIALLY_FILLED: 'warning',
};

export function OrderStatusBadge({ status }: { status: string }) {
  return <Badge variant={ORDER_VARIANT[status] ?? 'default'}>{label(status)}</Badge>;
}

export function TradeStatusBadge({ trade }: { trade: Trade }) {
  if (trade.status === 'OPEN') return <Badge variant="slate">Open</Badge>;
  if (trade.exit_reason === 'STOP_LOSS') return <Badge variant="negative">Stopped</Badge>;
  return <Badge variant="default">Closed</Badge>;
}

export function LimitStatusBadge({ status }: { status: Utilisation['status'] }) {
  if (status === 'BREACHED') return <Badge variant="negative">Limit breached</Badge>;
  if (status === 'APPROACHING') return <Badge variant="warning">Approaching limit</Badge>;
  if (status === 'UNKNOWN') return <Badge variant="default">Unavailable</Badge>;
  return <Badge variant="positive">Within limit</Badge>;
}
