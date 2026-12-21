-- Resgatado de volume Docker orfao (esquema 000030070771); NAO e migration.
-- Itens: FUNCTION:leitura_papeis_alheias, FUNCTION:leitura_papeis_proprias, FUNCTION:leitura_papeis
-- Bancos de origem (exemplos): a010e063ef79/singu_rbac_teste, 945aa1be1235/singu_rbac_teste, 8b971cd76961/singu_rbac_teste, d715c49ff72e/singu_rbac_teste, 967286aa82c6/t1 (+54)

CREATE FUNCTION public.leitura_papeis() RETURNS TABLE(user_id uuid, role public.app_role)
    LANGUAGE sql
    SET search_path TO 'public', 'pg_temp'
    AS $$ SELECT ur.user_id, ur.role FROM public.user_roles ur $$;
CREATE FUNCTION public.leitura_papeis_alheias(uid_persona uuid) RETURNS integer
    LANGUAGE sql
    SET search_path TO 'public', 'pg_temp'
    AS $$ SELECT count(*)::int FROM public.leitura_papeis() l WHERE l.user_id <> uid_persona $$;
CREATE FUNCTION public.leitura_papeis_proprias(uid_persona uuid) RETURNS integer
    LANGUAGE sql
    SET search_path TO 'public', 'pg_temp'
    AS $$ SELECT count(*)::int FROM public.leitura_papeis() l WHERE l.user_id = uid_persona $$;
