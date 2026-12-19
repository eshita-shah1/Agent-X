import { useState } from 'react';
import { FolderClock, Play } from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { PageFooter } from '@/components/layout/PageFooter';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { BacktestCharts } from '@/components/backtest/BacktestCharts';
import { BacktestTradesTable } from '@/components/backtest/BacktestTradesTable';
import { RunSettingsFields } from '@/components/backtest/RunSettingsFields';
import { defaultSettings, settingsOf, toRequest, type RunSettings } from '@/components/backtest/runSettings';
import { selectClass } from '@/components/journal/EntryForm';
import { KpiCard } from '@/components/shared/KpiCard';
import { QueryStateWrapper } from '@/components/shared/QueryStateWrapper';
import { isActive } from '@/services/backtests';
import { errorText } from '@/lib/api';
import { cn } from '@/lib/utils';
import { dateTime, label, tone, useFormat } from '@/hooks/useFormat';
import { useBacktestMetrics, useBacktestRuns, useStartBacktest, useStrategyCatalogue } from '@/hooks/useBacktests';
import { useQuotes, useSelectedQuote, useSymbols } from '@/hooks/useTrading';
import type { BacktestRun, ParamValue, Quote, StrategyCatalogue } from '@/types/api';

type Params = Record<string, ParamValue>;

const STATUS_VARIANT = {
  QUEUED: 'warning',
  RUNNING: 'warning',
  SUCCEEDED: 'positive',
  FAILED: 'negative',
  INTERRUPTED: 'negative',
} as const;

const strategyNames = (run: BacktestRun) => run.request.submitted.candidates.map((c) => c.strategy_id).join(', ');

export function BacktestingPage() {
  const catalogue = useStrategyCatalogue();
  const board = useQuotes();
  const failure = catalogue.error ?? board.error;

  return (
    <div className="space-y-4">
      <QueryStateWrapper
        isLoading={catalogue.isLoading || board.isLoading}
        isError={!catalogue.data || !board.data}
        errorMessage={failure ? errorText(failure) : undefined}
        onRetry={() => void Promise.all([catalogue.refetch(), board.refetch()])}
        isEmpty={board.data?.quotes.length === 0}
        emptyTitle="No instruments available"
        emptyDescription="No instrument is enabled in the backend registry."
      >
        {catalogue.data && board.data && <BacktestLab catalogue={catalogue.data} quotes={board.data.quotes} />}
      </QueryStateWrapper>
    </div>
  );
}

function BacktestLab({ catalogue, quotes }: { catalogue: StrategyCatalogue; quotes: Quote[] }) {
  const format = useFormat();
  const symbolOf = useSymbols();
  const { quote, select } = useSelectedQuote(); // also set by the instruments panel
  const runs = useBacktestRuns();
  const start = useStartBacktest();

  const [strategyId, setStrategyId] = useState(catalogue.strategies[0].strategy_id);
  const strategy = catalogue.strategies.find((s) => s.strategy_id === strategyId)!;
  const [params, setParams] = useState<Params>(strategy.defaults);
  const [settings, setSettings] = useState<RunSettings>(() => defaultSettings(quotes[0] ?? null, catalogue));
  const [shownId, setShownId] = useState<string | null>(null);
  const [savedOpen, setSavedOpen] = useState(false);

  const list = runs.data?.items ?? [];
  const shown = list.find((r) => r.id === shownId) ?? list[0] ?? null; // newest first
  const active = list.find(isActive);

  const chooseStrategy = (id: string, overrides: Params = {}) => {
    const next = catalogue.strategies.find((s) => s.strategy_id === id);
    if (!next) return;
    setStrategyId(id);
    setParams({ ...next.defaults, ...overrides });
  };
  const load = (run: BacktestRun) => {
    setShownId(run.id);
    setSavedOpen(false);
    select(run.instrument_ids[0]);
    setSettings(settingsOf(run));
    const candidate = run.request.submitted.candidates[0];
    chooseStrategy(candidate.strategy_id, candidate.params);
  };
  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!quote) return;
    start.mutate(
      toRequest(settings, quote.instrument_id, { config_id: strategyId, strategy_id: strategyId, params }),
      { onSuccess: (run) => setShownId(run.id) }
    );
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Backtesting Lab"
        subtitle="Validate your edge before putting it to work."
        actions={
          <Button variant="outline" onClick={() => setSavedOpen(true)}>
            <FolderClock className="h-3.5 w-3.5 text-[#71717A]" />
            Saved runs{runs.data ? ` (${runs.data.count})` : ''}
          </Button>
        }
      />

      <Card className="p-5">
        <form onSubmit={submit}>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-1.5">
              <Label htmlFor="bt-strategy">Strategy</Label>
              <select id="bt-strategy" className={selectClass} value={strategyId}
                      onChange={(e) => chooseStrategy(e.target.value)}>
                {catalogue.strategies.map((s) => (
                  <option key={s.strategy_id} value={s.strategy_id}>
                    {s.strategy_id}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="bt-instrument">Instrument</Label>
              <select id="bt-instrument" className={selectClass} value={quote?.instrument_id ?? ''}
                      onChange={(e) => select(Number(e.target.value))}>
                {quotes.map((q) => (
                  <option key={q.instrument_id} value={q.instrument_id}>
                    {q.symbol}
                  </option>
                ))}
              </select>
            </div>
            <RunSettingsFields idPrefix="bt" value={settings} onChange={setSettings} engine={catalogue.engine} />
          </div>

          <fieldset className="mt-4 border-t border-[#F4F4F5] pt-3">
            <legend className="sr-only">Strategy parameters</legend>
            <p className="mb-2 text-[11.5px] text-[#71717A]">
              {strategy.description} Entry, stop and target follow these parameters, on {catalogue.engine.timeframe} bars.
            </p>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
              {Object.entries(strategy.defaults).map(([key, initial]) => {
                const numeric = typeof initial === 'number';
                return (
                  <div key={key} className="space-y-1.5">
                    <Label htmlFor={`bt-${key}`}>{label(key)}</Label>
                    <Input
                      id={`bt-${key}`}
                      type={numeric ? 'number' : /^\d\d:\d\d$/.test(String(initial)) ? 'time' : 'text'}
                      step={numeric ? 'any' : undefined}
                      required
                      value={String(params[key] ?? '')}
                      onChange={(e) => {
                        const typed = e.target.value;
                        setParams({ ...params, [key]: numeric && typed ? Number(typed) : typed });
                      }}
                    />
                  </div>
                );
              })}
            </div>
          </fieldset>

          <div className="mt-4 flex flex-wrap items-center justify-end gap-3">
            {start.isError && (
              <p role="alert" className="text-[12px] text-[#DC2626]">
                {errorText(start.error)}
              </p>
            )}
            <Button type="submit" disabled={start.isPending || Boolean(active) || !quote}>
              <Play className="h-3.5 w-3.5" />
              {start.isPending || active ? 'Running…' : 'Run backtest'}
            </Button>
          </div>
        </form>
      </Card>

      <QueryStateWrapper
        isLoading={runs.isLoading}
        isError={runs.isError && !runs.data}
        errorMessage={errorText(runs.error)}
        onRetry={() => runs.refetch()}
        isEmpty={list.length === 0}
        emptyTitle="No backtests yet"
        emptyDescription="Choose a strategy and a period, then run your first backtest."
      >
        {shown && <RunResult key={shown.id} run={shown} />}
      </QueryStateWrapper>

      <PageFooter leftText="Simulation only · Past performance does not guarantee future results." />

      <Dialog open={savedOpen} onOpenChange={setSavedOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Saved Backtest Runs</DialogTitle>
            <DialogDescription>Stored by the backend. Opening a run also loads its settings.</DialogDescription>
          </DialogHeader>
          <div className="max-h-96 space-y-2 overflow-y-auto pr-1">
            {list.length === 0 && <p className="text-[12.5px] text-[#71717A]">No backtests yet.</p>}
            {list.map((run) => (
              <button
                key={run.id}
                type="button"
                onClick={() => load(run)}
                className="flex w-full items-center justify-between gap-3 rounded-lg border border-[#E4E4E7] p-3 text-left transition-colors hover:bg-[#F9FAFB]"
              >
                <div>
                  <p className="text-[13px] font-semibold text-[#18181B]">
                    {strategyNames(run)} · {run.instrument_ids.map(symbolOf).join(', ')}
                  </p>
                  <p className="mt-0.5 text-[11px] text-[#71717A]">
                    {run.requested_start} to {run.requested_end} · {format.money(run.capital)} · run{' '}
                    {dateTime(run.created_at)}
                  </p>
                </div>
                <Badge variant={STATUS_VARIANT[run.status]}>{label(run.status)}</Badge>
              </button>
            ))}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function RunResult({ run }: { run: BacktestRun }) {
  const format = useFormat();
  const symbolOf = useSymbols();
  const [instrumentId, setInstrumentId] = useState(run.instrument_ids[0]);
  const done = run.status === 'SUCCEEDED';
  const metrics = useBacktestMetrics(done ? run.id : null, instrumentId);
  const m = metrics.data;

  return (
    <section className="space-y-4" aria-label="Backtest result">
      <div className="flex flex-wrap items-center gap-2.5">
        <h2 className="text-[15px] font-semibold text-[#18181B]">
          {strategyNames(run)} · {symbolOf(instrumentId)}
        </h2>
        <Badge variant={STATUS_VARIANT[run.status]}>{label(run.status)}</Badge>
        <span className="text-[11.5px] text-[#71717A]">
          {run.requested_start} to {run.requested_end} · {format.money(run.capital)} · {label(run.cost_basis)}
        </span>
        {run.instrument_ids.length > 1 && (
          <select aria-label="Instrument result" className={cn(selectClass, 'w-auto')} value={instrumentId}
                  onChange={(e) => setInstrumentId(Number(e.target.value))}>
            {run.instrument_ids.map((id) => (
              <option key={id} value={id}>
                {symbolOf(id)}
              </option>
            ))}
          </select>
        )}
      </div>

      {isActive(run) && (
        <p role="status" className="text-[12.5px] text-[#71717A]">
          The backend is running this backtest. The result appears here when it finishes.
        </p>
      )}
      {run.error_message && (
        <p className="text-[12.5px] text-[#DC2626]">
          {run.error_message} ({run.error_code})
        </p>
      )}

      {done && (
        <QueryStateWrapper
          isLoading={metrics.isLoading}
          isError={metrics.isError}
          errorMessage={errorText(metrics.error)}
          onRetry={() => metrics.refetch()}
        >
          {m && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3.5 lg:grid-cols-4">
                <KpiCard compact label="Net return" value={format.signedPercent(m.return_pct)} tone={tone(m.return_pct)}
                         subtext={`${format.signedMoney(m.trades.net_pnl)} from closed trades`} />
                <KpiCard compact label="Buy-and-hold" value={format.signedPercent(m.buy_and_hold.return_pct)}
                         tone={tone(m.buy_and_hold.return_pct)}
                         subtext={`Excess ${format.signedPercent(m.excess_return_pct)}`} />
                <KpiCard compact label="Max drawdown" value={format.percent(m.max_drawdown_pct)}
                         subtext="Largest decline from a peak" />
                <KpiCard compact label="Profit factor" value={format.ratio(m.trades.profit_factor)}
                         subtext={m.trades.profit_factor === null ? 'Needs a losing trade' : 'Gross wins / gross losses'} />
                <KpiCard compact label="Trades" value={format.count(m.trades.total_trades)}
                         subtext={`${m.trades.winning_trades} won · ${m.trades.losing_trades} lost`} />
                <KpiCard compact label="Win rate" value={format.percent(m.trades.win_rate_pct)} />
                <KpiCard compact label="Fees" value={format.money(m.trades.total_fees)}
                         subtext="Slippage is in the fill prices" />
                <KpiCard compact label="Sharpe ratio" value={format.ratio(m.statistics.strategy?.sharpe_ratio)}
                         subtext={
                           m.statistics.unavailable_reason ??
                           `Annualised · risk-free rate ${m.method.risk_free_rate_pct}%`
                         } />
              </div>
              <BacktestCharts metrics={m} strategy={strategyNames(run)} />
              <BacktestTradesTable key={instrumentId} runId={run.id} instrumentId={instrumentId} />
              <details className="text-[11.5px] leading-relaxed text-[#71717A]">
                <summary className="cursor-pointer font-medium">How this result was calculated</summary>
                <ul className="mt-1 list-disc space-y-0.5 pl-5">
                  {[...run.disclosures, ...m.buy_and_hold.limitations].map((d) => (
                    <li key={d}>{d}</li>
                  ))}
                </ul>
              </details>
            </div>
          )}
        </QueryStateWrapper>
      )}
    </section>
  );
}
