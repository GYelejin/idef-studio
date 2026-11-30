import type { Arrow, ArrowEndpoint, Block, Point, Side } from '../../types/idef0';
import { generateLeaderPoints, isOrthogonal, simplifyCollinear } from './math';

const clearance = 12;
const outward: Record<Side, Point> = {
  right: { x: 1, y: 0 }, left: { x: -1, y: 0 },
  top: { x: 0, y: -1 }, bottom: { x: 0, y: 1 },
};
const incomingRole = { left: 'input', top: 'control', bottom: 'mechanism' } as const;

const samePoint = (a: Point, b: Point) => Math.abs(a.x - b.x) < 0.001 && Math.abs(a.y - b.y) < 0.001;
const clamp = (value: number, edge: number, length: number) => Math.min(edge + length, Math.max(edge, value));

function portPoint(point: Point, side: Side, block: Block): Point {
  if (side === 'left' || side === 'right') {
    return { x: side === 'left' ? block.x : block.x + block.width, y: clamp(point.y, block.y, block.height) };
  }
  return { x: clamp(point.x, block.x, block.width), y: side === 'top' ? block.y : block.y + block.height };
}

function leavesSide(port: Point, next: Point | undefined, side: Side): boolean {
  if (!next) return false;
  const direction = outward[side];
  const dx = next.x - port.x;
  const dy = next.y - port.y;
  return Math.abs(dx * direction.y - dy * direction.x) < 0.001
    && dx * direction.x + dy * direction.y > 0.001;
}

function gate(endpoint: ArrowEndpoint, block: Block | undefined, distance: number): Point {
  const direction = block && endpoint.side ? outward[endpoint.side] : { x: 0, y: 0 };
  return { x: endpoint.point.x + direction.x * distance, y: endpoint.point.y + direction.y * distance };
}

function crossesBlock(start: Point, end: Point, block: Block): boolean {
  // Axis-aligned segments can touch an edge, but cannot pass through the interior.
  if (start.x === end.x) {
    return start.x > block.x && start.x < block.x + block.width
      && Math.max(start.y, end.y) > block.y && Math.min(start.y, end.y) < block.y + block.height;
  }
  if (start.y === end.y) {
    return start.y > block.y && start.y < block.y + block.height
      && Math.max(start.x, end.x) > block.x && Math.min(start.x, end.x) < block.x + block.width;
  }
  return false;
}

function routeBetweenGates(start: Point, end: Point, blocks: Block[]): Point[] | undefined {
  const xs = [...new Set([start.x, end.x, ...blocks.flatMap(b => [b.x - clearance, b.x + b.width + clearance])])].sort((a, b) => a - b);
  const ys = [...new Set([start.y, end.y, ...blocks.flatMap(b => [b.y - clearance, b.y + b.height + clearance])])].sort((a, b) => a - b);
  const first = ys.indexOf(start.y) * xs.length + xs.indexOf(start.x);
  const last = ys.indexOf(end.y) * xs.length + xs.indexOf(end.x);
  const previous = new Map([[first, -1]]);
  const queue = [first];
  const toPoint = (key: number): Point => ({ x: xs[key % xs.length], y: ys[Math.floor(key / xs.length)] });

  // A rectilinear path can turn at a port coordinate or an obstacle's outside edge.
  for (const key of queue) {
    if (key === last) {
      const route: Point[] = [];
      for (let index = last; index !== -1; index = previous.get(index) ?? -1) route.push(toPoint(index));
      return route.reverse();
    }
    const x = key % xs.length;
    const y = Math.floor(key / xs.length);
    const point = toPoint(key);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nextX = x + dx;
      const nextY = y + dy;
      if (nextX < 0 || nextX >= xs.length || nextY < 0 || nextY >= ys.length) continue;
      const nextKey = nextY * xs.length + nextX;
      const nextPoint = { x: xs[nextX], y: ys[nextY] };
      if (previous.has(nextKey) || blocks.some(block => crossesBlock(point, nextPoint, block))) continue;
      previous.set(nextKey, key);
      queue.push(nextKey);
    }
  }
}

/** Returns a preview only when a route can reach both ends without crossing a block. */
export function buildBlockPortPreview(source: ArrowEndpoint, target: ArrowEndpoint, blocks: Block[]): Point[] | undefined {
  const sourceBlock = source.type === 'block' ? blocks.find(block => block.id === source.id) : undefined;
  const targetBlock = target.type === 'block' ? blocks.find(block => block.id === target.id) : undefined;
  const start = gate(source, sourceBlock, clearance);
  const end = gate(target, targetBlock, clearance);
  if (blocks.some(block => crossesBlock(source.point, start, block) || crossesBlock(end, target.point, block))) return;

  const middle = routeBetweenGates(start, end, blocks);
  if (!middle) return;
  const points = simplifyCollinear([source.point, ...middle, target.point]
    .filter((point, index, all) => index === 0 || !samePoint(point, all[index - 1])));
  // Reject backtracking where the grid route joins a port stub.
  if (points.some((point, i) => i >= 2 && (
    (point.x === points[i - 1].x && point.x === points[i - 2].x)
    || (point.y === points[i - 1].y && point.y === points[i - 2].y)
  ))) return;
  return points;
}

/** Repairs a route only when a block port is on the wrong face or the path approaches from inside a block. */
export function repairArrowBlockPorts(arrow: Arrow, blocks: Block[]): boolean {
  const sourceBlock = arrow.source.type === 'block' ? blocks.find(block => block.id === arrow.source.id) : undefined;
  const targetBlock = arrow.target.type === 'block' ? blocks.find(block => block.id === arrow.target.id) : undefined;
  if (!sourceBlock && !targetBlock) return false;

  let changed = false;
  if (sourceBlock) {
    const point = portPoint(arrow.source.point, 'right', sourceBlock);
    changed ||= arrow.source.side !== 'right' || !samePoint(point, arrow.source.point);
    arrow.source.side = 'right';
    if (!samePoint(point, arrow.source.point)) arrow.source.point = point;
  }
  if (targetBlock) {
    const side = arrow.target.side;
    const incomingSide = side === 'left' || side === 'top' || side === 'bottom'
      ? side : arrow.role === 'control' ? 'top' : arrow.role === 'mechanism' ? 'bottom' : 'left';
    const point = portPoint(arrow.target.point, incomingSide, targetBlock);
    changed ||= side !== incomingSide || !samePoint(point, arrow.target.point);
    arrow.target.side = incomingSide;
    if (!samePoint(point, arrow.target.point)) arrow.target.point = point;
    arrow.role = incomingRole[incomingSide];
  }

  const points = arrow.points;
  const attached = [...new Set([sourceBlock, targetBlock].filter((block): block is Block => Boolean(block)))];
  if (!changed && points.length >= 2
    && samePoint(points[0], arrow.source.point) && samePoint(points[points.length - 1], arrow.target.point)
    && (!sourceBlock || leavesSide(arrow.source.point, points.find(point => !samePoint(point, arrow.source.point)), 'right'))
    && (!targetBlock || (arrow.target.side && leavesSide(arrow.target.point,
      [...points].reverse().find(point => !samePoint(point, arrow.target.point)), arrow.target.side)))
    && points.every((point, i) => i === 0 || (isOrthogonal(points[i - 1], point)
      && !attached.some(block => crossesBlock(points[i - 1], point, block))))) return false;

  const start = gate(arrow.source, sourceBlock, clearance);
  const end = gate(arrow.target, targetBlock, clearance);
  const closeStart = gate(arrow.source, sourceBlock, 1);
  const closeEnd = gate(arrow.target, targetBlock, 1);
  const routeWithStubs = (from: Point, to: Point, obstacles: Block[]) =>
    obstacles.some(block => crossesBlock(arrow.source.point, from, block)
      || crossesBlock(to, arrow.target.point, block)) ? undefined : routeBetweenGates(from, to, obstacles);
  const middle = routeWithStubs(start, end, blocks)
    ?? routeWithStubs(closeStart, closeEnd, blocks)
    ?? routeWithStubs(closeStart, closeEnd, attached)
    ?? [closeStart, { x: closeEnd.x, y: closeStart.y }, closeEnd];
  const route = [arrow.source.point, ...middle, arrow.target.point]
    .filter((point, index, all) => index === 0 || !samePoint(point, all[index - 1]));
  arrow.points = route.length > 1 ? simplifyCollinear(route).map(point => ({ ...point })) : route;
  if (arrow.showLeader && arrow.labelPos) arrow.leaderPoints = generateLeaderPoints(arrow.labelPos, arrow.points);
  return true;
}
