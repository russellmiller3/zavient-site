# What a database of recent AI job ads costs (priced 28 Nov 2026)

Russell, 28 Nov 2026: "price out build db of all the recent job ads over last few months to show trends around types
of work, software packages like pytorch, models, closed vs open source etc". All counts below are free counts read
today from the providers' count endpoints through treg; scripts `count_ads.py` and `count_by_title.py` (output in
`count_by_title.json`).

## How many ads there are

US ads whose job title matches one of 14 AI and machine-learning title phrases (the `fetch_sample.py` list), as the
jobspipe index holds them today. Titles overlap, so the sum is an upper bound.

| Posted within | Ads (upper bound) |
|---|---|
| 30 days | 18,693 |
| 60 days | 30,811 |
| 90 days | 36,395 |
| 120 days | 38,176 |

The index thins with age: about 18,700 ads in the last 30 days but about 1,800 posted 90 to 120 days ago. Ads drop out
when jobs close, so older months are undercounted. Month-to-month counts from one pull are therefore biased; shares
within a month (for example the share of AI ads naming PyTorch) are safer, and a true time series needs a pull each
month going forward.

Word counts inside ads are free too: ads naming PyTorch number about 3,294 in 30 days, 5,524 in 60, 6,819 in 90 and
7,174 in 120 (approximate counts).

## Providers and prices (per ad returned)

| Provider | Price per ad | Coverage check (US "AI engineer" ads, 30 days) | History |
|---|---|---|---|
| jobspipe | $0.00196 to $0.00392 | 3,454 (title words in any order) | open ads only, about 4 months |
| Hirebase | $0.0015 | 2,657 (exact title phrase; employer career pages only) | open ads; closed-job feed covers 14 days |
| TheirStack | $0.02 | not counted | recent ads |

No provider reachable through treg sells an archive of closed ads. Archives with years of history (Lightcast, LinkUp,
Revelio Labs) sell by enterprise contract with no public price. Indeed Hiring Lab's free data gives only the AI share
of all ads, not per-ad detail.

## Three ways to build it

| Option | What you get | One-time | Monthly |
|---|---|---|---|
| A. Free counts only | Monthly counts of ads naming each term (PyTorch, Claude, Llama, fine-tuning ...), from the free count endpoint | $0 | $0 |
| B. Buy every ad, jobspipe | Every ad's text, employer, pay and tags; counts by employer, co-mentions, pay by skill | $75 to $150 (38,176 ads) | $37 to $73 (about 18,700 new ads) |
| C. Monthly sample, jobspipe (today's method) | The newest 3,000 ads each month, recounted by `mentions.py` | none | $6 to $12 |

Recommendation: A plus C. A gives the trend lines for free; C keeps per-employer detail and pay at a tenth of B's cost.
Buy B only when a data story needs every ad (for example pay by skill across all employers). The treg balance on
28 Nov 2026 was $19.44, enough for C but not for B.
