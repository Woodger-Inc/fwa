/**
 * Defines the suite contracts and coordinates discovery, selection and preparation.
 * Bootstrap supplies filesystem operations, execution and process status through ports.
 */

import { defaultRunnerConfig, type SuiteReporter } from '../config';
import type { SuiteShard, TestExtension, TestIsolation } from '../config.types';

export type { TestExtension, TestIsolation } from '../config.types';

/**
 * Diagnostic message output function.
 *
 * Passed as a dependency so tests can capture messages
 * without replacing console.warn.
 */
export type Log = (message: string) => void;

/**
 * Stable event categories exposed by the programmatic test execution API.
 */
export type SuiteEventType =
  | 'pass'
  | 'fail'
  | 'summary'
  | 'stdout'
  | 'stderr';

/**
 * A test-execution event normalized for library consumers.
 */
export type SuiteEvent = {
  type: SuiteEventType;
  data: Readonly<Record<string, unknown>>;
};

/**
 * Writable destination accepted by the asynchronous reporter API.
 *
 * The structural contract limits this boundary to the operations used by the
 * reporter while remaining compatible with native writable streams.
 */
export type SuiteOutput = {
  write(chunk: Uint8Array | string, callback?: (error?: Error | null) => void): boolean;
  on(event: 'error', listener: (error: unknown) => void): unknown;
  removeListener(event: 'error', listener: (error: unknown) => void): unknown;
};

/**
 * Options for checking compiled tests before running the test runner.
 *
 * The check links compiled JS tests to the corresponding source TS tests
 * and protects against running stale compiled files.
 */
export type CompiledTestCheckOptions = {
  distDir: string;
  sourceDir: string;
  allowJs?: boolean;
  projectDir: string;
  prune: boolean;
  shard?: SuiteShard;
  /** The reverse check is enabled only for strict preparation. */
  expectedTests?: {
    matchesSource(file: string): boolean;
    selectsOutput(file: string): boolean;
  };

  /**
   * Optional diagnostic message output.
   *
   * The property must be absent when no custom logger is passed.
   * This matters for projects with `exactOptionalPropertyTypes: true`.
   */
  log?: Log;
};

/**
 * Test suite run options.
 *
 * Source and output directories are intentionally not configurable here.
 * They are resolved from the target project's tsconfig.
 */
export type SuiteRunnerOptions = {
  projectDir: string;

  /**
   * TypeScript project config file or directory.
   *
   * Mirrors `tsc --project`: accepts a path to a config file
   * or to a directory containing tsconfig.json.
   */
  tsConfigPath?: string;

  /**
   * Path to the runner file.
   *
   * Used to exclude the runner itself from the list of runnable tests
   * when it is also located inside dist.
   */
  runnerFile?: string;

  prune?: boolean;
  /** Require compiled output for selected source tests in the project config. */
  strict?: boolean;
  /** Case-sensitive substrings of paths relative to outDir. Exclusion wins. */
  filter?: string;
  exclude?: string;
  /** Partition selected output paths before validation and pruning. */
  shard?: SuiteShard;

  /**
   * Native Node.js test runner isolation mode.
   *
   * Requires Node.js >= 22.8.0 when explicitly configured.
   * In-process execution supports one run without cancellation.
   */
  isolation?: TestIsolation;

  /**
   * Node.js CLI flags passed to isolated test child processes.
   *
   * Requires Node.js >= 22.10.0 when non-empty.
   */
  nodeArgs?: readonly string[];

  /** Maximum number of test files run in parallel with process isolation. */
  concurrency?: number;
  /** Defaults to the native spec reporter. */
  reporter?: SuiteReporter;

  log?: Log;
};

/**
 * Options used to prepare a suite without selecting how it will be executed.
 */
export type SuitePreparationOptions = Omit<
  SuiteRunnerOptions,
  'isolation' | 'nodeArgs' | 'concurrency' | 'reporter'
>;

/**
 * Options that affect native test execution but not suite preparation.
 */
export type SuiteExecutionOptions = {
  /** Use process isolation for repeated runs and cancellation. */
  isolation?: TestIsolation;
  nodeArgs?: readonly string[];
  concurrency?: number;
  /** Output is only written when a destination is supplied. */
  reporter?: SuiteReporter;
  output?: SuiteOutput;
  onEvent?: (event: SuiteEvent) => void;
  /** Requires process isolation. */
  signal?: AbortSignal;
};

/**
 * Options for the asynchronous programmatic suite API.
 */
export type AsyncSuiteRunnerOptions = SuiteRunnerOptions & SuiteExecutionOptions;

/**
 * Resolved test files and project paths ready for native test execution.
 */
export type SuitePlan = {
  projectDir: string;
  sourceDir: string;
  distDir: string;
  runnerFile: string;
  testFiles: readonly string[];
};

/** An inspection never starts tests or removes files. All paths are absolute. */
export type SuitePreview = {
  projectDir: string;
  testFiles: readonly string[];
  runnableFiles: readonly string[];
  orphanFiles: readonly string[];
  outdatedFiles: readonly { compiled: string; source: string }[];
  missingFiles: readonly { compiled: string; source: string }[];
  filesToPrune: readonly string[];
  exitCode: 0 | 1;
};

/**
 * Counts reported by the native Node.js test runner.
 */
export type SuiteTestCounts = {
  cancelled: number;
  failed: number;
  passed: number;
  skipped: number;
  suites: number;
  tests: number;
  todo: number;
};

/**
 * Structured result returned after asynchronous suite execution.
 */
export type SuiteRunResult = {
  status: 'passed' | 'failed' | 'empty';
  exitCode: 0 | 1;
  testFiles: readonly string[];
  counts: SuiteTestCounts;
  durationMs: number;
};

/**
 * Fully resolved suite options used by the application use case.
 */
export type ResolvedSuiteRunnerOptions = CompiledTestCheckOptions & {
  matchesSource?: (file: string) => boolean;
  filter?: string;
  exclude?: string;
  runnerFile: string;
  isolation: TestIsolation;
  nodeArgs: readonly string[];
};

/**
 * Dependencies required to prepare a suite without executing tests or changing
 * process state.
 */
export type PrepareSuiteUseCaseDependencies = Pick<
  RunSuiteUseCaseDependencies,
  | 'assertDirectory'
  | 'collectTestFiles'
  | 'checkCompiledTests'
  | 'resolvePath'
  | 'toProjectPath'
  | 'warn'
>;

/**
 * Runtime side effects required by the suite use case.
 */
export type RunSuiteUseCaseDependencies = {
  assertDirectory(dir: string, name: string, projectDir: string): void;
  collectTestFiles(dir: string, extensions: readonly TestExtension[]): string[];
  checkCompiledTests(testFiles: string[], options: CompiledTestCheckOptions): string[];
  runTestFiles(testFiles: string[], isolation: TestIsolation, nodeArgs: readonly string[]): void;
  resolvePath(file: string): string;
  setExitCode(code: number): void;
  toProjectPath(file: string, projectDir: string): string;
  warn(message: string): void;
};

/** Use the same selection for discovery, expected outputs and pruning. */
export function discoverSuiteFiles(
  options: ResolvedSuiteRunnerOptions,
  dependencies: Omit<PrepareSuiteUseCaseDependencies, 'checkCompiledTests'>
): { files: string[]; checkOptions: CompiledTestCheckOptions } {
  dependencies.assertDirectory(options.distDir, 'distDir', options.projectDir);
  dependencies.assertDirectory(options.sourceDir, 'sourceDir', options.projectDir);

  const runner = dependencies.resolvePath(options.runnerFile);

  /** Apply the same runner exclusion and path filters to existing and expected outputs. */
  const selectsOutput = (file: string): boolean => {
    if (dependencies.resolvePath(file) === runner) {
      return false;
    }

    if (options.filter === undefined && options.exclude === undefined) {
      return true;
    }

    const relative = dependencies.toProjectPath(file, options.distDir);

    return (options.filter === undefined || relative.includes(options.filter))
      && (options.exclude === undefined || !relative.includes(options.exclude));
  };

  const checkOptions: CompiledTestCheckOptions = {
    distDir: options.distDir,
    sourceDir: options.sourceDir,
    allowJs: options.allowJs ?? false,
    projectDir: options.projectDir,
    prune: options.prune,
    log: options.log ?? dependencies.warn
  };

  if (options.matchesSource !== undefined) {
    checkOptions.expectedTests = { matchesSource: options.matchesSource, selectsOutput };
  }

  if (options.shard !== undefined) {
    checkOptions.shard = options.shard;
  }

  const files = dependencies.collectTestFiles(
    options.distDir,
    defaultRunnerConfig.testFileExtensions.map(({ compiled }) => compiled)
  ).filter(selectsOutput);

  return { files, checkOptions };
}

/** Prepare a validated plan without running tests or setting an exit code. */
export function prepareSuiteUseCase(
  options: ResolvedSuiteRunnerOptions,
  dependencies: PrepareSuiteUseCaseDependencies
): SuitePlan {
  const { files, checkOptions } = discoverSuiteFiles(options, dependencies);
  const testFiles = dependencies.checkCompiledTests(files, checkOptions);

  if (!testFiles.length) {
    const log = options.log ?? dependencies.warn;
    log(
      `No test files found in ${dependencies.toProjectPath(options.distDir, options.projectDir) || '.'}`
    );
  }

  return {
    projectDir: options.projectDir,
    sourceDir: options.sourceDir,
    distDir: options.distDir,
    runnerFile: options.runnerFile,
    testFiles
  };
}

/**
 * Runs the compiled test suite through injected runtime dependencies.
 *
 * The use case owns execution order and fallback decisions, while filesystem
 * access and process-level side effects stay outside application code.
 */
export function runSuiteUseCase(
  options: ResolvedSuiteRunnerOptions,
  dependencies: RunSuiteUseCaseDependencies
): void {
  const preparedSuite = prepareSuiteUseCase(options, dependencies);

  if (!preparedSuite.testFiles.length) {
    dependencies.setExitCode(1);
    return;
  }

  dependencies.runTestFiles(
    [...preparedSuite.testFiles],
    options.isolation,
    options.nodeArgs
  );
}
