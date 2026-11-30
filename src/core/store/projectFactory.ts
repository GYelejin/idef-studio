import { Project } from '../../types/idef0';
import { importProjectFromJson } from '../exporter';
import { repairArrowBlockPorts } from '../geometry/blockPortRoutes';
import { synchronizeJunctions } from '../geometry';
import { STORAGE_KEY } from './types';

export function createCleanProject(): Project {
  return {
    id: `proj-${Date.now()}`,
    name: 'Закупочная деятельность предприятия',
    description: 'Функциональная модель IDEF0',
    diagrams: [
      {
        id: 'diag-a0',
        code: 'A0',
        title: 'Контекстная диаграмма: Закупочная деятельность предприятия',
        parentBlockId: null,
        blocks: [
          {
            id: 'block-a0',
            nodeNumber: 0,
            name: 'Закупочная деятельность предприятия',
            x: 650,
            y: 350,
            width: 300,
            height: 180,
            decompDiagramId: null,
          }
        ],
        arrows: [],
        junctions: [],
      }
    ],
    activeDiagramId: 'diag-a0',
  };
}

export function repairProjectBlockPorts(project: Project): void {
  for (const diagram of project.diagrams) {
    if (!Array.isArray(diagram.blocks) || !Array.isArray(diagram.arrows)) continue;
    // Synchronize junctions only when a route moved.
    const repaired = diagram.arrows.map(arrow => repairArrowBlockPorts(arrow, diagram.blocks));
    if (repaired.includes(true)) synchronizeJunctions(diagram);
  }
}

export function readProjectDraft(): { project: Project; hasUnsavedChanges: boolean } | undefined {
  try {
    const saved = globalThis.localStorage?.getItem(STORAGE_KEY);
    if (!saved) return;
    const draft = JSON.parse(saved);
    const { project } = importProjectFromJson(draft?.project ? JSON.stringify(draft.project) : saved);
    if (project) {
      repairProjectBlockPorts(project);
      return { project, hasUnsavedChanges: draft?.hasUnsavedChanges === true };
    }
  } catch {
    // Storage may be unavailable, or the draft may be corrupted.
  }
}

export function createInitialProject(): Project {
  return readProjectDraft()?.project ?? createCleanProject();
}
