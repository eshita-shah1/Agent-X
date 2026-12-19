import { useMemo } from 'react';
import { usePreferences } from '@/hooks/useSession';
import { nowMs } from '@/lib/clock';
import { formatCompact, formatINR, formatPercent, formatPrice } from '@/lib/utils';

export const UNAVAILABLE = '—';
type Value = string | number | null | undefined;
export type Tone = 'positive' | 'negative' | 'neutral';

/** A backend decimal as a number for display or charting. Null stays null: an unknown value is never zero. */
export function num(value: Value): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

export function tone(value: Value): Tone {
  const n = num(value);
  return !n ? 'neutral' : n > 0 ? 'positive' : 'negative';
}

export const TONE_CLASS: Record<Tone, string> = {
  positive: 'text-[#16A34A]',
  negative: 'text-[#DC2626]',
  neutral: 'text-[#18181B]',
};

/** Formatters in the user's saved number format. Unknown values render as a dash. */
export function useFormat() {
  const international = usePreferences().data?.number_format === 'INTERNATIONAL';
  return useMemo(() => {
    const numberFormat = international ? 'International' : 'Indian';
    const show = (render: (n: number) => string) => (value: Value) => {
      const n = num(value);
      return n === null ? UNAVAILABLE : render(n);
    };
    return {
      money: show((n) => formatINR(n, { decimals: 2, numberFormat })),
      signedMoney: show((n) => formatINR(n, { decimals: 2, numberFormat, showSign: true })),
      price: show((n) => formatPrice(n, 2, numberFormat)),
      count: show((n) => formatPrice(n, 0, numberFormat)),
      percent: show((n) => formatPercent(n)),
      signedPercent: show((n) => formatPercent(n, { showSign: true })),
      ratio: show((n) => n.toFixed(2)),
      compact: (n: number) => formatCompact(n, numberFormat),
    };
  }, [international]);
}

const IST = { timeZone: 'Asia/Kolkata' } as const; // the exchange's time zone

export function dateTime(iso: string | null | undefined): string {
  if (!iso) return UNAVAILABLE;
  return new Date(iso).toLocaleString('en-IN', {
    ...IST,
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

export function shortDate(day: string): string {
  return new Date(`${day}T12:00:00+05:30`).toLocaleDateString('en-IN', { ...IST, day: '2-digit', month: 'short' });
}

/** Today's exchange-local date (YYYY-MM-DD), shifted by `offset` days. */
export function istDate(offset = 0): string {
  return new Date(nowMs() + offset * 86_400_000).toLocaleDateString('en-CA', IST);
}

const ACRONYMS = /\b(stt|gst|sebi|ipft|dp|sma|ema|rsi|atr|adx|vwap|macd)\b/gi;

/** STOP_LOSS -> Stop loss; sebi_fee -> SEBI fee */
export function label(code: string | null | undefined): string {
  if (!code) return UNAVAILABLE;
  const words = code.toLowerCase().replace(/_/g, ' ');
  return (words.charAt(0).toUpperCase() + words.slice(1)).replace(ACRONYMS, (word) => word.toUpperCase());
}
