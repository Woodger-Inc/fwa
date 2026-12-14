/**
 * Provides static defaults and shared option checks for the CLI and library.
 * Bootstrap resolves project paths and applies runtime capabilities separately.
 */

import type { RunnerConfig, TestIsolation } from './config.types';

const suiteReporters = ['spec', 'tap', 'junit', 'json'] as const;
export type SuiteReporter = typeof suiteReporters[number];

/** Limit isolation to modes understood by the native runner. */
export function isTestIsolation(value: unknown): value is TestIsolation {
  return value === 'process' || value === 'none';
}

/** Validate the reporter before selecting a native or JSON formatter. */
export function isSuiteReporter(value: unknown): value is SuiteReporter {
  return suiteReporters.some((reporter) => reporter === value);
}

/** Check the positive unsigned 32-bit limit imposed by node:test. */
export function isValidConcurrency(value: number): boolean {
  return Number.isInteger(value) && value > 0 && value <= 0xffffffff;
}

export const defaultRunnerConfig = {
  testFileExtensions: [
    {
      compiled: '.test.js',
      sources: ['.test.ts', '.test.tsx', '.test.js', '.test.jsx']
    },
    {
      compiled: '.spec.js',
      sources: ['.spec.ts', '.spec.tsx', '.spec.js', '.spec.jsx']
    },
    {
      compiled: '.test.mjs',
      sources: ['.test.mts', '.test.mjs']
    },
    {
      compiled: '.spec.mjs',
      sources: ['.spec.mts', '.spec.mjs']
    },
    {
      compiled: '.test.cjs',
      sources: ['.test.cts', '.test.cjs']
    },
    {
      compiled: '.spec.cjs',
      sources: ['.spec.cts', '.spec.cjs']
    }
  ],
  tsConfigFileName: 'tsconfig.json',
  pruneStaleCompiledTests: false,
  nodeTest: {
    concurrency: true,
    defaultIsolation: 'process',
    defaultNodeArgs: []
  }
} as const satisfies RunnerConfig;
