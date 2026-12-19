// Shapes of the backend's responses (backend/app/api/v1). Money, prices and percentages arrive as exact decimal
// strings; null means the backend could not determine the value, and is shown as unavailable, never as zero.

export type Decimal = string;

// ---- account -------------------------------------------------------------------------------------------------
export interface User {
  id: string;
  email: string;
  is_active: boolean;
  created_at: string;
}
export interface Account {
  id: string;
  currency: string;
  initial_capital: Decimal;
  created_at: string;
}
export interface Preferences {
  display_name: string | null;
  workspace_name: string | null;
  number_format: 'INDIAN' | 'INTERNATIONAL';
  default_order_type: OrderType;
  default_order_quantity: number | null;
  confirm_orders: boolean;
  notify_risk_alerts: boolean;
  notify_trade_updates: boolean;
  ai_narratives: boolean;
}

// ---- market ----------------------------------------------------------------------------------------------------
export interface Quote {
  instrument_id: number;
  symbol: string;
  name: string | null;
  last_price: Decimal | null;
  as_of: string | null;
  session_date: string | null;
  open: Decimal | null;
  high: Decimal | null;
  low: Decimal | null;
  volume: number | null;
  previous_close: Decimal | null;
  change: Decimal | null;
  change_pct: Decimal | null;
}
export interface QuoteBoard {
  provider: string;
  timeframe: string;
  generated_at: string;
  market_open: boolean;
  quotes: Quote[];
}

// ---- orders ------------------------------------------------------------------------------------------------------
export type OrderSide = 'BUY' | 'SELL';
export type OrderType = 'MARKET' | 'LIMIT';
export interface OrderRequest {
  client_order_id: string;
  instrument_id: number;
  side: OrderSide;
  order_type: OrderType;
  quantity: number;
  limit_price?: string | null;
  stop_loss_price?: string | null;
  take_profit_price?: string | null;
}
export interface Order {
  id: string;
  client_order_id: string;
  instrument_id: number;
  source: string;
  strategy_id: string | null;
  side: OrderSide;
  order_type: OrderType;
  requested_quantity: number;
  quantity: number;
  filled_quantity: number;
  limit_price: Decimal | null;
  stop_loss_price: Decimal | null;
  take_profit_price: Decimal | null;
  status: string;
  reject_reason: string | null;
  cancel_reason: string | null;
  reserved_cash: Decimal;
  avg_fill_price: Decimal | null;
  accepted_at: string;
  created_at: string;
}
export interface Fill {
  id: number;
  order_id: string;
  instrument_id: number;
  side: OrderSide;
  quantity: number;
  price: Decimal;
  turnover: Decimal;
  fee: Decimal;
  realized_pnl: Decimal | null;
  price_as_of: string;
  executed_at: string;
}
export interface RiskDecision {
  outcome: string;
  proposed_quantity: number;
  approved_quantity: number;
  reasons: string[];
}
export interface OrderDetail extends Order {
  fills: Fill[];
  risk_decision: RiskDecision | null;
}
export interface OrderSubmitResult {
  order: Order;
  risk_decision: RiskDecision | null;
  replayed: boolean;
}
export interface OrderPreview {
  accepted: boolean;
  outcome: string;
  requested_quantity: number;
  approved_quantity: number;
  max_quantity: number | null;
  reference_price: Decimal | null;
  estimated_price: Decimal | null;
  estimated_value: Decimal | null;
  estimated_charges: Record<string, Decimal>;
  estimated_total_charges: Decimal | null;
  required_cash: Decimal | null;
  available_cash: Decimal;
  risk_amount: Decimal | null;
  reasons: string[];
}
export interface ExchangeStatus {
  execution_enabled: boolean;
  blocking_reasons: string[];
  disclosures: string[];
}

// ---- portfolio -----------------------------------------------------------------------------------------------------
export type MarkKind = 'EXECUTION_ELIGIBLE' | 'LAST_ARCHIVED_CLOSE';
export interface Holding {
  position_id: number;
  instrument_id: number;
  symbol: string;
  name: string | null;
  quantity: number;
  avg_entry_price: Decimal;
  cost_basis: Decimal;
  stop_loss_price: Decimal | null;
  take_profit_price: Decimal | null;
  opened_at: string | null;
  mark_price: Decimal | null;
  mark_kind: MarkKind | null;
  mark_as_of: string | null;
  mark_note: string | null;
  market_value: Decimal | null;
  unrealized_pnl: Decimal | null;
  unrealized_pct: Decimal | null;
  allocation_pct: Decimal | null;
}
export interface PortfolioSummary {
  currency: string;
  initial_capital: Decimal;
  cash_balance: Decimal;
  reserved_cash: Decimal;
  available_cash: Decimal;
  positions_value: Decimal | null;
  equity: Decimal | null;
  gross_exposure: Decimal | null;
  valuation_basis: MarkKind | null;
  valued_as_of: string | null;
  cost_basis: Decimal;
  realized_pnl: Decimal;
  fees_paid: Decimal;
  unrealized_pnl: Decimal | null;
  total_pnl: Decimal | null;
  total_return_pct: Decimal | null;
  holdings: Holding[];
}
export interface EquityPoint {
  session_date: string;
  cash: Decimal;
  positions_value: Decimal | null;
  equity: Decimal | null;
  exposure_pct: Decimal | null;
  drawdown_pct: Decimal | null;
  unavailable_reason: string | null;
}
export interface EquityCurve {
  currency: string;
  initial_capital: Decimal;
  points: EquityPoint[];
}
export interface Trade {
  id: number;
  instrument_id: number;
  symbol: string;
  status: 'OPEN' | 'CLOSED';
  outcome: 'WIN' | 'LOSS' | 'BREAKEVEN' | 'OPEN' | 'UNKNOWN';
  source: string | null;
  strategy_id: string | null;
  quantity: number;
  entry_price: Decimal | null;
  exit_price: Decimal | null;
  stop_loss_price: Decimal | null;
  take_profit_price: Decimal | null;
  opened_at: string;
  closed_at: string | null;
  exit_reason: string | null;
  gross_pnl: Decimal | null;
  fees: Decimal;
  net_pnl: Decimal | null;
  return_pct: Decimal | null;
  unrealized_pnl: Decimal | null;
  mark_price: Decimal | null;
  mark_kind: MarkKind | null;
  risk_amount: Decimal | null;
  risk_pct: Decimal | null;
  r_multiple: Decimal | null;
  fill_ids: number[];
  order_ids: string[];
}
export interface TradePage {
  items: Trade[];
  count: number;
  open_count: number;
  closed_count: number;
  limit: number;
  offset: number;
}
export interface TradeStats {
  closed_trades: number;
  winning_trades: number;
  losing_trades: number;
  unknown_trades: number;
  net_pnl: Decimal;
  fees: Decimal;
  win_rate_pct: Decimal | null;
  profit_factor: Decimal | null;
  average_win: Decimal | null;
  average_loss: Decimal | null;
  average_r_multiple: Decimal | null;
}
export interface Performance extends TradeStats {
  open_trades: number;
  current_streak: { outcome: string | null; length: number };
  longest_winning_streak: number;
  longest_losing_streak: number;
  by_strategy: (TradeStats & { strategy_id: string | null })[];
}

// ---- risk ------------------------------------------------------------------------------------------------------------
export interface RiskLimits {
  max_risk_per_trade_pct: Decimal;
  max_position_allocation_pct: Decimal;
  max_portfolio_exposure_pct: Decimal;
  max_daily_loss_pct: Decimal;
  max_drawdown_pct: Decimal;
  max_position_quantity: number | null;
  resize_allowed: boolean;
}
export interface Utilisation {
  limit: string;
  used_pct: Decimal | null;
  limit_pct: Decimal;
  utilisation_pct: Decimal | null;
  status: 'OK' | 'APPROACHING' | 'BREACHED' | 'UNKNOWN';
}
export interface RiskAlert {
  id: string;
  severity: 'CRITICAL' | 'WARNING' | 'INFO';
  kind: string;
  message: string;
  at: string | null;
  instrument_id: number | null;
  symbol: string | null;
}
export interface RiskOverview {
  limits: RiskLimits | null;
  utilisation: Utilisation[];
  approaching_at_pct: Decimal;
  valuation_basis: MarkKind | null;
  valued_as_of: string | null;
  equity: Decimal | null;
  gross_exposure: Decimal | null;
  exposure_pct: Decimal | null;
  available_cash: Decimal;
  peak_equity: Decimal | null;
  drawdown_pct: Decimal | null;
  day_session_date: string | null;
  day_start_equity: Decimal | null;
  day_change: Decimal | null;
  session_realized_pnl: Decimal;
  last_equity: Decimal | null;
  last_equity_at: string | null;
  kill_switch_engaged: boolean;
  kill_switch_reason: string | null;
  kill_switch_changed_at: string | null;
  entries_blocked_by: string[];
  alerts: RiskAlert[];
}

// ---- backtests ---------------------------------------------------------------------------------------------------------
export type ParamValue = string | number | boolean | null;
export interface Strategy {
  strategy_id: string;
  version: string;
  family: string;
  description: string;
  defaults: Record<string, ParamValue>;
  parameters: string[];
}
export interface StrategyCatalogue {
  strategies: Strategy[];
  defaults_note: string;
  engine: {
    fill_model: string;
    sizing_model: string;
    price_basis: string;
    default_warmup_sessions: number;
    timeframe: string;
    max_warmup_sessions: number;
    max_period_days: number;
    max_instruments: number;
  };
  disclosures: string[];
}
export interface CostModel {
  fee_per_order: string;
  fee_bps_per_side: string;
  sell_side_bps: string;
  slippage_bps: string;
}
export interface Candidate {
  config_id: string;
  strategy_id: string;
  params: Record<string, ParamValue>;
  priority?: number | null;
}
export interface BacktestRequest {
  instrument_ids: number[];
  start: string;
  end: string;
  mode: 'PINNED' | 'REGIME_PRIORITY';
  candidates: Candidate[];
  capital: string | null;
  cost_model: CostModel;
  warmup_sessions: number;
}
export interface BacktestRun {
  id: string;
  status: 'QUEUED' | 'RUNNING' | 'SUCCEEDED' | 'FAILED' | 'INTERRUPTED';
  instrument_ids: number[];
  requested_start: string;
  requested_end: string;
  selection_mode: string;
  capital: Decimal;
  cost_basis: string;
  request: { submitted: Omit<BacktestRequest, 'capital'> };
  disclosures: string[];
  error_code: string | null;
  error_message: string | null;
  created_at: string;
  finished_at: string | null;
}
export interface SeriesStatistics {
  annualised_volatility_pct: number;
  sharpe_ratio: number | null;
  sortino_ratio: number | null;
}
export interface DailyResult {
  session_date: string;
  equity: Decimal;
  benchmark_equity: Decimal | null;
  return_pct: Decimal;
  benchmark_return_pct: Decimal | null;
  drawdown_pct: Decimal;
  benchmark_drawdown_pct: Decimal | null;
  rolling_sharpe: number | null;
}
export interface BacktestMetrics {
  instrument_id: number;
  starting_capital: Decimal;
  final_equity: Decimal;
  return_pct: Decimal;
  max_drawdown_pct: Decimal;
  trades: {
    total_trades: number;
    winning_trades: number;
    losing_trades: number;
    win_rate_pct: Decimal | null;
    gross_pnl: Decimal;
    net_pnl: Decimal;
    total_fees: Decimal;
    profit_factor: Decimal | null;
    average_win: Decimal | null;
    average_loss: Decimal | null;
    monthly_net_pnl: { month: string; net_pnl: Decimal }[];
  };
  buy_and_hold: {
    final_value: Decimal | null;
    net_pnl: Decimal | null;
    return_pct: Decimal | null;
    max_drawdown_pct: Decimal | null;
    status: string;
    limitations: string[];
  };
  excess_return_pct: Decimal | null;
  daily: DailyResult[];
  statistics: {
    strategy: SeriesStatistics | null;
    benchmark: SeriesStatistics | null;
    relative: {
      beta: number | null;
      annualised_alpha_pct: number | null;
      correlation: number | null;
      information_ratio: number | null;
    } | null;
    unavailable_reason: string | null;
  };
  method: {
    sessions_per_year: number;
    risk_free_rate_pct: number;
    rolling_window_sessions: number;
    minimum_sessions: number;
  };
}
export interface ItemPage<T> {
  items: T[];
  count: number;
  limit: number;
  offset: number;
}
