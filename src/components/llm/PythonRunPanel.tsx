import { useEffect, useRef, useState } from 'react';
import { Play, Square } from 'lucide-react';
import { runPython, supportsInteractivePython, type PythonRunRequest, type PythonRunResult } from '../../core/llm/pythonRunner';
import type { BlockGenerationTask } from '../../core/llm/types';

type PythonRunPanelProps =
  | { task: BlockGenerationTask; tasks: BlockGenerationTask[] }
  | { mainPyCode: string };

function buildFunctionRequest(input: string, task: BlockGenerationTask, tasks: BlockGenerationTask[]): PythonRunRequest {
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

  return {
    code: definitions.join('\n\n'),
    functionName: task.functionName,
    args: args as unknown[] | Record<string, unknown>,
  };
}

export function PythonRunPanel(props: PythonRunPanelProps) {
  const isScript = 'mainPyCode' in props;
  const interactive = isScript && supportsInteractivePython();
  const [prompt, setPrompt] = useState<{ text: string; reply: (answer: string) => void }>();
  const [answer, setAnswer] = useState('');
  const [input, setInput] = useState(isScript ? '' : '[]');
  const [output, setOutput] = useState<PythonRunResult>();
  const [phase, setPhase] = useState<'loading' | 'running'>();
  const controller = useRef<AbortController | null>(null);

  useEffect(() => () => {
    controller.current?.abort();
  }, []);

  const run = async () => {
    if (controller.current) return;
    setOutput(undefined);
    let inputAccepted = false;
    const job = new AbortController();
    controller.current = job;
    setPhase('loading');
    try {
      const request = isScript
        ? { code: props.mainPyCode, stdin: input, interactive }
        : buildFunctionRequest(input, props.task, props.tasks);
      setOutput(await runPython(request, job.signal, () => setPhase('running'),
        interactive ? ({ input, stdout, stderr }, reply) => {
          setOutput({ stdout, stderr });
          setAnswer('');
          setPrompt({ text: input, reply });
        } : undefined,
        ({ stdout, stderr }) => {
          inputAccepted = true;
          setOutput({ stdout, stderr });
        },
      ));
    } catch (error) {
      const message = job.signal.aborted ? 'Запуск остановлен.'
        : error instanceof Error && error.name === 'TimeoutError'
          ? inputAccepted
            ? 'После получения ввода программа не завершилась за отведённое время (20 секунд).'
            : 'Превышено время выполнения (20 секунд).'
        : error instanceof Error ? error.message : String(error);
      setOutput((previous) => ({ stdout: '', stderr: '', ...previous, error: message }));
    } finally {
      controller.current = null;
      setPhase(undefined);
      setPrompt(undefined);
    }
  };

  return (
    <details className="python-run-panel">
      <summary>{isScript ? 'Запуск main.py' : 'Пробный запуск'}</summary>
      <div className="python-run-form">
        {!interactive && (
          <>
            <label>
              {isScript ? 'Ввод программы' : 'Аргументы (JSON)'}
              <textarea value={input} onChange={(event) => setInput(event.target.value)} rows={3} spellCheck={false} />
            </label>
            <small>{isScript
              ? 'В этом браузере ответы нужно указать заранее, по одному на строку.'
              : 'Массив для позиционных аргументов или объект для именованных.'}</small>
          </>
        )}
        <div>
          {phase ? (
            <button type="button" onClick={() => controller.current?.abort()}>
              <Square size={14} /> Остановить
            </button>
          ) : (
            <button type="button" onClick={run}><Play size={14} /> Запустить</button>
          )}
        </div>
        {phase && <span role="status">{phase === 'loading' ? 'Загружается Python…' : prompt ? 'Программа ждёт ввода' : 'Выполняется…'}</span>}
        {output && (
          <div className="python-run-output" aria-live="polite">
            {output.error && <pre role="alert">{output.error}</pre>}
            {isScript && !phase && !output.error && !output.stdout && !output.stderr && <span>Программа завершилась без вывода.</span>}
            {output.result !== undefined && <><strong>Результат</strong><pre>{output.result}</pre></>}
            {output.stdout && <><strong>Вывод</strong><pre>{output.stdout}</pre></>}
            {output.stderr && <><strong>Диагностика</strong><pre>{output.stderr}</pre></>}
          </div>
        )}
        {prompt && (
          <form className="python-run-form" onSubmit={(event) => {
            event.preventDefault();
            prompt.reply(answer);
            setPrompt(undefined);
          }}>
            <label>
              {prompt.text || 'Ответ программы'}
              <input value={answer} onChange={(event) => setAnswer(event.target.value)} autoFocus />
            </label>
            <div><button type="submit">Отправить</button></div>
          </form>
        )}
      </div>
    </details>
  );
}
