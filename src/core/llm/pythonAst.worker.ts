import type { loadPyodide } from 'pyodide';
import type { PythonAstRequest } from './pythonAst';

const checker = `
import ast
import json

def location(node):
    return f"Строка {node.lineno}"

def function_body(node):
    if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef, ast.Lambda)):
        return
    yield node
    for child in ast.iter_child_nodes(node):
        yield from function_body(child)

def check(payload):
    request = json.loads(payload)
    try:
        tree = ast.parse(request["code"])
    except SyntaxError as error:
        return json.dumps([f"Строка {error.lineno}, столбец {error.offset}: {error.msg}"])

    name = request.get("functionName")
    if name is None:
        return "[]"

    issues = []
    for node in ast.walk(tree):
        if isinstance(node, ast.ClassDef):
            issues.append(f"{location(node)}: объявление class запрещено")
        if isinstance(node, ast.Global):
            issues.append(f"{location(node)}: оператор global запрещён")

    function = next((node for node in tree.body
                     if isinstance(node, ast.FunctionDef) and node.name == name), None)
    if function is None:
        issues.append(f"Отсутствует объявление функции def {name}(...)")
    else:
        nodes = [node for statement in function.body for node in function_body(statement)]
        if not any(isinstance(node, ast.Return) for node in nodes):
            issues.append(f"{location(function)}: отсутствует оператор return")
        calls = {node.func.id for node in nodes
                 if isinstance(node, ast.Call) and isinstance(node.func, ast.Name)}
        for child in request["childFunctionNames"]:
            if child not in calls:
                issues.append(f"{location(function)}: отсутствует вызов {child}()")
    return json.dumps(issues)
`;

let runtime: ReturnType<typeof loadPyodide> | undefined;

self.onmessage = async ({ data }: MessageEvent<PythonAstRequest & { indexURL: string }>) => {
  try {
    runtime ??= (async () => {
      const module: { loadPyodide: typeof loadPyodide } =
        await import(/* @vite-ignore */ new URL('pyodide.mjs', data.indexURL).href);
      const python = await module.loadPyodide({ indexURL: data.indexURL });
      python.runPython(checker);
      return python;
    })();
    const python = await runtime;
    const check = python.globals.get('check');
    try {
      const issues: string[] = JSON.parse(check(JSON.stringify(data)));
      self.postMessage({ issues });
    } finally {
      check.destroy();
    }
  } catch (error) {
    self.postMessage({ error: String(error) });
  }
};
