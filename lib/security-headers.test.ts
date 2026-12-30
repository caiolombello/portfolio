import { describe, expect, it } from "vitest";
import { getNewsletterApiUrl } from "./newsletter-api";
import { SECURITY_HEADERS } from "./security-headers.mjs";

const headers = Object.fromEntries(
  SECURITY_HEADERS.map(({ key, value }) => [key, value]),
);

describe("security headers", () => {
  it("does not grant cross-origin access globally", () => {
    expect(headers["Access-Control-Allow-Origin"]).toBeUndefined();
    expect(headers["Access-Control-Allow-Methods"]).toBeUndefined();
  });

  it("enforces a CSP for the site's explicit integrations", () => {
    const csp = headers["Content-Security-Policy"];

    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("https://challenges.cloudflare.com");
    expect(csp).toContain("https://formspree.io");
    expect(csp).toContain("https://giscus.app");
    expect(csp).toMatch(/img-src [^;]*https:\/\/www\.abuseipdb\.com/);
    expect(csp).toContain("https://*.vercel-insights.com");
    expect(csp).toContain("https://static.cloudflareinsights.com");
    expect(csp).toContain(new URL(getNewsletterApiUrl()).origin);
    expect(csp).not.toContain("'unsafe-eval'");
  });

  it("disables browser capabilities the portfolio does not use", () => {
    expect(headers["Permissions-Policy"]).toContain("camera=()");
    expect(headers["Permissions-Policy"]).toContain("microphone=()");
    expect(headers["Permissions-Policy"]).toContain("geolocation=()");
  });
});
