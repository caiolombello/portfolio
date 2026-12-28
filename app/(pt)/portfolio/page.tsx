import {
  PortfolioPage,
  getPortfolioMetadata,
} from "@/components/site/pages/portfolio-page";

export function generateMetadata() {
  return getPortfolioMetadata("pt", "1");
}

export default function Page() {
  return <PortfolioPage locale="pt" page="1" />;
}
