/**
 * Adapts node:test streams and reporters to suite events and execution results.
 * File selection and pruning finish before this adapter receives the test paths.
 * Callers retain ownership of their output streams and process status.
 */

import { performance } from 'node:perf_hooks';
import { Writable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { run, type RunOptions } from 'node:test';
import { junit, spec, tap } from 'node:test/reporters';

import type {
  SuiteEvent,
  SuiteExecutionOptions,
  SuiteOutput,
  SuiteRunResult,
  SuiteTestCounts
} from '../application/run-suite';
import {
  defaultRunnerConfig,
  isDocumentReporter,
  type DocumentReporter,
  type SuiteReporter
} from '../config';
import type { TestIsolation } from '../config.types';
import {
  assertNodeTestExecArgvSupported,
  assertNodeTestIsolationSupported,
  supportsNodeTestIsolation
} from './node-runtime';

export type RunNodeTestFilesDependencies = {
  output: NodeJS.WritableStream;
  reportError(error: unknown): void;
  setExitCode(code: number): void;
};

export type RunNodeTestFilesAsyncOptions = Omit<SuiteExecutionOptions, 'isolation' | 'nodeArgs'>;

const nativeReporters = { spec, tap, junit };

export type NodeTestExecutionResult = {
  success: boolean;
  counts: SuiteTestCounts;
  durationMs: number;
};

type NativeSummary = {
  counts: {
    cancelled: number;
    failed?: number;
    passed: number;
    skipped: number;
    suites: number;
    tests: number;
    todo: number;
  };
  duration_ms: number;
  success: boolean;
};

type NativeTestResultEvent = {
  details?: {
    duration_ms?: unknown;
    error?: {
      cause?: unknown;
      failureType?: string;
      message?: unknown;
      stack?: unknown;
    };
    type?: string;
  };
  file?: unknown;
  name?: unknown;
  nesting: number;
  skip?: string | boolean;
  todo?: string | boolean;
};

type TestOutcome = Exclude<keyof SuiteTestCounts, 'tests' | 'suites'>;

/** Internal reporting hooks include hierarchy and the outcome used for fallback counts. */
export type NodeTestObserver = {
  start(event: { nesting: number; name: string }): void;
  result(event: NativeTestResultEvent, outcome: TestOutcome): void;
};

const cancelledFailureTypes = new Set([
  'cancelledByParent',
  'testAborted',
  'testTimeoutFailure'
]);

// The native in-process harness and imported test modules survive a run.
// A second stream may never end, even after the first one has completed.
let inProcessRunStarted = false;

/** Reject unsupported cancellation and reuse of the process-wide test harness. */
export function assertInProcessRunAvailable(
  isolation: TestIsolation | undefined,
  signal?: AbortSignal
): void {
  if (isolation !== 'none') {
    return;
  }

  if (signal !== undefined) {
    throw new Error('AbortSignal requires isolation "process".');
  }

  if (inProcessRunStarted) {
    throw new Error('Isolation "none" supports only one run. Use isolation "process" for repeated runs.');
  }
}

/** Reserve in-process execution only after Node returns a stream. */
function startTestRun(
  testFiles: string[],
  isolation: TestIsolation,
  nodeArgs: readonly string[],
  concurrency?: number,
  signal?: AbortSignal
): ReturnType<typeof run> {
  assertInProcessRunAvailable(isolation, signal);

  const stream = run(createRunOptions(testFiles, isolation, nodeArgs, concurrency, signal));

  if (isolation === 'none') {
    inProcessRunStarted = true;
  }

  return stream;
}

/** Omit unsupported native options when the caller uses compatible defaults. */
function createRunOptions(
  testFiles: string[],
  isolation: TestIsolation,
  nodeArgs: readonly string[],
  concurrency?: number,
  signal?: AbortSignal
): RunOptions {
  const runOptions: RunOptions = {
    files: testFiles,
    concurrency: concurrency ?? defaultRunnerConfig.nodeTest.concurrency
  };

  // Older supported Node.js versions ignore newer run() options. Keep the
  // default path compatible, but fail if a non-default behavior is required.
  if (supportsNodeTestIsolation()) {
    runOptions.isolation = isolation;
  }
  else if (isolation === 'none') {
    assertNodeTestIsolationSupported();
  }

  if (nodeArgs.length > 0) {
    assertNodeTestExecArgvSupported();
    runOptions.execArgv = nodeArgs;
  }

  if (signal !== undefined) {
    runOptions.signal = signal;
  }

  return runOptions;
}

/** Allocate independent counters for runs without a native summary. */
function createEmptyCounts(): SuiteTestCounts {
  return {
    cancelled: 0,
    failed: 0,
    passed: 0,
    skipped: 0,
    suites: 0,
    tests: 0,
    todo: 0
  };
}

/** Native event payloads vary by Node.js version. Only inspect fields used by the runner. */
function isEventData(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Validate the fields used to distinguish failures, skips and cancellations. */
function isNativeTestResult(value: unknown): value is NativeTestResultEvent {
  if (!isEventData(value)) {
    return false;
  }

  const { nesting, skip, todo, details } = value;

  if (typeof nesting !== 'number' || !Number.isSafeInteger(nesting) || nesting < 0) {
    return false;
  }

  for (const marker of [skip, todo]) {
    if (marker !== undefined && typeof marker !== 'string' && typeof marker !== 'boolean') {
      return false;
    }
  }

  if (details === undefined) {
    return true;
  }

  if (!isEventData(details)) {
    return false;
  }

  const { type, error } = details;

  if (type !== undefined && typeof type !== 'string') {
    return false;
  }

  if (error === undefined) {
    return true;
  }

  return isEventData(error)
    && (error['failureType'] === undefined || typeof error['failureType'] === 'string');
}

/** Check native counters before deriving a result or notifying callers. */
function isNativeSummary(value: unknown): value is NativeSummary {
  if (!isEventData(value) || typeof value['success'] !== 'boolean') {
    return false;
  }

  const { counts, duration_ms: duration } = value;

  if (!isEventData(counts) || typeof duration !== 'number' || !Number.isFinite(duration)) {
    return false;
  }

  for (const key of ['cancelled', 'failed', 'passed', 'skipped', 'suites', 'tests', 'todo']) {
    const count = counts[key];

    if (key === 'failed' && count === undefined) {
      continue;
    }

    if (typeof count !== 'number' || !Number.isSafeInteger(count) || count < 0) {
      return false;
    }
  }

  return duration >= 0;
}

/** Derive failures on runtimes that omit the failed counter. */
function normalizeSummaryCounts(summary: NativeSummary): SuiteTestCounts {
  const failed = summary.counts.failed ?? Math.max(
    0,
    summary.counts.tests
      - summary.counts.passed
      - summary.counts.skipped
      - summary.counts.todo
      - summary.counts.cancelled
  );

  return {
    cancelled: summary.counts.cancelled,
    failed,
    passed: summary.counts.passed,
    skipped: summary.counts.skipped,
    suites: summary.counts.suites,
    tests: summary.counts.tests,
    todo: summary.counts.todo
  };
}

/** Classify each event once for reporters and runtimes without a native summary. */
function testOutcome(event: NativeTestResultEvent, passed: boolean): TestOutcome {
  if (event.skip !== undefined) {
    return 'skipped';
  }

  if (event.todo !== undefined) {
    return 'todo';
  }

  if (
    event.details?.type !== 'suite'
    && event.details?.error?.failureType !== undefined
    && cancelledFailureTypes.has(event.details.error.failureType)
  ) {
    return 'cancelled';
  }

  return passed ? 'passed' : 'failed';
}

/** Normalize arbitrary callback failures for stream error handling. */
function toError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error));
}

/** Isolate pipeline teardown from the caller-owned destination. */
function createOutputForwarder(output: SuiteOutput): {
  dispose(): void;
  stream: Writable;
} {
  const stream = new Writable({
    /** Wait for the destination callback before accepting another chunk. */
    write(chunk: unknown, _encoding, callback) {
      if (
        typeof chunk !== 'string'
        && !(chunk instanceof Uint8Array)
      ) {
        callback(new TypeError(
          'Reporter output chunk must be a string or Uint8Array'
        ));
        return;
      }

      try {
        output.write(chunk, (error?: Error | null) => {
          callback(error ?? undefined);
        });
      }
      catch (error) {
        callback(toError(error));
      }
    }
  });

  /** Propagate destination errors to the active pipeline. */
  const handleOutputError = (error: unknown): void => {
    stream.destroy(toError(error));
  };

  output.on('error', handleOutputError);

  return {
    /** Detach only the listener registered for this run. */
    dispose: () => {
      output.removeListener('error', handleOutputError);
    },
    stream
  };
}

/** Write a single JSON document without changing the result returned to the caller. */
export async function writeJsonReport(
  output: SuiteOutput,
  result: Promise<SuiteRunResult>,
  format?: () => unknown
): Promise<SuiteRunResult> {
  const forwarder = createOutputForwarder(output);

  try {
    await pipeline(async function* () {
      const run = await result;

      yield `${JSON.stringify(format ? format() : run)}\n`;
    }, forwarder.stream);

    return await result;
  } finally {
    forwarder.dispose();
  }
}

/**
 * Runs compiled JS tests through the native Node.js test runner.
 *
 * Process status, diagnostics, and output destinations are supplied by
 * bootstrap so the adapter does not own global process side effects.
 */
export function runNodeTestFiles(
  testFiles: string[],
  isolation: TestIsolation,
  nodeArgs: readonly string[],
  dependencies: RunNodeTestFilesDependencies,
  reporter: Exclude<SuiteReporter, DocumentReporter> = 'spec',
  concurrency?: number
): void {
  const testStream = startTestRun(testFiles, isolation, nodeArgs, concurrency);

  testStream.on('test:fail', (data) => {
    if (!isNativeTestResult(data)) {
      dependencies.setExitCode(1);
      dependencies.reportError(new TypeError('Invalid test:fail event.'));
      return;
    }

    // node:test reports failed TODO tests through test:fail even though they do
    // not make the native run unsuccessful.
    if (data.skip === undefined && data.todo === undefined) {
      dependencies.setExitCode(1);
    }
  });

  testStream.on('error', (error) => {
    dependencies.setExitCode(1);
    dependencies.reportError(error);
  });

  testStream
    .compose(nativeReporters[reporter])
    .on('error', (error) => {
      dependencies.setExitCode(1);
      dependencies.reportError(error);
    })
    .pipe(dependencies.output);
}

/**
 * Executes compiled tests without owning process exit codes or output.
 *
 * The returned promise resolves with test results and rejects for runner,
 * reporter, output, or event-callback failures. Test assertion failures are
 * represented in the result.
 */
export async function runNodeTestFilesAsync(
  testFiles: string[],
  isolation: TestIsolation,
  nodeArgs: readonly string[],
  options: RunNodeTestFilesAsyncOptions = {},
  observer?: NodeTestObserver
): Promise<NodeTestExecutionResult> {
  const startedAt = performance.now();
  const testStream = startTestRun(
    testFiles,
    isolation,
    nodeArgs,
    options.concurrency,
    options.signal
  );

  let rejectExecution: ((error: unknown) => void) | undefined;
  const resultPromise = new Promise<NodeTestExecutionResult>((resolve, reject) => {
    const fallbackCounts = createEmptyCounts();
    let fallbackTopLevel = 0;
    let summary: NodeTestExecutionResult | undefined;
    let hasFailure = false;
    let settled = false;

    /** Settle once when stream and callback failures overlap. */
    const rejectOnce = (error: unknown): void => {
      if (settled) {
        return;
      }

      settled = true;
      reject(toError(error));
    };

    rejectExecution = rejectOnce;

    /** Route callback exceptions to the same promise as native stream errors. */
    const notify = (type: SuiteEvent['type'], data: object): void => {
      if (settled || options.onEvent === undefined) {
        return;
      }

      if (!isEventData(data)) {
        rejectOnce(new TypeError(`Invalid test:${type} event.`));
        return;
      }

      try {
        options.onEvent({ type, data });
      }
      catch (error) {
        rejectOnce(error);
      }
    };

    /** Synthesize a summary only when Node emitted none. */
    const resolveResult = (): void => {
      if (settled) {
        return;
      }

      const success = summary?.success ?? !hasFailure;
      const counts = summary?.counts ?? { ...fallbackCounts };
      const durationMs = summary?.durationMs
        ?? performance.now() - startedAt;

      const result = {
        success,
        counts,
        durationMs
      };

      if (summary === undefined) {
        notify('summary', {
          success,
          counts: {
            ...counts,
            topLevel: fallbackTopLevel
          },
          duration_ms: durationMs,
          file: undefined
        });

        if (settled) {
          return;
        }
      }

      settled = true;
      resolve(result);
    };

    /** Accumulate fallback counts before exposing the native event. */
    const recordResult = (type: 'pass' | 'fail', data: unknown): void => {
      if (!isNativeTestResult(data)) {
        rejectOnce(new TypeError(`Invalid test:${type} event.`));
        return;
      }

      if (data.nesting === 0) {
        fallbackTopLevel += 1;
      }

      const outcome = testOutcome(data, type === 'pass');

      if (data.details?.type === 'suite') {
        fallbackCounts.suites += 1;
      }
      else {
        fallbackCounts.tests += 1;
        fallbackCounts[outcome] += 1;
      }

      if (outcome === 'failed' || outcome === 'cancelled') {
        hasFailure = true;
      }

      try {
        observer?.result(data, outcome);
      }
      catch (error) {
        rejectOnce(error);
        return;
      }

      notify(type, data);
    };

    if (observer !== undefined) {
      testStream.on('test:start', observer.start);
    }

    testStream.on('test:pass', (data) => recordResult('pass', data));
    testStream.on('test:fail', (data) => recordResult('fail', data));

    testStream.on('test:summary', (data) => {
      if (!isNativeSummary(data)) {
        rejectOnce(new TypeError('Invalid test:summary event.'));
        return;
      }

      summary = {
        counts: normalizeSummaryCounts(data),
        durationMs: data.duration_ms,
        success: data.success
      };

      notify('summary', data);
    });

    testStream.on('test:stdout', (data) => {
      notify('stdout', data);
    });

    testStream.on('test:stderr', (data) => {
      notify('stderr', data);
    });

    testStream.on('error', rejectOnce);
    testStream.once('end', resolveResult);
  });

  // Document reporters write once after the native stream has ended.
  if (options.output === undefined || isDocumentReporter(options.reporter)) {
    testStream.resume();

    try {
      return await resultPromise;
    }
    catch (error) {
      testStream.destroy(toError(error));
      throw error;
    }
  }

  let reporter: ReturnType<typeof testStream.compose>;

  try {
    reporter = testStream.compose(nativeReporters[options.reporter ?? 'spec']);
  }
  catch (error) {
    const executionError = toError(error);

    rejectExecution?.(executionError);
    testStream.destroy(executionError);
    throw error;
  }

  const outputForwarder = createOutputForwarder(options.output);

  try {
    const [result] = await Promise.all([
      resultPromise,
      pipeline(reporter, outputForwarder.stream)
    ]);

    return result;
  }
  catch (error) {
    const executionError = toError(error);

    rejectExecution?.(executionError);
    testStream.destroy(executionError);
    outputForwarder.stream.destroy(executionError);
    throw error;
  } finally {
    outputForwarder.dispose();
  }
}
