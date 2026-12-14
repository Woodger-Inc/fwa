import { strict as assert } from 'node:assert';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { Writable } from 'node:stream';
import { test, type TestContext } from 'node:test';

import {
  prepareSuite,
  previewSuite,
  runPreparedSuite,
  runSuite,
  runSuiteAsync,
  type SuiteRunResult
} from './index';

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
      cwd: projectDir, env, encoding: 'utf8', timeout: 10000
    });
    assert.ifError(result.error);
    return result;
  }

  write('tsconfig.json', JSON.stringify({ compilerOptions: { rootDir: 'src', outDir: 'dist' } }));
  return { projectDir, write, cli };
}

test('executes native ESM and CommonJS tests and validates the corresponding sources', (t) => {
  const { projectDir, write, cli } = createProject(t);
  write('src/a.test.mts');
  write('src/b.spec.cts');
  const esm = write('dist/a.test.mjs', "import { test } from 'node:test'; test('esm test', () => {});");
  const cjs = write('dist/b.spec.cjs', "require('node:test').test('cjs spec', () => {});");

  assert.deepEqual(prepareSuite({ projectDir }).testFiles, [esm, cjs]);
  const result = cli();
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /esm test/);
  assert.match(result.stdout, /cjs spec/);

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
  assert.throws(() => prepareSuite(options), /Missing compiled tests[\s\S]*src\/unit\/missing.test.mts/);
});

test('strict checking skips emitted files, dependencies and the runner itself', (t) => {
  const { projectDir, write } = createProject(t);
  write('tsconfig.json', JSON.stringify({
    compilerOptions: { outDir: 'build', checkJs: true }, exclude: []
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
  const kept = write('dist/services/user.test.js', "require('node:test').test('selected user', () => {});");
  const pruned = write('dist/services/old.test.js');
  const excluded = write('dist/services/integration/old.test.js');
  const other = write('dist/other.test.js');
  const options = {
    projectDir, filter: 'services\\', exclude: 'integration', strict: true, prune: true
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
  assert.equal(cli('--filter', 'absent').status, 1);
});

test('list and dry run never execute tests or prune files', (t) => {
  const { projectDir, write, cli } = createProject(t);
  const marker = path.join(projectDir, 'executed');
  write('src/ok.test.ts');
  write('dist/ok.test.js', "require('node:fs').writeFileSync('executed', 'yes');");
  const orphan = write('dist/old.spec.js');
  const list = cli('--list', '--prune');
  assert.equal(list.status, 0, list.stderr);
  assert.equal(list.stdout, 'dist/ok.test.js\ndist/old.spec.js\n');
  assert.match(list.stderr, /Would prune: dist\/old.spec.js/);
  const dry = cli('--prune', '--dry-run');
  assert.equal(dry.status, 0, dry.stderr);
  assert.match(dry.stdout, /Ready: dist\/ok.test.js/);
  assert.match(dry.stdout, /Would prune: dist\/old.spec.js/);
  assert.equal(cli('--dry-run').status, 1);
  assert.ok(fs.existsSync(orphan));
  assert.ok(!fs.existsSync(marker));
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
  fs.utimesSync(stale, 2000000000, 2000000000);
  const run = cli('--strict', '--prune');
  assert.equal(run.status, 1);
  assert.match(run.stderr, /Missing compiled tests/);
  assert.ok(fs.existsSync(orphan));
});

test('invalid preview and selection options fail before pruning', (t) => {
  const { projectDir, write, cli } = createProject(t);
  write('src/file.ts');
  const orphan = write('dist/old.test.js');
  for (const args of [
    ['--list', '--dry-run'], ['--filter'], ['--exclude', ''], ['--strict', '--strict'],
    ['--filter', 'one', '--filter', 'two']
  ]) {
    assert.equal(cli('--prune', ...args).status, 1);
  }
  assert.throws(() => prepareSuite({ projectDir, filter: ' ', prune: true }), /non-empty/);
  assert.ok(fs.existsSync(orphan));
});

test('JSON reports distinguish passed, failed and empty selections', (t) => {
  const { write, cli } = createProject(t);
  write('src/good.test.ts');
  write('src/bad.test.ts');
  write('dist/good.test.js', "console.log('test output'); require('node:test').test('ok', () => {});");
  write('dist/bad.test.js', "require('node:test').test('bad', () => { throw Error('expected'); });");
  write('dist/good-old.test.js');

  const pass = cli('--filter', 'good', '--prune', '--reporter', 'json');
  assert.equal(pass.status, 0, pass.stderr);
  assert.match(pass.stderr, /Pruned/);
  const passed = JSON.parse(pass.stdout) as SuiteRunResult;
  assert.equal(passed.status, 'passed');
  assert.equal(passed.counts.passed, 1);
  assert.equal(passed.exitCode, 0);

  const fail = cli('--concurrency', '1', '--reporter', 'json');
  assert.equal(fail.status, 1);
  const failed = JSON.parse(fail.stdout) as SuiteRunResult;
  assert.equal(failed.status, 'failed');
  assert.equal(failed.exitCode, 1);
  assert.equal(failed.counts.failed, 1);
  assert.equal(failed.counts.passed, 1);
  assert.equal(failed.testFiles.length, 2);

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

test('TAP and JUnit preserve test failure exit codes', (t) => {
  const { write, cli } = createProject(t);
  write('src/fail.test.ts');
  write('dist/fail.test.js', "require('node:test').test('failed test', () => { throw Error('expected'); });");
  const tap = cli('--reporter', 'tap');
  assert.equal(tap.status, 1, tap.stderr);
  assert.match(tap.stdout, /^TAP version/);
  assert.match(tap.stdout, /not ok 1 - failed test/);
  const junit = cli('--reporter', 'junit');
  assert.equal(junit.status, 1, junit.stderr);
  assert.match(junit.stdout, /<testsuites>/);
  assert.match(junit.stdout, /<failure/);
  assert.match(junit.stdout, /<\/testsuites>/);
});

test('JSON output honors caller ownership and reports write errors for empty plans', async (t) => {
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
  const broken = new Writable({
    write(_chunk, _encoding, callback) {
      callback(new Error('JSON output failed'));
    }
  });
  await assert.rejects(runPreparedSuite(plan, {
    output: broken, reporter: 'json'
  }), /JSON output failed/);
  assert.equal(process.exitCode, code);
});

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
  ['isolation', 'wrong'],
  ['nodeArgs', '--check'],
  ['nodeArgs', [42]],
  ['onEvent', false],
  ['output', { write: () => true }],
  ['signal', {}]
] as const) {
  test(`rejects invalid ${name} before execution can prune (${JSON.stringify(value)})`, async (t) => {
    const { projectDir, write } = createProject(t);
    write('src/file.ts');
    const orphan = write('dist/old.test.js');
    const options = { projectDir, prune: true, [name]: value };

    if (name === 'isolation' || name === 'nodeArgs') {
      assert.throws(() => runSuite(options), new RegExp(name));
    }

    await assert.rejects(runSuiteAsync(options), new RegExp(name));
    assert.ok(fs.existsSync(orphan));
  });
}

test('rejects invalid execution settings before any pruning', async (t) => {
  const { projectDir, write, cli } = createProject(t);
  write('src/ok.test.ts');
  const orphan = write('dist/old.test.js');
  for (const args of [
    ['--concurrency', '0'], ['--concurrency', '1.5'], ['--concurrency', '2e3'],
    ['--concurrency', '2', '--concurrency', '3'], ['--reporter', 'missing'],
    ['--reporter', 'tap', '--list'], ['--reporter', 'json', '--reporter', 'spec']
  ]) {
    const result = cli('--prune', ...args);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Option|Preview/);
  }
  for (const concurrency of [0, -1, 1.1, Infinity, NaN, 2 ** 32]) {
    await assert.rejects(runSuiteAsync({ projectDir, prune: true, concurrency }), /concurrency/);
  }
  await assert.rejects(runSuiteAsync({
    projectDir, prune: true, reporter: 'invalid' as 'spec'
  }), /reporter/);
  assert.ok(fs.existsSync(orphan));
});

test('the CLI can serialize test processes with --concurrency 1', (t) => {
  const { projectDir, write, cli } = createProject(t);
  for (const name of ['a', 'b']) {
    write(`src/${name}.test.ts`);
    write(`dist/${name}.test.js`, `
      const fs = require('node:fs');
      require('node:test').test('${name}', async () => {
        fs.appendFileSync('events', '${name} start\\n');
        await new Promise(resolve => setTimeout(resolve, 50));
        fs.appendFileSync('events', '${name} end\\n');
      });
    `);
  }
  const result = cli('--concurrency', '1');
  assert.equal(result.status, 0, result.stderr);
  assert.equal(fs.readFileSync(path.join(projectDir, 'events'), 'utf8'), 'a start\na end\nb start\nb end\n');
});
