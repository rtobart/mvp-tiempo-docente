export type Severity = "error" | "warning" | "slow";

export type Observation = {
  id: string;
  severity: Severity;
  operation: string;
  code: string;
  http_status?: number;
  duration_ms?: number;
  location?: string;
};

const operationPattern = /^(auth\.(sign_in|sign_up|recover|update_password|sign_out|callback)|browser\.(error|rejection|render)|read\.(td_profiles|td_workspaces|td_school_memberships|td_profile_events|td_school_events|td_schools|td_teachers|td_courses|td_rubrics|td_cycles|td_visits)|registration\.prepare|catalog\.read|governance\.(claim|complete|join|profile_status|membership_status|school_status|generate_code|revoke_code|code_status)|command\.(school|edit_school|teacher|course|rubric|cycle|observe|feedback|sign))$/;
const codePattern = /^[a-zA-Z0-9_]{1,64}$/;
const locationPattern = /^[a-zA-Z0-9_.-]{1,128}:[0-9]{1,7}:[0-9]{1,7}$/;
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function parseObservation(value: unknown): Observation | null {
  if (!value || typeof value !== "object") return null;
  const event = value as Record<string, unknown>;
  if (typeof event.id !== "string" || !uuidPattern.test(event.id)) return null;
  if (event.severity !== "error" && event.severity !== "warning" && event.severity !== "slow") return null;
  if (typeof event.operation !== "string" || !operationPattern.test(event.operation)) return null;
  if (typeof event.code !== "string" || !codePattern.test(event.code)) return null;
  const result: Observation = { id: event.id, severity: event.severity, operation: event.operation, code: event.code };
  if (typeof event.http_status === "number" && Number.isInteger(event.http_status) && event.http_status >= 100 && event.http_status <= 599) result.http_status = event.http_status;
  if (typeof event.duration_ms === "number" && Number.isInteger(event.duration_ms) && event.duration_ms >= 0 && event.duration_ms <= 300000) result.duration_ms = event.duration_ms;
  if (typeof event.location === "string" && locationPattern.test(event.location)) result.location = event.location;
  return result;
}

export function errorMetadata(cause: unknown): Pick<Observation, "severity" | "code" | "http_status"> {
  const error = cause && typeof cause === "object" ? cause as Record<string, unknown> : {};
  const namedCode = [error.code, error.name].find(value => typeof value === "string" && codePattern.test(value)) as string | undefined;
  const message = typeof error.message === "string" ? error.message : "";
  const networkFailure = /failed to fetch|fetch failed|networkerror|load failed|network request failed/i.test(message);
  const timedOut = /timed? ?out|timeout/i.test(message);
  const code = networkFailure ? "network_error" : timedOut ? "timeout" : namedCode;
  const status = typeof error.status === "number" && Number.isInteger(error.status) && error.status >= 100 && error.status <= 599 ? error.status : undefined;
  const expected = (status !== undefined && status >= 400 && status < 500) || ["P0001", "23505", "23503", "23514", "42501", "registration_rejected", "governance_rejected", "invalid_credentials", "auth_callback_invalid"].includes(code ?? "");
  return { severity: expected ? "warning" : "error", code: code ?? "unknown_error", http_status: status };
}

export function scriptLocation(filename: string, line: number, column: number) {
  const basename = filename.split(/[?#]/, 1)[0].split("/").at(-1) ?? "";
  const location = `${basename}:${line}:${column}`;
  return /\.(?:m?js|jsx|tsx?)$/.test(basename) && locationPattern.test(location) ? location : undefined;
}

export function errorLocation(cause: unknown) {
  if (!cause || typeof cause !== "object" || !("stack" in cause) || typeof cause.stack !== "string") return undefined;
  for (const line of cause.stack.split("\n").slice(1, 8)) {
    const frame = line.match(/([a-zA-Z0-9_.-]+\.(?:m?js|jsx|tsx?)):(\d{1,7}):(\d{1,7})(?:\)|$)/);
    if (frame) return scriptLocation(frame[1], Number(frame[2]), Number(frame[3]));
  }
  return undefined;
}
