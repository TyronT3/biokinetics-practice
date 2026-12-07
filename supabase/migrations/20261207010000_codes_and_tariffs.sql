-- ICD-10 lookup (SA Master Industry Table), tariff codes, and per-scheme rates.

create extension if not exists pg_trgm with schema extensions;

-- ============================================================ ICD-10

-- Loaded from the National Department of Health's ICD-10 Master Industry Table.
create table public.icd10_codes (
  code           text primary key,
  description    text not null,
  category       text not null default '', -- the 3-character code's description
  valid_clinical boolean not null default true, -- may be used on a claim at all
  valid_primary  boolean not null default true, -- may be the first (primary) diagnosis
  gender         text not null default '',
  age_range      text not null default '',
  active         boolean not null default true, -- false = retired in SA
  favourite      boolean not null default false
);
create index icd10_codes_description_trgm on public.icd10_codes
  using gin (description extensions.gin_trgm_ops);
create index icd10_codes_favourite_idx on public.icd10_codes (favourite) where favourite;

-- ============================================================ tariffs

create table public.tariff_codes (
  id                  bigint generated always as identity primary key,
  code                text not null unique,
  description         text not null default '',
  default_price_cents integer not null default 0, -- the practice's own rate
  notes               text not null default ''
);

-- What a particular medical scheme pays for a code in a given year.
create table public.scheme_tariffs (
  id          bigint generated always as identity primary key,
  scheme      text not null,
  year        integer not null,
  code        text not null references public.tariff_codes (code) on update cascade on delete cascade,
  price_cents integer not null,
  unique (scheme, year, code)
);
create index scheme_tariffs_code_idx on public.scheme_tariffs (code);
create index scheme_tariffs_lookup_idx on public.scheme_tariffs (lower(scheme), code, year desc);

do $$
declare t text;
begin
  foreach t in array array['icd10_codes', 'tariff_codes', 'scheme_tariffs'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format(
      'create policy "admin full access" on public.%I for all to authenticated
         using ((select public.is_admin())) with check ((select public.is_admin()))', t);
  end loop;
end $$;

-- What the client's scheme pays for a code: its most recent rate up to this year,
-- or null if there is none or scheme rates are switched off in Settings.
create function public.scheme_rate(p_code text, p_scheme text)
returns integer
language sql
stable
security invoker
set search_path = ''
as $$
  select st.price_cents
    from public.scheme_tariffs st, public.settings s
   where s.key = 'invoice' and coalesce((s.value->>'useSchemeRates')::boolean, false)
     and lower(trim(st.scheme)) = lower(trim(coalesce(p_scheme, '')))
     and st.code = p_code
     and st.year <= extract(year from public.practice_now())
   order by st.year desc
   limit 1;
$$;
revoke execute on function public.scheme_rate(text, text) from public, anon;
grant execute on function public.scheme_rate(text, text) to authenticated;

-- Draft invoices now use scheme rates / the tariff list when a session has a tariff code.
create or replace function public.create_draft_invoice(p_client_id bigint, p_appointment_ids bigint[] default '{}')
returns bigint
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_id    bigint;
  v_terms integer;
  v_today date := public.practice_now()::date;
begin
  if not public.is_admin() then raise exception 'Not allowed'; end if;

  v_terms := coalesce((select (value->>'paymentTermsDays')::int from public.settings where key = 'invoice'), 30);
  insert into public.invoices (client_id, issue_date, due_date)
  values (p_client_id, v_today, v_today + v_terms)
  returning id into v_id;

  insert into public.invoice_lines
    (invoice_id, appointment_id, service_date, tariff_code, icd10, description, quantity, unit_price_cents, sort_order)
  select v_id, a.id, a.start_at::date, coalesce(s.tariff_code, ''), c.default_icd10,
         coalesce(s.name, 'Session'), 1,
         -- scheme rate (if on) > session type price > tariff list default
         coalesce(
           public.scheme_rate(s.tariff_code, c.medical_aid_name),
           nullif(s.price_cents, 0),
           (select t.default_price_cents from public.tariff_codes t where t.code = s.tariff_code),
           0),
         row_number() over (order by a.start_at)
  from public.appointments a
  join public.clients c on c.id = a.client_id
  left join public.session_types s on s.id = a.session_type_id
  where a.id = any (p_appointment_ids) and a.client_id = p_client_id;

  return v_id;
end;
$$;
