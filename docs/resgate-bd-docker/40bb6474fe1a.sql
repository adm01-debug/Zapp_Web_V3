-- Resgatado de volume Docker orfao (esquema 40bb6474fe1a); NAO e migration.
-- Itens: FUNCTION:nova_rpc
-- Bancos de origem (exemplos): bc43ac4e43e3/t (+0)

CREATE FUNCTION public.nova_rpc() RETURNS integer
    LANGUAGE sql
    AS $$ select 1 $$;
