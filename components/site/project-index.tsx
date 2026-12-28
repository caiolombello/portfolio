import { notFound } from "next/navigation";
import { ContactCta } from "@/components/site/contact-cta";
import { ProjectBrowser } from "@/components/site/project-browser";
import { ProjectCard } from "@/components/site/project-card";
import { SectionHeader } from "@/components/site/section-header";
import { fill, getCopy } from "@/lib/locale/copy";
import { countPages } from "@/lib/pagination";
import { PROJECTS_PER_PAGE } from "@/lib/project-filters";
import type { SiteLocale } from "@/lib/request-locale";
import { getPerson, getProjects } from "@/lib/site-data";

interface ProjectIndexProps {
  locale: SiteLocale;
  page: number;
}

/** Project list with filters, shared by the first page and /portfolio/page/N. */
export async function ProjectIndex({ locale, page }: ProjectIndexProps) {
  const copy = getCopy(locale);
  const [projects, person] = await Promise.all([
    getProjects(locale),
    getPerson(locale),
  ]);
  if (page > countPages(projects.length, PROJECTS_PER_PAGE)) notFound();
  const firstOnPage = (page - 1) * PROJECTS_PER_PAGE;

  return (
    <>
      <ProjectBrowser
        locale={locale}
        page={page}
        projects={projects.map((project, index) => ({
          id: project.id,
          category: project.category,
          technologies: project.technologies,
          searchText: `${project.title} ${project.tagline} ${project.summary} ${project.technologies.join(" ")}`,
          card: (
            <ProjectCard
              project={project}
              headingLevel="h2"
              priority={index >= firstOnPage && index < firstOnPage + 3}
            />
          ),
        }))}
      >
        <SectionHeader
          as="h1"
          eyebrow={fill(copy.projects.count, { count: projects.length })}
          title={copy.projects.title}
          description={copy.projects.description}
        />
      </ProjectBrowser>
      <ContactCta locale={locale} person={person} />
    </>
  );
}
