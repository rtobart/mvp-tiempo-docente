-- Identity, approval and school membership are independent from academic participation.
create table public.td_profiles (
  user_id uuid primary key references auth.users(id),
  full_name text not null check (length(btrim(full_name)) between 1 and 120),
  email text not null,
  role text not null check (role in ('superadmin','organizacion','directivo','privado','docente')),
  status text not null default 'pending' check (status in ('pending','active','disabled')),
  organization_name text,
  created_at timestamptz not null default now(),
  activated_at timestamptz,
  activated_by uuid references auth.users(id),
  disabled_at timestamptz
);
create table public.td_workspaces (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('institutional','private')),
  owner_user_id uuid unique references auth.users(id),
  name text not null check (length(btrim(name)) between 1 and 120),
  status text not null default 'active' check (status in ('active','disabled')),
  created_at timestamptz not null default now(),
  check (kind <> 'private' or owner_user_id is not null)
);
create unique index td_one_platform_workspace on public.td_workspaces ((1)) where owner_user_id is null;
alter table public.td_schools add column workspace_id uuid references public.td_workspaces(id);
alter table public.td_schools add column status text not null default 'active' check (status in ('active','disabled'));
alter table public.td_schools drop constraint td_school_admin;
drop index public.td_schools_owner_name;
create index td_school_workspace on public.td_schools(workspace_id);
create table public.td_school_memberships (
  user_id uuid not null references public.td_profiles(user_id),
  school_id uuid not null references public.td_schools(id),
  role text not null check (role in ('directivo','docente')),
  status text not null default 'pending' check (status in ('pending','active','disabled')),
  created_at timestamptz not null default now(),
  activated_at timestamptz,
  activated_by uuid references auth.users(id),
  disabled_at timestamptz,
  primary key (user_id, school_id)
);
create unique index td_directive_one_school on public.td_school_memberships(user_id) where role='directivo';
create index td_memberships_school on public.td_school_memberships(school_id,role,status);
alter table public.td_teachers add column user_id uuid references auth.users(id);
create unique index td_teacher_user_per_school on public.td_teachers(school_id,user_id) where user_id is not null;
create table public.td_profile_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.td_profiles(user_id),
  actor_id uuid not null references auth.users(id),
  school_id uuid references public.td_schools(id),
  scope text not null check (scope in ('profile','membership')),
  previous_status text,
  new_status text not null check (new_status in ('pending','active','disabled')),
  reason text,
  created_at timestamptz not null default now(),
  check ((scope='membership') = (school_id is not null))
);
create index td_profile_events_user on public.td_profile_events(user_id,created_at);
create index td_profile_events_school on public.td_profile_events(school_id,created_at);

-- Private code digests and registration intents have no Data API grants.
create table td_private.school_join_codes (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.td_schools(id),
  code_hash bytea not null unique,
  created_at timestamptz not null default now(),
  created_by uuid not null references auth.users(id),
  revoked_at timestamptz,
  revoked_by uuid references auth.users(id)
);
create unique index td_one_current_code on td_private.school_join_codes(school_id) where revoked_at is null;
create table td_private.registration_intents (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  full_name text not null,
  role text not null check (role in ('organizacion','directivo','privado','docente')),
  organization_name text,
  school_id uuid references public.td_schools(id),
  code_id uuid references td_private.school_join_codes(id),
  expires_at timestamptz not null default now()+interval '30 minutes',
  used_at timestamptz
);
create index td_intents_expiry on td_private.registration_intents(expires_at);
create table td_private.registration_attempts (
  bucket text primary key,
  window_start timestamptz not null,
  attempts integer not null
);
create table td_private.superadmin_invites (
  email text primary key check (email=lower(btrim(email))),
  claimed_by uuid unique references auth.users(id),
  created_at timestamptz not null default now()
);
revoke all on td_private.school_join_codes,td_private.registration_intents,td_private.registration_attempts,td_private.superadmin_invites from public,anon,authenticated;

-- Preserve prior academic IDs and prepare legacy accounts for explicit approval.
insert into public.td_profiles(user_id,full_name,email,role,organization_name)
select a.user_id, left(coalesce(nullif(btrim(u.raw_user_meta_data->>'full_name'),''),split_part(u.email,'@',1)),120),
  lower(u.email),a.type,case when a.type='organizacion' then left(split_part(u.email,'@',1),120) end
from public.td_admins a join auth.users u on u.id=a.user_id;
insert into public.td_workspaces(kind,owner_user_id,name)
select case when role='privado' then 'private' else 'institutional' end,user_id,coalesce(organization_name,full_name)
from public.td_profiles where role in ('privado','organizacion');
insert into public.td_workspaces(kind,name) values ('institutional','Colegios institucionales');
update public.td_schools s set workspace_id=coalesce(
  (select w.id from public.td_workspaces w where w.owner_user_id=s.owner_id),
  (select w.id from public.td_workspaces w where w.owner_user_id is null));
alter table public.td_schools alter column workspace_id set not null;
create unique index td_school_workspace_rbd on public.td_schools(workspace_id,lower(btrim(rbd))) where nullif(btrim(rbd),'') is not null;
create unique index td_school_workspace_name on public.td_schools(workspace_id,lower(btrim(name)),lower(btrim(coalesce(commune,'')))) where nullif(btrim(rbd),'') is null;
insert into public.td_school_memberships(user_id,school_id,role)
select s.owner_id,s.id,'directivo' from public.td_schools s join public.td_profiles p on p.user_id=s.owner_id where p.role='directivo';
insert into public.td_profiles(user_id,full_name,email,role)
select distinct on (u.id) u.id,t.name,lower(u.email),'docente'
from auth.users u join public.td_teachers t on t.email=lower(u.email)
where u.email_confirmed_at is not null and not exists(select 1 from public.td_profiles p where p.user_id=u.id)
order by u.id,t.id;
update public.td_teachers t set user_id=p.user_id from public.td_profiles p where p.role='docente' and p.email=t.email;
insert into public.td_school_memberships(user_id,school_id,role)
select user_id,school_id,'docente' from public.td_teachers where user_id is not null on conflict do nothing;

create function td_private.active_role() returns text language sql stable security definer set search_path='' as $$
  select role from public.td_profiles where user_id=auth.uid() and status='active' and td_private.verified_email() is not null
$$;
create function td_private.is_superadmin() returns boolean language sql stable security definer set search_path='' as $$
  select coalesce(td_private.active_role()='superadmin',false)
$$;
create or replace function td_private.is_owner(p_school uuid) returns boolean language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.td_schools s join public.td_workspaces w on w.id=s.workspace_id
    where s.id=p_school and s.status='active' and w.status='active' and (
      (w.owner_user_id=auth.uid() and ((w.kind='private' and td_private.active_role()='privado') or (w.kind='institutional' and td_private.active_role()='organizacion')))
      or (w.kind='institutional' and td_private.active_role()='directivo' and exists(select 1 from public.td_school_memberships m where m.user_id=auth.uid() and m.school_id=s.id and m.role='directivo' and m.status='active'))))
$$;
create or replace function td_private.is_teacher(p_teacher uuid) returns boolean language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.td_teachers t join public.td_school_memberships m on m.user_id=t.user_id and m.school_id=t.school_id
    join public.td_schools s on s.id=t.school_id join public.td_workspaces w on w.id=s.workspace_id
    where t.id=p_teacher and t.user_id=auth.uid() and td_private.active_role()='docente' and m.role='docente' and m.status='active' and s.status='active' and w.status='active')
$$;
create or replace function td_private.access_school(p_school uuid) returns boolean language sql stable security definer set search_path='' as $$
  select td_private.is_owner(p_school) or exists(select 1 from public.td_school_memberships m join public.td_schools s on s.id=m.school_id join public.td_workspaces w on w.id=s.workspace_id
    where m.school_id=p_school and m.user_id=auth.uid() and m.role='docente' and m.status='active' and td_private.active_role()='docente' and s.status='active' and w.status='active')
$$;
create function td_private.can_manage_membership(p_school uuid,p_role text) returns boolean language sql stable security definer set search_path='' as $$
  select td_private.is_superadmin() or (p_role='docente' and td_private.is_owner(p_school))
$$;
create function td_private.can_view_profile(p_user uuid) returns boolean language sql stable security definer set search_path='' as $$
  select p_user=auth.uid() or td_private.is_superadmin() or exists(select 1 from public.td_school_memberships m where m.user_id=p_user and td_private.can_manage_membership(m.school_id,m.role))
$$;
create function td_private.can_view_school(p_school uuid) returns boolean language sql stable security definer set search_path='' as $$
  select td_private.is_superadmin() or td_private.access_school(p_school) or exists(select 1 from public.td_school_memberships m where m.school_id=p_school and m.user_id=auth.uid())
$$;
create function td_private.can_view_workspace(p_workspace uuid) returns boolean language sql stable security definer set search_path='' as $$
  select td_private.is_superadmin() or exists(select 1 from public.td_workspaces w where w.id=p_workspace and w.owner_user_id=auth.uid()) or exists(select 1 from public.td_schools s where s.workspace_id=p_workspace and td_private.can_view_school(s.id))
$$;

alter table public.td_profiles enable row level security;
alter table public.td_workspaces enable row level security;
alter table public.td_school_memberships enable row level security;
alter table public.td_profile_events enable row level security;
revoke all on public.td_profiles,public.td_workspaces,public.td_school_memberships,public.td_profile_events from public,anon,authenticated;
grant select on public.td_profiles,public.td_workspaces,public.td_school_memberships,public.td_profile_events to authenticated;
create policy td_profile_read on public.td_profiles for select to authenticated using(td_private.can_view_profile(user_id));
create policy td_workspace_read on public.td_workspaces for select to authenticated using(td_private.can_view_workspace(id));
create policy td_membership_read on public.td_school_memberships for select to authenticated using(user_id=(select auth.uid()) or td_private.can_manage_membership(school_id,role));
create policy td_events_read on public.td_profile_events for select to authenticated using(user_id=(select auth.uid()) or td_private.is_superadmin() or (scope='membership' and td_private.can_manage_membership(school_id,'docente')));
drop policy td_school_read on public.td_schools;
create policy td_school_read on public.td_schools for select to authenticated using(td_private.can_view_school(id));

-- Limit attempts by caller-specific fixed windows; validation errors below return JSON so counters persist.
create function td_private.allow_attempt(p_bucket text,p_limit integer) returns boolean language plpgsql security definer set search_path='' as $$
declare n integer;
begin
  insert into td_private.registration_attempts(bucket,window_start,attempts) values(p_bucket,now(),1)
  on conflict(bucket) do update set
    attempts=case when td_private.registration_attempts.window_start < now()-interval '15 minutes' then 1 else td_private.registration_attempts.attempts+1 end,
    window_start=case when td_private.registration_attempts.window_start < now()-interval '15 minutes' then now() else td_private.registration_attempts.window_start end
  returning attempts into n;
  return n<=p_limit;
end $$;
create function td_private.normalized_code(p_code text) returns text language sql immutable set search_path='' as $$
  select upper(regexp_replace(coalesce(p_code,''),'[[:space:]-]','','g'))
$$;
create function td_private.resolve_school(p_role text,p jsonb) returns uuid language plpgsql stable security definer set search_path='' as $$
declare s uuid; code text;
begin
  if p_role not in ('docente','directivo') then return null; end if;
  code:=td_private.normalized_code(p->>'code');
  if code<>'' then
    if p_role<>'docente' or code !~ '^[A-F0-9]{32}$' then raise exception 'Código de inscripción inválido.'; end if;
    select c.school_id into s from td_private.school_join_codes c join public.td_schools sc on sc.id=c.school_id join public.td_workspaces w on w.id=sc.workspace_id
    where c.code_hash=sha256(convert_to(code,'UTF8')) and c.revoked_at is null and sc.status='active' and w.status='active' and w.kind='private';
    if s is null then raise exception 'Código de inscripción inválido o revocado.'; end if;
  else
    select sc.id into s from public.td_schools sc join public.td_workspaces w on w.id=sc.workspace_id
    where sc.id=(p->>'school_id')::uuid and sc.status='active' and w.status='active' and w.kind='institutional';
    if s is null then raise exception 'Selecciona un colegio institucional vigente.'; end if;
  end if;
  return s;
end $$;
create function td_private.catalog() returns table(id uuid,name text,rbd text,commune text) language sql stable security definer set search_path='' as $$
  select s.id,s.name,s.rbd,s.commune from public.td_schools s join public.td_workspaces w on w.id=s.workspace_id where s.status='active' and w.status='active' and w.kind='institutional' order by s.name,s.id
$$;
create function public.td_school_catalog() returns table(id uuid,name text,rbd text,commune text) language sql stable security invoker set search_path='' as $$ select * from td_private.catalog() $$;
create function td_private.prepare_registration(p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare e text:=lower(btrim(coalesce(p->>'email',''))); role_name text:=p->>'role'; n text; org text; s uuid; intent uuid; code_id uuid; client_key text;
begin
  client_key:=left(coalesce(nullif((nullif(current_setting('request.headers',true),'')::jsonb)->>'x-real-ip',''),nullif((nullif(current_setting('request.headers',true),'')::jsonb)->>'x-forwarded-for',''),'unknown'),120);
  if not td_private.allow_attempt('ip:'||client_key,60) or not td_private.allow_attempt('email:'||left(e,254),12) then return jsonb_build_object('error','Demasiados intentos. Intenta nuevamente más tarde.'); end if;
  begin
    if length(e)>254 or e !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then raise exception 'Ingresa un correo válido.'; end if;
    if role_name is null or role_name not in ('organizacion','directivo','privado','docente') then raise exception 'Selecciona un perfil válido.'; end if;
    n:=td_private.required(p->>'full_name','Nombre completo',120);
    if role_name='organizacion' then org:=td_private.required(p->>'organization_name','Organización',120); end if;
    s:=td_private.resolve_school(role_name,p);
    if td_private.normalized_code(p->>'code')<>'' and s is not null then select id into code_id from td_private.school_join_codes where school_id=s and revoked_at is null and code_hash=sha256(convert_to(td_private.normalized_code(p->>'code'),'UTF8')); end if;
    delete from td_private.registration_intents where expires_at<now()-interval '1 day';
    insert into td_private.registration_intents(email,full_name,role,organization_name,school_id,code_id) values(e,n,role_name,org,s,code_id) returning id into intent;
    return jsonb_build_object('intent',intent);
  exception when others then return jsonb_build_object('error',case when sqlstate='22P02' then 'Selecciona un colegio válido.' else sqlerrm end);
  end;
end $$;
create function public.td_prepare_registration(p jsonb) returns jsonb language sql security invoker set search_path='' as $$ select td_private.prepare_registration(p) $$;
create function td_private.consume_intent(p_user uuid,p_email text,p_token uuid) returns boolean language plpgsql security definer set search_path='' as $$
declare i td_private.registration_intents%rowtype;
begin
  if exists(select 1 from public.td_profiles where user_id=p_user) then return false; end if;
  select * into i from td_private.registration_intents where id=p_token and email=lower(p_email) and used_at is null and expires_at>now() for update;
  if not found then return false; end if;
  if i.school_id is not null and not exists(select 1 from public.td_schools s join public.td_workspaces w on w.id=s.workspace_id where s.id=i.school_id and s.status='active' and w.status='active' and ((i.code_id is null and w.kind='institutional') or (i.role='docente' and w.kind='private' and exists(select 1 from td_private.school_join_codes c where c.id=i.code_id and c.school_id=s.id and c.revoked_at is null)))) then return false; end if;
  insert into public.td_profiles(user_id,full_name,email,role,organization_name) values(p_user,i.full_name,i.email,i.role,i.organization_name);
  insert into public.td_profile_events(user_id,actor_id,scope,new_status) values(p_user,p_user,'profile','pending');
  if i.school_id is not null then
    insert into public.td_school_memberships(user_id,school_id,role) values(p_user,i.school_id,i.role);
    insert into public.td_profile_events(user_id,actor_id,school_id,scope,new_status) values(p_user,p_user,i.school_id,'membership','pending');
  end if;
  update td_private.registration_intents set used_at=now() where id=i.id;
  return true;
end $$;
create function td_private.on_auth_signup() returns trigger language plpgsql security definer set search_path='' as $$
declare token text:=new.raw_user_meta_data->>'td_registration_intent';
begin
  if new.email is not null and token ~ '^[0-9a-fA-F-]{36}$' then
    begin perform td_private.consume_intent(new.id,new.email,token::uuid); exception when invalid_text_representation then null; end;
  end if;
  return new;
end $$;
create trigger td_profile_on_signup after insert on auth.users for each row execute function td_private.on_auth_signup();

create function td_private.audit(p_user uuid,p_school uuid,p_before text,p_after text,p_reason text) returns void language sql security definer set search_path='' as $$
  insert into public.td_profile_events(user_id,actor_id,school_id,scope,previous_status,new_status,reason)
  values(p_user,auth.uid(),p_school,case when p_school is null then 'profile' else 'membership' end,p_before,p_after,nullif(btrim(p_reason),''))
$$;
create function td_private.claim_superadmin() returns void language plpgsql security definer set search_path='' as $$
declare e text:=td_private.verified_email(); current_status text; actor uuid:=auth.uid();
begin
  if e is null then return; end if;
  perform 1 from td_private.superadmin_invites where email=e and claimed_by is null for update;
  if not found then return; end if;
  select status into current_status from public.td_profiles where user_id=actor for update;
  insert into public.td_profiles(user_id,full_name,email,role,status,activated_at,activated_by)
  values(actor,left(split_part(e,'@',1),120),e,'superadmin','active',now(),actor)
  on conflict(user_id) do update set role='superadmin',status='active',activated_at=now(),activated_by=actor,disabled_at=null;
  update td_private.superadmin_invites set claimed_by=actor where email=e;
  perform td_private.audit(actor,null,current_status,'active','Superadmin inicial verificado');
end $$;
create function td_private.ensure_workspace(p_profile public.td_profiles) returns void language plpgsql security definer set search_path='' as $$
begin
  if p_profile.role in ('organizacion','privado') then
    insert into public.td_workspaces(kind,owner_user_id,name) values(case when p_profile.role='privado' then 'private' else 'institutional' end,p_profile.user_id,coalesce(p_profile.organization_name,p_profile.full_name)) on conflict(owner_user_id) do nothing;
  end if;
end $$;
create function td_private.link_teacher(p_user uuid,p_school uuid) returns void language plpgsql security definer set search_path='' as $$
declare pr public.td_profiles%rowtype; e text;
begin
  select * into pr from public.td_profiles where user_id=p_user;
  select lower(email) into e from auth.users where id=p_user and email_confirmed_at is not null;
  if e is null then raise exception 'El docente debe confirmar su correo.'; end if;
  if exists(select 1 from public.td_teachers where school_id=p_school and user_id=p_user) then return; end if;
  -- Reuse an observer's legacy ficha with the same confirmed email, preserving evaluation IDs.
  insert into public.td_teachers(school_id,name,email,user_id) values(p_school,pr.full_name,e,p_user)
  on conflict(school_id,email) do update set user_id=excluded.user_id where public.td_teachers.user_id is null or public.td_teachers.user_id=excluded.user_id;
  if not exists(select 1 from public.td_teachers where school_id=p_school and user_id=p_user) then raise exception 'El correo está asociado a otro docente.'; end if;
end $$;
create function td_private.change_membership(p_user uuid,p_school uuid,p_status text,p_reason text) returns void language plpgsql security definer set search_path='' as $$
declare pr public.td_profiles%rowtype; m public.td_school_memberships%rowtype;
begin
  select * into pr from public.td_profiles where user_id=p_user for update;
  select * into m from public.td_school_memberships where user_id=p_user and school_id=p_school for update;
  if m.user_id is null or not td_private.can_manage_membership(p_school,m.role) or pr.role<>m.role then raise exception 'Solicitud inexistente o acceso denegado.'; end if;
  if p_status not in ('active','disabled') then raise exception 'Estado inválido.'; end if;
  if p_status='active' then
    if not exists(select 1 from auth.users where id=p_user and email_confirmed_at is not null) then raise exception 'El usuario debe confirmar su correo.'; end if;
    if not exists(select 1 from public.td_schools s join public.td_workspaces w on w.id=s.workspace_id where s.id=p_school and s.status='active' and w.status='active' and (m.role='docente' or w.kind='institutional')) then raise exception 'Colegio no habilitado.'; end if;
    if m.role='docente' then perform td_private.link_teacher(p_user,p_school); end if;
    if pr.status='pending' then
      update public.td_profiles set status='active',activated_at=now(),activated_by=auth.uid(),disabled_at=null where user_id=p_user;
      perform td_private.audit(p_user,null,'pending','active','Primera membresía aprobada');
    end if;
  end if;
  if m.status=p_status then return; end if;
  update public.td_school_memberships set status=p_status,activated_at=case when p_status='active' then now() else activated_at end,activated_by=case when p_status='active' then auth.uid() else activated_by end,disabled_at=case when p_status='disabled' then now() end where user_id=p_user and school_id=p_school;
  perform td_private.audit(p_user,p_school,m.status,p_status,p_reason);
end $$;
create function td_private.change_profile(p_user uuid,p_status text,p_reason text) returns void language plpgsql security definer set search_path='' as $$
declare pr public.td_profiles%rowtype; membership_school uuid;
begin
  if not td_private.is_superadmin() then raise exception 'Solo el superadmin puede modificar perfiles globales.'; end if;
  if p_status not in ('active','disabled') then raise exception 'Estado inválido.'; end if;
  select * into pr from public.td_profiles where user_id=p_user for update;
  if not found then raise exception 'Perfil inexistente.'; end if;
  if pr.role='superadmin' and p_status='disabled' then raise exception 'No se puede deshabilitar esta cuenta de superadmin.'; end if;
  if pr.status=p_status then return; end if;
  if p_status='active' then
    if not exists(select 1 from auth.users where id=p_user and email_confirmed_at is not null) then raise exception 'El usuario debe confirmar su correo.'; end if;
    if pr.role in ('docente','directivo') and not exists(select 1 from public.td_school_memberships m join public.td_schools s on s.id=m.school_id join public.td_workspaces w on w.id=s.workspace_id where m.user_id=p_user and m.role=pr.role and s.status='active' and w.status='active') then raise exception 'El perfil debe pertenecer a un colegio habilitado.'; end if;
    perform td_private.ensure_workspace(pr);
  end if;
  update public.td_profiles set status=p_status,activated_at=case when p_status='active' then now() else activated_at end,activated_by=case when p_status='active' then auth.uid() else activated_by end,disabled_at=case when p_status='disabled' then now() end where user_id=p_user;
  perform td_private.audit(p_user,null,pr.status,p_status,p_reason);
  if p_status='active' and pr.role='directivo' and pr.status='pending' then
    select school_id into membership_school from public.td_school_memberships where user_id=p_user and role='directivo';
    perform td_private.change_membership(p_user,membership_school,'active',p_reason);
  end if;
end $$;

create function td_private.governance(p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); e text:=td_private.verified_email(); pr public.td_profiles%rowtype; s uuid; code text; action_name text:=p->>'action';
begin
  if actor is null then raise exception 'Inicia sesión.'; end if;
  if action_name='claim' then perform td_private.claim_superadmin(); return '{}'::jsonb; end if;
  if e is null then raise exception 'Confirma tu correo electrónico.'; end if;
  if action_name='complete' then
    if not td_private.consume_intent(actor,e,(p->>'intent')::uuid) then raise exception 'La solicitud venció o el colegio ya no está disponible. Vuelve a completar el registro.'; end if;
    return '{}'::jsonb;
  end if;
  select * into pr from public.td_profiles where user_id=actor;
  if pr.user_id is null then raise exception 'Completa tu registro.'; end if;
  if action_name='join' then
    if pr.role<>'docente' or pr.status='disabled' then raise exception 'Tu cuenta no puede solicitar membresías.'; end if;
    if not td_private.allow_attempt('join:'||actor::text,20) then return jsonb_build_object('error','Demasiados intentos. Intenta nuevamente más tarde.'); end if;
    begin
      s:=td_private.resolve_school('docente',p);
      insert into public.td_school_memberships(user_id,school_id,role) values(actor,s,'docente') on conflict(user_id,school_id) do nothing;
      if found then perform td_private.audit(actor,s,null,'pending','Solicitud de inscripción'); end if;
      return jsonb_build_object('school_id',s);
    exception when others then return jsonb_build_object('error',case when sqlstate='22P02' then 'Selecciona un colegio válido.' else sqlerrm end); end;
  end if;
  if pr.status<>'active' then raise exception 'Tu perfil no está habilitado.'; end if;
  if action_name='profile_status' then perform td_private.change_profile((p->>'user_id')::uuid,p->>'status',p->>'reason');
  elsif action_name='membership_status' then perform td_private.change_membership((p->>'user_id')::uuid,(p->>'school_id')::uuid,p->>'status',p->>'reason');
  elsif action_name in ('generate_code','revoke_code','code_status') then
    s:=(p->>'school_id')::uuid;
    if pr.role<>'privado' or not td_private.is_owner(s) then raise exception 'Solo el propietario privado puede gestionar el código.'; end if;
    perform 1 from public.td_schools where id=s for update;
    if action_name='code_status' then return jsonb_build_object('active',exists(select 1 from td_private.school_join_codes where school_id=s and revoked_at is null)); end if;
    update td_private.school_join_codes set revoked_at=now(),revoked_by=actor where school_id=s and revoked_at is null;
    if action_name='generate_code' then
      code:=upper(replace(gen_random_uuid()::text,'-',''));
      insert into td_private.school_join_codes(school_id,code_hash,created_by) values(s,sha256(convert_to(code,'UTF8')),actor);
      return jsonb_build_object('code',code);
    end if;
  else raise exception 'Acción desconocida.'; end if;
  return '{}'::jsonb;
end $$;
create function public.td_governance(p jsonb) returns jsonb language sql security invoker set search_path='' as $$ select td_private.governance(p) $$;

create function td_private.check_school_identity(p_workspace uuid,p_school uuid,p_name text,p_rbd text,p_commune text) returns void language plpgsql security definer set search_path='' as $$
begin
  -- One institutional RBD, separate RBDs freely in privately owned workspaces.
  if exists(select 1 from public.td_schools s where s.workspace_id=p_workspace and s.id is distinct from p_school and ((p_rbd is not null and lower(btrim(s.rbd))=lower(p_rbd)) or ((p_rbd is null or nullif(btrim(s.rbd),'') is null) and lower(btrim(s.name))=lower(p_name) and lower(btrim(coalesce(s.commune,'')))=lower(coalesce(p_commune,''))))) then raise exception 'El colegio ya existe en este espacio.'; end if;
  if p_rbd is not null and exists(select 1 from public.td_workspaces w where w.id=p_workspace and w.kind='institutional') and exists(select 1 from public.td_schools s join public.td_workspaces w on w.id=s.workspace_id where w.kind='institutional' and s.id is distinct from p_school and lower(btrim(s.rbd))=lower(p_rbd)) then raise exception 'Ya existe un colegio institucional con ese RBD.'; end if;
end $$;
create or replace function td_private.command(p jsonb) returns uuid language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); role_name text:=td_private.active_role(); s uuid; w uuid; n text; rbd_value text; commune_value text;
begin
  if role_name is null then raise exception 'Tu perfil no está habilitado.'; end if;
  if p->>'action' in ('school','edit_school') then
    if p->>'action'='school' then
      if role_name not in ('organizacion','privado','superadmin') then raise exception 'Este perfil no puede crear colegios.'; end if;
      if role_name='superadmin' then
        select id into w from public.td_workspaces where owner_user_id is null and kind='institutional';
      else select id into w from public.td_workspaces where owner_user_id=actor and status='active'; end if;
      if w is null then raise exception 'Espacio de trabajo no habilitado.'; end if;
    else
      s:=(p->>'school_id')::uuid;
      select sc.workspace_id into w from public.td_schools sc join public.td_workspaces ws on ws.id=sc.workspace_id where sc.id=s and (td_private.is_owner(s) or (role_name='superadmin' and ws.kind='institutional'));
      if w is null then raise exception 'Solo un administrador habilitado puede editar este colegio.'; end if;
    end if;
    perform pg_advisory_xact_lock(hashtextextended('td-school-catalog',0));
    n:=td_private.required(p->>'name','Nombre',120); rbd_value:=nullif(btrim(p->>'rbd'),''); commune_value:=nullif(btrim(p->>'commune'),'');
    perform td_private.check_school_identity(w,s,n,rbd_value,commune_value);
    if s is null then insert into public.td_schools(owner_id,workspace_id,name,rbd,commune) values(actor,w,n,rbd_value,commune_value) returning id into s;
    else update public.td_schools set name=n,rbd=rbd_value,commune=commune_value where id=s; end if;
    return s;
  end if;
  return td_private.accompaniment_command(p);
end $$;

-- Only hardened wrappers and RLS helpers are callable from the API roles.
revoke execute on all functions in schema td_private from public,anon,authenticated;
grant usage on schema td_private to anon,authenticated;
grant execute on function td_private.catalog(),td_private.prepare_registration(jsonb) to anon,authenticated;
grant execute on function td_private.governance(jsonb),td_private.command(jsonb),td_private.is_owner(uuid),td_private.is_teacher(uuid),td_private.access_school(uuid),td_private.access_cycle(uuid),td_private.is_superadmin(),td_private.can_manage_membership(uuid,text),td_private.can_view_profile(uuid),td_private.can_view_school(uuid),td_private.can_view_workspace(uuid) to authenticated;
revoke execute on function public.td_school_catalog(),public.td_prepare_registration(jsonb),public.td_governance(jsonb) from public,anon,authenticated;
grant execute on function public.td_school_catalog(),public.td_prepare_registration(jsonb) to anon,authenticated;
grant execute on function public.td_governance(jsonb) to authenticated;
