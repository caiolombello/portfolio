import { BlogPage, getBlogMetadata } from "@/components/site/pages/blog-page";

export function generateMetadata() {
  return getBlogMetadata("en", "1");
}

export default function Page() {
  return <BlogPage locale="en" page="1" />;
}
