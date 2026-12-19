import { istDate } from '@/hooks/useFormat';
import type { BacktestRequest, BacktestRun, Candidate, CostModel, Quote, StrategyCatalogue } from '@/types/api';

/** What a run is made of besides its strategy. Strings, exactly as typed: the backend parses and validates them. */
export interface RunSettings {
  start: string;
  end: string;
  capital: string; // empty: the account's starting capital, resolved by the backend
  warmup: string;
  costs: CostModel;
}

const NO_COSTS: CostModel = { fee_per_order: '0', fee_bps_per_side: '0', sell_side_bps: '0', slippage_bps: '0' };

/** The last month of archived sessions, the backend's warm-up default and its default cost model (none). */
export function defaultSettings(quote: Quote | null, catalogue: StrategyCatalogue): RunSettings {
  const end = quote?.session_date ?? istDate();
  const start = new Date(Date.parse(end) - 30 * 86_400_000).toISOString().slice(0, 10);
  return { start, end, capital: '', warmup: String(catalogue.engine.default_warmup_sessions), costs: NO_COSTS };
}

export function settingsOf(run: BacktestRun): RunSettings {
  const { warmup_sessions, cost_model } = run.request.submitted;
  return {
    start: run.requested_start,
    end: run.requested_end,
    capital: run.capital,
    warmup: String(warmup_sessions),
    costs: cost_model,
  };
}

export function toRequest(settings: RunSettings, instrumentId: number, candidate: Candidate): BacktestRequest {
  return {
    instrument_ids: [instrumentId],
    start: settings.start,
    end: settings.end,
    mode: 'PINNED',
    candidates: [{ config_id: candidate.config_id, strategy_id: candidate.strategy_id, params: candidate.params }],
    capital: settings.capital || null,
    cost_model: settings.costs,
    warmup_sessions: Number(settings.warmup),
  };
}

/** Runs with the same key traded the same instrument, period, capital, costs and warm-up: they are comparable. */
export function comparisonKey(run: BacktestRun): string {
  const s = settingsOf(run);
  const costs = [s.costs.fee_per_order, s.costs.fee_bps_per_side, s.costs.sell_side_bps, s.costs.slippage_bps];
  return [run.instrument_ids[0], s.start, s.end, Number(s.capital), s.warmup, ...costs.map(Number)].join('|');
}
