-- Resgatado de volume Docker orfao (esquema 6f004eb52395); NAO e migration.
-- Itens: FUNCTION:nova4, FUNCTION:nova3, FUNCTION:nova5
-- Bancos de origem (exemplos): bbd68e9b6d8a/t (+0)

CREATE FUNCTION public.nova3() RETURNS integer
    LANGUAGE sql
    AS $$ select 1 $$;
CREATE FUNCTION public.nova4() RETURNS integer
    LANGUAGE sql
    AS $$ select 1 $$;
CREATE FUNCTION public.nova5() RETURNS integer
    LANGUAGE sql
    AS $$ select 1 $$;
