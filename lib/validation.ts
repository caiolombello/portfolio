import { z } from "zod";

// Profile Schemas
export const ProfileLocaleSchema = z.object({
  name: z.string(),
  title: z.string(),
  role: z.string().optional(),
  headline: z.array(z.string()).optional(),
  intro: z.string().optional(),
  focus: z
    .array(
      z.object({
        icon: z.string(),
        title: z.string(),
        description: z.string(),
      }),
    )
    .optional(),
  location: z.string().optional(),
  birthDate: z.string().optional(),
  about: z.string(),
});

export const SocialLinksSchema = z.object({
  linkedin: z.string().url().optional(),
  github: z.string().url().optional(),
  twitter: z.string().url().optional(),
  website: z.string().url().optional(),
  whatsapp: z.string().url().optional(),
});

export const ProfileSchema = z.object({
  pt: ProfileLocaleSchema,
  en: ProfileLocaleSchema,
  email: z.string().email(),
  phone: z.string().optional(),
  avatar: z.string().optional(),
  socialLinks: SocialLinksSchema.optional(),
  languages: z
    .array(
      z.object({
        name_pt: z.string(),
        name_en: z.string(),
        level_pt: z.string(),
        level_en: z.string(),
      }),
    )
    .optional(),
});

// Skills Schemas
export const SkillCategorySchema = z.enum([
  "Linguagens",
  "Cloud/Infra",
  "CI/CD",
  "Observabilidade",
  "Containerização",
  "Segurança",
  "Automação",
  "Frontend",
  "Backend",
  "Banco de Dados",
  "Ferramentas",
  "Outros",
  "Cloud e infraestrutura",
  "Containers e IaC",
  "Entrega e plataformas",
]);

export const SkillLevelSchema = z.enum([
  "Avançado",
  "Experiente",
  "Proficiente",
  "Familiarizado",
  "Iniciante",
]);

export const SkillSchema = z.object({
  name: z.string(),
  name_en: z.string().optional(),
  category: SkillCategorySchema,
  level: SkillLevelSchema.optional(),
});

export const SkillsDataSchema = z.object({
  skills_list: z.array(SkillSchema),
});

// Experience Schemas
export const ResponsibilityItemSchema = z.object({
  item: z.string(),
});

export const ExperienceSchema = z.object({
  company: z.string(),
  logo: z.string().url().optional(),
  companyUrl: z.string().url().optional(),
  title_pt: z.string(),
  title_en: z.string(),
  title_es: z.string().optional(),
  period: z.string(),
  summary_pt: z.string().optional(),
  summary_en: z.string().optional(),
  responsibilities_pt: z.array(ResponsibilityItemSchema),
  responsibilities_en: z.array(ResponsibilityItemSchema),
  responsibilities_es: z.array(ResponsibilityItemSchema).optional(),
  startDate: z.string().optional(),
  endDate: z.string().optional(),
});

// Education Schema
export const EducationSchema = z.object({
  institution: z.string(),
  logo: z.string().url().optional(),
  institutionUrl: z.string().url().optional(),
  degree_pt: z.string(),
  degree_en: z.string(),
  period: z.string(),
  description_pt: z.string().optional(),
  description_en: z.string().optional(),
  startDate: z.string().optional(),
  endDate: z.string().optional(),
});

// Certification Schema
export const CertificationSchema = z.object({
  name: z.string(),
  issuer: z.string(),
  date: z.string(),
  description: z.string().optional(),
  url: z.string().url().optional(),
});

// Project Schemas
export const TechnologySchema = z.object({
  tech: z.string(),
});

export const ProjectCaseStudySchema = z.object({
  role_pt: z.string().optional(),
  role_en: z.string().optional(),
  challenge_pt: z.string().optional(),
  challenge_en: z.string().optional(),
  approach_pt: z.string().optional(),
  approach_en: z.string().optional(),
  outcomes_pt: z.array(z.string()).optional(),
  outcomes_en: z.array(z.string()).optional(),
});

const ProjectLiveUrlSchema = z
  .union([z.string().url(), z.string().regex(/^\/(?!\/)[^\s\\]*$/)])
  .optional();

export const ProjectSchema = z.object({
  id: z.string(),
  title_pt: z.string(),
  title_en: z.string(),
  shortDescription_pt: z.string(),
  shortDescription_en: z.string(),
  description_pt: z.string(),
  description_en: z.string(),
  tagline_pt: z.string().optional(),
  tagline_en: z.string().optional(),
  highlights_pt: z.array(z.string()).optional(),
  highlights_en: z.array(z.string()).optional(),
  status: z.string().optional(),
  year: z.number().optional(),
  license: z.string().optional(),
  order: z.number().optional(),
  imageUrl: z.string().optional(),
  imageUrl_pt: z.string().optional(),
  imageUrl_en: z.string().optional(),
  imageFramed: z.boolean().optional(),
  category: z.string().optional(),
  technologies: z.array(TechnologySchema).optional(),
  githubUrl: z.string().url().optional(),
  liveUrl: ProjectLiveUrlSchema,
  liveUrl_pt: ProjectLiveUrlSchema,
  liveUrl_en: ProjectLiveUrlSchema,
  abuseIpdbUserId: z.string().regex(/^\d+$/).optional(),
  relatedProject: z.string().optional(),
  featured: z.boolean().optional(),
  createdAt: z.string().optional(),
  updatedAt: z.string().optional(),
  caseStudy: ProjectCaseStudySchema.optional(),
});

// Blog Post Schemas
export const AuthorSchema = z.object({
  name: z.string(),
  avatar: z.string().optional(),
});

export const PostSchema = z.object({
  slug_pt: z.string(),
  slug_en: z.string(),
  title_pt: z.string(),
  title_en: z.string(),
  title_es: z.string().optional(),
  summary_pt: z.string(),
  summary_en: z.string(),
  summary_es: z.string().optional(),
  publicationDate: z.string(),
  coverImage: z.string().optional(),
  category: z.string().optional(),
  tags: z.array(z.string()).optional(),
  author: AuthorSchema.optional(),
  body_pt: z.string(),
  body_en: z.string(),
  body_es: z.string().optional(),
  published: z.boolean().optional(),
});
