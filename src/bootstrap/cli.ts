/**
 * Interprets CLI arguments and formats previews and diagnostics.
 * The entrypoint supplies process I/O and delegates project access to the suite bootstrap.
 */

import {
  defaultRunnerConfig,
  isSuiteReporter,
  isTestIsolation,
  isValidConcurrency,
  resolveShard
} from '../config';
import type {
  SuitePreparationOptions,
  SuitePreview,
  SuiteRunnerOptions
} from '../application/run-suite';
import { toProjectPath } from '../infrastructure/project-path';

/**
 * CLI input normalized by bin.ts before command parsing.
 */
type RunCliOptions = {
  args: readonly string[];
  defaultProjectDir: string;
  runnerFile: string;
};

/**
 * Side effects injected into the parser to keep CLI decisions testable.
 */
type RunCliDependencies = {
  readVersion(): string;
  previewSuite(options: SuitePreparationOptions): SuitePreview;
  runSuite(options: SuiteRunnerOptions): void;
  setExitCode(code: number): void;
  writeStderr(message: string): void;
  writeStdout(message: string): void;
};

/** Describe standalone commands and options up to the Node argument boundary. */
function renderHelp(): string {
  return [
    'Usage: fwa [project-root] [options]',
    '',
    'Options:',
    '  -p, --project <path>     TypeScript config file or directory.',
    '  --prune                  Prune stale compiled tests without source.',
    '  --strict                 Check for missing compiled tests.',
    '  --filter <text>          Select test paths containing text.',
    '  --exclude <text>         Exclude test paths containing text.',
    '  --shard <index/total>    Select one shard of test files, starting at 1.',
    '  --list                   List selected files without running or pruning.',
    '  --dry-run                Preview validation and pruning without changes.',
    '  --concurrency <n>        Limit parallel test processes. Default: auto.',
    '  --reporter <name>        spec (default), tap, junit, json, or ctrf.',
    `  -i, --isolation <mode>   Test isolation: process or none. Default: ${defaultRunnerConfig.nodeTest.defaultIsolation}.`,
    '  --node-args <args...>    Pass remaining args to Node test processes.',
    '  -h, --help               Show help.',
    '  -v, --version            Show version.',
    ''
  ].join('\n');
}

/** Keep CLI diagnostics readable even when a dependency throws a non-Error value. */
function formatThrownError(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }

  return String(error);
}

type PreviewMode = '--list' | '--dry-run';

/** Keep lists machine-readable by sending their diagnostics to stderr. */
function reportPreview(
  preview: SuitePreview,
  mode: PreviewMode,
  dependencies: RunCliDependencies
): void {
  const relative = (file: string): string => toProjectPath(file, preview.projectDir);
  const details: string[] = [];

  if (mode === '--list') {
    for (const file of preview.testFiles) {
      dependencies.writeStdout(`${relative(file)}\n`);
    }
  }
  else {
    for (const file of preview.runnableFiles) {
      details.push(`Ready: ${relative(file)}`);
    }
  }

  for (const file of preview.orphanFiles) {
    const action = preview.filesToPrune.length ? 'Would prune' : 'Missing source';
    details.push(`${action}: ${relative(file)}`);
  }

  for (const { compiled, source } of preview.outdatedFiles) {
    details.push(`Outdated: ${relative(compiled)} (source: ${relative(source)})`);
  }

  for (const { compiled, source } of preview.missingFiles) {
    details.push(`Missing compiled test: ${relative(compiled)} (source: ${relative(source)})`);
  }

  if (!preview.runnableFiles.length) {
    details.push('No runnable tests found.');
  }

  if (details.length) {
    const message = `${details.join('\n')}\n`;

    if (mode === '--list') {
      dependencies.writeStderr(message);
    }
    else {
      dependencies.writeStdout(message);
    }
  }

  dependencies.setExitCode(preview.exitCode);
}

/** Separate runner options from the flags forwarded unchanged to Node.js. */
function parseSuiteArgs(options: RunCliOptions): {
  suite: SuiteRunnerOptions;
  preview: PreviewMode | undefined;
} {
  const suite: SuiteRunnerOptions = {
    projectDir: options.defaultProjectDir,
    runnerFile: options.runnerFile
  };

  const seen = new Set<string>();
  const roots: string[] = [];
  let preview: PreviewMode | undefined;

  const boundary = options.args.indexOf('--node-args');
  const args = boundary === -1 ? options.args : options.args.slice(0, boundary);

  if (args.includes('--help') || args.includes('-h')) {
    throw new Error('Help option cannot be combined with other arguments.');
  }

  if (args.includes('--version') || args.includes('-v')) {
    throw new Error('Version option cannot be combined with other arguments.');
  }

  const tokens = args.values();

  /** Consume one value without swallowing a subsequent option. */
  function readValue(flag: string): string {
    const value = tokens.next().value;

    if (!value?.trim() || value.startsWith('-')) {
      throw new Error(`Option ${flag} expects a value.`);
    }

    return value;
  }

  for (const arg of tokens) {
    if (!arg.startsWith('-')) {
      roots.push(arg);
      continue;
    }

    const flag = arg === '-p' ? '--project' : arg === '-i' ? '--isolation' : arg;

    if (seen.has(flag)) {
      throw new Error(`Option ${flag} cannot be specified more than once.`);
    }

    seen.add(flag);

    switch (flag) {
      case '--project':
        suite.tsConfigPath = readValue(flag);
        break;
      case '--prune':
        suite.prune = true;
        break;
      case '--strict':
        suite.strict = true;
        break;
      case '--filter':
        suite.filter = readValue(flag);
        break;
      case '--exclude':
        suite.exclude = readValue(flag);
        break;
      case '--shard': {
        const value = readValue(flag);
        const match = /^([1-9]\d*)\/([1-9]\d*)$/.exec(value);

        if (!match) {
          throw new Error('Option --shard expects index/total, for example 1/3.');
        }

        suite.shard = resolveShard({ index: Number(match[1]), total: Number(match[2]) });
        break;
      }
      case '--concurrency': {
        const value = readValue(flag);

        if (!/^\d+$/.test(value) || !isValidConcurrency(Number(value))) {
          throw new Error('Option --concurrency expects an integer between 1 and 4294967295.');
        }

        suite.concurrency = Number(value);
        break;
      }
      case '--reporter': {
        const value = readValue(flag);

        if (!isSuiteReporter(value)) {
          throw new Error('Option --reporter expects "spec", "tap", "junit", "json" or "ctrf".');
        }

        suite.reporter = value;
        break;
      }
      case '--list':
      case '--dry-run':
        if (preview !== undefined) {
          throw new Error('Options --list and --dry-run cannot be combined.');
        }

        preview = flag;
        break;
      case '--isolation': {
        const value = readValue(flag);

        if (!isTestIsolation(value)) {
          throw new Error('Option --isolation expects "process" or "none".');
        }

        suite.isolation = value;
        break;
      }
      default:
        throw new Error(`Unknown option: ${arg}`);
    }
  }

  if (boundary !== -1) {
    suite.nodeArgs = options.args.slice(boundary + 1);

    if (!suite.nodeArgs.length) {
      throw new Error('Option --node-args expects at least one value.');
    }

    if (suite.isolation === 'none') {
      throw new Error('Option --node-args cannot be used with isolation "none".');
    }
  }

  if (roots.length > 1) {
    throw new Error(`Unexpected arguments: ${roots.slice(1).join(' ')}`);
  }

  if (
    preview !== undefined && suite.reporter !== undefined
    && suite.reporter !== 'spec' && suite.reporter !== 'json'
  ) {
    throw new Error('Preview modes support only text or --reporter json.');
  }

  suite.projectDir = roots[0] ?? options.defaultProjectDir;

  return { suite, preview };
}

/** Dispatch one command and map synchronous failures to a diagnostic and exit code. */
export function runCli(options: RunCliOptions, dependencies: RunCliDependencies): void {
  // Help and version are informational commands. They are only accepted
  // as standalone arguments so they cannot mask invalid runner input.
  if (options.args.length === 1) {
    const arg = options.args[0];

    if (arg === '--help' || arg === '-h') {
      dependencies.writeStdout(renderHelp());
      dependencies.setExitCode(0);
      return;
    }

    if (arg === '--version' || arg === '-v') {
      dependencies.writeStdout(`${dependencies.readVersion()}\n`);
      dependencies.setExitCode(0);
      return;
    }
  }

  try {
    const { suite, preview } = parseSuiteArgs(options);

    if (preview === undefined) {
      dependencies.runSuite(suite);
    }
    else {
      const result = dependencies.previewSuite(suite);

      if (suite.reporter === 'json') {
        dependencies.writeStdout(`${JSON.stringify(result)}\n`);
        dependencies.setExitCode(result.exitCode);
      }
      else {
        reportPreview(result, preview, dependencies);
      }
    }
  }
  catch (error) {
    dependencies.writeStderr(`${formatThrownError(error)}\n`);
    dependencies.setExitCode(1);
  }
}
