import { createClient } from "@supabase/supabase-js";
import { parseObservation } from "../../../lib/observability-schema";

export async function POST(request: Request) {
  const contentLength = Number(request.headers.get("content-length") ?? "0");
  if (contentLength > 4096) return new Response(null, { status: 413 });
  let body: { kind?: unknown; event?: unknown };
  try {
    const text = await request.text();
    if (text.length > 4096) return new Response(null, { status: 413 });
    const value: unknown = JSON.parse(text);
    if (!value || typeof value !== "object") return new Response(null, { status: 400 });
    body = value;
  } catch { return new Response(null, { status: 400 }); }

  const event = body.kind === "diagnostic" ? parseObservation(body.event) : null;
  const access = body.kind === "access";
  if (!access && !event) return new Response(null, { status: 400 });
  const authorization = request.headers.get("authorization");
  if (access && !authorization?.startsWith("Bearer ")) return new Response(null, { status: 401 });
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const release = (process.env.VERCEL_GIT_COMMIT_SHA ?? "local").slice(0, 12);
  try {
    if (!url || !key) throw new Error("Supabase configuration unavailable");
    const client = createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: { headers: authorization?.startsWith("Bearer ") ? { Authorization: authorization } : {} },
    });
    const result = access ? await client.rpc("td_record_access") : await client.rpc("td_record_observation", { p: { ...event, release } });
    if (result.error) {
      if (result.status === 401 || result.status === 403) {
        if (event) console.warn(JSON.stringify({ type: "observability_identity_rejected", ...event, release }));
        return new Response(null, { status: result.status });
      }
      throw result.error;
    }
    return new Response(null, { status: 204 });
  } catch {
    // Independent fallback in Vercel while Supabase is unavailable. Do not log raw bodies, tokens or database errors.
    console.error(JSON.stringify({ type: "observability_delivery_failed", ...(event ?? { operation: "auth.access" }), release }));
    return new Response(null, { status: 503 });
  }
}
