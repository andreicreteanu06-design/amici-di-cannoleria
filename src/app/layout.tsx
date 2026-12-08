import type { Metadata, Viewport } from "next";
import { Bricolage_Grotesque } from "next/font/google";
import { ServiceWorker } from "@/components/service-worker";
import "./globals.css";

// Provisional display face until the client supplies brand fonts. The opsz axis is loaded so large
// sizes render the display cut and small ones the text cut (font-optical-sizing: auto). latin-ext carries ș ț.
const display = Bricolage_Grotesque({ subsets: ["latin", "latin-ext"], axes: ["opsz"], variable: "--font-bricolage", display: "swap" });

export const metadata: Metadata = {
  title: "Amici di Cannoleria",
  description: "Programul de fidelitate Cannoleria Titulescu",
  appleWebApp: { capable: true, title: "Amici", statusBarStyle: "default" },
  icons: { icon: "/icon.png", apple: "/icons/apple-touch-icon.png" },
};

export const viewport: Viewport = { themeColor: "#ffffff", viewportFit: "cover" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="ro" className={`h-full antialiased ${display.variable}`}>
      <body className="min-h-full flex flex-col">
        {children}
        <ServiceWorker />
      </body>
    </html>
  );
}
