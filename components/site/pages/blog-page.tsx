import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Rss } from "lucide-react";
import { BlogIndex } from "@/components/site/blog-index";
import { PostListItem } from "@/components/site/post-list";
import { SectionHeader } from "@/components/site/section-header";
import { getCopy } from "@/lib/locale/copy";
import {
  POSTS_PER_PAGE,
  countPages,
  extraPageNumbers,
  parsePageNumber,
} from "@/lib/pagination";
import type { SiteLocale } from "@/lib/request-locale";
import { getPosts } from "@/lib/site-data";
import { generatePageMetadata } from "@/lib/site-metadata";

export async function getBlogPageNumbers(
  locale: SiteLocale,
): Promise<string[]> {
  return extraPageNumbers((await getPosts(locale)).length, POSTS_PER_PAGE);
}

export function getBlogMetadata(
  locale: SiteLocale,
  page: string,
): Promise<Metadata> {
  if (page === "1") {
    return generatePageMetadata({
      path: "/blog",
      locale,
      title: locale === "pt" ? "Blog técnico" : "Technical blog",
      description:
        locale === "pt"
          ? "Artigos práticos sobre Kubernetes, observabilidade, automação, confiabilidade e operação de plataformas cloud."
          : "Practical articles about Kubernetes, observability, automation, reliability, and cloud platform operations.",
    });
  }
  if (parsePageNumber(page) === null) {
    return generatePageMetadata({
      path: `/blog/page/${page}`,
      locale,
      title: locale === "pt" ? "Página não encontrada" : "Page not found",
      description:
        locale === "pt"
          ? "Esta página do blog não existe."
          : "This blog page does not exist.",
      noIndex: true,
    });
  }
  return generatePageMetadata({
    path: `/blog/page/${page}`,
    locale,
    title: locale === "pt" ? `Blog · Página ${page}` : `Blog · Page ${page}`,
    description:
      locale === "pt"
        ? "Mais artigos técnicos sobre Kubernetes, cloud, automação e confiabilidade."
        : "More technical articles about Kubernetes, cloud, automation, and reliability.",
  });
}

export async function BlogPage({
  locale,
  page,
}: {
  locale: SiteLocale;
  page: string;
}) {
  const pageNumber = parsePageNumber(page);
  const copy = getCopy(locale);
  const posts = await getPosts(locale);
  if (
    pageNumber === null ||
    pageNumber > countPages(posts.length, POSTS_PER_PAGE)
  )
    notFound();

  return (
    <div className="relative isolate">
      <div
        aria-hidden="true"
        className="bg-grid mask-radial-top pointer-events-none absolute inset-x-0 top-0 -z-10 h-[30rem]"
      />

      <div className="container pb-8 pt-12 lg:pt-20">
        <SectionHeader
          as="h1"
          eyebrow={copy.blog.title}
          title={copy.sections.blog.title}
          description={copy.blog.description}
          action={
            <a
              href="/feed.xml"
              className="inline-flex items-center gap-2 rounded-full border border-border/80 bg-card/60 px-4 py-2 text-sm font-medium transition-colors hover:border-foreground/25"
            >
              <Rss className="h-4 w-4 text-brand" aria-hidden="true" />
              RSS
            </a>
          }
        />

        <BlogIndex
          locale={locale}
          page={pageNumber}
          posts={posts.map((post) => ({
            tags: post.tags,
            item: (
              <PostListItem
                key={post.slug}
                locale={locale}
                post={post}
                headingLevel="h2"
              />
            ),
          }))}
        />
      </div>
    </div>
  );
}
