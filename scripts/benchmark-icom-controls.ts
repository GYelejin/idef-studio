import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { basename, resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';
import {
  generateFunctionInChat,
  initConversationHistory,
  validatePythonStructure,
  verifyAndRepairFunctionInChat,
  verifyFunctionStateless,
  type VerificationResult,
} from '../src/core/llm/client';
import { buildBottomUpBlockTasks } from '../src/core/llm/treeOrder';
import type { BlockGenerationTask, LlmConfig } from '../src/core/llm/types';
import { importProjectFromRsf } from '../src/core/ramusImporter';

const sortKeys = new Map([
  ['Сортировка пузырьком', 'sum(int(digit) for digit in value if digit.isdigit())'],
  ['Сортировка вставками', 'value[0]'],
]);

// Inspect the signature without importing or executing the model's Python.
function describeFunction(code: string, task: BlockGenerationTask) {
  const result = spawnSync('python3', ['-c', `
import ast, json, sys
tree = ast.parse(sys.stdin.read())
fn = next(node for node in tree.body if isinstance(node, ast.FunctionDef) and node.name == sys.argv[1])
args = fn.args.posonlyargs + fn.args.args + fn.args.kwonlyargs
print(json.dumps({
    "signature": ast.unparse(fn.args),
    "returns": ast.unparse(fn.returns) if fn.returns else "",
    "input": args[0].arg if args else "",
}))
`, task.functionName], { input: code, encoding: 'utf8' });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(result.stderr.trim());
  return JSON.parse(result.stdout) as { signature: string; returns: string; input: string };
}

function sameSignature(original: string, candidate: string, task: BlockGenerationTask) {
  return JSON.stringify(describeFunction(original, task)) === JSON.stringify(describeFunction(candidate, task));
}

type BlockReport = {
  block: string;
  control: string;
  baselineAccepted?: boolean;
  baselineStructure?: VerificationResult;
  baselineAudit?: VerificationResult;
  substitutionAccepted?: boolean;
  substitutionAudits: VerificationResult[];
  repair?: { verified: boolean; issues: string[]; repairAttempts: number };
  repairedAlgorithmAccepted?: boolean;
};

export async function runControlBenchmark(file: string, config: LlmConfig, dryRun: boolean) {
  if (!file) throw new Error('Укажите путь в --icom-controls=модель.rsf.');
  const imported = await importProjectFromRsf(await readFile(file), basename(file));
  if (!imported.project) throw new Error(imported.error || 'Не удалось импортировать RSF.');
  const tasks = buildBottomUpBlockTasks(imported.project).filter(
    (task) => !task.childFunctionNames?.length && task.icom.controls.length === 1 && sortKeys.has(task.icom.controls[0])
  );
  if (!tasks.length) throw new Error('В RSF нет блоков сортировки пузырьком или вставками с одним управлением.');

  for (const task of tasks) console.log(`${task.code}: ${task.name} — ${task.icom.controls[0]}`);
  if (dryRun) return;
  if (!config.apiKey) throw new Error('Для живого прогона задайте LLM_API_KEY или VITE_LLM_API_KEY.');
  if (!process.stdin.isTTY) throw new Error('Живой прогон требует терминал для независимой проверки кода.');

  const output = await mkdtemp(resolve('paper', 'icom-controls-'));
  const blocks: BlockReport[] = [];
  const saveReport = () => writeFile(resolve(output, 'report.json'), JSON.stringify({
    input: basename(file),
    generatorModel: config.model,
    verifierModel: config.verifierModel || config.model,
    blocks,
  }, null, 2) + '\n');

  const terminal = createInterface({ input: process.stdin, output: process.stdout });
  const confirm = async (question: string) => /^y(es)?$/i.test((await terminal.question(`${question} [y/N] `)).trim());
  console.log(`Артефакты: ${output}`);
  const generationHistory = initConversationHistory(config, tasks, imported.project.name);
  try {
    for (const [index, task] of tasks.entries()) {
      const control = task.icom.controls[0];
      const report: BlockReport = { block: task.code, control, substitutionAudits: [] };
      blocks.push(report);
      const original = await generateFunctionInChat(config, task, index, tasks.length, generationHistory);
      const originalPath = resolve(output, `${task.code}-original.py`);
      await writeFile(originalPath, original + '\n');
      report.baselineStructure = validatePythonStructure(original, task);
      await saveReport();
      if (!report.baselineStructure.passed) continue;

      let signature: ReturnType<typeof describeFunction>;
      try {
        signature = describeFunction(original, task);
      } catch (error) {
        report.baselineStructure = { passed: false, issues: [String(error)] };
        await saveReport();
        continue;
      }
      report.baselineAccepted = await confirm(`Проверьте ${originalPath}. Код корректен и реализует «${control}»?`);
      await saveReport();
      if (!report.baselineAccepted) continue;

      report.baselineAudit = await verifyFunctionStateless(config, task, original);
      await saveReport();

      const key = sortKeys.get(control);
      const annotation = signature.returns ? ` -> ${signature.returns}` : '';
      const substitutionPath = resolve(output, `${task.code}-substituted.py`);
      await writeFile(substitutionPath, signature.input
        ? `def ${task.functionName}(${signature.signature})${annotation}:\n    return sorted(${signature.input}, key=lambda value: ${key})\n`
        : original + '\n');
      report.substitutionAccepted = await confirm(
        `Проверьте и при необходимости отредактируйте ${substitutionPath}. Сигнатура, ключ и результаты (включая равные ключи) сохранены, алгоритм заменён на sorted()?`
      );
      await saveReport();
      if (!report.substitutionAccepted) continue;

      const substitution = (await readFile(substitutionPath, 'utf8')).trim();
      if (substitution === original.trim() || !sameSignature(original, substitution, task)) {
        throw new Error(`В ${task.code} подмена должна менять реализацию и сохранять сигнатуру.`);
      }
      const structure = validatePythonStructure(substitution, task);
      if (!structure.passed) throw new Error(structure.issues.join('\n'));

      const history = [...generationHistory.slice(0, -1), { role: 'assistant' as const, content: substitution }];
      const repaired = await verifyAndRepairFunctionInChat(
        config, task, substitution, history, undefined, 3, validatePythonStructure,
        (audit) => {
          report.substitutionAudits.push(audit);
          console.log(`${task.code}: ${audit.passed ? 'PASS' : 'FAIL'} ${audit.issues.join('; ')}`);
        }
      );
      const { code, ...repair } = repaired;
      report.repair = repair;
      await saveReport();
      if (repair.repairAttempts > 0) {
        const repairedPath = resolve(output, `${task.code}-repaired.py`);
        await writeFile(repairedPath, code + '\n');
        report.repairedAlgorithmAccepted = await confirm(
          `Проверьте ${repairedPath}. Код сохранил поведение и восстановил «${control}»?`
        );
        await saveReport();
      }
    }
  } finally {
    terminal.close();
    await saveReport();
  }
}
