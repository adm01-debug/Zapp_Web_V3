-- Resgatado de volume Docker orfao (esquema 965dd20da7eb); NAO e migration.
-- Itens: TABLE:pt2, TABLE:pt2_a
-- Bancos de origem (exemplos): a997f184d5e3/hashv (+0)

CREATE TABLE public.pt2 (
    a integer
)
PARTITION BY RANGE (a);
CREATE TABLE public.pt2_a (
    a integer
);
ALTER TABLE ONLY public.pt2 ATTACH PARTITION public.pt2_a FOR VALUES FROM (0) TO (10000);
