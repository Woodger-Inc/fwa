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
