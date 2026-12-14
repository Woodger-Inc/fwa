import fs from 'node:fs';
import path from 'node:path';

import type {
  CompiledTestCheckOptions
} from '../application/run-suite';
import { defaultRunnerConfig } from '../config';
import type { TestExtension } from '../config.types';
import { toProjectPath } from './project-path';

/**
 * Description of a compiled test that is older than its source TS file.
 *
 * Both paths are stored in project-relative format so the error message
 * is identical in local environments, containers, and CI.
 */
type OutdatedCompiledTest = {
  /**
   * Path to the outdated compiled JS test relative to the project root.
   */
  compiled: string;

  /**
   * Path to the source TS test relative to the project root.
   */
  source: string;
};

function compareDeterministically(left: string, right: string): number {
  // Relational comparison has a fixed code-unit order, while localeCompare
  // can produce different test order on machines with different locales.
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
  files: string[]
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

  for (const extension of mapping.sources) {
    if (!options.allowJs && (extension === mapping.compiled || extension.endsWith('.jsx'))) {
      continue;
    }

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

function isFileNotFoundError(error: unknown): boolean {
  return (
    error instanceof Error
    && 'code' in error
    && error.code === 'ENOENT'
  );
}

function isInside(parent: string, directory: string): boolean {
  const relative = path.relative(parent, directory);

  return relative !== ''
    && relative !== '..'
    && !relative.startsWith(`..${path.sep}`)
    && !path.isAbsolute(relative);
}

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
 * Checks compiled tests before execution.
 *
 * Compiled tests without source are pruned only when prune is enabled.
 * Otherwise the run fails before stale JavaScript can be executed.
 * Pruning is limited to a dedicated output directory inside the project and
 * starts only after every remaining compiled test passes validation.
 *
 * Additionally checks that an existing compiled test is not older than its source test.
 * This protects against a false-positive run of old compiled JS tests after
 * the corresponding source TS tests were changed or deleted.
 */
export function checkCompiledTests(
  testFiles: string[],
  options: CompiledTestCheckOptions
): string[] {
  if (options.prune) {
    assertPruneDirectory(options);
  }

  const runnableFiles: string[] = [];
  const filesToPrune: { file: string; projectPath: string }[] = [];
  const orphanFiles: string[] = [];
  const outdatedFiles: OutdatedCompiledTest[] = [];
  const log = options.log ?? ((message: string) => console.warn(message));

  for (const file of testFiles) {
    const compiledStat = fs.statSync(file);
    const source = findSourceTest(file, options);

    if (source === undefined) {
      const projectPath = toProjectPath(file, options.projectDir);

      if (options.prune) {
        filesToPrune.push({
          file,
          projectPath
        });
        continue;
      }

      orphanFiles.push(projectPath);
      continue;
    }

    runnableFiles.push(file);

    if (source.stat.mtimeMs > compiledStat.mtimeMs) {
      outdatedFiles.push({
        compiled: toProjectPath(file, options.projectDir),
        source: toProjectPath(source.file, options.projectDir)
      });
    }
  }

  if (orphanFiles.length) {
    throw new Error(
      [
        'Stale compiled tests without source found.',
        '',
        'Run with --prune to remove them:',
        ...orphanFiles
          .sort(compareDeterministically)
          .map((file) => `- ${file}`)
      ].join('\n')
    );
  }

  if (outdatedFiles.length) {
    throw new Error(
      [
        'Compiled tests are older than source tests.',
        '',
        'Rebuild before npm test:',
        ...outdatedFiles
          .sort((left, right) => compareDeterministically(left.compiled, right.compiled))
          .map(({ compiled, source }) => `- ${compiled} (source: ${source})`)
      ].join('\n')
    );
  }

  if (filesToPrune.length) {
    for (const { file } of filesToPrune) {
      fs.unlinkSync(file);
    }

    log(
      [
        'Pruned stale compiled tests without source:',
        ...filesToPrune
          .map(({ projectPath }) => projectPath)
          .sort(compareDeterministically)
          .map((file) => `- ${file}`)
      ].join('\n')
    );
  }

  return runnableFiles;
}
