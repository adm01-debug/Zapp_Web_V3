-- Resgatado de volume Docker orfao (esquema caeb6579b338); NAO e migration.
-- Itens: TRIGGER:trg_child, FUNCTION:trg2
-- Bancos de origem (exemplos): a997f184d5e3/ovlt (+0)

CREATE FUNCTION public.trg2() RETURNS trigger
    LANGUAGE plpgsql
    AS $$ BEGIN RETURN NEW; END $$;
CREATE TRIGGER trg_child BEFORE INSERT ON public.child FOR EACH ROW EXECUTE FUNCTION public.trg2();
