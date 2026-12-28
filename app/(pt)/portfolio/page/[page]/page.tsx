import type { Metadata } from "next";
import {
  PortfolioPage,
  getPortfolioMetadata,
  getPortfolioPageNumbers,
} from "@/components/site/pages/portfolio-page";

interface PageProps {
  params: Promise<{ page: string }>;
}

export async function generateStaticParams() {
  return (await getPortfolioPageNumbers("pt")).map((page) => ({ page }));
}

export async function generateMetadata({
  params,
}: PageProps): Promise<Metadata> {
  return getPortfolioMetadata("pt", (await params).page);
}

export default async function Page({ params }: PageProps) {
  return <PortfolioPage locale="pt" page={(await params).page} />;
}
