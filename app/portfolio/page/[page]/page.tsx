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

interface PortfolioPageProps {
  params: Promise<{ page: string }>;
  searchParams: Promise<ProjectIndexSearchParams>;
}

export async function generateMetadata({
  params,
}: PortfolioPageProps): Promise<Metadata> {
  const { page } = await params;
  const enabled = isPortfolioEnabled(getSiteConfig());
  const locale = await getCurrentRequestLocale();
  return generatePageMetadata({
    path: `/portfolio/page/${page}`,
    locale,
    title:
      locale === "pt" ? `Projetos · Página ${page}` : `Projects · Page ${page}`,
    description:
      locale === "pt"
        ? "Mais projetos de infraestrutura cloud, automação e engenharia de plataformas."
        : "More cloud infrastructure, automation, and platform engineering projects.",
    noIndex: !enabled,
  });
}

export default async function PortfolioPaginationPage({
  params,
  searchParams,
}: PortfolioPageProps) {
  if (!isPortfolioEnabled(getSiteConfig())) notFound();

  const { page } = await params;
  // The first page lives at /portfolio
  if (!/^\d+$/.test(page) || Number(page) < 2) notFound();

  return <ProjectIndex searchParams={await searchParams} page={Number(page)} />;
}
