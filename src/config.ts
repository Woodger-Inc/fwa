/**
 * Provides static defaults and shared option checks for the CLI and library.
 * Bootstrap resolves project paths and applies runtime capabilities separately.
 */

import type { RunnerConfig, SuiteShard, TestIsolation } from './config.types';

const suiteReporters = ['spec', 'tap', 'junit', 'json', 'ctrf'] as const;
export type SuiteReporter = typeof suiteReporters[number];
export type DocumentReporter = 'json' | 'ctrf';

/** Limit isolation to modes understood by the native runner. */
export function isTestIsolation(value: unknown): value is TestIsolation {
  return value === 'process' || value === 'none';
}

/** Validate and snapshot a one-based shard before any output files can be removed. */
export function resolveShard(value: unknown): SuiteShard {
  if (
    typeof value !== 'object'
    || value === null
    || Array.isArray(value)
    || !('index' in value)
    || !('total' in value)
  ) {
    throw new TypeError('shard must contain index and total.');
  }

  const { index, total } = value;

  if (
    typeof index !== 'number' || !Number.isSafeInteger(index)
    || typeof total !== 'number' || !Number.isSafeInteger(total)
    || index < 1 || index > total
  ) {
    throw new RangeError('shard requires positive safe integers with index <= total.');
  }

  return { index, total };
}

/** Validate the reporter before selecting a native or JSON formatter. */
export function isSuiteReporter(value: unknown): value is SuiteReporter {
  return suiteReporters.some((reporter) => reporter === value);
}

/** Document reporters write one JSON object after the run, including for empty plans. */
export function isDocumentReporter(value: SuiteReporter | undefined): value is DocumentReporter {
  return value === 'json' || value === 'ctrf';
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
