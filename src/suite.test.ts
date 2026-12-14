import { strict as assert } from 'node:assert';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { test, type TestContext } from 'node:test';

import { prepareSuite } from './index';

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
