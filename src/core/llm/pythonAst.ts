import type { VerificationResult } from './client';

export interface PythonAstRequest {
  code: string;
  functionName?: string;
  childFunctionNames?: string[];
}

export class PythonAstError extends Error {}

export function createPythonAstChecker(signal: AbortSignal) {
  const worker = new Worker(new URL('./pythonAst.worker.ts', import.meta.url), { type: 'module' });
  const indexURL = new URL('./pyodide/', document.baseURI).href;

  return {
    check(request: PythonAstRequest): Promise<VerificationResult> {
      return new Promise((resolve, reject) => {
        const cleanup = () => {
          clearTimeout(timeout);
          signal.removeEventListener('abort', abort);
          worker.onmessage = null;
          worker.onerror = null;
        };
        const fail = (message: string) => {
          cleanup();
          reject(new PythonAstError(message));
        };
        const abort = () => {
          cleanup();
          reject(signal.reason);
        };
        const timeout = setTimeout(() => fail('Превышено время ожидания Pyodide'), 30_000);
        if (signal.aborted) {
          abort();
          return;
        }

        signal.addEventListener('abort', abort, { once: true });
        worker.onerror = (event) => fail(event.message || 'Ошибка запуска Pyodide');
        worker.onmessage = ({ data }: MessageEvent<{ issues: string[] } | { error: string }>) => {
          if ('error' in data) {
            fail(data.error);
            return;
          }
          cleanup();
          resolve({ passed: data.issues.length === 0, issues: data.issues });
        };
        worker.postMessage({ ...request, indexURL });
      });
    },
    close() {
      worker.terminate();
    },
  };
}
