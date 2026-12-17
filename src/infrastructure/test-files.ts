/**
 * Walks the filesystem and matches compiled tests to project sources.
 * Inspection produces a deletion plan. Only checkCompiledTests applies it.
 * The application supplies selection rules and owns execution order.
 */

import fs from 'node:fs';
import path from 'node:path';

import type {
  CompiledTestCheckOptions,
  SuitePreview
} from '../application/run-suite';
import { defaultRunnerConfig } from '../config';
import type { SuiteShard, TestExtension, TestFileExtensionPair } from '../config.types';
import { toProjectPath } from './project-path';

type TestFilePair = { compiled: string; source: string };

/** Sort by code unit so filesystem traversal is independent of locale. */
function compareDeterministically(left: string, right: string): number {
  if (left < right) {
    return -1;
  }

  if (left > right) {
    return 1;
  }

  return 0;
}

/**
 * Collects test files with the specified extension or extensions.
 *
 * Directories are traversed depth-first in deterministic name order so test
 * execution does not depend on filesystem enumeration order.
 */
export function collectTestFiles(
  dir: string,
  extensions: TestExtension | readonly TestExtension[]
): string[] {
  const acceptedExtensions: readonly TestExtension[] = Array.isArray(extensions)
    ? extensions
    : [extensions];
  const files: string[] = [];

  collectTestFilesByExtension(dir, acceptedExtensions, files);

  return files;
}

/**
 * Parent frames retain the next sorted entry so iterative traversal preserves
 * depth-first order when files and directories are interleaved.
 *
 * A caller-owned accumulator also avoids per-directory result arrays and the
 * argument limit imposed by spreading a large child result into its parent.
 */
function collectTestFilesByExtension(
  dir: string,
  extensions: readonly TestExtension[],
  files: string[],
  skipDirectory?: (directory: string) => boolean
): void {
  const directoryStack: Array<{
    directory: string;
    entries: fs.Dirent[];
    nextEntryIndex: number;
  }> = [
    {
      directory: dir,
      entries: fs
        .readdirSync(dir, { withFileTypes: true })
        .sort((left, right) => compareDeterministically(left.name, right.name)),
      nextEntryIndex: 0
    }
  ];

  while (directoryStack.length > 0) {
    const currentDirectory = directoryStack[directoryStack.length - 1];

    if (currentDirectory === undefined) {
      break;
    }

    const entry = currentDirectory.entries[currentDirectory.nextEntryIndex];

    if (entry === undefined) {
      directoryStack.pop();
      continue;
    }

    currentDirectory.nextEntryIndex += 1;

    const fullPath = path.join(currentDirectory.directory, entry.name);

    if (entry.isDirectory()) {
      if (skipDirectory?.(fullPath)) {
        continue;
      }

      directoryStack.push({
        directory: fullPath,
        entries: fs
          .readdirSync(fullPath, { withFileTypes: true })
          .sort((left, right) => compareDeterministically(left.name, right.name)),
        nextEntryIndex: 0
      });
      continue;
    }

    if (
      entry.isFile()
      && extensions.some((extension) => entry.name.endsWith(extension))
    ) {
      files.push(fullPath);
    }
  }
}

/** Include JavaScript inputs only when enabled by the project. */
function enabledSources(mapping: TestFileExtensionPair, allowJs = false): readonly TestExtension[] {
  return allowJs ? mapping.sources : mapping.sources.filter((source) => (
    source !== mapping.compiled && !source.endsWith('.jsx')
  ));
}

/**
 * Prefer TypeScript inputs, then JavaScript inputs when the project allows them.
 * An in-place output file cannot serve as its own source.
 */
function findSourceTest(
  compiledFile: string,
  options: CompiledTestCheckOptions
): { file: string; stat: fs.Stats } | undefined {
  const relative = path.relative(options.distDir, compiledFile);
  const mapping = defaultRunnerConfig.testFileExtensions.find(({ compiled }) => (
    relative.endsWith(compiled)
  ));

  if (mapping === undefined) {
    throw new Error(`Unsupported compiled test file: ${compiledFile}`);
  }

  const stem = relative.slice(0, -mapping.compiled.length);

  for (const extension of enabledSources(mapping, options.allowJs)) {
    const file = path.join(options.sourceDir, stem + extension);
    const stat = fs.statSync(file, { throwIfNoEntry: false });

    if (!stat?.isFile()) {
      continue;
    }

    if (extension === mapping.compiled && fs.realpathSync(file) === fs.realpathSync(compiledFile)) {
      continue;
    }

    return { file, stat };
  }

  return undefined;
}

/** Distinguish a missing directory from other filesystem failures. */
function isFileNotFoundError(error: unknown): boolean {
  return (
    error instanceof Error
    && 'code' in error
    && error.code === 'ENOENT'
  );
}

/** Require a strict descendant and reject paths on other volumes. */
function isInside(parent: string, directory: string): boolean {
  const relative = path.relative(parent, directory);

  return relative !== ''
    && relative !== '..'
    && !relative.startsWith(`..${path.sep}`)
    && !path.isAbsolute(relative);
}

/** Check real paths so symlinks cannot bypass output directory restrictions. */
function assertPruneDirectory({ distDir, sourceDir, projectDir }: CompiledTestCheckOptions): void {
  const realDistDir = fs.realpathSync(distDir);
  const realProjectDir = fs.realpathSync(projectDir);

  if (!isInside(realProjectDir, realDistDir)) {
    throw new Error(
      '--prune requires distDir to be a dedicated directory inside projectDir: '
      + `${toProjectPath(distDir, projectDir) || '.'}`
    );
  }

  const realSourceDir = fs.realpathSync(sourceDir);

  if (realDistDir === realSourceDir || isInside(realDistDir, realSourceDir)) {
    throw new Error(
      '--prune cannot use an outDir that equals or contains rootDir: '
      + toProjectPath(distDir, projectDir)
    );
  }
}

/**
 * Verifies a resolved project directory before the runner starts filesystem work.
 *
 * Error messages use project-relative paths so diagnostics stay stable across
 * local machines, containers, and CI.
 */
export function assertDirectory(dir: string, name: string, projectDir: string): void {
  let stat: fs.Stats;

  try {
    stat = fs.statSync(dir);
  }
  catch (error) {
    if (isFileNotFoundError(error)) {
      throw new Error(
        `${name} does not exist: ${toProjectPath(dir, projectDir) || '.'}`,
        { cause: error }
      );
    }

    throw error;
  }

  if (!stat.isDirectory()) {
    throw new Error(`${name} is not a directory: ${toProjectPath(dir, projectDir) || '.'}`);
  }
}

/**
 * Strict mode checks the configured source tree against the same selected
 * output paths as normal discovery. Never treat emitted JS as a new input.
 */
function findMissingTests(testFiles: string[], options: CompiledTestCheckOptions): TestFilePair[] {
  const expected = options.expectedTests;

  if (expected === undefined) {
    return [];
  }

  const sources: string[] = [];
  const mappings = defaultRunnerConfig.testFileExtensions.flatMap((mapping) => (
    enabledSources(mapping, options.allowJs).map((source) => ({
      source,
      compiled: mapping.compiled
    }))
  ));
  const extensions = mappings.map(({ source }) => source);

  const realDist = fs.realpathSync(options.distDir);
  const distInSource = path.resolve(
    options.sourceDir,
    path.relative(fs.realpathSync(options.sourceDir), realDist)
  );

  collectTestFilesByExtension(options.sourceDir, extensions, sources, (directory) => (
    directory === distInSource || ['node_modules', '.git'].includes(path.basename(directory))
  ));

  const discovered = new Set(testFiles);
  const missing: TestFilePair[] = [];

  for (const source of sources) {
    if (!expected.matchesSource(source)) {
      continue;
    }

    const relative = path.relative(options.sourceDir, source);
    const mapping = mappings.find((entry) => relative.endsWith(entry.source));

    if (mapping === undefined) {
      continue;
    }

    const compiled = path.join(
      options.distDir,
      relative.slice(0, -mapping.source.length) + mapping.compiled
    );

    if (expected.selectsOutput(compiled) && !discovered.has(compiled)) {
      missing.push({ source, compiled });
    }
  }

  return missing;
}

/** Match depth-first discovery when inserting missing paths alongside existing files. */
function compareOutputPaths(left: string, right: string): number {
  const leftParts = left.split(path.sep);
  const rightParts = right.split(path.sep);

  for (let i = 0; i < Math.min(leftParts.length, rightParts.length); i += 1) {
    const order = compareDeterministically(leftParts[i] ?? '', rightParts[i] ?? '');

    if (order !== 0) {
      return order;
    }
  }

  return leftParts.length - rightParts.length;
}

/**
 * Apply Node's round-robin rule to the filtered build before checking freshness.
 * In strict mode each missing output occupies the position it would have after compilation.
 */
function selectShard(files: string[], options: CompiledTestCheckOptions, shard: SuiteShard) {
  const missing = findMissingTests(files, options);
  const { index, total } = shard;

  /** Assign each output path to exactly one worker, including paths with several sources. */
  const belongsToShard = (_file: string, position: number): boolean => (
    position % total === index - 1
  );

  if (missing.length === 0) {
    return { testFiles: files.filter(belongsToShard), missingFiles: missing };
  }

  const candidates = new Set(files);

  for (const { compiled } of missing) {
    candidates.add(compiled);
  }

  const ordered = [...candidates].sort(compareOutputPaths);
  const selected = new Set(ordered.filter(belongsToShard));

  return {
    testFiles: files.filter((file) => selected.has(file)),
    missingFiles: missing.filter(({ compiled }) => selected.has(compiled))
  };
}

/** Collect every diagnostic before deciding whether pruning is safe. */
export function inspectCompiledTests(
  files: string[],
  options: CompiledTestCheckOptions
): SuitePreview {
  if (options.prune) {
    assertPruneDirectory(options);
  }

  const selection = options.shard === undefined
    ? undefined
    : selectShard(files, options, options.shard);
  const testFiles = selection?.testFiles ?? files;
  const runnableFiles: string[] = [];
  const orphanFiles: string[] = [];
  const outdatedFiles: TestFilePair[] = [];

  for (const file of testFiles) {
    const compiledStat = fs.statSync(file);
    const source = findSourceTest(file, options);

    if (source === undefined) {
      orphanFiles.push(file);
    }
    else if (source.stat.mtimeMs > compiledStat.mtimeMs) {
      outdatedFiles.push({ compiled: file, source: source.file });
    }
    else {
      runnableFiles.push(file);
    }
  }

  const missingFiles = selection?.missingFiles ?? findMissingTests(testFiles, options);
  const blocked = missingFiles.length > 0 || outdatedFiles.length > 0
    || (!options.prune && orphanFiles.length > 0);

  return {
    projectDir: options.projectDir,
    testFiles,
    runnableFiles,
    orphanFiles,
    outdatedFiles,
    missingFiles,
    filesToPrune: options.prune && !blocked ? orphanFiles : [],
    exitCode: blocked || runnableFiles.length === 0 ? 1 : 0
  };
}

/** Render sorted project-relative paths for rebuild diagnostics. */
function formatFilePairs(pairs: readonly TestFilePair[], projectDir: string): string {
  return pairs
    .map(({ compiled, source }) => (
      `- ${toProjectPath(compiled, projectDir)} (source: ${toProjectPath(source, projectDir)})`
    ))
    .sort(compareDeterministically)
    .join('\n');
}

/** Apply the validated deletion plan only during real preparation. */
export function checkCompiledTests(
  testFiles: string[],
  options: CompiledTestCheckOptions
): string[] {
  const preview = inspectCompiledTests(testFiles, options);
  const { projectDir, orphanFiles, outdatedFiles, missingFiles, filesToPrune } = preview;

  const errors: string[] = [];

  if (!options.prune && orphanFiles.length) {
    errors.push([
      'Stale compiled tests without source found.',
      '',
      'Run with --prune to remove them:',
      ...orphanFiles
        .map((file) => `- ${toProjectPath(file, projectDir)}`)
        .sort(compareDeterministically)
    ].join('\n'));
  }

  if (outdatedFiles.length) {
    errors.push([
      'Compiled tests are older than source tests.',
      '',
      'Rebuild before npm test:',
      formatFilePairs(outdatedFiles, projectDir)
    ].join('\n'));
  }

  if (missingFiles.length) {
    errors.push([
      'Missing compiled tests. Rebuild before npm test:',
      formatFilePairs(missingFiles, projectDir)
    ].join('\n'));
  }

  if (errors.length) {
    throw new Error(errors.join('\n\n'));
  }

  if (filesToPrune.length) {
    for (const file of filesToPrune) {
      fs.unlinkSync(file);
    }

    const log = options.log ?? ((message: string) => console.warn(message));
    log([
      'Pruned stale compiled tests without source:',
      ...filesToPrune
        .map((file) => `- ${toProjectPath(file, projectDir)}`)
        .sort(compareDeterministically)
    ].join('\n'));
  }

  return [...preview.runnableFiles];
}
