import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Tiempo Docente · Acompañamiento",
  description: "Observaciones de aula, acuerdos y seguimiento pedagógico.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="es"><body>{children}</body></html>;
}
