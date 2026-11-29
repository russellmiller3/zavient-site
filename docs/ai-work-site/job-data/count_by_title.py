"""Free per-title counts from jobspipe's count endpoint, so a total above its 10,000-row cap can be estimated: for each
AI/ML job title phrase, US ads posted within 30, 60, 90 and 120 days. Titles overlap (one ad can match two), so the sum
is an upper bound. Writes counts to count_by_title.json beside this file and prints a table.
Usage: python3 count_by_title.py"""
import json, pathlib, subprocess

TITLES = ["ai engineer", "machine learning", "ml engineer", "llm", "generative ai", "applied scientist", "ai architect",
          "forward deployed", "data scientist", "ai product", "ai research", "deep learning", "mlops", "artificial intelligence"]
DAYS = (30, 60, 90, 120)


def count(title, days):
    body = {"job_title_or": [title], "job_country_code_or": ["US"], "posted_at_max_age_days": days}
    out = subprocess.run(["treg", "--json", "call", "jobspipe.jobs.search.count", "--method", "POST", "--data", json.dumps(body)],
                         capture_output=True, text=True, timeout=120).stdout
    r = json.loads(out[out.index("{"):])
    r = r.get("result", r)
    return {"rows": r.get("rows"), "approx": r.get("rows_approximate")}


table = {t: {d: count(t, d) for d in DAYS} for t in TITLES}
(pathlib.Path(__file__).parent / "count_by_title.json").write_text(json.dumps(table, indent=1) + "\n")
for t, row in table.items():
    print(f"{t:24s}", "  ".join(f"{d}d {row[d]['rows']:>6}{'~' if row[d]['approx'] else ''}" for d in DAYS))
print("sum (upper bound):", "  ".join(f"{d}d {sum(table[t][d]['rows'] or 0 for t in TITLES)}" for d in DAYS))
