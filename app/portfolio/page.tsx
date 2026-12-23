import { notFound } from "next/navigation";
import type { Metadata } from "next";
import {
  ProjectIndex,
  type ProjectIndexSearchParams,
} from "@/components/site/project-index";
import { getSiteConfig } from "@/lib/config-server";
import { getCurrentRequestLocale } from "@/lib/request-locale-server";
import { isPortfolioEnabled } from "@/lib/site-features";
import { generatePageMetadata } from "@/lib/site-metadata";

export async function generateMetadata(): Promise<Metadata> {
  const enabled = isPortfolioEnabled(getSiteConfig());
  const locale = await getCurrentRequestLocale();
  return generatePageMetadata({
    path: "/portfolio",
    locale,
    title: locale === "pt" ? "Projetos" : "Projects",
    description:
      locale === "pt"
        ? "Navegador, ferramentas para AWS e agentes de IA, aplicativos para o desktop Linux e apps web que construo e mantenho."
        : "A browser, AWS and AI-agent tools, Linux desktop apps and web apps I build and maintain.",
    noIndex: !enabled,
  });
}

interface PortfolioPageProps {
  searchParams: Promise<ProjectIndexSearchParams>;
}

export default async function PortfolioPage({
  searchParams,
}: PortfolioPageProps) {
  if (!isPortfolioEnabled(getSiteConfig())) notFound();

  return <ProjectIndex searchParams={await searchParams} page={1} />;
}
