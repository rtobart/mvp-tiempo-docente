create index if not exists td_cycles_school_teacher on public.td_cycles(school_id, teacher_id);
create index if not exists td_cycles_school_course on public.td_cycles(school_id, course_id);
create index if not exists td_cycles_school_rubric on public.td_cycles(school_id, rubric_id);
