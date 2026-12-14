import type { RunnerConfig, TestIsolation } from './config.types';

const suiteReporters = ['spec', 'tap', 'junit', 'json'] as const;
export type SuiteReporter = typeof suiteReporters[number];

export function isTestIsolation(value: unknown): value is TestIsolation {
  return value === 'process' || value === 'none';
}

export function isSuiteReporter(value: unknown): value is SuiteReporter {
  return suiteReporters.some((reporter) => reporter === value);
}

export function isValidConcurrency(value: number): boolean {
  // node:test requires a positive unsigned 32-bit integer.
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
