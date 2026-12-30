import { defaultCriteria, type Actor, type Workspace } from "./domain";

export const demoObserver: Actor = { id: "demo-observer", email: "observador@ejemplo.cl" };
export const demoTeacher: Actor = { id: "demo-teacher", email: "camila@ejemplo.cl" };
const school = "demo-school";
const signedAt = "2026-11-03T14:00:00Z";

export const demoData: Workspace = {
  admins: [{ user_id: demoObserver.id, type: "privado" }],
  schools: [{ id: school, name: "Colegio Los Alerces", owner_id: demoObserver.id, rbd: "12345", commune: "Providencia" }, { id: "demo-school-2", name: "Colegio Valle Central", owner_id: demoObserver.id, rbd: null, commune: "Santiago" }],
  teachers: [
    { id: "t1", school_id: school, name: "Camila Rojas", email: demoTeacher.email },
    { id: "t2", school_id: school, name: "Matías González", email: "matias@ejemplo.cl" },
    { id: "t3", school_id: school, name: "Paula Muñoz", email: "paula@ejemplo.cl" },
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
