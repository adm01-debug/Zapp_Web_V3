-- Resgatado de volume Docker orfao (esquema c7781b6498e1); NAO e migration.
-- Itens: TABLE:caso_notx, TABLE:caso_d, TABLE:caso_a
-- Bancos de origem (exemplos): 7d43758da038/postgres (+0)

CREATE TABLE public.caso_a (
    id integer
);
ALTER TABLE ONLY public.caso_a ALTER COLUMN id SET (pg_attver=22577432);
CREATE TABLE public.caso_d (
    id integer
);
ALTER TABLE ONLY public.caso_d ALTER COLUMN id SET (pg_attver=22675928);
CREATE TABLE public.caso_notx (
    id integer
);
ALTER TABLE ONLY public.caso_notx ALTER COLUMN id SET (pg_attver=22695184);
