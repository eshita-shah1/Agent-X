import { DEMO } from '@/demo/mode';
import { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { cn } from '@/lib/utils';
import { errorText } from '@/lib/api';
import { TONE_CLASS, dateTime, tone, useFormat } from '@/hooks/useFormat';
import { useQuotes, useSelectedQuote } from '@/hooks/useTrading';
import type { Quote } from '@/types/api';

interface InstrumentsPanelProps {
  onSelectInstrument?: () => void;
  className?: string;
}

/** The instruments enabled in the backend registry with the latest archived price of each. */
export function InstrumentsPanel({ onSelectInstrument, className }: InstrumentsPanelProps) {
  const [query, setQuery] = useState('');
  const board = useQuotes();
  const { quote: selected, select } = useSelectedQuote();
  const format = useFormat();

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (board.data?.quotes ?? []).filter(
      (item) => item.symbol.toLowerCase().includes(q) || (item.name ?? '').toLowerCase().includes(q)
    );
  }, [board.data, query]);

  const renderRow = (item: Quote) => {
    const isSelected = item.instrument_id === selected?.instrument_id;
    return (
      <button
        key={item.instrument_id}
        type="button"
        title={item.as_of ? `Price as of ${dateTime(item.as_of)} IST` : 'No archived price'}
        onClick={() => {
          select(item.instrument_id);
          onSelectInstrument?.();
        }}
        className={cn(
          'relative flex w-full items-center justify-between px-4 py-2.5 text-left transition-colors',
          isSelected ? 'bg-[#F1F5F9]' : 'hover:bg-[#F9FAFB]'
        )}
      >
        {isSelected && <span className="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-r-full bg-[#52647A]" />}
        <div className="min-w-0 pr-2">
          <p className="truncate text-[12.5px] font-semibold text-[#18181B]">{item.symbol}</p>
          <p className="truncate text-[11px] text-[#71717A]">{item.name}</p>
        </div>
        <div className="shrink-0 text-right tabular-nums">
          <p className="text-[12.5px] font-semibold text-[#18181B]">{format.price(item.last_price)}</p>
          <p className={cn('text-[11px] font-medium', TONE_CLASS[tone(item.change)])}>
            {format.signedPercent(item.change_pct)}
          </p>
        </div>
      </button>
    );
  };

  return (
    <aside
      className={cn('flex h-full w-[288px] shrink-0 flex-col border-l border-[#E4E4E7] bg-white', className)}
      aria-label="Instruments selector"
    >
      <div className="px-4 pt-5 pb-3">
        <h2 className="text-[15px] font-semibold text-[#18181B]">Instruments</h2>
        <p className="mt-0.5 text-[11.5px] text-[#71717A]">
          NSE · {board.data ? `Market ${board.data.market_open ? 'open' : 'closed'}` : '…'} · {DEMO ? 'replayed prices' : 'delayed prices'}
        </p>

        <div className="relative mt-3">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#71717A]" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search instruments"
            className="h-9 w-full rounded-lg border border-[#E4E4E7] bg-[#F9FAFB] pl-8 pr-3 text-[12.5px] text-[#18181B] placeholder:text-[#71717A] focus:border-[#52647A] focus:bg-white focus:outline-none"
          />
        </div>

        <div className="mt-3.5 flex items-center justify-between text-[10px] font-medium uppercase tracking-[0.06em] text-[#71717A]">
          <span>SYMBOL</span>
          <span>LAST / CHANGE</span>
        </div>
      </div>

      <div className="flex-1 divide-y divide-[#F4F4F5] overflow-y-auto border-t border-[#F4F4F5]">
        {rows.map(renderRow)}
        {board.isLoading && <p className="px-4 py-8 text-center text-xs text-[#71717A]">Loading instruments…</p>}
        {board.isError && <p className="px-4 py-8 text-center text-xs text-[#DC2626]">{errorText(board.error)}</p>}
        {board.data && rows.length === 0 && (
          <p className="px-4 py-8 text-center text-xs text-[#71717A]">
            {query ? `No instruments match “${query}”.` : 'No instruments are enabled in the registry.'}
          </p>
        )}
      </div>

      <div className="border-t border-[#E4E4E7] px-4 py-3 text-[11px] leading-relaxed text-[#71717A]">
        <p>Select an instrument to view its chart.</p>
        <p>Prices in INR; change versus the previous session's close.</p>
      </div>
    </aside>
  );
}
