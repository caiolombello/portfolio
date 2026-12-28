import {
  ResumePage,
  getResumeMetadata,
} from "@/components/site/pages/resume-page";

export function generateMetadata() {
  return getResumeMetadata("en");
}

export default function Page() {
  return <ResumePage locale="en" />;
}
