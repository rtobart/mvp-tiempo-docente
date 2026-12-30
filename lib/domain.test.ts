import { test } from "node:test";
import assert from "node:assert/strict";
import { applyCommand, category, cycleVisits, defaultCriteria, emptyWorkspace, scorePercent, statusOf, type Actor, type Workspace } from "./domain.ts";

const observer: Actor = { id: "owner", email: "owner@example.cl" };
const teacher: Actor = { id: "teacher", email: "teacher@example.cl" };
const other: Actor = { id: "other", email: "other@example.cl" };

function setup(): { data: Workspace; cycleId: string } {
  let data = applyCommand(emptyWorkspace, observer, { action: "school", admin_type: "directivo", name: "A", rbd: "", commune: "" });
  const school_id = data.schools[0].id;
  data = applyCommand(data, observer, { action: "teacher", school_id, name: "Docente", email: teacher.email });
  data = applyCommand(data, observer, { action: "course", school_id, name: "7A" });
  data = applyCommand(data, observer, { action: "rubric", school_id, name: "Rúbrica", criteria: defaultCriteria });
  data = applyCommand(data, observer, { action: "cycle", school_id, teacher_id: data.teachers[0].id, course_id: data.courses[0].id, rubric_id: data.rubrics[0].id });
  return { data, cycleId: data.cycles[0].id };
}

test("directivo tiene un colegio y privado u organización administran varios", () => {
  for (const admin_type of ["directivo", "privado", "organizacion"] as const) {
    const data = applyCommand(emptyWorkspace, observer, { action: "school", admin_type, name: "Uno", rbd: "", commune: "" });
    const next = () => applyCommand(data, observer, { action: "school", name: "Dos", rbd: "", commune: "" });
    if (admin_type === "directivo") assert.throws(next, /un solo colegio/);
    else {
      const updated = next();
      assert.equal(updated.schools.length, 2);
      assert.equal(updated.admins[0].type, admin_type);
      assert.throws(() => applyCommand(updated, other, { action: "edit_school", school_id: updated.schools[0].id, name: "Otro", rbd: "", commune: "" }), /Solo el observador/);
    }
  }
});

test("puntuación ponderada y categorías", () => {
  const criteria = [{ id: "a", area: "A", label: "A", weight: 2 }, { id: "b", area: "B", label: "B", weight: 1 }];
  assert.equal(scorePercent(criteria, { a: 3, b: 0 }), 67);
  assert.equal(category(67), "Logrado");
  assert.equal(category(39), "Inicial");
  assert.equal(category(40), "En desarrollo");
  assert.equal(category(80), "Destacado");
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
