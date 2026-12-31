import { createClient } from "@supabase/supabase-js";
import type { Command, GovernanceCommand, GovernanceResult, Registration, Workspace } from "./domain";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

// Capture callback intent before Supabase consumes the hash and removes it from the URL.
export function readAuthCallback(location: Pick<Location, "search" | "hash">) {
  const query = new URLSearchParams(location.search);
  const hash = new URLSearchParams(location.hash.slice(1));
  return {
    recovery: query.get("recovery") === "1" || hash.get("type") === "recovery" || query.get("type") === "recovery",
    error: Boolean(query.get("error_code") || hash.get("error_code") || query.get("error") || hash.get("error")),
  };
}
export const initialAuthCallback = typeof window === "undefined" ? { recovery: false, error: false } : readAuthCallback(window.location);
export const supabase = url && key ? createClient(url, key) : null;

export async function readWorkspace(): Promise<Workspace> {
  if (!supabase) throw new Error("Supabase no está configurado.");
  await sendGovernance({ action: "claim" });
  const tables = ["td_profiles", "td_workspaces", "td_school_memberships", "td_profile_events", "td_school_events", "td_schools", "td_teachers", "td_courses", "td_rubrics", "td_cycles", "td_visits"] as const;
  const client = supabase;
  const [profiles, workspaces, memberships, events, schoolEvents, schools, teachers, courses, rubrics, cycles, visits] = await Promise.all(tables.map(async table => {
    const rows = [];
    const pageSize = 500;
    for (let offset = 0; ; offset += pageSize) {
      let query = client.from(table).select("*");
      if (table === "td_school_memberships") query = query.order("user_id").order("school_id");
      else query = query.order(table === "td_profiles" ? "user_id" : "id");
      const { data, error } = await query.range(offset, offset + pageSize - 1);
      if (error) throw error;
      rows.push(...data);
      if (data.length < pageSize) return rows;
    }
  }));
  return { profiles, workspaces, memberships, events, schoolEvents, schools, teachers, courses, rubrics, cycles, visits };
}

export type CatalogSchool = { id: string; name: string; rbd: string | null; commune: string | null };

export async function readCatalog(): Promise<CatalogSchool[]> {
  if (!supabase) return [];
  const { data, error } = await supabase.rpc("td_school_catalog");
  if (error) throw error;
  return data ?? [];
}

export async function prepareRegistration(registration: Registration) {
  if (!supabase) throw new Error("Supabase no está configurado.");
  const { data, error } = await supabase.rpc("td_prepare_registration", { p: registration });
  if (error) throw error;
  if (!data?.intent) throw new Error(data?.error ?? "No se pudo preparar el registro.");
  return String(data.intent);
}

export async function sendGovernance(command: GovernanceCommand): Promise<GovernanceResult> {
  if (!supabase) throw new Error("Supabase no está configurado.");
  const { data, error } = await supabase.rpc("td_governance", { p: command });
  if (error) throw error;
  if (data?.error) throw new Error(data.error);
  return data ?? {};
}

export async function sendCommand(command: Command) {
  if (!supabase) throw new Error("Supabase no está configurado.");
  const { data, error } = await supabase.rpc("td_command", { p: command });
  if (error) throw error;
  return String(data);
}
