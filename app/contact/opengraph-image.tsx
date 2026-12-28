import { createOgImage } from "@/lib/og-image";

export const alt = "Entre em contato com Caio Barbieri";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function Image() {
  return createOgImage({
    eyebrow: "Contato",
    title: "Vamos conversar sobre plataformas que precisam durar.",
    description: "Infraestrutura, confiabilidade e open source.",
    tags: ["DevOps", "SRE", "Cloud Native"],
    path: "/contact",
  });
}
