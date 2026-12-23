import { NextResponse } from "next/server";
import fs from "fs/promises";
import path from "path";
import matter from "gray-matter";

interface SiteConfig {
  site: {
    name: string;
    title: string;
    shortName: string;
    description: string;
    url: string;
    author: string;
    email: string;
    location: string;
  };
  social: {
    github: string;
    linkedin: string;
    twitter: string;
    website: string;
  };
  features?: {
    portfolio?: boolean;
  };
}

interface Project {
  id: string;
  title: string;
  description: string;
  shortDescription?: string;
  order: number;
}

interface Post {
  slug: string;
  title: string;
  description: string;
}

interface Skill {
  name: string;
  name_en?: string;
}

// Função para carregar configuração do site
async function loadSiteConfig(): Promise<SiteConfig> {
  try {
    const configPath = path.join(process.cwd(), "config/site.json");
    const configData = await fs.readFile(configPath, "utf-8");
    return JSON.parse(configData);
  } catch (error) {
    // Fallback para configurações padrão
    console.warn("Site config not found, using defaults");
    return {
      site: {
        name: "Portfolio Template",
        title: "Your Name - Professional Portfolio",
        shortName: "Your Name",
        description: "Professional portfolio and blog",
        url: "https://yoursite.com",
        author: "Your Name",
        email: "your.email@example.com",
        location: "Your Location",
      },
      social: {
        github: "https://github.com/yourusername",
        linkedin: "https://linkedin.com/in/yourprofile",
        twitter: "https://twitter.com/yourusername",
        website: "https://yoursite.com",
      },
    };
  }
}

// Função para carregar perfil
async function loadProfile() {
  try {
    const profilePath = path.join(
      process.cwd(),
      "content/profile/profile.json",
    );
    const profileData = await fs.readFile(profilePath, "utf-8");
    return JSON.parse(profileData);
  } catch (error) {
    return null;
  }
}

// Função para carregar projetos
async function loadProjects(): Promise<Project[]> {
  try {
    const projectsDir = path.join(process.cwd(), "content/projects");
    const files = await fs.readdir(projectsDir);
    const projects: Project[] = [];

    for (const file of files) {
      if (file.endsWith(".json")) {
        const projectPath = path.join(projectsDir, file);
        const projectData = await fs.readFile(projectPath, "utf-8");
        const project = JSON.parse(projectData);
        // Project files are localized (title_en/title_pt); this document is in English
        projects.push({
          id: project.id,
          title: project.title_en || project.title_pt || project.id,
          description: project.description_en || project.description_pt || "",
          shortDescription:
            project.shortDescription_en ||
            project.shortDescription_pt ||
            project.description_en ||
            "",
          order: project.order ?? 99,
        });
      }
    }

    return projects.sort((a, b) => a.order - b.order);
  } catch (error) {
    return [];
  }
}

// Função para carregar posts do blog
async function loadPosts(): Promise<Post[]> {
  try {
    const postsDir = path.join(process.cwd(), "content/posts");
    const files = await fs.readdir(postsDir);
    const posts: Post[] = [];

    for (const file of files) {
      if (file.endsWith(".md")) {
        const postPath = path.join(postsDir, file);
        const postContent = await fs.readFile(postPath, "utf-8");
        const { data } = matter(postContent);

        if (data.published !== false) {
          posts.push({
            slug: file.replace(".md", ""),
            title: data.title,
            description: data.description,
          });
        }
      }
    }

    return posts.sort((a, b) => a.title.localeCompare(b.title));
  } catch (error) {
    return [];
  }
}

// Função para carregar skills
async function loadSkills(): Promise<Skill[]> {
  try {
    const skillsPath = path.join(process.cwd(), "content/skills/skills.json");
    const skillsData = await fs.readFile(skillsPath, "utf-8");
    const { skills_list } = JSON.parse(skillsData);
    return skills_list || [];
  } catch (error) {
    return [];
  }
}

// Função para gerar o conteúdo do llms.txt dinamicamente
async function generateLlmsTxt() {
  try {
    // Carregar dados necessários
    const config = await loadSiteConfig();
    const profile = await loadProfile();
    const portfolioEnabled = config.features?.portfolio !== false;
    const projects = portfolioEnabled ? await loadProjects() : [];
    const posts = await loadPosts();
    const skills = await loadSkills();

    const baseUrl = config.site.url;
    const authorName = config.site.shortName;
    // Este documento é em inglês
    const authorTitle =
      profile?.en?.title || profile?.pt?.title || config.site.author;
    const authorAbout =
      profile?.en?.about || profile?.pt?.about || config.site.description;

    // Gerar o conteúdo do llms.txt
    const projectsSection = portfolioEnabled
      ? `## Projects

- [All projects](${baseUrl}/en/portfolio): Overview with filters by category and technology
${projects.map((project: Project) => `- [${project.title}](${baseUrl}/en/portfolio/${project.id}): ${project.shortDescription}`).join("\n")}

`
      : "";
    const content = `# ${authorName}

> ${authorTitle}. ${authorAbout}

Pages exist in Portuguese (default, no prefix) and English (under /en).

## Profile

- [Home](${baseUrl}/en): Profile, featured projects and career summary
- [Resume](${baseUrl}/en/resume): Experience, education, skills and certifications
- [Resume in Markdown](${baseUrl}/resume.md): Full resume as plain text, in English
- [Resume in Portuguese](${baseUrl}/curriculo.md): Full resume as plain text, in Portuguese
- [Contact](${baseUrl}/en/contact): WhatsApp, email and contact form

${projectsSection}## Blog

- [Blog](${baseUrl}/en/blog): Technical articles on AWS, Kubernetes, networking and observability
${posts.map((post: Post) => `- [${post.title}](${baseUrl}/blog/${post.slug}): ${post.description}`).join("\n")}

## Skills

${skills.map((skill: Skill) => skill.name_en || skill.name).join(", ")}

## Contact

- Email: ${config.site.email}
- Location: ${config.site.location}
- GitHub: ${config.social.github}
- LinkedIn: ${config.social.linkedin}
`;

    return content;
  } catch (error) {
    console.error("Error generating llms.txt:", error);
    return `# Professional Portfolio

> An error occurred while generating dynamic content. Please try again later.`;
  }
}

export async function GET() {
  const content = await generateLlmsTxt();

  return new NextResponse(content, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, max-age=3600, s-maxage=3600", // Cache por 1 hora
      "X-Content-Source": "dynamic", // Indica que é gerado dinamicamente
    },
  });
}
