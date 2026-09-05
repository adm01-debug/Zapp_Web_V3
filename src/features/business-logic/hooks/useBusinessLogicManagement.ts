import { sendMedia, sendText } from '@/lib/whatsappAdapter';
import { useState, useEffect, useCallback } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { safeClient } from '@/integrations/supabase/safeClient';
import { toast } from '@/hooks/use-toast';
import { sanitizePostgrestFilter } from '@/lib/sanitize';
import { getLogger } from '@/lib/logger';
import { extractEvolutionMessageId } from '@/lib/evolutionMessageId';
import { dbFrom } from '@/integrations/datasource/db';
import { evolutionInstanceName } from '@/lib/evolutionInstance';
import { useDebouncedValue } from '@/hooks/useDebounce';
import { selectWeightedVariant } from '@/features/business-logic/abEngine';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Deal } from '@/components/pipeline/DealCard';

const log = getLogger('useBusinessLogicManagement');

// ═══════════════════════════════════════════════════════════
// Types
// ═══════════════════════════════════════════════════════════

/** A B Variant interface definition. */
export interface ABVariant {
  id: string;
  variant_name: string;
  message_content: string;
  send_count: number;
  delivered_count: number;
  read_count: number;
  response_count: number;
  is_winner: boolean;
  /** Peso configurado da variante na engine A/B (default 1). */
  variant_weight: number | null;
}

/** Contact Result interface definition. */
export interface ContactResult {
  id: string;
  name: string;
  phone: string;
  avatar_url: string | null;
}

/** Pipeline Stage interface definition. */
export interface PipelineStage {
  id: string;
  name: string;
  color: string;
  position: number;
}

// ═══════════════════════════════════════════════════════════
// Campaign AB Testing Management
// ═══════════════════════════════════════════════════════════

/** Use Business Logic Campaigns Params interface definition. */
export interface UseBusinessLogicCampaignsParams {
  campaignId: string;
}

/** Use Business Logic Campaigns Result interface definition. */
export interface UseBusinessLogicCampaignsResult {
  variants: ABVariant[];
  loading: boolean;
  addVariant: (name: string, content: string) => Promise<boolean>;
  deleteVariant: (id: string) => Promise<void>;
  declareWinner: (id: string) => Promise<void>;
  /**
   * Engine A/B real (E62): atribui uma variante a um destinatário de forma
   * idempotente via RPC `rpc_campaign_assign_variant` (persistência atômica
   * no banco — mesmo contato nunca recebe duas variantes).
   * Sem `variantId`, a seleção ponderada usa a engine local (pesos).
   */
  assignVariant: (
    contactId: string,
    variantId?: string
  ) => Promise<{ variant_id: string | null; variant_name: string | null } | null>;
}

/** Manages A/B campaign variants, analytics, and winner declaration. */
export function useBusinessLogicCampaignsManagement(
  params: UseBusinessLogicCampaignsParams
): UseBusinessLogicCampaignsResult {
  const { campaignId } = params;
  const queryClient = useQueryClient();

  const VARIANTS_KEY = ['campaign-ab-variants', campaignId] as const;

  const { data: variants = [], isLoading: loading } = useQuery({
    queryKey: VARIANTS_KEY,
    queryFn: async () => {
      if (!campaignId) return [] as ABVariant[];
      const { data, error } = await supabase
        .from('campaign_ab_variants')
        .select('*')
        .eq('campaign_id', campaignId)
        .order('created_at');
      if (error) throw new Error(error.message);
      return (data ?? []).map((v) => ({
        id: v.id,
        variant_name: v.variant_name,
        message_content: v.message_content,
        send_count: v.send_count ?? 0,
        delivered_count: v.delivered_count ?? 0,
        read_count: v.read_count ?? 0,
        response_count: v.response_count ?? 0,
        is_winner: v.is_winner ?? false,
        // ignore-audit: coluna variant_weight chega via migration E62 (20260818230000); tipos regerados depois
        variant_weight: (v as unknown as { variant_weight?: number | null }).variant_weight ?? null,
      })) as ABVariant[];
    },
    enabled: !!campaignId,
    staleTime: 30_000,
  });

  const addVariant = async (name: string, content: string): Promise<boolean> => {
    const { error } = await supabase.from('campaign_ab_variants').insert({
      campaign_id: campaignId,
      variant_name: name,
      message_content: content,
    });
    if (error) {
      toast({ title: 'Erro ao criar variante', variant: 'destructive' });
      return false;
    }
    void queryClient.invalidateQueries({ queryKey: VARIANTS_KEY });
    return true;
  };

  const deleteVariant = async (id: string): Promise<void> => {
    const { error } = await supabase.from('campaign_ab_variants').delete().eq('id', id);
    if (error) {
      toast({ title: 'Erro ao excluir variante', variant: 'destructive' });
      return;
    }
    void queryClient.invalidateQueries({ queryKey: VARIANTS_KEY });
  };

  const declareWinner = async (id: string): Promise<void> => {
    const { error: resetError } = await supabase
      .from('campaign_ab_variants')
      .update({ is_winner: false })
      .eq('campaign_id', campaignId);
    if (resetError) {
      toast({ title: 'Erro ao resetar variantes anteriores', variant: 'destructive' });
      return;
    }
    const { error } = await supabase
      .from('campaign_ab_variants')
      .update({ is_winner: true })
      .eq('id', id);
    if (error) {
      toast({ title: 'Erro ao declarar vencedor', variant: 'destructive' });
      return;
    }
    void queryClient.invalidateQueries({ queryKey: VARIANTS_KEY });
  };

  /**
   * Engine A/B (E62): seleção ponderada + persistência atômica e idempotente
   * via RPC. O RPC garante no banco que um mesmo contato só recebe UMA
   * variante (ON CONFLICT DO UPDATE ... WHERE variant IS NULL).
   */
  const assignVariant = async (
    contactId: string,
    variantId?: string
  ): Promise<{ variant_id: string | null; variant_name: string | null } | null> => {
    let chosenId = variantId ?? null;
    if (!chosenId) {
      chosenId = selectWeightedVariant(variants);
      if (!chosenId) {
        toast({
          title: 'Nenhuma variante configurada',
          description: 'Cadastre variantes A/B antes de atribuir destinatários.',
          variant: 'destructive',
        });
        return null;
      }
    }
    const { data, error } = await (supabase as unknown as SupabaseClient).rpc(
      'rpc_campaign_assign_variant',
      {
        p_campaign_id: campaignId,
        p_contact_id: contactId,
        p_variant_id: chosenId,
      }
    );
    if (error) {
      toast({ title: 'Erro ao atribuir variante', variant: 'destructive' });
      return null;
    }
    void queryClient.invalidateQueries({ queryKey: VARIANTS_KEY });
    return data as { variant_id: string | null; variant_name: string | null };
  };

  return { variants, loading, addVariant, deleteVariant, declareWinner, assignVariant };
}

// ═══════════════════════════════════════════════════════════
// Catalog Send Product Management
// ═══════════════════════════════════════════════════════════

/** Use Business Logic Catalog Params interface definition. */
export interface UseBusinessLogicCatalogParams {
  step: 'configure' | 'selectContact';
  onSuccess: () => void;
}

/** Use Business Logic Catalog Result interface definition. */
export interface UseBusinessLogicCatalogResult {
  contactSearch: string;
  setContactSearch: (value: string) => void;
  contactResults: ContactResult[];
  searchingContacts: boolean;
  selectedContact: ContactResult | null;
  setSelectedContact: (contact: ContactResult | null) => void;
  resetContactSelection: () => void;
  isSending: boolean;
  sendProductToContact: (
    contact: ContactResult,
    message: string,
    imageUrls: string[]
  ) => Promise<void>;
}

/** Manages product catalog sending to contacts with image uploads and media handling. */
export function useBusinessLogicCatalogManagement(
  params: UseBusinessLogicCatalogParams
): UseBusinessLogicCatalogResult {
  const { step, onSuccess } = params;
  const [contactSearch, setContactSearch] = useState('');
  const [selectedContact, setSelectedContact] = useState<ContactResult | null>(null);
  const [isSending, setIsSending] = useState(false);

  const debouncedSearch = useDebouncedValue(contactSearch, 300);

  const { data: contactResults = [], isFetching: searchingContacts } = useQuery({
    queryKey: ['catalog-contacts', step, debouncedSearch] as const,
    queryFn: async () => {
      if (debouncedSearch.trim()) {
        const { data, error } = await supabase
          .from('contacts')
          .select('id, name, phone, avatar_url')
          .or(
            `name.ilike.%${sanitizePostgrestFilter(debouncedSearch)}%,phone.ilike.%${sanitizePostgrestFilter(debouncedSearch)}%`
          )
          .limit(15);
        if (error) log.error('Failed to search contacts:', error);
        return (data || []) as ContactResult[];
      }
      const { data } = await dbFrom('contacts')
        .select('id, name, phone, avatar_url')
        .order('updated_at', { ascending: false })
        .limit(15);
      return (data || []) as ContactResult[];
    },
    enabled: step === 'selectContact',
    staleTime: 5_000,
  });

  const resetContactSelection = useCallback(() => {
    setSelectedContact(null);
    setContactSearch('');
  }, []);

  const sendProductToContact = useCallback(
    async (contact: ContactResult, message: string, imageUrls: string[]) => {
      setIsSending(true);
      try {
        const { data: connections, error: connError } = await supabase
          .from('whatsapp_connections')
          .select('id, name, instance_id')
          .eq('status', 'connected')
          .limit(1);
        if (connError) {
          log.error('Failed to fetch WhatsApp connections:', connError);
          throw connError;
        }

        const connection = connections?.[0];
        const evoName = connection
          ? evolutionInstanceName({
              instance_name: connection.name,
              instance_id: connection.instance_id,
            })
          : null;
        if (!evoName) {
          toast({
            title: 'Nenhuma conexão WhatsApp ativa com nome de instância válido.',
            variant: 'destructive',
          });
          return;
        }

        for (const imgUrl of imageUrls) {
          const { data: dbResult, error: dbError } = await dbFrom('messages')
            .insert({
              contact_id: contact.id,
              content: imgUrl,
              sender: 'agent',
              message_type: 'image',
              status: 'sending',
              whatsapp_connection_id: connection?.id || null,
            })
            .select('id')
            .maybeSingle();

          if (dbError || !dbResult?.id)
            throw new Error(dbError?.message ?? 'Image DB insert failed');

          let apiResult: unknown;
          let mediaApiErr: unknown;
          try {
            apiResult = await sendMedia({
              remoteJid: contact.phone,
              mediaUrl: imgUrl,
              type: 'image',
              caption: '',
              instance: evoName,
            });
          } catch (err) {
            mediaApiErr = err;
          }
          if (mediaApiErr) throw mediaApiErr;

          const externalId = extractEvolutionMessageId(apiResult);
          if (dbResult?.id && externalId) {
            const { error: mediaStatusErr } = await dbFrom('messages')
              .update({ external_id: externalId, status: 'sent' })
              .eq('id', dbResult.id);
            if (mediaStatusErr)
              log.warn('Failed to update media message status to sent', {
                error: mediaStatusErr.message,
              });
          }
        }

        const { data: textDbResult, error: textDbError } = await dbFrom('messages')
          .insert({
            contact_id: contact.id,
            content: message,
            sender: 'agent',
            message_type: 'text',
            status: 'sending',
            whatsapp_connection_id: connection?.id || null,
          })
          .select('id')
          .maybeSingle();

        if (textDbError || !textDbResult?.id)
          throw new Error(textDbError?.message ?? 'Text DB insert failed');

        let textApiResult: unknown;
        let textApiErr: unknown;
        try {
          textApiResult = await sendText({
            remoteJid: contact.phone,
            text: message,
            instance: evoName,
          });
        } catch (err) {
          textApiErr = err;
        }
        if (textApiErr) throw textApiErr;

        const textExternalId = extractEvolutionMessageId(textApiResult);
        if (textDbResult?.id && textExternalId) {
          const { error: textStatusErr } = await dbFrom('messages')
            .update({ external_id: textExternalId, status: 'sent' })
            .eq('id', textDbResult.id);
          if (textStatusErr)
            log.warn('Failed to update text message status to sent', {
              error: textStatusErr.message,
            });
        }

        toast({ title: '✅ Produto enviado!', description: `Enviado para ${contact.name}` });
        onSuccess();
      } catch (err) {
        log.error('Error sending product:', err);
        toast({ title: 'Erro ao enviar produto', variant: 'destructive' });
      } finally {
        setIsSending(false);
      }
    },
    [onSuccess]
  );

  return {
    contactSearch,
    setContactSearch,
    contactResults,
    searchingContacts,
    selectedContact,
    setSelectedContact,
    resetContactSelection,
    isSending,
    sendProductToContact,
  };
}

// ═══════════════════════════════════════════════════════════
// Sales Pipeline Management
// ═══════════════════════════════════════════════════════════

/** Use Business Logic Pipeline Params type definition. */
export type UseBusinessLogicPipelineParams = Record<string, never>;

/** Use Business Logic Pipeline Result interface definition. */
export interface UseBusinessLogicPipelineResult {
  stages: PipelineStage[];
  deals: Deal[];
  loading: boolean;
  contacts: { id: string; name: string; phone: string }[];
  agents: { id: string; name: string }[];
  showDealDialog: boolean;
  setShowDealDialog: (show: boolean) => void;
  editingDeal: Deal | null;
  formTitle: string;
  setFormTitle: (value: string) => void;
  formValue: string;
  setFormValue: (value: string) => void;
  formStageId: string;
  setFormStageId: (value: string) => void;
  formContactId: string;
  setFormContactId: (value: string) => void;
  formAssignedTo: string;
  setFormAssignedTo: (value: string) => void;
  formPriority: string;
  setFormPriority: (value: string) => void;
  formCloseDate: string;
  setFormCloseDate: (value: string) => void;
  formNotes: string;
  setFormNotes: (value: string) => void;
  fetchData: () => Promise<void>;
  openNewDeal: (stageId?: string) => void;
  openEditDeal: (deal: Deal) => void;
  saveDeal: () => Promise<void>;
  moveDeal: (dealId: string, newStageId: string) => Promise<void>;
  deleteDeal: (id: string) => Promise<void>;
  markAsWon: (deal: Deal) => Promise<void>;
  markAsLost: (deal: Deal) => Promise<void>;
}

const PIPELINE_KEY = ['sales-pipeline'] as const;

type PipelineDealRow = Deal & {
  contacts: { name: string; phone: string } | null;
  profiles: { name: string } | null;
  tags?: string[];
};

/** Manages sales pipeline stages, deals, activities, and deal lifecycle (won/lost). */
export function useBusinessLogicPipelineManagement(
  _params: UseBusinessLogicPipelineParams = {}
): UseBusinessLogicPipelineResult {
  const queryClient = useQueryClient();
  const [showDealDialog, setShowDealDialog] = useState(false);
  const [editingDeal, setEditingDeal] = useState<Deal | null>(null);

  const [formTitle, setFormTitle] = useState('');
  const [formValue, setFormValue] = useState('');
  const [formStageId, setFormStageId] = useState('');
  const [formContactId, setFormContactId] = useState('');
  const [formAssignedTo, setFormAssignedTo] = useState('');
  const [formPriority, setFormPriority] = useState('medium');
  const [formCloseDate, setFormCloseDate] = useState('');
  const [formNotes, setFormNotes] = useState('');

  const {
    data: pipelineData,
    isLoading: loading,
    refetch,
  } = useQuery({
    queryKey: PIPELINE_KEY,
    queryFn: async () => {
      const [stagesRes, dealsRes, contactsRes, agentsRes] = await Promise.all([
        supabase.from('sales_pipeline_stages').select('*').order('position'),
        safeClient.from('sales_deals', (q) =>
          q
            .select('*, contacts(name, phone), profiles!sales_deals_assigned_to_fkey(name)')
            .order('created_at', { ascending: false })
        ),
        dbFrom('contacts').select('id, name, phone').limit(200),
        supabase.from('profiles').select('id, name').eq('is_active', true),
      ]);

      if (stagesRes.error) throw stagesRes.error;
      if (dealsRes.error) throw dealsRes.error;
      if (contactsRes.error) throw contactsRes.error;
      if (agentsRes.error) throw agentsRes.error;

      const dealsRows = (dealsRes.data ?? []) as PipelineDealRow[];

      return {
        stages: (stagesRes.data ?? []) as PipelineStage[],
        deals: dealsRows.map((d) => ({
          ...d,
          tags: d.tags || [],
          contact: d.contacts,
          assignee: d.profiles,
        })) as Deal[],
        contacts: (contactsRes.data ?? []) as { id: string; name: string; phone: string }[],
        agents: (agentsRes.data ?? []) as { id: string; name: string }[],
      };
    },
    staleTime: 30_000,
  });

  const stages = pipelineData?.stages ?? [];
  const deals = pipelineData?.deals ?? [];
  const contacts = pipelineData?.contacts ?? [];
  const agents = pipelineData?.agents ?? [];

  const fetchData = useCallback(async () => {
    await refetch();
  }, [refetch]);

  // Realtime subscription — invalidate instead of calling fetchData directly
  useEffect(() => {
    const channel = supabase
      .channel(`deals-changes:${Math.random().toString(36).slice(2, 10)}`)
      .on('postgres_changes', { event: '*', schema: 'zapp', table: 'sales_deals' }, () => {
        void queryClient.invalidateQueries({ queryKey: PIPELINE_KEY });
      })
      .subscribe();
    return () => {
      channel.unsubscribe();
      supabase.removeChannel(channel);
    };
  }, [queryClient]);

  const openNewDeal = (stageId?: string) => {
    setEditingDeal(null);
    setFormTitle('');
    setFormValue('');
    setFormStageId(stageId || stages[0]?.id || '');
    setFormContactId('');
    setFormAssignedTo('');
    setFormPriority('medium');
    setFormCloseDate('');
    setFormNotes('');
    setShowDealDialog(true);
  };

  const openEditDeal = (deal: Deal) => {
    setEditingDeal(deal);
    setFormTitle(deal.title);
    setFormValue(String(deal.value || ''));
    setFormStageId(deal.stage_id || '');
    setFormContactId(deal.contact_id || '');
    setFormAssignedTo(deal.assigned_to || '');
    setFormPriority(deal.priority);
    setFormCloseDate(deal.expected_close_date || '');
    setFormNotes(deal.notes || '');
    setShowDealDialog(true);
  };

  const saveDeal = async () => {
    if (!formTitle.trim()) return;
    const payload = {
      title: formTitle,
      value: parseFloat(formValue) || 0,
      stage_id: formStageId || null,
      contact_id: formContactId || null,
      assigned_to: formAssignedTo || null,
      priority: formPriority,
      expected_close_date: formCloseDate || null,
      notes: formNotes || null,
    };
    if (editingDeal) {
      const { error } = await supabase.from('sales_deals').update(payload).eq('id', editingDeal.id);
      if (error) {
        toast({ title: 'Erro', description: error.message, variant: 'destructive' });
        return;
      }
      toast({ title: 'Deal atualizado!' });
    } else {
      const { error } = await supabase.from('sales_deals').insert(payload);
      if (error) {
        toast({ title: 'Erro', description: error.message, variant: 'destructive' });
        return;
      }
      toast({ title: 'Deal criado!' });
    }
    setShowDealDialog(false);
    void queryClient.invalidateQueries({ queryKey: PIPELINE_KEY });
  };

  const moveDeal = async (dealId: string, newStageId: string) => {
    const current = deals.find((d) => d.id === dealId);
    if (current?.stage_id === newStageId) return;
    const { error } = await supabase
      .from('sales_deals')
      .update({ stage_id: newStageId })
      .eq('id', dealId);
    if (error) {
      toast({ title: 'Erro ao mover deal', description: error.message, variant: 'destructive' });
      return;
    }
    const { error: actErr } = await supabase.from('deal_activities').insert({
      deal_id: dealId,
      activity_type: 'stage_change',
      description: `Movido para ${stages.find((s) => s.id === newStageId)?.name}`,
    });
    if (actErr) log.warn('[deal] deal_activities insert falhou', actErr);
    void queryClient.invalidateQueries({ queryKey: PIPELINE_KEY });
  };

  const deleteDeal = async (id: string) => {
    const { error } = await supabase.from('sales_deals').delete().eq('id', id);
    if (error) {
      toast({ title: 'Erro ao remover deal', description: error.message, variant: 'destructive' });
      return;
    }
    toast({ title: 'Deal removido' });
    void queryClient.invalidateQueries({ queryKey: PIPELINE_KEY });
  };

  const markAsWon = async (deal: Deal) => {
    const { error } = await supabase
      .from('sales_deals')
      .update({ status: 'won', won_at: new Date().toISOString() })
      .eq('id', deal.id);
    if (error) {
      toast({
        title: 'Erro ao marcar como ganho',
        description: error.message,
        variant: 'destructive',
      });
      return;
    }
    toast({
      title: '🎉 Deal ganho!',
      description: `${deal.title} - R$ ${(deal.value ?? 0).toLocaleString('pt-BR')}`,
    });
    void queryClient.invalidateQueries({ queryKey: PIPELINE_KEY });
  };

  const markAsLost = async (deal: Deal) => {
    const { error } = await supabase
      .from('sales_deals')
      .update({ status: 'lost', lost_at: new Date().toISOString() })
      .eq('id', deal.id);
    if (error) {
      toast({
        title: 'Erro ao marcar como perdido',
        description: error.message,
        variant: 'destructive',
      });
      return;
    }
    toast({ title: 'Deal perdido', description: deal.title });
    void queryClient.invalidateQueries({ queryKey: PIPELINE_KEY });
  };

  return {
    stages,
    deals,
    loading,
    contacts,
    agents,
    showDealDialog,
    setShowDealDialog,
    editingDeal,
    formTitle,
    setFormTitle,
    formValue,
    setFormValue,
    formStageId,
    setFormStageId,
    formContactId,
    setFormContactId,
    formAssignedTo,
    setFormAssignedTo,
    formPriority,
    setFormPriority,
    formCloseDate,
    setFormCloseDate,
    formNotes,
    setFormNotes,
    fetchData,
    openNewDeal,
    openEditDeal,
    saveDeal,
    moveDeal,
    deleteDeal,
    markAsWon,
    markAsLost,
  };
}
