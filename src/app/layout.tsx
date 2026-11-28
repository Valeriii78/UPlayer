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
  title: "UPlayer — бесплатная музыка в Telegram",
  description:
    "Музыка в Telegram: поиск по всем источникам, плеер, «Мой поток», чарты, радио и релакс-звуки. Полностью бесплатно.",
  keywords: ["музыка", "telegram mini app", "мой поток", "плеер", "бесплатная музыка", "радио"],
  manifest: "/manifest.webmanifest",
  icons: {
    icon: "/icon-192.png",
    apple: "/apple-touch-icon.png",
  },
  appleWebApp: {
    capable: true,
    title: "UPlayer",
    statusBarStyle: "black-translucent",
  },
  openGraph: {
    title: "UPlayer — бесплатная музыка",
    description: "Поиск, чарты, радио и адаптивный «Мой поток» прямо внутри Telegram.",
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
