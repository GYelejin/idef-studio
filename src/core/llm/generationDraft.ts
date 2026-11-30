import type { ArrowEndpoint, Project } from '../../types/idef0';
import type { BlockGenerationTask } from './types';

interface GenerationDraft {
  fingerprint: string;
  tasks: BlockGenerationTask[];
  mainPyCode: string;
  mainPyAst: string | null;
}

const draftKey = (projectId: string) => `idef0_llm_generation_v1:${projectId}`;

export function generationFingerprint(project: Project): string {
  const endpoint = ({ type, id, side, role }: ArrowEndpoint) => [type, id, side, role];
  return JSON.stringify([
    project.name,
    project.diagrams.map(diagram => [
      diagram.id, diagram.code, diagram.parentBlockId,
      diagram.blocks.map(block => [block.id, block.nodeNumber, block.name.trim(), block.decompDiagramId]),
      diagram.arrows.map(arrow => [
        arrow.id, arrow.role, arrow.label.replace(/\s+/g, ' ').trim(),
        endpoint(arrow.source), endpoint(arrow.target),
      ]),
    ]),
  ]);
}

export function readGenerationDraft(projectId: string): GenerationDraft | null {
  try {
    const saved = localStorage.getItem(draftKey(projectId));
    if (!saved) return null;
    const draft = JSON.parse(saved) as GenerationDraft;
    if (typeof draft.fingerprint !== 'string' || !Array.isArray(draft.tasks)
      || typeof draft.mainPyCode !== 'string'
      || (draft.mainPyAst !== null && typeof draft.mainPyAst !== 'string')
      || !draft.tasks.every(task => task && typeof task.id === 'string' && typeof task.functionName === 'string'
        && typeof task.name === 'string' && typeof task.code === 'string' && task.icom)) return null;
    return draft;
  } catch {
    return null;
  }
}

export function saveGenerationDraft(projectId: string, draft: GenerationDraft): boolean {
  try {
    localStorage.setItem(draftKey(projectId), JSON.stringify(draft));
    return true;
  } catch {
    return false;
  }
}
