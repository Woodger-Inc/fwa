# Stale Compiled Tests

During suite preparation, `fwa` checks that every discovered compiled test has
a [matching source test](typescript-config.md#expected-layout) and is not
older than that source.

This blocks orphaned compiled tests and catches the common case where a source
test changed after its compiled output was written. The check is based on file
existence and modification times; it is not proof that compiled contents match
the source.

## Matching Source Exists

If the source test exists and the compiled file is not older, the compiled test
is runnable:

```text
src/feature/example.test.ts
dist/feature/example.test.js
```

## Source Test Was Deleted

If the source test no longer exists, execution fails without deleting files:

```text
Stale compiled tests without source found.

Run with --prune to remove them:
- dist/feature/old.test.js
```

With `--prune`, the compiled test is removed:

```text
Pruned stale compiled tests without source:
- dist/feature/old.test.js
```

Pruning is explicit because deleting files from `outDir` changes filesystem
state. The default behavior is to fail and report what should be removed.

If pruning removes every discovered test, the deletion still succeeds. The CLI
and `runSuite` then report that no runnable tests remain and set
`process.exitCode = 1`. `prepareSuite` returns an empty plan; asynchronous
execution returns `status: 'empty'` and `exitCode: 1` without changing
`process.exitCode`.

For safety, pruning requires `outDir` to be a dedicated directory inside the
selected project root. It is rejected when `outDir` is the project root,
resolves outside it, or equals or contains `rootDir`. These checks follow
symlinks. A dedicated output directory under `rootDir` is allowed.

The full selection is validated before deletion. An outdated test or a
missing output detected by [strict mode](typescript-config.md#strict-mode)
blocks all deletions. Run `fwa --prune --dry-run` to preview the changes.

## Source Test Is Newer

If the source test is newer than the compiled test, execution fails:

```text
Compiled tests are older than source tests.

Rebuild before npm test:
- dist/feature/example.test.js (source: src/feature/example.test.ts)
```

Run the project build before running tests:

```sh
npm run build
npm test
```

## Freshness Check Scope

The freshness check compares filesystem modification times for each source test
and its compiled test. It rejects a source test only when its timestamp is newer
than the compiled file.

This is a guard against common stale test artifacts, not proof that the entire
project build is current. It does not hash file contents or check whether
non-test production sources were rebuilt. Always run the project build before
`fwa`.

## Source Of Truth

The stale compiled test check is implemented in:

- `src/infrastructure/test-files.ts`
- `src/application/run-suite.ts`

Use this document as the behavior guide. The code and tests remain the source of
truth for exact diagnostics and pruning behavior.
