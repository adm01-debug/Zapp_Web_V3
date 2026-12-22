import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';

const mockFunctionsInvoke = vi.hoisted(() => vi.fn());

vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    functions: { invoke: (...args: unknown[]) => mockFunctionsInvoke(...args) },
  },
}));

vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock('@/lib/logger');

import { useBitrixApi } from '@/hooks/useBitrixApi';

describe('useBitrixApi', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockFunctionsInvoke.mockResolvedValue({ data: { success: true }, error: null });
  });

  it('initializes with loading false', () => {
    const { result } = renderHook(() => useBitrixApi());
    expect(result.current.loading).toBe(false);
  });

  it('initializes with error null', () => {
    const { result } = renderHook(() => useBitrixApi());
    expect(result.current.error).toBeNull();
  });

  // Lead operations
  it('exposes listLeads function', () => {
    const { result } = renderHook(() => useBitrixApi());
    expect(typeof result.current.listLeads).toBe('function');
  });

  it('exposes getLead function', () => {
    const { result } = renderHook(() => useBitrixApi());
    expect(typeof result.current.getLead).toBe('function');
  });

  it('exposes createLead function', () => {
    const { result } = renderHook(() => useBitrixApi());
    expect(typeof result.current.createLead).toBe('function');
  });

  it('exposes updateLead function', () => {
    const { result } = renderHook(() => useBitrixApi());
    expect(typeof result.current.updateLead).toBe('function');
  });

  it('exposes deleteLead function', () => {
    const { result } = renderHook(() => useBitrixApi());
    expect(typeof result.current.deleteLead).toBe('function');
  });

  // Contact operations
  it('exposes listContacts function', () => {
    const { result } = renderHook(() => useBitrixApi());
    expect(typeof result.current.listContacts).toBe('function');
  });

  it('exposes getContact function', () => {
    const { result } = renderHook(() => useBitrixApi());
    expect(typeof result.current.getContact).toBe('function');
  });

  it('exposes createContact function', () => {
    const { result } = renderHook(() => useBitrixApi());
    expect(typeof result.current.createContact).toBe('function');
  });

  // Deal operations
  it('exposes listDeals function', () => {
    const { result } = renderHook(() => useBitrixApi());
    expect(typeof result.current.listDeals).toBe('function');
  });

  it('exposes getDeal function', () => {
    const { result } = renderHook(() => useBitrixApi());
    expect(typeof result.current.getDeal).toBe('function');
  });

  it('exposes createDeal function', () => {
    const { result } = renderHook(() => useBitrixApi());
    expect(typeof result.current.createDeal).toBe('function');
  });

  // Telephony
  it('exposes registerCall function', () => {
    const { result } = renderHook(() => useBitrixApi());
    expect(typeof result.current.registerCall).toBe('function');
  });

  it('exposes finishCall function', () => {
    const { result } = renderHook(() => useBitrixApi());
    expect(typeof result.current.finishCall).toBe('function');
  });

  it('exposes attachCallRecord function', () => {
    const { result } = renderHook(() => useBitrixApi());
    expect(typeof result.current.attachCallRecord).toBe('function');
  });

  // Sync
  it('exposes syncContactsFromBitrix function', () => {
    const { result } = renderHook(() => useBitrixApi());
    expect(typeof result.current.syncContactsFromBitrix).toBe('function');
  });

  it('exposes pushContactToBitrix function', () => {
    const { result } = renderHook(() => useBitrixApi());
    expect(typeof result.current.pushContactToBitrix).toBe('function');
  });

  it('exposes createLeadFromConversation function', () => {
    const { result } = renderHook(() => useBitrixApi());
    expect(typeof result.current.createLeadFromConversation).toBe('function');
  });

  it('listLeads calls edge function', async () => {
    const { result } = renderHook(() => useBitrixApi());
    await act(async () => {
      await result.current.listLeads();
    });
    expect(mockFunctionsInvoke).toHaveBeenCalledWith(
      'bitrix-api',
      expect.objectContaining({
        body: expect.objectContaining({ action: 'list', entityType: 'lead' }),
      })
    );
  });

  // Regressão: o hook mandava 'getLead'/'listContacts'/'createDeal'..., que não
  // existem no enum bitrix-api@v1 e caíam em "Ação não suportada" na edge.
  const CONTRACT_ACTIONS = [
    'list', 'get', 'create', 'update', 'delete',
    'register_call', 'finish_call', 'attach_record',
    'sync_contacts', 'push_contact', 'create_lead_from_conversation',
  ];

  it('toda ação enviada existe no enum do contrato bitrix-api@v1', async () => {
    const { result } = renderHook(() => useBitrixApi());
    await act(async () => {
      await result.current.listLeads();
      await result.current.getLead('1');
      await result.current.createLead({ title: 'x' });
      await result.current.updateLead('1', { title: 'x' });
      await result.current.deleteLead('1');
      await result.current.listContacts();
      await result.current.getContact('1');
      await result.current.createContact({ name: 'x' });
      await result.current.listDeals();
      await result.current.getDeal('1');
      await result.current.createDeal({ title: 'x' });
      await result.current.registerCall({ phoneNumber: '5511999999999' });
      await result.current.finishCall('c1');
      await result.current.attachCallRecord('c1', 'https://x/y.mp3');
      await result.current.syncContactsFromBitrix();
      await result.current.pushContactToBitrix('1');
      await result.current.createLeadFromConversation('1');
    });

    const actions = mockFunctionsInvoke.mock.calls.map(
      (call) => (call[1] as { body: { action: string } }).body.action
    );
    expect(actions).toHaveLength(17);
    for (const action of actions) expect(CONTRACT_ACTIONS).toContain(action);
  });

  it('getLead envia entityId, não id solto', async () => {
    const { result } = renderHook(() => useBitrixApi());
    await act(async () => {
      await result.current.getLead('42');
    });
    expect(mockFunctionsInvoke).toHaveBeenCalledWith(
      'bitrix-api',
      expect.objectContaining({
        body: { action: 'get', entityType: 'lead', entityId: '42' },
      })
    );
  });

  it('handles invoke error', async () => {
    mockFunctionsInvoke.mockResolvedValue({ data: null, error: { message: 'Network error' } });
    const { result } = renderHook(() => useBitrixApi());
    await act(async () => {
      await result.current.listLeads();
    });
    expect(result.current.error).toBe('Network error');
  });

  it('handles response error', async () => {
    mockFunctionsInvoke.mockResolvedValue({ data: { error: 'Auth failed' }, error: null });
    const { result } = renderHook(() => useBitrixApi());
    await act(async () => {
      await result.current.listLeads();
    });
    expect(result.current.error).toBe('Auth failed');
  });

  it('sets loading during API call', async () => {
    let resolvePromise: (value: unknown) => void;
    mockFunctionsInvoke.mockReturnValue(
      new Promise((r) => {
        resolvePromise = r;
      })
    );
    const { result } = renderHook(() => useBitrixApi());

    act(() => {
      result.current.listLeads();
    });
    expect(result.current.loading).toBe(true);

    await act(async () => {
      resolvePromise!({ data: { success: true }, error: null });
    });
    expect(result.current.loading).toBe(false);
  });
});
