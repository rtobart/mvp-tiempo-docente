import { test } from "node:test";
import assert from "node:assert/strict";
import { applyCommand, category, cycleVisits, defaultCriteria, emptyWorkspace, roleFor, scorePercent, statusOf, type Actor, type ProfileRole, type Workspace } from "./domain.ts";
import { readAuthCallback } from "./supabase.ts";

const observer: Actor = { id: "owner", email: "owner@example.cl" };
const teacher: Actor = { id: "teacher", email: "teacher@example.cl" };
const other: Actor = { id: "other", email: "other@example.cl" };
const created_at = "2026-01-01T00:00:00Z";

function fixture(role: ProfileRole): Workspace {
  return { ...structuredClone(emptyWorkspace), profiles: [
    { user_id: observer.id, full_name: "Observador", email: observer.email, role, status: "active", organization_name: null, created_at },
    { user_id: teacher.id, full_name: "Docente", email: teacher.email, role: "docente", status: "active", organization_name: null, created_at },
  ], workspaces: [{ id: "workspace", kind: role === "privado" ? "private" : "institutional", owner_user_id: role === "directivo" || role === "superadmin" ? null : observer.id, name: "Workspace", status: "active" }] };
}

function setup(): { data: Workspace; cycleId: string } {
  let data = applyCommand(fixture("privado"), observer, { action: "school", name: "A", rbd: "", commune: "" });
  const school_id = data.schools[0].id;
  data = applyCommand(data, observer, { action: "teacher", school_id, name: "Docente", email: teacher.email });
  data.teachers[0].user_id = teacher.id;
  data.memberships.push({ user_id: teacher.id, school_id, role: "docente", status: "active", created_at });
  data = applyCommand(data, observer, { action: "course", school_id, name: "7A" });
  data = applyCommand(data, observer, { action: "rubric", school_id, name: "Rúbrica", criteria: defaultCriteria });
  data = applyCommand(data, observer, { action: "cycle", school_id, teacher_id: data.teachers[0].id, course_id: data.courses[0].id, rubric_id: data.rubrics[0].id });
  return { data, cycleId: data.cycles[0].id };
}

test("directivo no crea colegios y privado u organización administran varios", () => {
  assert.throws(() => applyCommand(fixture("directivo"), observer, { action: "school", name: "Uno", rbd: "", commune: "" }), /no puede crear colegios/);
  for (const role of ["privado", "organizacion"] as const) {
    const data = applyCommand(fixture(role), observer, { action: "school", name: "Uno", rbd: "", commune: "" });
    const next = () => applyCommand(data, observer, { action: "school", name: "Dos", rbd: "", commune: "" });
    const updated = next();
    assert.equal(updated.schools.length, 2);
    assert.equal(updated.profiles[0].role, role);
    assert.throws(() => applyCommand(updated, other, { action: "edit_school", school_id: updated.schools[0].id, name: "Otro", rbd: "", commune: "" }), /Solo el observador/);
  }
});

test("el estado de membresía es independiente por colegio y el bloqueo global prevalece", () => {
  const data = applyCommand(fixture("privado"), observer, { action: "school", name: "A", rbd: "", commune: "" });
  const next = applyCommand(data, observer, { action: "school", name: "B", rbd: "", commune: "" });
  const [a,b] = next.schools;
  next.memberships.push({ user_id: teacher.id, school_id: a.id, role: "docente", status: "active", created_at }, { user_id: teacher.id, school_id: b.id, role: "docente", status: "pending", created_at });
  assert.equal(roleFor(next, a, teacher), "teacher");
  assert.equal(roleFor(next, b, teacher), null);
  next.memberships[1].status = "active";
  next.memberships[0].status = "disabled";
  assert.equal(roleFor(next, a, teacher), null);
  assert.equal(roleFor(next, b, teacher), "teacher");
  b.status = "disabled";
  assert.equal(roleFor(next, b, teacher), null);
  assert.equal(roleFor(next, b, observer), null);
  assert.equal(next.memberships[1].status, "active");
  b.status = "active";
  assert.equal(roleFor(next, b, teacher), "teacher");
  assert.equal(roleFor(next, b, observer), "observer");
  next.profiles[1].status = "disabled";
  assert.equal(roleFor(next, b, teacher), null);
});

test("puntuación ponderada y categorías", () => {
  const criteria = [{ id: "a", area: "A", label: "A", weight: 2 }, { id: "b", area: "B", label: "B", weight: 1 }];
  assert.equal(scorePercent(criteria, { a: 3, b: 0 }), 67);
  assert.equal(category(67), "Logrado");
  assert.equal(category(39), "Inicial");
  assert.equal(category(40), "En desarrollo");
  assert.equal(category(80), "Destacado");
});

test("detecta recuperación de Supabase por enlace directo y por el retorno de la aplicación", () => {
  assert.deepEqual(readAuthCallback({ search: "", hash: "#type=recovery&access_token=example" }), { recovery: true, error: false });
  assert.deepEqual(readAuthCallback({ search: "?recovery=1", hash: "#error_code=otp_expired" }), { recovery: true, error: true });
  assert.deepEqual(readAuthCallback({ search: "", hash: "#type=signup" }), { recovery: false, error: false });
});

test("ciclo completo: diagnóstico, firmas, seguimiento y cierre", () => {
  const setupResult = setup();
  let data = setupResult.data;
  const cycleId = setupResult.cycleId;
  const scores = Object.fromEntries(defaultCriteria.map(item => [item.id, 2]));
  const observe = { action: "observe", cycle_id: cycleId, observed_on: "2026-01-01", subject: "Lenguaje", scores, evidence: "Evidencia" } as const;
  data = applyCommand(data, observer, observe);
  assert.equal(statusOf(cycleVisits(data, cycleId)), "feedback");
  const v1 = data.visits[0].id;
  const feedback = { action: "feedback", visit_id: v1, feedback: "Comentario", agreement: "Acción", next_on: "2026-01-02", prior_progress: null, prior_evidence: null, final: false } as const;
  assert.throws(() => applyCommand(data, observer, { ...feedback, final: true, next_on: null }), /al menos dos/);
  data = applyCommand(data, observer, feedback);
  data = applyCommand(data, observer, { action: "sign", visit_id: v1 });
  assert.throws(() => applyCommand(data, observer, { ...observe, observed_on: "2026-01-02" }), /firma la retroalimentación/);
  assert.throws(() => applyCommand(data, other, { action: "sign", visit_id: v1 }), /Solo el docente/);
  data = applyCommand(data, teacher, { action: "sign", visit_id: v1 });
  assert.equal(statusOf(cycleVisits(data, cycleId)), "followup");
  assert.throws(() => applyCommand(data, observer, feedback), /inmutable/);
  data = applyCommand(data, observer, { ...observe, observed_on: "2026-01-02" });
  const v2 = data.visits.at(-1)!.id;
  assert.throws(() => applyCommand(data, observer, { ...feedback, visit_id: v2, final: true, next_on: null }), /Evalúa el acuerdo/);
  data = applyCommand(data, observer, { ...feedback, visit_id: v2, final: true, next_on: null, prior_progress: "achieved", prior_evidence: "Se verificó" });
  data = applyCommand(data, teacher, { action: "sign", visit_id: v2 });
  data = applyCommand(data, observer, { action: "sign", visit_id: v2 });
  assert.equal(statusOf(cycleVisits(data, cycleId)), "closed");
  assert.throws(() => applyCommand(data, observer, { ...observe, observed_on: "2026-01-03" }), /firma la retroalimentación/);
});
