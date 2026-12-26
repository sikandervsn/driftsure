# Security

## Report a vulnerability

Please [report it privately](https://github.com/sikandervsn/driftsure/security/advisories/new), not in a public issue. Give us time to repair it before you publish it. We cannot pay a reward.

This covers the three add-ons in this repository and the service at [driftsure.pages.dev](https://driftsure.pages.dev). Repairs go into the newest version only.

## Which version to use

Every version such as `v1.4.0` is final: its tag cannot be moved. Safest is its full commit number:

```yaml
- uses: sikandervsn/driftsure@<40 characters> # v1.4.0
```

You find the number under [Releases](https://github.com/sikandervsn/driftsure/releases), and [our set-up page](https://driftsure.pages.dev/docs) writes it into your file. `@v1` always points to the newest version. That is convenient, but it means trusting us with every new one.

## What the add-ons can do in your project

They run your build and your tests. For a pull request that means running its code, as every test job does.

* Use `pull_request`, not `pull_request_target`. Then pull requests from forks get no secrets and no right to write.
* Set `persist-credentials: false` for `actions/checkout`.
* The key of the job, GitHub's signed pass and our settings are not handed to your programs. That is a precaution, not a wall: they run on the same computer under the same user. The speed watch can measure and write in [two separate jobs](https://driftsure.pages.dev/docs#safe).

Which right is for what, what our service receives, and what we have not proven: [driftsure.pages.dev/security](https://driftsure.pages.dev/security).
