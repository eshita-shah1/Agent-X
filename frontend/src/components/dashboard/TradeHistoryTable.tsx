import { useState } from 'react';
import { Calendar, ChevronDown, ChevronLeft, ChevronRight, Eye } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { TradeStatusBadge } from '@/components/shared/StatusBadge';
import { errorText } from '@/lib/api';
import { cn } from '@/lib/utils';
import { TONE_CLASS, dateTime, istDate, label, tone, useFormat } from '@/hooks/useFormat';
import { useTrades } from '@/hooks/useTrading';
import type { Trade } from '@/types/api';

type DateFilter = 'today' | 'week' | 'month' | 'all';

const DATE_FILTERS: Record<DateFilter, { text: string; from: () => string | undefined }> = {
  today: { text: 'Today', from: () => istDate() },
  week: { text: 'Last 7 days', from: () => istDate(-6) },
  month: { text: 'This month', from: () => `${istDate().slice(0, 7)}-01` },
  all: { text: 'All sessions', from: () => undefined },
};
const TABS = [
  { status: undefined, text: 'All Trades' },
  { status: 'OPEN', text: 'Open Positions' },
  { status: 'CLOSED', text: 'Closed Positions' },
] as const;

const PAGE_SIZE = 10;

interface TradeHistoryTableProps {
  onSelectTrade: (trade: Trade) => void;
}

/** Round trips built by the backend from the account's booked fills; filtering and paging happen there too. */
export function TradeHistoryTable({ onSelectTrade }: TradeHistoryTableProps) {
  const [status, setStatus] = useState<'OPEN' | 'CLOSED' | undefined>(undefined);
  const [dateFilter, setDateFilter] = useState<DateFilter>('all');
  const [page, setPage] = useState(1);
  const format = useFormat();

  const trades = useTrades({
    status,
    date_from: DATE_FILTERS[dateFilter].from(),
    limit: PAGE_SIZE,
    offset: (page - 1) * PAGE_SIZE,
  });
  const data = trades.data;
  const rows = data?.items ?? [];
  const totalPages = Math.max(1, Math.ceil((data?.count ?? 0) / PAGE_SIZE));
  const counts = { all: data && data.open_count + data.closed_count, OPEN: data?.open_count, CLOSED: data?.closed_count };

  return (
    <Card className="p-5">
      {/* Section Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-[15px] font-semibold text-[#18181B]">
            Agent activity <span className="mx-1.5 font-normal text-[#A1A1AA]">/</span>{' '}
            <span className="font-normal text-[#71717A]">Trade history</span>
          </h2>
          <p className="mt-0.5 text-[11.5px] text-[#71717A]">
            Simulated positions booked by the backend, from the agent and from your own orders.
          </p>
        </div>

      </div>

      {/* Filter Pills + Date Filter */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {TABS.map((tab) => (
            <button
              key={tab.text}
              type="button"
              onClick={() => {
                setStatus(tab.status);
                setPage(1);
              }}
              className={cn(
                'inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-[12px] font-medium transition-colors',
                status === tab.status
                  ? 'border-[#D4D4D8] bg-[#F1F5F9] text-[#18181B]'
                  : 'border-[#E4E4E7] bg-white text-[#52525B] hover:bg-[#F9FAFB]'
              )}
            >
              <span>{tab.text}</span>
              <span className="text-[#71717A] tabular-nums">{counts[tab.status ?? 'all']}</span>
            </button>
          ))}
        </div>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="sm" className="h-8 gap-2 text-[12px]">
              <Calendar className="h-3.5 w-3.5 text-[#71717A]" />
              {DATE_FILTERS[dateFilter].text}
              <ChevronDown className="h-3.5 w-3.5 text-[#71717A]" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {(Object.keys(DATE_FILTERS) as DateFilter[]).map((key) => (
              <DropdownMenuItem
                key={key}
                onClick={() => {
                  setDateFilter(key);
                  setPage(1);
                }}
              >
                {DATE_FILTERS[key].text}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {/* Horizontally scrollable table */}
      <div className="mt-4 overflow-hidden rounded-lg border border-[#E4E4E7]">
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-[#F9FAFB]">
              <TableHead>Trade ID</TableHead>
              <TableHead>Instrument</TableHead>
              <TableHead>Opened by</TableHead>
              <TableHead>Strategy</TableHead>
              <TableHead>Entry (IST)</TableHead>
              <TableHead className="text-right">Entry Price</TableHead>
              <TableHead className="text-right">Quantity</TableHead>
              <TableHead className="text-right">Stop Loss</TableHead>
              <TableHead className="text-right">Target</TableHead>
              <TableHead className="text-right">Exit Price</TableHead>
              <TableHead className="text-right">Net P&amp;L</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Action</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={13} className="py-10 text-center text-xs text-[#71717A]">
                  {trades.isError
                    ? errorText(trades.error)
                    : trades.isLoading
                      ? 'Loading trades…'
                      : 'No trades match the current filter.'}
                </TableCell>
              </TableRow>
            ) : (
              rows.map((trade) => {
                const pnl = trade.status === 'OPEN' ? trade.unrealized_pnl : trade.net_pnl;
                return (
                  <TableRow key={trade.id}>
                    <TableCell className="font-mono text-[12px] text-[#71717A]">{trade.id}</TableCell>
                    <TableCell className="font-semibold text-[#18181B]">{trade.symbol}</TableCell>
                    <TableCell className="text-[#52525B]">{label(trade.source)}</TableCell>
                    <TableCell className="text-[#52525B]">{trade.strategy_id ?? '—'}</TableCell>
                    <TableCell className="whitespace-nowrap text-[#71717A] tabular-nums">
                      {dateTime(trade.opened_at)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{format.price(trade.entry_price)}</TableCell>
                    <TableCell className="text-right tabular-nums">{format.count(trade.quantity)}</TableCell>
                    <TableCell className="text-right text-[#52525B] tabular-nums">
                      {format.price(trade.stop_loss_price)}
                    </TableCell>
                    <TableCell className="text-right text-[#52525B] tabular-nums">
                      {format.price(trade.take_profit_price)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {trade.status === 'OPEN' ? (
                        <span className="font-medium text-[#52647A]">Open</span>
                      ) : (
                        format.price(trade.exit_price)
                      )}
                    </TableCell>
                    <TableCell
                      className={cn('text-right font-medium tabular-nums', TONE_CLASS[tone(pnl)])}
                      title={trade.status === 'OPEN' ? 'Unrealized' : 'Realized, net of charges'}
                    >
                      {format.signedMoney(pnl)}
                    </TableCell>
                    <TableCell>
                      <TradeStatusBadge trade={trade} />
                    </TableCell>
                    <TableCell className="text-right">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => onSelectTrade(trade)}
                        className="h-7 gap-1 px-2 text-[12px] font-medium text-[#52647A] hover:text-[#18181B]"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        View Details
                      </Button>
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </div>

      {/* Pagination Footer */}
      <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-[#71717A]">
        <span>
          Showing {rows.length} of {data?.count ?? 0} trades · P&L of open positions is unrealized
        </span>

        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="rounded-md p-1.5 text-[#71717A] transition-colors hover:bg-[#F4F4F5] disabled:opacity-40"
            aria-label="Previous page"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </button>

          <span className="px-2 tabular-nums">
            Page {page} of {totalPages}
          </span>

          <button
            type="button"
            disabled={page >= totalPages}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            className="rounded-md p-1.5 text-[#71717A] transition-colors hover:bg-[#F4F4F5] disabled:opacity-40"
            aria-label="Next page"
          >
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </Card>
  );
}
