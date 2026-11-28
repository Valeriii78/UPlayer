import type { MetadataRoute } from "next";

/** PWA manifest — makes UPlayer installable to the home screen. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "UPlayer — бесплатная музыка",
    short_name: "UPlayer",
    description:
      "Поиск по всем источникам, «Мой поток», радио, релакс-звуки и совместное прослушивание — бесплатно.",
    id: "/",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#0B0B0F",
    theme_color: "#0B0B0F",
    lang: "ru",
    categories: ["music", "entertainment"],
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
