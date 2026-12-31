import { test } from "node:test";
import assert from "node:assert/strict";
import { errorLocation, errorMetadata, parseObservation, scriptLocation } from "./observability-schema.ts";

const event = { id: "11111111-1111-4111-8111-111111111111", severity: "warning", operation: "auth.sign_in", code: "invalid_credentials", http_status: 400, duration_ms: 172 };

test("diagnósticos limitados a datos técnicos autorizados, sin contenido de usuario", () => {
  assert.deepEqual(parseObservation({ ...event, password: "secret", email: "test@example.cl", message: "raw error", actor_id: "spoofed" }), event);
  assert.equal(parseObservation({ ...event, operation: "auth.secret" }), null);
  assert.equal(parseObservation({ ...event, code: "test@example.cl" }), null);
  assert.deepEqual(parseObservation({ ...event, location: "https://site/?token=secret" }), event);
});

test("clasifica errores y obtiene ubicación sin mensajes, rutas ni parámetros privados", () => {
  assert.deepEqual(errorMetadata({ code: "invalid_credentials", status: 400, message: "raw secret" }), { severity: "warning", code: "invalid_credentials", http_status: 400 });
  assert.deepEqual(errorMetadata({ code: "", status: 0, message: "TypeError: Failed to fetch" }), { severity: "error", code: "network_error", http_status: undefined });
  assert.deepEqual(errorMetadata({ code: "PGRST000", status: 503 }), { severity: "error", code: "PGRST000", http_status: 503 });
  assert.equal(scriptLocation("https://example.cl/path/chunk.js?token=secret", 12, 9), "chunk.js:12:9");
  assert.equal(scriptLocation("https://example.cl/people/private", 12, 9), undefined);
  assert.equal(errorLocation({ stack: "Error: private text\n    at f (https://example.cl/_next/static/chunks/page.js:42:17)" }), "page.js:42:17");
});
