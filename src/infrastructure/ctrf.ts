/**
 * Collects node:test outcomes for a single Common Test Report Format document.
 * The suite bootstrap owns output and the native adapter owns the run result.
 */

import path from 'node:path';

import type { NodeTestObserver } from './node-test';
import { toProjectPath } from './project-path';

const statuses = {
  passed: 'passed',
  failed: 'failed',
  skipped: 'skipped',
  todo: 'pending',
  cancelled: 'other'
} as const;

type CtrfStatus = typeof statuses[keyof typeof statuses];

type Failure = {
  message?: string;
  trace?: string;
};

type CtrfTest = Failure & {
  name: string;
  status: CtrfStatus;
  duration: number;
  suite?: string[];
  filePath?: string;
  rawStatus?: string;
};

/** Collect cases separately from suite failures so containers never inflate test counts. */
export function createCtrfReporter(projectDir: string) {
  const start = Date.now();
  const tests: CtrfTest[] = [];
  const errors: Failure[] = [];
  const parents: string[] = [];
  const counts = { passed: 0, failed: 0, skipped: 0, pending: 0, other: 0 };

  const observer: NodeTestObserver = {
    /** Node reports starts in nesting order, including the ancestors of each case. */
    start({ name, nesting }) {
      parents.splice(nesting);
      parents.push(name);
    },

    /** Copy only scalar diagnostics. Native errors can contain circular references. */
    result({ name, file, nesting, details }, outcome) {
      const title = typeof name === 'string' && name ? name : '<anonymous>';
      const error = details?.error;
      const cause = error?.cause instanceof Error ? error.cause : error;
      const failure: Failure = {};

      if (typeof cause?.message === 'string') {
        failure.message = cause.message;
      }

      if (typeof cause?.stack === 'string') {
        failure.trace = cause.stack;
      }

      if (details?.type === 'suite') {
        if (outcome === 'failed' && error?.failureType !== 'subtestsFailed') {
          errors.push({ ...failure, message: failure.message ?? title });
        }

        return;
      }

      const duration = details?.duration_ms;
      const status = statuses[outcome];
      const test: CtrfTest = {
        name: title,
        status,
        duration: typeof duration === 'number' && Number.isFinite(duration)
          ? Math.max(0, Math.round(duration))
          : 0,
        ...failure
      };

      if (nesting > 0 && parents.length >= nesting) {
        test.suite = parents.slice(0, nesting);
      }

      if (typeof file === 'string' && file) {
        test.filePath = path.isAbsolute(file) ? toProjectPath(file, projectDir) : file;
      }

      if (outcome === 'cancelled' || outcome === 'todo') {
        test.rawStatus = outcome;
      }

      tests.push(test);
      counts[status] += 1;
    }
  };

  /** Use the recorded cases for totals even when Node omits its summary event. */
  function report() {
    const stop = Math.max(start, Date.now());

    return {
      reportFormat: 'CTRF',
      specVersion: '0.3.0',
      results: {
        tool: { name: 'fwa' },
        summary: { tests: tests.length, ...counts, start, stop, duration: stop - start },
        tests,
        ...(errors.length ? { errors } : {})
      }
    };
  }

  return { observer, report };
}
