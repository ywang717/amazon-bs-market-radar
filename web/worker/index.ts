/** Cloudflare Worker entry point for the vinext-starter template. */
import { handleImageOptimization, DEFAULT_DEVICE_SIZES, DEFAULT_IMAGE_SIZES } from "vinext/server/image-optimization";
import handler from "vinext/server/app-router-entry";


// Pre-rendered pages: the daily job renders the dashboard locally and stores the
// HTML in KV, so a page view costs a single KV read instead of a full React
// server render (which exceeds the Workers free plan's 10ms CPU budget).
const PREGEN_ROUTES = new Set(["/", "/market", "/products", "/brands", "/rankings", "/reports", "/analysis", "/insights", "/garden"]);
const KEEP_PARAMS = new Set(["category", "segment"]);

function pregenKey(url: URL, exact: boolean): string {
  if (!PREGEN_ROUTES.has(url.pathname)) return "";
  const params = new URLSearchParams();
  for (const [name, value] of url.searchParams) {
    if (exact || KEEP_PARAMS.has(name)) params.append(name, value);
  }
  const query = params.toString();
  return `page:${url.pathname}${query ? `?${query}` : ""}`;
}

async function servePregen(request: Request, env: Env): Promise<Response | null> {
  if (request.method !== "GET") return null;
  const store = (env as { PREGEN?: KVNamespace }).PREGEN;
  if (!store) return null;
  const url = new URL(request.url);
  if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/_next/")) return null;
  if (url.searchParams.has("_rsc") || (request.headers.get("rsc") ?? "") === "1") return null;
  if (!(request.headers.get("accept") ?? "").includes("text/html")) return null;

  const exactKey = pregenKey(url, true);
  if (!exactKey) return null;
  let html = await store.get(exactKey);
  if (!html) html = await store.get(pregenKey(url, false));
  if (!html) return null;
  return new Response(html, {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "public, max-age=60, stale-while-revalidate=300",
      "x-pregen": "1",
    },
  });
}

interface Env {
  ASSETS: Fetcher;
  DB: D1Database;
  REPORTS: R2Bucket;
  SYNC_SECRET?: string;
  PREGEN?: KVNamespace;
  IMAGES: {
    input(stream: ReadableStream): {
      transform(options: Record<string, unknown>): {
        output(options: { format: string; quality: number }): Promise<{ response(): Response }>;
      };
    };
  };
}

interface ExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
  passThroughOnException(): void;
}

function withSecurityHeaders(response: Response): Response {
  const headers = new Headers(response.headers);
  headers.set("strict-transport-security", "max-age=31536000");
  headers.set("x-content-type-options", "nosniff");
  headers.set("referrer-policy", "strict-origin-when-cross-origin");
  headers.set("permissions-policy", "camera=(), microphone=(), geolocation=()");
  headers.set("content-security-policy-report-only", "default-src 'self'; img-src 'self' data: https:; style-src 'self' 'unsafe-inline' https:; script-src 'self' 'unsafe-inline' 'unsafe-eval' https:; connect-src 'self' https:; font-src 'self' data: https:; frame-ancestors 'self'; base-uri 'self'; form-action 'self'");
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

// Image security config. SVG sources with .svg extension auto-skip the
// optimization endpoint on the client side (served directly, no proxy).
// To route SVGs through the optimizer (with security headers), set
// dangerouslyAllowSVG: true in next.config.js and uncomment below:
// const imageConfig: ImageConfig = { dangerouslyAllowSVG: true };

const worker = {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);

    const pregen = await servePregen(request, env);
    if (pregen) return withSecurityHeaders(pregen);

    if (url.pathname === "/_vinext/image") {
      const allowedWidths = [...DEFAULT_DEVICE_SIZES, ...DEFAULT_IMAGE_SIZES];
      return withSecurityHeaders(await handleImageOptimization(request, {
        fetchAsset: (path) => env.ASSETS.fetch(new Request(new URL(path, request.url))),
        transformImage: async (body, { width, format, quality }) => {
          const result = await env.IMAGES.input(body).transform(width > 0 ? { width } : {}).output({ format, quality });
          return result.response();
        },
      }, allowedWidths));
    }

    return withSecurityHeaders(await handler.fetch(request, env, ctx));
  },
};

export default worker;
