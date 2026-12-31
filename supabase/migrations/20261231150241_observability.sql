-- Authenticated accesses and bounded, sanitised application diagnostics.
create table public.td_access_sessions (
  session_id uuid primary key,
  user_id uuid not null,
  email text,
  signed_in_at timestamptz not null,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);
create index td_access_sessions_recent on public.td_access_sessions(last_seen_at desc,session_id);
create index td_access_sessions_user on public.td_access_sessions(user_id,last_seen_at desc);

create table public.td_observability_events (
  id uuid primary key,
  actor_id uuid,
  created_at timestamptz not null default now(),
  severity text not null check (severity in ('error','warning','slow')),
  operation text not null check (length(operation)<=80),
  code text not null check (length(code)<=64),
  http_status integer check (http_status between 100 and 599),
  duration_ms integer check (duration_ms between 0 and 300000),
  location text check (length(location)<=150),
  release text not null check (length(release)<=40)
);
create index td_observability_events_recent on public.td_observability_events(created_at desc,id);
create index td_observability_events_severity on public.td_observability_events(severity,created_at desc);

alter table public.td_access_sessions enable row level security;
alter table public.td_observability_events enable row level security;
revoke all on public.td_access_sessions,public.td_observability_events from public,anon,authenticated;
grant select on public.td_access_sessions,public.td_observability_events to authenticated;
create policy td_access_sessions_read on public.td_access_sessions for select to authenticated using ((select td_private.is_superadmin()));
create policy td_observability_events_read on public.td_observability_events for select to authenticated using ((select td_private.is_superadmin()));

-- Existing Auth sessions provide initial sign-in timestamps without inventing earlier activity.
insert into public.td_access_sessions(session_id,user_id,email,signed_in_at,first_seen_at,last_seen_at)
  select s.id,s.user_id,u.email,s.created_at,s.created_at,s.created_at from auth.sessions s join auth.users u on u.id=s.user_id
  where s.created_at >= now()-interval '90 days';

-- Only the verified JWT and Auth's session row determine the account and sign-in timestamp.
create function td_private.record_access() returns void
language plpgsql security definer set search_path='' as $$
declare sid uuid; actor uuid:=auth.uid(); account_email text; session_created timestamptz;
begin
  if actor is null then raise exception 'Autenticación requerida.'; end if;
  sid:=nullif(auth.jwt()->>'session_id','')::uuid;
  select u.email,s.created_at into account_email,session_created from auth.sessions s join auth.users u on u.id=s.user_id
    where s.id=sid and s.user_id=actor;
  if session_created is null then return; end if;
  insert into public.td_access_sessions(session_id,user_id,email,signed_in_at)
    values(sid,actor,account_email,session_created)
  on conflict(session_id) do update set last_seen_at=now(),email=excluded.email
    where public.td_access_sessions.last_seen_at<now()-interval '15 minutes';
end $$;
revoke execute on function td_private.record_access() from public,anon,authenticated;
grant execute on function td_private.record_access() to authenticated;
create function public.td_record_access() returns void language sql security invoker set search_path='' as $$ select td_private.record_access() $$;
revoke execute on function public.td_record_access() from public,anon;
grant execute on function public.td_record_access() to authenticated;

create table td_private.observability_quota (
  bucket text not null,
  day date not null,
  used integer not null,
  primary key(bucket,day)
);
alter table td_private.observability_quota enable row level security;
revoke all on td_private.observability_quota from public,anon,authenticated;
create function td_private.consume_observability_quota(p_bucket text,p_limit integer) returns boolean
language plpgsql set search_path='' as $$
declare consumed boolean;
begin
  insert into td_private.observability_quota(bucket,day,used)
    values(p_bucket,(now() at time zone 'UTC')::date,1)
    on conflict(bucket,day) do update set used=td_private.observability_quota.used+1
      where td_private.observability_quota.used<p_limit
    returning true into consumed;
  return coalesce(consumed,false);
end $$;
revoke execute on function td_private.consume_observability_quota(text,integer) from public,anon,authenticated;

-- Client diagnostics are untrusted. Accept only bounded identifiers, never arbitrary messages or payloads.
create function td_private.record_observation(p jsonb) returns boolean
language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); event_id uuid; event_severity text:=p->>'severity'; event_operation text:=p->>'operation'; event_code text:=p->>'code';
  event_location text:=p->>'location'; event_release text:=p->>'release'; status_value integer; duration_value integer;
begin
  if p->>'id' is null or (p->>'id') !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then return false; end if;
  event_id:=(p->>'id')::uuid;
  if event_severity is null or event_severity not in ('error','warning','slow') then return false; end if;
  if event_operation is null or event_operation !~ '^(auth\.(sign_in|sign_up|recover|update_password|sign_out|callback)|browser\.(error|rejection|render)|read\.(td_profiles|td_workspaces|td_school_memberships|td_profile_events|td_school_events|td_schools|td_teachers|td_courses|td_rubrics|td_cycles|td_visits)|registration\.prepare|catalog\.read|governance\.(claim|complete|join|profile_status|membership_status|school_status|generate_code|revoke_code|code_status)|command\.(school|edit_school|teacher|course|rubric|cycle|observe|feedback|sign))$' then return false; end if;
  if event_code is null or event_code !~ '^[a-zA-Z0-9_]{1,64}$' then return false; end if;
  if event_location is not null and event_location !~ '^[a-zA-Z0-9_.-]{1,128}:[0-9]{1,7}:[0-9]{1,7}$' then return false; end if;
  if event_release is null or event_release !~ '^[a-zA-Z0-9_-]{1,40}$' then return false; end if;
  if p->>'http_status' is not null then
    if (p->>'http_status') !~ '^[1-5][0-9]{2}$' then return false; end if;
    status_value:=(p->>'http_status')::integer;
  end if;
  if p->>'duration_ms' is not null then
    if (p->>'duration_ms') !~ '^[0-9]{1,6}$' then return false; end if;
    duration_value:=(p->>'duration_ms')::integer;
    if duration_value>300000 then return false; end if;
  end if;
  if exists(select 1 from public.td_observability_events where id=event_id) then return true; end if;
  if actor is null then
    if event_operation !~ '^(auth\.|browser\.|registration\.|catalog\.)' then return false; end if;
    if not td_private.consume_observability_quota('anon',200) then return false; end if;
  else
    if not td_private.consume_observability_quota('user:'||actor::text,100) then return false; end if;
    if not td_private.consume_observability_quota('authenticated',2000) then return false; end if;
  end if;
  insert into public.td_observability_events(id,actor_id,severity,operation,code,http_status,duration_ms,location,release)
    values(event_id,actor,event_severity,event_operation,event_code,status_value,duration_value,event_location,event_release)
    on conflict(id) do nothing;
  return true;
end $$;
revoke execute on function td_private.record_observation(jsonb) from public,anon,authenticated;
grant execute on function td_private.record_observation(jsonb) to anon,authenticated;
create function public.td_record_observation(p jsonb) returns boolean language sql security invoker set search_path='' as $$ select td_private.record_observation(p) $$;
revoke execute on function public.td_record_observation(jsonb) from public;
grant execute on function public.td_record_observation(jsonb) to anon,authenticated;

create function public.td_observability_summary(p_since timestamptz) returns jsonb
language plpgsql stable security invoker set search_path='' as $$
begin
  if not td_private.is_superadmin() then raise exception 'Solo el superadmin puede consultar observabilidad.'; end if;
  return jsonb_build_object(
    'sessions',(select count(*) from public.td_access_sessions where last_seen_at>=p_since),
    'users',(select count(distinct user_id) from public.td_access_sessions where last_seen_at>=p_since),
    'errors',(select count(*) from public.td_observability_events where created_at>=p_since and severity='error'),
    'warnings',(select count(*) from public.td_observability_events where created_at>=p_since and severity='warning'),
    'slow',(select count(*) from public.td_observability_events where created_at>=p_since and severity='slow'));
end $$;
revoke execute on function public.td_observability_summary(timestamptz) from public,anon;
grant execute on function public.td_observability_summary(timestamptz) to authenticated;

-- Expire telemetry without touching Auth's own audit records or academic/governance data.
create extension if not exists pg_cron with schema pg_catalog;
select cron.schedule('td-observability-retention','17 3 * * *', $$
  delete from public.td_observability_events where created_at < now()-interval '90 days';
  delete from public.td_access_sessions where last_seen_at < now()-interval '90 days';
  delete from td_private.observability_quota where day < (now() at time zone 'UTC')::date-2;
$$);
