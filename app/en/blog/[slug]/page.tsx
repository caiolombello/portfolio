import type { Metadata } from "next";
import {
  BlogPostPage,
  getBlogPostSlugs,
  getBlogPostMetadata,
} from "@/components/site/pages/blog-post-page";

interface PageProps {
  params: Promise<{ slug: string }>;
}

export async function generateStaticParams() {
  return (await getBlogPostSlugs("en")).map((slug) => ({ slug }));
}

export async function generateMetadata({
  params,
}: PageProps): Promise<Metadata> {
  return getBlogPostMetadata({ slug: (await params).slug, locale: "en" });
}

/** Served at /blog/<slug>.en through a rewrite in next.config.mjs. */
export default async function Page({ params }: PageProps) {
  return <BlogPostPage slug={(await params).slug} locale="en" />;
}
