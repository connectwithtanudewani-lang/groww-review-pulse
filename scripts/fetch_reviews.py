"""Collect public Groww reviews from Google Play for the last N weeks (default 12).

    pip install google-play-scraper
    python scripts/fetch_reviews.py --weeks 12 --out data/groww_reviews.csv

Reads newest-first until it passes the cutoff date. Keeps review id, date, rating,
helpful count, app version and text. Reviewer names and photos are never saved.
Runs every Monday from .github/workflows/refresh-reviews.yml.
"""
import argparse
import csv
import os
import time
from datetime import datetime, timedelta, timezone

from google_play_scraper import Sort, reviews

APP_ID = "com.nextbillion.groww"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--weeks", type=int, default=12)
    ap.add_argument("--out", default="data/groww_reviews.csv")
    ap.add_argument("--max", type=int, default=20000, help="safety cap on reviews read")
    a = ap.parse_args()

    cutoff = datetime.now(timezone.utc) - timedelta(weeks=a.weeks)
    rows, token, seen, pages = [], None, set(), 0
    while len(seen) < a.max:
        for attempt in range(4):
            try:
                batch, token = reviews(APP_ID, lang="en", country="in", sort=Sort.NEWEST,
                                       count=200, continuation_token=token)
                break
            except Exception as e:  # transient Play errors: back off and retry
                print(f"page {pages}: {e!r}, retrying")
                time.sleep(3 * (attempt + 1))
        else:
            raise SystemExit("Google Play kept failing; aborting without overwriting the CSV.")
        pages += 1
        if not batch:
            break
        oldest = None
        for r in batch:
            at = r["at"].replace(tzinfo=timezone.utc)
            oldest = at if oldest is None or at < oldest else oldest
            if at < cutoff or r["reviewId"] in seen or not (r.get("content") or "").strip():
                continue
            seen.add(r["reviewId"])
            rows.append({
                "review_id": r["reviewId"],
                "date": at.strftime("%Y-%m-%d"),
                "rating": r["score"],
                "helpful_count": r.get("thumbsUpCount") or 0,
                "app_version": r.get("reviewCreatedVersion") or "",
                "text": " ".join(r["content"].split()),
            })
        print(f"page {pages}: {len(rows)} kept, oldest on page {oldest:%Y-%m-%d}")
        if oldest and oldest < cutoff or token is None:
            break
        time.sleep(0.5)

    if len(rows) < 100:
        raise SystemExit(f"Only {len(rows)} reviews collected; refusing to overwrite the CSV.")
    rows.sort(key=lambda r: r["date"], reverse=True)
    os.makedirs(os.path.dirname(a.out) or ".", exist_ok=True)
    with open(a.out, "w", newline="", encoding="utf-8") as fh:
        w = csv.DictWriter(fh, fieldnames=list(rows[0]))
        w.writeheader()
        w.writerows(rows)
    print(f"wrote {len(rows)} reviews, {rows[-1]['date']} to {rows[0]['date']} -> {a.out}")


if __name__ == "__main__":
    main()
