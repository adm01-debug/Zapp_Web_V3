-- Resgatado de volume Docker orfao (esquema cc0c0b6bd586); NAO e migration.
-- Itens: TYPE:contact_state, TYPE:text_range, TYPE:contact_label, FUNCTION:get_contact
-- Bancos de origem (exemplos): 3a34cda99dd4/db_a, ed9bd6f4686e/db_a (+0)

CREATE TYPE public.contact_label AS (
	name text,
	priority integer
);
CREATE TYPE public.contact_state AS ENUM (
    'active',
    'inactive',
    'archived'
);
CREATE TYPE public.text_range AS RANGE (
    subtype = text,
    multirange_type_name = public.text_multirange,
    subtype_opclass = public.text_custom_ops,
    collation = pg_catalog."C"
);
CREATE FUNCTION public.get_contact(p_id bigint) RETURNS text
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$ SELECT 'contact:' || p_id::text $$;
CREATE FUNCTION public.get_contact(p_email text) RETURNS text
    LANGUAGE sql STABLE
    SET search_path TO 'public'
    AS $$ SELECT p_email $$;
CREATE FUNCTION public.get_contact(p_id bigint, p_verbose boolean) RETURNS text
    LANGUAGE sql STABLE
    SET search_path TO 'public'
    AS $$ SELECT p_id::text || ':' || p_verbose::text $$;
