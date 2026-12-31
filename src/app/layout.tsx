import type { Metadata, Viewport } from "next";
import "./globals.css";
import { Scan2FixProvider } from "@/context/Scan2FixContext";
import { AppShell } from "@/components/AppShell";
import { AgentProvider } from "@/context/AgentContext";

export const metadata: Metadata = {
  title: "Scan2Fix - Universal Electrical Appliance & Vehicle Diagnostics",
  description:
    "Scan appliances and vehicles using compatible BLE or USB telemetry, decode error codes, check acoustic symptoms, or try clearly labeled simulator data.",
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "Scan2Fix",
  },
  icons: {
    icon: "/icons/icon-192.png",
    apple: "/icons/icon-192.png",
  },
};

export const viewport: Viewport = {
  themeColor: "#020617",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark">
      <body className="min-h-screen bg-slate-950 text-slate-100 font-sans">
        <Scan2FixProvider>
          <AgentProvider>
            <AppShell>{children}</AppShell>
          </AgentProvider>
        </Scan2FixProvider>
      </body>
    </html>
  );
}
