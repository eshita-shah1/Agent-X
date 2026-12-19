import { create } from 'zustand';
import type { LiveTimeframe } from '@/hooks/useLiveMarket';

// Interface state only. Everything that comes from the backend lives in the React Query cache (hooks/).

export interface ToastMessage {
  id: string;
  title: string;
  description?: string;
  variant?: 'default' | 'success' | 'warning' | 'destructive';
}

interface AppState {
  sidebarCollapsed: boolean;
  mobileNavOpen: boolean;
  selectedInstrumentId: number | null;
  chartTimeframe: LiveTimeframe;
  toasts: ToastMessage[];

  toggleSidebar: () => void;
  setMobileNavOpen: (open: boolean) => void;
  selectInstrument: (id: number) => void;
  setChartTimeframe: (tf: LiveTimeframe) => void;
  pushToast: (toast: Omit<ToastMessage, 'id'>) => void;
  dismissToast: (id: string) => void;
}

export const useAppStore = create<AppState>((set, get) => ({
  sidebarCollapsed: false,
  mobileNavOpen: false,
  selectedInstrumentId: null,
  chartTimeframe: '5m',
  toasts: [],

  toggleSidebar: () => set((state) => ({ sidebarCollapsed: !state.sidebarCollapsed })),
  setMobileNavOpen: (open) => set({ mobileNavOpen: open }),
  selectInstrument: (id) => set({ selectedInstrumentId: id }),
  setChartTimeframe: (tf) => set({ chartTimeframe: tf }),

  pushToast: (toast) => {
    const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    set((state) => ({ toasts: [...state.toasts.slice(-3), { ...toast, id }] }));
    setTimeout(() => get().dismissToast(id), 6000);
  },
  dismissToast: (id) => set((state) => ({ toasts: state.toasts.filter((t) => t.id !== id) })),
}));
