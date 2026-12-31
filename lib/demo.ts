import { defaultCriteria, isSuperadmin, roleFor, type Actor, type GovernanceCommand, type GovernanceResult, type Profile, type Workspace } from "./domain";

export const demoObserver: Actor = { id: "demo-observer", email: "observador@ejemplo.cl" };
export const demoTeacher: Actor = { id: "demo-teacher", email: "camila@ejemplo.cl" };
export const demoSuperadmin: Actor = { id: "demo-superadmin", email: "superadmin@ejemplo.cl" };
export const demoOrganization: Actor = { id: "demo-organization", email: "organizacion@ejemplo.cl" };
export const demoDirector: Actor = { id: "demo-director", email: "directivo@ejemplo.cl" };
const school = "demo-school";
const institutionalSchool = "demo-institutional-school";
const signedAt = "2026-11-03T14:00:00Z";
function profile(actor: Actor, full_name: string, role: Profile["role"], status: Profile["status"] = "active", organization_name: string | null = null): Profile {
  return { user_id: actor.id, email: actor.email, full_name, role, status, organization_name, created_at: signedAt };
}

export const demoData: Workspace = {
  profiles: [
    profile(demoObserver, "Observador", "privado"), profile(demoTeacher, "Camila Rojas", "docente"),
    profile(demoSuperadmin, "Superadmin", "superadmin"), profile(demoOrganization, "Red Educativa", "organizacion", "active", "Red Educativa"), profile(demoDirector, "Directivo", "directivo"),
    profile({ id: "demo-pending-teacher", email: "solicitud@ejemplo.cl" }, "Francisca Soto", "docente", "pending"),
    profile({ id: "demo-pending-org", email: "nueva-red@ejemplo.cl" }, "Nueva red", "organizacion", "pending", "Nueva red"),
  ],
  workspaces: [
    { id: "demo-private", kind: "private", owner_user_id: demoObserver.id, name: "Observador", status: "active" },
    { id: "demo-institutional", kind: "institutional", owner_user_id: demoOrganization.id, name: "Red Educativa", status: "active" },
    { id: "demo-platform", kind: "institutional", owner_user_id: null, name: "Colegios institucionales", status: "active" },
  ],
  memberships: [
    { user_id: demoTeacher.id, school_id: school, role: "docente", status: "active", created_at: signedAt },
    { user_id: demoTeacher.id, school_id: institutionalSchool, role: "docente", status: "pending", created_at: signedAt },
    { user_id: demoDirector.id, school_id: institutionalSchool, role: "directivo", status: "active", created_at: signedAt },
    { user_id: "demo-pending-teacher", school_id: school, role: "docente", status: "pending", created_at: signedAt },
  ],
  events: [],
  schoolEvents: [],
  demoCodes: { [school]: "9AB3F976DBA34585BD10104B224880A1" },
  schools: [
    { id: school, name: "Colegio Los Alerces", owner_id: demoObserver.id, workspace_id: "demo-private", status: "active", rbd: "12345", commune: "Providencia" },
    { id: "demo-school-2", name: "Colegio Valle Central", owner_id: demoObserver.id, workspace_id: "demo-private", status: "active", rbd: null, commune: "Santiago" },
    { id: institutionalSchool, name: "Colegio Los Alerces", owner_id: demoOrganization.id, workspace_id: "demo-institutional", status: "active", rbd: "12345", commune: "Providencia" },
  ],
  teachers: [
    { id: "t1", school_id: school, name: "Camila Rojas", email: demoTeacher.email, user_id: demoTeacher.id },
    { id: "t2", school_id: school, name: "Matías González", email: "matias@ejemplo.cl", user_id: null },
    { id: "t3", school_id: school, name: "Paula Muñoz", email: "paula@ejemplo.cl", user_id: null },
  ],
  courses: [{ id: "c1", school_id: school, name: "7° Básico A" }, { id: "c2", school_id: school, name: "8° Básico B" }, { id: "c3", school_id: school, name: "1° Medio A" }],
  rubrics: [{ id: "r1", school_id: school, name: "Acompañamiento de aula", criteria: defaultCriteria }],
  cycles: [
    { id: "p1", school_id: school, teacher_id: "t1", course_id: "c1", rubric_id: "r1", created_at: signedAt },
    { id: "p2", school_id: school, teacher_id: "t2", course_id: "c2", rubric_id: "r1", created_at: signedAt },
    { id: "p3", school_id: school, teacher_id: "t3", course_id: "c3", rubric_id: "r1", created_at: signedAt },
  ],
  visits: [
    { id: "v1", cycle_id: "p1", number: 1, observed_on: "2026-11-03", subject: "Lenguaje", scores: { objective: 2, strategies: 1, assessment: 1, environment: 3 }, evidence: "La clase inicia con un propósito claro. Se observa participación de un grupo reducido.", feedback: "Reforzar las preguntas abiertas y comprobar la comprensión de todo el curso.", agreement: "Incorporar una actividad de cierre con evidencia individual.", next_on: "2026-12-10", prior_progress: null, prior_evidence: null, final: false, observer_signed_at: signedAt, teacher_signed_at: signedAt, observer_signed_by: demoObserver.id, teacher_signed_by: demoTeacher.id },
    { id: "v2", cycle_id: "p1", number: 2, observed_on: "2026-12-10", subject: "Lenguaje", scores: { objective: 3, strategies: 2, assessment: 2, environment: 3 }, evidence: "Se implementa una actividad de cierre y se recoge evidencia individual.", feedback: "Se aprecia un avance en evaluación formativa. Mantener la estrategia.", agreement: "Incorporar preguntas de metacognición en el cierre.", next_on: "2027-03-10", prior_progress: "achieved", prior_evidence: "Se revisaron los tickets de salida de todo el curso.", final: false, observer_signed_at: "2026-12-10T14:00:00Z", teacher_signed_at: null, observer_signed_by: demoObserver.id, teacher_signed_by: null },
    { id: "v3", cycle_id: "p2", number: 1, observed_on: "2026-12-12", subject: "Matemática", scores: { objective: 2, strategies: 2, assessment: 1, environment: 2 }, evidence: "Los estudiantes resuelven ejercicios en grupos. Falta recoger evidencia individual.", feedback: null, agreement: null, next_on: null, prior_progress: null, prior_evidence: null, final: false, observer_signed_at: null, teacher_signed_at: null, observer_signed_by: null, teacher_signed_by: null },
  ],
};

export function applyDemoGovernance(data: Workspace, actor: Actor, command: GovernanceCommand): { data: Workspace; result: GovernanceResult } {
  const next = structuredClone(data);
  next.schoolEvents ??= [];
  const profile = next.profiles.find(item => item.user_id === actor.id);
  const at = new Date().toISOString();
  const audit = (user_id: string, school_id: string | null, previous_status: Profile["status"] | null, new_status: Profile["status"], reason?: string) => {
    next.events.push({ id: crypto.randomUUID(), user_id, actor_id: actor.id, school_id, scope: school_id ? "membership" : "profile", previous_status, new_status, reason: reason ?? null, created_at: at });
  };
  const activateMember = (userId: string, schoolId: string, state: "active" | "disabled", reason?: string) => {
    const membership = next.memberships.find(item => item.user_id === userId && item.school_id === schoolId);
    const target = next.profiles.find(item => item.user_id === userId);
    const school = next.schools.find(item => item.id === schoolId);
    if (!membership || !target || !school || !(isSuperadmin(next, actor) || (membership.role === "docente" && roleFor(next, school, actor) === "observer"))) throw new Error("Solicitud inexistente o acceso denegado.");
    if (state === "active") {
      if (school.status !== "active" || !next.workspaces.some(item => item.id === school.workspace_id && item.status === "active")) throw new Error("Colegio no habilitado.");
      if (target.status === "pending") { audit(userId, null, target.status, "active", "Primera membresía aprobada"); target.status = "active"; }
      if (membership.role === "docente") {
        const existing = next.teachers.find(item => item.school_id === schoolId && (item.user_id === userId || item.email === target.email));
        if (existing) existing.user_id = userId;
        else next.teachers.push({ id: crypto.randomUUID(), school_id: schoolId, name: target.full_name, email: target.email, user_id: userId });
      }
    }
    if (membership.status !== state) { audit(userId, schoolId, membership.status, state, reason); membership.status = state; }
  };
  if (!profile) throw new Error("Completa tu registro.");
  if (command.action === "join") {
    if (profile.role !== "docente" || profile.status === "disabled") throw new Error("Tu cuenta no puede solicitar membresías.");
    const code = command.code?.replace(/[\s-]/g, "").toUpperCase();
    const school = next.schools.find(item => item.status === "active" && (code ? next.demoCodes?.[item.id] === code : item.id === command.school_id && next.workspaces.some(w => w.id === item.workspace_id && w.kind === "institutional")));
    if (!school) throw new Error(code ? "Código de inscripción inválido o revocado." : "Selecciona un colegio institucional vigente.");
    if (!next.memberships.some(item => item.user_id === actor.id && item.school_id === school.id)) next.memberships.push({ user_id: actor.id, school_id: school.id, role: "docente", status: "pending", created_at: at });
    return { data: next, result: { school_id: school.id } };
  }
  if (profile.status !== "active") throw new Error("Tu perfil no está habilitado.");
  if (command.action === "membership_status") activateMember(command.user_id, command.school_id, command.status, command.reason);
  else if (command.action === "school_status") {
    if (!isSuperadmin(next, actor)) throw new Error("Solo el superadmin puede modificar colegios.");
    const school = next.schools.find(item => item.id === command.school_id);
    if (!school) throw new Error("Colegio inexistente.");
    if (school.status !== command.status) {
      next.schoolEvents.push({ id: crypto.randomUUID(), school_id: school.id, actor_id: actor.id, previous_status: school.status, new_status: command.status, reason: command.reason ?? null, created_at: at });
      school.status = command.status;
    }
  } else if (command.action === "profile_status") {
    if (!isSuperadmin(next, actor)) throw new Error("Solo el superadmin puede modificar perfiles globales.");
    const target = next.profiles.find(item => item.user_id === command.user_id);
    if (!target || (target.role === "superadmin" && command.status === "disabled")) throw new Error("Perfil no modificable.");
    const before = target.status;
    if (before !== command.status) { audit(target.user_id, null, before, command.status, command.reason); target.status = command.status; }
    if (command.status === "active") {
      if (["privado", "organizacion"].includes(target.role) && !next.workspaces.some(item => item.owner_user_id === target.user_id)) next.workspaces.push({ id: crypto.randomUUID(), kind: target.role === "privado" ? "private" : "institutional", owner_user_id: target.user_id, name: target.organization_name ?? target.full_name, status: "active" });
      if (before === "pending" && target.role === "directivo") {
        const member = next.memberships.find(item => item.user_id === target.user_id && item.role === "directivo");
        if (member) activateMember(target.user_id, member.school_id, "active", command.reason);
      }
    }
  } else if (command.action === "generate_code" || command.action === "revoke_code" || command.action === "code_status") {
    const school = next.schools.find(item => item.id === command.school_id);
    if (profile.role !== "privado" || !school || roleFor(next, school, actor) !== "observer") throw new Error("Solo el propietario privado puede gestionar el código.");
    next.demoCodes ??= {};
    if (command.action === "code_status") return { data: next, result: { active: Boolean(next.demoCodes[school.id]) } };
    delete next.demoCodes[school.id];
    if (command.action === "generate_code") {
      const code = crypto.randomUUID().replace(/-/g, "").toUpperCase();
      next.demoCodes[school.id] = code;
      return { data: next, result: { code } };
    }
  }
  return { data: next, result: {} };
}
