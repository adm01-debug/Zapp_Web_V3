import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  clearCache: vi.fn(),
  syncContacts: vi.fn(),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
}));

vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    rpc: mocks.rpc,
    functions: { invoke: vi.fn().mockResolvedValue({ data: {}, error: null }) },
  },
}));
vi.mock('@/hooks/useSyncToCRM', () => ({ clearCrmConfigCache: mocks.clearCache }));
vi.mock('sonner', () => ({
  toast: { success: mocks.toastSuccess, error: mocks.toastError },
}));

import { CrmPromoIntegrationView } from '../CrmPromoIntegrationView';

/** Localiza a RPC por nome (as duas passam pelo mesmo mock). */
function rpcCalls(name: string) {
  return mocks.rpc.mock.calls.filter((c) => c[0] === name);
}

describe('CrmPromoIntegrationView ? CRM proprio (substituto do Bitrix24)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.rpc.mockResolvedValue({ data: [], error: null });
  });

  it('carrega a config existente nos campos', async () => {
    mocks.rpc.mockResolvedValue({
      data: [
        { provider: 'bitrix24', enabled: true, settings: { domain: 'promo.bitrix24.com.br' } },
        { provider: 'custom_cloud', enabled: false, settings: { base_url: 'https://crm.suapromo.com.br' } },
      ],
      error: null,
    });

    render(<CrmPromoIntegrationView />);

    expect(await screen.findByDisplayValue('https://crm.suapromo.com.br')).toBeInTheDocument();
    // A tela do CRM proprio nao expoe mais configuracao do Bitrix24.
    expect(screen.queryByDisplayValue('promo.bitrix24.com.br')).not.toBeInTheDocument();
    expect(rpcCalls('rpc_get_crm_sync_config')).toHaveLength(1);
  });

  it('salva o CRM proprio e invalida o cache do isConfigured', async () => {
    const user = userEvent.setup();
    render(<CrmPromoIntegrationView />);

    await screen.findByLabelText(/URL base do CRM/);
    await user.type(screen.getByLabelText(/URL base do CRM/), 'https://crm.suapromo.com.br');

    const [cloudSwitch] = screen.getAllByRole('switch');
    await user.click(cloudSwitch);
    await user.click(screen.getByRole('button', { name: /Salvar Configuracao/i }));

    await waitFor(() => expect(rpcCalls('rpc_upsert_crm_sync_config')).toHaveLength(1));

    // Apenas o provider do CRM proprio e gravado ? nunca segredo em settings.
    expect(rpcCalls('rpc_upsert_crm_sync_config')[0][1]).toEqual({
      p_provider: 'custom_cloud',
      p_enabled: true,
      p_settings: { base_url: 'https://crm.suapromo.com.br' },
    });
    // Bitrix fica desabilitado e sem dominio: settings vazio, nunca com segredo.
    expect(payloads).toContainEqual({ p_provider: 'bitrix24', p_enabled: false, p_settings: {} });

    expect(mocks.clearCache).toHaveBeenCalled();
    expect(mocks.toastSuccess).toHaveBeenCalled();
  });

  it('ignora linhas malformadas da RPC em vez de quebrar a tela', async () => {
    mocks.rpc.mockResolvedValue({
      data: [
        null,
        'lixo',
        { provider: 42, enabled: true, settings: {} },
        { provider: 'bitrix24', enabled: 'sim', settings: {} },
        { provider: 'custom_cloud', enabled: false, settings: { base_url: 'https://crm.suapromo.com.br' } },
      ],
      error: null,
    });

    render(<CrmPromoIntegrationView />);

    // As linhas invalidas somem; so a valida de custom_cloud alimenta a tela.
    expect(await screen.findByDisplayValue('https://crm.suapromo.com.br')).toBeInTheDocument();
    expect(screen.queryByText('CRM proprio ativo')).not.toBeInTheDocument();
  });

  it('nao salva custom_cloud habilitado sem URL base', async () => {
    const user = userEvent.setup();
    render(<CrmPromoIntegrationView />);

    await screen.findByLabelText(/URL base do CRM/);
    const [cloudSwitch] = screen.getAllByRole('switch');
    await user.click(cloudSwitch);
    await user.click(screen.getByRole('button', { name: /Salvar Configuracao/i }));

    expect(rpcCalls('rpc_upsert_crm_sync_config')).toHaveLength(0);
    expect(mocks.toastError).toHaveBeenCalledWith(expect.stringContaining('URL base'));
  });

  it('surfaca o erro da RPC em vez de fingir sucesso', async () => {
    const user = userEvent.setup();
    render(<CrmPromoIntegrationView />);

    await screen.findByLabelText(/URL base do CRM/);
    mocks.rpc.mockResolvedValue({ data: null, error: { message: 'provider invalido' } });

    await user.click(screen.getByRole('button', { name: /Salvar Configuracao/i }));

    await waitFor(() =>
      expect(mocks.toastError).toHaveBeenCalledWith(expect.stringContaining('provider invalido')),
    );
    expect(mocks.toastSuccess).not.toHaveBeenCalled();
  });
});