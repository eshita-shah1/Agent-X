import { useState } from 'react';
import { Pause, Play, RotateCcw, Square, Settings2 } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { KillSwitchControl } from '@/components/risk/KillSwitchControl';
import { AgentConfigDialog } from '@/components/agent/AgentConfigDialog';
import { DEMO } from '@/demo/mode';
import { errorText } from '@/lib/api';
import { label as words } from '@/hooks/useFormat';
import { useSession } from '@/hooks/useSession';
import { useSymbols } from '@/hooks/useTrading';
import {
  useAgentActionMutation,
  useAgentDecisionsQuery,
  useAgentEventsQuery,
  useAgentStatusQuery,
} from '@/hooks/useAgentQueries';
import type { AgentAction, AgentStatus, AgentStatusResponse } from '@/types/agent';

const STATUS_VARIANT: Record<AgentStatus, 'positive' | 'warning' | 'negative' | 'default'> = {
  RUNNING: 'positive',
  PAUSED: 'warning',
  ERROR: 'negative',
  STOPPED: 'default',
};

function time(value: string | null): string {
  return value ? new Date(value).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) + ' IST' : 'never';
}

function actionsFor(status: AgentStatus): AgentAction[] {
  if (status === 'STOPPED') return ['start'];
  if (status === 'RUNNING') return ['pause', 'stop'];
  return ['resume', 'stop'];
}

const ACTION_LABEL: Record<AgentAction, { label: string; icon: typeof Play }> = {
  start: { label: 'Start', icon: Play },
  pause: { label: 'Pause', icon: Pause },
  resume: { label: 'Resume', icon: RotateCcw },
  stop: { label: 'Stop', icon: Square },
};

function StatusView({ token, status }: { token: string; status: AgentStatusResponse }) {
  const action = useAgentActionMutation(token);
  const decisions = useAgentDecisionsQuery(token, status.configured);
  const events = useAgentEventsQuery(token, status.configured);
  const symbolOf = useSymbols();
  const config = status.pending_config ?? status.effective_config;
  const failure = action.error;

  if (!status.configured || !status.status) {
    return (
      <p className="mt-3 text-[12.5px] text-[#52525B]">
        No agent is configured for this account. Use Configure to choose its instruments and strategies.
      </p>
    );
  }

  return (
    <div className="mt-3 space-y-3">
      <div className="flex flex-wrap items-center gap-2 text-[12px]">
        <Badge variant={STATUS_VARIANT[status.status]}>{status.status}</Badge>
        {status.mode && <Badge variant={status.mode === 'SIGNALS_ONLY' ? 'warning' : 'slate'}>{status.mode}</Badge>}
        <Badge variant={status.entries_allowed ? 'positive' : 'default'}>
          {status.entries_allowed ? 'Entries allowed' : 'Entries blocked'}
        </Badge>
        {status.kill_switch_engaged && <Badge variant="negative">Kill switch engaged</Badge>}
        <span className="text-[#71717A]">
          Last cycle: {time(status.last_heartbeat_at)}
          {status.effective_config && ` · config v${status.effective_config.version}`}
        </span>
      </div>

      <div className="flex flex-wrap gap-2">
        {actionsFor(status.status).map((a) => {
          const { label, icon: Icon } = ACTION_LABEL[a];
          // start/resume are refused by the backend while the kill switch is engaged (decision D11)
          const blocked = status.kill_switch_engaged && (a === 'start' || a === 'resume');
          return (
            <Button key={a} variant={a === 'stop' ? 'outline' : 'default'} size="sm"
                    disabled={action.isPending || blocked} onClick={() => action.mutate(a)}>
              <Icon className="h-3.5 w-3.5" />
              {label}
            </Button>
          );
        })}
        <KillSwitchControl engaged={status.kill_switch_engaged} agentConfigured />
      </div>
      {status.kill_switch_engaged && (
        <p className="text-[12px] text-[#B45309]">
          The kill switch is engaged: release it first, then {status.status === 'STOPPED' ? 'start' : 'resume'} the agent.
        </p>
      )}
      {failure && <p className="text-[12px] text-[#DC2626]">{errorText(failure)}</p>}

      {config && (
        <p className="text-[12px] text-[#52525B]">
          <span className="font-medium text-[#18181B]">Trades</span> {config.instrument_ids.map(symbolOf).join(', ')}{' '}
          <span className="font-medium text-[#18181B]">with</span>{' '}
          {config.candidates.map((c) => c.strategy_id).join(', ')} ({words(config.selection_mode)})
          {status.pending_config && ` · takes effect from session ${config.effective_from_session}`}
        </p>
      )}
      {status.status_reason && <p className="text-[12px] text-[#71717A]">Reason: {status.status_reason}</p>}

      {status.blockers.length > 0 && (
        <ul className="list-disc space-y-0.5 pl-5 text-[12px] text-[#B45309]">
          {status.blockers.map((b) => (
            <li key={b}>{b}</li>
          ))}
        </ul>
      )}
      {status.disclosures.map((d) => (
        <p key={d} className="text-[11.5px] leading-relaxed text-[#71717A]">
          {d}
        </p>
      ))}

      <div>
        <h3 className="text-[12.5px] font-semibold text-[#18181B]">Recent decisions</h3>
        {decisions.isError && <p className="text-[12px] text-[#DC2626]">{errorText(decisions.error)}</p>}
        {decisions.data && decisions.data.length === 0 && (
          <p className="text-[12px] text-[#71717A]">No decisions recorded yet.</p>
        )}
        {decisions.data && decisions.data.length > 0 && (
          <div className="mt-1 overflow-x-auto">
            <table className="w-full text-left text-[11.5px]">
              <thead className="text-[#71717A]">
                <tr>
                  <th className="py-1 pr-3 font-medium">Bar (IST)</th>
                  <th className="py-1 pr-3 font-medium">Instrument</th>
                  <th className="py-1 pr-3 font-medium">Outcome</th>
                  <th className="py-1 pr-3 font-medium">Signal</th>
                  <th className="py-1 font-medium">Order</th>
                </tr>
              </thead>
              <tbody className="text-[#18181B]">
                {decisions.data.map((d) => (
                  <tr key={d.id} className="border-t border-[#F4F4F5]">
                    <td className="py-1 pr-3 whitespace-nowrap">{time(d.bar_start)}</td>
                    <td className="py-1 pr-3">{symbolOf(d.instrument_id)}</td>
                    <td className="py-1 pr-3">{d.outcome}</td>
                    <td className="py-1 pr-3">{[d.strategy_id, d.reason].filter(Boolean).join(' · ') || '—'}</td>
                    <td className="py-1">{d.order_status ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div>
        <h3 className="text-[12.5px] font-semibold text-[#18181B]">Recent agent events</h3>
        {events.isError && <p className="text-[12px] text-[#DC2626]">{errorText(events.error)}</p>}
        {events.data?.length === 0 && <p className="text-[12px] text-[#71717A]">No events recorded yet.</p>}
        <ul className="mt-1 divide-y divide-[#F4F4F5] text-[11.5px] text-[#18181B]">
          {events.data?.map((e) => (
            <li key={e.id} className="flex flex-wrap justify-between gap-2 py-1">
              <span>
                {words(e.event_type.replace(/^agent\./, ''))}
                {e.instrument_id !== null && ` · ${symbolOf(e.instrument_id)}`}
                {e.to_status && ` · ${e.from_status ?? ''} → ${e.to_status}`}
              </span>
              <span className="text-[#71717A]">{time(e.occurred_at)}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

export function AgentControlPanel() {
  const { token } = useSession();
  const [configOpen, setConfigOpen] = useState(false);
  const status = useAgentStatusQuery(token);

  return (
    <Card className="p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-[15px] font-semibold text-[#18181B]">Agent control</h2>
          <p className="mt-0.5 text-[11.5px] text-[#71717A]">
            {DEMO ? 'The agent in this historical simulation.' : 'Live state from the Agent-X backend.'} Paper trading only.
          </p>
        </div>
        {status.data && (
          <Button variant="outline" size="sm" onClick={() => setConfigOpen(true)}>
            <Settings2 className="h-3.5 w-3.5" />
            Configure
          </Button>
        )}
      </div>

      {token && status.isLoading && <p className="mt-3 text-[12px] text-[#71717A]">Loading agent status…</p>}
      {token && status.isError && (
        <p className="mt-3 text-[12px] text-[#DC2626]">Agent status unavailable: {errorText(status.error)}</p>
      )}
      {token && status.data && <StatusView token={token} status={status.data} />}
      {configOpen && <AgentConfigDialog onClose={() => setConfigOpen(false)} />}
    </Card>
  );
}
