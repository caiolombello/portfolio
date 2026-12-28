import {
  PortfolioPage,
  getPortfolioMetadata,
} from "@/components/site/pages/portfolio-page";

export function generateMetadata() {
  return getPortfolioMetadata("en", "1");
}

export default function Page() {
  return <PortfolioPage locale="en" page="1" />;
}
