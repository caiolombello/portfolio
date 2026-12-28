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
  return (await getPortfolioPageNumbers("en")).map((page) => ({ page }));
}

export async function generateMetadata({
  params,
}: PageProps): Promise<Metadata> {
  return getPortfolioMetadata("en", (await params).page);
}

export default async function Page({ params }: PageProps) {
  return <PortfolioPage locale="en" page={(await params).page} />;
}
