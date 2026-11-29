import type { Point } from '../types/idef0';

export interface RamusSectorPoint extends Point {
  position: number;
}

export interface LegacyRamusSectorGeometry {
  points: RamusSectorPoint[];
  label?: { position?: Point; showLeader: boolean };
}

// Version 1 stores sector paths per diagram in F_VISUAL_DATA. Later versions
// store the paths in the sector points table.
export function readLegacyRamusGeometry(data: string): Map<string, LegacyRamusSectorGeometry> {
  const geometries = new Map<string, LegacyRamusSectorGeometry>();
  if (data.length % 2 !== 0 || !/^[0-9a-f]+$/i.test(data)) return geometries;

  // Ramus encodes signed bytes as two hex digits after adding 128.
  const bytes = new Uint8Array(data.length / 2);
  for (let index = 0; index < bytes.length; index += 1) {
    bytes[index] = Number.parseInt(data.slice(index * 2, index * 2 + 2), 16) ^ 0x80;
  }

  const view = new DataView(bytes.buffer);
  const ordinates: number[] = [];
  let offset = 0;

  const readInt = () => {
    const value = view.getInt32(offset, true);
    offset += 4;
    return value;
  };
  const readDouble = () => {
    const value = view.getFloat64(offset, true);
    offset += 8;
    return value;
  };
  const readBoolean = () => view.getUint8(offset++) !== 0;
  const skip = (length: number) => {
    if (length < 0 || offset + length > view.byteLength) throw new RangeError();
    offset += length;
  };
  const skipString = () => {
    const length = readInt();
    if (length !== -1) skip(length);
  };
  const readId = () => {
    const kind = readInt();
    if (kind < 0) return '-1';
    if (kind === 0) return String(readInt());
    if (kind !== 1) throw new RangeError();
    const id = view.getBigInt64(offset, true);
    offset += 8;
    return String(id);
  };
  const readOrdinate = () => {
    if (!readBoolean()) {
      const value = ordinates[readInt()];
      if (value === undefined) throw new RangeError();
      return value;
    }
    readInt(); // Axis type
    const value = readDouble();
    if (!Number.isFinite(value)) throw new RangeError();
    ordinates.push(value);
    return value;
  };
  const readCount = (minimumBytes: number) => {
    const count = readInt();
    if (count < 0 || count > (view.byteLength - offset) / minimumBytes) throw new RangeError();
    return count;
  };

  try {
    if (readInt() !== 1) return geometries;
    const sectorCount = readCount(18);
    for (let sector = 0; sector < sectorCount; sector += 1) {
      skipString(); // Obsolete sector name
      skipString(); // Obsolete alternate name
      const hasLeader = readBoolean();
      const pointCount = readCount(22);
      const points: RamusSectorPoint[] = [];
      for (let position = 0; position < pointCount; position += 1) {
        const x = readOrdinate();
        const y = readOrdinate();
        skip(8); // Point type and obsolete border side
        if (readId() !== '-1') skip(4); // Obsolete function side
        points.push({ position, x, y });
      }
      const id = readId();
      const geometry: LegacyRamusSectorGeometry = { points };
      if (!readBoolean()) {
        const x = readDouble();
        const y = readDouble();
        skip(17); // Label width, height, and transparency
        if (hasLeader) skip(8);
        geometry.label = { showLeader: hasLeader };
        if (Number.isFinite(x) && Number.isFinite(y)) geometry.label.position = { x, y };
      }
      if (id !== '-1') geometries.set(id, geometry);
    }
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    // Keep complete records when the visual data ends prematurely.
  }

  return geometries;
}
