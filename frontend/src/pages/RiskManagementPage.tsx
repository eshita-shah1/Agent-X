import { useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { PageFooter } from '@/components/layout/PageFooter';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { KpiCard } from '@/components/shared/KpiCard';
import { QueryStateWrapper } from '@/components/shared/QueryStateWrapper';
import { LimitStatusBadge } from '@/components/shared/StatusBadge';
import { KillSwitchControl } from '@/components/risk/KillSwitchControl';
import { RiskLimitsCard } from '@/components/risk/RiskLimitsCard';
import { RiskScatterChart } from '@/components/charts/RiskScatterChart';
import { ExposureCapitalChart } from '@/components/charts/ExposureCapitalChart';
import { DrawdownGauge } from '@/components/charts/DrawdownGauge';
import { PnlBarChart } from '@/components/charts/PnlBarChart';
import { errorText } from '@/lib/api';
import { cn } from '@/lib/utils';
import { TONE_CLASS, dateTime, label, num, tone, useFormat } from '@/hooks/useFormat';
import { useAgentStatusQuery } from '@/hooks/useAgentQueries';
import { useSession } from '@/hooks/useSession';
import { useEquityCurve, usePerformance, useRisk, useTrades } from '@/hooks/useTrading';
import type { RiskAlert } from '@/types/api';

const SEVERITY_DOT = { CRITICAL: 'bg-[#DC2626]', WARNING: 'bg-[#D97706]', INFO: 'bg-[#52647A]' };

function AlertRow({ alert }: { alert: RiskAlert }) {
  return (
    <div className="flex items-start gap-2.5">
      <span className={cn('mt-1.5 h-2 w-2 shrink-0 rounded-full', SEVERITY_DOT[alert.severity])} />
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-2">
          <p className="truncate text-[12.5px] font-semibold text-[#18181B]">
            {label(alert.kind)}
            {alert.symbol && ` · ${alert.symbol}`}
          </p>
          {alert.at && <span className="shrink-0 text-[10.5px] text-[#71717A]">{dateTime(alert.at)}</span>}
        </div>
        <p className="mt-0.5 text-[11.5px] leading-snug text-[#71717A]">{alert.message}</p>
      </div>
    </div>
  );
}

export function RiskManagementPage() {
  const format = useFormat();
  const { token } = useSession();
  const agent = useAgentStatusQuery(token);
  const risk = useRisk();
  const curve = useEquityCurve();
  const performance = usePerformance();
  const closed = useTrades({ status: 'CLOSED', limit: 100, offset: 0 });
  const [alertsOpen, setAlertsOpen] = useState(false);

  const r = risk.data;
  const alerts = r?.alerts ?? [];
  const results = [...(closed.data?.items ?? [])]
    .reverse()
    .map((t) => ({ trade: `#${t.id}`, pnl: num(t.net_pnl) }))
    .filter((t) => t.pnl !== null);
  const streak = performance.data?.current_streak;

  return (
    <div className="space-y-4">
      <PageHeader
        title="Risk Management"
        subtitle="Monitor exposure, control risk and protect your paper capital."
        actions={
          r && (
            <>
              <Badge variant={r.kill_switch_engaged ? 'negative' : r.entries_blocked_by.length ? 'warning' : 'positive'}
                     className="h-8 px-3">
                {r.kill_switch_engaged
                  ? 'Kill switch engaged'
                  : r.entries_blocked_by.length
                    ? 'New entries blocked'
                    : 'New entries allowed'}
              </Badge>
              {agent.data && (
                <KillSwitchControl engaged={r.kill_switch_engaged} agentConfigured={agent.data.configured} />
              )}
            </>
          )
        }
      />

      <QueryStateWrapper
        isLoading={risk.isLoading}
        isError={risk.isError && !r}
        errorMessage={errorText(risk.error)}
        onRetry={() => risk.refetch()}
      >
        {r && (
          <>
            {r.entries_blocked_by.length > 0 && (
              <p className="text-[12.5px] text-[#B45309]">
                New entries are blocked by: {r.entries_blocked_by.map(label).join(', ')}.
                {r.kill_switch_reason && ` Reason given: ${r.kill_switch_reason}.`}
              </p>
            )}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
              <KpiCard compact label="Equity" value={format.money(r.equity)}
                       subtext={r.valued_as_of ? `Valued at ${dateTime(r.valued_as_of)}` : undefined} />
              <KpiCard compact label="Current exposure" value={format.percent(r.exposure_pct)}
                       subtext={format.money(r.gross_exposure)} />
              <KpiCard compact label="Change today" value={format.signedMoney(r.day_change)} tone={tone(r.day_change)}
                       subtext={r.day_session_date ? `Session ${r.day_session_date}` : 'No session yet'} />
              <KpiCard compact label="Realised today" value={format.signedMoney(r.session_realized_pnl)}
                       tone={tone(r.session_realized_pnl)} subtext="Net of charges" />
              <KpiCard compact label="Drawdown" value={format.percent(r.drawdown_pct)}
                       subtext={`Limit ${format.percent(r.limits?.max_drawdown_pct)}`} />
              <KpiCard compact label="Available cash" value={format.money(r.available_cash)} />
            </div>
          </>
        )}
      </QueryStateWrapper>

      {r && (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
          <RiskLimitsCard limits={r.limits} />

          <Card className="p-5">
            <h3 className="text-[15px] font-semibold text-[#18181B]">Limit usage</h3>
            <p className="mt-0.5 mb-3 text-[11.5px] text-[#71717A]">
              Warned from {format.percent(r.approaching_at_pct)} of a limit
            </p>
            {r.utilisation.length === 0 && (
              <p className="text-[12px] text-[#71717A]">Set your limits to see how much of each is used.</p>
            )}
            <div className="space-y-3">
              {r.utilisation.map((u) => (
                <div key={u.limit} className="text-[12.5px]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#52525B]">{label(u.limit.replace(/_pct$/, ''))}</span>
                    <LimitStatusBadge status={u.status} />
                  </div>
                  <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-[#E4E4E7]">
                    <div
                      className={cn(
                        'h-full rounded-full',
                        u.status === 'BREACHED' ? 'bg-[#DC2626]' : u.status === 'APPROACHING' ? 'bg-[#D97706]' : 'bg-[#16A34A]'
                      )}
                      style={{ width: `${Math.min(100, num(u.utilisation_pct) ?? 0)}%` }}
                    />
                  </div>
                  <p className="mt-1 text-[11px] text-[#71717A] tabular-nums">
                    {format.percent(u.used_pct)} of {format.percent(u.limit_pct)}
                  </p>
                </div>
              ))}
            </div>
          </Card>

          <Card className="p-5">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-[15px] font-semibold text-[#18181B]">Risk Alerts</h3>
              {alerts.length > 4 && (
                <button
                  type="button"
                  onClick={() => setAlertsOpen(true)}
                  className="inline-flex items-center gap-1 text-[12px] font-medium text-[#52647A] hover:text-[#18181B]"
                >
                  View All
                  <ArrowRight className="h-3 w-3" />
                </button>
              )}
            </div>
            {alerts.length === 0 && <p className="text-[12px] text-[#71717A]">No active alerts.</p>}
            <div className="space-y-4">
              {alerts.slice(0, 4).map((a) => (
                <AlertRow key={a.id} alert={a} />
              ))}
            </div>
          </Card>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {r && (
          <DrawdownGauge drawdownPct={r.drawdown_pct} limitPct={r.limits?.max_drawdown_pct ?? null}
                         peakEquity={r.peak_equity} equity={r.equity} />
        )}
        <QueryStateWrapper
          isLoading={curve.isLoading}
          isError={curve.isError && !curve.data}
          errorMessage={errorText(curve.error)}
          onRetry={() => curve.refetch()}
          isEmpty={curve.data?.points.length === 0}
          emptyTitle="No exposure history yet"
          emptyDescription="It starts with the first completed trading session of your account."
        >
          <ExposureCapitalChart points={curve.data?.points ?? []} />
        </QueryStateWrapper>
      </div>

      <QueryStateWrapper
        isLoading={closed.isLoading}
        isError={closed.isError && !closed.data}
        errorMessage={errorText(closed.error)}
        onRetry={() => closed.refetch()}
        isEmpty={closed.data?.items.length === 0}
        emptyTitle="No closed trades yet"
        emptyDescription="Risk and result per trade appear once a position has been closed."
      >
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <RiskScatterChart trades={closed.data?.items ?? []} />
          <PnlBarChart
            title="Results in sequence"
            subtitle="Net P&L of the latest 100 closed trades"
            headerRight={
              streak && (
                <span className="text-[11.5px] text-[#52525B]">
                  Current streak: {streak.length ? `${streak.length} × ${label(streak.outcome)}` : 'none'} · longest{' '}
                  {performance.data?.longest_winning_streak} wins / {performance.data?.longest_losing_streak} losses
                </span>
              )
            }
            data={results}
            xKey="trade"
            valueKey="pnl"
            barSize={8}
            height={225}
          />
        </div>
      </QueryStateWrapper>

      {performance.data && performance.data.by_strategy.length > 0 && (
        <Card className="p-5">
          <h3 className="mb-3 text-[15px] font-semibold text-[#18181B]">Closed trades by strategy</h3>
          <div className="overflow-hidden rounded-lg border border-[#E4E4E7]">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Strategy</TableHead>
                  <TableHead className="text-right">Trades</TableHead>
                  <TableHead className="text-right">Win rate</TableHead>
                  <TableHead className="text-right">Net P&amp;L</TableHead>
                  <TableHead className="text-right">Profit factor</TableHead>
                  <TableHead className="text-right">Average R</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {performance.data.by_strategy.map((s) => (
                  <TableRow key={s.strategy_id ?? 'manual'}>
                    <TableCell className="font-medium text-[#18181B]">{s.strategy_id ?? 'Manual orders'}</TableCell>
                    <TableCell className="text-right tabular-nums">{s.closed_trades}</TableCell>
                    <TableCell className="text-right tabular-nums">{format.percent(s.win_rate_pct)}</TableCell>
                    <TableCell className={cn('text-right font-medium tabular-nums', TONE_CLASS[tone(s.net_pnl)])}>
                      {format.signedMoney(s.net_pnl)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{format.ratio(s.profit_factor)}</TableCell>
                    <TableCell className="text-right tabular-nums">{format.ratio(s.average_r_multiple)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </Card>
      )}

      <PageFooter leftText="Virtual capital only · All values in INR" />

      <Dialog open={alertsOpen} onOpenChange={setAlertsOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>All Risk Alerts</DialogTitle>
            <DialogDescription>Evaluated by the backend for your account.</DialogDescription>
          </DialogHeader>
          <div className="max-h-80 space-y-4 overflow-y-auto pr-1">
            {alerts.map((a) => (
              <AlertRow key={a.id} alert={a} />
            ))}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
