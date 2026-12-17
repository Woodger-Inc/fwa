/**
 * Checks explicit runner options against the current Node.js runtime before execution.
 * The test adapter starts streams and bootstrap decides when to prepare files.
 */

import process from 'node:process';

import {
  isSuiteReporter,
  isTestIsolation,
  isValidConcurrency,
  type SuiteReporter
} from '../config';
import type { TestIsolation } from '../config.types';

/**
 * Parsed Node.js semantic version.
 */
type NodeVersion = {
  major: number;
  minor: number;
  patch: number;
};

/**
 * Explicit node:test options selected by a CLI user or API caller.
 */
export type ExplicitNodeTestOptions = {
  isolation?: TestIsolation;
  nodeArgs?: readonly string[];
  concurrency?: number;
  reporter?: SuiteReporter;
};

const nodeTestIsolationVersion: NodeVersion = {
  major: 22,
  minor: 8,
  patch: 0
};

const nodeTestExecArgvVersion: NodeVersion = {
  major: 22,
  minor: 10,
  patch: 0
};

// These modes can exit successfully without executing the selected test file.
const alternateEntryPoints = new Set([
  '-c', '--check', '-e', '--eval', '-p', '--print', '-pe', '-ep',
  '-h', '--help', '-v', '--version', '-i', '--interactive',
  '--completion-bash', '--v8-options', '--prof-process', '--run', '--test'
]);

// A bare argument becomes the child entrypoint unless a flag consumes it.
const flagsWithSeparateValues = new Set([
  '-r', '--require', '--import', '--loader', '--experimental-loader',
  '-C', '--conditions', '--env-file', '--env-file-if-exists',
  '--test-name-pattern', '--test-skip-pattern', '--test-timeout',
  '--max-old-space-size', '--stack-trace-limit', '--unhandled-rejections'
]);

/** Reject flags that replace the test file as the child process entrypoint. */
function assertTestEntryPoint(nodeArgs: readonly string[]): void {
  // node:test appends execArgv to the parent's flags, so setting it cannot
  // override an inline script inherited from the caller.
  if (process.execArgv.some((arg) => /^(?:-e|-p|-pe|-ep|--eval|--print)(?:=|$)/.test(arg))) {
    throw new Error('Process isolation cannot inherit inline Node.js code. Run fwa from a script file.');
  }

  const args = nodeArgs.values();

  for (const arg of args) {
    if (!arg.startsWith('-')) {
      throw new Error('Unexpected positional Node argument. Pass flag values as --flag=value.');
    }

    const flag = arg.replace(/=.*/, '').replaceAll('_', '-');

    if (alternateEntryPoints.has(flag) || arg === '-' || arg === '--') {
      throw new Error(`Node argument ${flag} can prevent execution of the selected test files.`);
    }

    if (!arg.includes('=') && flagsWithSeparateValues.has(flag)) {
      const value = args.next().value;

      if (!value || value.startsWith('-')) {
        throw new Error(`Node argument ${flag} requires a value.`);
      }
    }
  }
}

/** Read the numeric release components used for capability checks. */
function parseNodeVersion(version: string): NodeVersion {
  const [, major, minor, patch] = /^v?(\d+)\.(\d+)\.(\d+)/.exec(version) ?? [];

  if (
    major === undefined
    || minor === undefined
    || patch === undefined
  ) {
    throw new Error(`Cannot parse Node.js version "${version}".`);
  }

  return {
    major: Number(major),
    minor: Number(minor),
    patch: Number(patch)
  };
}

/** Compare release components in order, including patch-level requirements. */
function isNodeVersionAtLeast(version: string, minimum: NodeVersion): boolean {
  const current = parseNodeVersion(version);

  if (current.major !== minimum.major) {
    return current.major > minimum.major;
  }

  if (current.minor !== minimum.minor) {
    return current.minor > minimum.minor;
  }

  return current.patch >= minimum.patch;
}

/** Render a release threshold for capability errors. */
function formatNodeVersion(version: NodeVersion): string {
  return [
    version.major,
    version.minor,
    version.patch
  ].join('.');
}

/** Identify runtimes that honor the explicit isolation option. */
export function supportsNodeTestIsolation(nodeVersion: string = process.versions.node): boolean {
  return isNodeVersionAtLeast(nodeVersion, nodeTestIsolationVersion);
}

/** Identify runtimes that forward execArgv to child test processes. */
export function supportsNodeTestExecArgv(nodeVersion: string = process.versions.node): boolean {
  return isNodeVersionAtLeast(nodeVersion, nodeTestExecArgvVersion);
}

/** Fail when the selected isolation mode would be ignored. */
export function assertNodeTestIsolationSupported(
  nodeVersion: string = process.versions.node
): void {
  if (supportsNodeTestIsolation(nodeVersion)) {
    return;
  }

  throw new Error(
    `Test isolation requires Node.js >= ${formatNodeVersion(nodeTestIsolationVersion)} `
    + `because node:test run() does not support isolation before that version. `
    + `Current Node.js: ${nodeVersion}.`
  );
}

/** Prevent silent loss of requested Node.js flags. */
export function assertNodeTestExecArgvSupported(nodeVersion: string = process.versions.node): void {
  if (supportsNodeTestExecArgv(nodeVersion)) {
    return;
  }

  throw new Error(
    `Node args require Node.js >= ${formatNodeVersion(nodeTestExecArgvVersion)} `
    + `because node:test run() does not support execArgv before that version. `
    + `Current Node.js: ${nodeVersion}.`
  );
}

/** Validate explicit settings while preserving defaults on older runtimes. */
export function assertExplicitNodeTestOptionsSupported(
  options: ExplicitNodeTestOptions,
  nodeVersion: string = process.versions.node
): void {
  if (options.concurrency !== undefined && !isValidConcurrency(options.concurrency)) {
    throw new RangeError('concurrency must be a positive integer between 1 and 4294967295.');
  }

  if (options.reporter !== undefined && !isSuiteReporter(options.reporter)) {
    throw new TypeError('reporter must be "spec", "tap", "junit", "json" or "ctrf".');
  }

  if (options.isolation !== undefined) {
    if (!isTestIsolation(options.isolation)) {
      throw new TypeError('isolation must be "process" or "none".');
    }

    assertNodeTestIsolationSupported(nodeVersion);
  }

  const { nodeArgs } = options;

  if (nodeArgs !== undefined) {
    if (!Array.isArray(nodeArgs) || !nodeArgs.every((arg) => typeof arg === 'string')) {
      throw new TypeError('nodeArgs must be an array of strings.');
    }

    if (nodeArgs.length > 0) {
      assertNodeTestExecArgvSupported(nodeVersion);
    }
  }

  if (options.isolation !== 'none') {
    assertTestEntryPoint(nodeArgs ?? []);
  }
}
