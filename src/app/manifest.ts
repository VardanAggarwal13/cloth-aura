import type { MetadataRoute } from "next";

/** Makes the CRM installable ("Add to Home Screen" / "Install app"). On iPhone and iPad this is what unlocks pop-up reminders. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Cloth-Aura, Showroom CRM",
    short_name: "Cloth-Aura",
    description: "B2B and B2C showroom CRM and operations management",
    start_url: "/dashboard",
    scope: "/",
    display: "standalone",
    orientation: "any",
    background_color: "#ffffff",
    theme_color: "#5b3fd9",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
