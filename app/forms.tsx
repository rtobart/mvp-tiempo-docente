"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import { adminLabels, defaultCriteria, levels, progressLabels, today, type AdminType, type Command, type Criterion, type Cycle, type Progress, type Rubric, type School, type Visit, type Workspace } from "../lib/domain";

export type FormKind = "school" | "edit_school" | "teacher" | "course" | "rubric" | "cycle" | "observe" | "feedback" | "sign";
type Props = {
  kind: FormKind; data: Workspace; school?: School; adminType?: AdminType; cycle?: Cycle; visit?: Visit;
  previous?: Visit; busy: boolean; error: string; onClose: () => void; onSubmit: (command: Command) => Promise<void>;
};
const titles: Record<FormKind, string> = {
  school: "Agregar colegio", edit_school: "Editar colegio", teacher: "Agregar docente", course: "Agregar curso",
  rubric: "Nueva rúbrica", cycle: "Nuevo proceso", observe: "Registrar observación", feedback: "Retroalimentación", sign: "Confirmar acuerdo",
};
function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return <label className="field"><span>{label}</span>{children}{hint && <small>{hint}</small>}</label>;
}
const val = (form: FormData, key: string) => String(form.get(key) ?? "").trim();
function CriteriaEditor({ criteria, setCriteria }: { criteria: Criterion[]; setCriteria: (criteria: Criterion[]) => void }) {
  function update(id: string, patch: Partial<Criterion>) {
    setCriteria(criteria.map(item => item.id === id ? { ...item, ...patch } : item));
  }
  return <div className="criteria-editor">
    <div className="row-between"><strong>Indicadores</strong><button type="button" className="text-button" onClick={() => setCriteria(defaultCriteria.map(item => ({ ...item })))}>Usar plantilla base</button></div>
    {criteria.map((item, index) => <div className="criteria-edit" key={item.id}>
      <div className="row-between"><small>Indicador {index + 1}</small><button type="button" className="text-button danger" disabled={criteria.length === 1} onClick={() => setCriteria(criteria.filter(i => i.id !== item.id))}>Quitar</button></div>
      <Field label="Dimensión"><input required maxLength={80} value={item.area} onChange={e => update(item.id, { area: e.target.value })} placeholder="Planificación" /></Field>
      <Field label="Descripción"><textarea required maxLength={300} rows={2} value={item.label} onChange={e => update(item.id, { label: e.target.value })} placeholder="Conducta observable" /></Field>
      <Field label="Ponderación"><select value={item.weight} onChange={e => update(item.id, { weight: Number(e.target.value) })}>{[1, 2, 3, 4, 5].map(weight => <option key={weight}>{weight}</option>)}</select></Field>
    </div>)}
    <button type="button" className="secondary" disabled={criteria.length >= 30} onClick={() => setCriteria([...criteria, { id: crypto.randomUUID(), area: "", label: "", weight: 1 }])}>+ Agregar indicador</button>
    <p className="muted small">Escala común de cuatro niveles, de 0 a 3. La ponderación define el peso de cada indicador.</p>
  </div>;
}

function ScoreFields({ rubric, scores, setScores }: { rubric: Rubric; scores: Record<string, number>; setScores: (scores: Record<string, number>) => void }) {
  return <div className="score-fields">{rubric.criteria.map(item => <fieldset key={item.id} className="score-field">
    <legend><small>{item.area} · Peso {item.weight}</small><strong>{item.label}</strong></legend>
    <div className="score-options">{levels.map((level, index) => <label key={level} className={scores[item.id] === index ? "score-option checked" : "score-option"}><input type="radio" name={item.id} required checked={scores[item.id] === index} onChange={() => setScores({ ...scores, [item.id]: index })} /><span>{index} · {level}</span></label>)}</div>
  </fieldset>)}</div>;
}

export function ActionForm({ kind, data, school, adminType, cycle, visit, previous, busy, error, onClose, onSubmit }: Props) {
  const [criteria, setCriteria] = useState<Criterion[]>(defaultCriteria.map(item => ({ ...item })));
  const [scores, setScores] = useState<Record<string, number>>({});
  const [final, setFinal] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [selectedAdmin, setSelectedAdmin] = useState<AdminType>("directivo");
  const rubric = data.rubrics.find(item => item.id === cycle?.rubric_id);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const schoolId = school?.id ?? "";
    let command: Command;
    switch (kind) {
      case "school": command = { action: kind, name: val(form, "name"), admin_type: adminType ?? selectedAdmin, rbd: val(form, "rbd"), commune: val(form, "commune") }; break;
      case "edit_school": command = { action: kind, school_id: schoolId, name: val(form, "name"), rbd: val(form, "rbd"), commune: val(form, "commune") }; break;
      case "teacher": command = { action: kind, school_id: schoolId, name: val(form, "name"), email: val(form, "email") }; break;
      case "course": command = { action: kind, school_id: schoolId, name: val(form, "name") }; break;
      case "rubric": command = { action: kind, school_id: schoolId, name: val(form, "name"), criteria }; break;
      case "cycle": command = { action: kind, school_id: schoolId, teacher_id: val(form, "teacher"), course_id: val(form, "course"), rubric_id: val(form, "rubric") }; break;
      case "observe": command = { action: kind, cycle_id: cycle!.id, observed_on: val(form, "date"), subject: val(form, "subject"), scores, evidence: val(form, "evidence") }; break;
      case "feedback": command = { action: kind, visit_id: visit!.id, feedback: val(form, "feedback"), agreement: val(form, "agreement"), next_on: final ? null : val(form, "next"), prior_progress: previous ? val(form, "progress") as Progress : null, prior_evidence: previous ? val(form, "prior_evidence") : null, final }; break;
      case "sign": command = { action: kind, visit_id: visit!.id }; break;
    }
    await onSubmit(command);
  }

  return <div className="overlay" onMouseDown={e => { if (e.target === e.currentTarget && !busy) onClose(); }}>
    <section className="drawer" role="dialog" aria-modal="true" aria-labelledby="drawer-title">
      <div className="drawer-head"><div><small className="muted">{school?.name ?? "Administración"}</small><h2 id="drawer-title">{titles[kind]}</h2></div><button type="button" aria-label="Cerrar" className="icon-button" disabled={busy} onClick={onClose}>×</button></div>
      <form onSubmit={submit} className="drawer-form">
        {(kind === "school" || kind === "edit_school") && <>
          {kind === "school" && !adminType && <Field label="Tipo de administración" hint={selectedAdmin === "directivo" ? "Administra un único colegio." : "Administra un listado de colegios independientes."}><select value={selectedAdmin} onChange={e => setSelectedAdmin(e.target.value as AdminType)}>{Object.entries(adminLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></Field>}
          <Field label="Nombre del colegio"><input name="name" required maxLength={120} defaultValue={kind === "edit_school" ? school?.name : ""} placeholder="Colegio Los Alerces" /></Field>
          <Field label="RBD (opcional)"><input name="rbd" maxLength={30} defaultValue={kind === "edit_school" ? school?.rbd ?? "" : ""} /></Field>
          <Field label="Comuna (opcional)"><input name="commune" maxLength={100} defaultValue={kind === "edit_school" ? school?.commune ?? "" : ""} /></Field>
        </>}
        {kind === "teacher" && <>
          <Field label="Nombre completo"><input name="name" required maxLength={120} placeholder="Nombre y apellido" /></Field>
          <Field label="Correo del docente" hint="El docente podrá entrar con este correo confirmado y firmar sus propios acuerdos."><input name="email" type="email" required maxLength={254} placeholder="docente@colegio.cl" /></Field>
        </>}
        {kind === "course" && <Field label="Nombre del curso"><input name="name" required maxLength={80} placeholder="7° Básico A" /></Field>}
        {kind === "rubric" && <>
          <Field label="Nombre de la rúbrica" hint="Las rúbricas publicadas conservan sus indicadores para comparar observaciones."><input name="name" required maxLength={120} placeholder="Acompañamiento de aula" /></Field>
          <CriteriaEditor criteria={criteria} setCriteria={setCriteria} />
        </>}
        {kind === "cycle" && <>
          <Field label="Docente"><select name="teacher" required defaultValue=""><option value="" disabled>Seleccionar docente</option>{data.teachers.filter(t => t.school_id === school?.id).map(t => <option key={t.id} value={t.id}>{t.name}</option>)}</select></Field>
          <Field label="Curso"><select name="course" required defaultValue=""><option value="" disabled>Seleccionar curso</option>{data.courses.filter(c => c.school_id === school?.id).map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
          <Field label="Rúbrica"><select name="rubric" required defaultValue=""><option value="" disabled>Seleccionar rúbrica</option>{data.rubrics.filter(r => r.school_id === school?.id).map(r => <option key={r.id} value={r.id}>{r.name}</option>)}</select></Field>
        </>}
        {kind === "observe" && rubric && <>
          <Field label="Fecha de observación"><input name="date" type="date" required max={today()} defaultValue={today()} /></Field>
          <Field label="Asignatura"><input name="subject" required maxLength={120} placeholder="Lenguaje" /></Field>
          <ScoreFields rubric={rubric} scores={scores} setScores={setScores} />
          <Field label="Evidencia de la observación"><textarea name="evidence" required maxLength={2000} rows={4} placeholder="Describe las conductas observadas en el aula…" /></Field>
        </>}
        {kind === "feedback" && visit && <>
          {previous && <div className="notice"><strong>Acuerdo anterior</strong><p>{previous.agreement}</p></div>}
          {previous && <>
            <Field label="Avance del acuerdo anterior"><select name="progress" required defaultValue=""><option value="" disabled>Seleccionar avance</option>{Object.entries(progressLabels).map(([key, label]) => <option value={key} key={key}>{label}</option>)}</select></Field>
            <Field label="Evidencia del avance"><textarea name="prior_evidence" required rows={3} maxLength={2000} /></Field>
          </>}
          {visit.number >= 2 && <label className="check-row"><input type="checkbox" checked={final} onChange={e => setFinal(e.target.checked)} /> Esta será la retroalimentación final del proceso</label>}
          <Field label="Retroalimentación"><textarea name="feedback" required rows={4} maxLength={2000} placeholder="Fortalezas y oportunidades de mejora" /></Field>
          <Field label={final ? "Acuerdo para el próximo proceso" : "Acuerdo de mejora"} hint="Define una acción concreta y observable."><textarea name="agreement" required rows={3} maxLength={2000} /></Field>
          {!final && <Field label="Fecha de próxima observación"><input name="next" required type="date" /></Field>}
          <div className="notice small">Al publicar, el contenido queda disponible para la firma del observador y del docente. El registro publicado queda fijo.</div>
        </>}
        {kind === "sign" && visit && <>
          <div className="notice"><strong>Acuerdo registrado</strong><p>{visit.agreement}</p></div>
          <p>Tu firma registra la aceptación del contenido y la fecha de confirmación con tu cuenta.</p>
          <label className="check-row"><input type="checkbox" required checked={confirmed} onChange={e => setConfirmed(e.target.checked)} /> Confirmo este acuerdo de acompañamiento.</label>
        </>}
        {error && <div className="error" role="alert">{error}</div>}
        <div className="drawer-actions"><button type="button" className="secondary" disabled={busy} onClick={onClose}>Cancelar</button><button className="primary" disabled={busy || (kind === "sign" && !confirmed)}>{busy ? "Guardando…" : kind === "sign" ? "Firmar acuerdo" : kind === "feedback" ? "Publicar retroalimentación" : "Guardar"}</button></div>
      </form>
    </section>
  </div>;
}
