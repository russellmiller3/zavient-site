"""Free monthly trend snapshot of what US AI/ML job ads name: for each term (AI models, open versus closed models,
software such as PyTorch, kinds of AI work), the number of ads posted within 30, 60, 90 and 120 days whose job title
is an AI/ML title and whose text contains the term, from jobspipe's free count endpoint (treg
jobspipe.jobs.search.count). Counts are approximate (the endpoint says so) and ads drop out when jobs close, so compare
shares within one snapshot, and build the trend from one snapshot per month. Writes mention-counts/<date>.json.
Usage: python3 mention_counts.py [YYYY-MM-DD]"""
import datetime, json, pathlib, subprocess, sys

TITLES = ["ai engineer", "machine learning", "ml engineer", "llm", "generative ai", "applied scientist", "ai architect",
          "forward deployed", "data scientist", "ai product", "ai research", "deep learning", "mlops", "artificial intelligence"]
TERMS = {  # group -> {label: words matched in the ad text; any one phrase, its words in any order}
    "closed models": {"Claude": ["claude"], "Anthropic": ["anthropic"], "OpenAI": ["openai"], "ChatGPT": ["chatgpt"],
                      "Gemini": ["gemini"], "Copilot": ["copilot"]},
    "open models": {"Llama": ["llama"], "Mistral": ["mistral"], "DeepSeek": ["deepseek"], "Qwen": ["qwen"],
                    "open-source LLM": ["open source llm"], "open-weight": ["open weight"]},
    "software": {"PyTorch": ["pytorch"], "TensorFlow": ["tensorflow"], "Hugging Face": ["hugging face"],
                 "LangChain": ["langchain"], "LlamaIndex": ["llamaindex"], "vLLM": ["vllm"], "Databricks": ["databricks"],
                 "Snowflake": ["snowflake"], "MCP": ["model context protocol"]},
    "kinds of work": {"RAG": ["retrieval augmented generation"], "fine-tuning": ["fine tuning"], "agentic": ["agentic"],
                      "evals": ["evals"], "computer vision": ["computer vision"], "forecasting": ["forecasting"]},
}
DAYS = (30, 60, 90, 120)


def count(words, days):
    body = {"job_title_or": TITLES, "job_country_code_or": ["US"], "posted_at_max_age_days": days}
    if words:
        body["description_or"] = words
    out = subprocess.run(["treg", "--json", "call", "jobspipe.jobs.search.count", "--method", "POST", "--data", json.dumps(body)],
                         capture_output=True, text=True, timeout=120).stdout
    r = json.loads(out[out.index("{"):])
    r = r.get("result", r)
    return {"ads": r.get("rows"), "approx": bool(r.get("rows_approximate")), "capped": (r.get("rows") or 0) >= 10000}


date = sys.argv[1] if len(sys.argv) > 1 else datetime.date.today().isoformat()
snap = {"date": date, "source": "jobspipe free count endpoint via treg", "titles": TITLES, "country": "US",
        "note": "ads with an AI/ML job title whose text names the term; approximate; older windows lose closed jobs",
        "groups": {g: {label: {str(d): count(words, d) for d in DAYS} for label, words in terms.items()} for g, terms in TERMS.items()}}
out_dir = pathlib.Path(__file__).parent / "mention-counts"
out_dir.mkdir(exist_ok=True)
(out_dir / f"{date}.json").write_text(json.dumps(snap, indent=1) + "\n")
for g, terms in snap["groups"].items():
    print(g + ":")
    for label, w in terms.items():
        print(f"   {label:18s} " + "  ".join(f"{d}d {w[str(d)]['ads']:>6}" for d in DAYS))
