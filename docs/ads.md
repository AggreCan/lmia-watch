# Google AdSense

The site can carry Google AdSense ads. One Worker variable switches them on:
`ADSENSE_CLIENT` in `site/wrangler.jsonc` (`"vars"`), the publisher's client id
(`ca-pub-` and 16 digits). Empty or malformed, the site carries no ads and every
response is what it was before this code existed. Code: `site/src/ads.ts`,
`site/src/csp.ts`, `site/public/ads.js`, `site/src/pages/privacy.tsx`; tests in
`site/test/ads.test.ts`.

## What the switch changes

- Pages with content load Google's ad script, after `ads.js`, with the
  `google-adsense-account` meta tag AdSense uses to confirm the site. Error
  pages, the thank-you page, the two forms, the watchlist shell and noindex
  pages carry no ads, as AdSense's policy on pages without publisher content
  asks. The privacy page loads nothing from Google either: the page at the
  privacy policy URL must host no script that needs consent, ad tags
  included, and not the consent message (AdSense Help, "Add privacy policy
  URLs"). It keeps `ads.js`, which draws the reader's choice.
- Those pages get a content security policy built on a nonce. Google supports
  its ad code only under such a policy (AdSense Help, "Content Security Policy
  for AdSense"), because the hosts the code loads from change without notice.
  Every script tag the site writes goes through `Script` in `layout.tsx` and
  carries the render's nonce; `'strict-dynamic'` lets the ad script load its
  own. The nonce is random for each render and is stored with the page in the
  page cache, together with the header that names it. Responses that are not
  pages keep the fixed allowlist.
- `/ads.txt` answers `google.com, pub-…, DIRECT, f08c47fec0942fa0`.
- `/privacy` gains the Advertising and Your Ad Choices sections: Google's
  required statements, the opt-out links, and the reader's choice of
  personalized ads.
- The Data and Support pages say the site shows ads and that advertisers have
  no say in what it publishes; the Support page's law note no longer calls the
  site's use of Job Bank content non-commercial.
- The nav drops Donate. The Support page stays, linked from the footer.

`ADSENSE_SLOT`, optional, is the id of one display ad unit. With it, a unit
labelled "Advertisement" is drawn at the foot of each page's content and hides
itself when Google leaves it unfilled. Without it, ads appear only where Auto
ads places them.

## Personalized ads

| Where the reader is | Default | How it is decided |
|---|---|---|
| Quebec (Cloudflare's `country` CA and `regionCode` QC) | not personalized until the reader allows it; a notice asks once | rendered into the page (`data-ad-consent="ask"`), cached apart |
| EEA, UK, Switzerland | Google's consent message | AdSense Privacy & messaging, delivered by the ad script |
| Anywhere, browser sends Global Privacy Control | not personalized | `ads.js` |
| Everywhere else | personalized | `ads.js` |

A choice made on the privacy page or in the Quebec notice wins over the
default and is kept in the browser's `localStorage` (`ads-personal`, `yes` or
`no`). It applies from the next page. `ads.js` sets
`requestNonPersonalizedAds = 1` before the ad script makes its first request.

Quebec's private-sector privacy act, as amended in 2023, asks in section 8.1
that functions able to profile a person stay off until the person turns them
on; the Quebec default follows it. Elsewhere in Canada, personalized ads with
a clear notice and a working opt-out follow the federal privacy
commissioner's guidance on online behavioural advertising. Non-personalized
ads still set cookies (frequency capping, measurement, fraud detection), and
the privacy page says so.

## Switching ads on

1. In AdSense, under Sites, add `lmiawatch.ca` and copy the publisher id.
2. Apply the edge rules (`python pipeline/scripts/edge_rules.py --apply`, with
   the WAF token), so crawlers Cloudflare verifies in the "Advertising &
   Marketing" category pass the challenge (`site/src/edge_agents.json`).
   Without it, AdSense's crawler meets the managed challenge and the review
   reports the site as unreachable.
3. In `site/wrangler.jsonc`, set `ADSENSE_CLIENT` to the id. In the same
   commit, set `PRIVACY_REVISED` in `site/src/pages/privacy.tsx` to the day it
   goes live, and add a row to `CHANGELOG` in `site/src/pages/data.tsx` with
   the change key `data.change_ads`. Push; the next nightly run or the
   site-only deploy (`docs/site-deploy.md`) publishes it.
4. Check from outside: `/ads.txt` answers the line above; a page's source has
   the meta tag and the two scripts, each with the nonce the
   `Content-Security-Policy` header names; `/privacy` shows the Advertising
   section; the nav has no Donate.
5. In AdSense, under Privacy & messaging, create and publish the European
   regulations message (EEA, the UK and Switzerland), in English and French.
   The privacy page states that Google asks for consent there.
6. Request the site review in AdSense. It can take days or weeks. Until the
   site is approved, the tags are in place and no ads show.
7. Once approved, choose the formats. The site's look is a plain register, so
   start narrow: either Auto ads with in-page ads only (vignettes and side
   rails off) or Auto ads off and one display unit whose id goes in
   `ADSENSE_SLOT`.
8. Under Blocking controls and the Ad review center, block advertisers that
   sell job offers or immigration services if they appear. Employers may not
   charge workers for an LMIA, and an ad offering one beside these records
   would mislead the people the site serves.
9. After the review crawl, check the WAF events for Google's ad crawlers
   (`Mediapartners-Google`, `AdsBot-Google`). Cloudflare documents AdsBot in
   "Advertising & Marketing"; if the AdSense crawler shows another category
   and was challenged, add that category to `verified_categories` and apply
   the rules again.

## Switching ads off

Set `ADSENSE_CLIENT` to `""` and deploy. The ad script, the nonce policy, the
Quebec notice and the ad sections of the privacy page go; `/ads.txt` answers
404; Donate returns to the nav. Change `PRIVACY_REVISED` with it.
