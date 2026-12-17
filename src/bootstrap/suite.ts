/**
 * Connects suite operations to project configuration, filesystem and Node.js adapters.
 * The application owns test selection. Only the compatibility runner sets process exit codes.
 */

import path from 'node:path';
import process from 'node:process';

import { defaultRunnerConfig, isDocumentReporter, resolveShard } from '../config';
import {
  discoverSuiteFiles,
  prepareSuiteUseCase,
  runSuiteUseCase,
  type AsyncSuiteRunnerOptions,
  type ResolvedSuiteRunnerOptions,
  type SuiteExecutionOptions,
  type SuitePlan,
  type SuitePreparationOptions,
  type SuitePreview,
  type SuiteRunResult,
  type SuiteRunnerOptions
} from '../application/run-suite';
import {
  assertInProcessRunAvailable,
  runNodeTestFiles,
  runNodeTestFilesAsync,
  writeJsonReport,
  type NodeTestObserver
} from '../infrastructure/node-test';
import { createCtrfReporter } from '../infrastructure/ctrf';
import {
  assertDirectory,
  checkCompiledTests,
  collectTestFiles,
  inspectCompiledTests
} from '../infrastructure/test-files';
import { readTsConfigDirectories } from '../infrastructure/tsconfig-directories';
import { toProjectPath } from '../infrastructure/project-path';
import { assertExplicitNodeTestOptionsSupported } from '../infrastructure/node-runtime';

/**
 * Resolves all runner options into absolute paths.
 *
 * Source and output directories always come from tsconfig so the runner follows
 * the same project layout rules as a normal TypeScript build.
 */
export function resolveSuiteOptions(options: SuiteRunnerOptions): ResolvedSuiteRunnerOptions {
  const projectDir = path.resolve(options.projectDir);
  const { prune, strict, runnerFile, log, shard } = options;

  for (const [name, value] of Object.entries({ prune, strict })) {
    if (value !== undefined && typeof value !== 'boolean') {
      throw new TypeError(`${name} must be a boolean.`);
    }
  }

  if (runnerFile !== undefined && typeof runnerFile !== 'string') {
    throw new TypeError('runnerFile must be a string.');
  }

  if (log !== undefined && typeof log !== 'function') {
    throw new TypeError('log must be a function.');
  }

  const tsConfigDirectories = readTsConfigDirectories(
    projectDir,
    options.tsConfigPath,
    strict
  );

  const resolvedOptions: ResolvedSuiteRunnerOptions = {
    projectDir,
    ...tsConfigDirectories,
    runnerFile: runnerFile ?? __filename,
    prune: prune ?? defaultRunnerConfig.pruneStaleCompiledTests,
    isolation: options.isolation ?? defaultRunnerConfig.nodeTest.defaultIsolation,
    nodeArgs: options.nodeArgs ?? defaultRunnerConfig.nodeTest.defaultNodeArgs
  };

  if (shard !== undefined) {
    resolvedOptions.shard = resolveShard(shard);
  }

  for (const name of ['filter', 'exclude'] as const) {
    const value = options[name];

    if (value !== undefined) {
      if (typeof value !== 'string' || !value.trim()) {
        throw new TypeError(`${name} must be a non-empty string.`);
      }

      resolvedOptions[name] = value.replaceAll('\\', '/');
    }
  }

  if (resolvedOptions.isolation === 'none' && resolvedOptions.nodeArgs.length > 0) {
    throw new Error('Node args cannot be used with isolation "none".');
  }

  if (log !== undefined) {
    resolvedOptions.log = log;
  }

  return resolvedOptions;
}

const preparationDependencies = {
  assertDirectory,
  collectTestFiles,
  checkCompiledTests,
  resolvePath: (file: string) => path.resolve(file),
  toProjectPath,
  warn: () => undefined
};

/** Inspect without reporting, pruning, or starting the native test runner. */
export function previewSuite(options: SuitePreparationOptions): SuitePreview {
  const resolved = resolveSuiteOptions(options);
  const { files, checkOptions } = discoverSuiteFiles(resolved, preparationDependencies);

  return inspectCompiledTests(files, checkOptions);
}

/**
 * Resolves and validates a suite without starting native test execution.
 *
 * This is the first phase of the programmatic orchestration API and has no
 * process exit-code or reporter-output side effects.
 */
export function prepareSuite(options: SuitePreparationOptions): SuitePlan {
  return prepareSuiteUseCase(resolveSuiteOptions(options), preparationDependencies);
}

/** Represent an empty selection without starting a native test stream. */
function createEmptySuiteResult(testFiles: readonly string[]): SuiteRunResult {
  return {
    status: 'empty',
    exitCode: 1,
    testFiles,
    counts: {
      cancelled: 0,
      failed: 0,
      passed: 0,
      skipped: 0,
      suites: 0,
      tests: 0,
      todo: 0
    },
    durationMs: 0
  };
}

/** Check caller-provided hooks before preparation can remove any files. */
function assertAsyncOptions(options: SuiteExecutionOptions): void {
  assertExplicitNodeTestOptionsSupported(options);

  const { onEvent, output, signal } = options;

  if (onEvent !== undefined && typeof onEvent !== 'function') {
    throw new TypeError('onEvent must be a function.');
  }

  if (output !== undefined && (
    typeof output?.write !== 'function'
    || typeof output.on !== 'function'
    || typeof output.removeListener !== 'function'
  )) {
    throw new TypeError('output must provide write, on and removeListener methods.');
  }

  if (signal !== undefined && !(signal instanceof AbortSignal)) {
    throw new TypeError('signal must be an AbortSignal.');
  }
}

/** Resolve native defaults for an already prepared plan. */
function resolveExecutionOptions(
  options: SuiteExecutionOptions
): Required<Pick<SuiteExecutionOptions, 'isolation' | 'nodeArgs'>>
  & Omit<SuiteExecutionOptions, 'isolation' | 'nodeArgs'> {
  const isolation = options.isolation ?? defaultRunnerConfig.nodeTest.defaultIsolation;
  const nodeArgs = options.nodeArgs ?? defaultRunnerConfig.nodeTest.defaultNodeArgs;

  if (isolation === 'none' && nodeArgs.length > 0) {
    throw new Error('Node args cannot be used with isolation "none".');
  }

  return {
    ...options,
    isolation,
    nodeArgs
  };
}

/**
 * Executes a previously prepared plan and returns structured test results.
 *
 * Callers can opt into reporter output with `output` or consume normalized
 * events. The library leaves `process.exitCode` unchanged.
 */
export async function runPreparedSuite(
  plan: SuitePlan,
  options: SuiteExecutionOptions = {}
): Promise<SuiteRunResult> {
  assertAsyncOptions(options);

  const { reporter, output } = options;
  const ctrf = reporter === 'ctrf' && output !== undefined
    ? createCtrfReporter(plan.projectDir)
    : undefined;
  const result = executePlan(plan, resolveExecutionOptions(options), ctrf?.observer);

  if (output !== undefined && isDocumentReporter(reporter)) {
    return writeJsonReport(output, result, ctrf?.report);
  }

  return result;
}

/** Translate native results into suite status without modifying process state. */
async function executePlan(
  plan: SuitePlan,
  executionOptions: ReturnType<typeof resolveExecutionOptions>,
  observer?: NodeTestObserver
): Promise<SuiteRunResult> {
  if (plan.testFiles.length === 0) {
    return createEmptySuiteResult(plan.testFiles);
  }

  const executionResult = await runNodeTestFilesAsync(
    [...plan.testFiles],
    executionOptions.isolation,
    executionOptions.nodeArgs,
    executionOptions,
    observer
  );

  return {
    status: executionResult.success ? 'passed' : 'failed',
    exitCode: executionResult.success ? 0 : 1,
    testFiles: plan.testFiles,
    counts: executionResult.counts,
    durationMs: executionResult.durationMs
  };
}

/**
 * Prepares and executes a suite for library consumers.
 *
 * Configuration and preparation failures reject the promise. Test failures
 * resolve to a result with `status: 'failed'`.
 */
export async function runSuiteAsync(options: AsyncSuiteRunnerOptions): Promise<SuiteRunResult> {
  assertAsyncOptions(options);
  assertInProcessRunAvailable(options.isolation, options.signal);

  const plan = prepareSuite(options);

  return runPreparedSuite(plan, options);
}

/**
 * Runs a suite using the default Node.js runtime adapters.
 *
 * This bootstrap entrypoint owns process-level side effects such as
 * `process.exitCode` and console warnings; application code receives them
 * as injected dependencies.
 */
export function runSuite(options: SuiteRunnerOptions): void {
  assertExplicitNodeTestOptionsSupported(options);
  assertInProcessRunAvailable(options.isolation);

  const resolved = resolveSuiteOptions(options);
  const warn = (message: string): void => console.warn(message);
  const { reporter, concurrency } = options;

  if (isDocumentReporter(reporter)) {
    // Preserve synchronous preparation errors while sharing the document
    // reporters and summary fallback with the asynchronous API.
    const plan = prepareSuiteUseCase(resolved, { ...preparationDependencies, warn });

    if (!plan.testFiles.length) {
      process.exitCode = 1;
    }

    void runPreparedSuite(plan, { ...options, output: process.stdout }).then((result) => {
      if (result.exitCode) {
        process.exitCode = result.exitCode;
      }
    }, (error: unknown) => {
      process.exitCode = 1;
      console.error(error);
    });

    return;
  }

  runSuiteUseCase(
    resolved,
    {
      ...preparationDependencies,
      runTestFiles: (testFiles, isolation, nodeArgs) => {
        runNodeTestFiles(
          testFiles,
          isolation,
          nodeArgs,
          {
            output: process.stdout,
            reportError: (error) => console.error(error),
            setExitCode: (code) => {
              process.exitCode = code;
            }
          },
          reporter,
          concurrency
        );
      },
      setExitCode: (code) => {
        process.exitCode = code;
      },
      warn
    }
  );
}
