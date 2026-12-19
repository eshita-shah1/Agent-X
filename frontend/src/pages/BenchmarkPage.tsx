import { useEffect, useMemo, useRef, useState } from 'react';
import { PageHeader } from '@/components/layout/PageHeader';
import { PageFooter } from '@/components/layout/PageFooter';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { BacktestCharts } from '@/components/backtest/BacktestCharts';
import { RunSettingsFields } from '@/components/backtest/RunSettingsFields';
import { comparisonKey, defaultSettings, toRequest, type RunSettings } from '@/components/backtest/runSettings';
import { selectClass } from '@/components/journal/EntryForm';
import { KpiCard } from '@/components/shared/KpiCard';
import { QueryStateWrapper } from '@/components/shared/QueryStateWrapper';
import { backtestsApi, isActive } from '@/services/backtests';
import { errorText } from '@/lib/api';
import { cn } from '@/lib/utils';
import { TONE_CLASS, UNAVAILABLE, tone, useFormat } from '@/hooks/useFormat';
import { useBacktestRuns, useManyBacktestMetrics, useStartBacktest, useStrategyCatalogue } from '@/hooks/useBacktests';
import { useQuotes, useSelectedQuote, useSymbols } from '@/hooks/useTrading';
import type { BacktestMetrics, BacktestRun, Quote, StrategyCatalogue } from '@/types/api';

const strategyOf = (run: BacktestRun) => run.request.submitted.candidates[0].strategy_id;

export function BenchmarkPage() {
  const catalogue = useStrategyCatalogue();
  const board = useQuotes();
  const failure = catalogue.error ?? board.error;

  return (
    <div className="space-y-4">
      <PageHeader
        title="Benchmark"
        subtitle="Measure your strategies against buying and holding the same share."
        actions={
          <Badge variant="slate" className="h-8 px-3.5 text-[11px] font-semibold tracking-wider">
            SIMULATED RESULTS
          </Badge>
        }
      />
      <QueryStateWrapper
        isLoading={catalogue.isLoading || board.isLoading}
        isError={!catalogue.data || !board.data}
        errorMessage={failure ? errorText(failure) : undefined}
        onRetry={() => void Promise.all([catalogue.refetch(), board.refetch()])}
      >
        {catalogue.data && board.data && <Comparison catalogue={catalogue.data} quotes={board.data.quotes} />}
      </QueryStateWrapper>
      <PageFooter leftText="Simulation only · Past performance does not guarantee future results." />
    </div>
  );
}

/** Runs one backtest per strategy, one after the other (the backend allows one active run per user). */
function useRunAll(catalogue: StrategyCatalogue) {
  const start = useStartBacktest();
  const [progress, setProgress] = useState<string | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false; // leaving the page stops before the next strategy
    };
  }, []);

  const runAll = async (settings: RunSettings, instrumentId: number): Promise<BacktestRun | null> => {
    setErrors([]);
    let last: BacktestRun | null = null;
    for (const [i, s] of catalogue.strategies.entries()) {
      if (!mounted.current) break;
      setProgress(`Running ${s.strategy_id} (${i + 1} of ${catalogue.strategies.length})…`);
      try {
        let run = await start.mutateAsync(
          toRequest(settings, instrumentId, { config_id: s.strategy_id, strategy_id: s.strategy_id, params: s.defaults })
        );
        while (isActive(run) && mounted.current) {
          await new Promise((resolve) => setTimeout(resolve, 1_500));
          run = await backtestsApi.run(run.id);
        }
        const { status, error_message } = run;
        if (status === 'SUCCEEDED') last = run;
        else if (!isActive(run)) setErrors((list) => [...list, `${s.strategy_id}: ${error_message ?? status}`]);
      } catch (e) {
        setErrors((list) => [...list, `${s.strategy_id}: ${errorText(e)}`]);
        break; // a refused request would be refused for every strategy
      }
    }
    setProgress(null);
    return last;
  };
  return { runAll, progress, errors };
}

function Comparison({ catalogue, quotes }: { catalogue: StrategyCatalogue; quotes: Quote[] }) {
  const format = useFormat();
  const symbolOf = useSymbols();
  const { quote, select } = useSelectedQuote();
  const runs = useBacktestRuns();
  const { runAll, progress, errors } = useRunAll(catalogue);
  const [settings, setSettings] = useState<RunSettings>(() => defaultSettings(quotes[0] ?? null, catalogue));
  const [chosenKey, setChosenKey] = useState<string | null>(null);
  const [chosenStrategy, setChosenStrategy] = useState<string | null>(null);

  // Comparable single-strategy runs, grouped; the newest run of each strategy stands for it.
  const groups = useMemo(() => {
    const out = new Map<string, BacktestRun[]>();
    for (const run of runs.data?.items ?? []) {
      if (run.status !== 'SUCCEEDED' || run.selection_mode !== 'PINNED' || run.instrument_ids.length !== 1) continue;
      const key = comparisonKey(run);
      const group = out.get(key) ?? [];
      if (!group.some((r) => strategyOf(r) === strategyOf(run))) out.set(key, [...group, run]);
    }
    return out;
  }, [runs.data]);
  const key = chosenKey && groups.has(chosenKey) ? chosenKey : ([...groups.keys()][0] ?? null);
  const group = (key && groups.get(key)) || [];
  const results = useManyBacktestMetrics(group.map((r) => ({ id: r.id, instrumentId: r.instrument_ids[0] })));
  const index = Math.max(
    0,
    group.findIndex((r) => strategyOf(r) === chosenStrategy)
  );
  const run = group[index];
  const result = results[index];

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!quote) return;
    const last = await runAll(settings, quote.instrument_id);
    if (last) setChosenKey(comparisonKey(last));
  };

  return (
    <div className="space-y-4">
      <Card className="p-5">
        <h2 className="text-[15px] font-semibold text-[#18181B]">Compare every strategy</h2>
        <p className="mt-0.5 mb-4 text-[11.5px] text-[#71717A]">
          Runs {catalogue.strategies.length} backtests with the same instrument, period, capital and costs, and the
          approved default parameters.
        </p>
        <form onSubmit={submit}>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <div className="space-y-1.5">
              <Label htmlFor="bm-instrument">Instrument</Label>
              <select id="bm-instrument" className={selectClass} value={quote?.instrument_id ?? ''}
                      onChange={(e) => select(Number(e.target.value))}>
                {quotes.map((q) => (
                  <option key={q.instrument_id} value={q.instrument_id}>
                    {q.symbol}
                  </option>
                ))}
              </select>
            </div>
            <RunSettingsFields idPrefix="bm" value={settings} onChange={setSettings} engine={catalogue.engine} />
            <div className="flex items-end">
              <Button type="submit" className="w-full" disabled={progress !== null || !quote}>
                {progress ? 'Running…' : 'Run benchmark'}
              </Button>
            </div>
          </div>
          {progress && (
            <p role="status" className="mt-3 text-[12px] text-[#71717A]">
              {progress}
            </p>
          )}
          {errors.map((e) => (
            <p key={e} role="alert" className="mt-2 text-[12px] text-[#DC2626]">
              {e}
            </p>
          ))}
        </form>
      </Card>

      <QueryStateWrapper
        isLoading={runs.isLoading}
        isError={runs.isError && !runs.data}
        errorMessage={errorText(runs.error)}
        onRetry={() => runs.refetch()}
        isEmpty={groups.size === 0}
        emptyTitle="Nothing to compare yet"
        emptyDescription="Run the benchmark, or a single-strategy backtest in the Backtesting Lab."
      >
        <div className="flex flex-wrap items-center gap-2.5">
          <Label htmlFor="bm-set">Comparison</Label>
          <select
            id="bm-set"
            className={cn(selectClass, 'w-auto max-w-full')}
            value={key ?? ''}
            onChange={(e) => {
              setChosenKey(e.target.value);
              setChosenStrategy(null);
            }}
          >
            {[...groups].map(([k, members]) => (
              <option key={k} value={k}>
                {symbolOf(members[0].instrument_ids[0])} · {members[0].requested_start} to {members[0].requested_end} ·{' '}
                {format.money(members[0].capital)} · {members.length} of {catalogue.strategies.length} strategies
              </option>
            ))}
          </select>
        </div>

        <Card className="p-5">
          <h3 className="text-[15px] font-semibold text-[#18181B]">Strategies against buy-and-hold</h3>
          <p className="mt-0.5 mb-3 text-[11.5px] text-[#71717A]">Select a strategy to see its charts and metrics.</p>
          <div className="overflow-hidden rounded-lg border border-[#E4E4E7]">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Strategy</TableHead>
                  <TableHead className="text-right">Return</TableHead>
                  <TableHead className="text-right">Excess</TableHead>
                  <TableHead className="text-right">Sharpe</TableHead>
                  <TableHead className="text-right">Sortino</TableHead>
                  <TableHead className="text-right">Alpha</TableHead>
                  <TableHead className="text-right">Beta</TableHead>
                  <TableHead className="text-right">Max DD</TableHead>
                  <TableHead className="text-right">Win Rate</TableHead>
                  <TableHead className="text-right">Trades</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {group.map((r, i) => {
                  const m = results[i]?.data;
                  const cells = [
                    format.ratio(m?.statistics.strategy?.sharpe_ratio),
                    format.ratio(m?.statistics.strategy?.sortino_ratio),
                    format.signedPercent(m?.statistics.relative?.annualised_alpha_pct),
                    format.ratio(m?.statistics.relative?.beta),
                    format.percent(m?.max_drawdown_pct),
                    format.percent(m?.trades.win_rate_pct),
                    format.count(m?.trades.total_trades),
                  ];
                  return (
                    <TableRow key={r.id} className={cn(i === index && 'bg-[#F1F5F9]/80')}>
                      <TableCell>
                        <button type="button" className="font-semibold text-[#18181B] hover:underline"
                                onClick={() => setChosenStrategy(strategyOf(r))}>
                          {strategyOf(r)}
                        </button>
                      </TableCell>
                      <TableCell className={cn('text-right font-medium tabular-nums', TONE_CLASS[tone(m?.return_pct)])}>
                        {format.signedPercent(m?.return_pct)}
                      </TableCell>
                      <TableCell
                        className={cn('text-right font-medium tabular-nums', TONE_CLASS[tone(m?.excess_return_pct)])}
                      >
                        {format.signedPercent(m?.excess_return_pct)}
                      </TableCell>
                      {cells.map((value, c) => (
                        <TableCell key={c} className="text-right tabular-nums">
                          {value}
                        </TableCell>
                      ))}
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        </Card>

        {run && result && (
          <QueryStateWrapper
            isLoading={result.isLoading}
            isError={result.isError}
            errorMessage={errorText(result.error)}
            onRetry={() => result.refetch()}
          >
            {result.data && <StrategyVsBenchmark metrics={result.data} strategy={strategyOf(run)} />}
          </QueryStateWrapper>
        )}
      </QueryStateWrapper>
    </div>
  );
}

function StrategyVsBenchmark({ metrics: m, strategy }: { metrics: BacktestMetrics; strategy: string }) {
  const format = useFormat();
  const { strategy: own, benchmark: held, relative } = m.statistics;
  const rows: [string, string, string][] = [
    ['Final value', format.money(m.final_equity), format.money(m.buy_and_hold.final_value)],
    ['Return', format.signedPercent(m.return_pct), format.signedPercent(m.buy_and_hold.return_pct)],
    ['Maximum drawdown', format.percent(m.max_drawdown_pct), format.percent(m.buy_and_hold.max_drawdown_pct)],
    [
      'Volatility (annualised)',
      format.percent(own?.annualised_volatility_pct),
      format.percent(held?.annualised_volatility_pct),
    ],
    ['Sharpe ratio', format.ratio(own?.sharpe_ratio), format.ratio(held?.sharpe_ratio)],
    ['Sortino ratio', format.ratio(own?.sortino_ratio), format.ratio(held?.sortino_ratio)],
    ['Beta', format.ratio(relative?.beta), UNAVAILABLE],
    ['Alpha (annualised)', format.signedPercent(relative?.annualised_alpha_pct), UNAVAILABLE],
    ['Correlation', format.ratio(relative?.correlation), UNAVAILABLE],
    ['Information ratio', format.ratio(relative?.information_ratio), UNAVAILABLE],
  ];

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3.5 xl:grid-cols-4">
        <KpiCard label="Strategy return" value={format.signedPercent(m.return_pct)} tone={tone(m.return_pct)}
                 subtext={strategy} />
        <KpiCard label="Buy-and-hold return" value={format.signedPercent(m.buy_and_hold.return_pct)}
                 tone={tone(m.buy_and_hold.return_pct)} subtext={format.signedMoney(m.buy_and_hold.net_pnl)} />
        <KpiCard label="Excess return" value={format.signedPercent(m.excess_return_pct)} tone={tone(m.excess_return_pct)}
                 subtext="Percentage points of capital" />
        <KpiCard label="Sharpe ratio" value={format.ratio(own?.sharpe_ratio)}
                 subtext={`Buy-and-hold ${format.ratio(held?.sharpe_ratio)}`} />
      </div>

      <BacktestCharts metrics={m} strategy={strategy} />

      <Card className="p-5">
        <h3 className="text-[15px] font-semibold text-[#18181B]">Quantitative Performance Metrics</h3>
        <p className="mt-0.5 mb-3 text-[11.5px] text-[#71717A]">
          {m.statistics.unavailable_reason ??
            `From daily returns · ${m.method.sessions_per_year} sessions a year · risk-free rate ${m.method.risk_free_rate_pct}%`}
        </p>
        <div className="overflow-hidden rounded-lg border border-[#E4E4E7]">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Metric</TableHead>
                <TableHead className="text-right">{strategy}</TableHead>
                <TableHead className="text-right">Buy-and-hold</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map(([name, a, b]) => (
                <TableRow key={name}>
                  <TableCell className="font-medium text-[#18181B]">{name}</TableCell>
                  <TableCell className="text-right font-semibold tabular-nums">{a}</TableCell>
                  <TableCell className="text-right text-[#71717A] tabular-nums">{b}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </Card>
    </div>
  );
}
