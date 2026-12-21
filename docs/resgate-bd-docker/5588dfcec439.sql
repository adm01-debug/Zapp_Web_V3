-- Resgatado de volume Docker orfao (esquema 5588dfcec439); NAO e migration.
-- Itens: FUNCTION:leitura_papeis_authenticated, FUNCTION:papel_visivel
-- Bancos de origem (exemplos): 903a9f94c17c/t (+0)

CREATE FUNCTION public.leitura_papeis_authenticated(persona_id text) RETURNS TABLE(user_id uuid, role public.app_role)
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_temp'
    AS $$
BEGIN
  PERFORM set_config('request.jwt.claim.sub', persona_id, false);
  SET LOCAL ROLE authenticated;
  RETURN QUERY SELECT ur.user_id, ur.role FROM public.user_roles ur;
END $$;
CREATE FUNCTION public.papel_visivel(_user_id uuid, _role public.app_role) RETURNS boolean
    LANGUAGE sql STABLE
    AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_roles t WHERE t.user_id = _user_id AND t.role = _role)
$$;
