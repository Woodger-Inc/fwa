# Public API

The programmatic API is available from the package root:

```ts
import { runSuite } from 'fwa';

runSuite({
  projectDir: process.cwd()
});
```

`runSuite` performs configuration and compiled-test validation synchronously,
starts the native test stream, and returns `void` after the stream is wired. It
does not return a `Promise` and cannot be awaited for suite completion. This is
the compatibility API used by the CLI.

For orchestration code, use the two-phase API:

```ts
import {
  prepareSuite,
  runPreparedSuite
} from 'fwa';

const plan = prepareSuite({
  projectDir: process.cwd(),
  prune: true
});

const result = await runPreparedSuite(plan, {
  onEvent: (event) => {
    if (event.type === 'summary') {
      console.info(event.data);
    }
  }
});

if (result.status === 'failed') {
  // Decide how this suite affects the orchestration run.
}
```

`prepareSuite` resolves the TypeScript project, discovers compiled tests, and
checks stale output without starting tests or changing `process.exitCode`. It
returns a `SuitePlan` containing the resolved directories and test-file list.
Preparation options cover project resolution, selection, validation, pruning,
runner exclusion, and logging. Execution options such as `isolation`,
`nodeArgs`, `concurrency`, and `reporter` belong to `runPreparedSuite` and
stay outside the plan.

`runPreparedSuite` executes the recorded file paths without finding tests again
or rechecking source existence and freshness. The plan does not snapshot file
contents. If the TypeScript config, source tests, or compiled tests change,
prepare a new plan before execution.

An empty plan returns `{ status: 'empty', exitCode: 1 }` and does not start
Node's test runner.

For the common one-call case, use `runSuiteAsync`:

```ts
import { runSuiteAsync } from 'fwa';

const result = await runSuiteAsync({
  projectDir: process.cwd(),
  output: process.stdout
});
```

`runSuiteAsync` is equivalent to preparation followed by execution and returns
a `Promise<SuiteRunResult>`. Configuration and preparation errors reject the
promise. Test failures resolve with `status: 'failed'`; runner, reporter, and
output-stream errors reject it. The result includes `testFiles`, test counts,
the execution duration, and an `exitCode` value for orchestration decisions.

The asynchronous API is library-oriented: it does not write reporter output
unless `output` is supplied and never mutates `process.exitCode`. A supplied
output stream remains owned by the caller: `fwa` waits for its reporter writes
to complete but does not end the stream.

`output` accepts any writable destination matching the exported `SuiteOutput`
type. Standard Node.js writable streams such as `process.stdout` are compatible.

Cancel an in-progress run with an `AbortSignal` using the default process
isolation. With `isolation: 'none'`, supplying a signal rejects the promise
before test execution because the native runner can ignore cancellation.

```ts
const controller = new AbortController();

const resultPromise = runSuiteAsync({
  projectDir: process.cwd(),
  signal: controller.signal
});

controller.abort();

const result = await resultPromise;
```

Cancellation is represented as a completed unsuccessful run: the promise
resolves with `status: 'failed'`, `exitCode: 1`, and cancelled-test counts. It
does not reject solely because the signal was aborted. Native runner or stream
errors still reject the promise.

## Selection and preview

```ts
import { previewSuite } from 'fwa';

const preview = previewSuite({
  projectDir: process.cwd(),
  strict: true,
  filter: 'services/payment',
  exclude: 'integration',
  prune: true
});

console.info(preview.missingFiles, preview.filesToPrune);
```

`previewSuite` accepts the same preparation options as `prepareSuite`. It
never deletes files, runs tests, logs diagnostics, or changes the exit code.
Configuration and directory errors still throw. Its `SuitePreview` result
uses absolute paths and contains the following fields.

| Field | Meaning |
| --- | --- |
| `projectDir` | Selected project root |
| `testFiles` | All selected compiled files |
| `runnableFiles` | Files with a current matching source |
| `orphanFiles` | Compiled files without a source |
| `outdatedFiles`, `missingFiles` | Pairs of `compiled` and `source` paths |
| `filesToPrune` | Planned deletions when pruning is requested and safe |
| `exitCode` | 1 for blocked or empty selections, 0 otherwise |

Use `prepareSuite` to create an executable plan after reviewing the preview.
`filter` and `exclude` select literal, case-sensitive substrings of compiled
paths relative to `outDir`. Exclusion takes priority. The same selection
applies to validation and pruning. Set [`strict`](typescript-config.md#strict-mode)
to check for missing outputs. These options also work with `runSuite` and
`runSuiteAsync`.

### Sharding

Pass a `SuiteShard` to `previewSuite`, `prepareSuite`, `runSuite`, or
`runSuiteAsync`. Both fields must be positive safe integers with
`1 <= index <= total`. Omit `shard` to select all matching files.

```ts
import { prepareSuite, runPreparedSuite, type SuiteShard } from 'fwa';

const shard: SuiteShard = { index: 1, total: 3 };
const plan = prepareSuite({ projectDir: process.cwd(), strict: true, shard });
const result = await runPreparedSuite(plan, {
  reporter: 'ctrf',
  output: process.stdout
});
```

The plan already contains the [selected shard](usage.md#split-a-run-across-ci-workers).
`runPreparedSuite` executes that list once without partitioning it again.

## Execution output

```ts
import { runSuiteAsync } from 'fwa';

const result = await runSuiteAsync({
  projectDir: process.cwd(),
  strict: true,
  concurrency: 4,
  reporter: 'json',
  output: process.stdout
});
```

`runSuite`, `runSuiteAsync`, and `runPreparedSuite` accept `concurrency` and
`reporter`. A positive integer sets the native concurrency limit. With
process isolation, `1` runs test files sequentially. Omitting the option
keeps automatic concurrency.

The exported `SuiteReporter` type accepts `'spec'` (default), `'tap'`,
`'junit'`, `'json'`, and `'ctrf'`. The first three use Node.js reporters. JSON emits one
newline-terminated `SuiteRunResult` with `status`, `exitCode`, `testFiles`,
`counts`, and `durationMs`.

Set `reporter: 'ctrf'` to write a [CTRF report](usage.md#ctrf-reports) with
per-test results. The reporter collects the selected tests in memory and
writes one JSON document when execution ends. You can still use `onEvent`
to receive events during the run. Asynchronous calls remain silent unless
you provide `output`. The returned `SuiteRunResult` is independent of the format.

## TypeScript Project Config

Use `tsConfigPath` to select a config file or a directory containing
`tsconfig.json`:

```ts
import { runSuite } from 'fwa';

runSuite({
  projectDir: process.cwd(),
  tsConfigPath: 'tsconfig.test.json'
});
```

The option follows the same file-or-directory shape as `tsc --project`.
Relative paths are resolved from `projectDir`.

Config parsing is internal to `fwa`. Calling `runSuite` does not load or
constrain the consuming project's `typescript` package.

## Pruning

Set `prune` to the boolean `true` to remove compiled tests whose source files
no longer exist. JavaScript callers must convert string settings explicitly.
For example, passing the string `"false"` raises a type error before pruning.

```ts
import { runSuite } from 'fwa';

runSuite({
  projectDir: process.cwd(),
  prune: true
});
```

Pruning is disabled by default.

For safety, pruning requires the configured `outDir` to be a dedicated
directory inside `projectDir`.

If pruning removes every discovered test, the files are still removed and
preparation reports an empty suite through `log` when supplied. The CLI and
`runSuite` set `process.exitCode = 1`. `prepareSuite` returns an empty plan;
asynchronous execution returns `status: 'empty'` and `exitCode: 1` without
changing `process.exitCode`.

## Diagnostic Output

Use `log` to receive preparation diagnostics without replacing `console.warn`:

```ts
import { runSuite } from 'fwa';

runSuite({
  projectDir: process.cwd(),
  log: (message) => {
    console.info(message);
  }
});
```

The callback receives successful prune diagnostics and the empty-suite message.
Errors that prevent resolving the selected TypeScript config, its `extends`
chain, or its `rootDir` and `outDir` paths are thrown, as are stale or outdated
compiled-test errors. Other TypeScript compiler diagnostics remain the
responsibility of the consumer's build. In the asynchronous API, use `log` for
preparation diagnostics and `output` or `onEvent` for execution output.

`onEvent` receives normalized `pass`, `fail`, `summary`, `stdout`, and `stderr`
events. The `data` field preserves the corresponding native `node:test` event
payload. With process isolation, Node.js versions that provide native summary
events can emit a per-file summary followed by a cumulative summary. On
supported runtimes without native summary events, `fwa` emits one compatible
cumulative summary when execution ends and measures the elapsed duration
itself. A malformed native test result or summary rejects the suite promise,
as does an exception thrown by `onEvent`.

## Runner File Exclusion

`runnerFile` excludes one JavaScript file from the discovered test list. It is
intended for custom CLI or bootstrap entrypoints that may themselves be emitted
inside the target `outDir`.

Normal programmatic API callers should omit this option. When it is needed,
prefer an absolute path; relative values follow the process working directory
during exclusion.

## Node.js Test Runner Options

`runSuite` uses the Node.js executable of the current process. It does not
accept an external Node.js executable or manage another runtime.

With `isolation: 'process'`, native test child processes use the current
runtime. With `isolation: 'none'`, tests run in the current process. `nodeArgs`
changes only the flags passed to isolated child processes.

A `runSuite` call confirms behavior only on that runtime. Compatibility with
other Node.js versions must be verified separately by the consuming project's
CI matrix.

Disable process isolation:

```ts
import { runSuite } from 'fwa';

runSuite({
  projectDir: process.cwd(),
  isolation: 'none'
});
```

The `isolation` option requires Node.js `>=22.8.0` when explicitly configured.

Use `none` for a single run in a short-lived process. Node.js can wait for
other active handles before completing the test stream. The native harness
and loaded test modules persist, so a second or concurrent in-process run
throws in `runSuite` or rejects in the asynchronous API. Use `process` for
repeated runs, long-lived callers, or cancellation.

Pass Node.js flags to isolated test child processes:

```ts
import { runSuite } from 'fwa';

runSuite({
  projectDir: process.cwd(),
  nodeArgs: [
    '--no-warnings',
    '--conditions=development'
  ]
});
```

A non-empty `nodeArgs` array requires Node.js `>=22.10.0` and cannot be used with
`isolation: 'none'`. An empty array behaves like an omitted option.

Use [runtime flags](usage.md#common-commands) that leave the test entrypoint intact.
Pass option values as `--flag=value`. Modes such as
`--check`, `--version`, `--eval`, and `--print` are rejected. With process
isolation, invoke the API from a script file. Node.js can otherwise pass
the inline code from `node -e` or `node -p` to each test process.

## Errors And Exit Code

The compatibility `runSuite` API throws synchronous configuration and
validation errors to the caller.

During compatibility suite execution, `fwa` does not call `process.exit()` directly.
On test failure, or when no runnable tests are found, it sets:

```ts
process.exitCode = 1;
```

Test failures are reported after `runSuite` returns because native test
execution is stream-based. The asynchronous orchestration API leaves exit-code
policy to the caller and reports the same outcome through `SuiteRunResult`.

## Current Working Directory

`projectDir` controls config resolution and compiled-test discovery. The native
Node test runner is still started in the caller's current process context; the
API does not temporarily call `process.chdir` or provide per-suite environment
mutation. Orchestrators that require a separate working directory or
environment should launch an isolated worker process around `fwa`.

## Source Of Truth

The public API surface is defined by:

- `src/index.ts`
- `src/application/run-suite.ts`

Use this document as a usage guide. The exported TypeScript declarations remain
the source of truth for the exact option shape.
