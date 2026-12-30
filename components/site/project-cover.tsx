import Image from "next/image";
import type { ProjectView } from "@/lib/site-data";
import { cn } from "@/lib/utils";

export interface CoverTheme {
  bg: string;
  panel: string;
  accent: string;
  text: string;
}

function theme(
  bg: string,
  panel: string,
  accent: string,
  text: string,
): CoverTheme {
  return { bg, panel, accent, text };
}

/** Palettes follow each project's own identity where it has one. */
const PROJECT_THEMES: Record<string, CoverTheme> = {
  falatrace: theme("#0b1716", "#11221f", "#57d5b0", "#f4f1e9"),
  nulavio: theme("#0b1623", "#12253a", "#5fd4b1", "#eaf3f8"),
  "lombello-foundation": theme("#15211c", "#1e2d26", "#f2b431", "#f3f6f2"),
  "lombello-site": theme("#15211c", "#1e2d26", "#f2b431", "#f3f6f2"),
  bornage: theme("#17221d", "#1f2e27", "#ff6a4d", "#f3f6f1"),
  quotalantern: theme("#0d2030", "#12293c", "#86d8ec", "#e7eef5"),
  "orla-desktop": theme("#111827", "#1b2a3a", "#69d7c2", "#edf1f9"),
  delexpress: theme("#0f1f26", "#17303a", "#f0956f", "#f6f1e7"),
  "attack-reporting": theme("#0d100e", "#151a17", "#fb8a3a", "#eef2ee"),
  honeypot: theme("#12100a", "#1c1910", "#f4cf5a", "#f6f1e2"),
  "radar-de-producao": theme("#140d09", "#1d130e", "#fb923c", "#fdebdd"),
  skills: theme("#0d1117", "#161d26", "#ff8a4c", "#c9dbe0"),
  perigauge: theme("#0e1124", "#151a33", "#a9b4ff", "#f2f4ff"),
  inodune: theme("#111b1c", "#1a2829", "#54d1ac", "#edf5f2"),
  vozena: theme("#0f1820", "#16232d", "#3fe0c5", "#eaf6f4"),
  enquadra: theme("#0d2731", "#12333f", "#2fd9cd", "#eaf7f7"),
  "btusb-early-acl-fix": theme("#0b1220", "#0f1a2e", "#60a5fa", "#dbe7ff"),
  dotfiles: theme("#0b0e09", "#11150e", "#a3e635", "#e2f0cf"),
  "portfolio-website": theme("#0b0b0c", "#121215", "#faaf2e", "#f5f3ee"),
};

const FALLBACK_THEME = PROJECT_THEMES["portfolio-website"];

export function projectTheme(id: string): CoverTheme {
  return PROJECT_THEMES[id] ?? FALLBACK_THEME;
}

interface ProjectCoverProps {
  project: Pick<ProjectView, "id" | "title" | "imageUrl" | "imageFramed">;
  /** Empty when the project title is already next to the image. */
  alt?: string;
  sizes: string;
  /** The image is in the first viewport. */
  priority?: boolean;
  className?: string;
}

/**
 * Project image (16:10 file in public/images/projects). App screenshots set
 * `imageFramed` and sit on the project's palette, running off the bottom edge;
 * finished artwork fills the whole area. Fills its positioned parent.
 */
export function ProjectCover({
  project,
  alt = "",
  sizes,
  priority,
  className,
}: ProjectCoverProps) {
  const { bg, accent, text } = projectTheme(project.id);

  return (
    <div
      className="absolute inset-0 overflow-hidden"
      style={{
        backgroundColor: bg,
        backgroundImage: `radial-gradient(90% 80% at 50% 0%, ${accent}40, transparent)`,
      }}
    >
      {project.imageUrl ? (
        <div
          className={cn(
            "absolute",
            project.imageFramed
              ? "inset-x-[5%] top-[10%] aspect-[16/10] min-h-[90%] overflow-hidden rounded-t-xl shadow-[0_24px_60px_-12px_rgba(0,0,0,0.65)] ring-1 ring-white/15"
              : "inset-0",
            className,
          )}
        >
          <Image
            src={project.imageUrl}
            alt={alt}
            fill
            sizes={sizes}
            preload={priority}
            className={cn(
              "object-cover",
              project.imageFramed && "object-left-top",
            )}
          />
        </div>
      ) : (
        <p
          aria-hidden="true"
          className="absolute inset-0 grid place-items-center px-8 text-center text-3xl font-semibold tracking-tight"
          style={{ color: text }}
        >
          {project.title}
        </p>
      )}
    </div>
  );
}
