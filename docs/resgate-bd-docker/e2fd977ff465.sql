-- Resgatado de volume Docker orfao (esquema e2fd977ff465); NAO e migration.
-- Itens: FUNCTION:trg_fn
-- Bancos de origem (exemplos): 4ca350f92364/postgres, 52c5a8d83cb9/postgres (+0)

CREATE FUNCTION public.trg_fn() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    AS $$
begin
  if new.v is null then raise exception 'v obrigatorio'; end if;
  return new;
end $$;
CREATE TRIGGER t_trg BEFORE INSERT ON public.t FOR EACH ROW EXECUTE FUNCTION public.trg_fn();
