import { strict as assert } from 'node:assert';
import { PassThrough, Writable } from 'node:stream';
import nodeTest, {
  describe,
  test,
  type RunOptions
} from 'node:test';

import type { SuiteEvent } from '../application/run-suite';
import {
  runNodeTestFiles,
  runNodeTestFilesAsync
} from './node-test';

describe('runNodeTestFiles', () => {
  test('sets exit code for an unmarked native test failure', (t) => {
    const testStream = new PassThrough({ objectMode: true });
    const reporterStream = new PassThrough();
    const output = new PassThrough();
    const exitCodes: number[] = [];

    t.mock.method(testStream, 'compose', () => reporterStream);
    t.mock.method(
      nodeTest,
      'run',
      () => testStream
    );

    runNodeTestFiles(
      ['/project/dist/example.test.js'],
      'process',
      [],
      {
        output,
        reportError: () => {
          assert.fail('Unexpected test runner error');
        },
        setExitCode: (code) => {
          exitCodes.push(code);
        }
      }
    );

    testStream.emit('test:fail', {
      details: {
        error: {
          failureType: 'testCodeFailure'
        },
        type: 'test'
      },
      name: 'example',
      nesting: 0,
      testNumber: 1
    });

    assert.deepStrictEqual(exitCodes, [1]);
  });

  test('reports a malformed failure event and sets the exit code', (t) => {
    const stream = new PassThrough({ objectMode: true });
    const errors: unknown[] = [];
    const exitCodes: number[] = [];

    t.mock.method(nodeTest, 'run', () => stream);
    t.mock.method(stream, 'compose', () => stream);

    runNodeTestFiles(['/project/dist/example.test.js'], 'process', [], {
      output: new PassThrough({ objectMode: true }),
      reportError: (error) => errors.push(error),
      setExitCode: (code) => exitCodes.push(code)
    });

    stream.emit('test:fail', { nesting: 0, skip: {} });
    stream.end();

    assert.deepEqual(exitCodes, [1]);
    assert.deepEqual(errors, [new TypeError('Invalid test:fail event.')]);
  });

  test('reports native test stream errors and sets exit code', (t) => {
    const testStream = new PassThrough({ objectMode: true });
    const reporterStream = new PassThrough();
    const output = new PassThrough();
    const error = new Error('native test stream failed');
    const errors: unknown[] = [];
    const exitCodes: number[] = [];

    t.mock.method(testStream, 'compose', () => reporterStream);
    t.mock.method(
      nodeTest,
      'run',
      () => testStream
    );

    runNodeTestFiles(
      ['/project/dist/example.test.js'],
      'process',
      [],
      {
        output,
        reportError: (reportedError) => {
          errors.push(reportedError);
        },
        setExitCode: (code) => {
          exitCodes.push(code);
        }
      }
    );

    testStream.emit('error', error);

    assert.deepStrictEqual(exitCodes, [1]);
    assert.deepStrictEqual(errors, [error]);
  });

  test('reports spec reporter errors and sets exit code', (t) => {
    const testStream = new PassThrough({ objectMode: true });
    const reporterStream = new PassThrough();
    const output = new PassThrough();
    const error = new Error('spec reporter failed');
    const errors: unknown[] = [];
    const exitCodes: number[] = [];

    t.mock.method(testStream, 'compose', () => reporterStream);
    t.mock.method(
      nodeTest,
      'run',
      () => testStream
    );

    runNodeTestFiles(
      ['/project/dist/example.test.js'],
      'process',
      [],
      {
        output,
        reportError: (reportedError) => {
          errors.push(reportedError);
        },
        setExitCode: (code) => {
          exitCodes.push(code);
        }
      }
    );

    reporterStream.emit('error', error);

    assert.deepStrictEqual(exitCodes, [1]);
    assert.deepStrictEqual(errors, [error]);
  });
});

describe('runNodeTestFilesAsync', () => {
  test('forwards explicit and automatic concurrency to the native runner', async (t) => {
    const values: RunOptions['concurrency'][] = [];
    t.mock.method(nodeTest, 'run', (options: RunOptions) => {
      values.push(options.concurrency);
      const stream = new PassThrough({ objectMode: true });
      stream.end();

      return stream;
    });

    const files = ['/project/dist/a.test.js', '/project/dist/b.test.js'];

    await runNodeTestFilesAsync(files, 'process', []);
    await runNodeTestFilesAsync(files, 'process', [], { concurrency: 1 });
    await runNodeTestFilesAsync(files, 'process', [], { concurrency: 4 });

    assert.deepEqual(values, [true, 1, 4]);
  });

  for (const [event, data] of [
    ['test:summary', { success: true, duration_ms: 1 }],
    ['test:summary', { success: true, duration_ms: 1, counts: { passed: '1' } }],
    ['test:fail', { nesting: 0, details: { error: { failureType: 1 } } }],
    ['test:pass', { nesting: '0' }],
    ['test:pass', null]
  ] as const) {
    test(`rejects malformed ${event} data ${JSON.stringify(data)}`, async (t) => {
      const stream = new PassThrough({ objectMode: true });

      t.mock.method(nodeTest, 'run', () => stream);

      const result = runNodeTestFilesAsync(['/project/dist/example.test.js'], 'process', []);

      stream.emit(event, data);
      stream.end();

      await assert.rejects(result, new RegExp(event));
    });
  }

  test('derives missing failure counts from a native summary', async (t) => {
    const stream = new PassThrough({ objectMode: true });

    t.mock.method(nodeTest, 'run', () => stream);

    const result = runNodeTestFilesAsync(['/project/dist/example.test.js'], 'process', []);

    stream.emit('test:summary', {
      counts: { cancelled: 0, passed: 1, skipped: 1, suites: 0, tests: 3, todo: 0 },
      duration_ms: 5,
      success: false
    });
    stream.end();

    assert.equal((await result).counts.failed, 1);
  });

  test('returns the native summary', async (t) => {
    const testStream = new PassThrough({ objectMode: true });
    const reporterStream = new PassThrough();
    const output = new PassThrough();

    t.mock.method(testStream, 'compose', () => {
      testStream.resume();

      return reporterStream;
    });
    t.mock.method(
      nodeTest,
      'run',
      () => testStream
    );

    const resultPromise = runNodeTestFilesAsync(
      ['/project/dist/example.test.js'],
      'process',
      [],
      {
        output
      }
    );

    testStream.emit('test:pass', {
      details: {
        duration_ms: 1
      },
      name: 'example',
      nesting: 0,
      testNumber: 1
    });
    testStream.emit('test:summary', {
      counts: {
        cancelled: 0,
        failed: 0,
        passed: 1,
        skipped: 0,
        suites: 0,
        tests: 1,
        todo: 0,
        topLevel: 1
      },
      duration_ms: 12,
      file: undefined,
      success: true
    });
    testStream.end();
    reporterStream.end();

    const result = await resultPromise;

    assert.deepStrictEqual(result, {
      success: true,
      counts: {
        cancelled: 0,
        failed: 0,
        passed: 1,
        skipped: 0,
        suites: 0,
        tests: 1,
        todo: 0
      },
      durationMs: 12
    });
  });

  test('forwards native event data with normalized event types', async (t) => {
    const testStream = new PassThrough({ objectMode: true });
    const events: SuiteEvent[] = [];
    const pass = { name: 'example', nesting: 0, testNumber: 1 };
    const stdout = { message: 'example output' };
    const stderr = { message: 'example diagnostic' };
    const summary = {
      counts: {
        cancelled: 0,
        failed: 0,
        passed: 1,
        skipped: 0,
        suites: 0,
        tests: 1,
        todo: 0,
        topLevel: 1
      },
      duration_ms: 1,
      file: undefined,
      success: true
    };

    t.mock.method(
      nodeTest,
      'run',
      () => testStream
    );

    const resultPromise = runNodeTestFilesAsync(
      ['/project/dist/example.test.js'],
      'process',
      [],
      {
        onEvent: (event) => {
          events.push(event);
        }
      }
    );

    testStream.emit('test:pass', pass);
    testStream.emit('test:stdout', stdout);
    testStream.emit('test:stderr', stderr);
    testStream.emit('test:summary', summary);
    testStream.end();

    await resultPromise;

    assert.deepStrictEqual(events, [
      { type: 'pass', data: pass },
      { type: 'stdout', data: stdout },
      { type: 'stderr', data: stderr },
      { type: 'summary', data: summary }
    ]);
  });

  test('represents failed tests in the resolved result', async (t) => {
    const testStream = new PassThrough({ objectMode: true });
    const reporterStream = new PassThrough();

    t.mock.method(testStream, 'compose', () => {
      testStream.resume();

      return reporterStream;
    });
    t.mock.method(
      nodeTest,
      'run',
      () => testStream
    );

    const resultPromise = runNodeTestFilesAsync(
      ['/project/dist/example.test.js'],
      'process',
      [],
      {
        output: new PassThrough()
      }
    );

    testStream.emit('test:fail', {
      details: {
        duration_ms: 1,
        error: new Error('failed')
      },
      name: 'example',
      nesting: 0,
      testNumber: 1
    });
    testStream.emit('test:summary', {
      counts: {
        cancelled: 0,
        failed: 1,
        passed: 0,
        skipped: 0,
        suites: 0,
        tests: 1,
        todo: 0,
        topLevel: 1
      },
      duration_ms: 8,
      file: undefined,
      success: false
    });
    testStream.end();
    reporterStream.end();

    const result = await resultPromise;

    assert.strictEqual(result.success, false);
    assert.strictEqual(result.counts.failed, 1);
  });

  test('normalizes TODO failures without a native summary', async (t) => {
    const testStream = new PassThrough({ objectMode: true });
    const events: string[] = [];

    t.mock.method(
      nodeTest,
      'run',
      () => testStream
    );

    const resultPromise = runNodeTestFilesAsync(
      ['/project/dist/example.test.js'],
      'process',
      [],
      {
        onEvent: (event) => {
          events.push(event.type);
        }
      }
    );

    testStream.emit('test:fail', {
      details: {
        duration_ms: 1,
        error: {
          failureType: 'testCodeFailure'
        }
      },
      name: 'expected failure',
      nesting: 0,
      testNumber: 1,
      todo: true
    });
    testStream.end();

    const result = await resultPromise;

    assert.strictEqual(result.success, true);
    assert.deepStrictEqual(result.counts, {
      cancelled: 0,
      failed: 0,
      passed: 0,
      skipped: 0,
      suites: 0,
      tests: 1,
      todo: 1
    });
    assert.ok(result.durationMs >= 0);
    assert.deepStrictEqual(events, ['fail', 'summary']);
  });

  test('normalizes cancellations without a native summary', async (t) => {
    const testStream = new PassThrough({ objectMode: true });

    t.mock.method(
      nodeTest,
      'run',
      () => testStream
    );

    const resultPromise = runNodeTestFilesAsync(
      ['/project/dist/example.test.js'],
      'process',
      []
    );

    testStream.emit('test:fail', {
      details: {
        duration_ms: 1,
        error: {
          failureType: 'testAborted'
        }
      },
      name: 'cancelled',
      nesting: 0,
      testNumber: 1
    });
    testStream.end();

    const result = await resultPromise;

    assert.strictEqual(result.success, false);
    assert.deepStrictEqual(result.counts, {
      cancelled: 1,
      failed: 0,
      passed: 0,
      skipped: 0,
      suites: 0,
      tests: 1,
      todo: 0
    });
  });

  test('rejects errors thrown by the event callback', async (t) => {
    const testStream = new PassThrough({ objectMode: true });
    const callbackError = new Error('event callback failed');

    t.mock.method(
      nodeTest,
      'run',
      () => testStream
    );

    const resultPromise = runNodeTestFilesAsync(
      ['/project/dist/example.test.js'],
      'process',
      [],
      {
        onEvent: () => {
          throw callbackError;
        }
      }
    );

    testStream.emit('test:pass', {
      details: {
        duration_ms: 1
      },
      name: 'example',
      nesting: 0,
      testNumber: 1
    });

    await assert.rejects(resultPromise, callbackError);
  });

  test('normalizes non-Error event callback failures', async (t) => {
    const testStream = new PassThrough({ objectMode: true });

    t.mock.method(
      nodeTest,
      'run',
      () => testStream
    );

    const resultPromise = runNodeTestFilesAsync(
      ['/project/dist/example.test.js'],
      'process',
      [],
      {
        onEvent: () => {
          // This test deliberately violates the throwing convention to verify
          // that the async boundary normalizes arbitrary JavaScript values.
          // oxlint-disable-next-line typescript/only-throw-error
          throw 'event callback failed';
        }
      }
    );

    testStream.emit('test:pass', {
      details: {
        duration_ms: 1
      },
      name: 'example',
      nesting: 0,
      testNumber: 1
    });

    await assert.rejects(resultPromise, (error: unknown) => {
      assert.ok(error instanceof Error);
      assert.strictEqual(error.message, 'event callback failed');
      return true;
    });
  });

  test('waits for reporter writes to complete', async (t) => {
    const testStream = new PassThrough({ objectMode: true });
    const reporterStream = new PassThrough();
    let completeWrite: (() => void) | undefined;
    const output = new Writable({
      write(_chunk, _encoding, callback) {
        completeWrite = callback;
      }
    });

    t.after(() => {
      output.destroy();
    });
    t.mock.method(testStream, 'compose', () => {
      testStream.resume();

      return reporterStream;
    });
    t.mock.method(
      nodeTest,
      'run',
      () => testStream
    );

    let settled = false;
    const resultPromise = runNodeTestFilesAsync(
      ['/project/dist/example.test.js'],
      'process',
      [],
      {
        output
      }
    );

    void resultPromise.then(
      () => {
        settled = true;
      },
      () => {
        settled = true;
      }
    );

    testStream.emit('test:summary', {
      counts: {
        cancelled: 0,
        failed: 0,
        passed: 1,
        skipped: 0,
        suites: 0,
        tests: 1,
        todo: 0,
        topLevel: 1
      },
      duration_ms: 4,
      file: undefined,
      success: true
    });
    testStream.end();
    reporterStream.end('formatted output');

    await new Promise<void>((resolve) => {
      setImmediate(resolve);
    });

    assert.strictEqual(settled, false);
    assert.ok(completeWrite !== undefined);

    completeWrite();
    await resultPromise;
  });

  test('keeps caller output open after reporting', async (t) => {
    const testStream = new PassThrough({ objectMode: true });
    const reporterStream = new PassThrough();
    const output = new Writable({
      write(_chunk, _encoding, callback) {
        callback();
      }
    });

    const initialErrorListeners = output.listenerCount('error');

    t.after(() => {
      output.destroy();
    });
    t.mock.method(testStream, 'compose', () => {
      testStream.resume();

      return reporterStream;
    });
    t.mock.method(
      nodeTest,
      'run',
      () => testStream
    );

    const resultPromise = runNodeTestFilesAsync(
      ['/project/dist/example.test.js'],
      'process',
      [],
      { output }
    );

    testStream.end();
    reporterStream.end('formatted output');

    await resultPromise;

    assert.strictEqual(output.writableEnded, false);
    assert.strictEqual(
      output.listenerCount('error'),
      initialErrorListeners
    );
  });

  test('rejects output errors after native test completion', async (t) => {
    const testStream = new PassThrough({ objectMode: true });
    const reporterStream = new PassThrough();
    let completeWrite: ((error: Error) => void) | undefined;
    const output = new Writable({
      write(_chunk, _encoding, callback) {
        completeWrite = callback;
      }
    });

    const initialErrorListeners = output.listenerCount('error');

    t.mock.method(testStream, 'compose', () => {
      testStream.resume();

      return reporterStream;
    });
    t.mock.method(
      nodeTest,
      'run',
      () => testStream
    );

    const resultPromise = runNodeTestFilesAsync(
      ['/project/dist/example.test.js'],
      'process',
      [],
      {
        output
      }
    );

    testStream.emit('test:summary', {
      counts: {
        cancelled: 0,
        failed: 0,
        passed: 1,
        skipped: 0,
        suites: 0,
        tests: 1,
        todo: 0,
        topLevel: 1
      },
      duration_ms: 4,
      file: undefined,
      success: true
    });
    testStream.end();
    reporterStream.end('formatted output');

    await new Promise<void>((resolve) => {
      setImmediate(resolve);
    });

    assert.ok(completeWrite !== undefined);
    completeWrite(new Error('output failed'));

    await assert.rejects(resultPromise, /output failed/);
    assert.strictEqual(
      output.listenerCount('error'),
      initialErrorListeners
    );
  });
});
