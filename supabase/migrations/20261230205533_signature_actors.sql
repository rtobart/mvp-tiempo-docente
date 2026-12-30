alter table public.td_visits add column observer_signed_by uuid references auth.users(id);
alter table public.td_visits add column teacher_signed_by uuid references auth.users(id);

-- Preserve the exact account that expressed intent, alongside its timestamp.
create function td_private.record_signature_actor() returns trigger
language plpgsql set search_path = ''
as $$
begin
  if old.observer_signed_at is null and new.observer_signed_at is not null then
    new.observer_signed_by := auth.uid();
  end if;
  if old.teacher_signed_at is null and new.teacher_signed_at is not null then
    new.teacher_signed_by := auth.uid();
  end if;
  return new;
end;
$$;
revoke execute on function td_private.record_signature_actor() from public, anon, authenticated;
create trigger td_visit_signature_actor before update on public.td_visits
for each row execute function td_private.record_signature_actor();

alter table public.td_visits add constraint td_observer_signature_actor check (
  (observer_signed_at is null) = (observer_signed_by is null)
) not valid;
alter table public.td_visits add constraint td_teacher_signature_actor check (
  (teacher_signed_at is null) = (teacher_signed_by is null)
) not valid;
alter table public.td_visits validate constraint td_observer_signature_actor;
alter table public.td_visits validate constraint td_teacher_signature_actor;
create index td_visit_observer_actor on public.td_visits(observer_signed_by);
create index td_visit_teacher_actor on public.td_visits(teacher_signed_by);
