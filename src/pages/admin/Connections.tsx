import { useState, useEffect, useRef } from 'react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Switch } from '@/components/ui/switch';
import {
  Database,
  Globe,
  Webhook,
  Cpu,
  Plus,
  Settings,
  Save,
  Trash2,
  RefreshCw,
  AlertCircle,
  ExternalLink,
  ShieldCheck,
  Link,
  Loader2,
  Activity,
} from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { MCP_SERVER_URL } from '@/pages/admin/useConnections';
import { safeClient, safeFrom } from '@/integrations/supabase/safeClient';
import { toast } from '@/hooks/use-toast';
import { runConnectionDiagnostics } from '@/lib/diagnostics';
import { getLogger } from '@/lib/logger';
import { clearCrmConfigCache } from '@/hooks/useSyncToCRM';

const log = getLogger('Connections');
import { motion, AnimatePresence } from '@/components/ui/motion';

interface SystemConnection {
  id: string;
  name: string;
  provider: string;
  config: { url?: string; anon_key?: string };
  is_active: boolean;
  created_by?: string;
  created_at?: string;
  updated_at?: string;
}

interface SystemConnectionPayload {
  name: string;
  provider: string;
  config: { url: string; anon_key: string };
  is_active: boolean;
  created_by?: string;
}

const APP_ENV = (import.meta.env.VITE_APP_ENV || 'production') as
  'development' | 'staging' | 'production';

const getInitialConfig = () => {
  switch (APP_ENV) {
    case 'development':
      return {
        url:
          import.meta.env.VITE_DEV_EXTERNAL_SUPABASE_URL || 'https://supabase-dev.atomicabr.com.br',
        key: import.meta.env.VITE_DEV_EXTERNAL_SUPABASE_ANON_KEY || '',
      };
    case 'staging':
      return {
        url:
          import.meta.env.VITE_STAGING_EXTERNAL_SUPABASE_URL ||
          'https://supabase-staging.atomicabr.com.br',
        key: import.meta.env.VITE_STAGING_EXTERNAL_SUPABASE_ANON_KEY || '',
      };
    default:
      return {
        url: import.meta.env.VITE_EXTERNAL_SUPABASE_URL || 'https://supabase.atomicabr.com.br',
        // Anon key must come from the environment — no hardcoded JWT fallback (secret hygiene).
        key: import.meta.env.VITE_EXTERNAL_SUPABASE_ANON_KEY || '',
      };
  }
};

const initialConfig = getInitialConfig();
const DEFAULT_EXTERNAL_URL = initialConfig.url;
const DEFAULT_EXTERNAL_KEY = initialConfig.key;

export default function AdminConnectionsPage() {
  const [activeTab, setActiveTab] = useState('external-db');
  const [connections, setConnections] = useState<SystemConnection[]>([]);
  const [_loading, setLoading] = useState(true);

  const [externalUrl, setExternalUrl] = useState(DEFAULT_EXTERNAL_URL);
  const [externalKey, setExternalKey] = useState(DEFAULT_EXTERNAL_KEY);
  const [editOpen, setEditOpen] = useState(false);
  const [draftUrl, setDraftUrl] = useState(DEFAULT_EXTERNAL_URL);
  const [draftKey, setDraftKey] = useState(DEFAULT_EXTERNAL_KEY);
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [isAdmin, setIsAdmin] = useState<boolean | null>(null);

  // CRM proprio (provider custom_cloud de zapp.crm_sync_config) ? substitui o Bitrix24.
  const [crmCloudEnabled, setCrmCloudEnabled] = useState(false);
  const [crmCloudBaseUrl, setCrmCloudBaseUrl] = useState('');
  const [crmLoading, setCrmLoading] = useState(true);
  const [crmSaving, setCrmSaving] = useState(false);
  const redirectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const checkAdminStatus = async () => {
    try {
      const {
        data: { user },
        error: authError,
      } = await supabase.auth.getUser();

      if (authError) throw authError;

      setCurrentUserId(user?.id ?? null);
      if (user?.id) {
        const { data: roles, error: rolesError } = await safeFrom('user_roles')
          .select('role')
          .eq('user_id', user.id);

        if (rolesError) throw rolesError;

        const hasAccess = !!roles?.some(
          (r: { role: string }) => r.role === 'admin' || r.role === 'dev'
        );
        setIsAdmin(hasAccess);

        if (!hasAccess) {
          log.warn('User logged in without admin/dev permission', { email: user.email });
        }
      } else {
        setIsAdmin(false);
      }
    } catch (e: unknown) {
      log.error('Error checking roles or connection', e);
      setIsAdmin(false);
      toast({
        title: 'Erro de Conexão ou Acesso',
        description: `Não foi possível validar seu nível de acesso: ${e instanceof Error ? e.message : 'Banco indisponível'}.`,
        variant: 'destructive',
      });
    }
  };

  /** Le a config do CRM proprio (junto com a do Bitrix24, que segue durante a migracao). */
  const fetchCrmCloudConfig = async () => {
    setCrmLoading(true);
    try {
      const { data, error } = await supabase.rpc('rpc_get_crm_sync_config');
      if (error) throw error;
      const rows = Array.isArray(data) ? (data as Array<Record<string, unknown>>) : [];
      const cloud = rows.find((r) => r?.provider === 'custom_cloud');
      setCrmCloudEnabled(cloud?.enabled === true);
      const settings = cloud?.settings as Record<string, unknown> | undefined;
      const baseUrl = settings?.base_url;
      setCrmCloudBaseUrl(typeof baseUrl === 'string' ? baseUrl : '');
    } catch (e: unknown) {
      log.warn('Failed to load CRM propio config', e);
      toast({
        title: 'Falha ao carregar CRM',
        description: 'Nao foi possivel ler a configuracao do CRM proprio.',
        variant: 'destructive',
      });
    } finally {
      setCrmLoading(false);
    }
  };

  /** Grava em zapp.crm_sync_config via RPC versionada (valida base_url, sem secrets). */
  const saveCrmCloudConfig = async () => {
    const baseUrl = crmCloudBaseUrl.trim();
    if (crmCloudEnabled && !baseUrl) {
      toast({
        title: 'URL obrigatoria',
        description: 'Informe a URL base do CRM para habilitar a sincronizacao.',
        variant: 'destructive',
      });
      return;
    }
    if (baseUrl && !/^https?:\/\/[^\s]+$/i.test(baseUrl)) {
      toast({
        title: 'URL invalida',
        description: 'A URL base precisa comecar com http:// ou https://.',
        variant: 'destructive',
      });
      return;
    }

    setCrmSaving(true);
    try {
      const { error } = await supabase.rpc('rpc_upsert_crm_sync_config', {
        p_provider: 'custom_cloud',
        p_enabled: crmCloudEnabled,
        p_settings: baseUrl ? { base_url: baseUrl } : {},
      });
      if (error) throw error;

      // Sem isso o useSyncToCRM ficaria ate 5min com o isConfigured antigo.
      clearCrmConfigCache();
      toast({
        title: 'CRM salvo',
        description: 'As proximas conversas ja usam esta configuracao.',
      });
    } catch (e: unknown) {
      log.error('Failed to save CRM propio config', e);
      toast({
        title: 'Falha ao salvar CRM',
        description: e instanceof Error ? e.message : 'Erro desconhecido',
        variant: 'destructive',
      });
    } finally {
      setCrmSaving(false);
    }
  };

  useEffect(() => {
    void fetchConnections();
    void checkAdminStatus();
    void fetchCrmCloudConfig();

    // Revalida ao focar na aba do navegador para garantir que o acesso ainda é válido
    const handleFocus = () => checkAdminStatus();
    window.addEventListener('focus', handleFocus);
    return () => {
      window.removeEventListener('focus', handleFocus);
      if (redirectTimerRef.current !== null) {
        clearTimeout(redirectTimerRef.current);
        redirectTimerRef.current = null;
      }
    };
  }, []);

  const handleTabChange = (value: string) => {
    setActiveTab(value);
    void checkAdminStatus();
    void fetchConnections();
  };

  async function fetchConnections() {
    setLoading(true);
    const { data, error } = await safeClient.from<SystemConnection>('system_connections', (q) =>
      q.select('*').order('created_at', { ascending: false })
    );

    if (!error && data) {
      setConnections(data);
      const externalConn = data.find(
        (c: SystemConnection) => c.provider === 'supabase_external' || c.name === 'Evolution DB'
      );
      if (externalConn?.config?.url && externalConn?.config?.anon_key) {
        setExternalUrl(externalConn.config.url);
        setDraftUrl(externalConn.config.url);
        setExternalKey(externalConn.config.anon_key);
        setDraftKey(externalConn.config.anon_key);
      }
    }
    setLoading(false);
  }

  function openEditor() {
    setDraftUrl(externalUrl);
    setDraftKey(externalKey);
    setEditOpen(true);
  }

  async function testConnection(url: string, key: string): Promise<boolean> {
    if (!url || !key) {
      toast({ title: 'Preencha URL e chave', variant: 'destructive' });
      return false;
    }
    setTesting(true);
    try {
      const res = await fetch(
        `${url.replace(/\/$/, '')}/rest/v1/?apikey=${encodeURIComponent(key)}`,
        {
          headers: { apikey: key, Authorization: `Bearer ${key}` },
        }
      );
      if (res.status < 500) {
        toast({ title: 'Conexão OK', description: `Resposta ${res.status} do endpoint.` });
        return true;
      }
      toast({
        title: 'Falha na conexão',
        description: `HTTP ${res.status}`,
        variant: 'destructive',
      });
      return false;
    } catch (e: unknown) {
      toast({
        title: 'Erro de rede',
        description: e instanceof Error ? e.message : 'falha desconhecida',
        variant: 'destructive',
      });
      return false;
    } finally {
      setTesting(false);
    }
  }

  async function saveCredentials() {
    if (!draftUrl || !draftKey) {
      toast({
        title: 'Campos obrigatórios',
        description: 'URL e Chave Anon não podem ficar vazios.',
        variant: 'destructive',
      });
      return;
    }

    setSaving(true);
    setSaveError(null);

    if (isAdmin === false) {
      const msg =
        'Você precisa ser admin ou dev para salvar conexões do sistema. Faça login com uma conta com esse nível de acesso.';
      setSaveError(msg);
      toast({ title: 'Sem permissão', description: msg, variant: 'destructive' });
      setSaving(false);
      return;
    }

    const payload: SystemConnectionPayload = {
      name: 'Evolution DB',
      provider: 'supabase_external',
      config: { url: draftUrl, anon_key: draftKey },
      is_active: true,
    };

    try {
      const existing: SystemConnection | undefined = connections.find(
        (c: SystemConnection) => c.provider === 'supabase_external' || c.name === 'Evolution DB'
      );
      const insertPayload = currentUserId ? { ...payload, created_by: currentUserId } : payload;

      const { data, error } = await safeClient.from<SystemConnection>('system_connections', (q) =>
        existing
          ? q.update(payload).eq('id', existing.id).select()
          : q.insert(insertPayload).select()
      );

      if (error) {
        const errCode = (error as { code?: string }).code;
        const msg = `Falha na escrita [Provider: ${payload.provider}]: ${error.message}${errCode ? ` (Code: ${errCode})` : ''}`;
        setSaveError(msg);
        toast({ title: 'Erro ao salvar no Supabase', description: msg, variant: 'destructive' });
        return;
      }

      // Se data vier vazio (pode acontecer em RLS falha silenciosa em alguns drivers)
      if (!data || (Array.isArray(data) && data.length === 0)) {
        const msg = `A requisição foi processada, mas nenhum dado foi retornado. Verifique se as permissões de RLS permitem a inserção/atualização.`;
        setSaveError(msg);
        toast({ title: 'Escrita não confirmada', description: msg, variant: 'destructive' });
        return;
      }

      // Validação Pós-Save (SELECT para confirmar persistência no Self-Hosted)
      toast({
        title: 'Confirmando gravação...',
        description: 'Aguardando sincronização do banco.',
      });

      // Pequeno delay para garantir que o banco processou a transação (útil em setups com latência)
      await new Promise((resolve) => setTimeout(resolve, 800));

      const { data: verifyRows, error: verifyError } = await safeClient.from<SystemConnection>(
        'system_connections',
        (q) =>
          q
            .select('id, updated_at')
            .eq('provider', 'supabase_external')
            .eq('name', 'Evolution DB')
            .limit(1)
      );
      const verify = verifyRows?.[0] ?? null;

      if (verifyError || !verify) {
        const msg = `O SELECT de validação falhou: ${verifyError?.message ?? 'Registro não encontrado'}. Tente recarregar a página.`;
        setSaveError(msg);
        toast({ title: 'Confirmação falhou', description: msg, variant: 'destructive' });
        return;
      }

      setExternalUrl(draftUrl);
      setExternalKey(draftKey);
      setEditOpen(false);

      // updateRuntimeExternalConfig() removido — no-op desde a consolidação
      // single-DB (2026-07-15): o app usa apenas o Supabase self-hosted (schema zapp).

      toast({
        title: 'Credenciais salvas e validadas',
        description: `Configuração salva. Redirecionando para Status da Ponte...`,
      });

      if (redirectTimerRef.current !== null) clearTimeout(redirectTimerRef.current);
      redirectTimerRef.current = setTimeout(() => {
        redirectTimerRef.current = null;
        window.location.href = '/admin/bridge-status';
      }, 1500);

      await fetchConnections();
    } catch (e: unknown) {
      const msg = `[Exceção] ${e instanceof Error ? e.message : 'Falha desconhecida ao processar a requisição.'}`;
      setSaveError(msg);
      toast({ title: 'Erro inesperado', description: msg, variant: 'destructive' });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="min-h-full space-y-8 bg-background p-8 duration-1000 animate-in fade-in">
      <PageHeader
        title="Módulo de Conexão"
        subtitle="Gerencie integrações externas, webhooks e conectores inteligentes"
        breadcrumbs={[{ label: 'Admin' }, { label: 'Conexão' }]}
        actions={
          <div className="flex gap-2">
            <Button
              variant="outline"
              onClick={async () => {
                try {
                  toast({
                    title: 'Iniciando Diagnóstico',
                    description: 'Verificando fluxo completo...',
                  });
                  const res = await runConnectionDiagnostics();
                  const fails = (
                    res.steps as Array<{ step: string; status: string; details: unknown }>
                  ).filter((s) => s.status === 'fail');
                  if (fails.length > 0) {
                    toast({
                      title: 'Falha no Diagnóstico',
                      description: `${fails.length} etapa(s) falharam. Verifique o console.`,
                      variant: 'destructive',
                    });
                  } else {
                    toast({ title: 'Diagnóstico OK', description: 'Fluxo validado com sucesso.' });
                  }
                } catch {
                  toast({
                    title: 'Erro no Diagnóstico',
                    description: 'Não foi possível executar o diagnóstico.',
                    variant: 'destructive',
                  });
                }
              }}
              className="gap-2"
            >
              <Activity className="h-4 w-4" /> Diagnóstico
            </Button>
            <Button
              className="bg-primary hover:bg-primary/90"
              disabled
              title="Cadastro de novas conexões ainda não implementado"
            >
              <Plus className="mr-2 h-4 w-4" /> Nova Conexão
            </Button>
          </div>
        }
      />

      <Tabs value={activeTab} onValueChange={handleTabChange} className="w-full">
        <TabsList className="mb-8 h-auto w-full flex-wrap gap-1 rounded-2xl border border-border/20 bg-muted/30 p-1.5 backdrop-blur-md md:w-fit">
          <TabsTrigger
            value="external-db"
            className="gap-2 rounded-xl px-6 py-2.5 transition-all duration-300 data-[state=active]:bg-background data-[state=active]:text-primary data-[state=active]:shadow-lg"
          >
            <Database className="h-4 w-4" /> Banco Externo
          </TabsTrigger>
          <TabsTrigger
            value="integrations"
            className="gap-2 rounded-xl px-6 py-2.5 transition-all duration-300 data-[state=active]:bg-background data-[state=active]:text-primary data-[state=active]:shadow-lg"
          >
            <Globe className="h-4 w-4" /> Integrações
          </TabsTrigger>
          <TabsTrigger
            value="webhooks"
            className="gap-2 rounded-xl px-6 py-2.5 transition-all duration-300 data-[state=active]:bg-background data-[state=active]:text-primary data-[state=active]:shadow-lg"
          >
            <Webhook className="h-4 w-4" /> Webhooks
          </TabsTrigger>
          <TabsTrigger
            value="mcp"
            className="gap-2 rounded-xl px-6 py-2.5 transition-all duration-300 data-[state=active]:bg-background data-[state=active]:text-primary data-[state=active]:shadow-lg"
          >
            <Cpu className="h-4 w-4" /> MCP
          </TabsTrigger>
        </TabsList>

        <AnimatePresence mode="wait">
          {/* External Databases (Supabase) */}
          <TabsContent value="external-db">
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
            >
              <div className="grid gap-6 md:grid-cols-2">
                <Card className="overflow-hidden border-border/40 bg-card/40 shadow-xl shadow-primary/5 backdrop-blur-xl transition-all duration-500 hover:border-primary/30">
                  <CardHeader>
                    <div className="flex items-center justify-between">
                      <CardTitle className="flex items-center gap-2">
                        <Database className="h-5 w-5 text-primary" /> SUPABASE SELF HOSTED
                      </CardTitle>
                      <Badge
                        variant="outline"
                        className="border-primary/20 bg-primary/10 text-primary"
                      >
                        Configurado
                      </Badge>
                    </div>
                    <CardDescription>
                      Conecta ao banco VPS que armazena mensagens e contatos WhatsApp
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <div className="space-y-2">
                      <Label>URL da Instância</Label>
                      <Input
                        value={editOpen ? draftUrl : externalUrl}
                        onChange={(e) => setDraftUrl(e.target.value)}
                        readOnly={!editOpen}
                        className="font-mono text-xs"
                      />{' '}
                      {/* @technical */}
                    </div>
                    <div className="space-y-2">
                      <Label>Chave Anon (Public)</Label>
                      <Input
                        type={editOpen ? 'text' : 'password'}
                        value={
                          editOpen
                            ? draftKey
                            : externalKey
                              ? '•'.repeat(Math.min(externalKey.length, 32))
                              : ''
                        }
                        onChange={(e) => setDraftKey(e.target.value)}
                        readOnly={!editOpen}
                        placeholder={editOpen ? 'eyJhbGciOi...' : ''}
                        className="font-mono text-xs"
                      />{' '}
                      {/* @technical */}
                    </div>
                    {editOpen && (
                      <p className="text-[11px] text-muted-foreground">
                        Editando inline. Após salvar, atualize também os secrets{' '}
                        <code>VITE_EXTERNAL_SUPABASE_URL/KEY</code> e republique para o runtime
                        usar.
                      </p>
                    )}
                    {isAdmin === false && (
                      <div className="flex items-start gap-2 rounded-md border border-warning/30 bg-warning/10 p-3 text-xs text-warning">
                        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                        <span>
                          Você não está autenticado como admin. As políticas de segurança bloqueiam
                          a escrita em <code>system_connections</code> para não-admins.
                        </span>
                      </div>
                    )}
                    {saveError && (
                      <div className="flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive">
                        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                        <div className="flex-1 break-all">
                          <strong className="mb-1 block">Falha ao salvar:</strong>
                          {saveError}
                        </div>
                      </div>
                    )}
                    <div className="flex gap-2 pt-2">
                      <Button
                        variant="outline"
                        size="sm"
                        className="flex-1 gap-2"
                        onClick={() =>
                          testConnection(
                            editOpen ? draftUrl : externalUrl,
                            editOpen ? draftKey : externalKey
                          )
                        }
                        disabled={testing}
                      >
                        {testing ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <RefreshCw className="h-4 w-4" />
                        )}{' '}
                        Testar Conexão
                      </Button>
                      {!editOpen ? (
                        <Button size="sm" className="flex-1 gap-2" onClick={openEditor}>
                          <Settings className="h-4 w-4" /> Editar Credenciais
                        </Button>
                      ) : (
                        <>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="gap-2"
                            onClick={() => {
                              setEditOpen(false);
                              setDraftUrl(externalUrl);
                              setDraftKey(externalKey);
                            }}
                            disabled={saving}
                          >
                            Cancelar
                          </Button>
                          <Button
                            size="sm"
                            className="flex-1 gap-2"
                            onClick={saveCredentials}
                            disabled={saving || isAdmin === false}
                          >
                            {saving ? (
                              <Loader2 className="h-4 w-4 animate-spin" />
                            ) : (
                              <Save className="h-4 w-4" />
                            )}{' '}
                            Salvar
                          </Button>
                        </>
                      )}
                    </div>
                  </CardContent>
                </Card>

                <Card className="border-dashed border-secondary/40 bg-secondary/5">
                  <CardHeader className="text-center">
                    <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-muted">
                      <Plus className="h-6 w-6 text-muted-foreground" />
                    </div>
                    <CardTitle>Adicionar Novo Banco</CardTitle>
                    <CardDescription>
                      Conecte outro projeto Supabase ou PostgreSQL externo
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="flex justify-center pb-8">
                    <Button variant="secondary">Configurar Novo Supabase</Button>
                  </CardContent>
                </Card>
              </div>
            </motion.div>
          </TabsContent>

          {/* Integrations (CRM Promo, N8N) */}
          <TabsContent value="integrations">
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              className="grid gap-6 md:grid-cols-2"
            >
              <Card>
                <CardHeader>
                  <div className="flex items-center justify-between">
                    <CardTitle className="flex items-center gap-2">
                      <Globe className="h-5 w-5 text-primary" /> CRM Promo
                    </CardTitle>
                    <Badge variant={crmCloudEnabled ? 'default' : 'outline'}>
                      {crmCloudEnabled ? 'Ativo' : 'Desligado'}
                    </Badge>
                  </div>
                  <CardDescription>
                    Conversas do WhatsApp viram leads no CRM proprio da Promo
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <p className="text-xs text-muted-foreground">
                    Salvo em zapp.crm_sync_config e lido pela sincronizacao em tempo real. O
                    token de acesso fica na variavel de ambiente da edge, nunca aqui.
                  </p>
                  <div className="flex items-center justify-between gap-4">
                    <Label htmlFor="crm-cloud-enabled">Sincronizar conversas</Label>
                    <Switch
                      id="crm-cloud-enabled"
                      checked={crmCloudEnabled}
                      onCheckedChange={setCrmCloudEnabled}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="crm-cloud-url">URL base do CRM</Label>
                    <Input
                      id="crm-cloud-url"
                      placeholder="https://crm.suapromo.com.br"
                      value={crmCloudBaseUrl}
                      onChange={(e) => setCrmCloudBaseUrl(e.target.value)}
                      disabled={crmLoading}
                    />
                  </div>
                  <Button
                    className="w-full gap-2"
                    onClick={() => void saveCrmCloudConfig()}
                    disabled={crmLoading || crmSaving}
                  >
                    <Save className="h-4 w-4" />
                    {crmSaving ? 'Salvando...' : 'Salvar Integracao CRM'}
                  </Button>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <div className="flex items-center justify-between">
                    <CardTitle className="flex items-center gap-2">
                      <Link className="h-5 w-5 text-warning" /> n8n (Workflows)
                    </CardTitle>
                    <Badge variant="outline">Pendente</Badge>
                  </div>
                  <CardDescription>
                    Dispare automações complexas via webhooks do n8n
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <p className="text-xs text-muted-foreground">
                    Integração ainda não implementada nesta tela — os campos abaixo não persistem
                    nada.
                  </p>
                  <div className="space-y-2">
                    <Label>URL de Produção</Label>
                    <Input placeholder="https://n8n.sua-vps.com/webhook/..." disabled />
                  </div>
                  <div className="space-y-2">
                    <Label>Auth Header (API Key)</Label>
                    <Input type="password" placeholder="Header X-N8N-API-KEY" disabled />
                  </div>
                  <Button
                    className="w-full gap-2"
                    variant="secondary"
                    disabled
                    title="Ainda não implementado"
                  >
                    <Save className="h-4 w-4" /> Conectar n8n
                  </Button>
                </CardContent>
              </Card>
            </motion.div>
          </TabsContent>

          {/* Webhooks (Internal Lovable Apps) */}
          <TabsContent value="webhooks">
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              className="space-y-6"
            >
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <Webhook className="h-5 w-5 text-success" /> Webhooks Inter-App
                  </CardTitle>
                  <CardDescription>
                    Permita que outros sistemas criados no Lovable se conectem ao ZAPP Web
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <p className="mb-3 text-xs text-muted-foreground">
                    Gestão de webhooks inter-app ainda não implementada — a linha abaixo é um
                    exemplo ilustrativo, não um dado real.
                  </p>
                  <div className="rounded-md border border-secondary/20">
                    <table className="w-full text-sm">
                      <thead className="border-b bg-muted/50">
                        <tr>
                          <th className="px-4 py-3 text-left">Nome do App</th>
                          <th className="px-4 py-3 text-left">Eventos</th>
                          <th className="px-4 py-3 text-left">Status</th>
                          <th className="px-4 py-3 text-right">Ações</th>
                        </tr>
                      </thead>
                      <tbody>
                        <tr className="border-b last:border-0">
                          <td className="px-4 py-3 font-medium">CRM-Integrator-App (exemplo)</td>
                          <td className="px-4 py-3">
                            <div className="flex gap-1">
                              <Badge variant="secondary" className="text-[10px]">
                                messages
                              </Badge>
                              <Badge variant="secondary" className="text-[10px]">
                                contacts
                              </Badge>
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            <Badge variant="outline">Pendente</Badge>
                          </td>
                          <td className="px-4 py-3 text-right">
                            <div className="flex justify-end gap-2">
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-8 w-8"
                                aria-label="Configurações da instância"
                                disabled
                                title="Ainda não implementado"
                              >
                                <Settings className="h-4 w-4" />
                              </Button>
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-8 w-8 text-destructive"
                                aria-label="Excluir instância"
                                disabled
                                title="Ainda não implementado"
                              >
                                <Trash2 className="h-4 w-4" />
                              </Button>
                            </div>
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                  <Button
                    className="mt-4 gap-2"
                    variant="outline"
                    disabled
                    title="Ainda não implementado"
                  >
                    <Plus className="h-4 w-4" /> Gerar Novo Webhook de Entrada
                  </Button>
                </CardContent>
              </Card>
            </motion.div>
          </TabsContent>

          {/* MCP Claude */}
          <TabsContent value="mcp">
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
            >
              <Card className="border-accent/20 bg-accent/5">
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <Cpu className="h-5 w-5 text-accent" /> MCP (Model Context Protocol) para Claude
                  </CardTitle>
                  <CardDescription>
                    Permita que instâncias do Claude Desktop ou AI Gateway acessem dados do ZAPP Web
                    diretamente
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-6">
                  <div className="space-y-4 rounded-lg border border-accent/20 bg-background p-4">
                    <div className="flex items-center justify-between">
                      <h4 className="flex items-center gap-2 font-semibold text-accent">
                        <ShieldCheck className="h-4 w-4" /> Endpoint do Servidor MCP
                      </h4>
                      <Badge variant="secondary">Experimental</Badge>
                    </div>
                    <p className="text-xs leading-relaxed text-muted-foreground">
                      Este endpoint expõe ferramentas como `search_contacts`, `list_messages` e
                      `send_whatsapp` diretamente para modelos de linguagem usando o protocolo MCP
                      da Anthropic.
                    </p>
                    <div className="flex items-center gap-2">
                      <Input readOnly value={MCP_SERVER_URL} className="font-mono text-[10px]" />
                      <Button
                        size="icon"
                        variant="ghost"
                        aria-label="Abrir endpoint MCP em nova aba"
                        onClick={() => window.open(MCP_SERVER_URL, '_blank', 'noopener,noreferrer')}
                      >
                        <ExternalLink className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>

                  <div className="space-y-4">
                    <p className="text-xs text-muted-foreground">
                      Controle de acesso e rotação de token via UI ainda não implementados — os
                      controles abaixo são ilustrativos.
                    </p>
                    <div className="flex items-center justify-between">
                      <Label>Habilitar Acesso MCP</Label>
                      <Switch checked disabled title="Ainda não implementado" />
                    </div>
                    <div className="space-y-2">
                      <Label>Token de Segurança MCP</Label>
                      <div className="flex gap-2">
                        <Input type="password" value="sk_mcp_zapp_********************" readOnly />
                        <Button variant="outline" disabled title="Ainda não implementado">
                          Regerar
                        </Button>
                      </div>
                    </div>
                  </div>

                  <div className="overflow-x-auto whitespace-pre rounded border border-secondary/20 bg-muted p-3 font-mono text-[10px]">
                    {' '}
                    {/* @technical */}
                    {`"mcpServers": {
  "zapp-web": {
    "command": "npx",
    "args": ["-y", "@modelcontextprotocol/server-http", "https://.../mcp-server"],
    "env": { "ZAPP_API_TOKEN": "SUA_CHAVE_AQUI" }
  }
}`}
                  </div>
                </CardContent>
              </Card>
            </motion.div>
          </TabsContent>
        </AnimatePresence>
      </Tabs>
    </div>
  );
}
