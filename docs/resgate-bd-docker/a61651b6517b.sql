-- Resgatado de volume Docker orfao (esquema a61651b6517b); NAO e migration.
-- Itens: TABLE:tambem_com_rls, VIEW:minha_view
-- Bancos de origem (exemplos): 8dac532c2bc6/t (+0)

CREATE VIEW public.minha_view AS
 SELECT 1 AS x;
CREATE TABLE public.tambem_com_rls (
    id integer NOT NULL
);
ALTER TABLE ONLY public.tambem_com_rls
    ADD CONSTRAINT tambem_com_rls_pkey PRIMARY KEY (id);
ALTER TABLE public.tambem_com_rls ENABLE ROW LEVEL SECURITY;
