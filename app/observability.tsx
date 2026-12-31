"use client";

import { useEffect, useState } from "react";
import type { Profile } from "../lib/domain";
import { profileLabels } from "../lib/domain";
import { observabilityPageSize, readObservability, type AccessSession, type Diagnostic, type ObservabilitySummary } from "../lib/observability-data";
import type { Severity } from "../lib/observability-schema";
import { errorMessage } from "./governance";

const severityLabels: Record<Severity, string> = { error: "Error", warning: "Advertencia", slow: "Operación lenta" };
const modules = { auth: "Autenticación", browser: "Interfaz", read: "Lectura de datos", catalog: "Catálogo", registration: "Registro", governance: "Administración", command: "Acompañamiento" };
const actions: Record<string, string> = {
  "auth.sign_in": "Iniciar sesión", "auth.sign_up": "Registrar cuenta", "auth.recover": "Recuperar contraseña", "auth.update_password": "Cambiar contraseña", "auth.sign_out": "Cerrar sesión", "auth.callback": "Enlace de autenticación",
  "browser.error": "Error de JavaScript", "browser.rejection": "Promesa sin gestionar", "browser.render": "Error al mostrar pantalla",
  "read.td_profiles": "Leer perfiles", "read.td_workspaces": "Leer espacios", "read.td_school_memberships": "Leer membresías", "read.td_profile_events": "Leer historial de perfiles", "read.td_school_events": "Leer historial de colegios", "read.td_schools": "Leer colegios", "read.td_teachers": "Leer docentes", "read.td_courses": "Leer cursos", "read.td_rubrics": "Leer rúbricas", "read.td_cycles": "Leer acompañamientos", "read.td_visits": "Leer observaciones",
  "registration.prepare": "Preparar registro", "catalog.read": "Consultar colegios disponibles", "governance.claim": "Validar perfil", "governance.complete": "Completar registro", "governance.join": "Solicitar membresía", "governance.profile_status": "Cambiar estado de perfil", "governance.membership_status": "Cambiar membresía", "governance.school_status": "Cambiar estado de colegio", "governance.generate_code": "Generar código", "governance.revoke_code": "Revocar código", "governance.code_status": "Consultar código",
  "command.school": "Crear colegio", "command.edit_school": "Editar colegio", "command.teacher": "Crear docente", "command.course": "Crear curso", "command.rubric": "Crear rúbrica", "command.cycle": "Crear acompañamiento", "command.observe": "Registrar observación", "command.feedback": "Publicar retroalimentación", "command.sign": "Firmar acuerdo",
};
const diagnosticLabels: Record<string, string> = {
  invalid_credentials: "Credenciales inválidas", email_not_confirmed: "Correo sin confirmar", auth_callback_invalid: "Enlace de autenticación inválido o vencido", over_email_send_rate_limit: "Límite de envío de correo", over_request_rate_limit: "Límite de solicitudes", network_error: "Fallo de conexión", timeout: "Tiempo de espera agotado", PGRST000: "Base de datos no disponible", PGRST001: "Conexión interna no disponible", PGRST002: "Esquema de datos no disponible", P0001: "Regla de negocio rechazada", "42501": "Acceso denegado", "23505": "Registro duplicado", "23503": "Referencia no válida", registration_rejected: "Registro rechazado", governance_rejected: "Solicitud rechazada", slow_operation: "Duración superior al umbral", unknown_error: "Error sin código disponible",
};
const initialSummary: ObservabilitySummary = { sessions: 0, users: 0, errors: 0, warnings: 0, slow: 0 };
const labels = new Intl.DateTimeFormat("es-CL", { dateStyle: "short", timeStyle: "medium", timeZone: "America/Santiago" });

function exampleData(profiles: Profile[], severity: "all" | Severity, module: string) {
  const ago = (minutes: number) => new Date(Date.now() - minutes * 60000).toISOString();
  const users = profiles.filter(profile => profile.status === "active").slice(0, 3);
  const accesses = users.map((profile, index) => ({ session_id: `demo-${index}`, user_id: profile.user_id, email: profile.email, signed_in_at: ago(20 + index * 9), first_seen_at: ago(20 + index * 9), last_seen_at: ago(1 + index * 8) }));
  const events: Diagnostic[] = [
    { id: "demo-001", actor_id: users[0]?.user_id ?? null, created_at: ago(3), severity: "error", operation: "read.td_cycles", code: "PGRST000", http_status: 503, duration_ms: 4200, location: null, release: "demo" },
    { id: "demo-002", actor_id: null, created_at: ago(12), severity: "warning", operation: "auth.sign_in", code: "invalid_credentials", http_status: 400, duration_ms: 180, location: null, release: "demo" },
    { id: "demo-003", actor_id: users[1]?.user_id ?? null, created_at: ago(23), severity: "slow", operation: "command.observe", code: "slow_operation", http_status: null, duration_ms: 2650, location: null, release: "demo" },
  ];
  const diagnostics = events.filter(event => (severity === "all" || event.severity === severity) && (module === "all" || event.operation.startsWith(`${module}.`)));
  return { summary: { sessions: accesses.length, users: accesses.length, errors: 1, warnings: 1, slow: 1 }, accesses, accessCount: accesses.length, diagnostics, eventCount: diagnostics.length };
}

function Pagination({ page, count, onPage, loading }: { page: number; count: number; onPage: (value: number) => void; loading: boolean }) {
  if (count <= observabilityPageSize && page === 0) return null;
  return <div className="row-between telemetry-pagination"><small className="muted">{count ? `${page * observabilityPageSize + 1}–${Math.min(count, (page + 1) * observabilityPageSize)} de ${count}` : "Sin registros"}</small><div className="row-between"><button className="secondary" disabled={loading || page === 0} onClick={() => onPage(page - 1)}>Anterior</button><button className="secondary" disabled={loading || (page + 1) * observabilityPageSize >= count} onClick={() => onPage(page + 1)}>Siguiente</button></div></div>;
}

export function ObservabilityPanel({ profiles, demo }: { profiles: Profile[]; demo: boolean }) {
  const [days, setDays] = useState(7);
  const [severity, setSeverity] = useState<"all" | Severity>("all");
  const [module, setModule] = useState("all");
  const [accessPage, setAccessPage] = useState(0);
  const [eventPage, setEventPage] = useState(0);
  const [refresh, setRefresh] = useState(0);
  const [summary, setSummary] = useState(initialSummary);
  const [accesses, setAccesses] = useState<AccessSession[]>([]);
  const [diagnostics, setDiagnostics] = useState<Diagnostic[]>([]);
  const [accessCount, setAccessCount] = useState(0);
  const [eventCount, setEventCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [updated, setUpdated] = useState("");
  const [copied, setCopied] = useState("");

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true); setError("");
      try {
        const since = new Date(Date.now() - days * 86400000).toISOString();
        const result = demo ? exampleData(profiles, severity, module) : await readObservability(since, accessPage, eventPage, severity, module);
        if (!active) return;
        setSummary(result.summary); setAccesses(result.accesses); setDiagnostics(result.diagnostics); setAccessCount(result.accessCount); setEventCount(result.eventCount); setUpdated(new Date().toISOString());
      } catch (cause) { if (active) setError(errorMessage(cause)); }
      finally { if (active) setLoading(false); }
    }
    void load();
    return () => { active = false; };
  }, [days, severity, module, accessPage, eventPage, refresh, demo, profiles]);

  const account = (id: string | null) => profiles.find(profile => profile.user_id === id);
  const metrics = [
    { label: "Sesiones observadas", value: summary.sessions, caption: "Accesos autenticados" },
    { label: "Usuarios únicos", value: summary.users, caption: "Cuentas con actividad" },
    { label: "Errores", value: summary.errors, caption: "Fallos técnicos" },
    { label: "Advertencias", value: summary.warnings, caption: "Operaciones rechazadas" },
    { label: "Operaciones lentas", value: summary.slow, caption: "Desde 2 segundos" },
  ];

  return <>
    <header className="page-heading"><div><h1>Observabilidad</h1><p>Accesos autenticados, incidencias y rendimiento de la aplicación.</p></div><button className="secondary" disabled={loading} onClick={() => setRefresh(value => value + 1)}>{loading ? "Consultando…" : "Actualizar"}</button></header>
    <div className="filters telemetry-filters"><label className="field"><span>Período</span><select value={days} onChange={event => { setDays(Number(event.target.value)); setAccessPage(0); setEventPage(0); }}><option value={1}>Últimas 24 horas</option><option value={7}>Últimos 7 días</option><option value={30}>Últimos 30 días</option><option value={90}>Últimos 90 días</option></select></label>{updated && <small className="muted">Actualizado {labels.format(new Date(updated))} · Hora de Chile</small>}</div>
    {error && <div className="error" role="alert">{error}</div>}
    {loading && !updated ? <p className="muted" role="status">Consultando observabilidad…</p> : <>
      <div className="metrics telemetry-metrics">{metrics.map(metric => <article key={metric.label} className="metric"><p>{metric.label}</p><strong>{metric.value}</strong><small>{metric.caption}</small></article>)}</div>
      <section className="section"><div className="section-head"><div><h2>Quién entró</h2><p>Sesiones verificadas por Supabase y última actividad observada.</p></div><span className="pill">{accessCount} sesiones</span></div>
        {accesses.length ? <div className="table-scroll"><table><thead><tr><th>Usuario</th><th>Perfil</th><th>Inicio de sesión</th><th>Última actividad</th></tr></thead><tbody>{accesses.map(access => {
          const profile = account(access.user_id);
          return <tr key={access.session_id}><td><strong>{profile?.full_name ?? access.email ?? "Usuario"}</strong>{profile && <small className="table-subtext">{access.email ?? profile.email}</small>}</td><td>{profile ? profileLabels[profile.role] : "Sin perfil"}</td><td>{labels.format(new Date(access.signed_in_at))}</td><td>{labels.format(new Date(access.last_seen_at))}</td></tr>;
        })}</tbody></table></div> : <p className="muted">Aún no hay sesiones observadas en este período.</p>}
        <Pagination page={accessPage} count={accessCount} onPage={setAccessPage} loading={loading} />
      </section>
      <section className="section"><div className="section-head"><div><h2>Qué falló y dónde</h2><p>Diagnósticos del navegador y de las operaciones de autenticación y datos.</p></div><span className="pill">{eventCount} eventos</span></div>
        <div className="filters telemetry-filters"><label className="field"><span>Severidad</span><select value={severity} onChange={event => { setSeverity(event.target.value as "all" | Severity); setEventPage(0); }}><option value="all">Todos los eventos</option>{Object.entries(severityLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label><label className="field"><span>Módulo</span><select value={module} onChange={event => { setModule(event.target.value); setEventPage(0); }}><option value="all">Todos los módulos</option>{Object.entries(modules).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label></div>
        {diagnostics.length ? <div className="table-scroll"><table><thead><tr><th>Fecha</th><th>Severidad</th><th>Operación</th><th>Usuario</th><th>Diagnóstico</th><th>Referencia</th></tr></thead><tbody>{diagnostics.map(event => {
          const profile = account(event.actor_id);
          const area = event.operation.split(".")[0] as keyof typeof modules;
          return <tr key={event.id}><td>{labels.format(new Date(event.created_at))}</td><td><span className={`badge ${event.severity === "error" ? "status-disabled" : event.severity === "warning" ? "status-pending" : "followup"}`}><i />{severityLabels[event.severity]}</span></td><td><strong>{actions[event.operation] ?? event.operation}</strong><small className="table-subtext">{modules[area] ?? area} · {event.operation}</small></td><td>{profile?.full_name ?? (event.actor_id ? "Usuario autenticado" : "Sin sesión")}{profile && <small className="table-subtext">{profile.email}</small>}</td><td>{diagnosticLabels[event.code] && <strong>{diagnosticLabels[event.code]}</strong>}<small className="table-subtext"><code>{event.code}</code></small>{event.http_status && <small className="table-subtext">HTTP {event.http_status}</small>}{event.duration_ms !== null && <small className="table-subtext">{event.duration_ms.toLocaleString("es-CL")} ms</small>}{event.location && <small className="table-subtext telemetry-code">{event.location}</small>}</td><td><code title={event.id}>{event.id.slice(0, 8)}</code><small className="table-subtext">Versión {event.release}</small><button className="text-button" onClick={async () => { try { await navigator.clipboard.writeText(event.id); setCopied(event.id); } catch { setCopied(""); } }}>{copied === event.id ? "Copiado" : "Copiar ID"}</button></td></tr>;
        })}</tbody></table></div> : <p className="muted">No se han registrado incidencias para los filtros seleccionados.</p>}
        <Pagination page={eventPage} count={eventCount} onPage={setEventPage} loading={loading} />
      </section>
    </>}
    <p className="muted small telemetry-note">Retención de 90 días. Se registran accesos desde esta versión y las sesiones anteriores aún disponibles. La actividad se actualiza hasta cada 15 minutos. Los diagnósticos tienen límites de volumen para controlar el almacenamiento y se mantienen sin contraseñas, códigos de invitación ni contenido académico.</p>
  </>;
}
