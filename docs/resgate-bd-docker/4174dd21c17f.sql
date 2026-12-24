-- Resgatado de volume Docker orfao (esquema 4174dd21c17f); NAO e migration.
-- Itens: TABLE:cron_log, TABLE:sched_cmd
-- Bancos de origem (exemplos): 67a66874dcfd/postgres (+0)

CREATE FUNCTION cron.schedule(a text, b text, c text) RETURNS bigint
    LANGUAGE plpgsql
    AS $$begin insert into sched_cmd values(c); return 1; end$$;
CREATE TABLE public.cron_log (
    n text
);
CREATE TABLE public.sched_cmd (
    cmd text
);
