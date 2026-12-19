import { History, Pause, Play, RotateCcw, Square } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { errorText } from '@/lib/api';
import { DEMO_LABEL } from '@/demo/mode';
import { useReplay, useReplayControl, type ReplayStatus } from '@/demo/useReplay';

const IST = { timeZone: 'Asia/Kolkata' } as const;
const STATUS: Record<ReplayStatus, string> = {
  READY: 'Ready to start',
  RUNNING: 'Replaying',
  PAUSED: 'Paused',
  STOPPED: 'Stopped',
  FINISHED: 'Session complete',
  RESETTING: 'Starting over',
};

/** The permanent simulation label and the replay controls, above every page. */
export function DemoBar() {
  const { data: state, isError } = useReplay();
  const control = useReplayControl();
  const act = control.mutate;
  const status = state?.status;
  const busy = control.isPending;
  const problem = control.error ? errorText(control.error) : state?.error;

  // The page reloads when the fresh copy is ready; until then nothing behind this is current.
  if (status === 'RESETTING' || (control.isPending && control.variables === 'reset')) {
    return (
      <div role="status" className="fixed inset-0 z-[100] flex flex-col items-center justify-center bg-[#FFFBEB] text-[#78350F]">
        <p className="text-[20px] font-semibold">{DEMO_LABEL}</p>
        <p className="mt-2 text-[13px]">Starting over from 09:15. This takes about 10 seconds…</p>
      </div>
    );
  }

  return (
    <header className="shrink-0 border-b border-amber-300 bg-[#FFFBEB] text-[#78350F]">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 px-5 py-2.5">
        <div className="min-w-0 flex-1 basis-80">
          <p className="flex items-center gap-2 text-[15px] font-semibold leading-tight">
            <History className="h-4 w-4 shrink-0" aria-hidden />
            {DEMO_LABEL}
          </p>
          <p className="mt-0.5 text-[12px] text-[#92400E]">
            Real Yahoo Finance 5-minute candles from{' '}
            {state
              ? new Date(state.start).toLocaleDateString('en-GB', { ...IST, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
              : 'a past session'}
            . Not the live market. No real money.
          </p>
        </div>

        {state && (
          <div className="text-right tabular-nums" aria-live="off">
            <p className="text-[20px] font-semibold leading-none">
              {new Date(state.now).toLocaleTimeString('en-GB', { ...IST, hour: '2-digit', minute: '2-digit' })}
              <span className="ml-1 text-[11px] font-medium">IST</span>
            </p>
            <p className="mt-1 text-[11px]">{STATUS[state.status]} · candle {state.ticks} of {state.total_ticks}</p>
          </div>
        )}

        {state && (
          <div className="flex items-center gap-2">
            {status === 'READY' && (
              <Button size="sm" disabled={busy} onClick={() => act('start')}><Play className="h-3.5 w-3.5" />Start</Button>
            )}
            {status === 'RUNNING' && (
              <Button size="sm" disabled={busy} onClick={() => act('pause')}><Pause className="h-3.5 w-3.5" />Pause</Button>
            )}
            {status === 'PAUSED' && (
              <Button size="sm" disabled={busy} onClick={() => act('resume')}><Play className="h-3.5 w-3.5" />Resume</Button>
            )}
            {(status === 'RUNNING' || status === 'PAUSED') && (
              <Button size="sm" variant="outline" disabled={busy} onClick={() => act('stop')}><Square className="h-3.5 w-3.5" />Stop</Button>
            )}
            {(status === 'STOPPED' || status === 'FINISHED') && (
              <Button size="sm" variant="outline" disabled={busy} onClick={() => act('reset')}><RotateCcw className="h-3.5 w-3.5" />Start over</Button>
            )}
            <select aria-label="Replay speed" value={state.speed} disabled={busy}
                    onChange={(e) => act({ speed: Number(e.target.value) })}
                    className="h-8 rounded-md border border-[#E4E4E7] bg-white px-2 text-xs text-[#18181B]">
              {state.speeds.map((s) => <option key={s} value={s}>{s}× speed</option>)}
            </select>
          </div>
        )}
      </div>
      {state && (
        <div className="h-1 bg-amber-100">
          <div className="h-full bg-amber-500 transition-[width] duration-500" style={{ width: `${(state.ticks / state.total_ticks) * 100}%` }} />
        </div>
      )}
      {(problem || isError) && (
        <p role="alert" className="bg-[#FEF2F2] px-5 py-1.5 text-[12px] text-[#DC2626]">
          {isError ? 'The simulation is not responding. Check that its window is still open.' : problem}
        </p>
      )}
    </header>
  );
}
