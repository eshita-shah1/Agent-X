import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatINR(
  value: number,
  options?: {
    showSign?: boolean;
    decimals?: number;
    symbol?: string;
    numberFormat?: 'Indian' | 'International';
  }
): string {
  const {
    showSign = false,
    decimals = 0,
    symbol = '₹',
    numberFormat = 'Indian',
  } = options ?? {};

  const locale = numberFormat === 'Indian' ? 'en-IN' : 'en-US';
  const absFormatted = new Intl.NumberFormat(locale, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(Math.abs(value));

  if (value < 0) {
    return `−${symbol}${absFormatted}`;
  }
  if (showSign && value > 0) {
    return `+${symbol}${absFormatted}`;
  }
  return `${symbol}${absFormatted}`;
}

export function formatPrice(
  value: number,
  decimals = 2,
  numberFormat: 'Indian' | 'International' = 'Indian'
): string {
  const locale = numberFormat === 'Indian' ? 'en-IN' : 'en-US';
  return new Intl.NumberFormat(locale, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(value);
}

export function formatPercent(
  value: number,
  options?: { showSign?: boolean; decimals?: number }
): string {
  const { showSign = false, decimals = 2 } = options ?? {};
  const abs = Math.abs(value).toFixed(decimals);
  if (value < 0) return `−${abs}%`;
  if (showSign && value > 0) return `+${abs}%`;
  return `${abs}%`;
}

/** Short axis labels: lakh/crore in the Indian format, K/M otherwise. */
export function formatCompact(value: number, numberFormat: 'Indian' | 'International' = 'Indian'): string {
  const units: [number, string][] =
    numberFormat === 'Indian'
      ? [
          [10_000_000, 'Cr'],
          [100_000, 'L'],
          [1_000, 'k'],
        ]
      : [
          [1_000_000, 'M'],
          [1_000, 'K'],
        ];
  const abs = Math.abs(value);
  const [size, suffix] = units.find(([u]) => abs >= u) ?? [1, ''];
  return `${value < 0 ? '−' : ''}₹${Number((abs / size).toFixed(2))}${suffix}`;
}
