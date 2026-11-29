import { expect, test } from 'bun:test';
import { Buffer } from 'node:buffer';
import { readLegacyRamusGeometry } from '../../src/core/ramusLegacyGeometry';

function int(value: number): Buffer {
  const bytes = Buffer.alloc(4);
  bytes.writeInt32LE(value);
  return bytes;
}

function double(value: number): Buffer {
  const bytes = Buffer.alloc(8);
  bytes.writeDoubleLE(value);
  return bytes;
}

function ordinate(axis: number, value: number): Buffer {
  return Buffer.concat([Buffer.of(1), int(axis), double(value)]);
}

function sharedOrdinate(index: number): Buffer {
  return Buffer.concat([Buffer.of(0), int(index)]);
}

function point(x: Buffer, y: Buffer): Buffer {
  return Buffer.concat([x, y, int(-1), int(-1), int(-1)]);
}

function encode(bytes: Buffer[]): string {
  return Buffer.from(Buffer.concat(bytes).map(byte => byte ^ 0x80)).toString('hex');
}

test('reads version 1 routes with shared ordinates, labels, and both sector ID encodings', () => {
  const oldHeader = [int(-1), int(-1), Buffer.of(1), int(2)];
  const longId = Buffer.alloc(8);
  longId.writeBigInt64LE(9_007_199_254_740_993n);

  const bytes = [
    int(1), int(2),
    ...oldHeader,
    point(ordinate(0, 7), ordinate(1, 120.5)),
    point(ordinate(0, 280), sharedOrdinate(1)),
    int(0), int(26), Buffer.of(0),
    double(30), double(100), double(80), double(15), Buffer.of(1), double(0.4),
    ...oldHeader,
    point(sharedOrdinate(2), sharedOrdinate(1)),
    point(sharedOrdinate(2), ordinate(1, 210)),
    int(1), longId, Buffer.of(1),
  ];

  expect([...readLegacyRamusGeometry(encode(bytes))]).toEqual([
    ['26', {
      points: [{ position: 0, x: 7, y: 120.5 }, { position: 1, x: 280, y: 120.5 }],
      label: { position: { x: 30, y: 100 }, showLeader: true },
    }],
    ['9007199254740993', {
      points: [{ position: 0, x: 280, y: 120.5 }, { position: 1, x: 280, y: 210 }],
    }],
  ]);
  expect([...readLegacyRamusGeometry(encode(bytes.slice(0, -1))).keys()]).toEqual(['26']);
});

test('leaves unsupported or invalid visual data to the importer fallback', () => {
  expect(readLegacyRamusGeometry(encode([int(3)]))).toEqual(new Map());
  expect(readLegacyRamusGeometry(encode([int(1), int(0x7fffffff)]))).toEqual(new Map());
  expect(readLegacyRamusGeometry('81808Z')).toEqual(new Map());
});
