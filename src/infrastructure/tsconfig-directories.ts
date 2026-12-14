/**
 * Resolves the selected config into directories and an optional source matcher.
 * The parser handles inheritance and validation. Test discovery uses the resolved paths.
 */

import fs from 'node:fs';
import path from 'node:path';
import { createFilesMatcher } from 'get-tsconfig';

import { defaultRunnerConfig } from '../config';
import { toProjectPath } from './project-path';
import { parseRunnerTsConfig } from './tsconfig-parser';

/**
 * Source and output directories resolved from TypeScript config.
 */
export type TsConfigDirectories = {
  sourceDir: string;
  distDir: string;
  allowJs: boolean;
  matchesSource?: (file: string) => boolean;
};

/**
 * Returns whether a path exists with the expected filesystem shape.
 */
function isFile(file: string): boolean {
  try {
    return fs.statSync(file).isFile();
  }
  catch {
    return false;
  }
}

/** Recognize directory arguments that need the default config filename. */
function isDirectory(directory: string): boolean {
  try {
    return fs.statSync(directory).isDirectory();
  }
  catch {
    return false;
  }
}

/**
 * Uses the project-root config by default and the same file-or-directory shape
 * as `tsc --project` for an explicit path.
 */
function resolveTsConfigFile(projectDir: string, projectPath: string | undefined): string {
  const configFile = projectPath === undefined
    ? path.join(projectDir, defaultRunnerConfig.tsConfigFileName)
    : path.resolve(projectDir, projectPath);
  const resolvedConfigFile = isDirectory(configFile)
    ? path.join(configFile, defaultRunnerConfig.tsConfigFileName)
    : configFile;

  if (!isFile(resolvedConfigFile)) {
    throw new Error(
      `Cannot find ${toProjectPath(resolvedConfigFile, projectDir)} from ${projectDir}`
    );
  }

  return resolvedConfigFile;
}

/**
 * Reads source and output directories through a dedicated config parser.
 *
 * Source matching also needs to know whether JavaScript inputs are enabled.
 */
export function readTsConfigDirectories(
  projectDir: string,
  projectPath?: string,
  strict = false
): TsConfigDirectories {
  const configFile = resolveTsConfigFile(projectDir, projectPath);
  const configDir = path.dirname(configFile);

  const parsedConfig = parseRunnerTsConfig(configFile, projectDir, strict);

  const sourceDir = parsedConfig.compilerOptions?.rootDir;
  const distDir = parsedConfig.compilerOptions?.outDir;

  if (distDir === undefined) {
    throw new Error(
      `compilerOptions.outDir is required in ${toProjectPath(configFile, projectDir)}`
    );
  }

  const directories: TsConfigDirectories = {
    sourceDir: sourceDir === undefined
      ? configDir
      : path.resolve(configDir, sourceDir),
    distDir: path.resolve(configDir, distDir),
    allowJs: parsedConfig.compilerOptions?.allowJs ?? parsedConfig.compilerOptions?.checkJs ?? false
  };

  if (strict) {
    const match = createFilesMatcher({ path: configFile, config: parsedConfig });
    directories.matchesSource = (file) => match(file) !== undefined;
  }

  return directories;
}
