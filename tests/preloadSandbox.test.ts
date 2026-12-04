import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { DESKTOP_CHANNELS } from '../src/shared/desktopContract';

describe('preloadSandbox', () => {
  it('keeps electron/preload.ts free of runtime relative imports and covers all DESKTOP_CHANNELS', () => {
    const preloadTsPath = path.resolve(__dirname, '../electron/preload.ts');
    const source = fs.readFileSync(preloadTsPath, 'utf8');

    // Every relative import in preload.ts must be type-only (`import type ...`).
    const importLines = source
      .split(/\r?\n/)
      .filter((line) => /^\s*import\b/.test(line) && /['"]\.\.?\//.test(line));
    for (const line of importLines) {
      expect(line).toMatch(/^\s*import\s+type\b/);
    }

    for (const channel of Object.values(DESKTOP_CHANNELS)) {
      expect(source).toContain(`'${channel}'`);
    }
  });

  it('compiles dist-electron/electron/preload.js with only require("electron")', () => {
    const compiledPath = path.resolve(__dirname, '../dist-electron/electron/preload.js');
    if (!fs.existsSync(compiledPath)) {
      return;
    }
    const compiled = fs.readFileSync(compiledPath, 'utf8');
    const requires = [...compiled.matchAll(/require\((['"])([^'"]+)\1\)/g)].map((m) => m[2]);
    expect(requires).toEqual(['electron']);
  });
});
