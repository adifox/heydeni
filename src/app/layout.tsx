import type { Metadata } from "next";
import "./globals.css";
export const metadata: Metadata = {
  title: "HeyDeni · El asistente de tu hotel",
  description:
    "Prepara la información de tu hotel y prueba Deni en un entorno local.",
  robots: { index: false, follow: false },
};
export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="es" data-scroll-behavior="smooth">
      <body>{children}</body>
    </html>
  );
}
