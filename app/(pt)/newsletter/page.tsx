import {
  NewsletterPage,
  getNewsletterMetadata,
} from "@/components/site/pages/newsletter-page";

export function generateMetadata() {
  return getNewsletterMetadata("pt");
}

export default function Page() {
  return <NewsletterPage locale="pt" />;
}
