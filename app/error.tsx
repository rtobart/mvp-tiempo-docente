"use client";

import { useEffect } from "react";
import { reportError } from "../lib/observability";

export default function ErrorScreen({ error, reset }: { error: Error; reset: () => void }) {
  useEffect(() => { reportError("browser.render", error); }, [error]);
  return <main className="auth-page"><div className="auth-card"><h1>Ocurrió un error</h1><p className="muted">No se pudo mostrar esta pantalla. Vuelve a intentarlo.</p><button className="primary" onClick={reset}>Reintentar</button><button className="secondary" onClick={() => window.location.reload()}>Recargar aplicación</button></div></main>;
}
