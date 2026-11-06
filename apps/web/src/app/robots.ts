import type { MetadataRoute } from "next";
import { env } from "@/lib/env";

export default function robots(): MetadataRoute.Robots {
  const baseUrl = env().APP_URL;

  return {
    rules: [
      {
        userAgent: "*",
        allow: ["/", "/pricing", "/contact", "/terms", "/privacy", "/login", "/signup"],
        disallow: ["/api/", "/admin/", "/faculty/", "/student/", "/hod/", "/onboarding/", "/platform/"],
      },
    ],
    sitemap: `${baseUrl}/sitemap.xml`,
  };
}
