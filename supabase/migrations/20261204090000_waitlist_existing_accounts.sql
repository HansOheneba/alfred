-- A waitlist row for an email that already has an account is joined. The
-- sign-up trigger marks rows that exist when the account is made; this marks
-- rows made after it (someone with an account joining the list, or the team
-- inviting them from the back office), so no one with an account is ever
-- shown as waiting or invited, or sent an invite.

create or replace function public.waitlist_mark_existing_account()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.account_created_at is null then
    -- Read through jsonb so a users table without email or created_at columns (test databases) still works.
    select coalesce((to_jsonb(u) ->> 'created_at')::timestamptz, now()) into new.account_created_at
    from auth.users u
    where lower(to_jsonb(u) ->> 'email') = new.email
    order by to_jsonb(u) ->> 'created_at'
    limit 1;
  end if;
  return new;
end;
$$;

revoke all on function public.waitlist_mark_existing_account() from public, anon, authenticated;

drop trigger if exists waitlist_mark_existing_account on public.waitlist;
create trigger waitlist_mark_existing_account
  before insert on public.waitlist
  for each row execute function public.waitlist_mark_existing_account();

-- Catch up rows made after their account, like an invite sent to someone already signed up.
update public.waitlist w set account_created_at = coalesce((to_jsonb(u) ->> 'created_at')::timestamptz, now())
from auth.users u
where w.email = lower(to_jsonb(u) ->> 'email') and w.account_created_at is null;
