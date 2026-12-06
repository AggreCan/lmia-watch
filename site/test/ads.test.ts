// Google's ads (src/ads.ts): nothing changes while ADSENSE_CLIENT is empty;
// with it set, pages with content load the ad script under a nonce-based
// policy whose nonce every script tag carries, /ads.txt names the publisher,
// the privacy page describes the ads, and the nav drops Donate. public/ads.js
// is run against a stand-in page for the choice of personalized ads.
import { createExecutionContext, waitOnExecutionContext } from "cloudflare:test";
import { Hono } from "hono";
import { jsx } from "hono/jsx";
import { describe, expect, it } from "vitest";
import adsJs from "../public/ads.js?raw";
import { ADSENSE_SCRIPT, adsClient, adsSlot, adsTxtLine, inQuebec } from "../src/ads";
import { STATIC_POLICY } from "../src/csp";
import type { AppEnv } from "../src/env";
import { app } from "../src/index";
import { Layout, page } from "../src/layout";
import { pageSeo } from "../src/seo";
import { testEnv } from "./assets";

const CLIENT = "ca-pub-0123456789012345";
const adsOn = (extra: object = {}) => ({ ...testEnv(), ADSENSE_CLIENT: CLIENT, ...extra });

function request(path: string, env: object, opts: { cf?: object; headers?: Record<string, string> } = {}) {
  const req = new Request(`http://localhost${path}`, { headers: opts.headers ?? {} });
  if (opts.cf) Object.defineProperty(req, "cf", { value: opts.cf });
  return app.fetch(req, env as never);
}
const QUEBEC = { country: "CA", regionCode: "QC" };
const ONTARIO = { country: "CA", regionCode: "ON" };
const NAVIGATE = { "sec-fetch-mode": "navigate", "sec-fetch-dest": "document", "sec-fetch-site": "same-origin" };

const mainNav = (html: string) => html.match(/<nav aria-label="[^"]*" class="main-nav"[\s\S]*?<\/nav>/)?.[0] ?? "";
const footer = (html: string) => html.slice(html.indexOf('<footer class="site-footer">'));
// Script tags that run: everything but the JSON data blocks.
const executable = (html: string) =>
  (html.match(/<script\b[^>]*>/g) ?? []).filter((tag) => !/type="application\/(?:ld\+)?json"/.test(tag));
const nonceOf = (res: Response) => /'nonce-([^']+)'/.exec(res.headers.get("content-security-policy") ?? "")?.[1] ?? null;

// Every page route, with the headers its GET needs.
const PAGES: [string, Record<string, string>?][] = [
  ["/"], ["/search"], ["/map"], ["/methodology"], ["/data"], ["/support"], ["/cite"], ["/privacy"], ["/feeds"],
  ["/watchlist"], ["/international"], ["/notices"], ["/program"], ["/corrections"], ["/employers/emp-a000000001"],
  ["/employers/emp-a000000001/respond", NAVIGATE], ["/nothing-here"],
];

describe("the client id and the unit id", () => {
  it("take ca-pub- and 16 digits, with or without the prefix, and nothing else", () => {
    expect(adsClient({ ADSENSE_CLIENT: CLIENT })).toBe(CLIENT);
    expect(adsClient({ ADSENSE_CLIENT: " pub-0123456789012345 " })).toBe(CLIENT);
    for (const bad of [undefined, "", "ca-pub-123", "ca-pub-01234567890123456", "pub-012345678901234x", "ca-pub-0123456789012345\" onload=\"x", "https://example.com"]) {
      expect(adsClient({ ADSENSE_CLIENT: bad }), String(bad)).toBeNull();
    }
    expect(adsSlot({ ADSENSE_SLOT: "1234567890" })).toBe("1234567890");
    for (const bad of [undefined, "", "12345", "12a4567890", "1234567890\"><script>"]) expect(adsSlot({ ADSENSE_SLOT: bad }), String(bad)).toBeNull();
  });

  it("make the ads.txt line AdSense asks for", () => {
    expect(adsTxtLine(CLIENT)).toBe("google.com, pub-0123456789012345, DIRECT, f08c47fec0942fa0");
  });

  it("place a request in Quebec only from Cloudflare's country and region", () => {
    expect(inQuebec(QUEBEC)).toBe(true);
    for (const cf of [undefined, null, {}, ONTARIO, { country: "US", regionCode: "QC" }, { regionCode: "QC" }]) expect(inQuebec(cf), JSON.stringify(cf)).toBe(false);
  });
});

describe("with ads off", () => {
  it("leaves every page as it was: no ad tags, no nonce, the fixed policy, Donate in the nav", async () => {
    for (const [path, headers] of PAGES) {
      const res = await request(path, testEnv(), { headers });
      const html = await res.text();
      expect(res.headers.get("content-security-policy"), path).toBe(STATIC_POLICY);
      expect(html, path).not.toContain("adsbygoogle");
      expect(html, path).not.toContain("google-adsense-account");
      expect(html, path).not.toContain("/ads.js");
      expect(html, path).not.toContain("nonce=");
      expect(html, path).not.toContain("data-ad-consent");
      expect(mainNav(html), path).toContain('href="/support"');
      expect(footer(html), path).toContain('<a href="/privacy">Privacy</a>');
    }
  });

  it("keeps the policy the site has always sent", () => {
    expect(STATIC_POLICY).toBe(
      "default-src 'self'; script-src 'self' https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/ https://static.cloudflareinsights.com/beacon.min.js; " +
        "style-src 'self' 'unsafe-inline' https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/; " +
        "img-src 'self' data: https://*.tile.openstreetmap.org https://tile.openstreetmap.org https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/; " +
        "connect-src 'self' https://cloudflareinsights.com; font-src 'self'; object-src 'none'; frame-ancestors 'none'; form-action 'self'; base-uri 'self'",
    );
  });

  it("answers /ads.txt with a 404", async () => {
    const res = await request("/ads.txt", testEnv());
    expect(res.status).toBe(404);
  });

  it("writes a privacy page without the ad sections, and the old statements that the site carries no advertising", async () => {
    const html = await (await request("/privacy", testEnv())).text();
    expect(html).toContain("<h1>Privacy</h1>");
    expect(html).toContain("What LMIA Watch keeps when you use the site, what Cloudflare collects while carrying it, and which cookies are set. Last revised 2026-12-06.");
    for (const s of ["Advertising", "Google", 'id="ad-choices"', "personalized"]) expect(html, s).not.toContain(s);
    expect(await (await request("/data", testEnv())).text()).toContain("independent of any government, employer or union and accepts no advertising.");
    expect(await (await request("/support", testEnv())).text()).toContain("The site is free to use, carries no advertising and sells nothing.");
  });
});

describe("with ads on", () => {
  it("loads the ad script on pages with content, after ads.js, with the account tag", async () => {
    const html = await (await request("/", adsOn())).text();
    const head = html.slice(0, html.indexOf("</head>"));
    expect(head).toContain(`<meta name="google-adsense-account" content="${CLIENT}"/>`);
    const tags = executable(head);
    const own = tags.findIndex((t) => t.includes('src="/ads.js"'));
    const google = tags.findIndex((t) => t.includes(`src="${ADSENSE_SCRIPT}?client=${CLIENT}"`));
    expect(own).toBeGreaterThanOrEqual(0);
    expect(google).toBeGreaterThan(own);
    // ads.js runs in order, before the async ad script can make a request.
    expect(tags[own]).not.toMatch(/\b(?:async|defer)\b/);
    expect(tags[google]).toMatch(/\basync\b/);
    expect(tags[google]).toContain('crossorigin="anonymous"');
  });

  it("gives every page one nonce, in its policy and on every script tag, with no inline script", async () => {
    for (const [path, headers] of PAGES) {
      const res = await request(path, adsOn(), { headers });
      const html = await res.text();
      const nonce = nonceOf(res);
      expect(nonce, path).toMatch(/^[A-Za-z0-9+/]{22}==$/);
      const policy = res.headers.get("content-security-policy") ?? "";
      expect(policy, path).toContain(`script-src 'nonce-${nonce}' 'strict-dynamic'`);
      expect(policy, path).toContain("object-src 'none'");
      expect(policy, path).toContain("frame-ancestors 'none'");
      const tags = executable(html);
      expect(tags.length, path).toBeGreaterThanOrEqual(3);
      for (const tag of tags) {
        expect(tag, `${path}: ${tag}`).toContain(`nonce="${nonce}"`);
        expect(tag, `${path}: inline script`).toMatch(/\ssrc="/);
      }
    }
  });

  it("draws a new nonce for each render", async () => {
    const a = await request("/methodology", adsOn());
    const b = await request("/methodology", adsOn());
    expect(nonceOf(a)).not.toBe(nonceOf(b));
  });

  it("keeps ads off pages without content of their own: errors, forms, the watchlist, noindex pages", async () => {
    for (const [path, headers] of [["/nothing-here"], ["/corrections"], ["/employers/emp-a000000001/respond", NAVIGATE], ["/watchlist"]] as [string, Record<string, string>?][]) {
      const html = await (await request(path, adsOn({ ADSENSE_SLOT: "1234567890" }), { headers })).text();
      expect(html, path).not.toContain("adsbygoogle");
      expect(html, path).not.toContain("/ads.js");
      expect(mainNav(html), path).not.toContain('href="/support"');
    }
    const mini = new Hono<AppEnv>();
    mini.use("*", async (c, next) => {
      c.set("lang", "en");
      await next();
    });
    mini.get("/thin", (c) => page(c, jsx(Layout, { lang: "en", title: "Thin", dataAsOf: null, seo: { ...pageSeo("data", "en"), noindex: true } }, "A short page.")));
    mini.get("/full", (c) => page(c, jsx(Layout, { lang: "en", title: "Full", dataAsOf: null, seo: pageSeo("data", "en") }, "A page.")));
    expect(await (await mini.request("/thin", {}, adsOn())).text()).not.toContain("adsbygoogle");
    expect(await (await mini.request("/full", {}, adsOn())).text()).toContain("adsbygoogle");
  });

  it("drops Donate from the nav and keeps Support and Privacy in the footer", async () => {
    const html = await (await request("/", adsOn())).text();
    expect(mainNav(html)).not.toContain('href="/support"');
    expect(mainNav(html)).toContain('href="/data"');
    expect(footer(html)).toContain('<a href="/support">Support the Site</a>');
    expect(footer(html)).toContain('<a href="/privacy">Privacy</a>');
  });

  it("draws the optional unit at the foot of the content, labelled, only with a valid unit id", async () => {
    const html = await (await request("/", adsOn({ ADSENSE_SLOT: "1234567890" }))).text();
    const main = html.slice(html.indexOf('<main class="container">'), html.indexOf("</main>"));
    expect(main).toContain(
      `<aside class="ad-unit" aria-label="Advertisement"><p class="ad-label">Advertisement</p><ins class="adsbygoogle" data-ad-client="${CLIENT}" data-ad-slot="1234567890" data-ad-format="auto" data-full-width-responsive="true"></ins></aside>`,
    );
    const fr = await (await request("/?lang=fr", adsOn({ ADSENSE_SLOT: "1234567890" }))).text();
    expect(fr).toContain('<p class="ad-label">Publicité</p>');
    expect(await (await request("/", adsOn({ ADSENSE_SLOT: "12" }))).text()).not.toContain("<ins");
    expect(await (await request("/", adsOn())).text()).not.toContain("<ins");
  });

  it("answers /ads.txt with the publisher's line", async () => {
    const res = await request("/ads.txt", adsOn());
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/plain");
    expect(await res.text()).toBe("google.com, pub-0123456789012345, DIRECT, f08c47fec0942fa0\n");
  });

  it("sends the fixed policy on responses that are not pages", async () => {
    // robots.txt is served before the Worker, and the test assets lack it.
    for (const path of ["/api/stats", "/sitemap.xml", "/ads.txt"]) {
      const res = await request(path, adsOn());
      expect(res.headers.get("content-security-policy"), path).toBe(STATIC_POLICY);
    }
  });

  it("asks a visitor in Quebec, and only there, before personalizing", async () => {
    const qc = await (await request("/", adsOn(), { cf: QUEBEC })).text();
    expect(qc).toContain('<html lang="en" data-ad-consent="ask">');
    expect(qc).toContain('<div class="ad-consent" id="ad-consent" hidden="">');
    expect(qc).toContain("This site shows ads from Google. In Quebec they are not personalized unless you allow it.");
    expect(qc).toContain('data-ad-choice="yes">Allow personalized ads</button>');
    expect(qc).toContain('data-ad-choice="no">Keep ads non-personalized</button>');
    const fr = await (await request("/?lang=fr", adsOn(), { cf: QUEBEC })).text();
    expect(fr).toContain("Au Québec, elles ne sont pas personnalisées");
    for (const cf of [ONTARIO, undefined]) {
      const html = await (await request("/", adsOn(), { cf })).text();
      expect(html).toContain('<html lang="en">');
      expect(html).not.toContain('id="ad-consent"');
    }
    // Ads off: nothing for Quebec either.
    expect(await (await request("/", testEnv(), { cf: QUEBEC })).text()).not.toContain("ad-consent");
  });

  it("describes the ads on the privacy page, with Google's required statements, the opt-outs and the choice", async () => {
    const html = await (await request("/privacy", adsOn())).text();
    for (const s of [
      'What LMIA Watch keeps when you use the site, what Cloudflare and Google collect while you read it, which cookies are set, and the choices you have about ads.',
      '<h2 id="ads">Advertising</h2>',
      '<h2 id="ad-choices">Your Ad Choices</h2>',
      "Third-party vendors, including Google, use cookies to serve ads based on your prior visits to this site or other websites.",
      "Google&#39;s use of advertising cookies enables it and its partners to serve ads to you based on your visits to this site and other sites on the internet.",
      "Advertisers have no say in what the site publishes and cannot pay to change, hide or remove a record.",
      "an employer&#39;s profile included",
      '<a href="https://www.google.com/settings/ads" rel="noopener">Google&#39;s ad settings</a>',
      '<a href="https://youradchoices.ca/" rel="noopener">the Digital Advertising Alliance of Canada</a>',
      '<a href="https://www.aboutads.info/choices" rel="noopener">',
      '<a href="https://policies.google.com/technologies/partner-sites" rel="noopener">',
      "In Quebec, ads are not personalized unless you allow it",
      "In the European Economic Area, the United Kingdom and Switzerland, Google asks for your consent",
      "Global Privacy Control",
      '<div id="ad-choices-control" class="ad-choices" hidden="">',
      'data-ad-choice="no">Turn personalized ads off</button>',
      "Advertising cookies",
      "your choice about personalized ads",
    ]) {
      expect(html, s).toContain(s);
    }
    // The page loads ads.js, which draws the choice.
    expect(html).toContain('src="/ads.js"');
    const fr = (await (await request("/privacy?lang=fr", adsOn())).text()).replace(/[  ]/g, " ");
    expect(fr).toContain("Des fournisseurs tiers, dont Google, utilisent des témoins pour diffuser des publicités");
    expect(fr).toContain('href="https://www.google.com/settings/ads?hl=fr"');
  });

  it("loads nothing from Google on the privacy page, and keeps the reader's choice there", async () => {
    // AdSense asks that the privacy policy page host no ad tags and not the consent message.
    for (const cf of [ONTARIO, QUEBEC]) {
      const res = await request("/privacy", adsOn({ ADSENSE_SLOT: "1234567890" }), { cf });
      const html = await res.text();
      expect(html).not.toContain("adsbygoogle");
      expect(html).not.toContain("googlesyndication");
      expect(html).not.toContain("google-adsense-account");
      expect(html).not.toContain('id="ad-consent"');
      const own = executable(html).find((t) => t.includes('src="/ads.js"'));
      expect(own).toContain(`nonce="${nonceOf(res)}"`);
      expect(html).toContain('<div id="ad-choices-control" class="ad-choices" hidden="">');
      expect(html).toContain(cf === QUEBEC ? '<html lang="en" data-ad-consent="ask">' : '<html lang="en">');
      expect(mainNav(html)).not.toContain('href="/support"');
    }
  });

  it("says on the Data and Support pages that the site shows ads and that advertisers have no say", async () => {
    const data = await (await request("/data", adsOn())).text();
    expect(data).toContain("It shows ads served by Google, and advertisers have no say in what it publishes.");
    expect(data).not.toContain("accepts no advertising");
    const support = await (await request("/support", adsOn())).text();
    expect(support).toContain("The site is free to use and sells nothing. It shows ads from Google, which pay part of its costs.");
    expect(support).toContain("Neither a donation nor an advertiser buys access to any record or a say in what is published.");
    expect(support).not.toContain("carries no advertising");
    expect(support).not.toContain("non-commercial public use");
  });
});

describe("the page cache with ads on", () => {
  const bindings = (extra: object = {}) => ({ ...adsOn(), CF_VERSION_METADATA: { id: `test-${crypto.randomUUID()}`, tag: "" }, ...extra });
  async function cached(path: string, b: object, cf?: object) {
    const req = new Request(`http://localhost${path}`);
    if (cf) Object.defineProperty(req, "cf", { value: cf });
    const ctx = createExecutionContext();
    const res = await app.fetch(req, b as never, ctx);
    const body = await res.text();
    await waitOnExecutionContext(ctx);
    return { res, body };
  }

  it("serves a hit with the nonce it was rendered with, in its body and its policy", async () => {
    const b = bindings();
    const first = await cached("/methodology", b);
    const second = await cached("/methodology", b);
    expect(first.res.headers.get("x-page-cache")).toBe("miss");
    expect(second.res.headers.get("x-page-cache")).toBe("hit");
    expect(second.body).toBe(first.body);
    const nonce = nonceOf(second.res);
    expect(nonce).toBe(nonceOf(first.res));
    for (const tag of executable(second.body)) expect(tag).toContain(`nonce="${nonce}"`);
  });

  it("stores pages for Quebec apart from the others", async () => {
    const b = bindings();
    const other = await cached("/methodology", b, ONTARIO);
    const qc = await cached("/methodology", b, QUEBEC);
    expect(other.res.headers.get("x-page-cache")).toBe("miss");
    expect(qc.res.headers.get("x-page-cache")).toBe("miss");
    expect(qc.body).toContain('data-ad-consent="ask"');
    const qcAgain = await cached("/methodology", b, QUEBEC);
    expect(qcAgain.res.headers.get("x-page-cache")).toBe("hit");
    expect(qcAgain.body).toContain('data-ad-consent="ask"');
    const otherAgain = await cached("/methodology", b, ONTARIO);
    expect(otherAgain.res.headers.get("x-page-cache")).toBe("hit");
    expect(otherAgain.body).not.toContain("data-ad-consent");
  });
});

// public/ads.js against a stand-in page: elements with attributes, hidden and
// disabled flags, and the few selectors the script uses.
type El = {
  attrs: Record<string, string>;
  hidden: boolean;
  disabled: boolean;
  classes: Set<string>;
  parentNode: El | null;
  children: El[];
  tag: string;
  getAttribute(name: string): string | null;
  classList: { add(c: string): void };
  closest(sel: string): El | null;
  querySelector(sel: string): El | null;
  querySelectorAll(sel: string): El[];
};

function matches(el: El, sel: string): boolean {
  if (sel === "ins.adsbygoogle:not([data-adsbygoogle-status])") return el.tag === "ins" && el.classes.has("adsbygoogle") && !("data-adsbygoogle-status" in el.attrs);
  const attr = /^\[([a-z-]+)\]$/.exec(sel)?.[1];
  if (attr) return attr in el.attrs;
  throw new Error(`selector not in the stand-in: ${sel}`);
}

function el(tag: string, attrs: Record<string, string> = {}, children: El[] = [], hidden = false): El {
  const node: El = {
    tag, attrs, hidden, disabled: false, classes: new Set((attrs.class ?? "").split(" ").filter(Boolean)), parentNode: null, children,
    getAttribute: (name) => (name in node.attrs ? node.attrs[name] : null),
    classList: { add: (c) => void node.classes.add(c) },
    closest(sel) {
      for (let n: El | null = node; n; n = n.parentNode) if (matches(n, sel)) return n;
      return null;
    },
    querySelectorAll(sel) {
      const out: El[] = [];
      const walk = (n: El) => n.children.forEach((k) => { if (matches(k, sel)) out.push(k); walk(k); });
      walk(node);
      return out;
    },
    querySelector(sel) {
      return node.querySelectorAll(sel)[0] ?? null;
    },
  };
  for (const k of children) k.parentNode = node;
  return node;
}

function run(opts: { ask?: boolean; gpc?: boolean; saved?: string | null; storageThrows?: boolean; privacyPage?: boolean; unit?: boolean } = {}) {
  const store = new Map<string, string>();
  if (opts.saved) store.set("ads-personal", opts.saved);
  const localStorage = opts.storageThrows
    ? { getItem: () => { throw new Error("SecurityError"); }, setItem: () => { throw new Error("SecurityError"); } }
    : { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, String(v)) };
  const bar = el("div", { id: "ad-consent" }, [el("button", { "data-ad-choice": "yes" }), el("button", { "data-ad-choice": "no" })], true);
  const control = el("div", { id: "ad-choices-control" }, [
    el("p", { "data-ad-state": "on" }),
    el("p", { "data-ad-state": "off" }),
    el("button", { "data-ad-choice": "no" }),
    el("button", { "data-ad-choice": "yes" }),
    el("p", { "data-ad-gpc": "" }, [], true),
  ], true);
  const unit = el("aside", { class: "ad-unit" }, [el("ins", { class: "adsbygoogle" })]);
  const body = el("body", {}, [...(opts.ask ? [bar] : []), ...(opts.privacyPage ? [control] : []), ...(opts.unit ? [unit] : [])]);
  let onClick: ((e: { target: El }) => void) | null = null;
  const document = {
    readyState: "interactive",
    documentElement: { getAttribute: (n: string) => (n === "data-ad-consent" && opts.ask ? "ask" : null) },
    getElementById: (id: string) => body.querySelectorAll("[id]").find((n) => n.attrs.id === id) ?? null,
    querySelectorAll: (sel: string) => body.querySelectorAll(sel),
    addEventListener: (type: string, fn: (e: { target: El }) => void) => { if (type === "click") onClick = fn; },
  };
  const window: { localStorage: typeof localStorage; adsbygoogle?: unknown[] & { requestNonPersonalizedAds?: number } } = { localStorage };
  const navigator = { globalPrivacyControl: opts.gpc === true };
  new Function("window", "document", "navigator", adsJs)(window, document, navigator);
  const state = () => control.children.filter((n) => "data-ad-state" in n.attrs && !n.hidden).map((n) => n.attrs["data-ad-state"]);
  const click = (target: El) => onClick?.({ target });
  return { window, store, bar, control, unit, state, click };
}

describe("ads.js", () => {
  it("leaves ads personalized by default outside Quebec, without Global Privacy Control", () => {
    const { window } = run();
    expect(window.adsbygoogle?.requestNonPersonalizedAds).toBeUndefined();
  });

  it("keeps ads non-personalized in Quebec and under Global Privacy Control until the reader allows them", () => {
    expect(run({ ask: true }).window.adsbygoogle?.requestNonPersonalizedAds).toBe(1);
    expect(run({ gpc: true }).window.adsbygoogle?.requestNonPersonalizedAds).toBe(1);
    expect(run({ ask: true, saved: "yes" }).window.adsbygoogle?.requestNonPersonalizedAds).toBeUndefined();
    expect(run({ gpc: true, saved: "yes" }).window.adsbygoogle?.requestNonPersonalizedAds).toBeUndefined();
    expect(run({ saved: "no" }).window.adsbygoogle?.requestNonPersonalizedAds).toBe(1);
    // An unreadable store or a stray value counts as no choice.
    expect(run({ ask: true, storageThrows: true }).window.adsbygoogle?.requestNonPersonalizedAds).toBe(1);
    expect(run({ saved: "maybe" }).window.adsbygoogle?.requestNonPersonalizedAds).toBeUndefined();
  });

  it("shows the Quebec notice until a choice is made, and stores the choice", () => {
    const page = run({ ask: true });
    expect(page.bar.hidden).toBe(false);
    page.click(page.bar.children[0]);
    expect(page.bar.hidden).toBe(true);
    expect(page.store.get("ads-personal")).toBe("yes");
    expect(run({ ask: true, saved: "no" }).bar.hidden).toBe(true);
  });

  it("shows the privacy page's control in the state in force and switches it", () => {
    const page = run({ privacyPage: true });
    expect(page.control.hidden).toBe(false);
    expect(page.state()).toEqual(["on"]);
    const [, , off, on] = page.control.children;
    expect(on.disabled).toBe(true);
    expect(off.disabled).toBe(false);
    page.click(off);
    expect(page.store.get("ads-personal")).toBe("no");
    expect(page.state()).toEqual(["off"]);
    expect(off.disabled).toBe(true);
    const gpc = run({ privacyPage: true, gpc: true });
    expect(gpc.state()).toEqual(["off"]);
    expect(gpc.control.children[4].hidden).toBe(false);
  });

  it("shows the unit and asks Google to fill it once", () => {
    const page = run({ unit: true });
    expect(page.unit.classes.has("on")).toBe(true);
    expect(page.window.adsbygoogle).toEqual([{}]);
  });
});
