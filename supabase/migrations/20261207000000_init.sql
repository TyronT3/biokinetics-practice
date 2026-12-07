-- Practice management: initial schema.
--
-- Security model
--   * Only users listed in public.admins (the practitioner) can read or write any table.
--   * Anonymous visitors never touch tables directly. They can only call:
--       get_public_info()   practice name/contact + bookable session types
--       get_availability()  start times marked available or not, with no client details
--       book_appointment()  validates the slot and books it atomically
--
-- Times
--   Appointment times are stored as local wall-clock time (timestamp without time zone)
--   in the practice's time zone, set in practice_now() below.

-- ============================================================ admins

create table public.admins (
  user_id uuid primary key references auth.users (id) on delete cascade
);
alter table public.admins enable row level security;

create function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.admins where user_id = (select auth.uid()));
$$;

create policy "admins can see themselves" on public.admins
  for select to authenticated using (user_id = (select auth.uid()));

create function public.practice_now()
returns timestamp
language sql
stable
set search_path = ''
as $$
  select (now() at time zone 'Africa/Johannesburg')::timestamp;
$$;

-- ============================================================ tables

create table public.settings (
  key   text primary key,
  value jsonb not null default '{}'
);

create table public.working_hours (
  id         bigint generated always as identity primary key,
  weekday    smallint not null check (weekday between 0 and 6), -- 0 = Sunday
  start_time time not null,
  end_time   time not null,
  check (end_time > start_time)
);

create table public.session_types (
  id              bigint generated always as identity primary key,
  name            text not null,
  description     text not null default '',
  duration_min    integer not null check (duration_min > 0),
  price_cents     integer not null default 0,
  tariff_code     text not null default '',
  bookable_online boolean not null default true,
  active          boolean not null default true,
  sort_order      integer not null default 0
);

create table public.clients (
  id                    bigint generated always as identity primary key,
  first_name            text not null,
  last_name             text not null,
  email                 text not null default '',
  phone                 text not null default '',
  id_number             text not null default '',
  date_of_birth         date,
  address               text not null default '',
  medical_aid_name      text not null default '',
  medical_aid_plan      text not null default '',
  medical_aid_number    text not null default '',
  dependant_code        text not null default '',
  main_member_name      text not null default '',
  main_member_id_number text not null default '',
  default_icd10         text not null default '',
  referring_doctor      text not null default '',
  notes                 text not null default '',
  created_at            timestamptz not null default now()
);
create index clients_email_idx on public.clients (lower(email));

create table public.appointments (
  id                   bigint generated always as identity primary key,
  client_id            bigint not null references public.clients (id) on delete restrict,
  session_type_id      bigint references public.session_types (id) on delete set null,
  start_at             timestamp not null,
  end_at               timestamp not null,
  status               text not null default 'booked'
                       check (status in ('booked', 'completed', 'cancelled', 'no_show')),
  source               text not null default 'admin' check (source in ('admin', 'online')),
  notes                text not null default '', -- practitioner's notes
  client_notes         text not null default '', -- what the client wrote when booking
  confirmation_token   uuid not null default gen_random_uuid(),
  confirmation_sent_at timestamptz,
  created_at           timestamptz not null default now(),
  check (end_at > start_at)
);
create index appointments_start_idx on public.appointments (start_at);
create index appointments_client_idx on public.appointments (client_id);
create index appointments_session_type_idx on public.appointments (session_type_id);

create table public.blocked_times (
  id       bigint generated always as identity primary key,
  start_at timestamp not null,
  end_at   timestamp not null,
  reason   text not null default '',
  check (end_at > start_at)
);
create index blocked_times_start_idx on public.blocked_times (start_at);

create table public.invoices (
  id         bigint generated always as identity primary key,
  number     text unique, -- assigned when issued
  client_id  bigint not null references public.clients (id) on delete restrict,
  status     text not null default 'draft' check (status in ('draft', 'issued', 'void')),
  issue_date date not null,
  due_date   date not null,
  notes      text not null default '',
  sent_at    timestamptz,
  created_at timestamptz not null default now()
);
create index invoices_client_idx on public.invoices (client_id);

create table public.invoice_lines (
  id               bigint generated always as identity primary key,
  invoice_id       bigint not null references public.invoices (id) on delete cascade,
  appointment_id   bigint references public.appointments (id) on delete set null,
  service_date     date not null,
  tariff_code      text not null default '',
  icd10            text not null default '',
  description      text not null,
  quantity         integer not null default 1 check (quantity > 0),
  unit_price_cents integer not null default 0,
  sort_order       integer not null default 0
);
create index invoice_lines_invoice_idx on public.invoice_lines (invoice_id);
create index invoice_lines_appointment_idx on public.invoice_lines (appointment_id);

create table public.payments (
  id           bigint generated always as identity primary key,
  invoice_id   bigint not null references public.invoices (id) on delete cascade,
  paid_on      date not null,
  amount_cents integer not null check (amount_cents > 0),
  method       text not null default 'EFT',
  reference    text not null default '',
  created_at   timestamptz not null default now()
);
create index payments_invoice_idx on public.payments (invoice_id);

-- ============================================================ row level security: admin only

do $$
declare t text;
begin
  foreach t in array array['settings', 'working_hours', 'session_types', 'clients', 'appointments',
                           'blocked_times', 'invoices', 'invoice_lines', 'payments'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format(
      'create policy "admin full access" on public.%I for all to authenticated
         using ((select public.is_admin())) with check ((select public.is_admin()))', t);
  end loop;
end $$;

-- ============================================================ views (respect RLS of the caller)

create view public.appointment_overview with (security_invoker = true) as
select
  a.*,
  c.first_name,
  c.last_name,
  c.email as client_email,
  s.name as session_name,
  s.price_cents,
  (select l.invoice_id
     from public.invoice_lines l join public.invoices i on i.id = l.invoice_id
    where l.appointment_id = a.id and i.status <> 'void'
    limit 1) as invoice_id
from public.appointments a
join public.clients c on c.id = a.client_id
left join public.session_types s on s.id = a.session_type_id;

create view public.invoice_overview with (security_invoker = true) as
select
  i.*,
  c.first_name,
  c.last_name,
  coalesce((select sum(l.quantity * l.unit_price_cents) from public.invoice_lines l where l.invoice_id = i.id), 0)::bigint
    as total_cents,
  coalesce((select sum(p.amount_cents) from public.payments p where p.invoice_id = i.id), 0)::bigint
    as paid_cents
from public.invoices i
join public.clients c on c.id = i.client_id;

-- ============================================================ public booking functions

create function public.get_public_info()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'practice', (
      select coalesce(jsonb_build_object(
        'name', value->>'name', 'practitioner', value->>'practitioner',
        'qualification', value->>'qualification', 'address', value->>'address',
        'phone', value->>'phone', 'email', value->>'email'), '{}')
      from public.settings where key = 'practice'),
    'booking', (
      select coalesce(jsonb_build_object(
        'intro', value->>'intro', 'maxDaysAhead', (value->>'maxDaysAhead')::int), '{}')
      from public.settings where key = 'booking'),
    'today', public.practice_now()::date,
    'sessionTypes', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', id, 'name', name, 'description', description,
        'duration_min', duration_min, 'price_cents', price_cents) order by sort_order, name)
      from public.session_types where active and bookable_online), '[]')
  );
$$;

-- Every start time within working hours for each day, marked available or not.
-- Unavailable = overlaps a booking (plus buffer) or blocked time, inside the notice
-- period, or beyond the booking horizon.
create function public.get_availability(p_session_type_id bigint, p_from date, p_days integer default 7)
returns table (slot_start timestamp, slot_end timestamp, available boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_cfg      jsonb;
  v_duration integer;
  v_step     integer;
  v_buffer   interval;
  v_earliest timestamp;
  v_last     date;
begin
  select duration_min into v_duration
    from public.session_types
   where id = p_session_type_id and active and bookable_online;
  if v_duration is null then
    raise exception 'Unknown session type';
  end if;

  v_cfg      := coalesce((select value from public.settings where key = 'booking'), '{}');
  v_step     := greatest(5, coalesce((v_cfg->>'slotIntervalMin')::int, 30));
  v_buffer   := make_interval(mins => coalesce((v_cfg->>'bufferMin')::int, 0));
  v_earliest := public.practice_now() + make_interval(mins => round(coalesce((v_cfg->>'minNoticeHours')::numeric, 12) * 60)::int);
  v_last     := public.practice_now()::date + coalesce((v_cfg->>'maxDaysAhead')::int, 60);
  p_days     := least(greatest(p_days, 1), 14);

  return query
  with starts as (
    select (d.day + wh.start_time + make_interval(mins => m))::timestamp as s
    from (select (p_from + i) as day from generate_series(0, p_days - 1) as i) d
    join public.working_hours wh on wh.weekday = extract(dow from d.day)
    cross join lateral generate_series(
      0, (extract(epoch from (wh.end_time - wh.start_time)) / 60)::int - v_duration, v_step) as m
  )
  select
    st.s,
    st.s + make_interval(mins => v_duration),
    st.s >= v_earliest
      and st.s::date <= v_last
      and not exists (
        select 1 from public.appointments a
         where a.status <> 'cancelled'
           and st.s < a.end_at + v_buffer
           and st.s + make_interval(mins => v_duration) > a.start_at - v_buffer)
      and not exists (
        select 1 from public.blocked_times b
         where st.s < b.end_at
           and st.s + make_interval(mins => v_duration) > b.start_at)
  from starts st
  order by st.s;
end;
$$;

create function public.book_appointment(
  p_session_type_id    bigint,
  p_start              timestamp,
  p_first_name         text,
  p_last_name          text,
  p_email              text,
  p_phone              text,
  p_medical_aid_name   text default '',
  p_medical_aid_number text default '',
  p_notes              text default ''
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_type   public.session_types;
  v_client bigint;
  v_appt   public.appointments;
begin
  p_first_name := left(trim(coalesce(p_first_name, '')), 80);
  p_last_name  := left(trim(coalesce(p_last_name, '')), 80);
  p_email      := left(lower(trim(coalesce(p_email, ''))), 120);
  p_phone      := left(trim(coalesce(p_phone, '')), 40);
  p_medical_aid_name   := left(trim(coalesce(p_medical_aid_name, '')), 80);
  p_medical_aid_number := left(trim(coalesce(p_medical_aid_number, '')), 40);
  p_notes      := left(trim(coalesce(p_notes, '')), 1000);

  if p_first_name = '' or p_last_name = '' then
    raise exception 'Please enter your first and last name.';
  end if;
  if p_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' then
    raise exception 'Please enter a valid email address.';
  end if;
  if length(regexp_replace(p_phone, '\D', '', 'g')) < 9 then
    raise exception 'Please enter a valid phone number.';
  end if;

  select * into v_type from public.session_types where id = p_session_type_id and active and bookable_online;
  if not found then
    raise exception 'That session type is not available.';
  end if;

  -- One online booking at a time, so two people can't take the same slot.
  perform pg_advisory_xact_lock(hashtext('public.book_appointment'));

  if not exists (
    select 1 from public.get_availability(p_session_type_id, p_start::date, 1) g
     where g.slot_start = p_start and g.available
  ) then
    raise exception 'SLOT_TAKEN';
  end if;

  select id into v_client from public.clients where lower(email) = p_email order by id limit 1;
  if found then
    -- Only fill gaps: never overwrite details the practice already has.
    update public.clients set
      phone = case when phone = '' then p_phone else phone end,
      medical_aid_name = case when medical_aid_name = '' then p_medical_aid_name else medical_aid_name end,
      medical_aid_number = case when medical_aid_number = '' then p_medical_aid_number else medical_aid_number end
    where id = v_client;
  else
    insert into public.clients (first_name, last_name, email, phone, medical_aid_name, medical_aid_number)
    values (p_first_name, p_last_name, p_email, p_phone, p_medical_aid_name, p_medical_aid_number)
    returning id into v_client;
  end if;

  insert into public.appointments (client_id, session_type_id, start_at, end_at, source, client_notes)
  values (v_client, v_type.id, p_start, p_start + make_interval(mins => v_type.duration_min), 'online', p_notes)
  returning * into v_appt;

  return jsonb_build_object(
    'id', v_appt.id,
    'token', v_appt.confirmation_token,
    'start', v_appt.start_at,
    'end', v_appt.end_at,
    'session', v_type.name
  );
end;
$$;

-- ============================================================ admin functions

create function public.create_draft_invoice(p_client_id bigint, p_appointment_ids bigint[] default '{}')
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
         coalesce(s.name, 'Session'), 1, coalesce(s.price_cents, 0),
         row_number() over (order by a.start_at)
  from public.appointments a
  join public.clients c on c.id = a.client_id
  left join public.session_types s on s.id = a.session_type_id
  where a.id = any (p_appointment_ids) and a.client_id = p_client_id;

  return v_id;
end;
$$;

-- Replace a draft's header and lines in one go.
create function public.save_invoice(
  p_invoice_id bigint, p_issue_date date, p_due_date date, p_notes text, p_lines jsonb
)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then raise exception 'Not allowed'; end if;
  if not exists (select 1 from public.invoices where id = p_invoice_id and status = 'draft') then
    raise exception 'Only draft invoices can be edited.';
  end if;

  update public.invoices set issue_date = p_issue_date, due_date = p_due_date, notes = coalesce(p_notes, '')
   where id = p_invoice_id;
  delete from public.invoice_lines where invoice_id = p_invoice_id;
  insert into public.invoice_lines
    (invoice_id, appointment_id, service_date, tariff_code, icd10, description, quantity, unit_price_cents, sort_order)
  select p_invoice_id, (l->>'appointment_id')::bigint, (l->>'service_date')::date,
         coalesce(l->>'tariff_code', ''), upper(coalesce(l->>'icd10', '')), l->>'description',
         (l->>'quantity')::int, (l->>'unit_price_cents')::int, ord
  from jsonb_array_elements(p_lines) with ordinality as t (l, ord);
end;
$$;

-- Give a draft its permanent, sequential number.
create function public.issue_invoice(p_invoice_id bigint)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_cfg    jsonb;
  v_n      integer;
  v_number text;
begin
  if not public.is_admin() then raise exception 'Not allowed'; end if;
  if not exists (select 1 from public.invoices where id = p_invoice_id and status = 'draft') then
    raise exception 'Only draft invoices can be issued.';
  end if;
  if not exists (select 1 from public.invoice_lines where invoice_id = p_invoice_id) then
    raise exception 'Add at least one line before issuing.';
  end if;

  insert into public.settings (key, value) values ('invoice', '{}') on conflict (key) do nothing;
  select value into v_cfg from public.settings where key = 'invoice' for update;
  v_n := coalesce((v_cfg->>'nextNumber')::int, 1);
  loop
    v_number := coalesce(v_cfg->>'prefix', 'INV-') || lpad(v_n::text, 4, '0');
    exit when not exists (select 1 from public.invoices where number = v_number);
    v_n := v_n + 1;
  end loop;

  update public.invoices set status = 'issued', number = v_number where id = p_invoice_id;
  update public.settings set value = v_cfg || jsonb_build_object('nextNumber', v_n + 1) where key = 'invoice';
  return v_number;
end;
$$;

-- ============================================================ function permissions

revoke execute on all functions in schema public from public, anon;
grant execute on function public.get_public_info() to anon, authenticated;
grant execute on function public.get_availability(bigint, date, integer) to anon, authenticated;
grant execute on function public.book_appointment(bigint, timestamp, text, text, text, text, text, text, text)
  to anon, authenticated;
grant execute on function public.is_admin() to authenticated;
grant execute on function public.practice_now() to authenticated;
grant execute on function public.create_draft_invoice(bigint, bigint[]) to authenticated;
grant execute on function public.save_invoice(bigint, date, date, text, jsonb) to authenticated;
grant execute on function public.issue_invoice(bigint) to authenticated;

-- ============================================================ starting data (all editable in Settings)

insert into public.settings (key, value) values
  ('practice', jsonb_build_object(
    'name', 'My Biokinetics Practice', 'practitioner', '', 'qualification', 'Biokineticist',
    'practiceNumber', '', 'hpcsaNumber', '', 'vatNumber', '', 'address', '', 'phone', '', 'email', '',
    'bankName', '', 'bankAccountName', '', 'bankAccountNumber', '', 'bankBranchCode', '',
    'invoiceFooter', 'Please use the invoice number as your payment reference.')),
  ('booking', jsonb_build_object(
    'slotIntervalMin', 30, 'bufferMin', 0, 'minNoticeHours', 12, 'maxDaysAhead', 60,
    'intro', 'Choose a session type, then pick an open time that suits you.')),
  ('invoice', jsonb_build_object('prefix', 'INV-', 'nextNumber', 1, 'paymentTermsDays', 30));

insert into public.working_hours (weekday, start_time, end_time)
select d, '08:00', '17:00' from generate_series(1, 5) as d;

insert into public.session_types (name, description, duration_min, sort_order) values
  ('Initial assessment', 'First visit: history, assessment and programme planning.', 60, 1),
  ('Rehabilitation session', 'Supervised exercise rehabilitation session.', 45, 2),
  ('Follow-up consultation', 'Progress check and programme update.', 30, 3);
