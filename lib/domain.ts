export type Role = "observer" | "teacher";
export type AdminType = "directivo" | "privado" | "organizacion";
export type Admin = { user_id: string; type: AdminType };
export const adminLabels: Record<AdminType, string> = { directivo: "Directivo", privado: "Revisor privado", organizacion: "Organización" };
export type School = { id: string; name: string; owner_id: string; rbd: string | null; commune: string | null };
export type Teacher = { id: string; school_id: string; name: string; email: string };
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
export type Workspace = { admins: Admin[]; schools: School[]; teachers: Teacher[]; courses: Course[]; rubrics: Rubric[]; cycles: Cycle[]; visits: Visit[] };
export type Actor = { id: string; email: string };

export type Command =
  | { action: "school"; name: string; admin_type?: AdminType; rbd: string; commune: string }
  | { action: "edit_school"; school_id: string; name: string; rbd: string; commune: string }
  | { action: "teacher"; school_id: string; name: string; email: string }
  | { action: "course"; school_id: string; name: string }
  | { action: "rubric"; school_id: string; name: string; criteria: Criterion[] }
  | { action: "cycle"; school_id: string; teacher_id: string; course_id: string; rubric_id: string }
  | { action: "observe"; cycle_id: string; observed_on: string; subject: string; scores: Record<string, number>; evidence: string }
  | { action: "feedback"; visit_id: string; feedback: string; agreement: string; next_on: string | null; prior_progress: Progress | null; prior_evidence: string | null; final: boolean }
  | { action: "sign"; visit_id: string };

export const emptyWorkspace: Workspace = { admins: [], schools: [], teachers: [], courses: [], rubrics: [], cycles: [], visits: [] };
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
  if (school.owner_id === actor.id) return "observer";
  return data.teachers.some(teacher => teacher.school_id === school.id && teacher.email.toLowerCase() === actor.email.toLowerCase()) ? "teacher" : null;
}

export function applyCommand(data: Workspace, actor: Actor, command: Command): Workspace {
  const next = structuredClone(data);
  const id = () => crypto.randomUUID();
  const now = () => new Date().toISOString();
  const owned = (schoolId: string) => insist(next.schools.some(school => school.id === schoolId && school.owner_id === actor.id), "Solo el observador puede realizar esta acción.");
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
      let admin = next.admins.find(item => item.user_id === actor.id);
      if (!admin) {
        insist(command.admin_type && command.admin_type in adminLabels, "Selecciona el tipo de administración.");
        admin = { user_id: actor.id, type: command.admin_type };
        next.admins.push(admin);
      }
      insist(admin.type !== "directivo" || !next.schools.some(school => school.owner_id === actor.id), "Una cuenta directiva puede administrar un solo colegio.");
      const name = required(command.name, "Nombre", 120);
      insist(!next.schools.some(school => school.owner_id === actor.id && school.name.toLowerCase() === name.toLowerCase()), "Este colegio ya existe.");
      insist(command.rbd.length <= 30 && command.commune.length <= 100, "Datos del colegio demasiado largos.");
      next.schools.push({ id: id(), owner_id: actor.id, name, rbd: command.rbd.trim() || null, commune: command.commune.trim() || null });
      break;
    }
    case "edit_school": {
      owned(command.school_id);
      const school = next.schools.find(item => item.id === command.school_id)!;
      const name = required(command.name, "Nombre", 120);
      insist(!next.schools.some(item => item.id !== school.id && item.owner_id === actor.id && item.name.toLowerCase() === name.toLowerCase()), "Este colegio ya existe.");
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
      next.teachers.push({ id: id(), school_id: command.school_id, name: required(command.name, "Nombre", 120), email });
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
      if (school.owner_id === actor.id) {
        insist(!visit.observer_signed_at, "Ya firmaste esta retroalimentación.");
        visit.observer_signed_at = now();
        visit.observer_signed_by = actor.id;
      } else {
        const teacher = next.teachers.find(item => item.id === cycle.teacher_id)!;
        insist(teacher.email.toLowerCase() === actor.email.toLowerCase(), "Solo el docente observado puede firmar.");
        insist(!visit.teacher_signed_at, "Ya firmaste esta retroalimentación.");
        visit.teacher_signed_at = now();
        visit.teacher_signed_by = actor.id;
      }
      break;
    }
  }
  return next;
}
