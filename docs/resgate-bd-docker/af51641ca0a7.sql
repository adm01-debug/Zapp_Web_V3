-- Resgatado de volume Docker orfao (esquema af51641ca0a7); NAO e migration.
-- Itens: FUNCTION:vp2
-- Bancos de origem (exemplos): f7b8d9eab4ad/singu_dbg2 (+0)

CREATE FUNCTION public.vp2() RETURNS void
    LANGUAGE plpgsql
    AS $$
declare n int; uid uuid;
begin
  uid := auth.uid();
  select count(*) into n from public.user_roles;
  raise notice 'A uid=% n=%', uid, n;
  begin
    perform public.verificar_papeis('22222222-2222-2222-2222-222222222222'::uuid);
  exception when others then raise notice 'ERRO %', sqlerrm;
  end;
  select count(*) into n from public.user_roles;
  raise notice 'B n=%', n;
end $$;
