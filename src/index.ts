import { createRequire } from 'node:module';

import type {
  AsyncSuiteRunnerOptions,
  SuiteExecutionOptions,
  SuitePlan,
  SuitePreparationOptions,
  SuitePreview,
  SuiteRunResult,
  SuiteRunnerOptions
} from './application/run-suite';

export type { SuiteReporter } from './config';
export type { SuiteShard } from './config.types';

export type {
  AsyncSuiteRunnerOptions,
  SuiteEvent,
  SuiteEventType,
  SuiteExecutionOptions,
  SuiteOutput,
  SuitePlan,
  SuitePreparationOptions,
  SuitePreview,
  SuiteRunResult,
  SuiteRunnerOptions,
  SuiteTestCounts
} from './application/run-suite';

const loadModule = createRequire(__filename);

type SuiteModule = typeof import('./bootstrap/suite');

/**
 * Keeps package import independent from suite infrastructure initialization.
 *
 * Config parsing and filesystem adapters are needed only when a consumer
 * invokes an operation, while importing the API should remain lightweight.
 */
function loadSuiteModule(): SuiteModule {
  return loadModule('./bootstrap/suite') as SuiteModule;
}

/** Start tests with process output and exit status. Preparation can throw synchronously. */
export function runSuite(options: SuiteRunnerOptions): void {
  loadSuiteModule().runSuite(options);
}

/** Validate files and apply requested pruning without starting tests. */
export function prepareSuite(options: SuitePreparationOptions): SuitePlan {
  return loadSuiteModule().prepareSuite(options);
}

/** Inspect selection and planned deletions without changing files or running tests. */
export function previewSuite(options: SuitePreparationOptions): SuitePreview {
  return loadSuiteModule().previewSuite(options);
}

/** Execute a plan without repeating discovery or changing process exit status. */
export function runPreparedSuite(
  plan: SuitePlan,
  options?: SuiteExecutionOptions
): Promise<SuiteRunResult> {
  return loadSuiteModule().runPreparedSuite(plan, options);
}

/** Prepare and execute a suite. Test failures resolve to a structured result. */
export function runSuiteAsync(options: AsyncSuiteRunnerOptions): Promise<SuiteRunResult> {
  return loadSuiteModule().runSuiteAsync(options);
}
