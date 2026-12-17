import { strict as assert } from 'node:assert';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { PassThrough, Writable } from 'node:stream';
import nodeTest, { test, type TestContext } from 'node:test';

import {
  prepareSuite,
  previewSuite,
  runPreparedSuite,
  runSuite,
  runSuiteAsync,
  type SuitePreparationOptions,
  type SuiteRunResult
} from './index';
import type { createCtrfReporter } from './infrastructure/ctrf';

type CtrfReport = ReturnType<ReturnType<typeof createCtrfReporter>['report']>;

function createProject(t: TestContext) {
  const projectDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fwa-suite-'));
  t.after(() => fs.rmSync(projectDir, { recursive: true, force: true }));

  function write(name: string, contents = ''): string {
    const file = path.join(projectDir, name);

    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, contents);

    return file;
  }

  function cli(...args: string[]) {
    const env = { ...process.env };
    delete env['NODE_TEST_CONTEXT'];

    const result = spawnSync(process.execPath, [path.join(__dirname, 'bin.js'), ...args], {
      cwd: projectDir,
      env,
      encoding: 'utf8',
      timeout: 10000
    });

    assert.ifError(result.error);

    return result;
  }

  write('tsconfig.json', JSON.stringify({ compilerOptions: { rootDir: 'src', outDir: 'dist' } }));

  return { projectDir, write, cli };
}

test('discovers ESM and CommonJS outputs with matching TypeScript sources', (t) => {
  const { projectDir, write } = createProject(t);
  write('src/a.test.mts');
  write('src/b.spec.cts');
  const esm = write('dist/a.test.mjs');
  const cjs = write('dist/b.spec.cjs');

  const plan = prepareSuite({ projectDir });

  assert.deepEqual(plan.testFiles, [esm, cjs]);
});

test('executes native ESM and CommonJS tests through the CLI', (t) => {
  const { write, cli } = createProject(t);
  write('src/a.test.mts');
  write('src/b.spec.cts');
  write('dist/a.test.mjs', "import { test } from 'node:test'; test('esm test', () => {});");
  write('dist/b.spec.cjs', "require('node:test').test('cjs spec', () => {});");

  const result = cli();

  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /esm test/);
  assert.match(result.stdout, /cjs spec/);
});

test('blocks pruning of ESM output when a CommonJS test is outdated', (t) => {
  const { projectDir, write } = createProject(t);
  write('src/b.spec.cts');
  const cjs = write('dist/b.spec.cjs');
  const orphan = write('dist/old.spec.mjs');
  fs.utimesSync(cjs, 1, 1);

  assert.throws(() => prepareSuite({ projectDir, prune: true }), /src\/b\.spec\.cts/);
  assert.ok(fs.existsSync(orphan));
});

test('only accepts mjs and cjs sources with JavaScript input enabled', (t) => {
  const { projectDir, write } = createProject(t);
  write('src/a.test.cjs');
  write('src/b.spec.mjs');
  const files = [write('dist/a.test.cjs'), write('dist/b.spec.mjs')];

  assert.throws(() => prepareSuite({ projectDir }), /Stale compiled tests/);

  write('tsconfig.json', JSON.stringify({
    compilerOptions: { rootDir: 'src', outDir: 'dist', allowJs: true }
  }));

  assert.deepEqual(prepareSuite({ projectDir }).testFiles, files);
});

for (const option of ['allowJs', 'checkJs']) {
  for (const file of ['tsconfig.json', 'base.json']) {
    test(`rejects non-boolean ${option} in ${file} before pruning JS tests`, (t) => {
      const { projectDir, write } = createProject(t);

      if (file === 'base.json') {
        write('tsconfig.json', '{"extends":"./base.json"}');
      }

      write(file, JSON.stringify({
        compilerOptions: { rootDir: 'src', outDir: 'dist', [option]: 'true' }
      }));
      write('src/example.test.js');
      const compiled = write('dist/example.test.js');

      assert.throws(() => prepareSuite({ projectDir, prune: true }), {
        message: `Invalid TypeScript config ${file}: compilerOptions.${option} must be a boolean`
      });
      assert.ok(fs.existsSync(compiled));
    });
  }
}

test('strict preparation observes inherited input patterns, files and exclusions', (t) => {
  const { projectDir, write } = createProject(t);
  write('config/base.json', JSON.stringify({
    compilerOptions: { rootDir: '../src', outDir: '../dist', allowJs: true },
    include: ['../src/unit/**/*'],
    exclude: ['../src/unit/ignored'],
    files: ['../src/unit/ignored/explicit.test.tsx']
  }));
  write('tsconfig.json', '{"extends":"./config/base.json"}');
  write('src/unit/ok.test.ts');
  write('src/integration/not-included.test.ts');
  write('src/unit/ignored/skipped.spec.ts');
  write('src/unit/ignored/explicit.test.tsx');
  write('src/unit/missing.test.mts');
  write('src/unit/missing.spec.cts');
  write('src/unit/missing.test.jsx');
  const ready = write('dist/unit/ok.test.js');

  assert.deepEqual(prepareSuite({ projectDir }).testFiles, [ready]);

  const options = { projectDir, strict: true };
  const preview = previewSuite(options);

  assert.equal(preview.exitCode, 1);
  assert.deepEqual(preview.missingFiles.map(({ compiled }) => path.basename(compiled)), [
    'explicit.test.js', 'missing.spec.cjs', 'missing.test.js', 'missing.test.mjs'
  ]);
  assert.throws(
    () => prepareSuite(options),
    /Missing compiled tests[\s\S]*src\/unit\/missing.test.mts/
  );
});

test('strict checking skips emitted files, dependencies and the runner itself', (t) => {
  const { projectDir, write } = createProject(t);
  write('tsconfig.json', JSON.stringify({
    compilerOptions: { outDir: 'build', checkJs: true },
    exclude: []
  }));
  write('node_modules/dependency/unrelated.test.ts');
  write('runner.test.ts');
  write('feature/ok.test.js');
  const file = write('build/feature/ok.test.js');
  const runnerFile = path.join(projectDir, 'build', 'runner.test.js');

  assert.deepEqual(prepareSuite({ projectDir, strict: true, runnerFile }).testFiles, [file]);
});

test('filters scope strict validation, execution and pruning to selected output paths', (t) => {
  const { projectDir, write, cli } = createProject(t);
  write('src/services/user.test.ts');
  write('src/services/integration/missing.test.ts');
  write('src/unrelated.test.ts');
  const kept = write(
    'dist/services/user.test.js',
    "require('node:test').test('selected user', () => {});"
  );
  const pruned = write('dist/services/old.test.js');
  const excluded = write('dist/services/integration/old.test.js');
  const other = write('dist/other.test.js');

  const options = {
    projectDir,
    filter: 'services\\',
    exclude: 'integration',
    strict: true,
    prune: true
  };

  assert.deepEqual(previewSuite(options).filesToPrune, [pruned]);
  assert.ok(fs.existsSync(pruned));

  const run = cli('--strict', '--filter', 'services/', '--exclude', 'integration', '--prune');

  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /selected user/);
  assert.deepEqual(prepareSuite(options).testFiles, [kept]);
  assert.ok(!fs.existsSync(pruned));
  assert.ok(fs.existsSync(excluded));
  assert.ok(fs.existsSync(other));
});

test('partitions the filtered discovery order without overlaps or omissions', (t) => {
  const { projectDir, write } = createProject(t);
  const files: string[] = [];

  for (const name of ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']) {
    write(`src/${name}.test.ts`);
    files.push(write(`dist/${name}.test.js`));
  }

  write('dist/b.spec.js');
  const options = {
    projectDir,
    runnerFile: path.join(projectDir, 'dist/b.test.js'),
    filter: '.test.',
    exclude: 'd.test',
    strict: true
  };

  const shards = [1, 2, 3].map((index) => (
    prepareSuite({ ...options, shard: { index, total: 3 } }).testFiles
  ));

  assert.deepEqual(shards, [
    [files[0], files[5]],
    [files[2], files[6]],
    [files[4], files[7]]
  ]);
  assert.deepEqual(
    prepareSuite({ ...options, shard: { index: 1, total: 1 } }),
    prepareSuite(options)
  );
});

test('assigns missing strict outputs to the same shard before and after compilation', (t) => {
  const { projectDir, write } = createProject(t);
  write('src/a/nested.test.mts');
  write('src/a.test.ts');
  write('src/b.spec.cts');
  const sibling = write('dist/a.test.js');
  const last = write('dist/b.spec.cjs');
  const firstShard = { projectDir, strict: true, shard: { index: 1, total: 2 } };
  const secondShard = { projectDir, strict: true, shard: { index: 2, total: 2 } };

  const preview = previewSuite(firstShard);

  assert.deepEqual(preview.testFiles, [last]);
  assert.deepEqual(preview.missingFiles, [{
    compiled: path.join(projectDir, 'dist/a/nested.test.mjs'),
    source: path.join(projectDir, 'src/a/nested.test.mts')
  }]);
  assert.throws(() => prepareSuite(firstShard), /Missing compiled tests/);
  assert.deepEqual(prepareSuite(secondShard).testFiles, [sibling]);

  const first = write('dist/a/nested.test.mjs');

  assert.deepEqual(prepareSuite(firstShard).testFiles, [first, last]);
  assert.deepEqual(prepareSuite(secondShard).testFiles, [sibling]);
});

test('lists and executes only the requested shard', (t) => {
  const { write, cli } = createProject(t);
  write('src/a.test.ts');
  write('src/b.test.ts');
  write('dist/a.test.js', "throw Error('unexpected shard');");
  write('dist/b.test.js', "require('node:test').test('second shard', () => {});");

  const list = cli('--shard', '2/2', '--list');
  const result = cli('--shard', '2/2');

  assert.equal(list.status, 0, list.stderr);
  assert.equal(list.stdout, 'dist/b.test.js\n');
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /second shard/);
});

test('scopes stale checks and pruning to the selected shard', (t) => {
  const { projectDir, write, cli } = createProject(t);
  write('src/a.test.ts');
  write('src/b.test.ts');
  const ready = write('dist/a.test.js');
  const stale = write('dist/b.test.js');
  const orphan = write('dist/c.test.js');
  const other = write('dist/d.test.js');
  fs.utimesSync(stale, 1, 1);
  const options = { projectDir, strict: true, prune: true, shard: { index: 1, total: 2 } };

  const dry = cli('--strict', '--prune', '--shard', '1/2', '--dry-run', '--reporter', 'json');

  assert.equal(dry.status, 0, dry.stderr);
  assert.deepEqual(JSON.parse(dry.stdout), previewSuite(options));
  assert.deepEqual(previewSuite(options).filesToPrune, [orphan]);
  assert.ok(fs.existsSync(orphan));

  const plan = prepareSuite(options);

  assert.deepEqual(plan.testFiles, [ready]);
  assert.ok(!fs.existsSync(orphan));
  assert.ok(fs.existsSync(other));
  assert.ok(fs.existsSync(stale));
});

test('blocks pruning in a shard with a missing strict output', (t) => {
  const { projectDir, write } = createProject(t);
  write('src/a.test.ts');
  write('src/b.test.ts');
  write('dist/b.test.js');
  const orphan = write('dist/c.test.js');
  const options = { projectDir, strict: true, prune: true, shard: { index: 1, total: 2 } };

  assert.throws(() => prepareSuite(options), /Missing compiled tests/);
  assert.ok(fs.existsSync(orphan));
});

test('returns an empty plan for a valid shard with no matching files', async (t) => {
  const { projectDir, write } = createProject(t);
  write('src/a.test.ts');
  write('dist/a.test.js');

  const result = await runSuiteAsync({ projectDir, shard: { index: 2, total: 3 } });

  assert.equal(result.status, 'empty');
  assert.equal(result.exitCode, 1);
  assert.deepEqual(result.testFiles, []);
});

test('rejects malformed or duplicate CLI shards before pruning', (t) => {
  const { write, cli } = createProject(t);
  write('src/file.ts');
  const orphan = write('dist/old.test.js');

  for (const args of [
    [], ['0/1'], ['1/0'], ['2/1'], ['1'], ['1/1.5'], ['1/2/3'], ['1/2', '--shard', '1/2']
  ]) {
    const result = cli('--prune', '--shard', ...args);

    assert.equal(result.status, 1);
    assert.match(result.stderr, /shard/);
    assert.ok(fs.existsSync(orphan));
  }
});

test('validates API shard bounds before pruning', (t) => {
  const { projectDir, write } = createProject(t);
  write('src/file.ts');
  const orphan = write('dist/old.test.js');

  for (const shard of [
    null,
    '1/2',
    {},
    { index: 0, total: 1 },
    { index: 2, total: 1 },
    { index: '1', total: 2 },
    { index: 1, total: 1.5 },
    { index: 1, total: Number.MAX_SAFE_INTEGER + 1 }
  ]) {
    const options: SuitePreparationOptions = {
      projectDir,
      prune: true,
      // @ts-expect-error JavaScript callers can supply malformed shards.
      shard
    };

    assert.throws(() => prepareSuite(options), /shard/);
    assert.throws(() => previewSuite(options), /shard/);
    assert.ok(fs.existsSync(orphan));
  }
});

test('returns failure when a filter matches no tests', (t) => {
  const { write, cli } = createProject(t);
  write('src/ok.test.ts');
  write('dist/ok.test.js');

  const result = cli('--filter', 'absent');

  assert.equal(result.status, 1);
});

for (const mode of ['--list', '--dry-run']) {
  test(`${mode} previews pruning without running tests or deleting files`, (t) => {
    const { projectDir, write, cli } = createProject(t);
    const marker = path.join(projectDir, 'executed');
    write('src/ok.test.ts');
    write('dist/ok.test.js', "require('node:fs').writeFileSync('executed', 'yes');");
    const orphan = write('dist/old.spec.js');

    const result = cli(mode, '--prune');

    assert.equal(result.status, 0, result.stderr);
    assert.ok(fs.existsSync(orphan));
    assert.ok(!fs.existsSync(marker));

    if (mode === '--list') {
      assert.equal(result.stdout, 'dist/ok.test.js\ndist/old.spec.js\n');
      assert.match(result.stderr, /Would prune: dist\/old.spec.js/);
    }
    else {
      assert.match(result.stdout, /Ready: dist\/ok.test.js/);
      assert.match(result.stdout, /Would prune: dist\/old.spec.js/);
    }
  });
}

test('reports an orphan as a failure in dry run without pruning', (t) => {
  const { write, cli } = createProject(t);
  write('src/ok.test.ts');
  write('dist/ok.test.js');
  const orphan = write('dist/old.spec.js');

  const result = cli('--dry-run');

  assert.equal(result.status, 1);
  assert.ok(fs.existsSync(orphan));
});

test('missing or outdated outputs block all deletions and appear together in a preview', (t) => {
  const { projectDir, write, cli } = createProject(t);
  const orphan = write('dist/orphan.test.js');
  const source = write('src/missing.test.ts');
  const stale = write('dist/stale.test.js');
  write('src/stale.test.ts');
  fs.utimesSync(stale, 1, 1);
  const options = { projectDir, strict: true, prune: true };
  const code = process.exitCode;

  const preview = previewSuite(options);

  assert.equal(process.exitCode, code);
  assert.equal(preview.exitCode, 1);
  assert.deepEqual(preview.filesToPrune, []);
  assert.deepEqual(preview.orphanFiles, [orphan]);
  assert.equal(preview.missingFiles[0]?.source, source);
  assert.equal(preview.outdatedFiles[0]?.compiled, stale);

  const dry = cli('--dry-run', '--strict', '--prune');

  assert.equal(dry.status, 1);
  assert.match(dry.stdout, /Outdated: dist\/stale.test.js/);
  assert.match(dry.stdout, /Missing compiled test: dist\/missing.test.js/);
  assert.doesNotMatch(dry.stdout, /Would prune/);
  assert.ok(fs.existsSync(orphan));
});

test('blocks pruning when strict checking finds a missing output', (t) => {
  const { write, cli } = createProject(t);
  const orphan = write('dist/orphan.test.js');
  write('src/missing.test.ts');

  const run = cli('--strict', '--prune');

  assert.equal(run.status, 1);
  assert.match(run.stderr, /Missing compiled tests/);
  assert.ok(fs.existsSync(orphan));
});

test('rejects invalid CLI selection options before pruning', (t) => {
  const { write, cli } = createProject(t);
  write('src/file.ts');
  const orphan = write('dist/old.test.js');

  for (const args of [
    ['--list', '--dry-run'], ['--filter'], ['--exclude', ''], ['--strict', '--strict'],
    ['--filter', 'one', '--filter', 'two']
  ]) {
    assert.equal(cli('--prune', ...args).status, 1);
  }

  assert.ok(fs.existsSync(orphan));
});

test('rejects blank API filters before pruning', (t) => {
  const { projectDir, write } = createProject(t);
  write('src/file.ts');
  const orphan = write('dist/old.test.js');

  assert.throws(() => prepareSuite({ projectDir, filter: ' ', prune: true }), /non-empty/);
  assert.ok(fs.existsSync(orphan));
});

test('keeps successful JSON output separate from prune diagnostics', (t) => {
  const { write, cli } = createProject(t);
  write('src/good.test.ts');
  write(
    'dist/good.test.js',
    "console.log('test output'); require('node:test').test('ok', () => {});"
  );
  write('dist/good-old.test.js');
  write('src/bad.test.ts');
  write('dist/bad.test.js', "throw Error('unexpected execution');");

  const pass = cli('--filter', 'good', '--prune', '--reporter', 'json');

  assert.equal(pass.status, 0, pass.stderr);
  assert.match(pass.stderr, /Pruned/);

  const passed = JSON.parse(pass.stdout) as SuiteRunResult;
  assert.equal(passed.status, 'passed');
  assert.equal(passed.counts.passed, 1);
  assert.equal(passed.exitCode, 0);
});

test('reports passed and failed counts for a failing JSON run', (t) => {
  const { write, cli } = createProject(t);
  write('src/good.test.ts');
  write('src/bad.test.ts');
  write('dist/good.test.js', "require('node:test').test('ok', () => {});");
  write(
    'dist/bad.test.js',
    "require('node:test').test('bad', () => { throw Error('expected'); });"
  );

  const fail = cli('--concurrency', '1', '--reporter', 'json');

  assert.equal(fail.status, 1);

  const failed = JSON.parse(fail.stdout) as SuiteRunResult;
  assert.equal(failed.status, 'failed');
  assert.equal(failed.exitCode, 1);
  assert.equal(failed.counts.failed, 1);
  assert.equal(failed.counts.passed, 1);
  assert.equal(failed.testFiles.length, 2);
});

test('reports an empty JSON result for an unmatched filter', (t) => {
  const { write, cli } = createProject(t);
  write('src/good.test.ts');
  write('dist/good.test.js');

  const empty = cli('--filter', 'missing', '--reporter', 'json');

  assert.equal(empty.status, 1);
  assert.equal((JSON.parse(empty.stdout) as SuiteRunResult).status, 'empty');
});

test('JSON preview reports missing tests without modifying output', (t) => {
  const { projectDir, write, cli } = createProject(t);
  write('src/missing.spec.cts');
  const orphan = write('dist/old.test.js');
  const expected = previewSuite({ projectDir, strict: true, prune: true });

  for (const mode of ['--list', '--dry-run']) {
    const result = cli(mode, '--strict', '--prune', '--reporter', 'json');

    assert.equal(result.status, 1);
    assert.deepEqual(JSON.parse(result.stdout), expected);
    assert.ok(fs.existsSync(orphan));
  }
});

test('preserves failure status with TAP output', (t) => {
  const { write, cli } = createProject(t);
  write('src/fail.test.ts');
  write(
    'dist/fail.test.js',
    "require('node:test').test('failed test', () => { throw Error('expected'); });"
  );

  const tap = cli('--reporter', 'tap');

  assert.equal(tap.status, 1, tap.stderr);
  assert.match(tap.stdout, /^TAP version/);
  assert.match(tap.stdout, /not ok 1 - failed test/);
});

test('preserves failure status with JUnit output', (t) => {
  const { write, cli } = createProject(t);
  write('src/fail.test.ts');
  write(
    'dist/fail.test.js',
    "require('node:test').test('failed test', () => { throw Error('expected'); });"
  );

  const junit = cli('--reporter', 'junit');

  assert.equal(junit.status, 1, junit.stderr);
  assert.match(junit.stdout, /<testsuites>/);
  assert.match(junit.stdout, /<failure/);
  assert.match(junit.stdout, /<\/testsuites>/);
});

test('writes one CTRF case per test in the selected shard, including nested failures', (t) => {
  const { write, cli } = createProject(t);
  write('src/a.test.ts');
  write('dist/a.test.js', "throw Error('unexpected execution');");
  write('src/b.test.ts');
  write('dist/b.test.js', [
    "const { describe, test } = require('node:test');",
    "console.log('test output');",
    "describe('outer', () => {",
    "  describe('inner', () => {",
    "    test('works', () => {});",
    "    test.skip('skipped', () => {});",
    "    test.todo('later');",
    "    test('broken', () => { throw Error('expected failure'); });",
    "  });",
    "});",
    "test('works', () => {});"
  ].join('\n'));

  const result = cli('--strict', '--shard', '2/2', '--reporter', 'ctrf');

  assert.equal(result.status, 1, result.stderr);
  assert.ok(result.stdout.endsWith('\n'));
  const report = JSON.parse(result.stdout) as CtrfReport;
  const { summary, tests, tool, errors } = report.results;

  assert.equal(report.reportFormat, 'CTRF');
  assert.equal(report.specVersion, '0.3.0');
  assert.equal(tool.name, 'fwa');
  assert.equal(errors, undefined);
  assert.ok(Number.isSafeInteger(summary.start) && summary.start > 0);
  assert.ok(Number.isSafeInteger(summary.stop) && summary.stop >= summary.start);
  assert.deepEqual(summary, {
    tests: 5, passed: 2, failed: 1, skipped: 1, pending: 1, other: 0,
    start: summary.start, stop: summary.stop, duration: summary.stop - summary.start
  });
  assert.deepEqual(tests.map(({ name, status }) => [name, status]), [
    ['works', 'passed'],
    ['skipped', 'skipped'],
    ['later', 'pending'],
    ['broken', 'failed'],
    ['works', 'passed']
  ]);
  assert.deepEqual(tests[0]?.suite, ['outer', 'inner']);
  assert.equal(tests[4]?.suite, undefined);
  assert.match(tests[3]?.message ?? '', /expected failure/);
  assert.match(tests[3]?.trace ?? '', /expected failure/);

  for (const entry of tests) {
    assert.equal(entry.filePath, 'dist/b.test.js');
    assert.ok(Number.isSafeInteger(entry.duration) && entry.duration >= 0);
  }
});

test('keeps a failing TODO pending in a successful CTRF run', (t) => {
  const { write, cli } = createProject(t);
  write('src/example.test.ts');
  write('dist/example.test.js', [
    "const { test } = require('node:test');",
    "test('later', { todo: true }, () => { throw Error('unfinished'); });"
  ].join('\n'));

  const result = cli('--reporter', 'ctrf');

  assert.equal(result.status, 0, result.stderr);
  const { summary, tests } = (JSON.parse(result.stdout) as CtrfReport).results;

  assert.equal(summary.failed, 0);
  assert.equal(summary.pending, 1);
  assert.equal(tests[0]?.status, 'pending');
});

test('reports a failing suite hook as a CTRF error without inventing a test', (t) => {
  const { write, cli } = createProject(t);
  write('src/hook.test.ts');
  write('dist/hook.test.js', [
    "const { describe, test, after } = require('node:test');",
    "describe('suite', () => {",
    "  test('works', () => {});",
    "  after(() => { throw Error('broken teardown'); });",
    "});"
  ].join('\n'));

  const result = cli('--reporter', 'ctrf');

  assert.equal(result.status, 1, result.stderr);
  const { summary, errors } = (JSON.parse(result.stdout) as CtrfReport).results;

  assert.equal(summary.tests, 1);
  assert.equal(summary.passed, 1);
  assert.match(errors?.[0]?.message ?? '', /broken teardown/);
});

test('writes an empty CTRF report for an empty shard and preserves exit code 1', (t) => {
  const { write, cli } = createProject(t);
  write('src/ok.test.ts');
  write('dist/ok.test.js');

  const result = cli('--reporter', 'ctrf', '--shard', '2/2');

  assert.equal(result.status, 1, result.stderr);
  const { summary, tests } = (JSON.parse(result.stdout) as CtrfReport).results;

  assert.equal(summary.tests, 0);
  assert.deepEqual(tests, []);
});

test('reports CTRF cancellation and preserves API events without a native summary', async (t) => {
  const { projectDir, write } = createProject(t);
  write('src/example.test.ts');
  const file = write('dist/example.test.js');
  const stream = new PassThrough({ objectMode: true });
  const output = new PassThrough();
  const events: string[] = [];
  const code = process.exitCode;
  let written = '';

  output.on('data', (chunk: Buffer) => {
    written += chunk.toString();
  });
  t.mock.method(nodeTest, 'run', () => stream);

  const run = runSuiteAsync({
    projectDir,
    reporter: 'ctrf',
    output,
    onEvent: ({ type }) => events.push(type)
  });

  stream.emit('test:start', { name: 'timeout', nesting: 0 });
  stream.emit('test:fail', {
    file, name: 'timeout', nesting: 0,
    details: { duration_ms: 9.6, error: { failureType: 'testTimeoutFailure' } }
  });
  stream.end();

  const result = await run;
  const { summary, tests } = (JSON.parse(written) as CtrfReport).results;

  assert.equal(result.status, 'failed');
  assert.equal(result.counts.cancelled, 1);
  assert.deepEqual(events, ['fail', 'summary']);
  assert.equal(summary.other, 1);
  assert.deepEqual(tests, [{
    name: 'timeout', status: 'other', rawStatus: 'cancelled', duration: 10,
    filePath: 'dist/example.test.js'
  }]);
  assert.equal(output.writableEnded, false);
  assert.equal(output.listenerCount('error'), 0);
  assert.equal(process.exitCode, code);
});

test('keeps caller-owned JSON output open for empty plans', async (t) => {
  const { projectDir, write } = createProject(t);
  write('src/ok.test.ts');
  write('dist/ok.test.js');
  const plan = prepareSuite({ projectDir, filter: 'absent' });

  let written = '';
  const output = new Writable({
    write(chunk: Buffer, _encoding, callback) {
      setImmediate(() => {
        written += chunk.toString();
        callback();
      });
    }
  });
  const code = process.exitCode;

  const result = await runPreparedSuite(plan, { output, reporter: 'json' });

  assert.deepEqual(JSON.parse(written), result);
  assert.equal(output.writableEnded, false);
  assert.equal(output.listenerCount('error'), 0);
  assert.equal(process.exitCode, code);
});

for (const reporter of ['json', 'ctrf'] as const) {
  test(`rejects ${reporter} write errors without setting the exit code`, async (t) => {
    const { projectDir, write } = createProject(t);
    write('src/ok.test.ts');
    write('dist/ok.test.js');
    const plan = prepareSuite({ projectDir, filter: 'absent' });
    const code = process.exitCode;
    const broken = new Writable({
      write(_chunk, _encoding, callback) {
        callback(new Error('Report output failed'));
      }
    });

    await assert.rejects(runPreparedSuite(plan, {
      output: broken,
      reporter
    }), /Report output failed/);
    assert.equal(process.exitCode, code);
  });
}

for (const [name, value] of [
  ['prune', 'false'],
  ['prune', null],
  ['strict', 'true'],
  ['log', 123],
  ['runnerFile', null]
] as const) {
  test(`rejects invalid ${name} (${JSON.stringify(value)}) before preparation can prune`, (t) => {
    const { projectDir, write } = createProject(t);
    write('src/file.ts');
    const orphan = write('dist/old.test.js');
    const options = { projectDir, prune: true, [name]: value };

    assert.throws(() => prepareSuite(options), new RegExp(name));
    assert.ok(fs.existsSync(orphan));
    assert.throws(() => previewSuite(options), new RegExp(name));
  });
}

for (const [name, value] of [
  ['reporter', 'invalid'],
  ['isolation', 'wrong'],
  ['nodeArgs', '--check'],
  ['nodeArgs', [42]],
  ['onEvent', false],
  ['output', { write: () => true }],
  ['signal', {}]
] as const) {
  test(`rejects invalid ${name} (${JSON.stringify(value)}) before pruning`, async (t) => {
    const { projectDir, write } = createProject(t);
    write('src/file.ts');
    const orphan = write('dist/old.test.js');
    const options = { projectDir, prune: true, [name]: value };

    if (name === 'isolation' || name === 'nodeArgs' || name === 'reporter') {
      assert.throws(() => runSuite(options), new RegExp(name));
    }

    await assert.rejects(runSuiteAsync(options), new RegExp(name));
    assert.ok(fs.existsSync(orphan));
  });
}

test('rejects invalid CLI execution settings before pruning', (t) => {
  const { write, cli } = createProject(t);
  write('src/ok.test.ts');
  const orphan = write('dist/old.test.js');

  for (const args of [
    ['--concurrency', '0'], ['--concurrency', '1.5'], ['--concurrency', '2e3'],
    ['--concurrency', '2', '--concurrency', '3'], ['--reporter', 'missing'],
    ['--reporter', 'tap', '--list'], ['--reporter', 'json', '--reporter', 'spec'],
    ['--reporter', 'ctrf', '--list'], ['--dry-run', '--reporter', 'ctrf']
  ]) {
    const result = cli('--prune', ...args);

    assert.equal(result.status, 1);
    assert.match(result.stderr, /Option|Preview/);
  }

  assert.ok(fs.existsSync(orphan));
});

test('rejects invalid API concurrency before pruning', async (t) => {
  const { projectDir, write } = createProject(t);
  write('src/ok.test.ts');
  const orphan = write('dist/old.test.js');

  for (const concurrency of [0, -1, 1.1, Infinity, NaN, 2 ** 32]) {
    await assert.rejects(runSuiteAsync({ projectDir, prune: true, concurrency }), /concurrency/);
  }

  assert.ok(fs.existsSync(orphan));
});

test('runs each test process after the previous one exits with --concurrency 1', (t) => {
  const { projectDir, write, cli } = createProject(t);

  for (const name of ['a', 'b']) {
    write(`src/${name}.test.ts`);
    write(`dist/${name}.test.js`, `
      const fs = require('node:fs');
      fs.appendFileSync('events', '${name} start\\n');
      process.once('exit', () => fs.appendFileSync('events', '${name} end\\n'));
      require('node:test').test('${name}', () => {});
    `);
  }

  const result = cli('--concurrency', '1');

  assert.equal(result.status, 0, result.stderr);

  const events = fs.readFileSync(path.join(projectDir, 'events'), 'utf8');

  assert.equal(events, 'a start\na end\nb start\nb end\n');
});
