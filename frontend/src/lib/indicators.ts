import type { Bar } from '@/hooks/useLiveMarket';

// Chart overlays only. The agent's and backtests' indicators are computed by the backend.

export function computeSMA(bars: Bar[], period: number) {
  const result: { time: number; value: number }[] = [];
  for (let i = period - 1; i < bars.length; i += 1) {
    let sum = 0;
    for (let j = i - period + 1; j <= i; j += 1) {
      sum += bars[j].close;
    }
    result.push({
      time: bars[i].time,
      value: Number((sum / period).toFixed(2)),
    });
  }
  return result;
}

export function computeEMA(bars: Bar[], period: number) {
  if (bars.length === 0) return [];
  const k = 2 / (period + 1);
  const result: { time: number; value: number }[] = [];
  let ema = bars[0].close;
  for (let i = 0; i < bars.length; i += 1) {
    ema = bars[i].close * k + ema * (1 - k);
    if (i >= period - 1) {
      result.push({
        time: bars[i].time,
        value: Number(ema.toFixed(2)),
      });
    }
  }
  return result;
}
