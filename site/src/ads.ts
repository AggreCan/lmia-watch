// Google AdSense, switched on by the Worker variable ADSENSE_CLIENT
// (wrangler.jsonc "vars"): the publisher's client id, "ca-pub-" and 16
// digits. Unset, empty or malformed, the site carries no ads and nothing
// below changes a response. Set, it changes four things at once:
//
//   - pages with content load Google's ad script (layout.tsx), under a
//     nonce-based content security policy (csp.ts);
//   - /ads.txt names the publisher, as AdSense asks;
//   - the privacy page (pages/privacy.tsx) describes the ads and offers the
//     choice below, and the pages that said the site carries no advertising
//     say that it does;
//   - the nav drops the Donate link (the Support page stays in the footer).
//
// The client id is public by design: it is in every page and in ads.txt.
// docs/ads.md has the setup, the dashboard settings and the reasons.
//
// Optional ADSENSE_SLOT: the id of one display ad unit made in the AdSense
// dashboard, drawn at the foot of each page's content. Without it, ads appear
// only where Auto ads (a dashboard setting) places them.
//
// Personalized ads. Visitors whose connection Cloudflare places in Quebec get
// non-personalized ads until they allow personalization, and a notice asks
// them once: Quebec's private-sector privacy act, as amended in 2023 (s. 8.1),
// requires that functions able to profile a person stay off until the person
// turns them on. Everyone else gets personalized ads unless they turn them off
// on the privacy page or their browser sends Global Privacy Control. Visitors
// in the EEA, the UK and Switzerland get Google's own consent message, which
// the publisher turns on in AdSense under Privacy & messaging and which the ad
// script delivers. public/ads.js applies the choice before the first ad
// request. A page is rendered for one of the two audiences, so the page
// cache keys Quebec pages apart (pagecache.ts).

import type { Context } from "hono";
import type { AppEnv, Env } from "./env";

export const ADSENSE_SCRIPT = "https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js";
// Google's certification authority id for ads.txt, the same for every publisher.
const ADS_TXT_AUTHORITY = "f08c47fec0942fa0";

const CLIENT_RE = /^(?:ca-)?pub-([0-9]{16})$/;
const SLOT_RE = /^[0-9]{6,20}$/;

// "ca-pub-0123456789012345" from the variable, which may also be written
// without the "ca-" prefix; null when ads are off.
export function adsClient(env: Pick<Env, "ADSENSE_CLIENT">): string | null {
  const m = CLIENT_RE.exec((env.ADSENSE_CLIENT ?? "").trim());
  return m ? `ca-pub-${m[1]}` : null;
}

export function adsSlot(env: Pick<Env, "ADSENSE_SLOT">): string | null {
  const slot = (env.ADSENSE_SLOT ?? "").trim();
  return SLOT_RE.test(slot) ? slot : null;
}

export function adsEnabled(env: Pick<Env, "ADSENSE_CLIENT">): boolean {
  return adsClient(env) !== null;
}

// True for a request Cloudflare's network places in Quebec.
export function inQuebec(cf: unknown): boolean {
  const props = cf as { country?: unknown; regionCode?: unknown } | undefined;
  return props?.country === "CA" && props?.regionCode === "QC";
}

export function requestInQuebec(c: Context<AppEnv>): boolean {
  return inQuebec((c.req.raw as Request & { cf?: unknown }).cf);
}

// What a page renders for the ads: the client, the optional unit, and whether
// personalization waits for the visitor's consent. Null when ads are off.
export type AdsConfig = { client: string; slot: string | null; askFirst: boolean };

export function adsConfig(c: Context<AppEnv>): AdsConfig | null {
  const client = adsClient(c.env);
  if (!client) return null;
  return { client, slot: adsSlot(c.env), askFirst: requestInQuebec(c) };
}

export function adsTxtLine(client: string): string {
  return `google.com, ${client.replace(/^ca-/, "")}, DIRECT, ${ADS_TXT_AUTHORITY}`;
}

// /ads.txt: the one line AdSense asks for while ads are on, a plain 404 while
// they are off.
export function adsTxt(c: Context<AppEnv>): Response {
  const client = adsClient(c.env);
  if (!client) return c.text("not found", 404, { "Cache-Control": "no-store" });
  return c.text(`${adsTxtLine(client)}\n`, 200, { "Cache-Control": "public, max-age=3600" });
}
