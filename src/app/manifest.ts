import type { MetadataRoute } from "next";

/** Install metadata. Icons are provisional, made from the logo (public/icons/README.md). */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Amici di Cannoleria",
    short_name: "Amici",
    description: "Cardul de fidelitate Cannoleria Titulescu",
    lang: "ro",
    start_url: "/card",
    scope: "/",
    display: "standalone",
    background_color: "#ffffff",
    theme_color: "#ffffff",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
