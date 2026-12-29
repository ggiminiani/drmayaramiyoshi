begin;

create schema if not exists bio_private;
revoke all on schema bio_private from public, anon, authenticated;

create table public.bio_members (
  user_id uuid primary key references auth.users on delete cascade,
  display_name text not null check (length(trim(display_name)) between 1 and 120),
  role text not null check (role in ('admin', 'clinician')),
  active boolean not null default true
);

create table public.bio_patients (
  id text primary key check (id ~ '^[a-zA-Z0-9-]{1,80}$'),
  document jsonb not null,
  revision bigint not null default 1,
  updated_at timestamptz not null default now(),
  check (jsonb_typeof(document) = 'object' and document->>'id' is not distinct from id)
);
create table public.bio_consultations (
  id uuid primary key,
  patient_id text not null references public.bio_patients(id),
  kind text not null check (kind in ('initial', 'followup')),
  date date not null,
  time time(0) not null,
  next_date date check (next_date >= date),
  notes jsonb not null check (jsonb_typeof(notes) = 'object'),
  author_id uuid references auth.users on delete set null,
  author_name text not null,
  created_at timestamptz not null default now()
);
create index bio_consultations_history on public.bio_consultations (patient_id, date desc, time desc, id);

create table bio_private.audit (
  id bigint generated always as identity primary key,
  actor_id uuid,
  action text not null,
  patient_id text not null,
  entry_id text,
  created_at timestamptz not null default now()
);

alter table bio_private.audit enable row level security;
alter table public.bio_members enable row level security;
alter table public.bio_patients enable row level security;
alter table public.bio_consultations enable row level security;
revoke all on public.bio_members, public.bio_patients, public.bio_consultations from public, anon, authenticated;
grant select on public.bio_patients, public.bio_consultations to authenticated;

create function public.bio_role() returns text
language sql stable security definer set search_path = '' as $$
  select role from public.bio_members where user_id = auth.uid() and active;
$$;
revoke all on function public.bio_role() from public, anon, authenticated;
grant execute on function public.bio_role() to authenticated;

create policy bio_staff_read_patients on public.bio_patients
  for select to authenticated using ((select public.bio_role()) is not null);
create policy bio_staff_read_consultations on public.bio_consultations
  for select to authenticated using ((select public.bio_role()) is not null);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('bioimpedancia-laudos', 'bioimpedancia-laudos', false, 5242880, array['application/pdf']);

create policy bio_staff_read_reports on storage.objects for select to authenticated
  using (bucket_id = 'bioimpedancia-laudos' and (select public.bio_role()) is not null);
create policy bio_staff_upload_reports on storage.objects for insert to authenticated
  with check (bucket_id = 'bioimpedancia-laudos' and (select public.bio_role()) is not null
    and name ~ '^[a-zA-Z0-9-]{1,80}/(records|exams)/[a-zA-Z0-9-]{1,80}/[0-9a-f]{64}\.pdf$');

create function bio_private.check_patient(patient jsonb) returns void
language plpgsql set search_path = '' as $$
declare
  section text;
  items jsonb;
  item jsonb;
  path text;
begin
  if jsonb_typeof(patient) is distinct from 'object'
     or coalesce(patient->>'id', '') !~ '^[a-zA-Z0-9-]{1,80}$'
     or not coalesce(length(trim(patient->>'name')) between 1 and 100, false)
     or jsonb_typeof(patient->'records') is distinct from 'array'
     or (patient ? 'registration' and jsonb_typeof(patient->'registration') is distinct from 'object')
     or coalesce(patient #>> '{registration,cpf}', '') !~ '^([0-9]{11})?$' then
    raise exception using errcode = '22023', message = 'Paciente inválido.';
  end if;

  foreach section in array array['records', 'exams', 'treatments'] loop
    items := coalesce(patient->section, '[]'::jsonb);
    if jsonb_typeof(items) is distinct from 'array' or
       (select count(distinct value->>'id') from jsonb_array_elements(items)) <> jsonb_array_length(items) then
      raise exception using errcode = '22023', message = 'Histórico inválido.';
    end if;
    for item in select value from jsonb_array_elements(items) loop
      if jsonb_typeof(item) is distinct from 'object' or coalesce(item->>'id', '') !~ '^[a-zA-Z0-9-]{1,80}$' then
        raise exception using errcode = '22023', message = 'Identificador de registro inválido.';
      end if;
      if section <> 'treatments' and (item ? 'report' or section = 'exams') then
        path := item #>> '{report,path}';
        if not coalesce(length(item #>> '{report,name}') between 1 and 180, false)
           or not coalesce(path ~ ('^' || (patient->>'id') || '/' || section || '/' || (item->>'id') || '/[0-9a-f]{64}\.pdf$'), false)
           or not exists (select 1 from storage.objects where bucket_id = 'bioimpedancia-laudos' and name = path) then
          raise exception using errcode = '22023', message = 'PDF ausente ou inválido.';
        end if;
      end if;
    end loop;
  end loop;
end;
$$;

create function public.bio_save_patient(patient jsonb, expected_revision bigint) returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  patient_key text := patient->>'id';
  saved_revision bigint;
begin
  if public.bio_role() is null then
    raise exception using errcode = '42501', message = 'Acesso à clínica não autorizado.';
  end if;
  perform bio_private.check_patient(patient);
  if expected_revision is null then
    insert into public.bio_patients (id, document) values (patient_key, patient)
      on conflict (id) do nothing returning revision into saved_revision;
  else
    update public.bio_patients set document = patient, revision = revision + 1, updated_at = now()
      where id = patient_key and revision = expected_revision returning revision into saved_revision;
  end if;
  if saved_revision is null then
    select revision into saved_revision from public.bio_patients where id = patient_key and document = patient;
    if found then return saved_revision; end if;
    raise exception using errcode = '40001', message = 'Ficha alterada em outra sessão.';
  end if;
  insert into bio_private.audit (actor_id, action, patient_id) values (auth.uid(), 'save_patient', patient_key);
  return saved_revision;
end;
$$;

create function bio_private.merge_fields(current_fields jsonb, imported_fields jsonb) returns jsonb
language plpgsql set search_path = '' as $$
begin
  if exists (select 1 from jsonb_each(imported_fields) as field where current_fields ? field.key
             and current_fields->field.key is distinct from field.value) then
    raise exception using errcode = '40001', message = 'O backup e a ficha central têm valores divergentes.';
  end if;
  return current_fields || imported_fields;
end;
$$;

create function public.bio_import_patient(patient jsonb) returns text
language plpgsql security definer set search_path = '' as $$
declare
  patient_key text := patient->>'id';
  current_patient jsonb;
  merged jsonb;
  sections text[] := array['records', 'exams', 'treatments'];
  section text;
  item jsonb;
  items jsonb;
  position integer;
begin
  if public.bio_role() is distinct from 'admin' then
    raise exception using errcode = '42501', message = 'Somente administradores podem importar backups.';
  end if;
  perform bio_private.check_patient(patient);
  insert into public.bio_patients (id, document) values (patient_key, patient) on conflict (id) do nothing;
  if found then
    insert into bio_private.audit (actor_id, action, patient_id) values (auth.uid(), 'import_patient', patient_key);
    return 'inserted';
  end if;

  select document into strict current_patient from public.bio_patients where id = patient_key for update;
  merged := bio_private.merge_fields(current_patient - sections, patient - sections);
  foreach section in array sections loop
    if not (current_patient ? section or patient ? section) then continue; end if;
    items := coalesce(current_patient->section, '[]'::jsonb);
    for item in select value from jsonb_array_elements(coalesce(patient->section, '[]'::jsonb)) loop
      select (ordinality - 1)::integer into position from jsonb_array_elements(items) with ordinality
        where value->>'id' = item->>'id';
      if found then
        items := jsonb_set(items, array[position::text], bio_private.merge_fields(items->position, item));
      else
        items := items || jsonb_build_array(item);
      end if;
    end loop;
    merged := jsonb_set(merged, array[section], items);
  end loop;

  if merged = current_patient then return 'unchanged'; end if;
  update public.bio_patients set document = merged, revision = revision + 1, updated_at = now() where id = patient_key;
  insert into bio_private.audit (actor_id, action, patient_id) values (auth.uid(), 'merge_patient', patient_key);
  return 'merged';
end;
$$;

create function public.bio_add_consultation(visit_id uuid, patient_key text, visit_kind text,
  visit_date date, visit_time time, next_visit date, answers jsonb) returns public.bio_consultations
language plpgsql security definer set search_path = '' as $$
declare
  author text;
  saved public.bio_consultations;
begin
  select display_name into author from public.bio_members where user_id = auth.uid() and active;
  if not found then raise exception using errcode = '42501', message = 'Acesso à clínica não autorizado.'; end if;
  if visit_kind is null or visit_kind not in ('initial', 'followup') or visit_date is null or visit_time is null
     or visit_date > current_date + 1 or next_visit < visit_date
     or jsonb_typeof(answers) is distinct from 'object' or answers = '{}'::jsonb
     or octet_length(answers::text) > 100000
     or exists (select 1 from jsonb_each(answers) where jsonb_typeof(value) <> 'string' or length(value #>> '{}') > 2000) then
    raise exception using errcode = '22023', message = 'Dados da consulta inválidos.';
  end if;
  insert into public.bio_consultations (id, patient_id, kind, date, time, next_date, notes, author_id, author_name)
    values (visit_id, patient_key, visit_kind, visit_date, visit_time, next_visit, answers, auth.uid(), author)
    on conflict (id) do nothing returning * into saved;
  if found then
    insert into bio_private.audit (actor_id, action, patient_id, entry_id) values (auth.uid(), 'add_consultation', patient_key, visit_id::text);
  else
    select * into saved from public.bio_consultations where id = visit_id and author_id = auth.uid()
      and patient_id = patient_key and kind = visit_kind and date = visit_date and time = visit_time
      and next_date is not distinct from next_visit and notes = answers;
    if not found then raise exception using errcode = '40001', message = 'Identificador de consulta já utilizado.'; end if;
  end if;
  return saved;
end;
$$;

revoke all on function public.bio_save_patient(jsonb, bigint), public.bio_import_patient(jsonb),
  public.bio_add_consultation(uuid, text, text, date, time, date, jsonb) from public, anon, authenticated;
grant execute on function public.bio_save_patient(jsonb, bigint), public.bio_import_patient(jsonb),
  public.bio_add_consultation(uuid, text, text, date, time, date, jsonb) to authenticated;

do $verify$
begin
  if (select count(*) from pg_class where oid in ('public.bio_members'::regclass,
      'public.bio_patients'::regclass, 'public.bio_consultations'::regclass,
      'bio_private.audit'::regclass) and relrowsecurity) <> 4 then
    raise exception 'RLS ausente em tabela do painel.';
  end if;
  if not exists (select 1 from storage.buckets where id = 'bioimpedancia-laudos' and not public) then
    raise exception 'O bucket de laudos precisa ser privado.';
  end if;
end;
$verify$;

commit;
