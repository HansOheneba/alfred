create or replace function public.alfred_close_account(owner uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  address text;
begin
  if owner is null or not exists (select 1 from public.profiles where id = owner) then
    return jsonb_build_object('status', 'missing');
  end if;
  perform public.alfred_delete_owner_data(owner);
  if to_regclass('public.accounting_source_versions') is not null then
    delete from public.accounting_source_versions where owner_id = owner;
  end if;
  select lower(email) into address from auth.users where id = owner;
  if address is not null and to_regclass('public.waitlist') is not null then
    delete from public.waitlist where email = address;
  end if;
  delete from auth.users where id = owner;
  return jsonb_build_object('status', 'closed');
end;
$$;

revoke all on function public.alfred_close_account(uuid) from public, anon, authenticated;
