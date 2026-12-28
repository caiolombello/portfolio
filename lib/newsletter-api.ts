// Kept apart from ./newsletter so client components can build endpoints
// without shipping zod, whose JIT probe calls `new Function` and trips the CSP.
const DEFAULT_NEWSLETTER_API_URL =
  "https://ryvtguwxbf.execute-api.us-east-1.amazonaws.com";

export function getNewsletterApiUrl(): string {
  const configuredUrl =
    process.env.RADAR_API_URL ??
    process.env.NEXT_PUBLIC_RADAR_API_URL ??
    DEFAULT_NEWSLETTER_API_URL;
  const parsed = new URL(configuredUrl);
  if (
    parsed.protocol !== "https:" ||
    parsed.username ||
    parsed.password ||
    parsed.search ||
    parsed.hash
  ) {
    throw new Error("RADAR API URL must be a credential-free HTTPS URL");
  }
  return parsed.toString().replace(/\/$/, "");
}

export function buildNewsletterApiEndpoint(
  baseUrl: string,
  path: string,
): string {
  if (!path.startsWith("/") || path.startsWith("//")) {
    throw new Error("Newsletter API path must be absolute");
  }
  return `${baseUrl.replace(/\/$/, "")}${path}`;
}
