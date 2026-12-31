export type Role = "observer" | "teacher";
export type ProfileRole = "superadmin" | "directivo" | "privado" | "organizacion" | "docente";
export type PublicRole = Exclude<ProfileRole, "superadmin">;
export type ActivationStatus = "pending" | "active" | "disabled";
export const profileLabels: Record<ProfileRole, string> = { superadmin: "Superadmin", directivo: "Directivo", privado: "Revisor privado", organizacion: "Organización", docente: "Docente" };
export const activationLabels: Record<ActivationStatus, string> = { pending: "Pendiente", active: "Activo", disabled: "Deshabilitado" };
export type Profile = { user_id: string; full_name: string; email: string; role: ProfileRole; status: ActivationStatus; organization_name: string | null; created_at: string };
export type WorkspaceScope = { id: string; kind: "institutional" | "private"; owner_user_id: string | null; name: string; status: "active" | "disabled" };
export type Membership = { user_id: string; school_id: string; role: "directivo" | "docente"; status: ActivationStatus; created_at: string };
export type ProfileEvent = { id: string; user_id: string; actor_id: string; school_id: string | null; scope: "profile" | "membership"; previous_status: ActivationStatus | null; new_status: ActivationStatus; reason: string | null; created_at: string };
export type School = { id: string; name: string; owner_id: string; workspace_id: string; status: "active" | "disabled"; rbd: string | null; commune: string | null };
export type SchoolEvent = { id: string; school_id: string; actor_id: string; previous_status: School["status"]; new_status: School["status"]; reason: string | null; created_at: string };
export type Teacher = { id: string; school_id: string; name: string; email: string; user_id: string | null };
export type Course = { id: string; school_id: string; name: string };
export type Criterion = { id: string; area: string; label: string; weight: number };
export type Rubric = { id: string; school_id: string; name: string; criteria: Criterion[] };
export type Cycle = { id: string; school_id: string; teacher_id: string; course_id: string; rubric_id: string; created_at: string };
export type Progress = "pending" | "progress" | "achieved";
export type Visit = {
  id: string; cycle_id: string; number: number; observed_on: string; subject: string;
  scores: Record<string, number>; evidence: string; feedback: string | null;
  agreement: string | null; next_on: string | null; prior_progress: Progress | null;
  prior_evidence: string | null; final: boolean; observer_signed_at: string | null;
  teacher_signed_at: string | null; observer_signed_by: string | null; teacher_signed_by: string | null;
};
export type Workspace = { profiles: Profile[]; workspaces: WorkspaceScope[]; memberships: Membership[]; events: ProfileEvent[]; schoolEvents: SchoolEvent[]; schools: School[]; teachers: Teacher[]; courses: Course[]; rubrics: Rubric[]; cycles: Cycle[]; visits: Visit[]; demoCodes?: Record<string, string> };
export type Actor = { id: string; email: string };

export type Command =
  | { action: "school"; name: string; rbd: string; commune: string }
  | { action: "edit_school"; school_id: string; name: string; rbd: string; commune: string }
  | { action: "teacher"; school_id: string; name: string; email: string }
  | { action: "course"; school_id: string; name: string }
  | { action: "rubric"; school_id: string; name: string; criteria: Criterion[] }
  | { action: "cycle"; school_id: string; teacher_id: string; course_id: string; rubric_id: string }
  | { action: "observe"; cycle_id: string; observed_on: string; subject: string; scores: Record<string, number>; evidence: string }
  | { action: "feedback"; visit_id: string; feedback: string; agreement: string; next_on: string | null; prior_progress: Progress | null; prior_evidence: string | null; final: boolean }
  | { action: "sign"; visit_id: string };

export const emptyWorkspace: Workspace = { profiles: [], workspaces: [], memberships: [], events: [], schoolEvents: [], schools: [], teachers: [], courses: [], rubrics: [], cycles: [], visits: [] };
export type HasSchool = { school_id: string; code?: never } | { code: string; school_id?: never };
export type Registration = { email: string; full_name: string; role: PublicRole; organization_name?: string; school_id?: string; code?: string };
export type GovernanceCommand =
  | { action: "claim" }
  | { action: "complete"; intent: string }
  | ({ action: "join" } & HasSchool)
  | { action: "profile_status"; user_id: string; status: "active" | "disabled"; reason?: string }
  | { action: "membership_status"; user_id: string; school_id: string; status: "active" | "disabled"; reason?: string }
  | { action: "school_status"; school_id: string; status: School["status"]; reason?: string }
  | { action: "generate_code" | "revoke_code" | "code_status"; school_id: string };
export type GovernanceResult = { school_id?: string; code?: string; active?: boolean; error?: string };
export const levels = ["Inicial", "En desarrollo", "Logrado", "Destacado"];
export const progressLabels: Record<Progress, string> = { pending: "Pendiente", progress: "En progreso", achieved: "Logrado" };
export const statusLabels = { new: "Por observar", feedback: "Retroalimentación pendiente", signatures: "Pendiente de firmas", followup: "Seguimiento", closed: "Cerrado" };
export const defaultCriteria: Criterion[] = [
  { id: "objective", area: "Planificación", label: "Comunica un objetivo de aprendizaje claro.", weight: 1 },
  { id: "strategies", area: "Enseñanza", label: "Utiliza estrategias que promueven la participación.", weight: 1 },
  { id: "assessment", area: "Evaluación", label: "Recoge evidencia del aprendizaje durante la clase.", weight: 1 },
  { id: "environment", area: "Ambiente de aula", label: "Promueve un ambiente respetuoso y propicio para aprender.", weight: 1 },
];

export function today() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

export function scorePercent(criteria: Criterion[], scores: Record<string, number>) {
  const total = criteria.reduce((sum, item) => sum + item.weight * 3, 0);
  return total ? Math.round(criteria.reduce((sum, item) => sum + (scores[item.id] ?? 0) * item.weight, 0) / total * 100) : 0;
}

export function category(percent: number) {
  return levels[percent >= 80 ? 3 : percent >= 60 ? 2 : percent >= 40 ? 1 : 0];
}

export function cycleVisits(data: Workspace, cycleId: string): Visit[] {
  return data.visits.filter(visit => visit.cycle_id === cycleId).sort((a, b) => a.number - b.number);
}

export function signed(visit: Visit) {
  return Boolean(visit.observer_signed_at && visit.teacher_signed_at);
}

export function statusOf(visits: Visit[]): keyof typeof statusLabels {
  const last = visits.at(-1);
  if (!last) return "new";
  if (last.feedback === null) return "feedback";
  if (!signed(last)) return "signatures";
  return last.final ? "closed" : "followup";
}

function required(value: string, label: string, max = 2000) {
  const clean = value.trim();
  if (!clean || clean.length > max) throw new Error(label + " debe contener entre 1 y " + max + " caracteres.");
  return clean;
}

function validDate(value: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
}

function insist(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

export function roleFor(data: Workspace, school: School, actor: Actor): Role | null {
  const profile = data.profiles.find(item => item.user_id === actor.id);
  const workspace = data.workspaces.find(item => item.id === school.workspace_id);
  if (profile?.status !== "active" || school.status !== "active" || workspace?.status !== "active") return null;
  if (workspace.owner_user_id === actor.id && ((workspace.kind === "private" && profile.role === "privado") || (workspace.kind === "institutional" && profile.role === "organizacion"))) return "observer";
  const membership = data.memberships.find(item => item.user_id === actor.id && item.school_id === school.id && item.status === "active" && item.role === profile.role);
  if (membership?.role === "directivo" && workspace.kind === "institutional") return "observer";
  return membership?.role === "docente" ? "teacher" : null;
}

export function schoolLabel(data: Workspace, school: School) {
  const workspace = data.workspaces.find(item => item.id === school.workspace_id);
  return workspace ? `${school.name} · ${workspace.name}${workspace.kind === "private" ? " (privado)" : ""}` : school.name;
}

export function isSuperadmin(data: Workspace, actor: Actor) {
  return data.profiles.some(item => item.user_id === actor.id && item.role === "superadmin" && item.status === "active");
}

export function applyCommand(data: Workspace, actor: Actor, command: Command): Workspace {
  const next = structuredClone(data);
  const id = () => crypto.randomUUID();
  const now = () => new Date().toISOString();
  const owned = (schoolId: string) => insist(next.schools.some(school => school.id === schoolId && roleFor(next, school, actor) === "observer"), "Solo el observador puede realizar esta acción.");
  const getCycle = (cycleId: string) => {
    const cycle = next.cycles.find(item => item.id === cycleId);
    insist(cycle, "Proceso inexistente.");
    return cycle;
  };
  const getVisit = (visitId: string) => {
    const visit = next.visits.find(item => item.id === visitId);
    insist(visit, "Observación inexistente.");
    return visit;
  };

  switch (command.action) {
    case "school": {
      const profile = next.profiles.find(item => item.user_id === actor.id);
      insist(profile?.status === "active" && ["privado", "organizacion", "superadmin"].includes(profile.role), "Este perfil no puede crear colegios.");
      const workspace = next.workspaces.find(item => item.owner_user_id === (profile.role === "superadmin" ? null : actor.id) && item.status === "active");
      insist(workspace, "Espacio de trabajo no habilitado.");
      const name = required(command.name, "Nombre", 120);
      insist(!next.schools.some(school => school.workspace_id === workspace.id && (command.rbd.trim() ? school.rbd === command.rbd.trim() : school.name.toLowerCase() === name.toLowerCase() && (school.commune ?? "") === command.commune.trim())), "Este colegio ya existe.");
      if (workspace.kind === "institutional" && command.rbd.trim()) insist(!next.schools.some(school => school.rbd === command.rbd.trim() && next.workspaces.some(item => item.id === school.workspace_id && item.kind === "institutional")), "Ya existe un colegio institucional con ese RBD.");
      insist(command.rbd.length <= 30 && command.commune.length <= 100, "Datos del colegio demasiado largos.");
      next.schools.push({ id: id(), owner_id: actor.id, workspace_id: workspace.id, status: "active", name, rbd: command.rbd.trim() || null, commune: command.commune.trim() || null });
      break;
    }
    case "edit_school": {
      const school = next.schools.find(item => item.id === command.school_id);
      insist(school, "Colegio inexistente.");
      insist(roleFor(next, school, actor) === "observer" || (isSuperadmin(next, actor) && next.workspaces.some(item => item.id === school.workspace_id && item.kind === "institutional")), "Solo el observador puede realizar esta acción.");
      const name = required(command.name, "Nombre", 120);
      insist(!next.schools.some(item => item.id !== school.id && item.workspace_id === school.workspace_id && (command.rbd.trim() ? item.rbd === command.rbd.trim() : item.name.toLowerCase() === name.toLowerCase() && (item.commune ?? "") === command.commune.trim())), "Este colegio ya existe.");
      insist(command.rbd.length <= 30 && command.commune.length <= 100, "Datos del colegio demasiado largos.");
      Object.assign(school, { name, rbd: command.rbd.trim() || null, commune: command.commune.trim() || null });
      break;
    }
    case "teacher": {
      owned(command.school_id);
      const email = required(command.email, "Correo", 254).toLowerCase();
      insist(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email), "Ingresa un correo válido.");
      insist(email !== actor.email.toLowerCase(), "El observado debe ser una persona distinta del observador.");
      insist(!next.teachers.some(item => item.school_id === command.school_id && item.email === email), "Este correo ya está registrado.");
      next.teachers.push({ id: id(), school_id: command.school_id, name: required(command.name, "Nombre", 120), email, user_id: null });
      break;
    }
    case "course": {
      owned(command.school_id);
      const name = required(command.name, "Curso", 80);
      insist(!next.courses.some(item => item.school_id === command.school_id && item.name.toLowerCase() === name.toLowerCase()), "El curso ya existe.");
      next.courses.push({ id: id(), school_id: command.school_id, name });
      break;
    }
    case "rubric": {
      owned(command.school_id);
      const criteria = command.criteria;
      insist(criteria.length > 0 && criteria.length <= 30, "La rúbrica debe tener entre 1 y 30 indicadores.");
      insist(new Set(criteria.map(item => item.id)).size === criteria.length, "Cada indicador debe ser único.");
      for (const item of criteria) {
        required(item.id, "Identificador", 80);
        required(item.area, "Dimensión", 80);
        required(item.label, "Indicador", 300);
        insist(Number.isInteger(item.weight) && item.weight >= 1 && item.weight <= 5, "La ponderación debe estar entre 1 y 5.");
      }
      const name = required(command.name, "Nombre", 120);
      next.rubrics.push({ id: id(), school_id: command.school_id, name, criteria });
      break;
    }
    case "cycle": {
      owned(command.school_id);
      insist(next.teachers.some(item => item.id === command.teacher_id && item.school_id === command.school_id), "Selecciona un docente del establecimiento.");
      insist(next.courses.some(item => item.id === command.course_id && item.school_id === command.school_id), "Selecciona un curso del establecimiento.");
      insist(next.rubrics.some(item => item.id === command.rubric_id && item.school_id === command.school_id), "Selecciona una rúbrica del establecimiento.");
      insist(!next.cycles.some(item => item.teacher_id === command.teacher_id && item.course_id === command.course_id && statusOf(cycleVisits(next, item.id)) !== "closed"), "Ya existe un proceso abierto para este docente y curso.");
      next.cycles.push({ id: id(), school_id: command.school_id, teacher_id: command.teacher_id, course_id: command.course_id, rubric_id: command.rubric_id, created_at: now() });
      break;
    }
    case "observe": {
      const cycle = getCycle(command.cycle_id);
      owned(cycle.school_id);
      const visits = cycleVisits(next, cycle.id);
      const last = visits.at(-1);
      insist(!last || (signed(last) && !last.final), "Completa y firma la retroalimentación anterior antes de registrar otra observación.");
      insist(validDate(command.observed_on) && command.observed_on <= today() && (!last || command.observed_on > last.observed_on), "La fecha de observación debe ser posterior a la anterior y no futura.");
      const rubric = next.rubrics.find(item => item.id === cycle.rubric_id)!;
      insist(Object.keys(command.scores).length === rubric.criteria.length && rubric.criteria.every(item => Number.isInteger(command.scores[item.id]) && command.scores[item.id] >= 0 && command.scores[item.id] <= 3), "Selecciona un nivel para todos los indicadores.");
      next.visits.push({
        id: id(), cycle_id: cycle.id, number: visits.length + 1, observed_on: command.observed_on,
        subject: required(command.subject, "Asignatura", 120), scores: command.scores,
        evidence: required(command.evidence, "Evidencia"), feedback: null, agreement: null, next_on: null,
        prior_progress: null, prior_evidence: null, final: false, observer_signed_at: null, teacher_signed_at: null, observer_signed_by: null, teacher_signed_by: null,
      });
      break;
    }
    case "feedback": {
      const visit = getVisit(command.visit_id);
      owned(getCycle(visit.cycle_id).school_id);
      insist(visit.feedback === null, "La retroalimentación publicada es inmutable.");
      insist(!command.final || visit.number >= 2, "El cierre requiere al menos dos observaciones.");
      insist(command.final ? command.next_on === null : Boolean(command.next_on && validDate(command.next_on) && command.next_on > visit.observed_on), "Fija una fecha posterior a la observación para el seguimiento.");
      if (visit.number > 1) {
        insist(command.prior_progress && command.prior_progress in progressLabels, "Evalúa el acuerdo anterior.");
        visit.prior_progress = command.prior_progress;
        visit.prior_evidence = required(command.prior_evidence ?? "", "Evidencia del acuerdo anterior");
      } else {
        insist(command.prior_progress === null && command.prior_evidence === null, "El diagnóstico inicial no tiene un acuerdo anterior.");
      }
      visit.feedback = required(command.feedback, "Retroalimentación");
      visit.agreement = required(command.agreement, "Acuerdo");
      visit.next_on = command.next_on;
      visit.final = command.final;
      break;
    }
    case "sign": {
      const visit = getVisit(command.visit_id);
      const cycle = getCycle(visit.cycle_id);
      const school = next.schools.find(item => item.id === cycle.school_id)!;
      insist(visit.feedback !== null, "Primero publica la retroalimentación.");
      if (roleFor(next, school, actor) === "observer") {
        insist(!visit.observer_signed_at, "Ya firmaste esta retroalimentación.");
        visit.observer_signed_at = now();
        visit.observer_signed_by = actor.id;
      } else {
        const teacher = next.teachers.find(item => item.id === cycle.teacher_id)!;
        insist(teacher.user_id === actor.id && roleFor(next, school, actor) === "teacher", "Solo el docente observado puede firmar.");
        insist(!visit.teacher_signed_at, "Ya firmaste esta retroalimentación.");
        visit.teacher_signed_at = now();
        visit.teacher_signed_by = actor.id;
      }
      break;
    }
  }
  return next;
}
