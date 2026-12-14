// Profiles the export leaves out of search engines' indexes (export_static.profile_indexed
// in the pipeline), and the opening paragraph every profile gets from its own records.
import { describe, expect, it } from "vitest";
import { app } from "../src/index";
import { makeFakeAssets, testEnv } from "./assets";
import profiles from "./fixtures/profiles-a00.json";

function withFiles(files: Record<string, unknown>): Fetcher {
  const base = makeFakeAssets();
  return {
    fetch: async (input: RequestInfo | URL, init?: RequestInit) => {
      const req = input instanceof Request ? input : new Request(input, init);
      const path = new URL(req.url).pathname.replace(/^\/data\//, "");
      return path in files ? new Response(JSON.stringify(files[path])) : base.fetch(req);
    },
  } as unknown as Fetcher;
}

type Shard = Record<string, Record<string, any>>;
const copy = (): Shard => JSON.parse(JSON.stringify(profiles));
const get = (path: string, assets?: Fetcher) => app.request(path, {}, testEnv(assets ?? makeFakeAssets()));
const head = (html: string) => html.slice(0, html.indexOf("</head>"));
const decode = (s: string) =>
  s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
const nbsp = (s: string) => s.replace(/[  ]/g, " ");
// The paragraph's text, tags removed.
const lede = (html: string) => {
  const m = html.match(/<p id="profile-lede">([\s\S]*?)<\/p>/);
  return m ? nbsp(decode(m[1].replace(/<[^>]+>/g, ""))) : null;
};

describe("profiles left out of the index", () => {
  it("carry noindex, keep their link-preview tags and drop the canonical, alternates and JSON-LD", async () => {
    const shard = copy();
    shard["emp-a000000008"].noindex = true;
    const res = await get("/employers/emp-a000000008", withFiles({ "profiles/a00.json": shard }));
    expect(res.status).toBe(200);
    const html = await res.text();
    const h = head(html);
    expect(h).toContain('<meta name="robots" content="noindex"/>');
    expect(h).toContain('<meta property="og:title" content="Haveli Restaurant Inc"/>');
    expect(h).toContain('<meta name="twitter:card" content="summary"/>');
    expect(h).not.toContain('rel="canonical"');
    expect(h).not.toContain("hreflang");
    expect(h).not.toContain("application/ld+json");
    // The page itself is the same page: records, links and the paragraph.
    expect(html).toContain("ESDC negative 2026Q1");
    expect(lede(html)).not.toBeNull();
  });

  it("an indexed profile carries no robots tag, and only true marks one noindex", async () => {
    const plain = head(await (await get("/employers/emp-a000000008")).text());
    expect(plain).not.toContain('name="robots"');
    expect(plain).toContain('<link rel="canonical" href="https://lmiawatch.ca/employers/emp-a000000008"/>');
    const shard = copy();
    shard["emp-a000000008"].noindex = "yes";
    const odd = await get("/employers/emp-a000000008", withFiles({ "profiles/a00.json": shard }));
    expect(odd.status).toBe(200);
    expect(head(await odd.text())).not.toContain('name="robots"');
  });
});

describe("the opening paragraph", () => {
  it("states the place, the records and their years, the counts and the occupation", async () => {
    const html = await (await get("/employers/emp-a000000005")).text();
    expect(lede(html)).toBe(
      "Jealous Fruits Ltd. (Kelowna, British Columbia) appears in 1 public LMIA record from 2026. "
        + "The records show 19 approved LMIAs (760 positions). The occupation named is harvesting labourers (NOC 85101).",
    );
  });

  it("speaks French, marking a title ESDC published only in English", async () => {
    const html = await (await get("/employers/emp-a000000005?lang=fr")).text();
    expect(lede(html)).toBe(
      "Jealous Fruits Ltd. (Kelowna, Colombie-Britannique) figure dans 1 dossier EIMT public de 2026. "
        + "On y trouve 19 EIMT approuvées (760 postes). La profession inscrite est harvesting labourers (CNP 85101).",
    );
    expect(html).toContain('<span lang="en">harvesting labourers</span>');
  });

  it("spans the years, and counts one occupation once under its old and new codes", async () => {
    const text = lede(await (await get("/employers/emp-a000000009")).text()) ?? "";
    expect(text).toMatch(/^Valley Orchard Growers Ltd\. \(Oliver, British Columbia\) appears in 4 public LMIA records from 2014 to 2026\. /);
    expect(text).toMatch(/The occupation named is harvesting labourers \(NOC 85101\)\.$/);
  });

  it("names the postings that are no longer pending, and the most frequent occupations past three", async () => {
    const shard = copy();
    const base = shard["emp-a000000001"].postings[0];
    shard["emp-a000000001"].postings = [
      { ...base, noc_code: "63200", noc_title: "Cooks" },
      { ...base, posting_id: 2, flag_current: "approved", noc_code: "63200", noc_title: "Cooks", date_posted: "2024-05-01" },
      { ...base, posting_id: 3, flag_current: "gone", noc_code: "64100", noc_title: "Retail salespersons", date_posted: "2025-01-01" },
      { ...base, posting_id: 4, flag_current: "gone", noc_code: "65201", noc_title: "Food counter attendants", date_posted: "2025-02-01" },
      { ...base, posting_id: 5, flag_current: "gone", noc_code: "75101", noc_title: "Material handlers", date_posted: "2025-03-01" },
    ];
    const text = lede(await (await get("/employers/emp-a000000001", withFiles({ "profiles/a00.json": shard }))).text()) ?? "";
    expect(text).toContain("appears in 5 public LMIA records from 2024 to 2026.");
    expect(text).toContain(
      'The records show 1 pending Job Bank posting, 1 Job Bank posting with the "Approved LMIA" flag and 3 lapsed Job Bank postings that carried an LMIA flag.',
    );
    // Cooks twice, then the first two met of the rest; the fourth is left out.
    expect(text).toMatch(/The occupations named most often are cooks \(NOC 63200\), retail salespersons \(NOC 64100\) and food counter attendants \(NOC 65201\)\.$/);
    expect(text).not.toContain("material handlers");
  });

  it("uses no em-dash in either language", async () => {
    for (const id of Object.keys(profiles)) {
      for (const q of ["", "?lang=fr"]) {
        const text = lede(await (await get(`/employers/${id}${q}`)).text());
        expect(text, id + q).not.toBeNull();
        expect(text, id + q).not.toContain("—");
      }
    }
  });
});
