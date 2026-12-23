import { useCallback, useEffect, useState } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { Loader2, RefreshCw, Save, Users, Briefcase, Phone } from 'lucide-react';
import { useBitrixApi } from '@/hooks/useBitrixApi';
import { clearCrmConfigCache } from '@/hooks/useSyncToCRM';

type Provider = 'bitrix24' | 'custom_cloud';

/** Formato devolvido por rpc_get_crm_sync_config (jsonb, sem secrets). */
interface ProviderRow {
  provider: string;
  enabled: boolean;
  settings: Record<string, string> | null;
}

type JsonObject = Record<string, unknown>;

function asSettingsObject(value: ProviderRow['settings']): Record<string, string> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  return value;
}

/** rpc_get_crm_sync_config devolve jsonb[] — normaliza sem cast de ponte. */
function parseProviderRows(data: unknown): ProviderRow[] {
  if (!Array.isArray(data)) return [];
  return data.flatMap((row) => {
    if (!row || typeof row !== 'object') return [];
    const r = row as ProviderRow;
    if (typeof r.provider !== 'string' || typeof r.enabled !== 'boolean') return [];
    let settings: Record<string, string> | null = null;
    if (r.settings && typeof r.settings === 'object' && !Array.isArray(r.settings)) {
      settings = {};
      for (const [k, v] of Object.entries(r.settings)) {
        if (typeof v === 'string') settings[k] = v;
      }
    }
    return [{ provider: r.provider, enabled: r.enabled, settings }];
  });
}

/**
 * Tela de CRM das Integracoes.
 *
 * A configuracao gravada aqui vive em zapp.crm_sync_config (via RPC versionada)
 * e e a MESMA lida pela edge zapp-crm-sync — antes desta correcao os campos de
 * webhook/dominio do Bitrix24 eram decorativos (a edge le BITRIX_WEBHOOK_URL
 * da env) e o operador salvava algo que nao ia a lugar nenhum.
 *
 * Regra de ouro SIM-CRM: NENHUM campo desta tela carrega segredo. O webhook do
 * Bitrix e o token do CRM proprio ficam em env da edge. O que se grava em
 * settings e apenas config nao-secreta (dominio para exibicao, base_url).
 */
export function BitrixIntegrationView() {
  const [loadingConfig, setLoadingConfig] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [connectionStatus, setConnectionStatus] = useState<'idle' | 'connected' | 'error'>('idle');

  const [bitrixEnabled, setBitrixEnabled] = useState(false);
  const [bitrixDomain, setBitrixDomain] = useState('');
  const [cloudEnabled, setCloudEnabled] = useState(false);
  const [cloudBaseUrl, setCloudBaseUrl] = useState('');

  const { syncContactsFromBitrix, loading: syncLoading } = useBitrixApi();

  const loadConfig = useCallback(async () => {
    setLoadingConfig(true);
    try {
      const { data, error } = await supabase.rpc('rpc_get_crm_sync_config');
      if (error) throw error;

      const rows = (Array.isArray(data) ? data : []) as ProviderRow[];
      const bitrix = rows.find((r) => r?.provider === 'bitrix24');
      const cloud = rows.find((r) => r?.provider === 'custom_cloud');

      setBitrixEnabled(bitrix?.enabled === true);
      const bDomain = bitrix?.settings?.domain;
      setBitrixDomain(typeof bDomain === 'string' ? bDomain : '');

      setCloudEnabled(cloud?.enabled === true);
      const cBase = cloud?.settings?.base_url;
      setCloudBaseUrl(typeof cBase === 'string' ? cBase : '');
    } catch {
      toast.error('Nao foi possivel carregar a configuracao de CRM');
    } finally {
      setLoadingConfig(false);
    }
  }, []);

  useEffect(() => {
    void loadConfig();
  }, [loadConfig]);

  const saveProvider = async (provider: Provider, enabled: boolean, settings: Record<string, unknown>) => {
    const { error } = await supabase.rpc('rpc_upsert_crm_sync_config', {
      p_provider: provider,
      p_enabled: enabled,
      p_settings: settings,
    });
    if (error) throw error;

    // Sem invalidar, os componentes com useSyncToCRM ficariam ate 5min com o
    // isConfigured antigo (cache module-level).
    clearCrmConfigCache();
  };

  const handleSave = async () => {
    const domain = bitrixDomain.trim();
    if (bitrixEnabled && !domain) {
      toast.error('Informe o dominio do Bitrix24 para habilitar');
      return;
    }
    const baseUrl = cloudBaseUrl.trim();
    if (cloudEnabled && !baseUrl) {
      toast.error('Informe a URL base do CRM proprio para habilitar');
      return;
    }

    setSaving(true);
    try {
      await saveProvider('bitrix24', bitrixEnabled, domain ? { domain } : {});
      await saveProvider('custom_cloud', cloudEnabled, baseUrl ? { base_url: baseUrl } : {});
      toast.success('Configuracao de CRM salva');
    } catch (err) {
      const message = (err as { message?: string })?.message ?? 'erro desconhecido';
      toast.error(`Falha ao salvar: ${message}`);
    } finally {
      setSaving(false);
    }
  };

  const handleTestConnection = async () => {
    setTesting(true);
    setConnectionStatus('idle');

    try {
      const { data, error } = await supabase.functions.invoke('bitrix-api', {
        body: { action: 'list', entityType: 'lead', filters: { LIMIT: 1 } },
      });

      if (error || data?.error) {
        setConnectionStatus('error');
        toast.error('Falha na conexao com Bitrix24');
      } else {
        setConnectionStatus('connected');
        toast.success('Conexao com Bitrix24 estabelecida!');
      }
    } catch {
      setConnectionStatus('error');
      toast.error('Erro ao testar conexao');
    } finally {
      setTesting(false);
    }
  };

  const handleSyncContacts = async () => {
    const result = await syncContactsFromBitrix();
    if (!result) {
      toast.error('Erro ao sincronizar contatos');
    }
  };

  if (loadingConfig) {
    return (
      <div className="flex items-center justify-center p-12" role="status" aria-label="Carregando configuracao de CRM">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="space-y-6 p-6 max-w-3xl mx-auto">
      <div>
        <h2 className="font-display text-xl font-bold text-foreground flex items-center gap-2">
          CRM
          {bitrixEnabled && <Badge variant="default" className="bg-success">Bitrix24 ativo</Badge>}
          {cloudEnabled && <Badge variant="default" className="bg-success">CRM proprio ativo</Badge>}
          {connectionStatus === 'connected' && <Badge variant="default" className="bg-success">Conectado</Badge>}
          {connectionStatus === 'error' && <Badge variant="destructive">Erro</Badge>}
        </h2>
        <p className="text-muted-foreground text-sm mt-1">
          Escolha para onde as conversas do Zapp sao sincronizadas: o CRM proprio ou o Bitrix24.
          Pode-se manter os dois ativos durante a migracao.
        </p>
      </div>

      <Card className="border-secondary/30">
        <CardHeader>
          <CardTitle className="text-base">CRM proprio</CardTitle>
          <CardDescription className="text-xs">
            Sistema interno da Promo. O token de acesso fica na variavel de ambiente
            CUSTOM_CLOUD_CRM_TOKEN da edge — nunca nesta tela.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-center justify-between gap-4">
            <Label htmlFor="cloud-enabled">Sincronizar conversas com o CRM proprio</Label>
            <Switch id="cloud-enabled" checked={cloudEnabled} onCheckedChange={setCloudEnabled} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="cloud-base-url">URL base do CRM</Label>
            <Input
              id="cloud-base-url"
              placeholder="https://crm.suapromo.com.br"
              value={cloudBaseUrl}
              onChange={(e) => setCloudBaseUrl(e.target.value)}
            />
            <p className="text-xs text-muted-foreground">
              Recebe POST /api/crm/leads. Sem URL valida, a sincronizacao responde "configuracao invalida".
            </p>
          </div>
        </CardContent>
      </Card>

      <Card className="border-secondary/30">
        <CardHeader>
          <CardTitle className="text-base">Bitrix24</CardTitle>
          <CardDescription className="text-xs">
            Em desativacao no ecossistema. A URL do webhook fica na variavel de ambiente
            BITRIX_WEBHOOK_URL da edge — nao e configurada por aqui.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-center justify-between gap-4">
            <Label htmlFor="bitrix-enabled">Sincronizar conversas com o Bitrix24</Label>
            <Switch id="bitrix-enabled" checked={bitrixEnabled} onCheckedChange={setBitrixEnabled} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="domain">Dominio Bitrix24</Label>
            <Input
              id="domain"
              placeholder="seudominio.bitrix24.com.br"
              value={bitrixDomain}
              onChange={(e) => setBitrixDomain(e.target.value)}
            />
            <p className="text-xs text-muted-foreground">Usado apenas para identificacao na tela.</p>
          </div>
          <Button variant="outline" onClick={handleTestConnection} disabled={testing}>
            {testing ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <RefreshCw className="w-4 h-4 mr-2" />}
            Testar Conexao
          </Button>
        </CardContent>
      </Card>

      <div className="flex justify-end">
        <Button onClick={handleSave} disabled={saving}>
          {saving ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Save className="w-4 h-4 mr-2" />}
          Salvar Configuracao
        </Button>
      </div>

      <Card className="border-secondary/30">
        <CardHeader>
          <CardTitle className="text-base">Funcionalidades Disponiveis</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="flex items-start gap-3 p-3 rounded-lg bg-muted/30">
              <Users className="w-5 h-5 text-primary mt-0.5" />
              <div>
                <p className="text-sm font-medium">CRM</p>
                <p className="text-xs text-muted-foreground">Leads, contatos e negocios</p>
              </div>
            </div>
            <div className="flex items-start gap-3 p-3 rounded-lg bg-muted/30">
              <Phone className="w-5 h-5 text-primary mt-0.5" />
              <div>
                <p className="text-sm font-medium">Telefonia</p>
                <p className="text-xs text-muted-foreground">Registro e gravacao de chamadas</p>
              </div>
            </div>
            <div className="flex items-start gap-3 p-3 rounded-lg bg-muted/30">
              <Briefcase className="w-5 h-5 text-primary mt-0.5" />
              <div>
                <p className="text-sm font-medium">Sincronizacao</p>
                <p className="text-xs text-muted-foreground">Sync bidirecional de dados</p>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      <Card className="border-secondary/30">
        <CardHeader>
          <CardTitle className="text-base">Acoes Rapidas</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <Button variant="outline" className="w-full justify-start" onClick={handleSyncContacts} disabled={syncLoading}>
            {syncLoading ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <RefreshCw className="w-4 h-4 mr-2" />}
            Sincronizar Contatos do Bitrix24
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}