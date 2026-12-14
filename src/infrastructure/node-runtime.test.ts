import { strict as assert } from 'node:assert';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import process from 'node:process';
import { describe, test } from 'node:test';

import {
  assertExplicitNodeTestOptionsSupported,
  supportsNodeTestExecArgv,
  supportsNodeTestIsolation
} from './node-runtime';

describe('supportsNodeTestIsolation', () => {
  test('returns support at the minimum Node.js version and above', () => {
    assert.strictEqual(supportsNodeTestIsolation('22.7.0'), false);
    assert.strictEqual(supportsNodeTestIsolation('22.8.0'), true);
    assert.strictEqual(supportsNodeTestIsolation('23.0.0'), true);
  });
});

describe('supportsNodeTestExecArgv', () => {
  test('returns support at the minimum Node.js version and above', () => {
    assert.strictEqual(supportsNodeTestExecArgv('22.9.0'), false);
    assert.strictEqual(supportsNodeTestExecArgv('22.10.0'), true);
    assert.strictEqual(supportsNodeTestExecArgv('23.0.0'), true);
  });
});

describe('assertExplicitNodeTestOptionsSupported', () => {
  test('rejects inline scripts that would be inherited by test processes', () => {
    const result = spawnSync(process.execPath, [
      '-e', "require('./index.js').runSuite({ projectDir: 'missing' })"
    ], { cwd: path.resolve(__dirname, '..'), encoding: 'utf8' });

    assert.equal(result.status, 1);
    assert.match(result.stderr, /Run fwa from a script file/);
  });

  test('rejects Node modes that can replace the test entrypoint', () => {
    for (const flag of [
      '--check', '-c', '--version', '-v', '--help', '-h', '--eval=0', '-e',
      '--print', '-p', '-pe', '--run=build', '--v8-options', '--test', '-'
    ]) {
      assert.throws(
        () => assertExplicitNodeTestOptionsSupported(
          { nodeArgs: ['--no-warnings', flag] },
          '22.10.0'
        ),
        /can prevent execution/
      );
    }

    assert.doesNotThrow(() => assertExplicitNodeTestOptionsSupported({
      nodeArgs: ['--no-warnings', '--conditions=development', '--require', './setup.js']
    }, '22.10.0'));

    assert.throws(() => assertExplicitNodeTestOptionsSupported({
      nodeArgs: ['--no-warnings', 'other.js']
    }, '22.10.0'), /positional/);

    assert.throws(() => assertExplicitNodeTestOptionsSupported({
      nodeArgs: ['--require']
    }, '22.10.0'), /requires a value/);
  });

  test('accepts default options on older Node.js versions', () => {
    assert.doesNotThrow(() => {
      assertExplicitNodeTestOptionsSupported({}, '20.19.0');
    });
  });

  test('rejects explicit isolation on unsupported Node.js versions', () => {
    assert.throws(
      () => {
        assertExplicitNodeTestOptionsSupported({
          isolation: 'process'
        }, '22.7.0');
      },
      /Test isolation requires Node\.js >= 22\.8\.0/
    );
  });

  test('rejects node args on unsupported Node.js versions', () => {
    assert.throws(
      () => {
        assertExplicitNodeTestOptionsSupported({
          nodeArgs: [
            '--no-warnings'
          ]
        }, '22.9.0');
      },
      /Node args require Node\.js >= 22\.10\.0/
    );
  });
});
