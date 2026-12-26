# Driftsure: is this pull request slower?

GitHub's shared computers differ so much that the same code can take twice as long from one run to the next. So this add-on does not compare with old numbers. It builds the version **before** your pull request too, and measures both **in turns on the same computer**.

> ### 1 speed test is slower
>
> | Verdict | Speed test | Before → this pull request | The change lies |
> |---|---|---|---|
> | 🔴 **17% slower** | `parse` | 101 us/op → 118 us/op | between +10.7% and +22.8% |

* **Runs entirely in your own job.** It needs no server and no history, and it works also for pull requests from forks.
* **Four honest answers:** slower, faster, no difference, or *too noisy to say*.
* **Looks twice.** What stands out is measured again, and only what shows up both times is reported.
* **Fair to both.** The order changes every time, and both folders have paths of equal length.

## Start

```yaml
name: Speed
on: pull_request
permissions:
  contents: read
  pull-requests: write     # only for the comment
jobs:
  speed:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
        with: { persist-credentials: false }     # the key stays out of reach of your programs
      - uses: sikandervsn/driftsure@v1.4.0
        with:
          tool: pytest
          build: python -m venv .venv && .venv/bin/pip install -q -e . pytest-benchmark
          command: .venv/bin/python -m pytest benchmarks --benchmark-max-time=0.1 --benchmark-min-rounds=3 --benchmark-json=out.json
          output-file-path: out.json
          github-token: ${{ secrets.GITHUB_TOKEN }}
          comment-on-alert: true
```

`build` runs once in each of the two folders, `command` at least 22 times in all, so keep it short: many short rounds are better than a few long ones. Works with `cargo` (Criterion with `--output-format bencher`), `go`, `pytest`, `googlecpp`, `catch2`, `benchmarkjs`, `julia`, `jmh`, `benchmarkdotnet`, and anything that prints `[{"name": "Load time", "unit": "ms", "value": 125}]` (`customSmallerIsBetter`, `customBiggerIsBetter`).

Settings: `pairs` (10), `smallest-change` (3%), `fail-on-alert`, `comment-always`, `name`. Outputs: `slower`, `faster`, `tests-changed`.

`@v1.4.0` is one fixed version. Safer still is its full commit number, see [SECURITY.md](SECURITY.md). Use `pull_request`, never `pull_request_target`: the check runs the code of the pull request.

## Tested

On GitHub's shared computers, 25 December 2026:

| | Runs | Result | Time |
|---|---|---|---|
| Nothing changed, small project, 4 speed tests | 10 | no false alarm | 13 s |
| Nothing changed, 18 Python speed tests of [coodie](https://github.com/scylladb/coodie) | 20 | no false alarm in 360 verdicts, but 196 of them were "too noisy to say" | about 9 min |
| One speed test really about 17% slower, small project | 10 | found in 9, "too noisy to say" in 1 | 25 s |

We also tried 28,000 made-up pull requests without a change and with seven kinds of noise, also very ugly ones: 1 false alarm. [How the rule works](https://driftsure.pages.dev/results#rules)

So it rarely cries wolf, but it does not see everything: with very jumpy speed tests it often cannot decide.

## Limits

* It answers "is this pull request slower than the version before it?", not "since when did we become slower?". Many small steps of 2% each stay below its limit. The [speed watch](watch) looks for those.
* It takes twenty times one round, plus one more build. For speed tests that need minutes it is too slow.
* If the version before cannot be built or measured, it says so and the job goes on.
* The new and the old version each run their own speed tests. If a pull request changes the speed test itself, the comparison means little. The report then says so and names the changed files and missing speed tests. It recognises them by name, by your `command` and by usual ways to write speed tests, so it can overlook one.

## The other add-ons

* [Speed watch](watch): follows your speed tests over weeks and names the commit that made them slower.
* [Night watch](night): asks your AI your own questions every night and says when the answers became worse.

Both ask the Driftsure service for the judgement, and [driftsure.pages.dev](https://driftsure.pages.dev) writes the file for you.

## Licence

[MIT](LICENSE) for this add-on and the night watch. The speed watch has [its own licence](watch/LICENSE). The names of the settings and of the results follow [github-action-benchmark](https://github.com/benchmark-action/github-action-benchmark) (MIT); the program itself is written anew and contains none of its code.
