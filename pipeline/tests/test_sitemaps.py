import json
import xml.etree.ElementTree as ET

import pytest

from lmia_pipeline import config, export_static, status
from lmia_pipeline.db import set_meta, upsert_employer

NS = {"sm": export_static.SITEMAP_NS}
BASE = "https://lmiawatch.ca"
NOW = "2026-10-12T00:00:00Z"


def add_rows(conn, eid: str, periods: list[str], list_name: str = "positive") -> None:
    for period in periods:
        conn.execute("INSERT INTO esdc_records (list, period, employer_id, employer_raw, province, lmias, positions, "
                     "resource_id, row_hash) VALUES (?, ?, ?, 'raw', 'BC', 1, 1, 'r', ?)",
                     (list_name, period, eid, f"{eid}-{list_name}-{period}"))


def seed(conn, n: int) -> list[str]:
    ids = [upsert_employer(conn, f"Employer {i:03d} Ltd", "BC", source="esdc_positive", city="Kelowna", now=NOW)
           for i in range(n)]
    # Five records each, so the sitemap offers every profile whatever year the tests run in.
    for eid in ids:
        add_rows(conn, eid, ["2019Q1", "2019Q2", "2019Q3", "2019Q4", "2020Q1"])
    status.recompute(conn, now=NOW)
    return sorted(ids)


def parse(path):
    root = ET.parse(path).getroot()  # raises on malformed XML
    return root


def locs(root, tag):
    return [(e.findtext("sm:loc", namespaces=NS), e.findtext("sm:lastmod", namespaces=NS))
            for e in root.findall(f"sm:{tag}", NS)]


def test_parts_respect_the_limit_and_the_index_lists_them(conn, tmp_path):
    ids = seed(conn, 3)
    conn.execute("UPDATE employers SET updated_at = '2026-10-15T03:00:00Z' WHERE id = ?", (ids[2],))
    counts = export_static.write_sitemaps(conn, tmp_path, BASE + "/", "2026-10-12", max_urls=5)

    # 8 fixed pages, the feeds and watchlist pages and 3 profiles, five to a file.
    assert counts == {"sitemap_files": 3, "sitemap_urls": 13}
    parts = [locs(parse(tmp_path / "sitemaps" / f"sitemap-{n}.xml"), "url") for n in (1, 2, 3)]
    assert [len(p) for p in parts] == [5, 5, 3]
    assert not (tmp_path / "sitemaps" / "sitemap-4.xml").exists()

    flat = [entry for part in parts for entry in part]
    urls = [u for u, _ in flat]
    assert urls[:8] == [BASE + p for p in export_static.SITEMAP_PAGES]
    assert urls[8:10] == [BASE + "/feeds", BASE + "/watchlist"]
    assert urls[10:] == [f"{BASE}/employers/{i}" for i in ids]
    assert len(set(urls)) == len(urls)
    assert all("?" not in u for u in urls)

    lastmod = dict(flat)
    assert lastmod[BASE + "/"] == "2026-10-12" and lastmod[BASE + "/data"] == "2026-10-12"
    # Pages that change only with the code carry no date at all.
    assert lastmod[BASE + "/methodology"] is None and lastmod[BASE + "/corrections"] is None
    assert lastmod[BASE + "/cite"] is None
    assert lastmod[f"{BASE}/employers/{ids[0]}"] == "2026-10-12"
    assert lastmod[f"{BASE}/employers/{ids[2]}"] == "2026-10-15"
    assert lastmod[BASE + "/feeds"] == "2026-10-12" and lastmod[BASE + "/watchlist"] is None

    index = parse(tmp_path / "sitemaps" / "index.xml")
    assert index.tag == f"{{{export_static.SITEMAP_NS}}}sitemapindex"
    # Parts are named at the site root, where the Worker serves them.
    assert locs(index, "sitemap") == [
        (f"{BASE}/sitemap-1.xml", "2026-10-12"),
        (f"{BASE}/sitemap-2.xml", "2026-10-12"),
        (f"{BASE}/sitemap-3.xml", "2026-10-15"),
    ]


def test_full_size_split():
    # The live profile count: 168,000 profiles plus the fixed pages fit in four files.
    entries = list(range(168_000 + len(export_static.SITEMAP_PAGES)))
    chunks = export_static.sitemap_chunks(entries)
    assert [len(c) for c in chunks] == [50_000, 50_000, 50_000, 18_008]
    assert export_static.sitemap_chunks(list(range(50_000))) == [list(range(50_000))]


def test_lastmod_accepts_dates_only():
    assert export_static._lastmod("2026-10-12T09:10:00Z") == "2026-10-12"
    assert export_static._lastmod("2026-10-12") == "2026-10-12"
    assert export_static._lastmod(None) is None
    assert export_static._lastmod("") is None
    assert export_static._lastmod("pending") is None


def test_static_export_writes_the_sitemaps(conn, tmp_path, monkeypatch):
    monkeypatch.setattr(config, "SITE_URL", BASE)
    ids = seed(conn, 3)
    counts = export_static.export_static(conn, tmp_path / "static")
    assert counts["sitemap_files"] == 1 and counts["sitemap_urls"] == 14
    part = parse(tmp_path / "static" / "sitemaps" / "sitemap-1.xml")
    assert part.tag == f"{{{export_static.SITEMAP_NS}}}urlset"
    urls = [u for u, _ in locs(part, "url")]
    # The three British Columbia employers fill one page of the province's directory.
    assert urls == [BASE + p for p in export_static.SITEMAP_PAGES + ["/feeds", "/watchlist"]] +         [f"{BASE}/employers/{i}" for i in ids] + [BASE + "/places/bc/employers"]
    assert dict(locs(part, "url"))[BASE + "/places/bc/employers"] == "2026-10-12"
    text = (tmp_path / "static" / "sitemaps" / "index.xml").read_text(encoding="utf-8")
    assert text.startswith('<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex ')
    assert f"<loc>{BASE}/sitemap-1.xml</loc>" in text


@pytest.mark.parametrize("last_seen, records, pending, findings, expected", [
    ("2024-03-31", 1, 0, 0, True),    # newest record two years before the data's year
    ("2023-12-31", 1, 0, 0, False),   # three years before: out
    ("2026-06-30", 1, 0, 0, True),
    ("2019-06-30", 5, 0, 0, True),    # old, but five records
    ("2019-06-30", 4, 0, 0, False),
    ("2015-12-31", 1, 1, 0, True),    # a pending posting
    ("2015-12-31", 1, 0, 1, True),    # an IRCC finding
    (None, 0, 0, 0, False),
    ("", 1, 0, 0, False),
])
def test_which_profiles_are_offered_to_search_engines(last_seen, records, pending, findings, expected):
    assert export_static.profile_indexed(last_seen, records, pending, findings, 2026) is expected


def test_thin_old_profiles_leave_the_sitemap_and_carry_noindex(conn, tmp_path, monkeypatch):
    monkeypatch.setattr(config, "SITE_URL", BASE)
    recent = upsert_employer(conn, "Recent One Ltd", "BC", source="esdc_positive", now=NOW)
    old = upsert_employer(conn, "Old One Ltd", "BC", source="esdc_positive", now=NOW)
    old_many = upsert_employer(conn, "Old Many Ltd", "BC", source="esdc_positive", now=NOW)
    old_refused = upsert_employer(conn, "Old Refused Ltd", "BC", source="esdc_negative", now=NOW)
    add_rows(conn, recent, ["2024Q2"])
    add_rows(conn, old, ["2023Q4"])
    add_rows(conn, old_many, ["2016Q1", "2016Q2", "2016Q3", "2016Q4", "2017Q3"])
    add_rows(conn, old_refused, ["2021Q1", "2021Q2"], list_name="negative")
    status.recompute(conn, now=NOW)
    set_meta(conn, "data_as_of", "2026-12-13")

    assert export_static.indexed_ids(conn, "2026-12-13") == {recent, old_many}
    # The window moves with the data's year: in 2027, 2024 falls out.
    assert export_static.indexed_ids(conn, "2027-01-02") == {old_many}

    counts = export_static.export_static(conn, tmp_path / "static")
    assert counts["profiles_indexed"] == 2
    part = (tmp_path / "static" / "sitemaps" / "sitemap-1.xml").read_text(encoding="utf-8")
    assert f"/employers/{recent}<" in part and f"/employers/{old_many}<" in part
    assert f"/employers/{old}<" not in part and f"/employers/{old_refused}<" not in part

    def profile(eid):
        shard = json.loads((tmp_path / "static" / "profiles" / f"{export_static.shard_key(eid)}.json").read_text(encoding="utf-8"))
        return shard[eid]

    assert profile(old)["noindex"] is True and profile(old_refused)["noindex"] is True
    assert "noindex" not in profile(recent) and "noindex" not in profile(old_many)
    # Every profile is still written, and the directory still lists all four.
    directory = json.loads((tmp_path / "static" / "directory" / "bc" / "1.json").read_text(encoding="utf-8"))
    assert {r["id"] for r in directory["rows"]} == {recent, old, old_many, old_refused}
