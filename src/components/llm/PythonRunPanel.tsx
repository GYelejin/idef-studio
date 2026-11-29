import { useEffect, useRef, useState } from 'react';
import { Play, Square } from 'lucide-react';
import { runPythonFunction, type PythonRunResult } from '../../core/llm/pythonRunner';
import type { BlockGenerationTask } from '../../core/llm/types';

export function PythonRunPanel({ task, tasks }: {
  task: BlockGenerationTask;
  tasks: BlockGenerationTask[];
}) {
  const [input, setInput] = useState('[]');
  const [output, setOutput] = useState<PythonRunResult>();
  const [phase, setPhase] = useState<'loading' | 'running'>();
  const controller = useRef<AbortController | null>(null);

  useEffect(() => () => {
    controller.current?.abort();
  }, []);

  const run = async () => {
    if (controller.current) return;
    setOutput(undefined);
    const job = new AbortController();
    controller.current = job;
    setPhase('loading');
    try {
      let args: unknown;
      try {
        args = JSON.parse(input);
      } catch {
        throw new Error('Введите аргументы в формате JSON.');
      }
      if (args === null || typeof args !== 'object') {
        throw new Error('Аргументы должны быть массивом или объектом JSON.');
      }

      const byName = new Map(tasks.map((block) => [block.functionName, block]));
      const visited = new Set<string>();
      const definitions: string[] = [];
      const collect = (block: BlockGenerationTask) => {
        if (visited.has(block.functionName)) return;
        visited.add(block.functionName);
        if (!block.generatedCode) throw new Error(`Сначала сгенерируйте код блока ${block.code}.`);
        for (const name of block.childFunctionNames ?? []) {
          const child = byName.get(name);
          if (!child) throw new Error(`Дочерняя функция ${name} отсутствует.`);
          collect(child);
        }
        definitions.push(block.generatedCode);
      };
      collect(task);

      setOutput(await runPythonFunction({
        code: definitions.join('\n\n'),
        functionName: task.functionName,
        args: args as unknown[] | Record<string, unknown>,
      }, job.signal, () => setPhase('running')));
    } catch (error) {
      const message = job.signal.aborted ? 'Запуск остановлен.'
        : error instanceof Error && error.name === 'TimeoutError' ? 'Превышено время выполнения (20 секунд).'
        : error instanceof Error ? error.message : String(error);
      setOutput({ error: message, stdout: '', stderr: '' });
    } finally {
      controller.current = null;
      setPhase(undefined);
    }
  };

  return (
    <details className="python-run-panel">
      <summary>Пробный запуск</summary>
      <div className="python-run-form">
        <label>
          Аргументы (JSON)
          <textarea value={input} onChange={(event) => setInput(event.target.value)} rows={3} spellCheck={false} />
        </label>
        <small>Массив для позиционных аргументов или объект для именованных.</small>
        <div>
          {phase ? (
            <button type="button" onClick={() => controller.current?.abort()}>
              <Square size={14} /> Остановить
            </button>
          ) : (
            <button type="button" onClick={run}><Play size={14} /> Запустить</button>
          )}
        </div>
        {phase && <span role="status">{phase === 'loading' ? 'Загружается Python…' : 'Выполняется…'}</span>}
        {output && (
          <div className="python-run-output" aria-live="polite">
            {output.error && <pre role="alert">{output.error}</pre>}
            {output.result !== undefined && <><strong>Результат</strong><pre>{output.result}</pre></>}
            {output.stdout && <><strong>Вывод</strong><pre>{output.stdout}</pre></>}
            {output.stderr && <><strong>Диагностика</strong><pre>{output.stderr}</pre></>}
          </div>
        )}
      </div>
    </details>
  );
}
