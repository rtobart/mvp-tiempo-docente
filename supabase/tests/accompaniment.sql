-- Runs against the governance schema and rolls back all synthetic rows, including auth users.
begin;
insert into auth.users (id,email,email_confirmed_at,aud,role) values
 ('11111111-1111-4111-8111-111111111111','td-test-directivo@example.invalid',now(),'authenticated','authenticated'),
 ('22222222-2222-4222-8222-222222222222','td-test-docente@example.invalid',now(),'authenticated','authenticated'),
 ('33333333-3333-4333-8333-333333333333','td-test-privado@example.invalid',now(),'authenticated','authenticated'),
 ('44444444-4444-4444-8444-444444444444','td-test-organizacion@example.invalid',now(),'authenticated','authenticated'),
 ('55555555-5555-4555-8555-555555555555','td-test-superadmin@example.invalid',now(),'authenticated','authenticated'),
 ('66666666-6666-4666-8666-666666666666','td-test-privado2@example.invalid',now(),'authenticated','authenticated'),
 ('77777777-7777-4777-8777-777777777777','td-test-organizacion2@example.invalid',now(),'authenticated','authenticated');
insert into td_private.superadmin_invites(email) values('td-test-superadmin@example.invalid');

-- The signup trigger consumes a validated intention, creating a pending profile before confirmation.
do $$
declare intent uuid;
begin
  intent:=(public.td_prepare_registration(jsonb_build_object('email','td-test-unconfirmed@example.invalid','role','privado','full_name','Sin confirmar'))->>'intent')::uuid;
  if intent is null then raise exception 'No se generó intención de registro'; end if;
  insert into auth.users(id,email,aud,role,raw_user_meta_data) values('88888888-8888-4888-8888-888888888888','td-test-unconfirmed@example.invalid','authenticated','authenticated',jsonb_build_object('td_registration_intent',intent));
  if not exists(select 1 from public.td_profiles where user_id='88888888-8888-4888-8888-888888888888' and status='pending') then raise exception 'Registro inicial no pendiente'; end if;
end $$;

set local role authenticated;
do $$
declare
  admin_id constant uuid:='55555555-5555-4555-8555-555555555555'; director_id constant uuid:='11111111-1111-4111-8111-111111111111'; teacher_id constant uuid:='22222222-2222-4222-8222-222222222222';
  private_id constant uuid:='33333333-3333-4333-8333-333333333333'; org_id constant uuid:='44444444-4444-4444-8444-444444444444'; private2_id constant uuid:='66666666-6666-4666-8666-666666666666'; org2_id constant uuid:='77777777-7777-4777-8777-777777777777';
  s uuid; s2 uuid; ps uuid; ps2 uuid; platform_school uuid; t uuid; c uuid; r uuid; p uuid; v1 uuid; v2 uuid; pc uuid; pr uuid; pt uuid; pp uuid; pv uuid;
  code text; code2 text; new_code text; intent text; result jsonb; count_rows integer; rejected boolean;
begin
  perform set_config('request.jwt.claim.sub',admin_id::text,true);
  perform public.td_governance(jsonb_build_object('action','claim'));
  if not exists(select 1 from public.td_profiles where user_id=admin_id and role='superadmin' and status='active') then raise exception 'Superadmin inicial no habilitado'; end if;
  rejected:=false;
  begin perform public.td_governance(jsonb_build_object('action','profile_status','user_id','88888888-8888-4888-8888-888888888888','status','active')); exception when others then rejected:=true; end;
  if not rejected then raise exception 'Se aprobó una cuenta sin confirmación'; end if;
  platform_school:=public.td_command(jsonb_build_object('action','school','name','Institucional de plataforma','rbd','td-gov-platform','commune','Santiago'));
  if platform_school is null then raise exception 'Superadmin no pudo crear colegio'; end if;

  perform set_config('request.jwt.claim.sub',org_id::text,true);
  intent:=public.td_prepare_registration(jsonb_build_object('email','td-test-organizacion@example.invalid','role','organizacion','full_name','Organización uno','organization_name','Organización uno'))->>'intent';
  perform public.td_governance(jsonb_build_object('action','complete','intent',intent));
  rejected:=false;
  begin perform public.td_command(jsonb_build_object('action','school','name','No permitido')); exception when others then rejected:=true; end;
  if not rejected then raise exception 'Perfil pendiente creó colegio'; end if;
  perform set_config('request.jwt.claim.sub',admin_id::text,true);
  perform public.td_governance(jsonb_build_object('action','profile_status','user_id',org_id,'status','active'));
  perform set_config('request.jwt.claim.sub',org_id::text,true);
  s:=public.td_command(jsonb_build_object('action','school','name','Colegio A','rbd','td-gov-a','commune','Santiago'));
  s2:=public.td_command(jsonb_build_object('action','school','name','Colegio B','rbd','td-gov-b'));
  rejected:=false;
  begin perform public.td_command(jsonb_build_object('action','school','name','Duplicado','rbd','td-gov-a')); exception when others then rejected:=true; end;
  if not rejected then raise exception 'RBD duplicado en espacio institucional'; end if;

  perform set_config('request.jwt.claim.sub',director_id::text,true);
  result:=public.td_prepare_registration(jsonb_build_object('email','td-test-directivo@example.invalid','role','directivo','full_name','Directivo prueba'));
  if result->>'error' is null then raise exception 'Se permitió directivo sin colegio'; end if;
  intent:=public.td_prepare_registration(jsonb_build_object('email','td-test-directivo@example.invalid','role','directivo','full_name','Directivo prueba','school_id',s))->>'intent';
  perform public.td_governance(jsonb_build_object('action','complete','intent',intent));
  perform set_config('request.jwt.claim.sub',admin_id::text,true);
  perform public.td_governance(jsonb_build_object('action','profile_status','user_id',director_id,'status','active'));
  perform set_config('request.jwt.claim.sub',director_id::text,true);
  rejected:=false;
  begin perform public.td_command(jsonb_build_object('action','school','name','No permitido')); exception when others then rejected:=true; end;
  if not rejected then raise exception 'Directivo pudo crear colegio'; end if;
  -- Preserve the existing catalog record on later membership approval.
  t:=public.td_command(jsonb_build_object('action','teacher','school_id',s,'name','Docente prueba','email','td-test-docente@example.invalid'));
  c:=public.td_command(jsonb_build_object('action','course','school_id',s,'name','7A'));
  r:=public.td_command(jsonb_build_object('action','rubric','school_id',s,'name','Rúbrica','criteria',jsonb_build_array(jsonb_build_object('id','a','area','Aula','label','Objetivo','weight',2))));
  p:=public.td_command(jsonb_build_object('action','cycle','school_id',s,'teacher_id',t,'course_id',c,'rubric_id',r));

  perform set_config('request.jwt.claim.sub',private_id::text,true);
  intent:=public.td_prepare_registration(jsonb_build_object('email','td-test-privado@example.invalid','role','privado','full_name','Privado uno'))->>'intent';
  perform public.td_governance(jsonb_build_object('action','complete','intent',intent));
  perform set_config('request.jwt.claim.sub',private2_id::text,true);
  intent:=public.td_prepare_registration(jsonb_build_object('email','td-test-privado2@example.invalid','role','privado','full_name','Privado dos'))->>'intent';
  perform public.td_governance(jsonb_build_object('action','complete','intent',intent));
  perform set_config('request.jwt.claim.sub',admin_id::text,true);
  perform public.td_governance(jsonb_build_object('action','profile_status','user_id',private_id,'status','active'));
  perform public.td_governance(jsonb_build_object('action','profile_status','user_id',private2_id,'status','active'));
  perform set_config('request.jwt.claim.sub',private_id::text,true);
  ps:=public.td_command(jsonb_build_object('action','school','name','Colegio A','rbd','td-gov-a','commune','Santiago'));
  code:=public.td_governance(jsonb_build_object('action','generate_code','school_id',ps))->>'code';
  perform set_config('request.jwt.claim.sub',private2_id::text,true);
  ps2:=public.td_command(jsonb_build_object('action','school','name','Colegio A','rbd','td-gov-a','commune','Santiago'));
  code2:=public.td_governance(jsonb_build_object('action','generate_code','school_id',ps2))->>'code';
  if ps=ps2 or ps=s or code=code2 then raise exception 'Instancias privadas no independientes'; end if;
  if exists(select 1 from public.td_school_catalog() where id in(ps,ps2)) then raise exception 'Colegio privado visible en catálogo'; end if;

  perform set_config('request.jwt.claim.sub',teacher_id::text,true);
  result:=public.td_prepare_registration(jsonb_build_object('email','td-test-docente@example.invalid','role','docente','full_name','Docente prueba','school_id',ps));
  if result->>'error' is null then raise exception 'Se permite registro privado sin código'; end if;
  intent:=public.td_prepare_registration(jsonb_build_object('email','td-test-docente@example.invalid','role','docente','full_name','Docente prueba','code',code))->>'intent';
  perform public.td_governance(jsonb_build_object('action','complete','intent',intent));
  if public.td_governance(jsonb_build_object('action','join','school_id',s))->>'school_id' is distinct from s::text then raise exception 'No se solicitó colegio institucional'; end if;
  perform public.td_governance(jsonb_build_object('action','join','school_id',s2));
  perform public.td_governance(jsonb_build_object('action','join','code',code2));
  perform public.td_governance(jsonb_build_object('action','join','code',code2));
  select count(*) into count_rows from public.td_school_memberships where user_id=teacher_id;
  if count_rows<>4 then raise exception 'Membresías duplicadas o faltantes: %',count_rows; end if;
  if exists(select 1 from public.td_cycles where id=p) then raise exception 'Acceso académico pendiente'; end if;
  if public.td_governance(jsonb_build_object('action','join','code','INVALIDO'))->>'error' is null then raise exception 'Código inválido aceptado'; end if;
  perform set_config('request.jwt.claim.sub',private_id::text,true);
  rejected:=false;
  begin perform public.td_governance(jsonb_build_object('action','membership_status','user_id',teacher_id,'school_id',ps2,'status','active')); exception when others then rejected:=true; end;
  if not rejected then raise exception 'Privado aprobó solicitud ajena'; end if;
  perform public.td_governance(jsonb_build_object('action','membership_status','user_id',teacher_id,'school_id',ps,'status','active'));
  new_code:=public.td_governance(jsonb_build_object('action','generate_code','school_id',ps))->>'code';
  if new_code=code then raise exception 'Código no renovado'; end if;
  select id into pt from public.td_teachers where school_id=ps and user_id=teacher_id;
  pc:=public.td_command(jsonb_build_object('action','course','school_id',ps,'name','7A'));
  pr:=public.td_command(jsonb_build_object('action','rubric','school_id',ps,'name','Rúbrica','criteria',jsonb_build_array(jsonb_build_object('id','a','area','Aula','label','Objetivo','weight',1))));
  pp:=public.td_command(jsonb_build_object('action','cycle','school_id',ps,'teacher_id',pt,'course_id',pc,'rubric_id',pr));
  pv:=public.td_command(jsonb_build_object('action','observe','cycle_id',pp,'observed_on',current_date-10,'subject','Matemática','scores',jsonb_build_object('a',2),'evidence','Evidencia privada'));
  perform public.td_command(jsonb_build_object('action','feedback','visit_id',pv,'feedback','Feedback','agreement','Acuerdo','next_on',current_date-5,'final',false));
  perform public.td_command(jsonb_build_object('action','sign','visit_id',pv));
  perform set_config('request.jwt.claim.sub',teacher_id::text,true);
  if not exists(select 1 from public.td_profiles where user_id=teacher_id and status='active') then raise exception 'Primera membresía no habilitó perfil'; end if;
  if exists(select 1 from public.td_cycles where id=p) or not exists(select 1 from public.td_cycles where id=pp) then raise exception 'Aislamiento de membresías pendientes'; end if;
  if public.td_governance(jsonb_build_object('action','join','code',code))->>'error' is null then raise exception 'Código revocado aceptado'; end if;
  perform public.td_command(jsonb_build_object('action','sign','visit_id',pv));

  perform set_config('request.jwt.claim.sub',org2_id::text,true);
  intent:=public.td_prepare_registration(jsonb_build_object('email','td-test-organizacion2@example.invalid','role','organizacion','full_name','Organización dos','organization_name','Otra organización'))->>'intent';
  perform public.td_governance(jsonb_build_object('action','complete','intent',intent));
  perform set_config('request.jwt.claim.sub',admin_id::text,true);
  perform public.td_governance(jsonb_build_object('action','profile_status','user_id',org2_id,'status','active'));
  perform set_config('request.jwt.claim.sub',org2_id::text,true);
  rejected:=false;
  begin perform public.td_governance(jsonb_build_object('action','membership_status','user_id',teacher_id,'school_id',s,'status','active')); exception when others then rejected:=true; end;
  if not rejected then raise exception 'Organización aprobó docente ajeno'; end if;
  perform set_config('request.jwt.claim.sub',director_id::text,true);
  perform public.td_governance(jsonb_build_object('action','membership_status','user_id',teacher_id,'school_id',s,'status','active'));
  if not exists(select 1 from public.td_teachers where id=t and user_id=teacher_id) then raise exception 'Ficha histórica no vinculada'; end if;
  rejected:=false;
  begin perform public.td_command(jsonb_build_object('action','cycle','school_id',s,'teacher_id',t,'course_id',c,'rubric_id',r)); exception when others then rejected:=sqlerrm like '%proceso abierto%'; end;
  if not rejected then raise exception 'Se permitió proceso duplicado'; end if;
  v1:=public.td_command(jsonb_build_object('action','observe','cycle_id',p,'observed_on',current_date-10,'subject','Lenguaje','scores',jsonb_build_object('a',1),'evidence','Evidencia inicial'));
  rejected:=false;
  begin perform public.td_command(jsonb_build_object('action','feedback','visit_id',v1,'feedback','Feedback','agreement','Acuerdo','final',true)); exception when others then rejected:=sqlerrm like '%al menos dos%'; end;
  if not rejected then raise exception 'Cierre prematuro permitido'; end if;
  perform public.td_command(jsonb_build_object('action','feedback','visit_id',v1,'feedback','Feedback','agreement','Acuerdo','next_on',current_date-5,'final',false));
  perform public.td_command(jsonb_build_object('action','sign','visit_id',v1));
  perform set_config('request.jwt.claim.sub',teacher_id::text,true);
  if not exists(select 1 from public.td_cycles where id=p) or not exists(select 1 from public.td_cycles where id=pp) then raise exception 'Docente no ve sus dos colegios activos'; end if;
  perform public.td_command(jsonb_build_object('action','sign','visit_id',v1));
  perform set_config('request.jwt.claim.sub',director_id::text,true);
  v2:=public.td_command(jsonb_build_object('action','observe','cycle_id',p,'observed_on',current_date-5,'subject','Lenguaje','scores',jsonb_build_object('a',3),'evidence','Mejora'));
  perform public.td_command(jsonb_build_object('action','feedback','visit_id',v2,'feedback','Cierre','agreement','Consolidar','prior_progress','achieved','prior_evidence','Mejora','final',true));
  perform public.td_command(jsonb_build_object('action','sign','visit_id',v2));
  perform set_config('request.jwt.claim.sub',teacher_id::text,true);
  perform public.td_command(jsonb_build_object('action','sign','visit_id',v2));
  if not exists(select 1 from public.td_visits where id=v2 and observer_signed_by=director_id and teacher_signed_by=teacher_id and final) then raise exception 'No se preservó la firma de ambos actores'; end if;
  perform set_config('request.jwt.claim.sub',director_id::text,true);
  perform public.td_governance(jsonb_build_object('action','membership_status','user_id',teacher_id,'school_id',s,'status','disabled'));
  perform set_config('request.jwt.claim.sub',teacher_id::text,true);
  if exists(select 1 from public.td_cycles where id=p) or not exists(select 1 from public.td_cycles where id=pp) then raise exception 'Deshabilitación local afectó otro espacio'; end if;
  perform set_config('request.jwt.claim.sub',admin_id::text,true);
  perform public.td_governance(jsonb_build_object('action','profile_status','user_id',teacher_id,'status','disabled'));
  perform set_config('request.jwt.claim.sub',private2_id::text,true);
  perform public.td_governance(jsonb_build_object('action','membership_status','user_id',teacher_id,'school_id',ps2,'status','active'));
  perform set_config('request.jwt.claim.sub',teacher_id::text,true);
  if exists(select 1 from public.td_cycles where id=pp) or not exists(select 1 from public.td_profiles where user_id=teacher_id and status='disabled') then raise exception 'Aprobación local omitió bloqueo global'; end if;
  rejected:=false;
  begin perform public.td_governance(jsonb_build_object('action','profile_status','user_id',teacher_id,'status','active')); exception when others then rejected:=true; end;
  if not rejected then raise exception 'Docente modificó perfil'; end if;
  perform set_config('request.jwt.claim.sub',admin_id::text,true);
  perform public.td_governance(jsonb_build_object('action','profile_status','user_id',teacher_id,'status','active'));
  perform set_config('request.jwt.claim.sub',teacher_id::text,true);
  if exists(select 1 from public.td_cycles where id=p) or not exists(select 1 from public.td_cycles where id=pp) then raise exception 'Reactivación global incorrecta'; end if;

  -- School maintenance is reserved for the superadmin and preserves membership states.
  rejected:=false;
  begin perform public.td_governance(jsonb_build_object('action','school_status','school_id',ps,'status','disabled')); exception when others then rejected:=true; end;
  if not rejected then raise exception 'Docente pudo deshabilitar un colegio'; end if;
  perform set_config('request.jwt.claim.sub',admin_id::text,true);
  perform public.td_governance(jsonb_build_object('action','school_status','school_id',ps,'status','disabled'));
  perform public.td_governance(jsonb_build_object('action','school_status','school_id',ps,'status','disabled'));
  select count(*) into count_rows from public.td_school_events where school_id=ps and new_status='disabled' and actor_id=admin_id;
  if count_rows<>1 then raise exception 'Deshabilitación no idempotente o sin auditoría'; end if;
  perform public.td_governance(jsonb_build_object('action','school_status','school_id',s,'status','disabled'));
  if exists(select 1 from public.td_school_catalog() where id=s) then raise exception 'Colegio institucional deshabilitado permanece en catálogo'; end if;
  perform set_config('request.jwt.claim.sub',private_id::text,true);
  if not exists(select 1 from public.td_schools where id=ps and status='disabled') then raise exception 'El propietario no puede consultar el estado del colegio'; end if;
  if td_private.is_owner(ps) or exists(select 1 from public.td_cycles where id=pp) then raise exception 'Acceso académico de revisor a colegio deshabilitado'; end if;
  if exists(select 1 from public.td_school_events where school_id=ps) then raise exception 'Auditoría administrativa expuesta al revisor'; end if;
  rejected:=false;
  begin perform public.td_governance(jsonb_build_object('action','school_status','school_id',ps,'status','active')); exception when others then rejected:=true; end;
  if not rejected then raise exception 'Privado pudo rehabilitar su colegio'; end if;
  perform set_config('request.jwt.claim.sub',director_id::text,true);
  if td_private.is_owner(s) or exists(select 1 from public.td_cycles where id=p) then raise exception 'Directivo accedió a colegio deshabilitado'; end if;
  perform set_config('request.jwt.claim.sub',teacher_id::text,true);
  if exists(select 1 from public.td_cycles where id=pp) or not td_private.access_school(ps2) then raise exception 'Bloqueo del colegio afecta otro espacio o permite acceso'; end if;
  if not exists(select 1 from public.td_school_memberships where user_id=teacher_id and school_id=ps and status='active') then raise exception 'Deshabilitación alteró la membresía'; end if;
  perform set_config('request.jwt.claim.sub',admin_id::text,true);
  perform public.td_governance(jsonb_build_object('action','school_status','school_id',ps,'status','active'));
  perform public.td_governance(jsonb_build_object('action','school_status','school_id',s,'status','active'));
  if not exists(select 1 from public.td_school_catalog() where id=s) then raise exception 'Colegio institucional no volvió al catálogo'; end if;
  select count(*) into count_rows from public.td_school_events where school_id=ps and new_status='active' and actor_id=admin_id;
  if count_rows<>1 then raise exception 'Reactivación sin auditoría'; end if;
  perform public.td_governance(jsonb_build_object('action','profile_status','user_id',private_id,'status','disabled'));
  perform set_config('request.jwt.claim.sub',private_id::text,true);
  if td_private.is_owner(ps) then raise exception 'Revisor globalmente deshabilitado mantiene acceso'; end if;
  perform set_config('request.jwt.claim.sub',teacher_id::text,true);
  if not exists(select 1 from public.td_cycles where id=pp) then raise exception 'Deshabilitar revisor alteró membresía docente'; end if;
  perform set_config('request.jwt.claim.sub',admin_id::text,true);
  perform public.td_governance(jsonb_build_object('action','profile_status','user_id',private_id,'status','active'));
  perform public.td_governance(jsonb_build_object('action','membership_status','user_id',teacher_id,'school_id',ps,'status','disabled'));
  perform set_config('request.jwt.claim.sub',teacher_id::text,true);
  if exists(select 1 from public.td_cycles where id=pp) or not td_private.access_school(ps2) then raise exception 'Deshabilitación docente fuera de su colegio'; end if;
  perform set_config('request.jwt.claim.sub',admin_id::text,true);
  perform public.td_governance(jsonb_build_object('action','membership_status','user_id',teacher_id,'school_id',ps,'status','active'));
  perform set_config('request.jwt.claim.sub',teacher_id::text,true);
  if not exists(select 1 from public.td_cycles where id=pp) then raise exception 'Membresía privada no recuperó su historial'; end if;
end $$;
reset role;
select 'OK: registro, perfiles, códigos, membresías, colegios, aislamiento, firmas y cierre' as result;
rollback;
