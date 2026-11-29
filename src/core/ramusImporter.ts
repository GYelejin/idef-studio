import type { Arrow, ArrowEndpoint, Block, Diagram, ICOMRole, Point, Project, Side } from '../types/idef0';
import { CANVAS_HEIGHT, CANVAS_WIDTH, buildOrthogonalRoute, clampLabelToCanvas, generateLeaderPoints, simplifyCollinear } from './geometry';
import { readLegacyRamusGeometry } from './ramusLegacyGeometry';
import type { LegacyRamusSectorGeometry, RamusSectorPoint } from './ramusLegacyGeometry';

export interface RsfImportResult {
  success: boolean;
  project?: Project;
  error?: string;
}

type TableRow = Record<string, string>;
type End = 'source' | 'target';

interface Sector {
  id: string;
  owner?: string;
  stream?: string;
  points: RamusSectorPoint[];
  source?: TableRow;
  target?: TableRow;
  properties?: TableRow;
  attributes?: TableRow;
  legacy?: LegacyRamusSectorGeometry;
}

const ends = ['source', 'target'] as const;
const sheet = { left: 30, top: 40, right: CANVAS_WIDTH - 20, bottom: CANVAS_HEIGHT - 35 };
const defaultFrame = { left: 7, top: 7, right: 793, bottom: 437 };

function decodeXmlEntities(str: string): string {
  const entities = { lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' };
  return str.replace(/&(lt|gt|quot|apos|amp|#\d+|#x[\da-f]+);/gi, (entity, code: string) => {
    if (code in entities) return entities[code as keyof typeof entities];
    const value = code.startsWith('#x') ? Number.parseInt(code.slice(2), 16) : Number(code.slice(1));
    return value >= 0 && value <= 0x10ffff && Number.isInteger(value) ? String.fromCodePoint(value) : entity;
  });
}

/**
 * Lightweight, environment-independent parser for Ramus XML table files.
 */
function parseRamusXmlTable(xml: string): TableRow[] {
  const fields = new Map<string, string>();
  const attribute = (tag: string, key: string) =>
    new RegExp(`\\s${key}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i').exec(tag)?.slice(1).find(value => value !== undefined);
  for (const [tag] of xml.matchAll(/<field\b[^>]*>/gi)) {
    const id = attribute(tag, 'id');
    const name = attribute(tag, 'name');
    if (id && name) fields.set(id, name.toUpperCase());
  }

  const rows: TableRow[] = [];
  for (const [, body] of xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/gi)) {
    const row: TableRow = Object.create(null);
    for (const [tag, value] of body.matchAll(/<f\b[^>]*?(?:\/>|>([\s\S]*?)<\/f>)/gi)) {
      const column = fields.get(attribute(tag.slice(0, tag.indexOf('>')), 'id') ?? '');
      if (column) row[column] = decodeXmlEntities(value?.trim() ?? '');
    }
    rows.push(row);
  }
  return rows;
}

function mapRamusSide(code?: string): Side | undefined {
  switch (code) {
    case '0':
      return 'right';
    case '1':
      return 'bottom';
    case '2':
      return 'left';
    case '3':
      return 'top';
    default:
      return undefined;
  }
}

function roleFromSides(source: ArrowEndpoint, target: ArrowEndpoint): ICOMRole {
  const srcSide = source.side;
  const tgtSide = target.side;
  if (target.type === 'border' || tgtSide === 'right') return 'output';
  if (tgtSide === 'top') return 'control';
  if (tgtSide === 'bottom') return 'mechanism';
  if (tgtSide === 'left') return 'input';
  if (srcSide === 'top') return 'control';
  if (srcSide === 'bottom') return 'mechanism';
  if (srcSide === 'right') return 'output';
  return 'input';
}

function number(value?: string): number | undefined {
  if (!value) return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function id(value?: string): string | undefined {
  return value && value !== '-1' ? value : undefined;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function isVerticalSide(side?: Side): boolean {
  return side === 'top' || side === 'bottom';
}

async function readOptionalTable(zip: import('jszip'), path: string): Promise<TableRow[]> {
  const file = zip.file(path);
  if (!file) return [];
  const xml = await file.async('string');
  return parseRamusXmlTable(xml);
}

function createScale(rectangles: TableRow[], sectors: Sector[]): (point: Point) => Point {
  let maxX = defaultFrame.left + 1;
  let maxY = defaultFrame.top + 1;
  let rightEdge = 0;
  let bottomEdge = 0;
  for (const rect of rectangles) {
    maxX = Math.max(maxX, (number(rect.X) ?? 0) + (number(rect.WIDTH) ?? 80));
    maxY = Math.max(maxY, (number(rect.Y) ?? 0) + (number(rect.HEIGHT) ?? 50));
  }
  for (const sector of sectors) {
    for (const point of sector.points) {
      maxX = Math.max(maxX, point.x);
      maxY = Math.max(maxY, point.y);
    }
    for (const end of ends) {
      const point = end === 'source' ? sector.points[0] : sector.points.at(-1);
      const side = mapRamusSide(sector[end]?.BORDER_TYPE);
      if (point && side === 'right') rightEdge = Math.max(rightEdge, point.x);
      if (point && side === 'bottom') bottomEdge = Math.max(bottomEdge, point.y);
    }
  }
  const right = Math.max(maxX, rightEdge || defaultFrame.right);
  const bottom = Math.max(maxY, bottomEdge || defaultFrame.bottom);
  return ({ x, y }) => ({
    x: Math.round(clamp(sheet.left + (x - defaultFrame.left) * (sheet.right - sheet.left) / (right - defaultFrame.left), sheet.left, sheet.right)),
    y: Math.round(clamp(sheet.top + (y - defaultFrame.top) * (sheet.bottom - sheet.top) / (bottom - defaultFrame.top), sheet.top, sheet.bottom)),
  });
}

function orderRectangles(rectangles: TableRow[], previousOf: Map<string, string>): TableRow[] {
  const remaining = new Map(rectangles.map(rect => [rect.ELEMENT_ID, rect]));
  const next = new Map<string, TableRow>();
  for (const rect of rectangles) {
    const previous = previousOf.get(rect.ELEMENT_ID);
    if (previous && remaining.has(previous)) next.set(previous, rect);
  }
  const sorted: TableRow[] = [];
  for (const rect of [...rectangles].sort((a, b) => (number(a.X) ?? 0) - (number(b.X) ?? 0))) {
    if (remaining.has(previousOf.get(rect.ELEMENT_ID) ?? '')) continue;
    let current: TableRow | undefined = rect;
    while (current && remaining.delete(current.ELEMENT_ID)) {
      sorted.push(current);
      current = next.get(current.ELEMENT_ID);
    }
  }
  return [...sorted, ...remaining.values()];
}

function buildEndpoint(
  row: TableRow | undefined,
  fallback: Point,
  savedPoint: Point | undefined,
  blocks: Map<string, Block>,
): ArrowEndpoint {
  const borderSide = mapRamusSide(row?.BORDER_TYPE);
  if (borderSide) {
    const point = isVerticalSide(borderSide)
      ? { x: fallback.x, y: sheet[borderSide] }
      : { x: sheet[borderSide], y: fallback.y };
    return { type: 'border', side: borderSide, point };
  }

  const block = blocks.get(row?.FUNCTION ?? '');
  const side = mapRamusSide(row?.FUNCTION_TYPE);
  if (block && side) {
    const point = isVerticalSide(side)
      ? { x: clamp(savedPoint?.x ?? Math.round(block.x + block.width / 2), block.x, block.x + block.width),
        y: side === 'top' ? block.y : block.y + block.height }
      : { x: side === 'left' ? block.x : block.x + block.width,
        y: clamp(savedPoint?.y ?? Math.round(block.y + block.height / 2), block.y, block.y + block.height) };
    return { type: 'block', id: block.id, side, point };
  }
  return { type: 'unattached', point: fallback };
}

function insideBorder(border: ArrowEndpoint): Point {
  const { x, y } = border.point;
  switch (border.side) {
    case 'left': return { x: x + 60, y };
    case 'right': return { x: x - 60, y };
    case 'top': return { x, y: y + 60 };
    case 'bottom': return { x, y: y - 60 };
    default: return border.point;
  }
}

function fitRoute(points: Point[], source: ArrowEndpoint, target: ArrowEndpoint, blocks: Block[]): Point[] {
  const same = (a: Point, b: Point) => a.x === b.x && a.y === b.y;
  const horizontal = (side: Side) => !isVerticalSide(side);
  const parallel = source.side && target.side && horizontal(source.side) === horizontal(target.side);
  const diagonal = source.point.x !== target.point.x && source.point.y !== target.point.y;
  const original = points.length < 2 || (points.length === 2 && parallel && diagonal)
    ? buildOrthogonalRoute(source, target, blocks) : points;
  const path = [source.point, ...original.slice(1, -1), target.point];
  const orthogonal: Point[] = [path[0]];
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1];
    const b = path[i];
    if (a.x !== b.x && a.y !== b.y) {
      const horizontalFirst = i === 1 && source.side ? horizontal(source.side)
        : i === path.length - 1 && target.side ? !horizontal(target.side)
          : original[i - 1]?.y === original[i]?.y;
      orthogonal.push(horizontalFirst ? { x: b.x, y: a.y } : { x: a.x, y: b.y });
    }
    orthogonal.push(b);
  }
  const route = simplifyCollinear(orthogonal.filter((point, i) => i === 0 || !same(point, orthogonal[i - 1])));
  if (route.length >= 2) return route;
  const { x, y } = source.point;
  return [source.point, { x: x < sheet.right ? x + 1 : x - 1, y }, target.point];
}

function addJunctions(
  diagram: Diagram,
  entries: { sector: Sector; arrow: Arrow; points: Point[] }[],
): void {
  const spots = new Map<string, { end: End; arrow: Arrow; saved: boolean }[]>();
  for (const { sector, arrow, points } of entries) {
    for (const end of ends) {
      const row = sector[end];
      const crosspoint = id(row?.CROSSPOINT);
      if (!crosspoint || arrow[end].type !== 'unattached' || id(row?.FUNCTION)) continue;
      const members = spots.get(crosspoint) ?? [];
      members.push({ end, arrow, saved: points.length > 0 });
      spots.set(crosspoint, members);
    }
  }
  for (const [crosspoint, members] of spots) {
    const incoming = members.filter(member => member.end === 'target');
    const outgoing = members.filter(member => member.end === 'source');
    if (!incoming.length || !outgoing.length) continue;
    const type = incoming.length > outgoing.length ? 'merge' : 'branch';
    const parent = (type === 'merge' ? outgoing : incoming)[0];
    const stored = members.find(member => member.saved);
    const anchors = members.map(({ arrow, end }) => arrow[end === 'target' ? 'source' : 'target'].point);
    const point = stored ? stored.arrow[stored.end].point : {
      x: Math.round(anchors.reduce((sum, anchor) => sum + anchor.x, 0) / anchors.length),
      y: Math.round(anchors.reduce((sum, anchor) => sum + anchor.y, 0) / anchors.length),
    };
    const junctionId = `junction-${diagram.id}-${crosspoint}`;
    diagram.junctions.push({
      id: junctionId, type, point, parentArrowId: parent.arrow.id,
      childArrowIds: [...new Set(members.filter(member => member.arrow !== parent.arrow).map(member => member.arrow.id))],
    });
    for (const { arrow, end } of members) arrow[end] = { type: 'junction', id: junctionId, point: { ...point } };
  }
}

/**
 * Imports a Ramus (.rsf) ZIP/XML IDEF0 model into an IDEF0 Studio Project.
 */
export async function importProjectFromRsf(
  data: ArrayBuffer | Uint8Array,
  fileName = 'ramus-model.rsf',
): Promise<RsfImportResult> {
  try {
    const JSZip = (await import('jszip')).default;
    const zip = await JSZip.loadAsync(data);
    const [
      attributes, elements, qualifiers, hierarchicals, texts, longs, otherElements,
      rectangles, sectorAttributes, sectorBorders, sectorPoints, sectorProperties, visualData,
    ] = await Promise.all([
      'data/attributes.xml', 'data/elements.xml', 'data/qualifiers.xml', 'data/Core/attribute_hierarchicals.xml',
      'data/Core/attribute_texts.xml', 'data/Core/attribute_longs.xml', 'data/Core/attribute_other_elements.xml',
      'data/IDEF0/attribute_rectangles.xml', 'data/IDEF0/attribute_sectors.xml',
      'data/IDEF0/attribute_sector_borders.xml', 'data/IDEF0/attribute_sector_points.xml',
      'data/IDEF0/attribute_sector_properties.xml', 'data/IDEF0/attribute_visual_datas.xml',
    ].map(path => readOptionalTable(zip, path)));
    const attributeIds = new Map(attributes.map(row => [row.ATTRIBUTE_NAME, row.ATTRIBUTE_ID]));
    const attributeId = (name: string, fallback: string) => attributeIds.get(name) ?? fallback;
    const rectsById = new Map(rectangles
      .filter(row => row.ELEMENT_ID && row.ATTRIBUTE_ID === attributeId('F_BOUNDS', '24'))
      .map(row => [row.ELEMENT_ID, row]));
    if (!rectsById.size) {
      return { success: false, error: 'В файле .rsf не найдены функциональные блоки IDEF0.' };
    }

    const elementsById = new Map(elements.map(row => [row.ELEMENT_ID, row]));
    const nameAttributeByQualifier = new Map(qualifiers.map(row => [row.QUALIFIER_ID, row.ATTRIBUTE_FOR_NAME]));
    const textById = new Map<string, string>();
    const streamNameId = attributeId('F_STREAM_NAME', '39');
    for (const row of texts) {
      const qualifier = elementsById.get(row.ELEMENT_ID)?.QUALIFIER_ID ?? '';
      const nameAttribute = nameAttributeByQualifier.get(qualifier);
      if (row.ELEMENT_ID && row.VALUE && (!textById.has(row.ELEMENT_ID) ||
        row.ATTRIBUTE_ID === streamNameId || row.ATTRIBUTE_ID === nameAttribute)) {
        textById.set(row.ELEMENT_ID, row.VALUE);
      }
    }
    const nameOf = (elementId?: string) => elementId
      ? elementsById.get(elementId)?.ELEMENT_NAME || textById.get(elementId)
      : undefined;

    const parentOf = new Map<string, string>();
    const previousOf = new Map<string, string>();
    const hierarchyId = attributeId('HierarchicalAttribute', '1');
    for (const row of hierarchicals) {
      if (row.ATTRIBUTE_ID !== hierarchyId || !row.ELEMENT_ID) continue;
      if (id(row.PARENT_ELEMENT_ID)) parentOf.set(row.ELEMENT_ID, row.PARENT_ELEMENT_ID);
      if (id(row.PREVIOUS_ELEMENT_ID)) previousOf.set(row.ELEMENT_ID, row.PREVIOUS_ELEMENT_ID);
    }
    const baseQualifierId = attributeId('F_BASE_FUNCTION_QUALIFIER_ID', '44');
    const baseByQualifier = new Map(longs
      .filter(row => row.ATTRIBUTE_ID === baseQualifierId)
      .map(row => [row.VALUE, row.ELEMENT_ID]));
    const rectsByOwner = new Map<string, TableRow[]>();
    for (const rect of rectsById.values()) {
      const qualifier = elementsById.get(rect.ELEMENT_ID)?.QUALIFIER_ID ?? '';
      const parent = parentOf.get(rect.ELEMENT_ID);
      const owner = parent && parent !== '0' ? parent : baseByQualifier.get(qualifier) ?? '0';
      parentOf.set(rect.ELEMENT_ID, owner);
      const group = rectsByOwner.get(owner) ?? [];
      group.push(rect);
      rectsByOwner.set(owner, group);
    }
    const primaryOwner = [...rectsByOwner.keys()].find(owner => !rectsById.has(owner)) ?? rectsByOwner.keys().next().value ?? '0';

    const sectors = new Map<string, Sector>();
    const sectorFor = (sectorId: string) => {
      let sector = sectors.get(sectorId);
      if (!sector) {
        sector = { id: sectorId, points: [] };
        sectors.set(sectorId, sector);
      }
      return sector;
    };
    const ownerId = attributeId('F_FUNCTION_SECTOR', '35');
    const streamId = attributeId('F_SECTOR_STREAM', '36');
    for (const row of otherElements) {
      if (!row.ELEMENT_ID) continue;
      if (row.ATTRIBUTE_ID === ownerId) sectorFor(row.ELEMENT_ID).owner = id(row.OTHER_ELEMENT);
      if (row.ATTRIBUTE_ID === streamId) sectorFor(row.ELEMENT_ID).stream = id(row.OTHER_ELEMENT);
    }
    const sectorAttributeId = attributeId('F_SECTOR_ATTRIBUTE', '40');
    const sectorPropertiesId = attributeId('F_SECTOR_PROPERTIES', '38');
    for (const row of sectorAttributes) {
      if (row.ELEMENT_ID && row.ATTRIBUTE_ID === sectorAttributeId) sectorFor(row.ELEMENT_ID).attributes = row;
    }
    for (const row of sectorProperties) {
      if (row.ELEMENT_ID && row.ATTRIBUTE_ID === sectorPropertiesId) sectorFor(row.ELEMENT_ID).properties = row;
    }

    const startId = attributeId('F_SECTOR_BORDER_START', '41');
    const endId = attributeId('F_SECTOR_BORDER_END', '42');
    const crosspoints = { source: new Set<string>(), target: new Set<string>() };
    for (const row of sectorBorders) {
      if (!row.ELEMENT_ID) continue;
      const end = row.ATTRIBUTE_ID === startId ? 'source' : row.ATTRIBUTE_ID === endId ? 'target' : undefined;
      if (!end) continue;
      sectorFor(row.ELEMENT_ID)[end] = row;
      if (id(row.CROSSPOINT)) crosspoints[end].add(row.CROSSPOINT);
    }

    const sectorPointId = attributeId('F_SECTOR_POINTS', '37');
    for (const row of sectorPoints) {
      if (row.ATTRIBUTE_ID !== sectorPointId || !row.ELEMENT_ID) continue;
      const x = number(row.X_POSITION);
      const y = number(row.Y_POSITION);
      const position = number(row.POSITION);
      if (x !== undefined && y !== undefined && position !== undefined) {
        sectorFor(row.ELEMENT_ID).points.push({ x, y, position });
      }
    }
    const visualDataId = attributeId('F_VISUAL_DATA', '20');
    for (const row of visualData) {
      if (row.ATTRIBUTE_ID !== visualDataId || !row.DATA) continue;
      for (const [sectorId, legacy] of readLegacyRamusGeometry(row.DATA)) {
        const sector = sectorFor(sectorId);
        sector.owner ??= id(row.ELEMENT_ID);
        if (!sector.points.length) {
          sector.points = legacy.points;
          sector.legacy = legacy;
        }
      }
    }

    const sectorsByOwner = new Map<string, Sector[]>();
    for (const sector of sectors.values()) {
      const attached = id(sector.source?.FUNCTION) ?? id(sector.target?.FUNCTION);
      const owner = sector.owner ?? parentOf.get(attached ?? '') ?? primaryOwner;
      const group = sectorsByOwner.get(owner) ?? [];
      group.push(sector);
      sectorsByOwner.set(owner, group);
    }
    const owners = new Set([...rectsByOwner.keys(), ...sectorsByOwner.keys()]);
    const rootOwners = [...owners].filter(owner => !rectsById.has(owner));
    const queue = (rootOwners.length ? rootOwners : [primaryOwner]).map(owner => ({
      owner, code: rectsByOwner.get(owner)?.length === 1 ? 'A-0' : 'A0', parentBlockId: null as string | null,
    }));
    const diagrams: Diagram[] = [];
    const visited = new Set<string>();
    for (const { owner, code, parentBlockId } of queue) {
      if (visited.has(owner)) continue;
      visited.add(owner);
      const rects = orderRectangles(rectsByOwner.get(owner) ?? [], previousOf);
      const ownSectors = sectorsByOwner.get(owner) ?? [];
      for (const sector of ownSectors) sector.points.sort((a, b) => a.position - b.position);
      const scale = createScale(rects, ownSectors);
      const blocks = new Map<string, Block>();
      for (const [index, rect] of rects.entries()) {
        const x = number(rect.X) ?? 80;
        const y = number(rect.Y) ?? 80;
        const upper = scale({ x, y });
        const lower = scale({ x: x + (number(rect.WIDTH) ?? 80), y: y + (number(rect.HEIGHT) ?? 50) });
        const width = Math.max(100, lower.x - upper.x);
        const height = Math.max(60, lower.y - upper.y);
        const nodeNumber = code === 'A-0' ? 0 : index + 1;
        const blockId = `block-rsf-${rect.ELEMENT_ID}`;
        const hasChild = owners.has(rect.ELEMENT_ID) && !visited.has(rect.ELEMENT_ID);
        if (hasChild) {
          queue.push({
            owner: rect.ELEMENT_ID,
            code: code === 'A-0' ? 'A0' : code === 'A0' ? `A${nodeNumber}` : `${code}${nodeNumber}`,
            parentBlockId: blockId,
          });
        }
        blocks.set(rect.ELEMENT_ID, {
          id: blockId, nodeNumber, name: nameOf(rect.ELEMENT_ID) || `Функция ${nodeNumber}`,
          x: Math.min(upper.x, sheet.right - width), y: Math.min(upper.y, sheet.bottom - height),
          width, height, decompDiagramId: hasChild ? `diag-rsf-${rect.ELEMENT_ID}` : null,
        });
      }

      const diagram: Diagram = {
        id: `diag-rsf-${owner}`, code, title: nameOf(owner) || `Диаграмма ${code}`,
        parentBlockId, blocks: [...blocks.values()], arrows: [], junctions: [],
      };
      const entries = ownSectors.map(sector => {
        const points = sector.points.map(scale);
        const start = points[0];
        const end = points.at(-1);
        const position = sector.attributes?.CREATE_STATE === '-1' ? undefined : number(sector.attributes?.CREATE_POS);
        const origin = scale({ x: 360, y: 210 });
        const borderFallback = (row: TableRow | undefined, fallback: Point) => {
          if (position === undefined) return fallback;
          return isVerticalSide(mapRamusSide(row?.BORDER_TYPE))
            ? scale({ x: position, y: 210 }) : scale({ x: 360, y: position });
        };
        const source = buildEndpoint(sector.source, start ?? borderFallback(sector.source, origin), start, blocks);
        const target = buildEndpoint(sector.target, end ?? borderFallback(sector.target, { x: origin.x + 60, y: origin.y }), end, blocks);
        if (!start) {
          if (!sector.target && source.type === 'border') target.point = insideBorder(source);
          if (!sector.source && target.type === 'border') source.point = insideBorder(target);
          // With no boundary coordinate, align a border port with the corresponding block port.
          if (position === undefined || position === 0) {
            if (source.type === 'border' && target.type === 'block') {
              source.point = buildEndpoint(sector.source, target.point, undefined, blocks).point;
            }
            if (target.type === 'border' && source.type === 'block') {
              target.point = buildEndpoint(sector.target, source.point, undefined, blocks).point;
            }
          }
        }

        const arrow: Arrow = {
          id: `flow-rsf-${sector.id}`, label: sector.attributes?.ALTERNATIVE_TEXT || nameOf(sector.stream) || '',
          source, target, role: roleFromSides(source, target), points: [],
          pinned: points.length >= 2,
          showLabel: sector.properties?.SHOW_TEXT === '0' || sector.attributes?.SHOW_TEXT === '0' ||
            (sector.legacy && !sector.legacy.label) ? false : undefined,
        };
        for (const end of ends) {
          const row = sector[end];
          const opposite = crosspoints[end === 'source' ? 'target' : 'source'];
          const endpoint = arrow[end];
          const canTunnel = endpoint.type === 'border' ? parentBlockId !== null
            : endpoint.type === 'block' && rectsByOwner.has(row?.FUNCTION ?? '');
          if (canTunnel && row?.CROSSPOINT && !opposite.has(row.CROSSPOINT) && /^[013]$/.test(row.TUNNEL_SOFT)) {
            if (end === 'source') arrow.tunnelSource = true;
            else arrow.tunnelTarget = true;
          }
        }
        return { sector, arrow, points };
      });

      addJunctions(diagram, entries);
      for (const { sector, arrow, points } of entries) {
        arrow.points = fitRoute(points, arrow.source, arrow.target, diagram.blocks);
        if (arrow.label && arrow.showLabel !== false) {
          const x = number(sector.properties?.TEXT_X);
          const y = number(sector.properties?.TEXT_Y);
          const labelPosition = x !== undefined && y !== undefined ? { x, y } : sector.legacy?.label?.position;
          const middle = arrow.points[Math.floor((arrow.points.length - 1) / 2)];
          const next = arrow.points[Math.floor((arrow.points.length + 1) / 2)];
          arrow.labelPos = clampLabelToCanvas(labelPosition ? scale(labelPosition)
            : { x: Math.round((middle.x + next.x) / 2), y: Math.round((middle.y + next.y) / 2) - 16 }, arrow.label);
          if (sector.properties?.SHOW_TILDA === '1' || sector.legacy?.label?.showLeader) {
            arrow.showLeader = true;
            arrow.leaderPoints = generateLeaderPoints(arrow.labelPos, arrow.points);
          }
        }
        diagram.arrows.push(arrow);
      }
      diagrams.push(diagram);
    }

    const active = diagrams[0];
    const baseName = fileName.replace(/\.rsf$/i, '') || 'Импорт из Ramus';
    return {
      success: true,
      project: {
        id: `proj-rsf-${Date.now()}`, name: active.blocks[0]?.name || baseName,
        description: `Импортировано из Ramus (${fileName})`, diagrams, activeDiagramId: active.id,
      },
    };
  } catch (err: unknown) {
    return {
      success: false,
      error: `Ошибка разбора файла .rsf: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}
