import type { Context } from "hono";
import { adsEnabled } from "../ads";
import { loadStats } from "../data";
import type { AppEnv } from "../env";
import { t, tj, type Key, type Lang } from "../i18n";
import { Layout, page } from "../layout";
import { pageSeo } from "../seo";

// The privacy page: what the site keeps, how visits are counted, the cookies
// a visit can involve, what Cloudflare does as the network and, while ads are
// on (ads.ts), what Google's ads collect and the choice of personalized ads.
// The sections on ads appear only while ads run, so the page describes the
// site as it is. The choice itself is drawn by public/ads.js, which keeps it
// in the browser; without JavaScript the ad script does not run either.
//
// PRIVACY_REVISED is the date the page names as its last revision. Change it
// with any change to what the page says, including the day ads are switched
// on (docs/ads.md).
export const PRIVACY_REVISED = "2026-12-06";

type Links = Record<"googleCookies" | "googleAds" | "partner" | "daac" | "daa" | "cloudflare", string>;

// Google's own pages in the reader's language; the others have one address.
function links(lang: Lang): Links {
  const hl = lang === "fr" ? "?hl=fr" : "";
  return {
    googleCookies: `https://policies.google.com/technologies/cookies${hl}`,
    googleAds: `https://www.google.com/settings/ads${hl}`,
    partner: `https://policies.google.com/technologies/partner-sites${hl}`,
    daac: "https://youradchoices.ca/",
    daa: "https://www.aboutads.info/choices",
    cloudflare: "https://www.cloudflare.com/privacypolicy/",
  };
}

const Out = ({ href, text }: { href: string; text: string }) => (
  <a href={href} rel="noopener">
    {text}
  </a>
);

export async function privacyPage(c: Context<AppEnv>): Promise<Response> {
  const lang = c.get("lang");
  const stats = await loadStats(c.env).catch(() => null);
  const ads = adsEnabled(c.env);
  const url = links(lang);
  const sections: [string, Key][] = [
    ["keeps", "privacy.h_keeps"],
    ["counts", "privacy.h_counts"],
    ["cookies", "privacy.h_cookies"],
    ["network", "privacy.h_network"],
    ...(ads ? ([["ads", "privacy.h_ads"], ["ad-choices", "privacy.h_choices"]] as [string, Key][]) : []),
    ["contact", "privacy.h_contact"],
  ];
  const heading = (id: string) => {
    const key = sections.find(([s]) => s === id)?.[1] as Key;
    return <h2 id={id}>{t(lang, key)}</h2>;
  };

  return page(
    c,
    <Layout lang={lang} title={t(lang, "privacy.title")} dataAsOf={stats?.data_as_of ?? null} seo={pageSeo("privacy", lang)} ads="choices">
      <div class="doc-layout">
        <nav aria-label={t(lang, "toc.label")} class="toc">
          <span class="toc-title">{t(lang, "toc.title")}</span>
          {sections.map(([id, key]) => (
            <a href={`#${id}`}>{t(lang, key)}</a>
          ))}
        </nav>
        <div class="doc">
          <h1>{t(lang, "privacy.title")}</h1>
          <p class="lead">{t(lang, ads ? "privacy.lead_ads" : "privacy.lead", { date: PRIVACY_REVISED })}</p>

          {heading("keeps")}
          <p>{t(lang, "privacy.keeps_none")}</p>
          <p>{t(lang, "privacy.keeps_forms")}</p>
          <p>{t(lang, "privacy.keeps_records")}</p>
          <p>{t(lang, "privacy.keeps_donations")}</p>

          {heading("counts")}
          <p>{t(lang, "privacy.counts_server")}</p>
          <p>{t(lang, "privacy.counts_code")}</p>
          <p>{t(lang, "privacy.counts_beacon")}</p>

          {heading("cookies")}
          <p>{t(lang, "privacy.cookies_intro")}</p>
          <div class="table-wrap">
            <table class="restack">
              <thead>
                <tr>
                  <th>{t(lang, "privacy.col_cookie")}</th>
                  <th>{t(lang, "privacy.col_by")}</th>
                  <th>{t(lang, "privacy.col_purpose")}</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td data-label={t(lang, "privacy.col_cookie")} class="mono">lang</td>
                  <td data-label={t(lang, "privacy.col_by")}>LMIA Watch</td>
                  <td data-label={t(lang, "privacy.col_purpose")}>{t(lang, "privacy.cookie_lang")}</td>
                </tr>
                <tr>
                  <td data-label={t(lang, "privacy.col_cookie")} class="mono">cf_clearance</td>
                  <td data-label={t(lang, "privacy.col_by")}>Cloudflare</td>
                  <td data-label={t(lang, "privacy.col_purpose")}>{t(lang, "privacy.cookie_check")}</td>
                </tr>
                {ads ? (
                  <tr>
                    <td data-label={t(lang, "privacy.col_cookie")}>{t(lang, "privacy.cookie_ads_name")}</td>
                    <td data-label={t(lang, "privacy.col_by")}>{t(lang, "privacy.cookie_ads_by")}</td>
                    <td data-label={t(lang, "privacy.col_purpose")}>
                      {tj(lang, "privacy.cookie_ads", { link: <Out href={url.googleCookies} text={t(lang, "privacy.link_google_cookies")} /> })}
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
          <p>{t(lang, ads ? "privacy.storage_ads" : "privacy.storage")}</p>

          {heading("network")}
          <p>{tj(lang, "privacy.network", { policy: <Out href={url.cloudflare} text={t(lang, "privacy.link_cloudflare")} /> })}</p>

          {ads ? (
            <>
              {heading("ads")}
              <p>{t(lang, "privacy.ads_what")}</p>
              <p>{t(lang, "privacy.ads_cookies")}</p>
              <p>{t(lang, "privacy.ads_address")}</p>
              <p>{t(lang, "privacy.ads_rules")}</p>
              <ul>
                <li>{t(lang, "privacy.ads_rule_quebec")}</li>
                <li>{t(lang, "privacy.ads_rule_europe")}</li>
                <li>{t(lang, "privacy.ads_rule_else")}</li>
              </ul>
              <p>{t(lang, "privacy.ads_npa")}</p>
              <p>
                {tj(lang, "privacy.ads_optout", {
                  google: <Out href={url.googleAds} text={t(lang, "privacy.link_google_ads")} />,
                  daac: <Out href={url.daac} text={t(lang, "privacy.link_daac")} />,
                  daa: <Out href={url.daa} text={t(lang, "privacy.link_daa")} />,
                  partner: <Out href={url.partner} text={t(lang, "privacy.link_partner")} />,
                })}
              </p>

              {heading("ad-choices")}
              {/* Shown and kept in step by ads.js; both states are written here so the script needs no strings. */}
              <div id="ad-choices-control" class="ad-choices" hidden>
                <p class="ad-state" data-ad-state="on">{t(lang, "privacy.choices_on")}</p>
                <p class="ad-state" data-ad-state="off">{t(lang, "privacy.choices_off")}</p>
                <p>
                  <button type="button" class="btn" data-ad-choice="no">
                    {t(lang, "privacy.choices_turn_off")}
                  </button>{" "}
                  <button type="button" class="btn" data-ad-choice="yes">
                    {t(lang, "ads.allow")}
                  </button>
                </p>
                <p class="muted small" data-ad-gpc hidden>
                  {t(lang, "privacy.choices_gpc")}
                </p>
              </div>
              <noscript>
                <p>{t(lang, "privacy.choices_noscript")}</p>
              </noscript>
              <p class="muted small">{t(lang, "privacy.choices_note")}</p>
            </>
          ) : null}

          {heading("contact")}
          <p>{tj(lang, "privacy.contact", { form: <a href="/corrections">{t(lang, "data.about_form")}</a> })}</p>
          <p>{t(lang, "privacy.changes")}</p>
        </div>
      </div>
    </Layout>,
  );
}
