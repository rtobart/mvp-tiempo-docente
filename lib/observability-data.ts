import { supabase } from "./supabase";
import type { Severity } from "./observability-schema";

export type AccessSession = {
  session_id: string;
  user_id: string;
  email: string | null;
  signed_in_at: string;
  first_seen_at: string;
  last_seen_at: string;
};
export type Diagnostic = {
  id: string;
  actor_id: string | null;
  created_at: string;
  severity: Severity;
  operation: string;
  code: string;
  http_status: number | null;
  duration_ms: number | null;
  location: string | null;
  release: string;
};
export type ObservabilitySummary = { sessions: number; users: number; errors: number; warnings: number; slow: number };
export const observabilityPageSize = 20;

export async function readObservability(since: string, accessPage: number, eventPage: number, severity: "all" | Severity, module: string) {
  if (!supabase) throw new Error("Supabase no está configurado.");
  const accessStart = accessPage * observabilityPageSize;
  const eventStart = eventPage * observabilityPageSize;
  const accesses = supabase.from("td_access_sessions").select("*", { count: "exact" }).gte("last_seen_at", since).order("last_seen_at", { ascending: false }).order("session_id").range(accessStart, accessStart + observabilityPageSize - 1);
  let events = supabase.from("td_observability_events").select("*", { count: "exact" }).gte("created_at", since).order("created_at", { ascending: false }).order("id").range(eventStart, eventStart + observabilityPageSize - 1);
  if (severity !== "all") events = events.eq("severity", severity);
  if (module !== "all") events = events.like("operation", `${module}.%`);
  const [summary, access, diagnostic] = await Promise.all([supabase.rpc("td_observability_summary", { p_since: since }), accesses, events]);
  if (summary.error) throw summary.error;
  if (access.error) throw access.error;
  if (diagnostic.error) throw diagnostic.error;
  return { summary: summary.data as ObservabilitySummary, accesses: (access.data ?? []) as AccessSession[], accessCount: access.count ?? 0, diagnostics: (diagnostic.data ?? []) as Diagnostic[], eventCount: diagnostic.count ?? 0 };
}
