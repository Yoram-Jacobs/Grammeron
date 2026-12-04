import { spawn } from 'node:child_process';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import type { OllamaStatus } from '../../src/shared/types';
import { validateHttpUrl } from '../ipcValidation';

export function resolveOllamaRootUrl(baseUrl: string): string {
  const check = validateHttpUrl(baseUrl || 'http://localhost:11434/v1');
  if (!check.valid || !check.normalized) {
    return 'http://localhost:11434';
  }
  return check.normalized.replace(/\/v1$/i, '');
}

export function isLoopbackOllamaUrl(baseUrl: string): boolean {
  try {
    const parsed = new URL(resolveOllamaRootUrl(baseUrl));
    return (
      parsed.hostname === 'localhost' ||
      parsed.hostname === '127.0.0.1' ||
      parsed.hostname === '::1'
    );
  } catch {
    return false;
  }
}

export async function findOllamaExecutable(): Promise<string | null> {
  if (process.platform === 'win32') {
    const localAppData = process.env.LOCALAPPDATA;
    if (localAppData) {
      const candidate = path.join(localAppData, 'Programs', 'Ollama', 'ollama.exe');
      try {
        await fs.access(candidate);
        return candidate;
      } catch {
        // Fall through to PATH lookup.
      }
    }
  }

  const cmd = process.platform === 'win32' ? 'where.exe' : 'which';
  return new Promise((resolve) => {
    const proc = spawn(cmd, ['ollama'], { windowsHide: true });
    let stdout = '';
    proc.stdout?.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf8');
    });
    proc.on('error', () => resolve(null));
    proc.on('close', (code) => {
      if (code === 0) {
        const firstLine = stdout.split(/\r?\n/).find((line) => line.trim().length > 0);
        resolve(firstLine ? firstLine.trim() : null);
      } else {
        resolve(null);
      }
    });
  });
}

async function fetchOllamaTags(
  rootUrl: string,
  fetchFn: typeof fetch = fetch,
  timeoutMs = 1000,
): Promise<{ ok: boolean; models: string[] }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchFn(`${rootUrl}/api/tags`, {
      method: 'GET',
      signal: controller.signal,
    });
    if (!res.ok) return { ok: false, models: [] };
    const data = (await res.json()) as { models?: Array<{ name?: unknown }> };
    const models = Array.isArray(data.models)
      ? data.models
          .map((m) => (typeof m?.name === 'string' ? m.name : null))
          .filter((n): n is string => n !== null)
      : [];
    return { ok: true, models };
  } catch {
    return { ok: false, models: [] };
  } finally {
    clearTimeout(timer);
  }
}

export async function getOllamaStatus(
  baseUrl = 'http://localhost:11434/v1',
  fetchFn: typeof fetch = fetch,
): Promise<OllamaStatus> {
  const rootUrl = resolveOllamaRootUrl(baseUrl);
  const tags = await fetchOllamaTags(rootUrl, fetchFn, 1000);
  if (tags.ok) {
    return {
      installed: true,
      running: true,
      models: tags.models,
    };
  }
  const exe = isLoopbackOllamaUrl(baseUrl) ? await findOllamaExecutable() : null;
  return {
    installed: Boolean(exe),
    running: false,
    models: [],
  };
}

export async function ensureOllamaRunning(
  baseUrl = 'http://localhost:11434/v1',
  fetchFn: typeof fetch = fetch,
): Promise<{ ok: boolean; status: OllamaStatus; message: string }> {
  const rootUrl = resolveOllamaRootUrl(baseUrl);
  const initial = await fetchOllamaTags(rootUrl, fetchFn, 900);
  if (initial.ok) {
    return {
      ok: true,
      status: { installed: true, running: true, models: initial.models },
      message: 'Ollama is running.',
    };
  }

  if (!isLoopbackOllamaUrl(baseUrl)) {
    return {
      ok: false,
      status: { installed: false, running: false, models: [] },
      message: 'Ollama endpoint is unreachable.',
    };
  }

  const exe = await findOllamaExecutable();
  if (!exe) {
    return {
      ok: false,
      status: { installed: false, running: false, models: [] },
      message: 'Ollama is not installed on this computer.',
    };
  }

  try {
    const child = spawn(exe, ['serve'], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    });
    child.unref();
  } catch (err) {
    return {
      ok: false,
      status: { installed: true, running: false, models: [] },
      message: `Failed to start Ollama: ${err instanceof Error ? err.message : 'Unknown error'}`,
    };
  }

  for (let attempt = 0; attempt < 12; attempt += 1) {
    await new Promise((r) => setTimeout(r, 500));
    const check = await fetchOllamaTags(rootUrl, fetchFn, 900);
    if (check.ok) {
      return {
        ok: true,
        status: { installed: true, running: true, models: check.models },
        message: 'Ollama started and is ready.',
      };
    }
  }

  return {
    ok: false,
    status: { installed: true, running: false, models: [] },
    message: 'Ollama was launched but did not respond in time.',
  };
}

export async function installOllama(): Promise<{ ok: boolean; message: string }> {
  if (process.platform !== 'win32') {
    return {
      ok: false,
      message: 'Automatic installation is supported on Windows via winget. Please install Ollama from https://ollama.com.',
    };
  }

  const existing = await findOllamaExecutable();
  if (existing) {
    const started = await ensureOllamaRunning();
    return { ok: started.ok, message: started.message };
  }

  return new Promise((resolve) => {
    const proc = spawn(
      'winget',
      [
        'install',
        '--id',
        'Ollama.Ollama',
        '-e',
        '--accept-source-agreements',
        '--accept-package-agreements',
      ],
      { windowsHide: true },
    );

    let stderr = '';
    proc.stderr?.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8');
    });

    proc.on('error', (err) => {
      resolve({
        ok: false,
        message: `Could not launch winget: ${err.message}. Download Ollama from https://ollama.com.`,
      });
    });

    proc.on('close', async (code) => {
      if (code === 0) {
        const started = await ensureOllamaRunning();
        resolve({
          ok: true,
          message: started.ok
            ? 'Ollama installed and started successfully.'
            : 'Ollama installed. Click Test Connection or retry in a moment.',
        });
      } else {
        resolve({
          ok: false,
          message: `Ollama installation exited with code ${code}. ${stderr.slice(0, 140)}`.trim(),
        });
      }
    });
  });
}

export async function pullOllamaModel(
  model: string,
  baseUrl = 'http://localhost:11434/v1',
  onProgress?: (progress: { model: string; status: string; percent?: number }) => void,
  fetchFn: typeof fetch = fetch,
): Promise<{ ok: boolean; message: string }> {
  const trimmedModel = model.trim();
  if (!trimmedModel) {
    return { ok: false, message: 'Select a model name first.' };
  }

  const ensured = await ensureOllamaRunning(baseUrl, fetchFn);
  if (!ensured.ok) {
    return { ok: false, message: ensured.message };
  }

  const rootUrl = resolveOllamaRootUrl(baseUrl);
  try {
    const res = await fetchFn(`${rootUrl}/api/pull`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: trimmedModel, stream: true }),
    });

    if (!res.ok) {
      return { ok: false, message: `Ollama pull failed with HTTP ${res.status}.` };
    }

    if (!res.body) {
      return { ok: true, message: `Model ${trimmedModel} pulled.` };
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        try {
          const evt = JSON.parse(trimmed) as {
            status?: string;
            completed?: number;
            total?: number;
            error?: string;
          };
          if (evt.error) {
            return { ok: false, message: evt.error };
          }
          const percent =
            typeof evt.completed === 'number' && typeof evt.total === 'number' && evt.total > 0
              ? Math.min(100, Math.round((evt.completed / evt.total) * 100))
              : undefined;
          onProgress?.({
            model: trimmedModel,
            status: evt.status ?? 'Downloading…',
            percent,
          });
        } catch {
          // Ignore partial JSON lines.
        }
      }
    }

    onProgress?.({ model: trimmedModel, status: 'Ready', percent: 100 });
    return { ok: true, message: `Model ${trimmedModel} is ready.` };
  } catch (err) {
    return {
      ok: false,
      message: `Failed to download ${trimmedModel}: ${err instanceof Error ? err.message : 'Network error'}`,
    };
  }
}
