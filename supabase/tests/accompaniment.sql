-- Executes as a database administrator, rolls back all synthetic data.
begin;
insert into auth.users (id, email, email_confirmed_at, aud, role) values
  ('11111111-1111-4111-8111-111111111111', 'td-test-directivo@example.invalid', now(), 'authenticated', 'authenticated'),
  ('22222222-2222-4222-8222-222222222222', 'td-test-observado@example.invalid', now(), 'authenticated', 'authenticated'),
  ('33333333-3333-4333-8333-333333333333', 'td-test-privado@example.invalid', now(), 'authenticated', 'authenticated'),
  ('44444444-4444-4444-8444-444444444444', 'td-test-organizacion@example.invalid', now(), 'authenticated', 'authenticated');

set local role authenticated;
do $$
declare
  s uuid; t uuid; c uuid; r uuid; p uuid; v1 uuid; v2 uuid; other_school uuid;
  result_count int; rejected boolean;
begin
  perform set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', true);
  s := public.td_command(jsonb_build_object('action','school','name','Colegio de prueba','admin_type','directivo'));
  rejected := false;
  begin
    perform public.td_command(jsonb_build_object('action','school','name','Segundo colegio'));
  exception when others then
    rejected := sqlerrm like '%un solo colegio%';
  end;
  if not rejected then raise exception 'Directivo pudo agregar otro colegio'; end if;
  t := public.td_command(jsonb_build_object('action','teacher','school_id',s,'name','Docente prueba','email','td-test-observado@example.invalid'));
  c := public.td_command(jsonb_build_object('action','course','school_id',s,'name','7A'));
  r := public.td_command(jsonb_build_object('action','rubric','school_id',s,'name','Rúbrica','criteria',jsonb_build_array(jsonb_build_object('id','a','area','Aula','label','Objetivo','weight',2))));
  p := public.td_command(jsonb_build_object('action','cycle','school_id',s,'teacher_id',t,'course_id',c,'rubric_id',r));
  rejected := false;
  begin
    perform public.td_command(jsonb_build_object('action','cycle','school_id',s,'teacher_id',t,'course_id',c,'rubric_id',r));
  exception when others then rejected := sqlerrm like '%proceso abierto%'; end;
  if not rejected then raise exception 'Se permitió un proceso duplicado'; end if;
  v1 := public.td_command(jsonb_build_object('action','observe','cycle_id',p,'observed_on',current_date - 10,'subject','Lenguaje','scores',jsonb_build_object('a',1),'evidence','Evidencia inicial'));
  rejected := false;
  begin
    perform public.td_command(jsonb_build_object('action','feedback','visit_id',v1,'feedback','Feedback','agreement','Acuerdo','final',true));
  exception when others then rejected := sqlerrm like '%al menos dos%'; end;
  if not rejected then raise exception 'Cierre prematuro permitido'; end if;
  perform public.td_command(jsonb_build_object('action','feedback','visit_id',v1,'feedback','Feedback','agreement','Acuerdo','next_on',current_date - 5,'final',false));
  perform public.td_command(jsonb_build_object('action','sign','visit_id',v1));
  rejected := false;
  begin
    perform public.td_command(jsonb_build_object('action','observe','cycle_id',p,'observed_on',current_date - 5,'subject','Lenguaje','scores',jsonb_build_object('a',2),'evidence','Evidencia'));
  exception when others then rejected := sqlerrm like '%firma la retroalimentación%'; end;
  if not rejected then raise exception 'Segunda visita habilitada sin ambas firmas'; end if;

  perform set_config('request.jwt.claim.sub', '22222222-2222-4222-8222-222222222222', true);
  select count(*) into result_count from public.td_cycles where id = p;
  if result_count <> 1 then raise exception 'El docente no puede consultar su proceso'; end if;
  rejected := false;
  begin
    perform public.td_command(jsonb_build_object('action','observe','cycle_id',p,'observed_on',current_date - 5,'subject','Lenguaje','scores',jsonb_build_object('a',2),'evidence','Evidencia'));
  exception when others then rejected := sqlerrm like '%acceso denegado%'; end;
  if not rejected then raise exception 'Docente pudo observar'; end if;
  perform public.td_command(jsonb_build_object('action','sign','visit_id',v1));

  perform set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', true);
  v2 := public.td_command(jsonb_build_object('action','observe','cycle_id',p,'observed_on',current_date - 5,'subject','Lenguaje','scores',jsonb_build_object('a',3),'evidence','Evidencia de mejora'));
  perform public.td_command(jsonb_build_object('action','feedback','visit_id',v2,'feedback','Cierre','agreement','Consolidar','prior_progress','achieved','prior_evidence','Evidencia del acuerdo','final',true));
  perform public.td_command(jsonb_build_object('action','sign','visit_id',v2));
  perform set_config('request.jwt.claim.sub', '22222222-2222-4222-8222-222222222222', true);
  perform public.td_command(jsonb_build_object('action','sign','visit_id',v2));
  select count(*) into result_count from public.td_visits where cycle_id=p and final and observer_signed_at is not null and teacher_signed_at is not null
    and observer_signed_by = '11111111-1111-4111-8111-111111111111' and teacher_signed_by = '22222222-2222-4222-8222-222222222222';
  if result_count <> 1 then raise exception 'Cierre no completado'; end if;

  perform set_config('request.jwt.claim.sub', '33333333-3333-4333-8333-333333333333', true);
  other_school := public.td_command(jsonb_build_object('action','school','name','Privado A','admin_type','privado'));
  perform public.td_command(jsonb_build_object('action','school','name','Privado B'));
  perform public.td_command(jsonb_build_object('action','edit_school','school_id',other_school,'name','Privado actualizado','rbd','1234','commune','Santiago'));
  select count(*) into result_count from public.td_schools;
  if result_count <> 2 then raise exception 'Privado no ve exactamente sus dos colegios'; end if;
  select count(*) into result_count from public.td_cycles where id=p;
  if result_count <> 0 then raise exception 'Filtración entre colegios'; end if;
  rejected := false;
  begin
    perform public.td_command(jsonb_build_object('action','sign','visit_id',v2));
  exception when others then rejected := sqlerrm like '%acceso denegado%'; end;
  if not rejected then raise exception 'Firma ajena permitida'; end if;

  perform set_config('request.jwt.claim.sub', '44444444-4444-4444-8444-444444444444', true);
  perform public.td_command(jsonb_build_object('action','school','name','Organización A','admin_type','organizacion'));
  perform public.td_command(jsonb_build_object('action','school','name','Organización B'));
  select count(*) into result_count from public.td_schools;
  if result_count <> 2 then raise exception 'Organización no ve exactamente sus dos colegios'; end if;
end;
$$;
reset role;
select 'OK: administración, aislamiento, observación, retroalimentación, firmas y cierre' as result;
rollback;
