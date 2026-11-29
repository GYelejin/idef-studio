/// <reference types="vite/client" />

import source from './pythonRunner.worker.js?raw';

export type PythonArguments = unknown[] | Record<string, unknown>;

export type PythonRunRequest = { code: string } & (
  | { functionName: string; args: PythonArguments }
  | { stdin: string; interactive?: boolean }
);

export interface PythonRunResult {
  result?: string;
  error?: string;
  stdout: string;
  stderr: string;
}

const runtimeFiles = [
  'pyodide.mjs',
  'pyodide.asm.js',
  'pyodide.asm.wasm',
  'python_stdlib.zip',
  'pyodide-lock.json',
];

// No allow-same-origin: the execution context cannot read editor storage or IPC.
// The desktop CSP in tauri.conf.json pins the inline bootstrap by its SHA-256 hash.
const sandboxDocument = `<!doctype html>
<meta http-equiv="Content-Security-Policy"
  content="default-src 'none'; script-src 'unsafe-inline' 'wasm-unsafe-eval' blob:; worker-src blob:; connect-src blob:">
<script>
addEventListener('message', (event) => {
  if (event.source !== parent || !event.ports[0]) return;
  const port = event.ports[0];
  const { source, ...request } = event.data;
  const fail = (message) => port.postMessage({ error: message || 'Ошибка среды Python', stdout: '', stderr: '' });
  try {
    const worker = new Worker(URL.createObjectURL(new Blob([source], { type: 'text/javascript' })));
    worker.onmessage = ({ data }) => port.postMessage(data);
    port.onmessage = ({ data }) => worker.postMessage({ answer: data.answer });
    worker.onerror = ({ message }) => fail(message);
    worker.postMessage(request);
  } catch (error) {
    fail(String(error));
  }
}, { once: true });
</script>`;

export function supportsInteractivePython(): boolean {
  return 'Suspending' in WebAssembly && 'promising' in WebAssembly;
}

type PythonOutput = Pick<PythonRunResult, 'stdout' | 'stderr'>;
interface PythonInput extends PythonOutput { input: string }
type PythonRunMessage = (PythonRunResult & { completed?: true }) | { started: true } | PythonInput
  | (PythonOutput & { inputAccepted: true });

export async function runPython(
  request: PythonRunRequest,
  signal: AbortSignal,
  onStarted: () => void,
  onInput?: (input: PythonInput, reply: (answer: string) => void) => void,
  onInputAccepted?: (output: PythonOutput) => void,
): Promise<PythonRunResult> {
  const timeoutMs = 20_000;
  const startedAt = performance.now();
  const loadSignal = AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]);
  const indexURL = new URL('./pyodide/', document.baseURI);
  const assets = Object.fromEntries(await Promise.all(runtimeFiles.map(async (file) => {
    const response = await fetch(new URL(file, indexURL), { signal: loadSignal });
    if (!response.ok) throw new Error(`Не удалось загрузить среду Python (HTTP ${response.status})`);
    return [file, await response.blob()];
  })));

  return new Promise((resolve, reject) => {
    loadSignal.throwIfAborted();
    const frame = document.createElement('iframe');
    const channel = new MessageChannel();
    let remaining = timeoutMs - (performance.now() - startedAt);
    let resumedAt = performance.now();
    let timer: ReturnType<typeof setTimeout>;
    let waiting = false;
    const resumeTimer = () => {
      resumedAt = performance.now();
      timer = setTimeout(() => {
        cleanup();
        reject(new DOMException('Python timed out', 'TimeoutError'));
      }, remaining);
    };
    const cleanup = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', abort);
      channel.port1.close();
      channel.port2.close();
      frame.remove();
    };
    const abort = () => {
      cleanup();
      reject(signal.reason);
    };

    signal.addEventListener('abort', abort, { once: true });
    resumeTimer();
    channel.port1.onmessage = ({ data }: MessageEvent<PythonRunMessage>) => {
      if (data && typeof data === 'object' && 'started' in data) {
        onStarted();
        return;
      }
      if (data && typeof data === 'object' && 'inputAccepted' in data) {
        if (data.inputAccepted === true && typeof data.stdout === 'string' && typeof data.stderr === 'string') {
          onInputAccepted?.({ stdout: data.stdout.slice(0, 16_384), stderr: data.stderr.slice(0, 16_384) });
        }
        return;
      }
      if (onInput && data && typeof data === 'object' && 'input' in data) {
        if (waiting || typeof data.input !== 'string'
          || typeof data.stdout !== 'string' || typeof data.stderr !== 'string') return;
        waiting = true;
        clearTimeout(timer);
        remaining -= performance.now() - resumedAt;
        onInput({
          input: data.input.slice(0, 4096),
          stdout: data.stdout.slice(0, 16_384),
          stderr: data.stderr.slice(0, 16_384),
        }, (answer) => {
          if (!waiting || signal.aborted) return;
          waiting = false;
          resumeTimer();
          channel.port1.postMessage({ answer });
        });
        return;
      }
      cleanup();
      if (!data || typeof data !== 'object' || 'input' in data || typeof data.stdout !== 'string' || typeof data.stderr !== 'string'
        || (data.completed !== true && typeof data.error !== 'string')) {
        reject(new Error('Некорректный ответ среды Python.'));
        return;
      }
      resolve({
        result: typeof data.result === 'string' ? data.result.slice(0, 16_384) : undefined,
        error: typeof data.error === 'string' ? data.error.slice(0, 16_384) : undefined,
        stdout: data.stdout.slice(0, 16_384),
        stderr: data.stderr.slice(0, 16_384),
      });
    };
    frame.hidden = true;
    frame.setAttribute('sandbox', 'allow-scripts');
    frame.srcdoc = sandboxDocument;
    frame.onload = () => {
      frame.contentWindow?.postMessage({ ...request, assets, source }, '*', [channel.port2]);
    };
    document.body.append(frame);
  });
}
