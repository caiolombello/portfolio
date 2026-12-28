import type { Metadata } from "next";
import type { ReactNode } from "react";
import { SiteDocument } from "@/components/site/site-document";
import { generateSiteMetadata } from "@/lib/site-metadata";

export { viewport } from "@/components/site/site-document";

// Pages are static. Career lengths and the footer year depend on today's date.
export const revalidate = 86400;

export function generateMetadata(): Promise<Metadata> {
  return generateSiteMetadata("pt");
}

/** Root layout of the Portuguese pages; the URL decides the language. */
export default function RootLayout({ children }: { children: ReactNode }) {
  return <SiteDocument locale="pt">{children}</SiteDocument>;
}
