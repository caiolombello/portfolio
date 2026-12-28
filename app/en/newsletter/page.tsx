import {
  NewsletterPage,
  getNewsletterMetadata,
} from "@/components/site/pages/newsletter-page";

export function generateMetadata() {
  return getNewsletterMetadata("en");
}

export default function Page() {
  return <NewsletterPage locale="en" />;
}
