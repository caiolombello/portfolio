import {
  ContactPage,
  getContactMetadata,
} from "@/components/site/pages/contact-page";

export function generateMetadata() {
  return getContactMetadata("pt");
}

export default function Page() {
  return <ContactPage locale="pt" />;
}
