import { BlogPage, getBlogMetadata } from "@/components/site/pages/blog-page";

export function generateMetadata() {
  return getBlogMetadata("pt", "1");
}

export default function Page() {
  return <BlogPage locale="pt" page="1" />;
}
