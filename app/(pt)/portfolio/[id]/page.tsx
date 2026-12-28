import type { Metadata } from "next";
import {
  ProjectPage,
  getProjectIds,
  getProjectMetadata,
} from "@/components/site/pages/project-page";

interface PageProps {
  params: Promise<{ id: string }>;
}

export async function generateStaticParams() {
  return (await getProjectIds()).map((id) => ({ id }));
}

export async function generateMetadata({
  params,
}: PageProps): Promise<Metadata> {
  return getProjectMetadata({ id: (await params).id, locale: "pt" });
}

export default async function Page({ params }: PageProps) {
  return <ProjectPage id={(await params).id} locale="pt" />;
}
