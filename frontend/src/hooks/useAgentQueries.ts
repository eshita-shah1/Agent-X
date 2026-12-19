import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError, api, apiRequest } from '@/lib/api';
import { invalidateTrading } from '@/hooks/useTrading';
import type {
  AgentAction,
  AgentConfig,
  AgentConfigRequest,
  AgentDecision,
  AgentEvent,
  AgentStatusResponse,
} from '@/types/agent';

// The agent's persisted state, re-read from the backend every 15 s. A transition is shown only once the backend
// reports it: the buttons trigger requests, the panel renders whatever GET /agent/status returns.

export function useAgentStatusQuery(token: string | null) {
  return useQuery({
    queryKey: ['agent', 'status', token],
    queryFn: () => apiRequest<AgentStatusResponse>('/agent/status', { token }),
    enabled: Boolean(token),
    refetchInterval: 15_000,
    retry: false,
  });
}

export function useAgentDecisionsQuery(token: string | null, enabled: boolean) {
  return useQuery({
    queryKey: ['agent', 'decisions', token],
    queryFn: () => apiRequest<AgentDecision[]>('/agent/decisions?limit=10', { token }),
    enabled: Boolean(token) && enabled,
    refetchInterval: 15_000,
    retry: false,
  });
}

export function useAgentEventsQuery(token: string | null, enabled: boolean) {
  return useQuery({
    queryKey: ['agent', 'events', token],
    queryFn: () => apiRequest<AgentEvent[]>('/agent/events?limit=10', { token }),
    enabled: Boolean(token) && enabled,
    refetchInterval: 15_000,
    retry: false,
  });
}

/** The latest saved configuration; null when none was ever saved. */
export function useAgentConfigQuery() {
  return useQuery({
    queryKey: ['agent', 'config'],
    queryFn: () =>
      api.get<AgentConfig>('/agent/config').catch((e) => {
        if (e instanceof ApiError && e.status === 404) return null;
        throw e;
      }),
  });
}

export function useSaveAgentConfigMutation() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: AgentConfigRequest) =>
      api.put<{ config: AgentConfig; created: boolean }>('/agent/config', body),
    onSettled: () => invalidateTrading(client),
  });
}

export function useAgentActionMutation(token: string | null) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (action: AgentAction) =>
      apiRequest<AgentStatusResponse>(`/agent/${action}`, { method: 'POST', token }),
    onSettled: () => invalidateTrading(client),
  });
}

interface KillSwitchChange {
  engage: boolean;
  reason: string;
  agentConfigured: boolean;
}

// One switch, stored by the risk engine. Engaged through the agent endpoint it also pauses the agent; an account without
// an agent uses the risk endpoint. Releasing never restarts the agent (decision D11).
export function useKillSwitchMutation() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ engage, reason, agentConfigured }: KillSwitchChange): Promise<unknown> =>
      engage && agentConfigured
        ? api.post('/agent/kill-switch', { reason })
        : api.post('/risk/kill-switch', { engaged: engage, reason }),
    onSettled: () => invalidateTrading(client),
  });
}
