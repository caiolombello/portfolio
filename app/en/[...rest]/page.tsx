import { notFound } from "next/navigation";

/** Unknown URLs reach the not-found page of this language. */
export default function UnknownPage() {
  notFound();
}
