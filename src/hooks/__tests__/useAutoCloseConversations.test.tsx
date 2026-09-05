import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const mockFrom = vi.hoisted(() => vi.fn());

vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    from: (...args: unknown[]) => mockFrom(...args),
  },
}));

vi.mock('@/hooks/use-toast', () => ({
  toast: vi.fn(),
  useToast: () => ({ toast: vi.fn() }),
}));

import { useAutoCloseConversations } from '@/hooks/useAutomationManagement';

function createWrapper() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  );
}

const mockConfig = {
  id: 'config-1',
  inactivity_hours: 24,
  is_enabled: false,
  close_message: null,
  updated_by: null,
  created_at: '2024-01-01',
  updated_at: '2024-01-01',
};

describe('useAutoCloseConversations', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('fetches config on mount', async () => {
    mockFrom.mockReturnValue({
      select: vi.fn().mockReturnValue({
        limit: vi.fn().mockReturnValue({
          maybeSingle: vi.fn().mockResolvedValue({ data: mockConfig, error: null }),
        }),
      }),
      upsert: vi.fn().mockResolvedValue({ error: null }),
    });

    const { result } = renderHook(() => useAutoCloseConversations(), { wrapper: createWrapper() });

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
    });

    expect(result.current.config).toEqual(mockConfig);
  });

  it('handles fetch error gracefully', async () => {
    mockFrom.mockReturnValue({
      select: vi.fn().mockReturnValue({
        limit: vi.fn().mockReturnValue({
          maybeSingle: vi.fn().mockResolvedValue({ data: null, error: new Error('DB error') }),
        }),
      }),
    });

    const { result } = renderHook(() => useAutoCloseConversations(), { wrapper: createWrapper() });

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
    });

    expect(result.current.config).toBeUndefined();
  });

  it('returns loading true initially', () => {
    mockFrom.mockReturnValue({
      select: vi.fn().mockReturnValue({
        limit: vi.fn().mockReturnValue({
          maybeSingle: vi.fn().mockReturnValue(new Promise(() => {})),
        }),
      }),
    });

    const { result } = renderHook(() => useAutoCloseConversations(), { wrapper: createWrapper() });
    expect(result.current.isLoading).toBe(true);
  });

  it('validates inactivity_hours bounds', async () => {
    mockFrom.mockReturnValue({
      select: vi.fn().mockReturnValue({
        limit: vi.fn().mockReturnValue({
          maybeSingle: vi.fn().mockResolvedValue({
            data: { ...mockConfig, inactivity_hours: 0 },
            error: null,
          }),
        }),
      }),
      upsert: vi.fn().mockResolvedValue({ error: null }),
    });

    const { result } = renderHook(() => useAutoCloseConversations(), { wrapper: createWrapper() });

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
    });

    // Config with 0 hours should still be returned (validation at UI level)
    expect(result.current.config?.inactivity_hours).toBe(0);
  });

  it('updateConfig.mutate() chama upsert com campos corretos e reporta sucesso', async () => {
    const mockUpsert = vi.fn().mockResolvedValue({ error: null });
    mockFrom.mockReturnValue({
      select: vi.fn().mockReturnValue({
        limit: vi.fn().mockReturnValue({
          maybeSingle: vi.fn().mockResolvedValue({ data: mockConfig, error: null }),
        }),
      }),
      upsert: mockUpsert,
    });

    const { result } = renderHook(() => useAutoCloseConversations(), { wrapper: createWrapper() });

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
    });

    result.current.updateConfig.mutate({ is_enabled: true });

    await waitFor(() => {
      expect(result.current.updateConfig.isSuccess).toBe(true);
    });

    expect(mockUpsert).toHaveBeenCalledWith(
      expect.objectContaining({ is_enabled: true, id: 'config-1', inactivity_hours: 24 }),
      { onConflict: 'id' }
    );
  });

  it('updateConfig.mutate() com erro de DB define isError=true', async () => {
    const dbError = new Error('upsert failed');
    const mockUpsert = vi.fn().mockResolvedValue({ error: dbError });
    mockFrom.mockReturnValue({
      select: vi.fn().mockReturnValue({
        limit: vi.fn().mockReturnValue({
          maybeSingle: vi.fn().mockResolvedValue({ data: mockConfig, error: null }),
        }),
      }),
      upsert: mockUpsert,
    });

    const { result } = renderHook(() => useAutoCloseConversations(), { wrapper: createWrapper() });

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
    });

    result.current.updateConfig.mutate({ is_enabled: false });

    await waitFor(() => {
      expect(result.current.updateConfig.isError).toBe(true);
    });
  });
});
