import { z } from "zod";
import {
  EducationSchema,
  ExperienceSchema,
  ProfileSchema,
  SkillSchema,
} from "../validation";
import type { Skill } from "../../types";
import { formatResumePeriod } from "./period";

export const resumeLocales = ["pt", "en"] as const;

export type ResumeLocale = (typeof resumeLocales)[number];

const ResumeCredentialSchema = z.object({
  name: z.string().min(1),
  issuer: z.string().min(1),
  issuedAt: z.string().optional(),
  expiresAt: z.string().optional(),
  url: z.string().url().optional(),
});

const ResumeProjectSchema = z.object({
  title_pt: z.string(),
  title_en: z.string(),
  shortDescription_pt: z.string(),
  shortDescription_en: z.string(),
  githubUrl: z.string().url().optional(),
  featured: z.boolean().default(false),
  order: z.number().default(99),
  updatedAt: z.string().optional(),
});

const ResumeSourceSchema = z.object({
  profile: ProfileSchema,
  experiences: z.array(ExperienceSchema),
  education: z.array(EducationSchema),
  skills: z.array(SkillSchema),
  certifications: z.array(ResumeCredentialSchema).default([]),
  trainingBadges: z.array(ResumeCredentialSchema).default([]),
  projects: z.array(ResumeProjectSchema).default([]),
});

export type ResumeSource = z.input<typeof ResumeSourceSchema>;

export interface ResumePersonalInfo {
  name: string;
  title: string;
  location: string;
  email: string;
  phone: string;
  linkedin: string;
  github: string;
}

export interface ResumeExperience {
  company: string;
  logo?: string;
  companyUrl?: string;
  title: string;
  period: string;
  responsibilities: string[];
}

export interface ResumeEducation {
  institution: string;
  logo?: string;
  institutionUrl?: string;
  degree: string;
  period: string;
  description?: string;
}

export interface ResumeProject {
  title: string;
  url: string;
  description: string;
}

export interface ResumeSkillGroup {
  category: string;
  items: string[];
}

export type ResumeCredential = z.infer<typeof ResumeCredentialSchema>;

export interface ResumeLanguage {
  name: string;
  level: string;
}

export interface ResumeModel {
  locale: ResumeLocale;
  personalInfo: ResumePersonalInfo;
  summary: string;
  experiences: ResumeExperience[];
  education: ResumeEducation[];
  skills: Skill[];
  skillGroups: ResumeSkillGroup[];
  certifications: ResumeCredential[];
  trainingBadges: ResumeCredential[];
  languages: ResumeLanguage[];
  /** Featured open-source projects */
  projects: ResumeProject[];
  /** Latest content date, so an unchanged resume generates the same PDF */
  updatedAt?: string;
  labels: {
    about: string;
    experience: string;
    education: string;
    skills: string;
    certifications: string;
    trainingBadges: string;
    languages: string;
    projects: string;
  };
}

export type ResumeModels = Record<ResumeLocale, ResumeModel>;

const labels: Record<ResumeLocale, ResumeModel["labels"]> = {
  pt: {
    about: "Sobre",
    experience: "Experiência Profissional",
    education: "Educação",
    skills: "Habilidades",
    certifications: "Certificações",
    trainingBadges: "Cursos e badges",
    languages: "Idiomas",
    projects: "Projetos open source",
  },
  en: {
    about: "About",
    experience: "Professional Experience",
    education: "Education",
    skills: "Skills",
    certifications: "Certifications",
    trainingBadges: "Training badges",
    languages: "Languages",
    projects: "Open-source projects",
  },
};

const englishCategoryLabels: Record<string, string> = {
  Linguagens: "Languages",
  "Cloud/Infra": "Cloud/Infra",
  "CI/CD": "CI/CD",
  Observabilidade: "Observability",
  Containerização: "Containerization",
  Segurança: "Security",
  Automação: "Automation",
  Frontend: "Frontend",
  Backend: "Backend",
  "Banco de Dados": "Databases",
  Ferramentas: "Tools",
  Outros: "Others",
  "Cloud e infraestrutura": "Cloud and infrastructure",
  "Containers e IaC": "Containers and IaC",
  "Entrega e plataformas": "Delivery and platforms",
};

function timestamp(value?: string): number {
  if (!value) return 0;
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? 0 : parsed;
}

function buildSkillGroups(
  skills: Skill[],
  locale: ResumeLocale,
): ResumeSkillGroup[] {
  const groups = new Map<string, string[]>();

  for (const skill of skills) {
    const category =
      locale === "en"
        ? englishCategoryLabels[skill.category] || skill.category
        : skill.category;
    const items = groups.get(category) || [];
    items.push(locale === "en" ? skill.name_en || skill.name : skill.name);
    groups.set(category, items);
  }

  return Array.from(groups, ([category, items]) => ({ category, items }));
}

export function buildResumeModels(input: unknown): ResumeModels {
  const source = ResumeSourceSchema.parse(input);
  const experiences = [...source.experiences].sort(
    (a, b) => timestamp(b.startDate) - timestamp(a.startDate),
  );
  const education = [...source.education].sort(
    (a, b) => timestamp(b.endDate) - timestamp(a.endDate),
  );

  const projects = source.projects
    .filter((project) => project.featured && project.githubUrl)
    .sort((a, b) => a.order - b.order);
  const updatedAt = source.projects
    .map((project) => project.updatedAt ?? "")
    .sort()
    .at(-1);

  return Object.fromEntries(
    resumeLocales.map((locale) => {
      const profile = source.profile[locale];
      const model: ResumeModel = {
        locale,
        personalInfo: {
          name: profile.name,
          title: profile.title,
          location: profile.location || "",
          email: source.profile.email,
          phone: source.profile.phone || "",
          linkedin: source.profile.socialLinks?.linkedin || "",
          github: source.profile.socialLinks?.github || "",
        },
        summary: profile.about,
        experiences: experiences.map((experience) => ({
          company: experience.company,
          logo: experience.logo,
          companyUrl: experience.companyUrl,
          title: locale === "pt" ? experience.title_pt : experience.title_en,
          period: formatResumePeriod(
            experience.startDate,
            experience.endDate,
            experience.period,
            locale,
          ),
          responsibilities: (locale === "pt"
            ? experience.responsibilities_pt
            : experience.responsibilities_en
          ).map(({ item }) => item),
        })),
        education: education.map((item) => ({
          institution: item.institution,
          logo: item.logo,
          institutionUrl: item.institutionUrl,
          degree: locale === "pt" ? item.degree_pt : item.degree_en,
          period: formatResumePeriod(
            item.startDate,
            item.endDate,
            item.period,
            locale,
          ),
          description:
            locale === "pt" ? item.description_pt : item.description_en,
        })),
        skills: source.skills,
        skillGroups: buildSkillGroups(source.skills, locale),
        certifications: source.certifications,
        trainingBadges: source.trainingBadges,
        languages: (source.profile.languages || []).map((language) => ({
          name: locale === "pt" ? language.name_pt : language.name_en,
          level: locale === "pt" ? language.level_pt : language.level_en,
        })),
        projects: projects.map((project) => ({
          title: locale === "pt" ? project.title_pt : project.title_en,
          url: project.githubUrl as string,
          description:
            locale === "pt"
              ? project.shortDescription_pt
              : project.shortDescription_en,
        })),
        updatedAt: updatedAt || undefined,
        labels: labels[locale],
      };

      return [locale, model];
    }),
  ) as ResumeModels;
}
