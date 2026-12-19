import { useEffect, useRef } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { setSimulatedClock } from '@/lib/clock';

export type ReplayStatus = 'READY' | 'RUNNING' | 'PAUSED' | 'STOPPED' | 'FINISHED' | 'RESETTING';
export type ReplayAction = 'start' | 'pause' | 'resume' | 'stop' | 'reset';

export interface ReplayState {
  status: ReplayStatus;
  session_date: string;
  now: string;
  start: string;
  end: string;
  speed: number;
  speeds: number[];
  ticks: number;
  total_ticks: number;
  error: string | null;
}

const KEY = ['replay'];

/** The replay's state, read every second. Pages refresh whenever a new candle has been processed. */
export function useReplay() {
  const client = useQueryClient();
  const query = useQuery({ queryKey: KEY, queryFn: () => api.get<ReplayState>('/demo/state'), refetchInterval: 1_000, staleTime: 0 });
  const state = query.data;
  if (state) setSimulatedClock(new Date(state.now).getTime(), state.status === 'RUNNING' ? state.speed : 0);
  const step = state && `${state.status}:${state.ticks}`;
  const seen = useRef<string>();
  useEffect(() => {
    if (step && seen.current && seen.current !== step) {
      void client.invalidateQueries({ predicate: (q) => q.queryKey[0] !== KEY[0] && q.queryKey[0] !== 'me' });
    }
    seen.current = step;
  }, [client, step]);
  return query;
}

export function useReplayControl() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (action: ReplayAction | { speed: number }) =>
      typeof action === 'string' ? api.post<ReplayState>(`/demo/${action}`) : api.post<ReplayState>('/demo/speed', action),
    onSuccess: (state, action) => {
      if (action === 'reset') window.location.assign('/simulation'); // nothing from the earlier run may remain
      else client.setQueryData(KEY, state);
    },
  });
}
