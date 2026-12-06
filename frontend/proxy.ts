import { NextResponse, type NextRequest } from "next/server";
import { apiUrl } from "@/config/api";

const LOGIN_PATH = "/api/v1/auth/login";

// Must match backend/src/middleware/loginRateLimit.ts.
const PROXY_SECRET_HEADER = "x-onto-proxy-secret";
const CLIENT_IP_HEADER = "x-onto-client-ip";

/**
 * Admin login goes through next.config.ts's /api/v1 rewrite, so the backend
 * sees Vercel's server IP — the same for every visitor — and its per-IP
 * login rate limit would lock the real admin out as soon as anyone else
 * burned the 10 attempts. Here we forward the visitor's real IP (Vercel sets
 * x-real-ip / x-forwarded-for itself and overwrites client-supplied values)
 * together with PROXY_SHARED_SECRET, which the backend checks before
 * trusting that IP. Server-only env var: never prefix it with NEXT_PUBLIC_.
 */
function forwardLoginClientIp(request: NextRequest) {
  const headers = new Headers(request.headers);
  // Never pass through client-supplied values for our own trust headers.
  headers.delete(PROXY_SECRET_HEADER);
  headers.delete(CLIENT_IP_HEADER);

  const secret = process.env.PROXY_SHARED_SECRET;
  const clientIp =
    request.headers.get("x-real-ip")?.trim() ||
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();

  if (secret && clientIp) {
    headers.set(PROXY_SECRET_HEADER, secret);
    headers.set(CLIENT_IP_HEADER, clientIp);
  }

  return NextResponse.next({ request: { headers } });
}

/**
 * /services/[slug] is a dynamic route rendered under the app-wide
 * app/loading.tsx, which wraps it in a Suspense boundary and forces
 * streaming. Next.js always ships streamed responses with a 200 status —
 * headers flush before notFound() can flip it to 404 — so an unknown slug
 * renders the branded not-found UI but reports HTTP 200 (a known upstream
 * limitation: vercel/next.js#76474, #93239; not fixable from app code
 * without removing loading.tsx site-wide).
 *
 * Checking existence here, before Next's render/streaming pipeline starts,
 * and rewriting unknown slugs to a path with no matching route lets Next's
 * already-correct unmatched-route handling (the statically prerendered
 * /_not-found page) produce a real 404 status with the same branded UI.
 */
async function checkServiceSlug(request: NextRequest) {
  const match = request.nextUrl.pathname.match(/^\/services\/([^/]+)$/);
  if (!match) return NextResponse.next();

  const slug = decodeURIComponent(match[1]);

  try {
    const res = await fetch(apiUrl(`/api/v1/services/${encodeURIComponent(slug)}`));
    if (res.status === 404) {
      return NextResponse.rewrite(new URL("/service-not-found", request.url));
    }
  } catch {
    // Backend unreachable — let the request through; the page's own fetch
    // will fail the same way it always has (getServiceBySlug throws).
  }

  return NextResponse.next();
}

export async function proxy(request: NextRequest) {
  if (request.nextUrl.pathname === LOGIN_PATH) return forwardLoginClientIp(request);
  return checkServiceSlug(request);
}

export const config = {
  matcher: ["/services/:slug", "/api/v1/auth/login"],
};
