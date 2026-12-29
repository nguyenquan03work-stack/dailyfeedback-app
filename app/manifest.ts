import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/", name: "Daily Feedback | K-Maths", short_name: "Daily Feedback",
    description: "Nhật ký học tập hằng ngày của K-Maths", lang: "vi",
    start_url: "/", scope: "/", display: "standalone",
    background_color: "#faf9f5", theme_color: "#1f3864",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
