-- Two changes that make every read of someone's accounting cheaper.
--
-- 1. Undo copies live in their own table. Each audit entry used to carry a full
--    copy of the accounting from before that change (about 4 MB for a ledger
--    with an imported history), so the saved record grew toward 50 copies and
--    every page load unpacked all of them. The saved record now keeps each
--    entry's details with an empty `before`, and the copy moves to
--    public.accounting_undo, read only when someone undoes.
--
-- 2. The source version is a counter. It used to serialise and hash every
--    payment, bank text, import and rule on each call, twice per page load.
--    Triggers now bump a per-owner counter whenever one of those rows changes,
--    and the version is read from that counter.
--
-- Import receipts and previews that still match the current version are moved
-- onto the new version, so undoing an import works exactly as it did before.

-- The empty `before` that readers already use in place of an undo copy.
create or replace function public.alfred_accounting_omitted_before()
returns jsonb language sql immutable set search_path=public as $$
  select '{"accounts":[],"movements":[],"snapshots":[],"transfers":[],"settlements":[]}'::jsonb
$$;
revoke all on function public.alfred_accounting_omitted_before() from public,anon,authenticated;

-- 1. Undo copies -------------------------------------------------------------

create table if not exists public.accounting_undo (
  owner_id uuid not null references public.profiles(id) on delete cascade,
  revision bigint not null,
  before jsonb not null,
  primary key (owner_id, revision)
);
alter table public.accounting_undo enable row level security;
revoke all on table public.accounting_undo from public,anon,authenticated;

-- Whatever writes the saved record, full undo copies are moved out of it.
-- Copies for entries no longer in the bounded audit are dropped.
create or replace function public.alfred_keep_accounting_undo_apart()
returns trigger language plpgsql set search_path=public as $$
declare
  entry jsonb;
  kept jsonb := '[]'::jsonb;
  revisions bigint[] := '{}';
  omitted constant jsonb := public.alfred_accounting_omitted_before();
begin
  if jsonb_typeof(new.state->'audit') is distinct from 'array' then return new; end if;
  for entry in select value from jsonb_array_elements(new.state->'audit') with ordinality as items(value, position) order by position loop
    if jsonb_typeof(entry->'before') = 'object' and entry->'before' is distinct from omitted and entry ? 'revision' then
      insert into public.accounting_undo(owner_id, revision, before)
        values (new.owner_id, (entry->>'revision')::bigint, entry->'before')
        on conflict (owner_id, revision) do update set before = excluded.before;
      entry := jsonb_set(entry, '{before}', omitted);
    end if;
    kept := kept || jsonb_build_array(entry);
    if entry ? 'revision' then revisions := revisions || (entry->>'revision')::bigint; end if;
  end loop;
  new.state := jsonb_set(new.state, '{audit}', kept);
  delete from public.accounting_undo where owner_id = new.owner_id and revision <> all(revisions);
  return new;
end $$;
revoke all on function public.alfred_keep_accounting_undo_apart() from public,anon,authenticated;

drop trigger if exists accounting_undo_apart on public.accounting_states;
create trigger accounting_undo_apart
  before insert or update of state on public.accounting_states
  for each row execute function public.alfred_keep_accounting_undo_apart();

-- Move the copies already saved.
update public.accounting_states set state = state
  where exists (
    select 1 from jsonb_array_elements(case when jsonb_typeof(state->'audit') = 'array' then state->'audit' else '[]'::jsonb end) entry
    where jsonb_typeof(entry->'before') = 'object' and entry->'before' is distinct from public.alfred_accounting_omitted_before()
  );

-- 2. Source version counter ---------------------------------------------------

-- No foreign key: a counter must never stop a payment or bank text from saving.
create table if not exists public.accounting_source_versions (
  owner_id uuid primary key,
  version bigint not null default 0
);
alter table public.accounting_source_versions enable row level security;
revoke all on table public.accounting_source_versions from public,anon,authenticated;

-- The new version for an owner with no changes yet is 'c:0'. Receipts and
-- previews that match today's hashed version are moved onto it before the
-- function changes, so nothing that could be undone or confirmed now stops
-- working. Anything that no longer matches was already out of date.
update public.finance_import_receipts r set source_version_after = 'c:0'
  where r.source_version_after = public.alfred_accounting_source_version(r.owner_id);
update public.finance_import_previews p set source_version = 'c:0'
  where p.source_version = public.alfred_accounting_source_version(p.owner_id);

create or replace function public.alfred_bump_accounting_source_version()
returns trigger language plpgsql set search_path=public as $$
declare
  owners uuid[];
begin
  -- Legacy rows with no owner belong to nobody's accounting, so they bump nothing.
  owners := case tg_op
    when 'INSERT' then array[new.owner_id]
    when 'DELETE' then array[old.owner_id]
    else array[new.owner_id, old.owner_id] end;
  insert into public.accounting_source_versions(owner_id, version)
    select distinct owner, 1 from unnest(owners) as changed(owner) where owner is not null
    on conflict (owner_id) do update set version = public.accounting_source_versions.version + 1;
  return null;
end $$;
revoke all on function public.alfred_bump_accounting_source_version() from public,anon,authenticated;

do $triggers$
declare source text;
begin
  foreach source in array array['transactions', 'bank_messages', 'imported_finance_sources', 'account_rule_states'] loop
    if to_regclass('public.' || source) is null then continue; end if;
    execute format('drop trigger if exists accounting_source_changed on public.%I', source);
    execute format('drop trigger if exists accounting_source_updated on public.%I', source);
    execute format('create trigger accounting_source_changed after insert or delete on public.%I for each row execute function public.alfred_bump_accounting_source_version()', source);
    -- An update that changes nothing left the old hash the same, so it leaves the counter alone too.
    execute format('create trigger accounting_source_updated after update on public.%I for each row when (old.* is distinct from new.*) execute function public.alfred_bump_accounting_source_version()', source);
  end loop;
end $triggers$;

create or replace function public.alfred_accounting_source_version(owner uuid)
returns text language sql stable set search_path=public as $$
  select 'c:' || coalesce((select version from public.accounting_source_versions where owner_id = owner), 0)::text
$$;
revoke all on function public.alfred_accounting_source_version(uuid) from public,anon,authenticated;

-- Deployment marker: the app reads undo copies from public.accounting_undo once this exists.
create or replace function public.alfred_lighter_accounting_reads_20261130_v1()
returns text language sql immutable set search_path=public as $$ select 'alfred.lighter-accounting-reads:20261130:v1'::text $$;
revoke all on function public.alfred_lighter_accounting_reads_20261130_v1() from public,anon,authenticated;
