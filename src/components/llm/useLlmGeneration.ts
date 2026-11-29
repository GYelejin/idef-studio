import { useRef, useState } from 'react';
import { Project } from '../../types/idef0';
import { BlockGenerationTask, DEFAULT_LLM_CONFIG, LlmConfig } from '../../core/llm/types';
import { buildBottomUpBlockTasks } from '../../core/llm/treeOrder';
import {
  assembleMainPy,
  generateAndVerifyFunctionInChat,
  initConversationHistory,
} from '../../core/llm/client';
import { createPythonAstChecker, PythonAstError } from '../../core/llm/pythonAst';
import { saveFileNativeOrBrowser } from '../../core/filePlatform';

const LLM_STORAGE_KEY = 'idef0_llm_config_v1';

function loadInitialLlmConfig(): LlmConfig {
  if (typeof localStorage !== 'undefined') {
    try {
      const saved = localStorage.getItem(LLM_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed.apiUrl === 'https://api.openai.com/v1') {
          return DEFAULT_LLM_CONFIG;
        }
        return { ...DEFAULT_LLM_CONFIG, ...parsed };
      }
    } catch {
      // ignore invalid stored config
    }
  }
  return DEFAULT_LLM_CONFIG;
}

export function useLlmGeneration(project: Project) {
  const [config, setConfig] = useState<LlmConfig>(loadInitialLlmConfig);
  const [tasks, setTasks] = useState<BlockGenerationTask[]>(() =>
    project ? buildBottomUpBlockTasks(project) : []
  );
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(() => {
    const initial = project ? buildBottomUpBlockTasks(project) : [];
    return initial.length > 0 ? initial[0].id : null;
  });
  const [isGenerating, setIsGenerating] = useState(false);
  const [copied, setCopied] = useState(false);
  const [mainPyCode, setMainPyCode] = useState<string>('');
  const [astError, setAstError] = useState('');
  const [mainPyAst, setMainPyAst] = useState<string | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  const handleConfigChange = (field: keyof LlmConfig, value: string | number) => {
    const updated = { ...config, [field]: value };
    setConfig(updated);
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(LLM_STORAGE_KEY, JSON.stringify(updated));
    }
  };

  const handleStartGeneration = async (onMissingKey: () => void) => {
    if (!config.apiKey && !config.apiUrl.includes('localhost') && !config.apiUrl.includes('127.0.0.1')) {
      alert('Укажите ключ API в настройках для вызова LLM.');
      onMissingKey();
      return;
    }

    if (abortControllerRef.current) return;
    setIsGenerating(true);
    setAstError('');
    setMainPyCode('');
    setMainPyAst(null);
    const controller = new AbortController();
    abortControllerRef.current = controller;

    const updatedTasks: BlockGenerationTask[] = tasks.map((t) => ({
      ...t,
      status: 'pending',
      generatedCode: undefined,
      error: undefined,
      astIssues: undefined,
      verificationStatus: undefined,
      verificationNotes: undefined,
      repairAttempts: undefined,
    }));
    setTasks([...updatedTasks]);

    let ast: ReturnType<typeof createPythonAstChecker> | undefined;
    try {
      const checker = createPythonAstChecker(controller.signal);
      ast = checker;
      await checker.check({ code: '' });
      const chatHistory = initConversationHistory(config, updatedTasks, project.name);

      for (let i = 0; i < updatedTasks.length; i++) {
        if (controller.signal.aborted) break;

        const task = updatedTasks[i];
        setSelectedTaskId(task.id);
        task.status = 'generating';
        setTasks([...updatedTasks]);

        try {
          let astIssues: string[] | undefined;
          const result = await generateAndVerifyFunctionInChat(
            config,
            task,
            i,
            updatedTasks.length,
            chatHistory,
            controller.signal,
            undefined,
            async (code, block) => {
              const check = await checker.check({
                code,
                functionName: block.functionName,
                childFunctionNames: block.isLeaf ? [] : block.childFunctionNames ?? [],
              });
              astIssues = check.issues;
              return check;
            }
          );
          task.status = 'completed';
          task.generatedCode = result.code;
          task.astIssues = astIssues;
          task.verificationStatus = result.verified ? 'verified' : 'warning';
          task.verificationNotes = result.issues;
          task.repairAttempts = result.repairAttempts;
        } catch (err: unknown) {
          if (controller.signal.aborted) {
            task.status = 'pending';
            break;
          }
          task.status = 'error';
          task.error = err instanceof Error ? err.message : 'Ошибка генерации';
          if (err instanceof PythonAstError) {
            setTasks([...updatedTasks]);
            throw err;
          }
        }

        setTasks([...updatedTasks]);
      }

      setTasks([...updatedTasks]);
      const mainPy = assembleMainPy(updatedTasks, project.name);
      setMainPyCode(mainPy);
      if (controller.signal.aborted) return;
      const result = await checker.check({ code: mainPy });
      setMainPyAst(result.passed ? '' : result.issues.join(' · '));
    } catch (error) {
      if (!controller.signal.aborted) {
        setAstError(error instanceof Error ? error.message : String(error));
      }
    } finally {
      ast?.close();
      setIsGenerating(false);
      abortControllerRef.current = null;
    }
  };

  const handleStopGeneration = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
  };

  const handleDownloadMainPy = async () => {
    const content = mainPyCode || assembleMainPy(tasks, project.name);
    await saveFileNativeOrBrowser(
      'main.py',
      new Blob([content], { type: 'text/x-python;charset=utf-8' }),
      [{ name: 'Python Script', extensions: ['py'] }]
    );
  };

  const handleCopyCode = (code: string) => {
    navigator.clipboard.writeText(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const resetConfig = () => {
    setConfig(DEFAULT_LLM_CONFIG);
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(LLM_STORAGE_KEY, JSON.stringify(DEFAULT_LLM_CONFIG));
    }
  };

  return {
    config,
    tasks,
    selectedTaskId,
    setSelectedTaskId,
    isGenerating,
    copied,
    mainPyCode,
    mainPyAst,
    astError,
    handleConfigChange,
    resetConfig,
    handleStartGeneration,
    handleStopGeneration,
    handleDownloadMainPy,
    handleCopyCode,
  };
}
