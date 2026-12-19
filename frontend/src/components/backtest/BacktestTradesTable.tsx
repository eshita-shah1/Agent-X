import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { errorText } from '@/lib/api';
import { cn } from '@/lib/utils';
import { TONE_CLASS, dateTime, label, tone, useFormat } from '@/hooks/useFormat';
import { useBacktestTrades } from '@/hooks/useBacktests';

const PAGE_SIZE = 20;

export function BacktestTradesTable({ runId, instrumentId }: { runId: string; instrumentId: number }) {
  const [offset, setOffset] = useState(0);
  const format = useFormat();
  const trades = useBacktestTrades(runId, instrumentId, PAGE_SIZE, offset);
  const rows = trades.data?.items ?? [];
  const count = trades.data?.count ?? 0;

  return (
    <Card className="p-5">
      <h3 className="mb-3 text-[15px] font-semibold text-[#18181B]">Simulated trades</h3>
      <div className="overflow-hidden rounded-lg border border-[#E4E4E7]">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>#</TableHead>
              <TableHead>Entry (IST)</TableHead>
              <TableHead className="text-right">Entry price</TableHead>
              <TableHead className="text-right">Quantity</TableHead>
              <TableHead className="text-right">Stop</TableHead>
              <TableHead className="text-right">Target</TableHead>
              <TableHead>Exit (IST)</TableHead>
              <TableHead className="text-right">Exit price</TableHead>
              <TableHead>Exit reason</TableHead>
              <TableHead className="text-right">Fees in / out</TableHead>
              <TableHead className="text-right">Net P&amp;L</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.length === 0 && (
              <TableRow>
                <TableCell colSpan={11} className="py-8 text-center text-xs text-[#71717A]">
                  {trades.isError
                    ? errorText(trades.error)
                    : trades.isLoading
                      ? 'Loading trades…'
                      : 'The strategy made no trade in this period.'}
                </TableCell>
              </TableRow>
            )}
            {rows.map((t) => (
              <TableRow key={t.seq}>
                <TableCell>{t.seq}</TableCell>
                <TableCell className="whitespace-nowrap">{dateTime(t.entry_bar_start)}</TableCell>
                <TableCell className="text-right tabular-nums">{format.price(t.entry_price)}</TableCell>
                <TableCell className="text-right tabular-nums">{format.count(t.quantity)}</TableCell>
                <TableCell className="text-right tabular-nums">{format.price(t.stop_level)}</TableCell>
                <TableCell className="text-right tabular-nums">{format.price(t.target_level)}</TableCell>
                <TableCell className="whitespace-nowrap">{dateTime(t.exit_bar_start)}</TableCell>
                <TableCell className="text-right tabular-nums">{format.price(t.exit_price)}</TableCell>
                <TableCell>{label(t.exit_reason)}</TableCell>
                <TableCell className="text-right tabular-nums">
                  {format.price(t.entry_fees)} / {format.price(t.exit_fees)}
                </TableCell>
                <TableCell className={cn('text-right font-medium tabular-nums', TONE_CLASS[tone(t.net_pnl)])}>
                  {format.signedMoney(t.net_pnl)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      {count > PAGE_SIZE && (
        <div className="mt-3 flex items-center justify-end gap-2 text-[11.5px] text-[#71717A]">
          {offset + 1}–{Math.min(offset + PAGE_SIZE, count)} of {count}
          <Button variant="outline" size="sm" disabled={offset === 0} onClick={() => setOffset(offset - PAGE_SIZE)}>
            Previous
          </Button>
          <Button variant="outline" size="sm" disabled={offset + PAGE_SIZE >= count}
                  onClick={() => setOffset(offset + PAGE_SIZE)}>
            Next
          </Button>
        </div>
      )}
    </Card>
  );
}
