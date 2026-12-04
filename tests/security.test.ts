import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { validateOllamaBaseUrl, validateOllamaModelName } from '../electron/ipcValidation';

function walkSourceFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkSourceFiles(full));
    } else if (/\.(ts|tsx)$/.test(entry.name)) {
      results.push(full);
    }
  }
  return results;
}

describe('security architecture controls', () => {
  it('contains zero dangerous dynamic code or raw HTML injection sinks in src/ and electron/', () => {
    const appRoot = path.resolve(__dirname, '..');
    const files = [
      ...walkSourceFiles(path.join(appRoot, 'src')),
      ...walkSourceFiles(path.join(appRoot, 'electron')),
    ];

    const forbidden = [/\bnew\s+Function\s*\(/, /\beval\s*\(/, /dangerouslySetInnerHTML/, /\.innerHTML\s*=/];
    for (const file of files) {
      const content = fs.readFileSync(file, 'utf8');
      for (const pattern of forbidden) {
        expect(content, `Forbidden pattern ${pattern} found in ${file}`).not.toMatch(pattern);
      }
    }
  });

  it('validates Ollama model names and enforces Offline-Only Mode on Ollama URLs', () => {
    expect(validateOllamaModelName('qwen2.5:3b')).toBe('qwen2.5:3b');
    expect(validateOllamaModelName('llama3.2:latest')).toBe('llama3.2:latest');
    expect(validateOllamaModelName('')).toBeNull();
    expect(validateOllamaModelName('../bad')).toBeNull();
    expect(validateOllamaModelName('qwen; calc.exe')).toBeNull();
    expect(validateOllamaModelName('model with spaces')).toBeNull();
    expect(validateOllamaModelName('a'.repeat(129))).toBeNull();

    expect(validateOllamaBaseUrl('http://localhost:11434/v1', true)).toBe(
      'http://localhost:11434/v1',
    );
    expect(validateOllamaBaseUrl('https://remote.ollama.example/v1', true)).toBeNull();
    expect(validateOllamaBaseUrl('https://remote.ollama.example/v1', false)).toBe(
      'https://remote.ollama.example/v1',
    );
    expect(validateOllamaBaseUrl('file:///etc/passwd', false)).toBeNull();
  });

  it('enforces hardened CSP in index.html and Electron sandbox/IPC sender verification in main.ts', () => {
    const appRoot = path.resolve(__dirname, '..');
    const indexHtml = fs.readFileSync(path.join(appRoot, 'index.html'), 'utf8');
    expect(indexHtml).toContain("default-src 'self'");
    expect(indexHtml).toContain("script-src 'self'");
    expect(indexHtml).toContain("object-src 'none'");
    expect(indexHtml).toContain("base-uri 'none'");
    expect(indexHtml).toContain("form-action 'none'");

    const mainTs = fs.readFileSync(path.join(appRoot, 'electron/main.ts'), 'utf8');
    expect(mainTs).toContain('sandbox: true');
    expect(mainTs).toContain('contextIsolation: true');
    expect(mainTs).toContain('nodeIntegration: false');
    expect(mainTs).toContain('devTools: !app.isPackaged');
    expect(mainTs).toContain('will-attach-webview');
    expect(mainTs).toContain('setPermissionCheckHandler');
    expect(mainTs).toContain('assertTrustedIpcSender');
  });
});
