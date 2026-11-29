import { Arrow, Block, Junction, Point, Side } from "../../../types/idef0";
import { generateLeaderPoints, isOrthogonal } from "../math";

/**
 * Adjusts connected arrows when a functional block is resized via corner dragging or inspector dimensions.
 */
export function adjustArrowOnBlockResize(
  arrow: Arrow,
  block: Block,
  oldBounds: { x: number; y: number; width: number; height: number },
  newBounds: { x: number; y: number; width: number; height: number },
  _junctions: Junction[] = [],
  _allBlocks: Block[] = []
): void {
  const isSource = arrow.source.type === 'block' && arrow.source.id === block.id;
  const isTarget = arrow.target.type === 'block' && arrow.target.id === block.id;
  if (!isSource && !isTarget) return;

  const pts = arrow.points;
  const n = pts.length;
  if (n < 2) return;

  // 1. Adjust Source Endpoint
  if (isSource) {
    if (arrow.source.side === 'right') {
      arrow.source.point.x = newBounds.x + newBounds.width;
      if (oldBounds.height > 0) {
        const ratioY = (arrow.source.point.y - oldBounds.y) / oldBounds.height;
        arrow.source.point.y = Math.round(newBounds.y + ratioY * newBounds.height);
      }
    } else if (arrow.source.side === 'left') {
      arrow.source.point.x = newBounds.x;
      if (oldBounds.height > 0) {
        const ratioY = (arrow.source.point.y - oldBounds.y) / oldBounds.height;
        arrow.source.point.y = Math.round(newBounds.y + ratioY * newBounds.height);
      }
    } else if (arrow.source.side === 'top') {
      arrow.source.point.y = newBounds.y;
      if (oldBounds.width > 0) {
        const ratioX = (arrow.source.point.x - oldBounds.x) / oldBounds.width;
        arrow.source.point.x = Math.round(newBounds.x + ratioX * newBounds.width);
      }
    } else if (arrow.source.side === 'bottom') {
      arrow.source.point.y = newBounds.y + newBounds.height;
      if (oldBounds.width > 0) {
        const ratioX = (arrow.source.point.x - oldBounds.x) / oldBounds.width;
        arrow.source.point.x = Math.round(newBounds.x + ratioX * newBounds.width);
      }
    }
    pts[0].x = arrow.source.point.x;
    pts[0].y = arrow.source.point.y;
  }

  // 2. Adjust Target Endpoint
  if (isTarget) {
    if (arrow.target.side === 'left') {
      arrow.target.point.x = newBounds.x;
      if (oldBounds.height > 0) {
        const ratioY = (arrow.target.point.y - oldBounds.y) / oldBounds.height;
        arrow.target.point.y = Math.round(newBounds.y + ratioY * newBounds.height);
      }
    } else if (arrow.target.side === 'right') {
      arrow.target.point.x = newBounds.x + newBounds.width;
      if (oldBounds.height > 0) {
        const ratioY = (arrow.target.point.y - oldBounds.y) / oldBounds.height;
        arrow.target.point.y = Math.round(newBounds.y + ratioY * newBounds.height);
      }
    } else if (arrow.target.side === 'top') {
      arrow.target.point.y = newBounds.y;
      if (oldBounds.width > 0) {
        const ratioX = (arrow.target.point.x - oldBounds.x) / oldBounds.width;
        arrow.target.point.x = Math.round(newBounds.x + ratioX * newBounds.width);
      }
    } else if (arrow.target.side === 'bottom') {
      arrow.target.point.y = newBounds.y + newBounds.height;
      if (oldBounds.width > 0) {
        const ratioX = (arrow.target.point.x - oldBounds.x) / oldBounds.width;
        arrow.target.point.x = Math.round(newBounds.x + ratioX * newBounds.width);
      }
    }
    pts[n - 1].x = arrow.target.point.x;
    pts[n - 1].y = arrow.target.point.y;
  }

  // 3. Maintain Orthogonality across intermediate points
  if (n === 2) {
    if (arrow.source.side === 'left' || arrow.source.side === 'right' || arrow.target.side === 'left' || arrow.target.side === 'right') {
      if (arrow.source.type === 'border' && isTarget) {
        arrow.source.point.y = arrow.target.point.y;
        pts[0].y = arrow.target.point.y;
      } else if (isSource && arrow.target.type === 'border') {
        arrow.target.point.y = arrow.source.point.y;
        pts[1].y = arrow.source.point.y;
      }
    }
    if (arrow.source.side === 'top' || arrow.source.side === 'bottom' || arrow.target.side === 'top' || arrow.target.side === 'bottom') {
      if (arrow.source.type === 'border' && isTarget) {
        arrow.source.point.x = arrow.target.point.x;
        pts[0].x = arrow.target.point.x;
      } else if (isSource && arrow.target.type === 'border') {
        arrow.target.point.x = arrow.source.point.x;
        pts[1].x = arrow.source.point.x;
      }
    }
  } else {
    if (isSource) alignEnd(pts, arrow.source.side, 0, 1);
    if (isTarget) alignEnd(pts, arrow.target.side, n - 1, -1);
  }

  // A straight segment between two blocks may need new bends after a port moves.
  // Keep the existing waypoints and repair only segments that became diagonal.
  if (pts.some((point, index) => index > 0 && !isOrthogonal(pts[index - 1], point))) {
    arrow.points = repairDiagonalSegments(pts, arrow.source.side, arrow.target.side, isSource, isTarget);
  }

  // Synchronize lightning leader if enabled
  if (arrow.showLeader && arrow.labelPos) {
    arrow.leaderPoints = generateLeaderPoints(arrow.labelPos, arrow.points);
  }
}

function isVertical(side: Side | undefined): boolean {
  return side === 'top' || side === 'bottom';
}

function alignEnd(points: Point[], side: Side | undefined, end: number, step: 1 | -1): void {
  const port = points[end];
  const neighbor = points[end + step];
  const along = isVertical(side) ? 'y' : 'x';
  const across = along === 'x' ? 'y' : 'x';
  neighbor[across] = port[across];

  // If the enlarged block has overtaken the corner, move the first perpendicular
  // segment as a unit so the arrow still leaves the correct side of the block.
  if (!side) return;
  const direction = side === 'left' || side === 'top' ? -1 : 1;
  const previous = neighbor[along];
  if ((previous - port[along]) * direction >= 0) return;

  const limit = step === 1 ? points.length - 1 : 0;
  for (let index = end + step; index !== limit && points[index][along] === previous; index += step) {
    points[index][along] = port[along] + direction * 8;
  }
}

function repairDiagonalSegments(
  points: Point[],
  sourceSide: Side | undefined,
  targetSide: Side | undefined,
  movedSource: boolean,
  movedTarget: boolean
): Point[] {
  const repaired: Point[] = [points[0]];
  for (let index = 1; index < points.length; index++) {
    const previous = points[index - 1];
    const point = points[index];
    if (!isOrthogonal(previous, point)) {
      const sourceVertical = isVertical(sourceSide);
      const targetVertical = isVertical(targetSide);
      if (points.length === 2 && sourceSide && targetSide && sourceVertical === targetVertical) {
        if (sourceVertical) {
          const y = (previous.y + point.y) / 2;
          repaired.push({ x: previous.x, y }, { x: point.x, y });
        } else {
          const x = (previous.x + point.x) / 2;
          repaired.push({ x, y: previous.y }, { x, y: point.y });
        }
      } else {
        const horizontalFirst = (index === 1 && movedSource) ? !sourceVertical
          : (index === points.length - 1 && movedTarget) ? targetVertical
          : points[index + 1]?.x === point.x;
        repaired.push(horizontalFirst ? { x: point.x, y: previous.y } : { x: previous.x, y: point.y });
      }
    }
    repaired.push(point);
  }
  return repaired;
}
