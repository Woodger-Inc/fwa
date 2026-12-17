# fwa

[![npm version](https://img.shields.io/npm/v/fwa.svg?logo=npm&logoColor=white&color=CB3837)](https://www.npmjs.com/package/fwa)
[![Node.js version](https://img.shields.io/node/v/fwa.svg?logo=nodedotjs&logoColor=white&color=339933)](https://www.npmjs.com/package/fwa)
[![TypeScript types](https://img.shields.io/npm/types/fwa.svg?logo=typescript&logoColor=white&color=3178C6)](https://www.npmjs.com/package/fwa)
[![License](https://img.shields.io/npm/l/fwa.svg?color=007EC6)](LICENSE)

Compiled TypeScript test runner for [Node.js®](https://nodejs.org).

`fwa` runs JavaScript tests emitted by TypeScript, while keeping recursive test
discovery deterministic and independent from shell glob behavior.

It does not replace `node:test`. It prepares a safe file list before delegating
execution to the native Node.js test runner.

## Installation

```sh
npm install --save-dev fwa
```

`fwa` does not impose a TypeScript version on the project and does not load the
consumer's `typescript` package.

## Quick Start

Recommended script:

```json
{
  "scripts": {
    "build": "tsc",
    "test": "fwa --prune"
  }
}
```

Run:

```sh
npm run build
npm test
```

`fwa` does not compile TypeScript. It expects compiled JavaScript tests to
already exist in `outDir`.

## When To Use

Use `fwa` when a project needs a runner that:

- reads `rootDir` and `outDir` from TypeScript config;
- recursively finds compiled `.test` and `.spec` files in `.js`, `.mjs`, and `.cjs` formats;
- blocks compiled tests whose source files no longer exist;
- prunes those files only when `--prune` is used;
- fails when source tests are newer than compiled tests;
- passes the final file list to native `node:test`.

## Documentation

- [CLI usage](https://github.com/Woodger-Inc/fwa/blob/main/docs/usage.md)
- [TypeScript config](https://github.com/Woodger-Inc/fwa/blob/main/docs/typescript-config.md)
- [Stale compiled tests](https://github.com/Woodger-Inc/fwa/blob/main/docs/stale-compiled-tests.md)
- [Public API](https://github.com/Woodger-Inc/fwa/blob/main/docs/api.md)
- [FWA 1 — Compiled test suites (draft)](https://github.com/Woodger-Inc/fwa/blob/develop/docs/fwa-1.md)

See the [development policies](https://woodger.org/development) for contributor guidelines.

Licensed under the [MIT License](LICENSE).
