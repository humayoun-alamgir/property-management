import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { businessName } from "@/server/business";
import "./globals.css";

export async function generateMetadata(): Promise<Metadata> {
  const name = businessName();
  return {
    title: { default: name, template: `%s · ${name}` },
    icons: { icon: "/logo.png" },
    // Internal business app: keep it out of search engines.
    robots: { index: false, follow: false },
  };
}

export const viewport: Viewport = { width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
