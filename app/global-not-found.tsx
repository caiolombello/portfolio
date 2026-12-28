import type { Metadata } from "next";
import { NotFoundPage } from "@/components/site/pages/not-found-page";
import { SiteDocument } from "@/components/site/site-document";
import { generateSiteMetadata } from "@/lib/site-metadata";

export { viewport } from "@/components/site/site-document";

export function generateMetadata(): Promise<Metadata> {
  return generateSiteMetadata("pt");
}

/** Static 404 for URLs that match no route. /en/* has its own catch-all. */
export default function GlobalNotFound() {
  return (
    <SiteDocument locale="pt">
      <NotFoundPage locale="pt" />
    </SiteDocument>
  );
}
