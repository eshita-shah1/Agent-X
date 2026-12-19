import { useEffect, useMemo, useRef } from 'react';
import { useAppStore } from '@/store/useAppStore';
import { ColorType, CrosshairMode, LineStyle, createChart, type SeriesMarker, type UTCTimestamp } from 'lightweight-charts';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { TimeframeSelector } from '@/components/shared/TimeframeSelector';
import { DEMO } from '@/demo/mode';
import { errorText } from '@/lib/api';
import { nowMs } from '@/lib/clock';
import { useSession } from '@/hooks/useSession';
import { TONE_CLASS, num, tone, useFormat } from '@/hooks/useFormat';
import { useQuotes, useSelectedQuote } from '@/hooks/useTrading';
import {
  LIVE_TIMEFRAMES,
  aggregate,
  bucketOf,
  toSeconds,
  useAgentActivity,
  useLiveCandles,
  type LiveTimeframe,
} from '@/hooks/useLiveMarket';
import { selectClass } from '@/components/journal/EntryForm';
import { cn } from '@/lib/utils';

// Delayed live chart from the backend archive: Yahoo Finance 5-minute bars, archived once final (about a minute after
// each bar ends) by the 5-minute ingestion run. The agent evaluates exactly these bars, so its signals and fills are
// drawn on them. Times are shown in IST. Prices are UNVERIFIED_PROVIDER_NATIVE.

const IST_OFFSET_S = 19_800;
const ist = (utcSeconds: number) => (utcSeconds + IST_OFFSET_S) as UTCTimestamp;

function minutesAgo(iso: string): number {
  return Math.max(0, Math.round((nowMs() - new Date(iso).getTime()) / 60_000));
}

export function LiveMarketChart({ height = 380 }: { height?: number }) {
  const { token } = useSession();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const { quote, select } = useSelectedQuote(); // shared with the instruments panel and the trading page
  const instrumentId = quote?.instrument_id ?? null;
  const quotes = useQuotes();
  const timeframe = useAppStore((s) => s.chartTimeframe);
  const setTimeframe = useAppStore((s) => s.setChartTimeframe);
  const format = useFormat();

  const candles = useLiveCandles(token, quote, timeframe);
  const activity = useAgentActivity(token, instrumentId);
  const bars = useMemo(() => aggregate(candles.data ?? [], timeframe), [candles.data, timeframe]);
  const last = candles.data?.[candles.data.length - 1];
  const symbol = quote?.symbol ?? 'this instrument';

  useEffect(() => {
    const el = containerRef.current;
    if (!el || bars.length === 0) return;
    const chart = createChart(el, {
      width: el.clientWidth,
      height,
      layout: { background: { type: ColorType.Solid, color: '#FFFFFF' }, textColor: '#71717A', fontSize: 11 },
      grid: { vertLines: { color: '#F4F4F5' }, horzLines: { color: '#F4F4F5' } },
      crosshair: { mode: CrosshairMode.Normal },
      rightPriceScale: { borderColor: '#F4F4F5', scaleMargins: { top: 0.08, bottom: 0.22 } },
      timeScale: { borderColor: '#E4E4E7', timeVisible: timeframe !== '1D', secondsVisible: false },
    });
    const series = chart.addCandlestickSeries({
      upColor: '#16A34A', downColor: '#DC2626', borderVisible: false, wickUpColor: '#16A34A', wickDownColor: '#DC2626',
    });
    series.setData(bars.map((b) => ({ time: ist(b.time), open: b.open, high: b.high, low: b.low, close: b.close })));
    const volume = chart.addHistogramSeries({ priceFormat: { type: 'volume' }, priceScaleId: 'volume' });
    chart.priceScale('volume').applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
    volume.setData(bars.map((b) => ({
      time: ist(b.time), value: b.volume,
      color: b.close >= b.open ? 'rgba(22, 163, 74, 0.28)' : 'rgba(220, 38, 38, 0.26)',
    })));

    // agent activity: strategy signals (circles) and fills (arrows), on the bar they belong to
    const bucketTimes = new Set(bars.map((b) => b.time));
    const markers: SeriesMarker<UTCTimestamp>[] = [];
    const sourceOf = new Map((activity.data?.orders ?? []).map((o) => [o.id, o.source]));
    for (const s of activity.data?.signals ?? []) {
      if (!s.bar_start) continue;
      const t = bucketOf(toSeconds(s.bar_start), timeframe);
      if (!bucketTimes.has(t)) continue;
      const entry = s.action === 'ENTER_LONG';
      markers.push({
        time: ist(t), position: entry ? 'belowBar' : 'aboveBar', shape: 'circle', color: entry ? '#2563EB' : '#9333EA',
        text: `${s.strategy_id ?? ''} ${entry ? 'entry' : 'exit'} signal`,
      });
    }
    for (const f of activity.data?.fills ?? []) {
      const t = bucketOf(toSeconds(f.price_as_of), timeframe);
      if (!bucketTimes.has(t)) continue;
      const buy = f.side === 'BUY';
      const source = sourceOf.get(f.order_id) ?? '';
      markers.push({
        time: ist(t), position: buy ? 'belowBar' : 'aboveBar', shape: buy ? 'arrowUp' : 'arrowDown',
        color: buy ? '#15803D' : '#B91C1C',
        text: `${source === 'AGENT' ? 'Agent' : source === 'RISK_EXIT' ? 'Risk exit' : 'Manual'} ${f.side} ${f.quantity} @ ${Number(f.price).toFixed(2)}`,
      });
    }
    markers.sort((a, b) => Number(a.time) - Number(b.time));
    series.setMarkers(markers);

    const pos = activity.data?.position;
    if (pos?.avg_entry_price) {
      series.createPriceLine({ price: Number(pos.avg_entry_price), color: '#2563EB', lineWidth: 1, lineStyle: LineStyle.Solid,
                               axisLabelVisible: true, title: `Entry ${pos.quantity}` });
    }
    if (pos?.stop_loss_price) {
      series.createPriceLine({ price: Number(pos.stop_loss_price), color: '#DC2626', lineWidth: 1, lineStyle: LineStyle.Dashed,
                               axisLabelVisible: true, title: 'Stop' });
    }
    if (pos?.take_profit_price) {
      series.createPriceLine({ price: Number(pos.take_profit_price), color: '#16A34A', lineWidth: 1, lineStyle: LineStyle.Dashed,
                               axisLabelVisible: true, title: 'Target' });
    }

    if (timeframe === '1D') chart.timeScale().fitContent();
    else chart.timeScale().setVisibleLogicalRange({ from: Math.max(0, bars.length - 90), to: bars.length + 3 });
    const observer = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width > 0) chart.applyOptions({ width: entry.contentRect.width });
    });
    observer.observe(el);
    return () => {
      observer.disconnect();
      chart.remove();
    };
  }, [bars, activity.data, timeframe, height]);

  return (
    <Card className="overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#F4F4F5] px-5 py-3.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <select
            aria-label="Instrument"
            className={cn(selectClass, 'h-8 w-auto pr-7 font-semibold')}
            value={instrumentId ?? ''}
            onChange={(e) => select(Number(e.target.value))}
          >
            {(quotes.data?.quotes ?? []).map((i) => (
              <option key={i.instrument_id} value={i.instrument_id}>
                {i.symbol}
              </option>
            ))}
          </select>
          <span className="text-[12px] text-[#71717A]">NSE · Yahoo Finance · 5-minute bars</span>
          <Badge variant="warning">{DEMO ? 'Historical replay' : 'Delayed'}</Badge>
          <Badge variant="outline">UNVERIFIED_PROVIDER_NATIVE</Badge>
        </div>
        {quote && num(quote.last_price) !== null && (
          <div className="flex items-baseline gap-2.5 tabular-nums">
            <span className="text-[20px] font-semibold tracking-tight text-[#18181B]">{format.price(quote.last_price)}</span>
            <span className={cn('text-[12.5px] font-medium', TONE_CLASS[tone(quote.change)])}>
              {format.signedMoney(quote.change)} ({format.signedPercent(quote.change_pct)})
            </span>
          </div>
        )}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#F4F4F5] px-5 py-2.5">
        <TimeframeSelector options={LIVE_TIMEFRAMES} value={timeframe} onChange={(v) => setTimeframe(v as LiveTimeframe)} />
        <span className="text-[11.5px] text-[#71717A]">
          {last
            ? `Last bar ${new Date(last.bar_start_ts).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' })} IST · ended ${minutesAgo(last.bar_end_ts)} min ago · refreshes every 30 s`
            : 'No bars yet'}
        </span>
      </div>
      <div className="relative w-full px-3 pt-2">
        {candles.isLoading && <div className="h-[380px] animate-pulse rounded-lg bg-[#F9FAFB]" />}
        {quotes.isError && <p className="p-4 text-[12px] text-[#DC2626]">{errorText(quotes.error)}</p>}
        {candles.isError && <p className="p-4 text-[12px] text-[#DC2626]">{errorText(candles.error)}</p>}
        {!candles.isLoading && bars.length === 0 && !candles.isError && (
          <p className="p-4 text-[12.5px] text-[#71717A]">No archived bars for {symbol}.</p>
        )}
        <div ref={containerRef} className="w-full" />
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-[#F4F4F5] px-5 py-2 text-[11px] text-[#71717A]">
        <span><span className="text-[#2563EB]">●</span> agent entry signal</span>
        <span><span className="text-[#9333EA]">●</span> exit signal</span>
        <span><span className="text-[#15803D]">▲</span> buy fill</span>
        <span><span className="text-[#B91C1C]">▼</span> sell fill</span>
        <span>— entry / stop / target of the open position</span>
        <span className="ml-auto">Paper trading · simulated fills · times in IST</span>
      </div>
    </Card>
  );
}
