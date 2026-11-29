"""Free counts from jobspipe's count endpoint (treg jobspipe.jobs.search.count), used to price a full job-ad database
before buying rows. Prints, for US ads with AI/ML job titles (the fetch_sample.py title list), the count posted within
30, 60, 90, 120 and 365 days, and the same counts for any extra filter given as JSON. The endpoint caps at 10,000
rows and marks short counts as approximate.
Usage: python3 count_ads.py ['{"description_or": ["pytorch"]}']"""
import json, subprocess, sys

TITLES = ["ai engineer", "machine learning", "ml engineer", "llm", "generative ai", "applied scientist", "ai architect",
          "forward deployed", "data scientist", "ai product", "ai research", "deep learning", "mlops", "artificial intelligence"]
extra = json.loads(sys.argv[1]) if len(sys.argv) > 1 else {}


def count(days, body_extra):
    body = {"job_title_or": TITLES, "job_country_code_or": ["US"], "posted_at_max_age_days": days, **body_extra}
    out = subprocess.run(["treg", "--json", "call", "jobspipe.jobs.search.count", "--method", "POST", "--data", json.dumps(body)],
                         capture_output=True, text=True, timeout=120).stdout
    d = json.loads(out[out.index("{"):])
    r = d.get("result", d)
    return r.get("rows"), r.get("rows_approximate"), r.get("new_jobs_credits"), (d.get("_treg") or {}).get("http_status")


for days in (30, 60, 90, 120, 365):
    print(days, "days:", count(days, extra))
