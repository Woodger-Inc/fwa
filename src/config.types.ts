/**
 * Defines the runner configuration contract for test extensions and Node.js defaults.
 * The values live in config.ts and project-specific options are resolved by bootstrap.
 */

/**
 * Compiled JavaScript test file extensions supported by the runner.
 */
export type CompiledTestExtension = `.${'test' | 'spec'}.${'js' | 'mjs' | 'cjs'}`;

/**
 * Source test file extensions supported by the runner.
 */
export type SourceTestExtension =
  | CompiledTestExtension
  | `.${'test' | 'spec'}.${'ts' | 'tsx' | 'jsx' | 'mts' | 'cts'}`;

/**
 * Any test file extension known by the runner.
 */
export type TestExtension = CompiledTestExtension | SourceTestExtension;

/**
 * Native Node.js test runner isolation mode.
 */
export type TestIsolation = 'process' | 'none';

/** One-based position of a CI worker in a group sharing the same build. */
export type SuiteShard = {
  index: number;
  total: number;
};

/**
 * Mapping between compiled JavaScript tests and possible source extensions.
 */
export type TestFileExtensionPair = {
  compiled: CompiledTestExtension;
  sources: readonly SourceTestExtension[];
};

/**
 * Default options passed to the native Node.js test runner.
 */
export type NodeTestConfig = {
  concurrency: boolean;
  defaultIsolation: TestIsolation;
  defaultNodeArgs: readonly string[];
};

/**
 * Central runner configuration.
 */
export type RunnerConfig = {
  testFileExtensions: readonly TestFileExtensionPair[];
  tsConfigFileName: string;
  pruneStaleCompiledTests: boolean;
  nodeTest: NodeTestConfig;
};
