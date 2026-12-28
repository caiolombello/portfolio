import {
  ResumePage,
  getResumeMetadata,
} from "@/components/site/pages/resume-page";

export function generateMetadata() {
  return getResumeMetadata("pt");
}

export default function Page() {
  return <ResumePage locale="pt" />;
}
