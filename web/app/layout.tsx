import type { Metadata, Viewport } from "next";
import Link from "next/link";
import "./globals.css";

export const metadata: Metadata = {
  title: "Duke",
  description: "Duke: a voice assistant and simple event fundraising.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <div className="shell">
          <header className="topbar">
            <Link href="/" className="brand">
              Duke
            </Link>
          </header>
          <main>{children}</main>
          <footer className="footer">Payments are processed securely by our payment provider.</footer>
        </div>
      </body>
    </html>
  );
}
