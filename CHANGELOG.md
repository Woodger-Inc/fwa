# Changelog

## 2.3.0

- Added `--shard index/total` and the `shard` API option with the exported
  `SuiteShard` type to split selected test files across CI workers. Previews,
  validation, and pruning use the same partition as execution.
- Added `--reporter ctrf` and `reporter: 'ctrf'` for CTRF 0.3.0 reports with
  individual test results, suite paths, durations, and failure details.
- Added FWA 1 Working Draft 0.1 on discovery, validation, and execution of
  compiled test suites.
- Updated the README badges for npm, Node.js, TypeScript, and the license.
- Updated `@types/node` to 26.6.12 and its dependency `undici-types` to 8.9.0.

### Upgrade notes

- By default, `fwa` still runs all selected files and uses the `spec` reporter.
  If you handle every `SuiteReporter` value explicitly, add a case for `'ctrf'`.
- Shard indices start at 1. An empty shard exits with code 1. When combining
  `--shard` with `--prune`, give each worker a separate copy of the same build
  so deletions cannot change file assignments on other workers.

## 2.2.0

- Added `--strict` to detect missing compiled tests using the selected
  TypeScript config's `files`, `include`, and `exclude` settings.
- Added `--filter` and `--exclude` to limit validation, pruning, and execution
  to selected test paths.
- Added `--list`, `--dry-run`, and the `previewSuite()` API to inspect tests
  and planned deletions without running tests or changing files.
- Added `--concurrency` and `--reporter` with matching API options. Automatic
  concurrency and the `spec` reporter remain the defaults. Other report
  formats include JSON, TAP, and JUnit XML.
- Recognized `.tsx` sources and JavaScript inputs enabled by `allowJs` or
  `checkJs` during freshness checks.
- Updated repository links to `Woodger-Inc/fwa` and removed the explicit
  npm `bugs` URL.
- Updated `get-tsconfig` to 4.14.7, Oxlint to 1.98.0, and the Node.js 22
  type definitions to 22.20.8.

### Upgrade notes

- Discovery now includes `.test.mjs`, `.spec.mjs`, `.test.cjs`, and `.spec.cjs`
  by default. Run `fwa --prune --dry-run` to review newly eligible files
  before pruning.
- Pruning now rejects an `outDir` that equals or contains `rootDir`. Missing
  outputs detected by `--strict` block all deletions.
- Pass booleans for `prune` and `strict` in the API and for `allowJs` and
  `checkJs` in TypeScript configs. Invalid values such as `"false"` now
  stop preparation before any files are removed.
- Use the default `process` isolation for cancellation or repeated runs.
  With `isolation: 'none'`, supplying an `AbortSignal` or starting a second
  run in the same process now raises an error.
- Process isolation now rejects inline invocations such as `node -e` and
  Node.js arguments that bypass test execution, including `--check` and
  `--version`. Run the API from a script and prefer `--flag=value` for
  Node.js options with values.

## 2.1.6

- Restored npm package exclusions for source maps and `*.spec.*` test artifacts.
- Set the npm package homepage to `https://woodger.org/fwa`.
- Grouped the English guides in the README and added a link to the MIT license.
- Removed the repository policy docs and the Russian and Simplified Chinese
  translations.
- Enabled strict Node.js assertions across the test suite.
- Updated Oxlint to 1.96.0, `oxlint-tsgolint` to 7.0.2009, and the Node.js 22
  type definitions to 22.20.7.

## 2.1.5

- Excluded source map files and `*.spec.*` test artifacts from the published
  npm package.
- Clarified validation of prepared suites, pruning results, config directory
  fallback, and empty `nodeArgs` behavior in the English, Russian, and
  Simplified Chinese guides, and added CLI implementation references.
- Expanded coverage of asynchronous suite contracts, with focused runtime
  and configuration tests.
- Updated `get-tsconfig` to 4.14.3, Oxlint to 1.87.0, `oxlint-tsgolint`
  to 7.0.2003, and the Node.js 22 type definitions to 22.20.5.

## 2.1.4

- Expanded the explicit Oxlint baseline with targeted assignment, type-safety,
  promise, coercion, sorting, and exhaustiveness checks while retaining
  project-specific exceptions and existing coverage.
- Updated Oxlint to 1.78.0.

## 2.1.3

- Migrated linting from Biome to Oxlint 1.77.0 while preserving the accepted
  explicit rule set.
- Enabled four targeted type-aware Oxlint checks for promises, invalid awaits,
  and deprecated APIs through the `oxlint-tsgolint` backend.
- Validated reporter output chunks before forwarding them and normalized
  event-callback and test-stream rejection values to `Error` instances.
- Made npm the only supported repository package manager and replaced
  `yarn.lock` with `package-lock.json`.
- Preserved native `node:test` success semantics when a failing test is marked
  as TODO.
- Exported a structural `SuiteOutput` contract so programmatic API declarations
  do not require the consumer's ambient `NodeJS` namespace solely for reporter
  output.
- Regenerated the npm lockfile with source and integrity metadata for every
  resolved package.

## 2.1.2

- Stopped generating JavaScript and declaration source maps.
- Updated the recommended npm test script to `fwa --prune` so compiled tests
  without matching source files are removed during normal test runs.
- Updated `get-tsconfig` to 4.14.1, Biome to 2.5.7, and the Node.js 22 type
  definitions to 22.20.1.

## 2.1.1

- Added Russian and Simplified Chinese translations for the README and
  user-facing guides, with cross-language navigation and English as the
  authoritative source.
- Included generated JavaScript and declaration source maps in the published
  npm package.

## 2.1.0

- Added `prepareSuite`, `runPreparedSuite`, and `runSuiteAsync` for
  programmatic orchestration with plans, execution events, structured results,
  `AbortSignal` cancellation, and no runner-owned `process.exitCode` changes.
- Kept asynchronous reporter output caller-owned and waited for pending writes
  and output errors before settling a suite result.
- Migrated project compilation to TypeScript 7.0.2 and linting from ESLint to
  Biome 2.5.6.
- Removed the TypeScript peer dependency so `fwa` no longer constrains or loads
  the consumer's compiler package.
- Moved `rootDir`, `outDir`, and `extends` resolution to a dedicated lightweight
  config parser without a compiler runtime dependency, native child process, or
  full project snapshot.
- Left validation of unrelated compiler options and source files to the
  consumer's build.
- Rejected config errors that prevent resolving `extends`, `rootDir`, or
  `outDir` instead of silently continuing with fallback paths.
- Kept package-root imports lightweight by deferring suite infrastructure and
  config parser initialization until an API operation is invoked.
- Reworked test discovery as iterative depth-first traversal with a shared
  accumulator while preserving deterministic execution order.
- Clarified that tests run on the current Node.js runtime and compatibility
  with other runtime versions remains the consuming project's CI responsibility.

## 2.0.7

- Restricted `--prune` to dedicated output directories inside the selected
  project root, including protection against symlinks to external directories.
- Deferred stale compiled test deletion until every remaining compiled test
  passes freshness validation.
- Made test discovery and diagnostics use locale-independent deterministic
  ordering.
- Stopped the default TypeScript config lookup from searching parent
  directories and made an omitted `rootDir` resolve to the directory containing
  the selected config.
- Routed custom log callbacks consistently for stale-test and empty-suite
  diagnostics.
- Reduced `--help` and `--version` startup work by loading suite infrastructure
  only when tests are executed.
- Routed native test-runner output, stream errors, and exit-code updates through
  explicit runtime dependencies.
- Aligned the CLI, programmatic API, and stale-artifact guides with current
  runtime behavior.

## 2.0.6

- Reconstructed the changelog history for the previous 2.0.x releases.

## 2.0.5

- Clarified the npm package description and keywords.
- Normalized package metadata for npm publication.
- Kept `bugs` and `homepage` out of package metadata.
- Stopped publishing source map files in the npm package.

## 2.0.4

- Refined the README as the main package entry point.
- Kept detailed usage, TypeScript config, stale test, and API material in
  separate documentation pages.

## 2.0.3

- Reworked README structure around the current runner contract.
- Added dedicated documentation pages for CLI usage, TypeScript config,
  stale compiled tests, and public API.
- Removed legacy git-flow documentation from the current package docs.

## 2.0.2

- Added Quick Start documentation for the build-then-test flow.
- Clarified that `fwa` does not compile TypeScript.
- Added `--node-args` usage examples.

## 2.0.1

- Added runtime validation for Node.js test runner features.
- Reported a clear CLI error when `--isolation` is used on unsupported Node.js
  versions.
- Reported a clear CLI error when `--node-args` is used on unsupported Node.js
  versions.
- Improved CLI error output so user-facing failures are printed without a stack
  trace.

## 2.0.0-alpha

- Reintroduced `fwa` as a compiled TypeScript test runner for Node.js.
- Added the `fwa` CLI entrypoint.
- Added the `runSuite` programmatic API from the package root.
- Added strict TypeScript build and lint configuration for the new codebase.
- Added TypeScript config based `rootDir` and `outDir` resolution.
- Added deterministic recursive discovery for compiled `*.test.js` files.
- Added support for compiled `*.spec.js` test files.
- Added stale compiled test detection.
- Added explicit stale compiled test pruning with `--prune`.
- Added `--help` / `-h` and `--version` / `-v`.
- Added current-directory execution when no project root is passed.
- Added positional project root support.
- Added `--project` / `-p` support matching the `tsc --project`
  file-or-directory shape.
- Added `--isolation` / `-i` support for native `node:test` isolation mode.
- Added `--node-args` support for passing Node.js flags to isolated test
  processes.
- Declared TypeScript as a peer dependency.
- Excluded source files, docs, tests, and local tooling from the published npm
  package.
- Added README documentation for the modern compiled runner flow.

## 1.1.4

- Updated the legacy package release for the Nebbia module.

## 1.1.3

- Improved legacy configuration file parsing.

## 1.1.2

- Added legacy configuration file loading.

## 1.0.1

- Published the original `fwa` package line for component views on JavaScript
  template literals.

## 0.0.0

- Published the initial npm package.
- The corresponding source snapshot is not present in the current git history.
