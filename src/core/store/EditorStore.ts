import {
  Project,
  Diagram,
  Block,
  Arrow,
  Point,
  ICOMRole,
  SnapTarget,
} from '../../types/idef0';
import { EditorState, Listener, ToolMode, ProjectSnapshot, COMPACT_WORKSPACE_QUERY, STORAGE_KEY } from './types';
import { createCleanProject, readProjectDraft } from './projectFactory';
import { HistoryOps } from './historyOps';
import { BlockOps } from './blockOps';
import { ArrowOps } from './arrowOps';
import { ArrowEndpointOps } from './arrowEndpointOps';
import { ArrowGeometryOps } from './arrowGeometryOps';
import { JunctionOps } from './junctionOps';
import { DecompositionOps } from './decompositionOps';
import { ProjectOps } from './projectOps';

export class EditorStore {
  private state: EditorState;
  private listeners = new Set<Listener>();

  private draftTimer?: ReturnType<typeof setTimeout>;

  constructor(private readonly persistDraft = false) {
    const draft = readProjectDraft();
    const defaultProject = draft?.project ?? createCleanProject();
    this.state = {
      project: defaultProject,
      activeDiagramId: defaultProject.activeDiagramId,
      selectedObjectId: null,
      selectedObjectType: null,
      activeTool: 'select',
      zoom: 1,
      pan: { x: 0, y: 0 },
      leftPanelOpen: true,
      rightPanelOpen: true,
      bottomPanelOpen: true,
      gridVisible: true,
      history: [],
      redoStack: [],
      autosaveStatus: draft ? 'saved' : 'unsaved',
      hasUnsavedChanges: draft?.hasUnsavedChanges ?? false,
      snapshots: [],
    };
  }

  public getState(): EditorState {
    return this.state;
  }

  public subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  public notify(): void {
    this.listeners.forEach((listener) => listener(this.state));
  }

  private notifyProjectChange(hasUnsavedChanges = true): void {
    this.state.hasUnsavedChanges = hasUnsavedChanges;
    this.scheduleDraft();
    this.notify();
  }

  private scheduleDraft(): void {
    if (!this.persistDraft) return;
    clearTimeout(this.draftTimer);
    this.state.autosaveStatus = 'saving';
    this.draftTimer = setTimeout(() => this.flushDraft(), 300);
  }

  public flushDraft(force = false): boolean {
    if (!force && this.state.autosaveStatus !== 'saving' && this.state.autosaveStatus !== 'error') {
      return this.state.autosaveStatus === 'saved';
    }
    clearTimeout(this.draftTimer);
    const { project, activeDiagramId, hasUnsavedChanges } = this.state;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        project: { ...project, activeDiagramId },
        hasUnsavedChanges,
      }));
      this.state.autosaveStatus = 'saved';
    } catch {
      this.state.autosaveStatus = 'error';
    }
    this.notify();
    return this.state.autosaveStatus === 'saved';
  }

  public markProjectSaved(): void {
    this.notifyProjectChange(false);
  }

  public pushHistory(): void {
    HistoryOps.pushHistory(this.state);
  }

  public getActiveDiagram(): Diagram | undefined {
    return this.state.project.diagrams.find((d) => d.id === this.state.activeDiagramId);
  }

  // --- Viewport & Tool UI State ---
  public setTool(tool: ToolMode): void {
    this.state.activeTool = tool;
    this.notify();
  }

  public selectObject(id: string | null, type: 'block' | 'arrow' | 'junction' | null): void {
    this.state.selectedObjectId = id;
    this.state.selectedObjectType = type;
    this.notify();
  }

  public setZoom(zoom: number): void {
    this.state.zoom = zoom;
    this.notify();
  }

  public setPan(pan: Point): void {
    this.state.pan = pan;
    this.notify();
  }

  public toggleLeftPanel(): void {
    this.state.leftPanelOpen = !this.state.leftPanelOpen;
    if (this.state.leftPanelOpen && globalThis.matchMedia?.(COMPACT_WORKSPACE_QUERY).matches) {
      this.state.rightPanelOpen = false;
    }
    this.notify();
  }

  public toggleRightPanel(): void {
    this.state.rightPanelOpen = !this.state.rightPanelOpen;
    if (this.state.rightPanelOpen && globalThis.matchMedia?.(COMPACT_WORKSPACE_QUERY).matches) {
      this.state.leftPanelOpen = false;
    }
    this.notify();
  }

  public toggleGrid(): void {
    this.state.gridVisible = !this.state.gridVisible;
    this.notify();
  }

  // --- Block Operations ---
  public createBlock(x: number, y: number, name = 'Новая функция'): Block | null {
    const block = BlockOps.createBlock(this.state, x, y, name);
    this.notifyProjectChange();
    return block;
  }

  public updateBlock(id: string, updates: Partial<Block>, saveHistory = true): void {
    BlockOps.updateBlock(this.state, id, updates, saveHistory);
    this.notifyProjectChange();
  }

  public commitBlockMove(_id: string): void {
    this.pushHistory();
  }

  public resizeBlock(id: string, bounds: { x: number; y: number; width: number; height: number }, saveHistory = true): void {
    BlockOps.resizeBlock(this.state, id, bounds, saveHistory);
    this.notifyProjectChange();
  }

  public commitBlockResize(_id: string): void {
    this.pushHistory();
  }

  public deleteBlock(id: string): void {
    BlockOps.deleteBlock(this.state, id);
    this.notifyProjectChange();
  }

  // --- Arrow Operations ---
  public createArrow(arrowData: Omit<Arrow, 'id'> & { id?: string }): Arrow | null {
    const arrow = ArrowOps.createArrow(this.state, arrowData);
    this.notifyProjectChange();
    return arrow;
  }

  public setArrowRole(arrowId: string, newRole: ICOMRole, saveHistory = true): boolean {
    const res = ArrowOps.setArrowRole(this.state, arrowId, newRole, saveHistory);
    this.notifyProjectChange();
    return res;
  }

  public updateArrow(id: string, updates: Partial<Arrow>, saveHistory = true): void {
    ArrowOps.updateArrow(this.state, id, updates, saveHistory);
    this.notifyProjectChange();
  }

  public toggleLeader(arrowId: string): void {
    ArrowOps.toggleLeader(this.state, arrowId);
    this.notifyProjectChange();
  }

  public deleteArrow(id: string): void {
    ArrowOps.deleteArrow(this.state, id);
    this.notifyProjectChange();
  }

  public recomputeArrowRoute(arrow: Arrow, diag?: Diagram): void {
    ArrowOps.recomputeArrowRoute(this.state, arrow, diag);
  }

  public setArrowPinned(arrowId: string, pinned: boolean): void {
    ArrowOps.setArrowPinned(this.state, arrowId, pinned);
    this.notifyProjectChange();
  }

  public setArrowPathMode(arrowId: string, mode: 'auto' | 'pinned'): void {
    ArrowOps.setArrowPathMode(this.state, arrowId, mode);
    this.notifyProjectChange();
  }

  public resetArrowRoute(arrowId: string): void {
    ArrowOps.resetArrowRoute(this.state, arrowId);
    this.notifyProjectChange();
  }

  public toggleArrowTunnel(arrowId: string, end: 'source' | 'target'): void {
    ArrowOps.toggleArrowTunnel(this.state, arrowId, end);
    this.notifyProjectChange();
  }

  // --- Arrow Endpoints & Geometry ---
  public reconnectArrowEndpoint(
    arrowId: string,
    endType: 'source' | 'target',
    snapTarget: SnapTarget | null,
    pointerPos: Point
  ): boolean {
    const res = ArrowEndpointOps.reconnectArrowEndpoint(this.state, arrowId, endType, snapTarget, pointerPos);
    this.notifyProjectChange();
    return res;
  }

  public setArrowEndpointKey(
    arrowId: string,
    endType: 'source' | 'target',
    optionKey: string
  ): boolean {
    const res = ArrowEndpointOps.setArrowEndpointKey(this.state, arrowId, endType, optionKey);
    this.notifyProjectChange();
    return res;
  }

  public shiftArrowSegment(
    arrowId: string,
    segmentIndex: number,
    newCoord: number,
    saveHistory = true,
    initialPoints?: Point[]
  ): void {
    ArrowGeometryOps.shiftArrowSegment(this.state, arrowId, segmentIndex, newCoord, saveHistory, initialPoints);
    this.notifyProjectChange();
  }

  public removeArrowPoint(arrowId: string, pointIndex: number): void {
    ArrowGeometryOps.removeArrowPoint(this.state, arrowId, pointIndex);
    this.notifyProjectChange();
  }

  public removeArrowSegment(arrowId: string, segmentIndex: number): void {
    ArrowGeometryOps.removeArrowSegment(this.state, arrowId, segmentIndex);
    this.notifyProjectChange();
  }

  public straightenArrow(arrowId: string): void {
    ArrowGeometryOps.straightenArrow(this.state, arrowId);
    this.notifyProjectChange();
  }

  public updateArrowPointCoord(arrowId: string, pointIndex: number, coord: 'x' | 'y', value: number): void {
    ArrowGeometryOps.updateArrowPointCoord(this.state, arrowId, pointIndex, coord, value);
    this.notifyProjectChange();
  }

  // --- Junction Operations ---
  public createJunction(type: 'branch' | 'merge', point: Point, parentArrowId?: string): { id: string; type: 'branch' | 'merge'; point: Point; parentArrowId: string; childArrowIds: string[] } {
    const diag = this.getActiveDiagram();
    const junc = JunctionOps.createJunction(diag, type, point, parentArrowId ?? '');
    this.notifyProjectChange();
    return junc;
  }

  public moveJunction(juncId: string, targetPt: Point, saveHistory = true): void {
    JunctionOps.moveJunction(this.state, juncId, targetPt, saveHistory);
    this.notifyProjectChange();
  }

  // --- Decomposition Operations ---
  public decomposeBlock(blockId: string): string {
    const newId = DecompositionOps.decomposeBlock(this.state, blockId);
    this.notifyProjectChange();
    return newId;
  }

  public removeDecomposition(blockId: string): void {
    if (DecompositionOps.removeDecomposition(this.state, blockId)) this.notifyProjectChange();
  }

  public createDiagram(code: string, title: string, parentBlockId: string | null = null): Diagram {
    const diag = DecompositionOps.createDiagram(this.state, code, title, parentBlockId);
    this.notifyProjectChange();
    return diag;
  }

  public switchDiagram(diagramId: string): void {
    DecompositionOps.switchDiagram(this.state, diagramId);
    this.scheduleDraft();
    this.notify();
  }

  // --- Project Operations ---
  public resetProject(): void {
    ProjectOps.resetProject(this.state);
    this.notifyProjectChange(false);
  }

  public loadExample(): void {
    ProjectOps.loadExample(this.state);
    this.notifyProjectChange(false);
  }

  public importProject(projOrJson: Project | string): boolean {
    const res = ProjectOps.importProject(this.state, projOrJson);
    if (res) this.notifyProjectChange(false);
    return res;
  }

  public updateProjectMeta(name: string, description: string): void {
    ProjectOps.updateProjectMeta(this.state, name, description);
    this.notifyProjectChange();
  }

  public autoLayoutCurrentDiagram(): void {
    ProjectOps.autoLayoutCurrentDiagram(this.state);
    this.notifyProjectChange();
  }

  // --- History & Snapshots ---
  public saveProjectSnapshot(name: string): ProjectSnapshot {
    const snap = HistoryOps.saveProjectSnapshot(this.state, name);
    this.notifyProjectChange();
    return snap;
  }

  public restoreSnapshot(snapshotId: string): boolean {
    const res = HistoryOps.restoreSnapshot(this.state, snapshotId);
    if (res) this.notifyProjectChange();
    return res;
  }

  public deleteSnapshot(snapshotId: string): void {
    HistoryOps.deleteSnapshot(this.state, snapshotId);
    this.notifyProjectChange();
  }

  public undo(): void {
    const res = HistoryOps.undo(this.state);
    if (res) this.notifyProjectChange();
  }

  public redo(): void {
    const res = HistoryOps.redo(this.state);
    if (res) this.notifyProjectChange();
  }
}

export const store = new EditorStore(typeof window !== 'undefined');
