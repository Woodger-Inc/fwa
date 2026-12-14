import type { RunnerConfig } from './config.types';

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
