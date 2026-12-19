import { useQuery } from '@tanstack/react-query';
import { apiRequest } from '@/lib/api';
import type { Quote } from '@/types/api';

// Delayed live market data from the backend archive (Yahoo Finance, 5-minute bars, ingested every 5 minutes) and the
// agent's activity on it. Prices are UNVERIFIED_PROVIDER_NATIVE: shown as delivered, never relabelled.

export type LiveTimeframe = '5m' | '15m' | '1H' | '1D';
export const LIVE_TIMEFRAMES: LiveTimeframe[] = ['5m', '15m', '1H', '1D'];

export interface ApiCandle {
  candle_id: number;
  bar_start_ts: string;
  bar_end_ts: string;
  session_date: string;
  open: string;
  high: string;
  low: string;
  close: string;
  volume: number;
  provider: string | null;
  price_basis: string;
}

export interface Bar {
  time: number; // UTC seconds of the bucket start
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  sessionDate: string;
}

export interface ApiFill {
  id: number;
  order_id: string;
  instrument_id: number;
  side: 'BUY' | 'SELL';
  quantity: number;
  price: string;
  fee: string;
  price_as_of: string;
  execution_policy: string;
}

export interface ApiOrder {
  id: string;
  instrument_id: number;
  source: 'AGENT' | 'MANUAL' | 'RISK_EXIT';
  side: 'BUY' | 'SELL';
  status: string;
  quantity: number;
  filled_quantity: number;
  accepted_at: string;
}

export interface ApiDecision {
  id: number;
  instrument_id: number;
  bar_start: string | null;
  action: string | null;
  reason: string | null;
  outcome: string;
  strategy_id: string | null;
}

export interface ApiPosition {
  instrument_id: number;
  quantity: number;
  avg_entry_price: string | null;
  stop_loss_price: string | null;
  take_profit_price: string | null;
  unrealized_pnl: string | null;
}

const IST_OFFSET_S = 19_800; // +05:30, no daylight saving
const SESSION_OPEN_MIN = 9 * 60 + 15;
const BUCKET_MIN: Record<Exclude<LiveTimeframe, '1D'>, number> = { '5m': 5, '15m': 15, '1H': 60 };

export function toSeconds(iso: string): number {
  return Math.floor(new Date(iso).getTime() / 1000);
}

/** Bucket start (UTC seconds) of an instant for the timeframe; intraday buckets are aligned to the 09:15 IST open. */
export function bucketOf(utcSeconds: number, timeframe: LiveTimeframe, sessionDate?: string): number {
  if (timeframe === '1D') {
    const day = sessionDate ?? new Date((utcSeconds + IST_OFFSET_S) * 1000).toISOString().slice(0, 10);
    return Math.floor(Date.parse(`${day}T09:15:00+05:30`) / 1000);
  }
  const local = utcSeconds + IST_OFFSET_S;
  const dayStart = local - (local % 86_400);
  const minutes = Math.floor((local - dayStart) / 60);
  const size = BUCKET_MIN[timeframe];
  const bucket = SESSION_OPEN_MIN + Math.floor((minutes - SESSION_OPEN_MIN) / size) * size;
  return dayStart + bucket * 60 - IST_OFFSET_S;
}

export function aggregate(candles: ApiCandle[], timeframe: LiveTimeframe): Bar[] {
  const out = new Map<number, Bar>();
  for (const c of candles) {
    const t = bucketOf(toSeconds(c.bar_start_ts), timeframe, c.session_date);
    const [o, h, l, cl] = [Number(c.open), Number(c.high), Number(c.low), Number(c.close)];
    const bar = out.get(t);
    if (!bar) {
      out.set(t, { time: t, open: o, high: h, low: l, close: cl, volume: c.volume, sessionDate: c.session_date });
    } else {
      bar.high = Math.max(bar.high, h);
      bar.low = Math.min(bar.low, l);
      bar.close = cl;
      bar.volume += c.volume;
    }
  }
  return [...out.values()].sort((a, b) => a.time - b.time);
}

async function fetchCandles(token: string, instrumentId: number, lastBarEnd: string, days: number): Promise<ApiCandle[]> {
  const end = new Date(lastBarEnd);
  const start = new Date(end.getTime() - days * 86_400_000);
  const rows: ApiCandle[] = [];
  let after: string | null = null;
  for (let page = 0; page < 10; page++) {
    const params = new URLSearchParams({
      instrument_id: String(instrumentId),
      start: start.toISOString(),
      end: end.toISOString(),
      timeframe: '5m',
      limit: '2000',
    });
    if (after) params.set('after', after);
    const data = await apiRequest<{ items: ApiCandle[]; next_cursor: string | null }>(`/market/candles?${params}`, {
      token,
    });
    rows.push(...data.items);
    if (!data.next_cursor) break;
    after = data.next_cursor;
  }
  return rows;
}

/** The latest archived bars of an instrument. The window ends at its last bar, not now: the archive may be days old. */
export function useLiveCandles(token: string | null, quote: Quote | null, timeframe: LiveTimeframe) {
  const instrumentId = quote?.instrument_id ?? null;
  const lastBarEnd = quote?.as_of ?? null;
  const days = timeframe === '1D' ? 90 : timeframe === '1H' ? 20 : 10;
  return useQuery({
    queryKey: ['live', 'candles', token, instrumentId, days, lastBarEnd],
    queryFn: () => fetchCandles(token!, instrumentId!, lastBarEnd!, days),
    enabled: Boolean(token) && instrumentId !== null && lastBarEnd !== null,
    // A new bar arrives as a new quote; the bars already drawn stay until it is loaded.
    placeholderData: (previous, query) => (query?.queryKey[3] === instrumentId ? previous : undefined),
    retry: false,
  });
}

export function useAgentActivity(token: string | null, instrumentId: number | null) {
  return useQuery({
    queryKey: ['live', 'activity', token, instrumentId],
    queryFn: async () => {
      const [decisions, fills, orders, portfolio] = await Promise.all([
        apiRequest<ApiDecision[]>(`/agent/decisions?instrument_id=${instrumentId}&limit=500`, { token }).catch(
          () => [] as ApiDecision[]
        ),
        apiRequest<ApiFill[]>('/portfolio/fills?limit=1000', { token }),
        apiRequest<ApiOrder[]>('/orders?limit=500', { token }),
        apiRequest<{ positions: ApiPosition[] }>('/portfolio', { token }),
      ]);
      return {
        signals: decisions.filter((d) => d.action === 'ENTER_LONG' || d.action === 'EXIT_LONG'),
        fills: fills.filter((f) => f.instrument_id === instrumentId),
        orders: orders.filter((o) => o.instrument_id === instrumentId),
        position: portfolio.positions.find((p) => p.instrument_id === instrumentId && p.quantity > 0) ?? null,
      };
    },
    enabled: Boolean(token) && instrumentId !== null,
    refetchInterval: 30_000,
    retry: false,
  });
}
