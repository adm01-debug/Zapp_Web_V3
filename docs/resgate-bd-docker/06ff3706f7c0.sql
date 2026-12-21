-- Resgatado de volume Docker orfao (esquema 06ff3706f7c0); NAO e migration.
-- Itens: TYPE:my_enum, TRIGGER:trg_t1, FUNCTION:f_over, FUNCTION:f_noarg
-- Bancos de origem (exemplos): a997f184d5e3/suptest (+0)

CREATE TYPE public.my_enum AS ENUM (
    'a',
    'b'
);
CREATE FUNCTION public.f_noarg() RETURNS integer
    LANGUAGE sql
    AS $$ SELECT 1 $$;
CREATE FUNCTION public.f_over(integer) RETURNS integer
    LANGUAGE sql
    AS $_$ SELECT $1 $_$;
CREATE FUNCTION public.f_over(text) RETURNS text
    LANGUAGE sql
    AS $_$ SELECT $1 $_$;
CREATE TABLE public.t1 (
    id integer NOT NULL,
    name text,
    st public.my_enum DEFAULT 'a'::public.my_enum
);
CREATE TRIGGER trg_t1 BEFORE INSERT ON public.t1 FOR EACH ROW EXECUTE FUNCTION public.trg_fn();
