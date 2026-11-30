/* global self, URL, Response, importScripts */

// This classic worker runs inside an iframe with an opaque origin and a network-blocking CSP.
let answerInput;
self.onmessage = ({ data }) => {
  if (typeof data.answer === 'string') {
    const answer = answerInput;
    answerInput = undefined;
    answer?.(data.answer);
    return;
  }
  void execute(data);
};

async function execute({ assets, code, functionName, args, stdin, interactive }) {
  let stdout = '';
  let stderr = '';
  const append = (output, line) => {
    const limit = 16_384;
    if (output.length >= limit) return output;
    const next = output + line + '\n';
    return next.length > limit ? next.slice(0, limit) + '\n…' : next;
  };

  const objectURL = (name) => URL.createObjectURL(assets[name]);
  const originalFetch = self.fetch;
  try {
    importScripts(objectURL('pyodide.asm.js'));
    const { loadPyodide } = await import(objectURL('pyodide.mjs'));

    // Pyodide resolves the WASM file next to indexURL. Serve the bundled bytes
    // in memory because this worker cannot fetch from the app or the internet.
    const indexURL = 'https://pyodide.invalid/';
    self.fetch = (url, options) => String(url) === indexURL + 'pyodide.asm.wasm'
      ? Promise.resolve(new Response(assets['pyodide.asm.wasm'], {
        headers: { 'Content-Type': 'application/wasm' },
      }))
      : originalFetch(url, options);

    const python = await loadPyodide({
      indexURL,
      stdLibURL: objectURL('python_stdlib.zip'),
      lockFileContents: await assets['pyodide-lock.json'].text(),
    });
    self.fetch = originalFetch;
    python.setStdout({ batched: (line) => { stdout = append(stdout, line); } });
    python.setStderr({ batched: (line) => { stderr = append(stderr, line); } });
    const lines = stdin?.match(/[^\n]*\n|[^\n]+$/g) ?? [];
    let lineIndex = 0;
    python.setStdin({
      stdin: () => lineIndex < lines.length ? lines[lineIndex++].replace(/\r?\n$/, '') + '\n' : null,
    });

    const response = self.postMessage.bind(self);
    response({ started: true });
    if (functionName === undefined) {
      python.FS.writeFile('main.py', code);
      if (interactive) {
        python.registerJsModule('idef0_input', {
          request: (prompt) => new Promise((resolve) => {
            self.postMessage({ input: prompt.slice(0, 4096), stdout, stderr });
            answerInput = (answer) => {
              stdout = append(stdout, prompt + answer);
              response({ inputAccepted: true, stdout, stderr });
              resolve(answer);
            };
          }),
        });
      }
      // JSPI lets input() suspend the Python stack while the worker receives a reply.
      const script = `
import runpy
import sys
${interactive ? `
import builtins
from idef0_input import request
from pyodide.ffi import run_sync

def terminal_input(prompt=""):
    sys.stdout.flush()
    sys.stderr.flush()
    return run_sync(request(str(prompt)))

builtins.input = terminal_input
` : ''}
try:
    runpy.run_path("main.py", run_name="__main__")
finally:
    sys.stdout.flush()
    sys.stderr.flush()
`;
      if (interactive) await python.runPythonAsync(script);
      else python.runPython(script);
      response({ completed: true, stdout, stderr });
      return;
    }

    const namespace = python.runPython('dict()');
    namespace.set('source', code);
    namespace.set('function_name', functionName);
    namespace.set('arguments_json', JSON.stringify(args));

    const result = python.runPython(`
import json

namespace = {"__name__": "__idef0_test__"}
arguments = json.loads(arguments_json)
exec(compile(source, "<сгенерированный код>", "exec"), namespace)
function = namespace[function_name]
value = function(**arguments) if isinstance(arguments, dict) else function(*arguments)
try:
    rendered = json.dumps(value, ensure_ascii=False, indent=2, allow_nan=False)
except (TypeError, ValueError):
    rendered = repr(value)
rendered[:16384] + ("\\n…" if len(rendered) > 16384 else "")
`, { globals: namespace });
    response({ completed: true, result, stdout, stderr });
  } catch (error) {
    self.postMessage({ error: String(error).slice(0, 16_384), stdout, stderr });
  }
}
