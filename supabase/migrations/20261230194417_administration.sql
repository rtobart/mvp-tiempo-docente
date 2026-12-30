-- Account scope is independent of participation as an observed teacher.
create table public.td_admins (
  user_id uuid primary key references auth.users(id),
  type text not null check (type in ('directivo', 'privado', 'organizacion'))
);
alter table public.td_admins enable row level security;
revoke all on public.td_admins from public, anon, authenticated;
grant select on public.td_admins to authenticated;
create policy td_admin_self on public.td_admins for select to authenticated using (user_id = (select auth.uid()));

-- Existing single-school owners retain their scope.
insert into public.td_admins(user_id, type)
select owner_id, 'directivo' from public.td_schools;
alter table public.td_schools drop constraint td_schools_owner_id_key;
alter table public.td_schools add column rbd text check (length(rbd) <= 30);
alter table public.td_schools add column commune text check (length(commune) <= 100);
create index td_schools_owner on public.td_schools(owner_id);
create unique index td_schools_owner_name on public.td_schools(owner_id, lower(name));
alter table public.td_schools add constraint td_school_admin foreign key (owner_id) references public.td_admins(user_id);

-- Keep the existing accompaniment engine internal to the administration entry point.
alter function td_private.command(jsonb) rename to accompaniment_command;
revoke execute on function td_private.accompaniment_command(jsonb) from authenticated;

create function td_private.command(p jsonb) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_type text;
  v_id uuid;
  v_name text;
  v_rbd text;
  v_commune text;
begin
  if v_actor is null or td_private.verified_email() is null then
    raise exception 'Inicia sesión con un correo confirmado.';
  end if;
  if p->>'action' = 'school' then
    -- Serialize creation even when the account does not yet have a school.
    perform pg_advisory_xact_lock(hashtextextended(v_actor::text, 0));
    select type into v_type from public.td_admins where user_id = v_actor;
    if v_type is null then
      v_type := p->>'admin_type';
      if v_type is null or v_type not in ('directivo','privado','organizacion') then
        raise exception 'Selecciona el tipo de administración.';
      end if;
      insert into public.td_admins(user_id, type) values (v_actor, v_type);
    elsif v_type = 'directivo' and exists (select 1 from public.td_schools where owner_id = v_actor) then
      raise exception 'Una cuenta directiva puede administrar un solo colegio.';
    end if;
    v_name := td_private.required(p->>'name', 'Nombre', 120);
    v_rbd := nullif(btrim(p->>'rbd'), '');
    v_commune := nullif(btrim(p->>'commune'), '');
    insert into public.td_schools(owner_id, name, rbd, commune) values(v_actor, v_name, v_rbd, v_commune)
      returning id into v_id;
    return v_id;
  elsif p->>'action' = 'edit_school' then
    v_id := (p->>'school_id')::uuid;
    if not td_private.is_owner(v_id) then raise exception 'Solo el administrador de este colegio puede editarlo.'; end if;
    update public.td_schools set name = td_private.required(p->>'name', 'Nombre', 120),
      rbd = nullif(btrim(p->>'rbd'), ''), commune = nullif(btrim(p->>'commune'), '')
      where id = v_id;
    return v_id;
  end if;
  return td_private.accompaniment_command(p);
end;
$$;

revoke execute on function td_private.command(jsonb) from public, anon, authenticated;
grant execute on function td_private.command(jsonb) to authenticated;
create or replace function public.td_command(p jsonb) returns uuid
language sql security invoker set search_path = ''
as $$ select td_private.command(p) $$;
