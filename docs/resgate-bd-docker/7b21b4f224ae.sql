-- Resgatado de volume Docker orfao (esquema 7b21b4f224ae); NAO e migration.
-- Itens: FUNCTION:getlim
-- Bancos de origem (exemplos): 8b76cdf396ec/postgres (+0)

CREATE FUNCTION public.chk() RETURNS integer
    LANGUAGE plpgsql
    AS $$
declare v numeric; v_acima boolean;
begin
  select getlim() into v;
  raise notice 'v=%', v;
  if (select 10::numeric > 0) then
    v_acima := getlim() >= -1;
    raise notice 'ramo sim acima=%', v_acima;
  end if;
  return 1;
end $$;
CREATE FUNCTION public.getlim() RETURNS numeric
    LANGUAGE plpgsql
    AS $$
declare v numeric;
begin
  select 10::numeric / 100 where 10 > 0 into v;
  return v;
end $$;
