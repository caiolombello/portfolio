import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { ProjectIndex } from "@/components/site/project-index";
import { extraPageNumbers, parsePageNumber } from "@/lib/pagination";
import { getSiteConfig } from "@/lib/config-server";
import { PROJECTS_PER_PAGE } from "@/lib/project-filters";
import type { SiteLocale } from "@/lib/request-locale";
import { getProjects } from "@/lib/site-data";
import { isPortfolioEnabled } from "@/lib/site-features";
import { generatePageMetadata } from "@/lib/site-metadata";

export async function getPortfolioPageNumbers(
  locale: SiteLocale,
): Promise<string[]> {
  if (!isPortfolioEnabled(getSiteConfig())) return [];
  const projects = await getProjects(locale);
  return extraPageNumbers(projects.length, PROJECTS_PER_PAGE);
}

export function getPortfolioMetadata(
  locale: SiteLocale,
  page: string,
): Promise<Metadata> {
  const noIndex = !isPortfolioEnabled(getSiteConfig());
  if (page === "1") {
    return generatePageMetadata({
      path: "/portfolio",
      locale,
      title: locale === "pt" ? "Projetos" : "Projects",
      description:
        locale === "pt"
          ? "Navegador, ferramentas para AWS e agentes de IA, aplicativos para o desktop Linux e apps web que construo e mantenho."
          : "A browser, AWS and AI-agent tools, Linux desktop apps and web apps I build and maintain.",
      noIndex,
    });
  }
  return generatePageMetadata({
    path: `/portfolio/page/${page}`,
    locale,
    title:
      locale === "pt" ? `Projetos · Página ${page}` : `Projects · Page ${page}`,
    description:
      locale === "pt"
        ? "Mais projetos de infraestrutura cloud, automação e engenharia de plataformas."
        : "More cloud infrastructure, automation, and platform engineering projects.",
    noIndex,
  });
}

export function PortfolioPage({
  locale,
  page,
}: {
  locale: SiteLocale;
  page: string;
}) {
  const pageNumber = parsePageNumber(page);
  if (!isPortfolioEnabled(getSiteConfig()) || pageNumber === null) notFound();

  return <ProjectIndex locale={locale} page={pageNumber} />;
}
