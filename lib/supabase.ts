import { createClient } from "@supabase/supabase-js";
import type { Command, Workspace } from "./domain";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
export const supabase = url && key ? createClient(url, key) : null;

export async function readWorkspace(): Promise<Workspace> {
  if (!supabase) throw new Error("Supabase no está configurado.");
  const tables = ["td_admins", "td_schools", "td_teachers", "td_courses", "td_rubrics", "td_cycles", "td_visits"] as const;
  const client = supabase;
  const [admins, schools, teachers, courses, rubrics, cycles, visits] = await Promise.all(tables.map(async table => {
    const rows = [];
    const pageSize = 500;
    const key = table === "td_admins" ? "user_id" : "id";
    for (let offset = 0; ; offset += pageSize) {
      const { data, error } = await client.from(table).select("*").order(key).range(offset, offset + pageSize - 1);
      if (error) throw error;
      rows.push(...data);
      if (data.length < pageSize) return rows;
    }
  }));
  return { admins, schools, teachers, courses, rubrics, cycles, visits };
}

export async function sendCommand(command: Command) {
  if (!supabase) throw new Error("Supabase no está configurado.");
  const { data, error } = await supabase.rpc("td_command", { p: command });
  if (error) throw error;
  return String(data);
}
