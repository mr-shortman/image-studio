import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = { title: "Image Studio in Next.js" };

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="de" style={{ colorScheme: "light dark", fontFamily: "Georgia, serif" }}>
      <body style={{ margin: 0 }}>{children}</body>
    </html>
  );
}
