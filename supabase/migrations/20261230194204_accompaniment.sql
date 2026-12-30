-- The API exposes read-only tables plus one transactional command.
create schema td_private;
revoke all on schema td_private from public;
grant usage on schema td_private to authenticated;

create table public.td_schools (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 1 and 120),
  owner_id uuid not null unique references auth.users(id)
);
create table public.td_teachers (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.td_schools(id),
  name text not null check (length(btrim(name)) between 1 and 120),
  email text not null check (email = lower(btrim(email)) and length(email) between 3 and 254),
  unique (school_id, email),
  unique (school_id, id)
);
create table public.td_courses (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.td_schools(id),
  name text not null check (length(btrim(name)) between 1 and 80),
  unique (school_id, id)
);
create unique index td_courses_name on public.td_courses (school_id, lower(name));
create table public.td_rubrics (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.td_schools(id),
  name text not null check (length(btrim(name)) between 1 and 120),
  criteria jsonb not null check (jsonb_typeof(criteria) = 'array' and jsonb_array_length(criteria) between 1 and 30),
  unique (school_id, id)
);
create table public.td_cycles (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.td_schools(id),
  teacher_id uuid not null,
  course_id uuid not null,
  rubric_id uuid not null,
  created_at timestamptz not null default now(),
  foreign key (school_id, teacher_id) references public.td_teachers(school_id, id),
  foreign key (school_id, course_id) references public.td_courses(school_id, id),
  foreign key (school_id, rubric_id) references public.td_rubrics(school_id, id)
);
create index td_cycles_teacher on public.td_cycles (teacher_id, course_id);
create table public.td_visits (
  id uuid primary key default gen_random_uuid(),
  cycle_id uuid not null references public.td_cycles(id),
  number integer not null check (number > 0),
  observed_on date not null,
  subject text not null check (length(btrim(subject)) between 1 and 120),
  scores jsonb not null check (jsonb_typeof(scores) = 'object'),
  evidence text not null check (length(btrim(evidence)) between 1 and 2000),
  feedback text check (length(btrim(feedback)) between 1 and 2000),
  agreement text check (length(btrim(agreement)) between 1 and 2000),
  next_on date check (next_on > observed_on),
  prior_progress text check (prior_progress in ('pending', 'progress', 'achieved')),
  prior_evidence text check (length(btrim(prior_evidence)) between 1 and 2000),
  final boolean not null default false,
  observer_signed_at timestamptz,
  teacher_signed_at timestamptz,
  unique (cycle_id, number),
  check (
    (feedback is null and agreement is null and next_on is null and prior_progress is null and prior_evidence is null
      and not final and observer_signed_at is null and teacher_signed_at is null)
    or
    (feedback is not null and agreement is not null
      and ((final and number >= 2 and next_on is null) or (not final and next_on is not null))
      and ((number = 1 and prior_progress is null and prior_evidence is null)
        or (number > 1 and prior_progress is not null and prior_evidence is not null)))
  )
);

-- Authenticated email is resolved from auth.users and must be confirmed.
create function td_private.verified_email() returns text
language sql stable security definer set search_path = ''
as $$
  select lower(email) from auth.users where id = auth.uid() and email_confirmed_at is not null
$$;
create function td_private.is_owner(p_school uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select auth.uid() is not null and exists (
    select 1 from public.td_schools where id = p_school and owner_id = auth.uid()
  )
$$;
create function td_private.is_teacher(p_teacher uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.td_teachers where id = p_teacher and email = td_private.verified_email()
  )
$$;
create function td_private.access_school(p_school uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select td_private.is_owner(p_school) or exists (
    select 1 from public.td_teachers where school_id = p_school and email = td_private.verified_email()
  )
$$;
create function td_private.access_cycle(p_cycle uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.td_cycles where id = p_cycle
      and (td_private.is_owner(school_id) or td_private.is_teacher(teacher_id))
  )
$$;

alter table public.td_schools enable row level security;
alter table public.td_teachers enable row level security;
alter table public.td_courses enable row level security;
alter table public.td_rubrics enable row level security;
alter table public.td_cycles enable row level security;
alter table public.td_visits enable row level security;

revoke all on public.td_schools, public.td_teachers, public.td_courses, public.td_rubrics, public.td_cycles, public.td_visits from public, anon, authenticated;
grant select on public.td_schools, public.td_teachers, public.td_courses, public.td_rubrics, public.td_cycles, public.td_visits to authenticated;

create policy td_school_read on public.td_schools for select to authenticated
  using (td_private.access_school(id));
create policy td_teacher_read on public.td_teachers for select to authenticated
  using (td_private.is_owner(school_id) or td_private.is_teacher(id));
create policy td_course_read on public.td_courses for select to authenticated
  using (td_private.access_school(school_id));
create policy td_rubric_read on public.td_rubrics for select to authenticated
  using (td_private.access_school(school_id));
create policy td_cycle_read on public.td_cycles for select to authenticated
  using (td_private.is_owner(school_id) or td_private.is_teacher(teacher_id));
create policy td_visit_read on public.td_visits for select to authenticated
  using (td_private.access_cycle(cycle_id));

create function td_private.required(p_value text, p_label text, p_max integer default 2000) returns text
language plpgsql immutable set search_path = ''
as $$
begin
  if p_value is null or length(btrim(p_value)) not between 1 and p_max then
    raise exception '% debe contener entre 1 y % caracteres.', p_label, p_max;
  end if;
  return btrim(p_value);
end;
$$;

create function td_private.command(p jsonb) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_actor_email text := td_private.verified_email();
  v_action text := p->>'action';
  v_school uuid;
  v_cycle public.td_cycles%rowtype;
  v_visit public.td_visits%rowtype;
  v_latest public.td_visits%rowtype;
  v_criteria jsonb;
  v_criterion jsonb;
  v_scores jsonb;
  v_email text;
  v_date date;
  v_final boolean;
  v_progress text;
  v_prior text;
  v_id uuid;
  v_number integer;
begin
  if v_actor is null or v_actor_email is null then
    raise exception 'Inicia sesión con un correo confirmado.';
  end if;
  if v_action = 'school' then
    insert into public.td_schools(name, owner_id)
      values (td_private.required(p->>'name', 'Nombre', 120), v_actor) returning id into v_id;
    return v_id;
  end if;

  if v_action in ('teacher', 'course', 'rubric', 'cycle') then
    v_school := (p->>'school_id')::uuid;
    if not td_private.is_owner(v_school) then raise exception 'Solo el observador puede realizar esta acción.'; end if;
    -- Serialize new-cycle checks for a school, including concurrent submissions.
    perform 1 from public.td_schools where id = v_school for update;
    if v_action = 'teacher' then
      v_email := lower(td_private.required(p->>'email', 'Correo', 254));
      if v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' or v_email = v_actor_email then
        raise exception 'Ingresa un correo válido y distinto al del observador.';
      end if;
      insert into public.td_teachers(school_id, name, email)
        values (v_school, td_private.required(p->>'name', 'Nombre', 120), v_email) returning id into v_id;
    elsif v_action = 'course' then
      insert into public.td_courses(school_id, name)
        values (v_school, td_private.required(p->>'name', 'Curso', 80)) returning id into v_id;
    elsif v_action = 'rubric' then
      v_criteria := p->'criteria';
      if jsonb_typeof(v_criteria) is distinct from 'array' then raise exception 'Rúbrica inválida.'; end if;
      if jsonb_array_length(v_criteria) not between 1 and 30 then raise exception 'La rúbrica requiere entre 1 y 30 indicadores.'; end if;
      if (select count(distinct item->>'id') from jsonb_array_elements(v_criteria) item) <> jsonb_array_length(v_criteria) then
        raise exception 'Cada indicador debe ser único.';
      end if;
      for v_criterion in select value from jsonb_array_elements(v_criteria)
      loop
        perform td_private.required(v_criterion->>'id', 'Identificador', 80);
        perform td_private.required(v_criterion->>'area', 'Dimensión', 80);
        perform td_private.required(v_criterion->>'label', 'Indicador', 300);
        if jsonb_typeof(v_criterion->'weight') is distinct from 'number'
          or (v_criterion->>'weight')::numeric not in (1,2,3,4,5) then
          raise exception 'La ponderación debe estar entre 1 y 5.';
        end if;
      end loop;
      insert into public.td_rubrics(school_id, name, criteria)
        values (v_school, td_private.required(p->>'name', 'Nombre', 120), v_criteria) returning id into v_id;
    else
      if exists (
        select 1 from public.td_cycles c
        where c.school_id = v_school and c.teacher_id = (p->>'teacher_id')::uuid and c.course_id = (p->>'course_id')::uuid
          and not exists (select 1 from public.td_visits v where v.cycle_id = c.id and v.final
            and v.observer_signed_at is not null and v.teacher_signed_at is not null)
      ) then raise exception 'Ya existe un proceso abierto para este docente y curso.'; end if;
      insert into public.td_cycles(school_id, teacher_id, course_id, rubric_id)
        values (v_school, (p->>'teacher_id')::uuid, (p->>'course_id')::uuid, (p->>'rubric_id')::uuid) returning id into v_id;
    end if;
    return v_id;
  end if;

  -- All observation, feedback and signature transitions lock the same cycle first.
  if v_action = 'observe' then
    select * into v_cycle from public.td_cycles where id = (p->>'cycle_id')::uuid;
  elsif v_action in ('feedback', 'sign') then
    select * into v_visit from public.td_visits where id = (p->>'visit_id')::uuid;
    select * into v_cycle from public.td_cycles where id = v_visit.cycle_id;
  else
    raise exception 'Acción desconocida.';
  end if;
  if v_cycle.id is null or not (
    td_private.is_owner(v_cycle.school_id) or (v_action = 'sign' and td_private.is_teacher(v_cycle.teacher_id))
  ) then raise exception 'Proceso inexistente o acceso denegado.'; end if;
  select * into v_cycle from public.td_cycles where id = v_cycle.id for update;
  select * into v_latest from public.td_visits where cycle_id = v_cycle.id order by number desc limit 1;
  if v_action = 'observe' then
    if v_latest.id is not null and (v_latest.final or v_latest.observer_signed_at is null or v_latest.teacher_signed_at is null) then
      raise exception 'Completa y firma la retroalimentación anterior antes de registrar otra observación.';
    end if;
    v_date := (p->>'observed_on')::date;
    if v_date is null or v_date > (now() at time zone 'America/Santiago')::date
      or (v_latest.id is not null and v_date <= v_latest.observed_on) then
      raise exception 'La fecha de observación debe ser posterior a la anterior y no futura.';
    end if;
    select criteria into v_criteria from public.td_rubrics where id = v_cycle.rubric_id;
    v_scores := p->'scores';
    if jsonb_typeof(v_scores) is distinct from 'object' then raise exception 'Puntaje inválido.'; end if;
    if (select count(*) from jsonb_object_keys(v_scores)) <> jsonb_array_length(v_criteria) then
      raise exception 'Selecciona un nivel para todos los indicadores.';
    end if;
    for v_criterion in select value from jsonb_array_elements(v_criteria)
    loop
      if jsonb_typeof(v_scores->(v_criterion->>'id')) is distinct from 'number'
        or (v_scores->>(v_criterion->>'id'))::numeric not in (0,1,2,3) then
        raise exception 'Selecciona un nivel válido para todos los indicadores.';
      end if;
    end loop;
    v_number := coalesce(v_latest.number, 0) + 1;
    insert into public.td_visits(cycle_id, number, observed_on, subject, scores, evidence)
      values (v_cycle.id, v_number, v_date, td_private.required(p->>'subject', 'Asignatura', 120),
        v_scores, td_private.required(p->>'evidence', 'Evidencia')) returning id into v_id;
    return v_id;
  end if;

  -- Re-read after acquiring the lock, to prevent races and duplicate signatures.
  select * into v_visit from public.td_visits where id = v_visit.id;
  if v_visit.id is distinct from v_latest.id then raise exception 'Esta observación ya es histórica.'; end if;
  if v_action = 'feedback' then
    if v_visit.feedback is not null then raise exception 'La retroalimentación publicada es inmutable.'; end if;
    v_final := coalesce((p->>'final')::boolean, false);
    v_date := (p->>'next_on')::date;
    if v_final and v_visit.number < 2 then raise exception 'El cierre requiere al menos dos observaciones.'; end if;
    if (v_final and v_date is not null) or (not v_final and (v_date is null or v_date <= v_visit.observed_on)) then
      raise exception 'Fija una fecha posterior a la observación para el seguimiento.';
    end if;
    v_progress := p->>'prior_progress';
    v_prior := p->>'prior_evidence';
    if v_visit.number > 1 then
      if v_progress is null or v_progress not in ('pending', 'progress', 'achieved') then raise exception 'Evalúa el acuerdo anterior.'; end if;
      v_prior := td_private.required(v_prior, 'Evidencia del acuerdo anterior');
    elsif v_progress is not null or v_prior is not null then
      raise exception 'El diagnóstico inicial no tiene un acuerdo anterior.';
    end if;
    update public.td_visits set feedback = td_private.required(p->>'feedback', 'Retroalimentación'),
      agreement = td_private.required(p->>'agreement', 'Acuerdo'), next_on = v_date, final = v_final,
      prior_progress = v_progress, prior_evidence = v_prior where id = v_visit.id;
  else
    if v_visit.feedback is null then raise exception 'Primero publica la retroalimentación.'; end if;
    if td_private.is_owner(v_cycle.school_id) then
      if v_visit.observer_signed_at is not null then raise exception 'Ya firmaste esta retroalimentación.'; end if;
      update public.td_visits set observer_signed_at = now() where id = v_visit.id;
    elsif td_private.is_teacher(v_cycle.teacher_id) then
      if v_visit.teacher_signed_at is not null then raise exception 'Ya firmaste esta retroalimentación.'; end if;
      update public.td_visits set teacher_signed_at = now() where id = v_visit.id;
    else
      raise exception 'Acceso denegado.';
    end if;
  end if;
  return v_visit.id;
end;
$$;

revoke execute on all functions in schema td_private from public, anon, authenticated;
grant execute on function td_private.is_owner(uuid), td_private.is_teacher(uuid), td_private.access_school(uuid), td_private.access_cycle(uuid), td_private.command(jsonb) to authenticated;

-- Invoker wrapper: the privileged implementation is in the non-exposed schema.
create function public.td_command(p jsonb) returns uuid
language sql security invoker set search_path = ''
as $$ select td_private.command(p) $$;
revoke execute on function public.td_command(jsonb) from public, anon;
grant execute on function public.td_command(jsonb) to authenticated;
