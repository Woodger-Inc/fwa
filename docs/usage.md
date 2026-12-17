# CLI Usage

`fwa` is a CLI wrapper around native `node:test` execution for compiled
TypeScript tests.

It does not compile TypeScript and does not replace `node:test`. It reads the
target project's TypeScript config, finds compiled JavaScript test files, checks
that they still match source TypeScript tests, and then passes the final file
list to the native Node.js test runner.

The runner does not impose a TypeScript version on the project or load the
consumer's `typescript` package.

## Node.js Runtime

`fwa` runs compiled tests with the same Node.js executable that launched the
CLI. It does not select, download, or manage a different Node.js runtime.

With the default `process` isolation, the native test runner starts child
processes with the current runtime. With `none` isolation, tests run in the
current process. `--node-args` passes flags to isolated test processes; it does
not select another executable.

`fwa` itself requires Node.js `>=20.19.0`. A successful `fwa` run therefore
confirms behavior only on the current runtime. Projects that support other
Node.js versions, including older versions outside the `fwa` engine range, must
verify them separately in the consuming project's CI compatibility or smoke
jobs.

## Recommended Script

```json
{
  "scripts": {
    "build": "tsc",
    "test": "fwa --prune"
  }
}
```

Run:

```sh
npm run build
npm test
```

When `fwa` is used from another npm package, prefer the `fwa` command instead
of calling files inside `dist` directly.

## Common Commands

Run tests for the current working directory:

```sh
fwa
```

Run tests for another project root:

```sh
fwa ./packages/example
```

Use a specific TypeScript project config:

```sh
fwa --project tsconfig.test.json
fwa -p tsconfig.test.json
fwa ./packages/example --project tsconfig.test.json
```

Prune stale compiled tests whose source files no longer exist:

```sh
fwa --prune
```

Pass Node.js flags to isolated test child processes:

```sh
fwa --node-args --no-warnings --conditions=development
fwa ./packages/example --node-args --no-warnings
```

`--node-args` must be the last `fwa` option because all following arguments are
passed to Node.js test processes. Modes that replace test execution, such as
`--check`, `--version`, `--help`, `--eval`, and `--print`, are rejected before
pruning or running tests. Use `--flag=value` for options with values. Common
flags such as `--require`, `--import`, and `--conditions` also accept a separate
value. Positional script arguments are rejected.

## Selection and build checks

```sh
fwa --strict
fwa --filter services/payment --exclude integration
fwa --strict --filter user --prune
```

`--filter` and `--exclude` match literal, case-sensitive text in compiled
paths relative to `outDir`. Both slash styles are accepted. Each option can
be used once. Exclusion wins. Only selected files are checked, pruned, or
run. An empty selection returns exit code 1.

`--strict` additionally checks for [missing compiled tests](typescript-config.md#strict-mode)
in the selection. Missing or outdated output blocks both execution and pruning.
Without this option, discovery starts in `outDir` and only checks existing outputs.

## Split a run across CI workers

Give each worker the same build, filters, and shard count. Assign each worker
a different one-based index. For example, run one command per worker:

```sh
fwa --shard 1/3
fwa --shard 2/3
fwa --shard 3/3
```

After filtering and runner exclusion, `fwa` assigns files in discovery order.
Worker 1 gets files 1, 4, 7 and so on. With `--strict`, missing outputs
occupy their expected positions, so only their assigned worker reports them.
Use `--list` or `--dry-run` to inspect one shard. A shard with no runnable
tests exits with code 1. `--concurrency` limits processes within each worker.

Validation and pruning apply only to the selected shard. Keep the file list
identical across workers. If using `--prune`, give each worker a separate
copy of the build because deletions can change subsequent assignments.

## Preview

```sh
fwa --list
fwa --dry-run --strict
fwa --prune --dry-run
```

`--list` writes each selected compiled path relative to the project root on
its own line. It sends diagnostics to stderr. `--dry-run` groups the results
by readiness, missing sources, outdated outputs, and missing outputs with
`--strict`. With `--prune`, it also identifies files that would be removed.

Both modes leave files untouched and skip execution. Use one mode per
invocation. The exit code is 1 if validation blocks the run or if no
runnable tests would remain.

## Parallelism and reporters

```sh
fwa --concurrency 4
fwa --reporter tap
fwa --reporter junit > results.xml
fwa --strict --reporter json > results.json
fwa --strict --dry-run --reporter json > preview.json
fwa --reporter ctrf > ctrf-report.json
```

By default, Node.js chooses how many test files to run concurrently.
With process isolation, `--concurrency` limits parallel child processes.
Use a positive integer, or `1` for sequential execution.

The default reporter is `spec`. The `tap` and `junit` reporters use the native
Node.js formats. The `json` reporter writes a single [`SuiteRunResult`](api.md#execution-output)
to stdout, including for failed and empty runs. Either preview mode with
`--reporter json` writes a [`SuitePreview`](api.md#selection-and-preview).
TAP, JUnit, and CTRF require execution.

The CLI sends preparation diagnostics to stderr. If preparation fails before
a run starts, the CLI exits with code 1 without a test report. Use the
default process isolation for machine-readable output. Tests running with
`--isolation none` share stdout with the reporter.

### CTRF reports

`--reporter ctrf` writes one JSON document to stdout in
[Common Test Report Format 0.3.0](https://github.com/ctrf-io/ctrf/blob/v0.3.0/spec/ctrf.md).
For a [sharded run](#split-a-run-across-ci-workers), save one file per worker.
This command produces the report for the second of three workers.

```sh
fwa --strict --shard 2/3 --reporter ctrf > ctrf-2.json
```

`results.tests` lists individual tests with their status and duration in
milliseconds. It includes suite names, file paths, and failure details when
available. Skipped tests use `skipped`, TODO tests use `pending`, and cancelled
tests (including timeouts) use `other`. Suite containers do not add tests to
`results.summary`. A failing suite hook can appear in `results.errors` even
when all tests passed. Check the exit code as well as the report.

An empty selection produces a report with zero tests and exit code 1.

## Options

```text
Usage: fwa [project-root] [options]

Options:
  -p, --project <path>     TypeScript config file or directory.
  --prune                  Prune stale compiled tests without source.
  --strict                 Check for missing compiled tests.
  --filter <text>          Select test paths containing text.
  --exclude <text>         Exclude test paths containing text.
  --shard <index/total>    Select one shard of test files, starting at 1.
  --list                   List selected files without running or pruning.
  --dry-run                Preview validation and pruning without changes.
  --concurrency <n>        Limit parallel test processes. Default: auto.
  --reporter <name>        spec (default), tap, junit, json, or ctrf.
  -i, --isolation <mode>   Test isolation: process or none. Default: process.
  --node-args <args...>    Pass remaining args to Node test processes.
  -h, --help               Show help.
  -v, --version            Show version.
```

Rules:

- no positional project root means current working directory;
- at most one positional project root is allowed;
- `--project` can be used once;
- `--project` expects a separate value: `--project tsconfig.test.json`;
- `--project` accepts a config file or a directory containing `tsconfig.json`;
- `--project <path>` is resolved relative to the selected project root;
- `--prune` prunes stale compiled tests whose source files no longer exist;
- `--prune` requires `outDir` to be a dedicated directory inside the selected project root;
- `--isolation` can be `process` or `none`;
- `--isolation` requires Node.js `>=22.8.0`;
- `--node-args` consumes all remaining arguments;
- `--node-args` must be the last `fwa` option;
- `--node-args` requires Node.js `>=22.10.0`;
- `--node-args` cannot be used with `--isolation none`;
- `--help`, `-h`, `--version`, and `-v` must be used as standalone arguments;
- `--source-dir` and `--dist-dir` are not supported.

## Exit Code Behavior

`fwa` does not call `process.exit()` directly.

On execution failure, or when no runnable tests are found, it sets:

```ts
process.exitCode = 1;
```

This keeps process lifecycle under Node.js control and makes the runner easier
to test.

## Why Not Shell Globs

A command like this may depend on shell behavior:

```sh
node --test dist/**/*.test.js dist/**/*.spec.js
```

Different shells and environments can expand `**` differently. In npm scripts,
that makes recursive test discovery less predictable across local machines,
containers, and CI.

`fwa` avoids this by walking `outDir` itself and passing explicit file paths to
`node:test`.

## Source Of Truth

CLI parsing, runtime capability checks, and process integration are implemented
in:

- [`src/bootstrap/cli.ts`](../src/bootstrap/cli.ts)
- [`src/infrastructure/node-runtime.ts`](../src/infrastructure/node-runtime.ts)
- [`src/bin.ts`](../src/bin.ts)

Use this document as a usage guide. The code and tests remain the source of
truth for exact CLI parsing and runtime capability checks.
