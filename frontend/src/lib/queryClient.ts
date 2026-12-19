import { QueryClient } from '@tanstack/react-query';
import { ApiError, SESSION_EVENT } from '@/lib/api';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // a refusal (4xx) is an answer: only network and server failures are worth one retry
      retry: (count, error) => count < 1 && !(error instanceof ApiError && error.status >= 400 && error.status < 500),
      refetchOnWindowFocus: false,
      staleTime: 5_000,
    },
  },
});

// No cached record may survive a change of user.
window.addEventListener(SESSION_EVENT, () => queryClient.clear());
