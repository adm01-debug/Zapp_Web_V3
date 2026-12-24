import { useCallback, useEffect, useState } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { Loader2, Save, Users, Briefcase } from 'lucide-react';
import { clearCrmConfigCache } from '@/hooks/useSyncToCRM';

type Provider = 'custom_cloud';

/** Formato devolvido por rpc_get_crm_sync_config (jsonb, sem secrets). */
interface ProviderRow {
  provider: string;
  enabled: boolean;
  settings: Record<string, string> | null;
}

/** Mesmo tipo Json do client Supabase — rpc aceita exatamente isto em settings. */
type CrmSettings = { [key: string]: string };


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
 * Tela do CRM PROPRIO da Promo (substituto do Bitrix24).
 *
 * A configuracao gravada aqui vive em zapp.crm_sync_config (provider
 * custom_cloud, via RPC versionada) e e a MESMA lida pela edge zapp-crm-sync.
 *
 * Regra de ouro SIM-CRM: NENHUM campo desta tela carrega segredo. O token do
 * CRM proprio (CUSTOM_CLOUD_CRM_TOKEN) fica em env da edge. O que se grava em
 * settings e apenas config nao-secreta (base_url).
 */
export function CrmPromoIntegrationView() {
  const [loadingConfig, setLoadingConfig] = useState(true);
  const [saving, setSaving] = useState(false);

  const [cloudEnabled, setCloudEnabled] = useState(false);
  const [cloudBaseUrl, setCloudBaseUrl] = useState('');

  const loadConfig = useCallback(async () => {
    setLoadingConfig(true);
    try {
      const { data, error } = await supabase.rpc('rpc_get_crm_sync_config');
      if (error) throw error;

      const rows = parseProviderRows(data);
      const cloud = rows.find((r) => r?.provider === 'custom_cloud');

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

  const saveProvider = async (provider: Provider, enabled: boolean, settings: CrmSettings) => {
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
    const baseUrl = cloudBaseUrl.trim();
    if (cloudEnabled && !baseUrl) {
      toast.error('Informe a URL base do CRM proprio para habilitar');
      return;
    }

    setSaving(true);
    try {
      await saveProvider('custom_cloud', cloudEnabled, baseUrl ? { base_url: baseUrl } : {});
      toast.success('Configuracao de CRM salva');
    } catch (err) {
      const message = (err as { message?: string })?.message ?? 'erro desconhecido';
      toast.error(`Falha ao salvar: ${message}`);
    } finally {
      setSaving(false);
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
          CRM Promo
          {cloudEnabled && <Badge variant="default" className="bg-success">CRM proprio ativo</Badge>}
        </h2>
        <p className="text-muted-foreground text-sm mt-1">
          Para onde as conversas do Zapp sao sincronizadas. O CRM proprio substitui o
          Bitrix24 em todo o ecossistema Promo.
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
                <p className="text-sm font-medium">Leads</p>
                <p className="text-xs text-muted-foreground">Conversoes do WhatsApp viram lead</p>
              </div>
            </div>
            <div className="flex items-start gap-3 p-3 rounded-lg bg-muted/30">
              <Briefcase className="w-5 h-5 text-primary mt-0.5" />
              <div>
                <p className="text-sm font-medium">Sincronizacao</p>
                <p className="text-xs text-muted-foreground">POST /api/crm/leads a cada conversa</p>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

    </div>
  );
}