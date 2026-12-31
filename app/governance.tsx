"use client";

import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { activationLabels, isSuperadmin, profileLabels, roleFor, schoolLabel, type Actor, type ActivationStatus, type GovernanceCommand, type GovernanceResult, type HasSchool, type Membership, type Profile, type PublicRole, type Registration, type School, type Workspace } from "../lib/domain";
import { observeOperation } from "../lib/observability";
import { prepareRegistration, readCatalog, sendGovernance, supabase, type CatalogSchool } from "../lib/supabase";

export function errorMessage(error: unknown) {
  if (error && typeof error === "object" && "message" in error) {
    const message = String(error.message);
    return message.includes("duplicate key") ? "Ya existe un registro con estos datos." : message;
  }
  return "No fue posible completar la operación.";
}

function Brand() {
  return <div className="brand"><div className="logo">td<span>.</span></div><strong>Tiempo Docente</strong></div>;
}
function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="field"><span>{label}</span>{children}</label>;
}
export function StatusBadge({ status }: { status: ActivationStatus }) {
  return <span className={`badge status-${status}`}><i />{activationLabels[status]}</span>;
}

function SchoolChoice({ allowCode, catalog }: { allowCode: boolean; catalog?: CatalogSchool[] }) {
  const [mode, setMode] = useState<"institutional" | "private">("institutional");
  const [schools, setSchools] = useState<CatalogSchool[]>(catalog ?? []);
  const [loading, setLoading] = useState(catalog === undefined);
  const [error, setError] = useState("");
  useEffect(() => {
    if (catalog !== undefined) return;
    let active = true;
    readCatalog().then(result => { if (active) setSchools(result); }).catch(error => { if (active) setError(errorMessage(error)); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [catalog]);
  return <>
    {allowCode && <Field label="Tipo de colegio"><select value={mode} onChange={event => setMode(event.target.value as typeof mode)}><option value="institutional">Colegio institucional</option><option value="private">Colegio privado · ingresar código</option></select></Field>}
    {mode === "private" ? <Field label="Código del colegio privado"><input name="code" required maxLength={50} placeholder="Código compartido por tu evaluador" autoComplete="off" spellCheck={false} /><small>Puedes escribir o pegar el código. El propietario deberá aprobar tu solicitud.</small></Field> : <Field label="Colegio institucional"><select name="school_id" required defaultValue=""><option value="" disabled>{loading ? "Cargando colegios…" : "Selecciona un colegio"}</option>{(catalog ?? schools).map(item => <option key={item.id} value={item.id}>{[item.name, item.commune, item.rbd && `RBD ${item.rbd}`].filter(Boolean).join(" · ")}</option>)}</select>{!loading && !(catalog ?? schools).length && <small>El establecimiento debe estar registrado por una organización o el superadmin.</small>}{error && <small className="danger">{error}</small>}</Field>}
  </>;
}

function RegistrationFields() {
  const [role, setRole] = useState<PublicRole>("docente");
  return <>
    <Field label="Nombre completo"><input name="full_name" required maxLength={120} autoComplete="name" placeholder="Nombre y apellido" /></Field>
    <Field label="Tipo de perfil"><select name="role" value={role} onChange={event => setRole(event.target.value as PublicRole)}>{(["docente", "directivo", "organizacion", "privado"] as const).map(item => <option value={item} key={item}>{profileLabels[item]}</option>)}</select></Field>
    {role === "organizacion" && <Field label="Nombre de la organización"><input name="organization_name" required maxLength={120} /></Field>}
    {(role === "docente" || role === "directivo") && <SchoolChoice key={role} allowCode={role === "docente"} />}
  </>;
}
function readRegistration(values: FormData, email: string): Registration {
  const str = (name: string) => String(values.get(name) ?? "").trim();
  return { email, full_name: str("full_name"), role: str("role") as PublicRole, organization_name: str("organization_name"), school_id: str("school_id") || undefined, code: str("code") || undefined };
}

export type AuthMode = "login" | "signup" | "recover";

export function AuthScreen({ onDemo, initialMode = "login", notice = "" }: { onDemo: () => void; initialMode?: AuthMode; notice?: string }) {
  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(notice);
  const [isError, setIsError] = useState(false);
  const signup = mode === "signup";
  const recover = mode === "recover";
  function changeMode(next: AuthMode) { setMode(next); setMessage(""); setIsError(false); }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase) return;
    const client = supabase;
    const values = new FormData(event.currentTarget);
    const email = String(values.get("email")).trim();
    const password = String(values.get("password"));
    setBusy(true); setMessage(""); setIsError(false);
    try {
      if (recover) {
        await observeOperation("auth.recover", async () => {
          const result = await client.auth.resetPasswordForEmail(email, { redirectTo: `${window.location.origin}/?recovery=1` });
          if (result.error) throw result.error;
        });
        setMessage("Si ese correo tiene una cuenta, recibirás un enlace para crear una contraseña nueva.");
      } else if (signup) {
        const intent = await prepareRegistration(readRegistration(values, email));
        const result = await observeOperation("auth.sign_up", async () => {
          const result = await client.auth.signUp({ email, password, options: { emailRedirectTo: window.location.origin, data: { td_registration_intent: intent } } });
          if (result.error) throw result.error;
          return result;
        });
        if (!result.data.session) setMessage("Revisa tu correo para confirmar tu cuenta. Una vez confirmada, inicia sesión para consultar el estado de tu solicitud.");
      } else {
        await observeOperation("auth.sign_in", async () => {
          const result = await client.auth.signInWithPassword({ email, password });
          if (result.error) throw result.error;
        });
      }
    } catch (error) { setIsError(true); setMessage(errorMessage(error)); }
    finally { setBusy(false); }
  }
  return <main className="auth-page"><div className="auth-card">
    <Brand /><h1>{recover ? "Recuperar contraseña" : signup ? "Crea tu cuenta" : "Bienvenido a Tiempo Docente"}</h1>
    <p className="muted">{recover ? "Ingresa el correo de tu cuenta para solicitar un enlace de recuperación." : signup ? "Tu solicitud quedará pendiente de aprobación después del registro." : "Un espacio para el acompañamiento de aula y el desarrollo profesional docente."}</p>
    <form onSubmit={submit} className="auth-form" key={mode}>
      {signup && <RegistrationFields />}
      <Field label="Correo electrónico"><input type="email" name="email" required autoComplete="email" placeholder="nombre@colegio.cl" /></Field>
      {!recover && <Field label="Contraseña"><input type="password" name="password" required minLength={signup ? 8 : 1} autoComplete={signup ? "new-password" : "current-password"} placeholder="Tu contraseña" /></Field>}
      {message && <div className={isError ? "error" : "notice"} role="status">{message}</div>}
      <button className="primary" disabled={busy}>{busy ? "Un momento…" : recover ? "Enviar enlace de recuperación" : signup ? "Crear cuenta" : "Iniciar sesión"}</button>
    </form>
    {mode === "login" && <button className="text-button" onClick={() => changeMode("recover")} disabled={busy}>¿Olvidaste tu contraseña?</button>}
    <button className="text-button" onClick={() => changeMode(mode === "login" ? "signup" : "login")} disabled={busy}>{mode === "login" ? "Crear una cuenta" : "Volver a iniciar sesión"}</button>
    {!recover && <><div className="divider" /><button className="secondary" onClick={onDemo}>Explorar con datos de ejemplo</button></>}
  </div></main>;
}

export function PasswordResetScreen({ email, invalidLink, onDone, onCancel }: { email?: string; invalidLink?: boolean; onDone: () => Promise<void>; onCancel: (recoverAgain: boolean) => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || !email || invalidLink) return;
    const client = supabase;
    const values = new FormData(event.currentTarget);
    const password = String(values.get("password") ?? "");
    if (password !== values.get("confirmation")) { setError("Las contraseñas deben coincidir."); return; }
    setBusy(true); setError("");
    try {
      await observeOperation("auth.update_password", async () => {
        const result = await client.auth.updateUser({ password });
        if (result.error) throw result.error;
      });
      await onDone();
    } catch (error) { setError(errorMessage(error)); }
    finally { setBusy(false); }
  }
  const valid = Boolean(email && !invalidLink);
  return <main className="auth-page"><div className="auth-card"><Brand /><h1>Establecer nueva contraseña</h1>
    {valid ? <><p className="muted">{email}</p><form className="auth-form" onSubmit={submit}><Field label="Nueva contraseña"><input type="password" name="password" required minLength={8} autoComplete="new-password" /></Field><Field label="Repite la nueva contraseña"><input type="password" name="confirmation" required minLength={8} autoComplete="new-password" /></Field>{error && <div className="error" role="alert">{error}</div>}<button className="primary" disabled={busy}>{busy ? "Guardando…" : "Actualizar contraseña"}</button></form></> : <><div className="error" role="alert">El enlace de recuperación venció o no es válido. Solicita uno nuevo para continuar.</div><button className="primary" onClick={() => void onCancel(true)}>Solicitar otro enlace</button></>}
    <button className="text-button" disabled={busy} onClick={() => void onCancel(false)}>Volver a iniciar sesión</button>
  </div></main>;
}

export function CompleteRegistration({ email, onDone, onLogout }: { email: string; onDone: () => Promise<void>; onLogout: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError("");
    try {
      const intent = await prepareRegistration(readRegistration(new FormData(event.currentTarget), email));
      await sendGovernance({ action: "complete", intent }); await onDone();
    } catch (error) { setError(errorMessage(error)); }
    finally { setBusy(false); }
  }
  return <main className="auth-page"><div className="auth-card"><Brand /><h1>Completa tu registro</h1><p className="muted">{email}</p><form className="auth-form" onSubmit={submit}><RegistrationFields />{error && <div role="alert" className="error">{error}</div>}<button className="primary" disabled={busy}>{busy ? "Guardando…" : "Enviar solicitud"}</button></form><button className="text-button" onClick={onLogout}>Cerrar sesión</button></div></main>;
}

type Govern = (command: GovernanceCommand) => Promise<GovernanceResult>;

export function MembershipsView({ data, profile, onGovernance, onChoose, demo }: { data: Workspace; profile: Profile; onGovernance: Govern; onChoose?: (id: string) => void; demo: boolean }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [formVersion, setFormVersion] = useState(0);
  const memberships = data.memberships.filter(item => item.user_id === profile.user_id);
  const demoCatalog = demo ? data.schools.filter(s => s.status === "active" && data.workspaces.some(w => w.id === s.workspace_id && w.kind === "institutional" && w.status === "active")) : undefined;
  async function join(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setMessage(""); setError("");
    const form = new FormData(event.currentTarget);
    const code = String(form.get("code") ?? "").trim();
    const target: HasSchool = code ? { code } : { school_id: String(form.get("school_id") ?? "") };
    try { await onGovernance({ action: "join", ...target }); setMessage("Solicitud registrada. Puedes consultar el estado de cada colegio aquí."); setFormVersion(v => v + 1); }
    catch (error) { setError(errorMessage(error)); }
    finally { setBusy(false); }
  }
  return <>
    <section className="section membership-section"><h2>Mis colegios</h2><p className="muted small">Cada colegio tiene su propio estado de activación.</p>
      {memberships.length ? <div className="membership-list">{memberships.map(membership => {
        const school = data.schools.find(item => item.id === membership.school_id);
        const unavailable = school && (school.status !== "active" || data.workspaces.find(item => item.id === school.workspace_id)?.status !== "active");
        return <article className="membership-card" key={membership.school_id}><div><strong>{school ? schoolLabel(data, school) : "Colegio"}</strong><small className="muted">{school?.commune ?? "Establecimiento"}</small>{unavailable && <small className="danger">Colegio deshabilitado</small>}</div><StatusBadge status={membership.status} />{school && roleFor(data, school, { id: profile.user_id, email: profile.email }) === "teacher" && onChoose && <button className="secondary" onClick={() => onChoose(membership.school_id)}>Abrir →</button>}</article>;
      })}</div> : <p className="muted">Aún no tienes colegios vinculados.</p>}
    </section>
    {profile.role === "docente" && profile.status !== "disabled" && <section className="section join-section"><h2>Vincular otro colegio</h2><p className="muted small">Selecciona un colegio institucional o ingresa el código privado que te compartieron.</p><form className="auth-form" onSubmit={join} key={formVersion}><SchoolChoice allowCode catalog={demoCatalog} />{error && <div className="error" role="alert">{error}</div>}{message && <div className="notice" role="status">{message}</div>}<button className="primary" disabled={busy}>{busy ? "Enviando…" : "Solicitar acceso"}</button></form></section>}
  </>;
}

export function AccountStatus({ data, profile, onGovernance, onRefresh, onLogout, demo }: { data: Workspace; profile: Profile; onGovernance: Govern; onRefresh: () => Promise<void>; onLogout: () => void; demo: boolean }) {
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  async function refresh() { setRefreshing(true); setError(""); try { await onRefresh(); } catch (error) { setError(errorMessage(error)); } finally { setRefreshing(false); } }
  return <main className="auth-page"><div className="auth-card status-card"><Brand /><StatusBadge status={profile.status} /><h1>{profile.status === "disabled" ? "Cuenta deshabilitada" : "Solicitud pendiente"}</h1><p>{profile.full_name} · {profileLabels[profile.role]}</p><p className="muted">{profile.status === "disabled" ? "Contacta al administrador de la plataforma para recuperar el acceso." : "Tu perfil necesita la aprobación de un administrador para comenzar a operar."}</p>
    {profile.role === "docente" && <MembershipsView data={data} profile={profile} onGovernance={onGovernance} demo={demo} />}
    {error && <div role="alert" className="error">{error}</div>}<button className="secondary" disabled={refreshing} onClick={refresh}>{refreshing ? "Consultando…" : "Actualizar estado"}</button><button className="text-button" onClick={onLogout}>Cerrar sesión</button></div></main>;
}

export function GovernancePanel({ data, actor, onGovernance }: { data: Workspace; actor: Actor; onGovernance: Govern }) {
  const [status, setStatus] = useState<"all" | ActivationStatus>("all");
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("all");
  const [schoolFilter, setSchoolFilter] = useState("all");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const superadmin = isSuperadmin(data, actor);
  const permittedSchools = data.schools.filter(school => superadmin || roleFor(data, school, actor) === "observer");
  const permittedIds = new Set(permittedSchools.map(school => school.id));
  const memberVisible = (membership: Membership) => permittedIds.has(membership.school_id) && (superadmin || membership.role === "docente");
  const matches = (profile: Profile | undefined, state: ActivationStatus) => !!profile && (status === "all" || state === status) && (roleFilter === "all" || profile.role === roleFilter) && [profile.full_name, profile.email].join(" ").toLowerCase().includes(search.toLowerCase());
  const profiles = superadmin ? data.profiles.filter(profile => matches(profile, profile.status) && (schoolFilter === "all" || data.memberships.some(m => m.user_id === profile.user_id && m.school_id === schoolFilter))) : [];
  const members = data.memberships.filter(m => memberVisible(m) && (schoolFilter === "all" || m.school_id === schoolFilter) && matches(data.profiles.find(p => p.user_id === m.user_id), m.status));
  const events = data.events.filter(e => superadmin || (e.scope === "membership" && !!e.school_id && permittedIds.has(e.school_id))).sort((a,b) => b.created_at.localeCompare(a.created_at));
  async function change(command: GovernanceCommand) {
    setBusy(true); setError(""); setMessage("");
    try { await onGovernance(command); setMessage("Estado actualizado."); }
    catch (error) { setError(errorMessage(error)); }
    finally { setBusy(false); }
  }
  return <><header className="page-heading"><div><h1>{superadmin ? "Administración de perfiles" : "Solicitudes de docentes"}</h1><p>Revisa las solicitudes, activa accesos y consulta el historial de cambios.</p></div></header>
    <div className="filters governance-filters"><input aria-label="Buscar perfil" value={search} onChange={e => setSearch(e.target.value)} placeholder="Buscar nombre o correo…" /><select aria-label="Estado" value={status} onChange={e => setStatus(e.target.value as typeof status)}><option value="all">Todos los estados</option>{Object.entries(activationLabels).map(([key,label]) => <option key={key} value={key}>{label}</option>)}</select>{superadmin && <select aria-label="Perfil" value={roleFilter} onChange={e => setRoleFilter(e.target.value)}><option value="all">Todos los perfiles</option>{Object.entries(profileLabels).map(([key,label]) => <option key={key} value={key}>{label}</option>)}</select>}<select aria-label="Colegio" value={schoolFilter} onChange={event => setSchoolFilter(event.target.value)}><option value="all">Todos los colegios</option>{permittedSchools.map(school => <option key={school.id} value={school.id}>{schoolLabel(data, school)}</option>)}</select></div>
    {error && <div className="error" role="alert">{error}</div>}{message && <div className="notice" role="status">{message}</div>}
    {superadmin && <section className="section"><div className="section-head"><h2>Perfiles globales</h2><span className="pill">{profiles.length} perfiles</span></div>{profiles.length ? <div className="table-scroll"><table><thead><tr><th>Nombre y correo</th><th>Perfil</th><th>Estado</th><th>Acción</th></tr></thead><tbody>{profiles.map(p => <tr key={p.user_id}><td><strong>{p.full_name}</strong><small className="table-subtext">{p.email}</small></td><td>{profileLabels[p.role]}{p.organization_name && <small className="table-subtext">{p.organization_name}</small>}</td><td><StatusBadge status={p.status} /></td><td>{p.role === "superadmin" ? "—" : <button className={p.status === "active" ? "text-button danger" : "secondary"} disabled={busy} onClick={() => change({ action:"profile_status", user_id:p.user_id, status:p.status === "active" ? "disabled" : "active" })}>{p.status === "active" ? "Deshabilitar" : "Activar perfil"}</button>}</td></tr>)}</tbody></table></div> : <p className="muted">No hay perfiles para los filtros seleccionados.</p>}</section>}
    <section className="section"><div className="section-head"><h2>Membresías por colegio</h2><span className="pill">{members.length} solicitudes</span></div>{members.length ? <div className="table-scroll"><table><thead><tr><th>Usuario</th><th>Colegio</th><th>Perfil</th><th>Estado</th><th>Acción</th></tr></thead><tbody>{members.map(m => {
      const profile = data.profiles.find(item => item.user_id === m.user_id);
      const school = data.schools.find(item => item.id === m.school_id);
      return <tr key={`${m.user_id}:${m.school_id}`}><td><strong>{profile?.full_name ?? "Usuario"}</strong><small className="table-subtext">{profile?.email}</small>{profile?.status === "disabled" && <small className="danger">Perfil global deshabilitado</small>}</td><td>{school ? schoolLabel(data, school) : "Colegio"}</td><td>{profileLabels[m.role]}</td><td><StatusBadge status={m.status} /></td><td><button className={m.status === "active" ? "text-button danger" : "secondary"} disabled={busy} onClick={() => change({ action:"membership_status", user_id:m.user_id, school_id:m.school_id, status:m.status === "active" ? "disabled" : "active" })}>{m.status === "active" ? "Deshabilitar acceso" : "Activar acceso"}</button></td></tr>;
    })}</tbody></table></div> : <p className="muted">No hay solicitudes para los filtros seleccionados.</p>}</section>
    <section className="section"><div className="section-head"><h2>Auditoría</h2></div>{events.length ? <div className="table-scroll"><table><thead><tr><th>Fecha</th><th>Usuario</th><th>Ámbito</th><th>Cambio</th><th>Actor</th></tr></thead><tbody>{events.map(event => <tr key={event.id}><td>{new Date(event.created_at).toLocaleString("es-CL")}</td><td>{data.profiles.find(p => p.user_id === event.user_id)?.full_name ?? event.user_id}</td><td>{event.school_id ? data.schools.find(s => s.id === event.school_id)?.name ?? "Colegio" : "Perfil global"}</td><td>{event.previous_status ? activationLabels[event.previous_status] + " → " : ""}{activationLabels[event.new_status]}</td><td>{data.profiles.find(p => p.user_id === event.actor_id)?.full_name ?? event.actor_id}</td></tr>)}</tbody></table></div> : <p className="muted">Todavía no hay cambios registrados.</p>}</section></>;
}

export function PrivateCodeControl({ school, demo, demoCode, onGovernance }: { school: School; demo: boolean; demoCode?: string; onGovernance: Govern }) {
  const [active, setActive] = useState(Boolean(demoCode));
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (demo) return;
    let mounted = true;
    sendGovernance({ action: "code_status", school_id: school.id }).then(result => { if (mounted) setActive(Boolean(result.active)); }).catch(error => { if (mounted) setError(errorMessage(error)); });
    return () => { mounted = false; };
  }, [demo, school.id]);
  async function act(action: "generate_code" | "revoke_code") {
    setBusy(true); setError(""); setCopied(false);
    try { const result = await onGovernance({ action, school_id: school.id }); setCode(result.code ?? ""); setActive(action === "generate_code"); }
    catch (error) { setError(errorMessage(error)); }
    finally { setBusy(false); }
  }
  const formatted = code.match(/.{1,8}/g)?.join("-") ?? "";
  return <div className="private-code"><div className="row-between"><strong>Código de inscripción</strong><span className="pill">{active ? "Vigente" : "Sin código"}</span></div><small className="muted">Comparte el código solo con los docentes que deseas incorporar. Renovarlo invalida el anterior para nuevas solicitudes.</small>{code && <div className="code-display"><code>{formatted}</code><button className="secondary" onClick={async () => { try { await navigator.clipboard.writeText(formatted); setCopied(true); } catch { setError("Selecciona el código para copiarlo manualmente."); } }}>{copied ? "Copiado" : "Copiar"}</button></div>}<div className="row-between"><button className="secondary" disabled={busy} onClick={() => act("generate_code")}>{active ? "Renovar código" : "Generar código"}</button>{active && <button className="text-button danger" disabled={busy} onClick={() => act("revoke_code")}>Revocar</button>}</div>{error && <div className="error" role="alert">{error}</div>}</div>;
}

export function SchoolMaintenance({ data, school, onGovernance, onBack }: { data: Workspace; school: School; onGovernance: Govern; onBack: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const workspace = data.workspaces.find(item => item.id === school.workspace_id);
  const owner = data.profiles.find(item => item.user_id === workspace?.owner_user_id);
  const ownerLabel = workspace?.kind === "private" ? "Revisor privado" : "Organización administradora";
  const memberships = data.memberships.filter(item => item.school_id === school.id);
  const available = school.status === "active" && workspace?.status === "active";
  const profileName = (id: string) => data.profiles.find(item => item.user_id === id)?.full_name ?? "Usuario";
  const history = [
    ...data.schoolEvents.filter(item => item.school_id === school.id).map(item => ({ ...item, subject: "Colegio" })),
    ...data.events.filter(item => item.school_id === school.id || (item.scope === "profile" && item.user_id === owner?.user_id)).map(item => ({ ...item, subject: profileName(item.user_id) + (item.scope === "profile" ? " · Perfil global" : " · Membresía") })),
  ].sort((a, b) => b.created_at.localeCompare(a.created_at));

  async function change(command: GovernanceCommand) {
    setBusy(true); setError(""); setMessage("");
    try { await onGovernance(command); setMessage("Estado actualizado."); }
    catch (cause) { setError(errorMessage(cause)); }
    finally { setBusy(false); }
  }

  function membersSection(role: Membership["role"], title: string) {
    const members = memberships.filter(item => item.role === role);
    return <section className="section">
      <div className="section-head"><div><h2>{title}</h2><p>Administra el acceso de cada persona a este colegio.</p></div><span className="pill">{members.length} registrados</span></div>
      {!available && <p className="muted small maintenance-note">Habilita el colegio antes de aprobar o reactivar accesos.</p>}
      {members.length ? <div className="table-scroll"><table><thead><tr><th>Nombre y correo</th><th>Cuenta global</th><th>Acceso al colegio</th><th>Acción</th></tr></thead><tbody>{members.map(member => {
        const account = data.profiles.find(item => item.user_id === member.user_id);
        return <tr key={member.user_id}>
          <td><strong>{account?.full_name ?? "Usuario"}</strong><small className="table-subtext">{account?.email}</small></td>
          <td>{account ? <StatusBadge status={account.status} /> : "—"}</td>
          <td><StatusBadge status={member.status} /></td>
          <td><button className={member.status === "active" ? "secondary danger" : "primary"} disabled={busy || (!available && member.status !== "active")} onClick={() => change({ action: "membership_status", user_id: member.user_id, school_id: school.id, status: member.status === "active" ? "disabled" : "active" })}>{member.status === "active" ? "Deshabilitar acceso" : "Habilitar acceso"}</button></td>
        </tr>;
      })}</tbody></table></div> : <p className="muted">{role === "docente" ? "Aún no hay docentes inscritos o invitados en este colegio." : "Aún no hay directivos vinculados."}</p>}
    </section>;
  }

  return <>
    <button className="text-button maintenance-back" onClick={onBack}>← Volver a colegios</button>
    <header className="page-heading"><div><h1>{school.name}</h1><p>{[workspace?.name, workspace?.kind === "private" ? "Privado" : "Institucional", school.commune, school.rbd && `RBD ${school.rbd}`].filter(Boolean).join(" · ")}</p></div></header>
    {error && <div className="error" role="alert">{error}</div>}{message && <div className="notice" role="status">{message}</div>}
    <div className="maintenance-grid">
      <section className="school-card maintenance-card"><div className="row-between"><h2>Estado del colegio</h2><StatusBadge status={school.status} /></div><p>Al deshabilitarlo, se suspende el acceso al establecimiento y las nuevas inscripciones. Se conservan los registros y membresías.</p><button className={school.status === "active" ? "secondary danger" : "primary"} disabled={busy} onClick={() => change({ action: "school_status", school_id: school.id, status: school.status === "active" ? "disabled" : "active" })}>{school.status === "active" ? "Deshabilitar colegio" : "Habilitar colegio"}</button></section>
      <section className="school-card maintenance-card"><div className="row-between"><h2>{ownerLabel}</h2>{owner && <StatusBadge status={owner.status} />}</div>{owner ? <><div><strong>{owner.full_name}</strong><small className="table-subtext">{owner.email}</small></div><p>El estado de esta cuenta es global y afecta a todos los colegios que administra.</p><button className={owner.status === "active" ? "secondary danger" : "primary"} disabled={busy} onClick={() => change({ action: "profile_status", user_id: owner.user_id, status: owner.status === "active" ? "disabled" : "active" })}>{owner.status === "active" ? "Deshabilitar" : "Habilitar"} {workspace?.kind === "private" ? "revisor" : "organización"}</button></> : <p>{workspace?.owner_user_id ? "No se encontró la cuenta administradora." : "Administración de plataforma."}</p>}</section>
    </div>
    {workspace?.kind === "institutional" && membersSection("directivo", "Directivos")}
    {membersSection("docente", "Docentes invitados")}
    <section className="section"><div className="section-head"><h2>Historial de cambios</h2></div>{history.length ? <div className="table-scroll"><table><thead><tr><th>Fecha</th><th>Registro</th><th>Nuevo estado</th><th>Modificado por</th></tr></thead><tbody>{history.map(item => <tr key={item.id}><td>{new Date(item.created_at).toLocaleString("es-CL")}</td><td>{item.subject}</td><td><StatusBadge status={item.new_status} /></td><td>{profileName(item.actor_id)}</td></tr>)}</tbody></table></div> : <p className="muted">Todavía no hay cambios registrados.</p>}</section>
  </>;
}
