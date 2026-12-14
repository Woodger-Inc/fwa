import { strict as assert } from 'node:assert';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { test, type TestContext } from 'node:test';

import { prepareSuite, previewSuite } from './index';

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
