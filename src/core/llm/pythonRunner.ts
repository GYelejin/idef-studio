/// <reference types="vite/client" />

import source from './pythonRunner.worker.js?raw';

export type PythonArguments = unknown[] | Record<string, unknown>;

export type PythonRunRequest = { code: string } & (
  | { functionName: string; args: PythonArguments }
  | { stdin: string }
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
    worker.onerror = ({ message }) => fail(message);
    worker.postMessage(request);
  } catch (error) {
    fail(String(error));
  }
}, { once: true });
</script>`;

export async function runPython(
  request: PythonRunRequest,
  signal: AbortSignal,
  onStarted: () => void,
): Promise<PythonRunResult> {
  const runSignal = AbortSignal.any([signal, AbortSignal.timeout(20_000)]);
  const indexURL = new URL('./pyodide/', document.baseURI);
  const assets = Object.fromEntries(await Promise.all(runtimeFiles.map(async (file) => {
    const response = await fetch(new URL(file, indexURL), { signal: runSignal });
    if (!response.ok) throw new Error(`Не удалось загрузить среду Python (HTTP ${response.status})`);
    return [file, await response.blob()];
  })));

  return new Promise((resolve, reject) => {
    runSignal.throwIfAborted();
    const frame = document.createElement('iframe');
    const channel = new MessageChannel();
    const cleanup = () => {
      runSignal.removeEventListener('abort', abort);
      channel.port1.close();
      channel.port2.close();
      frame.remove();
    };
    const abort = () => {
      cleanup();
      reject(runSignal.reason);
    };

    runSignal.addEventListener('abort', abort, { once: true });
    channel.port1.onmessage = ({ data }: MessageEvent<(PythonRunResult & { completed?: true }) | { started: true }>) => {
      if (data && typeof data === 'object' && 'started' in data) {
        onStarted();
        return;
      }
      cleanup();
      if (!data || typeof data.stdout !== 'string' || typeof data.stderr !== 'string'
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
