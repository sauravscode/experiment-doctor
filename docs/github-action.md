# Experiment Doctor GitHub Action

`action.yml` is a composite GitHub Action that runs **Experiment Doctor** in CI. In `scan` mode it analyses supported JS/TS source and `package.json` files under the selected path, subject to the scanner's ignore and size filters. It skips `.d.ts` files and does not follow symlinks during discovery. In `check` mode it adds live checks against a (self-hosted) Flagsmith instance. Findings are emitted as workflow-command annotations and, when a step summary is available, as a Markdown report.

## Quick start (scan mode)

```yaml
name: CI
on: [pull_request]

jobs:
  expdoctor:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: sauravscode/experiment-doctor@v1
        with:
          path: .
```

`scan` makes no network calls, so it needs no secrets.

## Inputs

| Input | Default | Description |
|-------|---------|-------------|
| `path` | `.` | Directory to scan/check, relative to the caller's workspace. |
| `fail-on` | `error` | Minimum severity that fails the run: `error`, `warning` or `never`. |
| `mode` | `scan` | `scan` (static only) or `check` (static plus live Flagsmith API checks). |
| `api-url` | `''` | Flagsmith API URL. Required for `check`. |
| `api-key` | `''` | Flagsmith **Organisation** API key. Required for `check`. The Action registers the key for GitHub log masking in validated check mode; see the masking note below for CLI redaction. |
| `environment-key` | `''` | Flagsmith environment (client-side) key. Required for `check`. |

## Outputs

- **Inline annotations** — the CLI emits one `error`, `warning` or `notice` workflow command per finding. It includes a title and adds `file`, `line` and `col` when the finding has a location. GitHub limits displayed warning and error annotations per step.
- **Job summary** — when the CLI produces a GitHub-format report and `GITHUB_STEP_SUMMARY` is set to a writable path, it appends a Markdown report listing all findings.

## Exit / fail behaviour

The action propagates the CLI exit code:

| Exit code | Meaning |
|-----------|---------|
| `0` | No finding at or above `fail-on`. |
| `1` | One or more findings at or above `fail-on`. |
| `2` | Usage, config or connection error — also used for an invalid `mode`/`fail-on` or missing `check` inputs. |

With `fail-on: never`, findings never fail the job, which is useful for surfacing annotations without blocking a PR. Usage, configuration and connection errors still exit `2`. To block merges on errors, use `fail-on: error` and make the job a required status check.

## Check mode against a self-hosted instance

```yaml
      - uses: sauravscode/experiment-doctor@v1
        with:
          mode: check
          path: .
          fail-on: error
          api-url: ${{ secrets.FLAGSMITH_API_URL }}       # e.g. https://flagsmith.example.com (or a repo variable)
          api-key: ${{ secrets.FLAGSMITH_API_KEY }}       # Organisation API key
          environment-key: ${{ secrets.FLAGSMITH_ENVIRONMENT_KEY }}
```

Notes:

- `api-url` may be a repo **variable** if it is not sensitive; `api-key` and `environment-key` should be secrets. The action passes all three only through the environment, never on the command line.
- In check mode the Action registers the organisation key with GitHub using `::add-mask::`. In check reports and CLI-generated check diagnostics, the CLI replaces literal occurrences of supplied organisation keys at least four characters long with `***`.
- The runner must be able to reach the Flagsmith instance: use a public URL, a self-hosted runner on the same network, or a tunnel.
- `check` is **read-only**: it only performs `GET` requests. It never mutates Flagsmith and never refreshes or starts experiments.

## Pinning

Pin the action to a tag (e.g. `@v1`) or, for supply-chain safety, to a full commit SHA (e.g. `@a1b2c3d...`). Avoid floating refs such as `@main` in production workflows.
