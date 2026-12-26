# Driftsure night watch

Runs your AI test every night and tells you one thing: **are the answers really worse, since which night, and at which questions?** When it was only chance, it stays quiet.

> **🔴 Support bot: 5 usually right questions fail since Thursday, 14 January**
>
> Usually 94 of 100 questions are right (90 to 99). On Thursday, 14 January it was 90.
> Chance alone does something like this less than once in 5,000 nights.

*(Written by the night watch for a pretend customer.)*

* **One ticket for one problem.** It names the first bad night, the questions, the commits in between, and whether the name of the model has changed. It closes itself when everything is usual again.
* **Red only in the night in which something became worse**, not on every wrong answer.
* **Cost, length and time** of the answers are watched as well.
* **Your questions stay with you.** Our service receives only counts: how often each question was right in each night, when that was, and what the nights cost. Never a question, an answer, a topic, the name of your model or your code. It does not store them. For your dashboard it keeps the result of each night for 90 days.
* **No key to keep.** GitHub itself confirms which repository is asking.
* **It never blocks you.** If our service cannot be reached, the night is stored and the next one catches up.

## Start

```yaml
name: Night watch
on:
  schedule: [{ cron: '30 1 * * *' }]     # 1:30 at night, UTC
  workflow_dispatch:                      # and by hand
permissions:
  contents: write          # keeps the history in a branch of your repository
  issues: write            # opens and closes the ticket
  id-token: write          # GitHub confirms to our service which repository is asking
jobs:
  night:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
        with: { persist-credentials: false }     # the key stays out of reach of your programs
      - uses: sikandervsn/driftsure/night@v1.4.0
        with:
          command: npx promptfoo@0.128.0 eval -o results.json
          results: results.json
        env:
          OPENAI_API_KEY: ${{ secrets.OPENAI_API_KEY }}
```

It reads the results of promptfoo, pytest and DeepEval (JUnit XML), CSV and JSON lines. In the first week it only learns, and says so ("night 3 of 7").

## How good is it?

| The same nights | False alarms in 1,000 usual nights | Model secretly pressed to 4 bits: noticed within a week |
|---|---|---|
| **Night watch** | **0.5** | **88%** |
| Red on any failure (usual today) | 981 | always red anyway |
| 5 points below average | 56 | 26% * |
| Control chart | 9 | 12% * |

100 questions, a real AI, 64,680 usual nights put together from its real answers. * With the best possible limit for as few false alarms as the night watch. We have not compared ourselves with paid services, and nobody outside has used it yet: tell us [what goes wrong](https://github.com/sikandervsn/driftsure/issues).

**Ask 100 questions, better 300.** With 30 you notice only big damage. Failed questions are asked three more times, so about 11 to 13% more answers have to be paid.

## Settings

| Name | What it does |
|---|---|
| `command` | Your own test. Leave it out if it runs in a step before |
| `results` | The file with the results. Needed |
| `again` | How often a failed question is asked again. Usual: 3. 0 switches it off |
| `again-command` | Only for other tools than promptfoo, for example `pytest --lf --lfnf=none --junitxml=results.xml` |
| `name` | Two tests in one repository need two names |
| `ticket`, `fail-on-alert` | `false` switches the ticket or the red job off |
| `branch`, `history-file` | Where the history is kept. Usual: a branch called `night-watch` |

Up to 2,000 questions, 20 tries each and 5,000 answers a night.

## Prices

One look for every five questions in a night: 100 questions every night are about 600 looks a month. Public projects: free, 30,000 looks a month. Private repositories: 500 looks a month to try. **Paid plans open soon:** $5 a month (100,000 looks), $10 a month (300,000 looks) or $29 a month (1,000,000 looks) for all repositories of one owner.

## Licence

[MIT](https://github.com/sikandervsn/driftsure/blob/main/LICENSE) for this add-on. The program that judges runs on our server and is not part of it.
