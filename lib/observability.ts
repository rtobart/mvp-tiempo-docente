import { errorLocation, errorMetadata, parseObservation, scriptLocation, type Observation } from "./observability-schema.ts";

let token: string | null = null;
let enabled = true;
let screenAccessAt = 0;

export function setObservabilityToken(accessToken: string | null) {
  if (token !== accessToken && !accessToken) screenAccessAt = 0;
  token = accessToken;
}

export function setObservabilityEnabled(value: boolean) {
  enabled = value;
}

// Telemetry runs independently of application requests. Retry transient transport failures with the original identity.
function deliver(body: object, accessToken: string | null, retries = 2) {
  if (typeof window === "undefined" || !enabled) return;
  const send = async (remaining: number) => {
    if (!enabled) return;
    try {
      const response = await fetch("/api/observability", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}) },
        body: JSON.stringify(body), keepalive: true, signal: AbortSignal.timeout(8000),
      });
      if (response.status < 500 && response.status !== 429) return;
    } catch { /* The product operation is independent of telemetry availability. */ }
    if (remaining > 0) window.setTimeout(() => void send(remaining - 1), remaining === 2 ? 3000 : 15000);
  };
  void send(retries);
}

export function recordAccess() {
  if (!token || !enabled || typeof window === "undefined") return;
  const now = Date.now();
  if (now - screenAccessAt < 15 * 60 * 1000) return;
  screenAccessAt = now;
  deliver({ kind: "access" }, token);
}

function report(observation: Omit<Observation, "id">) {
  if (!enabled || typeof window === "undefined") return;
  try {
    const event = parseObservation({ id: crypto.randomUUID(), ...observation });
    if (event) deliver({ kind: "diagnostic", event }, token);
  } catch { /* Never interrupt the application to emit a diagnostic. */ }
}

export function reportError(operation: string, cause: unknown, duration?: number, location?: string) {
  report({ operation, ...errorMetadata(cause), duration_ms: duration, location: location ?? errorLocation(cause) });
}

export async function observeOperation<T>(operation: string, fn: () => Promise<T>): Promise<T> {
  const start = performance.now();
  try {
    const result = await fn();
    const duration = Math.round(performance.now() - start);
    if (duration >= 2000) report({ severity: "slow", operation, code: "slow_operation", duration_ms: Math.min(duration, 300000) });
    return result;
  } catch (cause) {
    reportError(operation, cause, Math.min(Math.round(performance.now() - start), 300000));
    throw cause;
  }
}

export function listenForBrowserErrors() {
  function onError(event: ErrorEvent) {
    reportError("browser.error", event.error, undefined, scriptLocation(event.filename, event.lineno, event.colno));
  }
  function onRejection(event: PromiseRejectionEvent) {
    reportError("browser.rejection", event.reason);
  }
  function onVisibility() {
    if (document.visibilityState === "visible") recordAccess();
  }
  window.addEventListener("error", onError);
  window.addEventListener("unhandledrejection", onRejection);
  document.addEventListener("visibilitychange", onVisibility);
  window.addEventListener("pointerdown", recordAccess, { passive: true });
  window.addEventListener("keydown", recordAccess);
  return () => {
    window.removeEventListener("error", onError);
    window.removeEventListener("unhandledrejection", onRejection);
    document.removeEventListener("visibilitychange", onVisibility);
    window.removeEventListener("pointerdown", recordAccess);
    window.removeEventListener("keydown", recordAccess);
  };
}
