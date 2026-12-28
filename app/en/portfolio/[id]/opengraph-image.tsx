import { createProjectOgImage } from "@/lib/project-og-image";

export const alt = "Project by Caio Barbieri";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

interface Props {
  params: Promise<{ id: string }>;
}

export default async function Image({ params }: Props) {
  return createProjectOgImage((await params).id, "en");
}
