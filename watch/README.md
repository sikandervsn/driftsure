# Driftsure speed watch

Tells you when your code **really** became slower, **since which commit**, and **how sure** that is. It works on GitHub's ordinary shared runners, where the same unchanged code can take twice as long from one run to the next.

> ### 1 speed test got slower
>
> | Change | Speed test | Before → now | Most likely since | How sure |
> |---|---|---|---|---|
> | 🔴 **17% slower** | `parse`<br>▁▂▁▂▁▁▁▁▁▁▁▁▂▁▁▁▁▁▁▁██▇ | 115 us/op → 135 us/op | `154f7d6` Ignore spaces around the fields<br>2 runs ago | 95% |

*(A real comment from our own trial on GitHub's computers. The slowdown had been put into that commit on purpose; the add-on did not know that.)*

* **No threshold to guess.** Driftsure learns from your history how much each speed test usually moves.
* **No alarm for a single slow run.** A disturbance passes, a real change stays.
* **Notices slow creeping.** Ten steps of 2% make 22%. No single one is an alarm, but together they are told.
* **Names the commit**, and the other candidates when it is not certain.
* **Your code stays with you.** Our service receives the measured numbers, their units, the name of the processor and ten numbers about how fast the computer was. Never the names of your speed tests, your commits or your code. It does not store the numbers. For your dashboard it keeps the result of each run for 90 days: project, time, how many changed and by how much.
* **No key to keep.** GitHub itself confirms which repository is asking. Your projects and alarms are on [your page at Driftsure](https://driftsure.pages.dev).
* **It never blocks you.** If our service cannot be reached, the run goes on and the next one catches up.
* **Takes over your history** from [github-action-benchmark](https://github.com/benchmark-action/github-action-benchmark): same names of the settings, same file.

## How good is it?

Tested on 37 speed tests of the Go standard library that Driftsure had never seen, on 239 of GitHub's computers. The rules were written down before, and it was evaluated once.

| With 60 and more known runs | False alarms per 1,000 results | Slowdowns of 5% noticed | of 10% | of 20% |
|---|---|---|---|---|
| **Driftsure** | **0.3** | **90%** | **97%** | **98%** |
| github-action-benchmark, 200% (its standard) | 10.7 | 4% | 4% | 5% |
| github-action-benchmark, 120% | 250 | 85% | 89% | 94% |
| github-action-benchmark, 110% | 332 | 98% | 99% | 99% |
| Apache Otava 0.8.1, settings of Nyrkiö's add-on | 17.2 | 3% | 11% | 38% |
| *Otava with Driftsure's way of measuring* | 7.2 | 68% | 98% | 99% |

Much of this comes from the way of measuring, as the last line shows. The slowdowns were calculated into real measurements. Driftsure nearly always missed one of the 37 speed tests, and Nyrkiö's own service was not tested. The add-on in the test had the same judging program inside that now runs in our service.

## Start

The short way: sign in at [driftsure.pages.dev](https://driftsure.pages.dev), choose your project and your language, and GitHub opens with the finished file. Or write it yourself:

```yaml
name: Speed
on:
  push: { branches: [main] }
permissions:
  contents: write          # to keep the history in a branch, and to comment on commits
  id-token: write          # GitHub confirms to our service which repository is asking
jobs:
  speed:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
        with: { persist-credentials: false }     # the key stays out of reach of your programs
      - uses: sikandervsn/driftsure/watch@v1.4.0
        with:
          tool: go
          command: go test -run '^$' -bench . -benchtime=50ms ./...
          github-token: ${{ secrets.GITHUB_TOKEN }}
          gh-pages-branch: speed-history
          auto-push: true
          comment-on-alert: true
```

The history is kept in the branch `speed-history`, which is made by itself. Only `gh-pages` has to exist already, because GitHub can publish that one as a website.

The first 9 runs are only collected. From the 10th run on Driftsure looks for changes. While it knows only a few runs, it asks for clearer proof.

### Five short rounds instead of one long one

This is what makes the difference. Set `command`, not only `output-file-path`, and keep **each round short**: Driftsure runs the command five times, takes the best round of every speed test, and measures the computer itself in between. Five rounds of 50 ms take no longer than one of 250 ms, but on GitHub's computers the usual noise falls from about 30% to about 2%.

| `tool` | Short rounds |
|---|---|
| `go` | `go test -run '^$' -bench . -benchtime=50ms ./...` |
| `cargo` (Criterion) | `cargo bench -- --output-format bencher --warm-up-time 0.1 --measurement-time 0.3` |
| `pytest` | `pytest bench.py --benchmark-max-time=0.1 --benchmark-json=out.json`, with `output-file-path: out.json` |
| `googlecpp` | `./bench --benchmark_format=json --benchmark_min_time=0.05s` |
| `catch2`, `benchmarkjs`, `julia`, `jmh`, `benchmarkdotnet` | the shortest setting of the tool; it writes the same output as for github-action-benchmark |
| `customSmallerIsBetter`, `customBiggerIsBetter` | anything that prints `[{"name": "Load time", "unit": "ms", "value": 125}]` |

Build before, in a step of its own, so that the rounds only measure.

### Measuring and writing in two jobs

`contents: write` stores the history, and GitHub cannot limit that right to one branch. If your speed tests use many foreign packages, measure in a job without any rights: `command` with `save-measurement: speed.json`. Hand the file to a second job, which has the rights and uses `measurement: speed.json` instead of `command`. It runs none of your programs. [The complete file](https://driftsure.pages.dev/docs#safe). What you lose: a strange result cannot be measured a second time at once. The exam above was done with one job.

### Pull requests

Run it with `on: pull_request` too. A pull request is compared with the history of the main branch and never stored. One measurement is a first sign, not a proof; if something stands out, Driftsure measures five more rounds before it says so. For comments add `pull-requests: write` to the permissions. Pull requests from forks are not judged, because GitHub gives them no pass for our service; after merging they are.

## Coming from github-action-benchmark

Change the line `uses:`. The history is continued in the same file and stays readable for the other tool. Old changes in it are shown, but cause no alarm. If you also set `command`, Driftsure measures in its better way from then on; because these numbers cannot be compared with the old ones, it collects 9 new runs first.

Different on purpose: `alert-threshold` and `fail-threshold` are accepted but not needed. Use `smallest-change` to say which changes do not matter to you.

## Settings

| Setting | Meaning | Usually |
|---|---|---|
| `tool` | which program measures, see above | required |
| `command` | what has to be run to measure once | |
| `rounds` | how many times | `5` |
| `output-file-path` | the file with the results, if the command does not print them or if you measure yourself | |
| `save-measurement`, `measurement` | the file between two jobs, see above | |
| `smallest-change` | smaller changes are not reported | `3%` |
| `name` | name of this group of speed tests; use a different one for every group | `Benchmark` |
| `github-token` | to push the history and to comment | |
| `auto-push` | push the history right away | `false` |
| `gh-pages-branch`, `benchmark-data-dir-path` | where the history is | `gh-pages`, `dev/bench` |
| `gh-repository`, `skip-fetch-gh-pages` | another repository for the history; do not fetch first | |
| `external-data-json-path`, `save-data-file` | keep the history in a file instead; `false`: only look | |
| `max-items-in-chart` | keep only the latest runs; Driftsure looks at the last 300 | all |
| `comment-on-alert`, `comment-always`, `alert-comment-cc-users` | when to comment, and who is mentioned | `false` |
| `fail-on-alert` | let the job fail when something became slower | `false` |
| `ref` | the commit that was measured, if it is another one | |

Outputs: `slower` and `faster`, the number of speed tests with news.

## What it stores

Each run adds one entry to `data.js` in your branch: the commit (as in github-action-benchmark, but without mail addresses), the results, the name of the processor, ten small numbers that say how fast the computer was, and the version of the runner image. What was already reported is remembered there too.

## Prices

Public projects: free, 30,000 looks a month. Private repositories: 500 looks a month to try, then $5 a month (100,000 looks), $10 a month (300,000 looks) or $29 a month (1,000,000 looks) for all repositories of one owner. One look is one speed test in one run.

## Limits

* Slow creeping is looked for from the 60th run on, by comparing the newest 20 with the oldest 20 of the last 300 runs. It is told from 8% on. Where it began is not named. New software on GitHub's computers can look the same.
* It needs 10 runs to begin with, and three slow runs before it raises an alarm. A pull request gives a first sign earlier.
* If you only pass a file (`output-file-path` without `command`), each speed test was measured once, and the noise of the shared computers stays in it. Driftsure then finds large changes, but misses many small ones and is wrong more often in the first weeks.
* It compares runs measured in the same way. After a change of `rounds`, or of the measuring program's own settings, the numbers mean something else.
* A new version of GitHub's runner image can change the speed as well. When both happen in the same run, the report says so.
* Speed tests that copy many small pieces of memory can jump so much from computer to computer that Driftsure misses small slowdowns in them (2 of the 37 in the exam).
* Tried on Linux, macOS and Windows runners. The noise was studied on GitHub's Linux computers only.

## Credits and licence

© 2026 sikandervsn. Free to use together with the Driftsure service, but not open source: see [LICENSE](LICENSE). The program that judges runs on our server and is not part of this add-on.

Driftsure learned from public measurements, used under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) and processed further:

* Diego Elias Costa, Michele Tucci, Luca Traini, Daniele Di Pompeo, Thomas Bach, Francois Farquet, David Daly, Simon Eismann, Petr Tůma, Vittorio Cortellessa, Andre van Hoorn: *Replication package for the paper "Evaluating Change Point Detection Methods for Software Performance Regression Analysis"*, 2026, [doi:10.5281/zenodo.18889836](https://doi.org/10.5281/zenodo.18889836)
* Mohamed Bilel Besbes, Diego Elias Costa: *Exploring Statistical Change Point Detection Techniques for Performance Anomaly Detection at Mozilla*, 2026, [doi:10.5281/zenodo.20382322](https://doi.org/10.5281/zenodo.20382322)

The names of the settings and the format of the history come from [github-action-benchmark](https://github.com/benchmark-action/github-action-benchmark) (MIT licence, © its authors). The program itself is written anew and contains none of its code.
