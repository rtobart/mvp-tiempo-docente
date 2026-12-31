"use client";

import { useEffect, useState, type ReactNode } from "react";
import type { User } from "@supabase/supabase-js";
import { ObservabilityPanel } from "./observability";
import { ActionForm, type FormKind } from "./forms";
import { applyCommand, category, cycleVisits, emptyWorkspace, levels, profileLabels, progressLabels, roleFor, schoolLabel, scorePercent, statusLabels, statusOf, type Actor, type Command, type Cycle, type GovernanceCommand, type ProfileRole, type Role, type Rubric, type School, type Visit, type Workspace } from "../lib/domain";
import { applyDemoGovernance, demoData, demoDirector, demoObserver, demoOrganization, demoSuperadmin, demoTeacher } from "../lib/demo";
import { listenForBrowserErrors, observeOperation, recordAccess, reportError, setObservabilityEnabled, setObservabilityToken } from "../lib/observability";
import { initialAuthCallback, readWorkspace, sendCommand, sendGovernance, supabase } from "../lib/supabase";
import { AccountStatus, AuthScreen, CompleteRegistration, errorMessage, GovernancePanel, MembershipsView, PasswordResetScreen, PrivateCodeControl, SchoolMaintenance, StatusBadge, type AuthMode } from "./governance";

type View = "home" | "cycles" | "teachers" | "courses" | "rubrics" | "schools" | "governance" | "memberships" | "school_admin" | "observability";
const nav: { id: View; label: string; icon: string }[] = [
  { id: "home", label: "Resumen", icon: "⌂" },
  { id: "cycles", label: "Acompañamientos", icon: "▤" },
  { id: "teachers", label: "Docentes", icon: "♙" },
  { id: "courses", label: "Cursos", icon: "▦" },
  { id: "rubrics", label: "Rúbricas", icon: "☷" },
];
const demoKey = "tiempo-docente-demo-v3";
const demoActors: Record<ProfileRole, Actor> = { superadmin: demoSuperadmin, organizacion: demoOrganization, directivo: demoDirector, privado: demoObserver, docente: demoTeacher };
function dateLabel(date: string | null) {
  return date ? new Intl.DateTimeFormat("es-CL", { day: "numeric", month: "short", year: "numeric", timeZone: "America/Santiago" }).format(new Date(date.length === 10 ? date + "T12:00:00" : date)) : "—";
}
function initials(name: string) { return name.split(/\s+/).slice(0, 2).map(word => word[0]).join("").toUpperCase(); }

function Empty({ title, detail, action }: { title: string; detail: string; action?: ReactNode }) {
  return <div className="empty"><span className="empty-icon">▤</span><h3>{title}</h3><p>{detail}</p>{action}</div>;
}
function Badge({ status }: { status: keyof typeof statusLabels }) {
  return <span className={"badge " + status}><i />{statusLabels[status]}</span>;
}
function Metric({ label, value, caption }: { label: string; value: string | number; caption: string }) {
  return <div className="metric"><p>{label}</p><strong>{value}</strong><small>{caption}</small></div>;
}
function CycleTable({ cycles, data, onOpen }: { cycles: Cycle[]; data: Workspace; onOpen: (cycle: Cycle) => void }) {
  return <div className="table-scroll"><table><thead><tr><th>Docente</th><th>Curso</th><th>Estado</th><th>Logro</th><th>Próxima visita</th><th /></tr></thead><tbody>
    {cycles.map(cycle => {
      const teacher = data.teachers.find(item => item.id === cycle.teacher_id);
      const course = data.courses.find(item => item.id === cycle.course_id);
      const rubric = data.rubrics.find(item => item.id === cycle.rubric_id)!;
      const visits = cycleVisits(data, cycle.id);
      const last = visits.at(-1);
      const status = statusOf(visits);
      return <tr key={cycle.id}><td><button className="person-link" onClick={() => onOpen(cycle)}><span className="avatar">{initials(teacher?.name ?? "D")}</span>{teacher?.name}</button></td><td>{course?.name}</td><td><Badge status={status} /></td><td>{last ? <div className="inline-progress"><span className="mini-track"><i style={{ width: scorePercent(rubric.criteria, last.scores) + "%" }} /></span><strong>{scorePercent(rubric.criteria, last.scores)}%</strong></div> : "—"}</td><td>{dateLabel(last?.next_on ?? null)}</td><td><button className="text-button" onClick={() => onOpen(cycle)} aria-label={"Ver proceso de " + teacher?.name}>↗</button></td></tr>;
    })}
  </tbody></table></div>;
}

function ScoreSummary({ rubric, visit, first }: { rubric: Rubric; visit: Visit; first: Visit }) {
  return <div className="indicator-list">{rubric.criteria.map(item => {
    const score = visit.scores[item.id];
    const initial = first.scores[item.id];
    return <div className="indicator" key={item.id}><div><small className="muted">{item.area} · peso {item.weight}</small><strong>{item.label}</strong></div><div className="indicator-score"><div className="segments" aria-label={score + " de 3"}>{[1, 2, 3].map(n => <i key={n} className={n <= score ? "filled" : ""} />)}</div><span>{levels[score]}{score !== initial && <small className="delta"> {score > initial ? "+" : ""}{score - initial}</small>}</span></div></div>;
  })}</div>;
}
function VisitCard({ visit, rubric, role, active, onAction, previous }: { visit: Visit; rubric: Rubric; role: Role; active: boolean; onAction: (kind: FormKind, visit?: Visit) => void; previous?: Visit }) {
  const [expanded, setExpanded] = useState(active);
  const percent = scorePercent(rubric.criteria, visit.scores);
  return <article className="visit-card">
    <button className="visit-heading" onClick={() => setExpanded(!expanded)} aria-expanded={expanded}><span className="visit-index">{visit.number}</span><span><strong>{visit.number === 1 ? "Diagnóstico inicial" : visit.final ? "Retroalimentación final" : "Observación de seguimiento"}</strong><small>{dateLabel(visit.observed_on)} · {visit.subject}</small></span><span className="visit-score">{percent}% <small>{category(percent)}</small></span><span className="muted">{expanded ? "−" : "+"}</span></button>
    {expanded && <div className="visit-content">
      <div className="field-label">Evidencia de aula</div><p className="pre-line">{visit.evidence}</p>
      {previous && visit.prior_progress && <div className="notice"><strong>Avance del acuerdo anterior · {progressLabels[visit.prior_progress]}</strong><p>{previous.agreement}</p><p className="muted">{visit.prior_evidence}</p></div>}
      {visit.feedback ? <>
        <div className="field-label">Retroalimentación</div><p className="pre-line">{visit.feedback}</p>
        <div className="agreement"><div className="field-label">{visit.final ? "Acuerdo para el próximo proceso" : "Acuerdo de mejora"}</div><p className="pre-line">{visit.agreement}</p>{visit.next_on && <span className="muted small">Próxima observación · {dateLabel(visit.next_on)}</span>}</div>
        <div className="signature-row"><div><small>Observador</small><strong>{visit.observer_signed_at ? "✓ Firmado · " + dateLabel(visit.observer_signed_at) : "Pendiente"}</strong></div><div><small>Docente</small><strong>{visit.teacher_signed_at ? "✓ Firmado · " + dateLabel(visit.teacher_signed_at) : "Pendiente"}</strong></div></div>
        {active && (role === "observer" ? !visit.observer_signed_at : !visit.teacher_signed_at) && <button className="primary" onClick={() => onAction("sign", visit)}>Firmar acuerdo</button>}
      </> : <div className="notice row-between"><span>Retroalimentación pendiente.</span>{active && role === "observer" && <button className="primary" onClick={() => onAction("feedback", visit)}>Redactar retroalimentación</button>}</div>}
    </div>}
  </article>;
}
function CycleDetail({ data, cycle, role, onAction, back, schoolCycles }: { data: Workspace; cycle: Cycle; role: Role; onAction: (kind: FormKind, visit?: Visit) => void; back: () => void; schoolCycles: Cycle[] }) {
  const teacher = data.teachers.find(item => item.id === cycle.teacher_id);
  const course = data.courses.find(item => item.id === cycle.course_id);
  const rubric = data.rubrics.find(item => item.id === cycle.rubric_id)!;
  const visits = cycleVisits(data, cycle.id);
  const status = statusOf(visits);
  const first = visits[0];
  const last = visits.at(-1);
  const percent = last ? scorePercent(rubric.criteria, last.scores) : 0;
  const initial = first ? scorePercent(rubric.criteria, first.scores) : 0;
  const cohort = schoolCycles.filter(item => item.id !== cycle.id && item.rubric_id === cycle.rubric_id).map(item => cycleVisits(data, item.id).at(-1)).filter((item): item is Visit => Boolean(item));
  const average = cohort.length ? Math.round(cohort.reduce((sum, item) => sum + scorePercent(rubric.criteria, item.scores), 0) / cohort.length) : null;
  const assessed = visits.filter(item => item.prior_progress);
  const achieved = assessed.filter(item => item.prior_progress === "achieved").length;
  return <>
    <button className="text-button back" onClick={back}>← Acompañamientos</button>
    <header className="page-heading"><div><div className="heading-meta"><Badge status={status} /><span>{course?.name}</span></div><h1>{teacher?.name}</h1><p>{rubric.name}</p></div>{role === "observer" && (status === "new" || status === "followup") && <button className="primary" onClick={() => onAction("observe")}>+ Registrar observación</button>}</header>
    <div className="metrics"><Metric label="Logro actual" value={last ? percent + "%" : "—"} caption={last ? category(percent) : "Por observar"} /><Metric label="Evolución" value={last ? (percent - initial >= 0 ? "+" : "") + (percent - initial) + " pp" : "—"} caption={last ? "Desde el diagnóstico inicial" : "Sin mediciones"} /><Metric label="Acuerdos logrados" value={achieved + "/" + assessed.length} caption="Acuerdos evaluados" /></div>
    {last && <section className="section">
      <div className="section-head"><div><h2>Avance por indicador</h2><p>Última observación · {dateLabel(last.observed_on)}</p></div>{role === "observer" && average !== null && <span className="pill">Promedio otros procesos {average}% · {cohort.length}</span>}</div>
      <ScoreSummary rubric={rubric} visit={last} first={first} />
      {visits.length > 1 && <div className="timeline-graph"><strong>Evolución del logro</strong><div className="bar-chart">{visits.map(item => <div className="chart-column" key={item.id}><span>{scorePercent(rubric.criteria, item.scores)}%</span><div className="chart-bar" style={{ height: Math.max(3, scorePercent(rubric.criteria, item.scores)) + "px" }} /><small>Visita {item.number}</small></div>)}</div></div>}
    </section>}
    <section className="section"><div className="section-head"><div><h2>Historial de acompañamiento</h2><p>{visits.length} observaciones registradas</p></div></div>
      {!visits.length ? <Empty title="Aún no hay observaciones" detail="La primera visita establece el diagnóstico del proceso." /> : <div className="visit-list">{[...visits].reverse().map(visit => <VisitCard key={visit.id + ":" + String(visit.id === last?.id)} visit={visit} previous={visits.find(item => item.number === visit.number - 1)} rubric={rubric} role={role} active={visit.id === last?.id} onAction={onAction} />)}</div>}
    </section>
  </>;
}

export default function Page() {
  const [demo, setDemo] = useState(!supabase);
  const [demoRole, setDemoRole] = useState<ProfileRole>("privado");
  const [sessionUser, setSessionUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(!supabase);
  const [recovering, setRecovering] = useState(false);
  const [invalidRecovery, setInvalidRecovery] = useState(false);
  const [authMode, setAuthMode] = useState<AuthMode>("login");
  const [authNotice, setAuthNotice] = useState("");
  const [data, setData] = useState<Workspace>(emptyWorkspace);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [schoolId, setSchoolId] = useState("");
  const [view, setView] = useState<View>("home");
  const [cycleId, setCycleId] = useState("");
  const [form, setForm] = useState<{ kind: FormKind; visit?: Visit; school?: School } | null>(null);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState("");
  const [filter, setFilter] = useState("all");
  const [search, setSearch] = useState("");

  useEffect(() => {
    setObservabilityEnabled(!demo && Boolean(supabase));
    if (!demo) recordAccess();
  }, [demo]);
  useEffect(() => listenForBrowserErrors(), []);
  useEffect(() => {
    if (!supabase) return;
    let active = true;
    const { data: listener } = supabase.auth.onAuthStateChange((event, session) => {
      if (!active) return;
      setObservabilityToken(session?.access_token ?? null);
      if (session && (event === "INITIAL_SESSION" || event === "SIGNED_IN" || event === "PASSWORD_RECOVERY")) recordAccess();
      if (event === "PASSWORD_RECOVERY") { setRecovering(true); setInvalidRecovery(false); }
      else if (event === "INITIAL_SESSION") {
        if (initialAuthCallback.error) reportError("auth.callback", { code: "auth_callback_invalid", status: 400 });
        if (initialAuthCallback.recovery) { setRecovering(true); setInvalidRecovery(initialAuthCallback.error); }
        else if (initialAuthCallback.error) setAuthNotice("El enlace de autenticación venció o no es válido. Puedes iniciar sesión o solicitar un enlace nuevo.");
      }
      setSessionUser(session?.user ?? null); setAuthReady(true);
    });
    return () => { active = false; listener.subscription.unsubscribe(); };
  }, []);
  const actor: Actor | null = demo ? demoActors[demoRole] : sessionUser?.email ? { id: sessionUser.id, email: sessionUser.email } : null;
  const actorId = actor?.id;
  useEffect(() => {
    let active = true;
    async function fetchData() {
      setLoading(true); setLoadError("");
      try {
        let result: Workspace;
        if (demo) {
          const stored = localStorage.getItem(demoKey);
          try { result = stored ? JSON.parse(stored) : structuredClone(demoData); }
          catch { result = structuredClone(demoData); }
          result.schoolEvents ??= [];
        } else if (actorId && !recovering) result = await readWorkspace();
        else result = emptyWorkspace;
        if (active) {
          setData(result);
          const account = result.profiles.find(item => item.user_id === actorId);
          setView(account?.role === "superadmin" ? "governance" : account?.role === "organizacion" || account?.role === "privado" ? "schools" : account?.role === "docente" ? "memberships" : "home");
          setSchoolId("");
          setCycleId("");
        }
      } catch (error) { if (active) setLoadError(errorMessage(error)); }
      finally { if (active) setLoading(false); }
    }
    void fetchData();
    return () => { active = false; };
  }, [demo, actorId, recovering]);

  async function finishPasswordReset(mode: AuthMode, notice = "") {
    if (supabase && sessionUser) {
      const client = supabase;
      await observeOperation("auth.sign_out", async () => {
        const result = await client.auth.signOut({ scope: "local" });
        if (result.error) throw result.error;
      });
    }
    window.history.replaceState(null, "", window.location.pathname);
    setSessionUser(null); setAuthMode(mode); setAuthNotice(notice); setRecovering(false); setInvalidRecovery(false);
  }

  if (!authReady) return <main className="loading">Cargando espacio de trabajo…</main>;
  if (recovering) return <PasswordResetScreen email={sessionUser?.email} invalidLink={invalidRecovery} onDone={() => finishPasswordReset("login", "Tu contraseña se actualizó. Inicia sesión con tu contraseña nueva.")} onCancel={again => finishPasswordReset(again ? "recover" : "login")} />;
  if (actor && loading) return <main className="loading">Cargando espacio de trabajo…</main>;
  if (!actor) return <AuthScreen initialMode={authMode} notice={authNotice} onDemo={() => { setDemo(true); setSchoolId(""); }} />;
  if (loadError) return <main className="auth-page"><div className="auth-card"><h2>No se pudo cargar el espacio</h2><div className="error">{loadError}</div><button className="secondary" onClick={() => window.location.reload()}>Reintentar</button><button className="text-button" onClick={() => setDemo(true)}>Ver datos de ejemplo</button></div></main>;

  const currentActor = actor;
  const profile = data.profiles.find(item => item.user_id === actor.id);
  const superadmin = profile?.role === "superadmin";
  const isTeacher = profile?.role === "docente";
  const schools = data.schools.filter(item => roleFor(data, item, currentActor));
  const managedSchool = superadmin ? data.schools.find(item => item.id === schoolId) : undefined;
  const schoolCards = superadmin ? data.schools : data.schools.filter(item =>
    roleFor(data, item, currentActor) ||
    data.workspaces.some(workspace => workspace.id === item.workspace_id && workspace.owner_user_id === actor.id) ||
    data.memberships.some(membership => membership.school_id === item.id && membership.user_id === actor.id && membership.role === "directivo")
  );
  const school = schools.find(item => item.id === schoolId) ?? schools[0];
  const role = school ? roleFor(data, school, actor) : null;
  const observer = role === "observer";
  const schoolCycles = data.cycles.filter(item => item.school_id === school?.id);
  const teacherIds = data.teachers.filter(item => item.user_id === actor.id).map(item => item.id);
  const visibleCycles = schoolCycles.filter(item => observer || teacherIds.includes(item.teacher_id));
  const selected = visibleCycles.find(item => item.id === cycleId);
  const teachers = data.teachers.filter(item => item.school_id === school?.id);
  const courses = data.courses.filter(item => item.school_id === school?.id);
  const rubrics = data.rubrics.filter(item => item.school_id === school?.id);
  const canAddSchool = profile?.status === "active" && (superadmin || profile.role === "organizacion" || profile.role === "privado");
  const pending = visibleCycles.filter(item => statusOf(cycleVisits(data, item.id)) === "signatures");
  const active = visibleCycles.filter(item => statusOf(cycleVisits(data, item.id)) !== "closed");
  const measured = visibleCycles.map(item => ({ item, visit: cycleVisits(data, item.id).at(-1) })).filter(row => row.visit);
  const average = measured.length ? Math.round(measured.reduce((sum, row) => sum + scorePercent(data.rubrics.find(item => item.id === row.item.rubric_id)!.criteria, row.visit!.scores), 0) / measured.length) : null;
  const upcoming = visibleCycles.map(item => ({ cycle: item, visit: cycleVisits(data, item.id).at(-1) })).filter(row => row.visit?.next_on && statusOf(cycleVisits(data, row.cycle.id)) === "followup").sort((a, b) => a.visit!.next_on!.localeCompare(b.visit!.next_on!));

  function navigate(next: View) { setView(next); setCycleId(""); setFilter("all"); setSearch(""); }
  function chooseSchool(id: string) { setSchoolId(id); navigate("home"); }
  function openSchoolMaintenance(id: string) { setSchoolId(id); navigate("school_admin"); }
  function openCycle(cycle: Cycle) { setView("cycles"); setCycleId(cycle.id); }
  function openForm(kind: FormKind, visit?: Visit, targetSchool?: School) { setForm({ kind, visit, school: targetSchool }); setFormError(""); }
  async function mutate(command: Command) {
    setBusy(true); setFormError("");
    try {
      let updated: Workspace, newId: string | undefined;
      if (demo) {
        updated = applyCommand(data, currentActor, command);
        localStorage.setItem(demoKey, JSON.stringify(updated));
        if (command.action === "school") newId = updated.schools.at(-1)?.id;
        if (command.action === "cycle") newId = updated.cycles.at(-1)?.id;
      } else {
        newId = await sendCommand(command);
        updated = await readWorkspace();
      }
      setData(updated);
      if (command.action === "school" && newId) {
        setSchoolId(newId);
        navigate("schools");
      }
      if (command.action === "cycle" && newId) { setView("cycles"); setCycleId(newId); }
      setForm(null);
    } catch (error) { setFormError(errorMessage(error)); }
    finally { setBusy(false); }
  }
  async function logout() {
    if (demo) { setDemo(false); setDemoRole("privado"); setSchoolId(""); navigate("home"); }
    else {
      try {
        await observeOperation("auth.sign_out", async () => {
          const result = await supabase?.auth.signOut();
          if (result?.error) throw result.error;
        });
        setSchoolId(""); navigate("home");
      } catch (error) { setLoadError(errorMessage(error)); }
    }
  }

  async function refreshData() {
    if (demo) return;
    const updated = await readWorkspace();
    setData(updated);
    const account = updated.profiles.find(item => item.user_id === currentActor.id);
    if (!profile || profile.status !== "active") navigate(account?.role === "superadmin" ? "governance" : account?.role === "organizacion" || account?.role === "privado" ? "schools" : account?.role === "docente" ? "memberships" : "home");
  }
  async function govern(command: GovernanceCommand) {
    if (demo) {
      const updated = applyDemoGovernance(data, currentActor, command);
      localStorage.setItem(demoKey, JSON.stringify(updated.data));
      setData(updated.data);
      return updated.result;
    }
    const result = await sendGovernance(command);
    if (["join", "membership_status", "profile_status", "school_status", "complete"].includes(command.action)) setData(await readWorkspace());
    return result;
  }
  if (!profile) return <CompleteRegistration email={actor.email} onDone={refreshData} onLogout={logout} />;
  if (profile.status !== "active") return <AccountStatus data={data} profile={profile} onGovernance={govern} onRefresh={refreshData} onLogout={logout} demo={demo} />;

  const buttons = observer ? nav : nav.slice(0, 2);
  const activeView = isTeacher && !school ? "memberships" : view === "school_admin" && !managedSchool ? "schools" : view;
  const viewLabel = activeView === "observability" ? "Observabilidad" : activeView === "school_admin" ? "Mantenedor de colegio" : activeView === "governance" ? "Solicitudes" : activeView === "memberships" ? "Mis colegios" : activeView === "schools" ? "Colegios" : nav.find(item => item.id === activeView)?.label;
  const visibleFiltered = visibleCycles.filter(cycle => {
    const status = statusOf(cycleVisits(data, cycle.id));
    return (filter === "all" || status === filter) && (!search || [data.teachers.find(t => t.id === cycle.teacher_id)?.name, data.courses.find(c => c.id === cycle.course_id)?.name].join(" ").toLowerCase().includes(search.toLowerCase()));
  });
  const hasCatalog = teachers.length > 0 && courses.length > 0 && rubrics.length > 0;
  const createCycleButton = <button className="primary" disabled={!hasCatalog} title={hasCatalog ? "Crear proceso" : "Agrega un docente, curso y rúbrica primero"} onClick={() => openForm("cycle")}>+ Nuevo proceso</button>;
  const heading = (title: string, description: string, action?: ReactNode) => <header className="page-heading"><div><h1>{title}</h1><p>{description}</p></div>{action}</header>;
  const formSchool = form?.school ?? (form?.kind === "school" ? undefined : school);

  return <div className="shell">
    <aside className="sidebar">
      <div className="brand"><div className="logo">td<span>.</span></div><div><strong>Tiempo Docente</strong><small>Acompañamiento</small></div></div>
      {!superadmin && <div className="space-picker"><label htmlFor="school-picker">Colegio</label><select id="school-picker" value={school?.id ?? ""} onChange={e => chooseSchool(e.target.value)}>{!schools.length && <option value="">Sin colegio activo</option>}{schools.map(item => <option key={item.id} value={item.id}>{schoolLabel(data, item)}</option>)}</select></div>}
      <nav aria-label="Navegación">
        {!superadmin && <p className="nav-label">Espacio de trabajo</p>}
        {school && buttons.map(item => <button className={activeView === item.id ? "nav-link active" : "nav-link"} key={item.id} onClick={() => navigate(item.id)}><span aria-hidden="true">{item.icon}</span>{item.label}</button>)}
        {isTeacher ? <button className={activeView === "memberships" ? "nav-link active" : "nav-link"} onClick={() => navigate("memberships")}><span aria-hidden="true">▧</span>Mis colegios</button> : <><p className="nav-label admin-label">Administración</p><button className={activeView === "schools" || activeView === "school_admin" ? "nav-link active" : "nav-link"} onClick={() => navigate("schools")}><span aria-hidden="true">▧</span>{profile.role === "directivo" ? "Mi colegio" : "Colegios"}</button><button className={activeView === "governance" ? "nav-link active" : "nav-link"} onClick={() => navigate("governance")}><span aria-hidden="true">♙</span>{superadmin ? "Perfiles y solicitudes" : "Solicitudes de docentes"}</button></>}
        {superadmin && <button className={activeView === "observability" ? "nav-link active" : "nav-link"} onClick={() => navigate("observability")}><span aria-hidden="true">◎</span>Observabilidad</button>}
      </nav>
      <div className="sidebar-bottom">
        {demo && <div className="demo-control"><small>Demostración · datos ficticios</small><select aria-label="Rol de demostración" value={demoRole} onChange={e => { setDemoRole(e.target.value as ProfileRole); setSchoolId(""); navigate("home"); setForm(null); }}>{Object.entries(profileLabels).map(([key,label]) => <option key={key} value={key}>{label}</option>)}</select></div>}
        <div className="account"><span className="avatar">{initials(profile.full_name)}</span><div><strong>{profile.full_name}</strong><small>{profileLabels[profile.role]}</small></div></div>
        {supabase && !demo && <button className="nav-link logout" onClick={() => { setInvalidRecovery(false); setRecovering(true); }}>Cambiar contraseña</button>}
        {supabase && <button className="nav-link logout" onClick={logout}>{demo ? "Volver a iniciar sesión" : "Cerrar sesión"}</button>}
      </div>
    </aside>
    <main className="main">
      <div className="topbar"><span>{activeView === "schools" || activeView === "school_admin" || activeView === "governance" || activeView === "observability" ? "Administración" : activeView === "memberships" ? "Mi cuenta" : school ? school.name : "Administración"} <span className="muted">/</span> {viewLabel}</span><div className="row-between">{!demo && activeView !== "observability" && <button className="text-button small" onClick={() => refreshData().catch(error => setLoadError(errorMessage(error)))}>Actualizar</button>}{demo && <span className="pill">Modo demostración</span>}</div></div>
      <div className="content">
        {activeView === "observability" && superadmin ? <ObservabilityPanel profiles={data.profiles} demo={demo} /> : activeView === "school_admin" && managedSchool ? <SchoolMaintenance key={managedSchool.id} data={data} school={managedSchool} onGovernance={govern} onBack={() => navigate("schools")} /> : activeView === "governance" ? <GovernancePanel data={data} actor={actor} onGovernance={govern} /> : activeView === "memberships" ? <>{heading("Mis colegios", "Administra tus vínculos con establecimientos institucionales y privados.")}<MembershipsView data={data} profile={profile} onGovernance={govern} onChoose={chooseSchool} demo={demo} /></> : activeView === "schools" || !school ? <>
          {heading(profile.role === "directivo" ? "Mi colegio" : "Colegios", superadmin ? "Administra colegios institucionales y privados, responsables y accesos." : "Administra los establecimientos a los que acompañas.", canAddSchool && <button className="primary" onClick={() => openForm("school")}>+ Agregar colegio</button>)}
          {!schoolCards.length ? <Empty title="Aún no hay colegios" detail={canAddSchool ? "Registra un establecimiento para comenzar." : "El superadmin debe habilitar tu colegio."} action={canAddSchool && <button className="primary" onClick={() => openForm("school")}>Agregar colegio</button>} /> : <div className="school-grid">{schoolCards.map(item => {
            const workspace = data.workspaces.find(w => w.id === item.workspace_id);
            const access = roleFor(data, item, actor);
            const canEdit = superadmin ? workspace?.kind === "institutional" : access === "observer";
            return <article className="school-card" key={item.id}>
              <div className="school-symbol">▧</div>
              <h3>{superadmin ? <button className="school-card-title" onClick={() => openSchoolMaintenance(item.id)}>{item.name}</button> : item.name}</h3>
              <p>{[workspace?.name, workspace?.kind === "private" ? "Privado" : "Institucional", item.commune, item.rbd && "RBD " + item.rbd].filter(Boolean).join(" · ")}</p>
              <div className="row-between"><StatusBadge status={item.status} />{!superadmin && access && <span className="muted small">{data.teachers.filter(t => t.school_id === item.id).length} docentes</span>}{canEdit && <button className="text-button" onClick={() => openForm("edit_school", undefined, item)}>Editar</button>}</div>
              {superadmin ? <button className="secondary" onClick={() => openSchoolMaintenance(item.id)}>Administrar colegio →</button> : access ? <button className="secondary" onClick={() => chooseSchool(item.id)}>Abrir colegio →</button> : <p>El acceso al colegio está suspendido.</p>}
              {access === "observer" && profile.role === "privado" && workspace?.kind === "private" && <PrivateCodeControl school={item} demo={demo} demoCode={data.demoCodes?.[item.id]} onGovernance={govern} />}
            </article>;
          })}</div>}
        </> : selected ? <CycleDetail key={selected.id} data={data} cycle={selected} role={role!} schoolCycles={visibleCycles} onAction={openForm} back={() => navigate("cycles")} /> : view === "home" ? <>
          {heading(observer ? "Resumen de acompañamiento" : "Mi acompañamiento", observer ? "Seguimiento de observaciones, acuerdos y progreso docente." : "Revisa tus observaciones, acuerdos y evolución.", observer && createCycleButton)}
          <div className="metrics"><Metric label="Procesos activos" value={active.length} caption={visibleCycles.length + " procesos en total"} /><Metric label="Pendientes de firma" value={pending.length} caption="Acuerdos por confirmar" /><Metric label={observer ? "Logro promedio" : "Logro promedio personal"} value={average === null ? "—" : average + "%"} caption={measured.length + " procesos con observaciones"} /></div>
          {observer && !hasCatalog && <div className="notice setup"><div><strong>Prepara tu primer acompañamiento</strong><p>Registra al menos un docente, un curso y una rúbrica para iniciar un proceso.</p></div><div className="setup-links">{!teachers.length && <button className="secondary" onClick={() => openForm("teacher")}>+ Docente</button>}{!courses.length && <button className="secondary" onClick={() => openForm("course")}>+ Curso</button>}{!rubrics.length && <button className="secondary" onClick={() => openForm("rubric")}>+ Rúbrica</button>}</div></div>}
          <section className="section"><div className="section-head"><div><h2>Acompañamientos</h2><p>Estado de los procesos del colegio</p></div><button className="text-button" onClick={() => navigate("cycles")}>Ver todos →</button></div>{visibleCycles.length ? <CycleTable cycles={visibleCycles.slice(0, 6)} data={data} onOpen={openCycle} /> : <Empty title="No hay procesos registrados" detail={observer ? "Crea un proceso para organizar las visitas de aula." : "Aquí aparecerán los procesos que tu observador registre."} />}</section>
          <section className="section"><div className="section-head"><div><h2>Próximas observaciones</h2><p>Visitas acordadas y firmadas</p></div></div>{upcoming.length ? <div className="schedule">{upcoming.map(row => <button key={row.cycle.id} className="schedule-row" onClick={() => openCycle(row.cycle)}><span className="schedule-date">{dateLabel(row.visit!.next_on)}</span><span><strong>{data.teachers.find(t => t.id === row.cycle.teacher_id)?.name}</strong><small>{row.visit!.agreement}</small></span><span>→</span></button>)}</div> : <p className="muted small">No hay observaciones programadas con ambas firmas.</p>}</section>
        </> : view === "cycles" ? <>
          {heading("Acompañamientos", "Procesos de observación y seguimiento.", observer && createCycleButton)}
          <div className="filters"><input aria-label="Buscar" placeholder="Buscar docente o curso…" value={search} onChange={e => setSearch(e.target.value)} /><select aria-label="Filtrar por estado" value={filter} onChange={e => setFilter(e.target.value)}><option value="all">Todos los estados</option>{Object.entries(statusLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></div>
          {visibleFiltered.length ? <CycleTable cycles={visibleFiltered} data={data} onOpen={openCycle} /> : <Empty title="No hay procesos que mostrar" detail="Los acompañamientos registrados aparecerán aquí." />}
        </> : view === "teachers" && observer ? <>
          {heading("Docentes", "Personas observadas en este establecimiento.", <button className="primary" onClick={() => openForm("teacher")}>+ Agregar docente</button>)}
          {teachers.length ? <div className="table-scroll"><table><thead><tr><th>Nombre</th><th>Correo</th><th>Procesos</th></tr></thead><tbody>{teachers.map(item => <tr key={item.id}><td><span className="person-link"><span className="avatar">{initials(item.name)}</span>{item.name}</span></td><td>{item.email}</td><td>{schoolCycles.filter(c => c.teacher_id === item.id).length}</td></tr>)}</tbody></table></div> : <Empty title="Agrega docentes" detail="Agrega fichas internas o aprueba las solicitudes de docentes del colegio para vincular sus cuentas." />}
        </> : view === "courses" && observer ? <>
          {heading("Cursos", "Catálogo de cursos del establecimiento.", <button className="primary" onClick={() => openForm("course")}>+ Agregar curso</button>)}
          {courses.length ? <div className="table-scroll"><table><thead><tr><th>Curso</th><th>Procesos</th></tr></thead><tbody>{courses.map(item => <tr key={item.id}><td><strong>{item.name}</strong></td><td>{schoolCycles.filter(c => c.course_id === item.id).length}</td></tr>)}</tbody></table></div> : <Empty title="Agrega un curso" detail="Identifica el curso asociado a cada observación." />}
        </> : view === "rubrics" && observer ? <>
          {heading("Rúbricas", "Instrumentos de observación reutilizables.", <button className="primary" onClick={() => openForm("rubric")}>+ Nueva rúbrica</button>)}
          <div className="notice small">Cada indicador se evalúa de 0 a 3. La ponderación modifica su aporte al porcentaje total. Categorías: 0–39% Inicial, 40–59% En desarrollo, 60–79% Logrado y 80–100% Destacado.</div>
          {rubrics.length ? <div className="rubric-list">{rubrics.map(item => <details className="rubric-card" key={item.id}><summary><span><strong>{item.name}</strong><small>{item.criteria.length} indicadores</small></span><span className="pill">Publicada</span></summary>{item.criteria.map(criterion => <div className="indicator" key={criterion.id}><div><small className="muted">{criterion.area}</small><strong>{criterion.label}</strong></div><span>Peso {criterion.weight}</span></div>)}</details>)}</div> : <Empty title="Crea tu primera rúbrica" detail="Parte de una plantilla modular y ajusta los indicadores a tu colegio." />}
        </> : null}
      </div>
    </main>
    {form && <ActionForm key={form.kind + (form.visit?.id ?? "") + (form.school?.id ?? "")} kind={form.kind} data={data} school={formSchool} cycle={selected} visit={form.visit} previous={form.visit ? data.visits.find(item => item.cycle_id === form.visit!.cycle_id && item.number === form.visit!.number - 1) : undefined} busy={busy} error={formError} onClose={() => { setForm(null); setFormError(""); }} onSubmit={mutate} />}
  </div>;
}
