-- Resgatado de volume Docker orfao (esquema 86d36cac92c4); NAO e migration.
-- Itens: FUNCTION:_e44_noop_trigger
-- Bancos de origem (exemplos): 676a3f3930ae/postgres, 28fc47378028/postgres (+0)

CREATE FUNCTION public._e44_noop_trigger() RETURNS trigger
    LANGUAGE plpgsql
    AS $$ BEGIN RETURN NEW; END $$;
