// The content security policy. Two policies, chosen per response:
//
// STATIC_POLICY, for every response unless the page set its own: the page
// loads nothing from third parties except the map library, the map tiles and
// the Web Analytics beacon (layout.tsx). The library is allowed by its folder
// on the CDN and the beacon by its own file, not the whole host, so no other
// script hosted there can run on the site. The beacon reports to
// cloudflareinsights.com.
//
// adsPolicy(nonce), for a page rendered while Google's ads are switched on
// (ads.ts). Google supports its ad code only under a strict policy built on a
// nonce (support.google.com/adsense/answer/16283098), because the hosts the
// code loads from, frames and reports to change without notice. Every script
// tag the site writes carries the nonce (layout.tsx Script), and
// 'strict-dynamic' extends trust to the scripts those load, so the ad script
// can bring in its own. A browser that understands nonces ignores the
// 'unsafe-inline', https: and http: entries, which Google lists for older
// browsers only. Frames, images and connections are open to any https host
// for the same reason. An injected script tag still cannot run: it lacks the
// nonce, which is random for each render.
//
// A page sets its own policy in page() (layout.tsx) before the page cache
// stores it (pagecache.ts), so a cached copy keeps the nonce in its header
// that its body carries. The middleware below fills in STATIC_POLICY only
// where no policy was set.

import type { Context, Next } from "hono";
import type { AppEnv } from "./env";

export const LEAFLET = "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/";
export const WEB_ANALYTICS_SRC = "https://static.cloudflareinsights.com/beacon.min.js";
export const WEB_ANALYTICS_REPORT = "https://cloudflareinsights.com";

const TILES = ["https://*.tile.openstreetmap.org", "https://tile.openstreetmap.org"];

// Directive names written as camelCase keys, joined the way Hono's
// secureHeaders joined them ("default-src 'self'; script-src ..."), so the
// static policy reads as it did before this module.
function policy(directives: Record<string, readonly string[]>): string {
  return Object.entries(directives)
    .map(([name, values]) => [name.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`), ...values].join(" "))
    .join("; ");
}

export const STATIC_POLICY = policy({
  defaultSrc: ["'self'"],
  scriptSrc: ["'self'", LEAFLET, WEB_ANALYTICS_SRC],
  styleSrc: ["'self'", "'unsafe-inline'", LEAFLET],
  imgSrc: ["'self'", "data:", ...TILES, LEAFLET],
  connectSrc: ["'self'", WEB_ANALYTICS_REPORT],
  fontSrc: ["'self'"],
  objectSrc: ["'none'"],
  frameAncestors: ["'none'"],
  formAction: ["'self'"],
  baseUri: ["'self'"],
});

export function adsPolicy(nonce: string): string {
  return policy({
    defaultSrc: ["'self'", "https:"],
    scriptSrc: [`'nonce-${nonce}'`, "'strict-dynamic'", "'unsafe-inline'", "'unsafe-eval'", "https:", "http:"],
    styleSrc: ["'self'", "'unsafe-inline'", "https:"],
    imgSrc: ["'self'", "data:", "https:"],
    fontSrc: ["'self'", "data:", "https:"],
    objectSrc: ["'none'"],
    frameAncestors: ["'none'"],
    formAction: ["'self'"],
    baseUri: ["'self'"],
  });
}

// 16 random bytes, base64: the nonce for one render.
export function newNonce(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return btoa(String.fromCharCode(...bytes));
}

export async function contentSecurity(c: Context<AppEnv>, next: Next): Promise<void> {
  await next();
  if (!c.res.headers.has("content-security-policy")) c.res.headers.set("Content-Security-Policy", STATIC_POLICY);
}
