import type { Metadata } from "next";
import {
  BlogPage,
  getBlogMetadata,
  getBlogPageNumbers,
} from "@/components/site/pages/blog-page";

interface PageProps {
  params: Promise<{ page: string }>;
}

export async function generateStaticParams() {
  return (await getBlogPageNumbers("pt")).map((page) => ({ page }));
}

export async function generateMetadata({
  params,
}: PageProps): Promise<Metadata> {
  return getBlogMetadata("pt", (await params).page);
}

export default async function Page({ params }: PageProps) {
  return <BlogPage locale="pt" page={(await params).page} />;
}
