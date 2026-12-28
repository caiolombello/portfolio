import { loadProjectById } from "@/lib/data";
import { createOgImage } from "@/lib/og-image";
import { projectTheme } from "@/components/site/project-cover";
import { toProjectView } from "@/lib/site-data";
import type { SiteLocale } from "@/lib/request-locale";
import { getLocalizedInstitutionalPath } from "@/lib/navigation";

/** Social image of a project page. */
export async function createProjectOgImage(id: string, locale: SiteLocale) {
  const project = await loadProjectById(id);

  if (!project) {
    return createOgImage({
      locale,
      eyebrow: locale === "pt" ? "Projeto" : "Project",
      title: locale === "pt" ? "Projeto não encontrado." : "Project not found.",
      path: getLocalizedInstitutionalPath(`/portfolio/${id}`, locale),
    });
  }

  const view = toProjectView(project, locale);
  const theme = projectTheme(project.id);
  return createOgImage({
    locale,
    eyebrow:
      [view.categoryLabel, view.statusLabel].filter(Boolean).join(" · ") ||
      (locale === "pt" ? "Projeto" : "Project"),
    title: view.title,
    description: view.tagline || view.summary,
    tags: view.technologies,
    theme: { bg: theme.bg, accent: theme.accent },
    path: getLocalizedInstitutionalPath(`/portfolio/${id}`, locale),
  });
}
