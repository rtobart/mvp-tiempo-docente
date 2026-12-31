-- Synthetic access and diagnostic records are rolled back after validation.
begin;
insert into auth.users(id,email,email_confirmed_at,aud,role) values
 ('d1111111-1111-4111-8111-111111111111','td-observe-user@example.invalid',now(),'authenticated','authenticated'),
 ('d2222222-2222-4222-8222-222222222222','td-observe-admin@example.invalid',now(),'authenticated','authenticated');
insert into auth.sessions(id,user_id,created_at,updated_at) values
 ('d3333333-3333-4333-8333-333333333333','d1111111-1111-4111-8111-111111111111',now()-interval '5 minutes',now());
insert into td_private.superadmin_invites(email) values('td-observe-admin@example.invalid');

set local role authenticated;
select set_config('request.jwt.claim.sub','d1111111-1111-4111-8111-111111111111',true);
select set_config('request.jwt.claims','{"sub":"d1111111-1111-4111-8111-111111111111","role":"authenticated","session_id":"d3333333-3333-4333-8333-333333333333"}',true);
do $$
begin
  perform public.td_record_access();
  perform public.td_record_access();
  if not public.td_record_observation('{"id":"d4444444-4444-4444-8444-444444444444","severity":"error","operation":"read.td_cycles","code":"PGRST000","http_status":503,"duration_ms":1500,"release":"test","actor_id":"d2222222-2222-4222-8222-222222222222","password":"ignored"}') then raise exception 'No se pudo registrar diagnóstico'; end if;
  if not public.td_record_observation('{"id":"d4444444-4444-4444-8444-444444444444","severity":"error","operation":"read.td_cycles","code":"PGRST000","release":"test"}') then raise exception 'Reintento no idempotente'; end if;
  if public.td_record_observation('{"id":"d5555555-5555-4555-8555-555555555555","severity":"error","operation":"read.td_cycles","code":"secret@example.invalid","release":"test"}') then raise exception 'Aceptó un código libre'; end if;
  if exists(select 1 from public.td_access_sessions) or exists(select 1 from public.td_observability_events) then raise exception 'Usuario ordinario puede consultar observabilidad'; end if;
  begin
    perform public.td_observability_summary(now()-interval '1 day');
    raise exception 'Usuario ordinario obtuvo resumen';
  exception when raise_exception then
    if sqlerrm='Usuario ordinario obtuvo resumen' then raise; end if;
  end;
end $$;

-- Wrong session cannot be attributed to another user.
select set_config('request.jwt.claim.sub','d2222222-2222-4222-8222-222222222222',true);
select set_config('request.jwt.claims','{"sub":"d2222222-2222-4222-8222-222222222222","role":"authenticated","session_id":"d3333333-3333-4333-8333-333333333333"}',true);
select public.td_record_access();
select public.td_governance('{"action":"claim"}');

do $$
begin
  if (select count(*) from public.td_access_sessions where session_id='d3333333-3333-4333-8333-333333333333')<>1 then raise exception 'Sesión duplicada o inexistente'; end if;
  if not exists(select 1 from public.td_access_sessions where session_id='d3333333-3333-4333-8333-333333333333' and user_id='d1111111-1111-4111-8111-111111111111' and email='td-observe-user@example.invalid' and signed_in_at=now()-interval '5 minutes') then raise exception 'Identidad o fecha de Auth incorrecta'; end if;
  if not exists(select 1 from public.td_observability_events where id='d4444444-4444-4444-8444-444444444444' and actor_id='d1111111-1111-4111-8111-111111111111' and http_status=503 and duration_ms=1500) then raise exception 'Actor falsificable o diagnóstico no visible para superadmin'; end if;
  if (public.td_observability_summary(now()-interval '1 day')->>'errors')::integer<1 then raise exception 'Resumen sin diagnóstico'; end if;
end $$;

reset role;
insert into td_private.observability_quota(bucket,day,used) values('anon',(now() at time zone 'UTC')::date,199)
  on conflict(bucket,day) do update set used=199;
set local role anon;
select set_config('request.jwt.claim.sub','',true);
select set_config('request.jwt.claims','{"role":"anon"}',true);
do $$
begin
  if public.td_record_observation('{"id":"d6666666-6666-4666-8666-666666666666","severity":"error","operation":"command.sign","code":"unknown_error","release":"test"}') then raise exception 'Anónimo registró operación autenticada'; end if;
  if not public.td_record_observation('{"id":"d7777777-7777-4777-8777-777777777777","severity":"warning","operation":"auth.sign_in","code":"invalid_credentials","release":"test"}') then raise exception 'No se registró fallo anónimo de login'; end if;
  if public.td_record_observation('{"id":"d8888888-8888-4888-8888-888888888888","severity":"warning","operation":"auth.sign_in","code":"invalid_credentials","release":"test"}') then raise exception 'Límite diario anónimo no aplicado'; end if;
end $$;
reset role;
do $$
begin
  if not exists(select 1 from public.td_observability_events where id='d7777777-7777-4777-8777-777777777777' and actor_id is null) then raise exception 'Falló identidad anónima'; end if;
  if not exists(select 1 from cron.job where jobname='td-observability-retention' and active) then raise exception 'Retención sin programar'; end if;
end $$;
select 'OK: identidad de sesión, idempotencia, RLS, diagnósticos, cuota y retención' as result;
rollback;
