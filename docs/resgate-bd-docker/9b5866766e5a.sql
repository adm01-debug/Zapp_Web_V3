-- Resgatado de volume Docker orfao (esquema 9b5866766e5a); NAO e migration.
-- Itens: TRIGGER:trg1
-- Bancos de origem (exemplos): 543c2b09b779/postgres, 0c457a5ec2d1/postgres (+0)

CREATE TRIGGER trg1 BEFORE INSERT ON public.t1 FOR EACH ROW EXECUTE FUNCTION public.tg();
