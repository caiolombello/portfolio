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
  return (await getBlogPageNumbers("en")).map((page) => ({ page }));
}

export async function generateMetadata({
  params,
}: PageProps): Promise<Metadata> {
  return getBlogMetadata("en", (await params).page);
}

export default async function Page({ params }: PageProps) {
  return <BlogPage locale="en" page={(await params).page} />;
}
