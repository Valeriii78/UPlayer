import type { Metadata, Viewport } from "next";
import { Inter, Unbounded } from "next/font/google";
import Script from "next/script";
import "./globals.css";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin", "cyrillic"],
});

const unbounded = Unbounded({
  variable: "--font-unbounded",
  subsets: ["latin", "cyrillic"],
  weight: ["400", "500", "700"],
});

export const metadata: Metadata = {
  title: "ВОЛНА — бесплатная музыка в Telegram",
  description:
    "Музыка в Telegram: поиск, плеер, «Моя волна», чарты. Бесплатный аналог VOLNA FREE MUSIC на легальном каталоге Audius.",
  keywords: ["музыка", "telegram mini app", "audius", "волна", "плеер", "бесплатная музыка"],
  icons: {
    icon: "/logo.svg",
  },
  openGraph: {
    title: "ВОЛНА — бесплатная музыка",
    description: "Поиск, чарты и адаптивная «Моя волна» прямо внутри Telegram.",
    type: "website",
  },
};

export const viewport: Viewport = {
  themeColor: "#0B0B0F",
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ru" suppressHydrationWarning>
      <body className={`${inter.variable} ${unbounded.variable} antialiased`}>
        {/* Telegram Mini App SDK — silently ignored in a plain browser */}
        <Script src="https://telegram.org/js/telegram-web-app.js" strategy="afterInteractive" />
        {children}
      </body>
    </html>
  );
}
