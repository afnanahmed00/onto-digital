import type { MetadataRoute } from "next";
import { SITE } from "@/config/site";
import { getServices } from "@/services/services";

const routes = [
  "/",
  "/about",
  "/services",
  "/projects",
  "/contact",
  "/privacy-policy",
  "/terms-and-conditions",
];

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const staticEntries: MetadataRoute.Sitemap = routes.map((route) => ({
    url: `${SITE.website}${route}`,
  }));

  // The backend (Render) may be asleep or unreachable — at build time on
  // Vercel, or when the sitemap revalidates. That must never fail the build
  // or 500 the sitemap: fall back to the static routes, and the service
  // pages are picked up again on the next successful revalidation (every
  // 60 s, inherited from getServices()' fetch — no redeploy needed).
  let serviceEntries: MetadataRoute.Sitemap = [];
  try {
    const services = await getServices();
    serviceEntries = services.map((service) => ({
      url: `${SITE.website}/services/${service.slug}`,
    }));
  } catch (error) {
    console.error("sitemap: could not load services, serving static routes only.", error);
  }

  return [...staticEntries, ...serviceEntries];
}
