import { listGroups, sendText } from '@/lib/whatsappAdapter';
import { useCallback } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { getLogger } from '@/lib/logger';
import { toast } from 'sonner';

const log = getLogger('useGroupActions');
import { useActionFeedback } from '@/hooks/useActionFeedback';
import type { WhatsAppGroup, WhatsAppConnection } from './types';
import { dbFrom } from '@/integrations/datasource/db';
import { evolutionInstanceName } from '@/lib/evolutionInstance';

interface UseGroupActionsParams {
  connections: WhatsAppConnection[];
  groups: WhatsAppGroup[];
  selectedGroups: Set<string>;
  setGroups: React.Dispatch<React.SetStateAction<WhatsAppGroup[]>>;
  setSelectedGroups: React.Dispatch<React.SetStateAction<Set<string>>>;
  fetchGroups: () => Promise<void>;
}

/** Hook: use Group Actions. */
export function useGroupActions({
  connections,
  groups,
  selectedGroups,
  setGroups,
  setSelectedGroups,
  fetchGroups,
}: UseGroupActionsParams) {
  const feedback = useActionFeedback();

  const handleAutoSync = useCallback(
    async (setIsSyncing: (v: boolean) => void) => {
      if (connections.length === 0) {
        toast.error('Nenhuma conexão WhatsApp configurada');
        return;
      }

      setIsSyncing(true);
      let totalSynced = 0;
      let totalErrors = 0;

      for (const conn of connections) {
        if (!conn.instance_id) continue;
        const evoName = evolutionInstanceName(conn);
        if (!evoName) {
          log.warn(`[handleAutoSync] skipping conn ${conn.id} — no routable instance name`);
          totalErrors++;
          continue;
        }
        try {
          let data: unknown;
          let error: unknown;
          try {
            data = await listGroups({ instanceName: evoName, getParticipants: false });
          } catch (err) {
            error = err;
          }
          if (error) {
            totalErrors++;
            continue;
          }

          const apiGroups = Array.isArray(data)
            ? data
            : (data as { data?: unknown[]; groups?: unknown[] } | null | undefined)?.data ||
              (data as { data?: unknown[]; groups?: unknown[] } | null | undefined)?.groups ||
              [];
          const now = new Date().toISOString();
          type GroupRow = {
            group_id: string;
            name: string;
            description: string | null;
            participant_count: number;
            is_admin: boolean;
            whatsapp_connection_id: string;
            updated_at: string;
          };
          const rows = apiGroups
            .map((g: Record<string, unknown>): GroupRow | null => {
              const groupJid = (g.id || g.jid || g.groupJid) as string | undefined;
              if (!groupJid) return null;
              return {
                group_id: groupJid,
                name: (g.subject || g.name || 'Grupo sem nome') as string,
                description: (g.desc || g.description || null) as string | null,
                participant_count: (g.size ||
                  (Array.isArray(g.participants) ? g.participants.length : 0)) as number,
                is_admin: g.announce === true || g.iAmAdmin === true,
                whatsapp_connection_id: conn.id,
                updated_at: now,
              };
            })
            .filter((r: GroupRow | null): r is GroupRow => r !== null);

          if (rows.length > 0) {
            const { error: upsertError } = await supabase
              .from('whatsapp_groups')
              .upsert(rows, { onConflict: 'group_id' });
            if (upsertError) {
              log.error(`Error upserting groups for conn ${conn.id}:`, upsertError);
              totalErrors++;
            } else {
              totalSynced += rows.length;
            }
          }
        } catch (err) {
          log.error(`Sync error for connection ${conn.name}:`, err);
          totalErrors++;
        }
      }

      setIsSyncing(false);
      await fetchGroups();
      if (totalErrors > 0)
        toast.warning(`Sincronização parcial: ${totalSynced} grupos, ${totalErrors} erro(s)`);
      else toast.success(`${totalSynced} grupo(s) sincronizados!`);
    },
    [connections, fetchGroups]
  );

  const handleAddGroup = useCallback(
    async (newGroup: {
      name: string;
      group_id: string;
      description: string;
      whatsapp_connection_id: string;
      category: string;
    }) => {
      if (!newGroup.name || !newGroup.group_id) {
        feedback.warning('Preencha os campos obrigatórios');
        return false;
      }
      let success = false;
      await feedback.withFeedback(
        async () => {
          const { error } = await supabase.from('whatsapp_groups').insert({
            name: newGroup.name,
            group_id: newGroup.group_id,
            description: newGroup.description || null,
            whatsapp_connection_id: newGroup.whatsapp_connection_id || null,
            category: newGroup.category || null,
          });
          if (error) throw error;
        },
        {
          loadingMessage: 'Adicionando grupo...',
          successMessage: 'Grupo adicionado!',
          errorMessage: 'Erro ao adicionar grupo',
          onSuccess: () => {
            success = true;
            fetchGroups();
          },
        }
      );
      return success;
    },
    [feedback, fetchGroups]
  );

  const handleDeleteGroup = useCallback(
    async (id: string) => {
      await feedback.withFeedback(
        async () => {
          const { error } = await supabase.from('whatsapp_groups').delete().eq('id', id);
          if (error) throw error;
        },
        {
          loadingMessage: 'Excluindo...',
          successMessage: 'Grupo excluído!',
          errorMessage: 'Erro ao excluir',
          onSuccess: () => fetchGroups(),
        }
      );
    },
    [feedback, fetchGroups]
  );

  const handleBroadcast = useCallback(
    async (broadcastMessage: string) => {
      if (!broadcastMessage.trim()) {
        toast.error('Digite uma mensagem');
        return;
      }
      const groupsToSend = groups.filter((g) => selectedGroups.has(g.id));
      if (groupsToSend.length === 0) {
        toast.error('Selecione pelo menos um grupo');
        return;
      }

      let sent = 0,
        failed = 0;
      for (const group of groupsToSend) {
        const conn = connections.find((c) => c.id === group.whatsapp_connection_id);
        if (!conn?.instance_id) {
          failed++;
          continue;
        }
        const evoName = evolutionInstanceName(conn);
        if (!evoName) {
          log.warn(
            `[handleBroadcast] skipping group ${group.id} — conn has no routable instance name`
          );
          failed++;
          continue;
        }
        try {
          let error: unknown;
          try {
            await sendText({
              remoteJid: group.group_id,
              text: broadcastMessage,
              instance: evoName,
            });
          } catch (err) {
            error = err;
          }
          if (error) failed++;
          else sent++;
          if (groupsToSend.indexOf(group) < groupsToSend.length - 1)
            await new Promise((r) => setTimeout(r, 2000));
        } catch {
          failed++;
        }
      }
      setSelectedGroups(new Set());
      if (failed > 0) toast.warning(`Enviado para ${sent} grupo(s), ${failed} falha(s)`);
      else toast.success(`Mensagem enviada para ${sent} grupo(s)!`);
    },
    [connections, groups, selectedGroups, setSelectedGroups]
  );

  const handleCategoryChange = useCallback(
    async (groupId: string, category: string | null) => {
      const { error } = await supabase
        .from('whatsapp_groups')
        .update({ category })
        .eq('id', groupId);
      if (error) {
        toast.error('Erro ao atualizar categoria');
        return;
      }
      toast.success('Categoria atualizada');
      const group = groups.find((g) => g.id === groupId);
      if (group) {
        const { error: catErr } = await dbFrom('contacts')
          .update({ group_category: category })
          .like('phone', `%${group.group_id.replace('@g.us', '')}%`);
        if (catErr)
          log.warn('Failed to update group_category on contacts', { error: catErr.message });
      }
      setGroups((prev) => prev.map((g) => (g.id === groupId ? { ...g, category } : g)));
    },
    [groups, setGroups]
  );

  return {
    handleAutoSync,
    handleAddGroup,
    handleDeleteGroup,
    handleBroadcast,
    handleCategoryChange,
  };
}
