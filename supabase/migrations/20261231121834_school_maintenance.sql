-- Superadmin controls the institution's operational status independently of profile and membership status.
create table public.td_school_events (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.td_schools(id),
  actor_id uuid not null references auth.users(id),
  previous_status text not null check (previous_status in ('active','disabled')),
  new_status text not null check (new_status in ('active','disabled')),
  reason text,
  created_at timestamptz not null default now(),
  check (previous_status<>new_status)
);
create index td_school_events_school on public.td_school_events(school_id,created_at);
alter table public.td_school_events enable row level security;
revoke all on public.td_school_events from public,anon,authenticated;
grant select on public.td_school_events to authenticated;
create policy td_school_events_read on public.td_school_events for select to authenticated using(td_private.is_superadmin());

-- An active workspace owner can still see the name and status of a disabled school.
-- Academic access remains governed by is_owner/access_school/is_teacher, which require activation.
create or replace function td_private.can_view_school(p_school uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select td_private.is_superadmin() or td_private.access_school(p_school)
    or exists(select 1 from public.td_school_memberships m where m.school_id=p_school and m.user_id=auth.uid())
    or exists(select 1 from public.td_schools s join public.td_workspaces w on w.id=s.workspace_id
      where s.id=p_school and w.owner_user_id=auth.uid() and (
        (w.kind='private' and td_private.active_role()='privado') or
        (w.kind='institutional' and td_private.active_role()='organizacion')))
$$;

create function td_private.change_school_status(p_school uuid,p_status text,p_reason text) returns void
language plpgsql security definer set search_path='' as $$
declare previous_status text;
begin
  if not td_private.is_superadmin() then raise exception 'Solo el superadmin puede cambiar el estado de un colegio.'; end if;
  if p_status is null or p_status not in ('active','disabled') then raise exception 'Estado de colegio inválido.'; end if;
  select status into previous_status from public.td_schools where id=p_school for update;
  if not found then raise exception 'Colegio inexistente.'; end if;
  if previous_status=p_status then return; end if;
  update public.td_schools set status=p_status where id=p_school;
  insert into public.td_school_events(school_id,actor_id,previous_status,new_status,reason)
    values(p_school,auth.uid(),previous_status,p_status,nullif(btrim(p_reason),''));
end $$;
revoke execute on function td_private.change_school_status(uuid,text,text) from public,anon,authenticated;

-- Extend the existing transactional governance entry point, preserving all other actions.
alter function td_private.governance(jsonb) rename to account_governance;
revoke execute on function td_private.account_governance(jsonb) from public,anon,authenticated;
create function td_private.governance(p jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
  if p->>'action'='school_status' then
    perform td_private.change_school_status((p->>'school_id')::uuid,p->>'status',p->>'reason');
    return '{}'::jsonb;
  end if;
  return td_private.account_governance(p);
end $$;
revoke execute on function td_private.governance(jsonb) from public,anon,authenticated;
grant execute on function td_private.governance(jsonb) to authenticated;
create or replace function public.td_governance(p jsonb) returns jsonb
language sql security invoker set search_path='' as $$ select td_private.governance(p) $$;
revoke execute on function public.td_governance(jsonb) from public,anon;
grant execute on function public.td_governance(jsonb) to authenticated;
