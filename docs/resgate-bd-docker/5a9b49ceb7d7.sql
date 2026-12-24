-- Resgatado de volume Docker orfao (esquema 5a9b49ceb7d7); NAO e migration.
-- Itens: FUNCTION:agent_knowledge_context
-- Bancos de origem (exemplos): d5ff117ed922/teste (+0)

CREATE FUNCTION public.agent_knowledge_context(p_agente text, p_consulta text, p_limite integer DEFAULT 6) RETURNS TABLE(agente_id uuid, workspace_id uuid, bases_usadas integer, trechos integer, contexto text)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $_$
DECLARE
  v_uuid    UUID;
COMMENT ON FUNCTION public.agent_knowledge_context(p_agente text, p_consulta text, p_limite integer) IS 'Contexto de conhecimento do agente: bases declaradas em agents.knowledge_base_ids, conferidas contra o workspace do agente.';
