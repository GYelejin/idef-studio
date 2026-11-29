import { describe, it, expect } from 'bun:test';
import * as fs from 'fs';
import * as path from 'path';
import JSZip from 'jszip';
import { getRenderPointsForArrow, isOrthogonal } from '../../src/core/geometry';
import { importProjectFromRsf } from '../../src/core/ramusImporter';

const sample = fs.readFileSync(path.resolve(__dirname, '../fixtures/sample.rsf'));

describe('Ramus .rsf Importer', () => {
  it('keeps all 27 sectors on their original sheets, including leaf stubs', async () => {
    const res = await importProjectFromRsf(sample, 'sample.rsf');

    expect(res.success).toBe(true);
    expect(res.project).toBeDefined();
    const proj = res.project!;
    expect(proj.diagrams).toHaveLength(7);
    expect(proj.diagrams.flatMap(diagram => diagram.arrows)).toHaveLength(27);

    const rootDiag = proj.diagrams[0];
    expect(rootDiag.code).toBe('A-0');
    expect(rootDiag.blocks.length).toBe(1);
    expect(rootDiag.arrows).toHaveLength(4);

    const decomp = proj.diagrams[1];
    expect(decomp.code).toBe('A0');
    expect(decomp.blocks.length).toBe(5);
    expect(decomp.arrows).toHaveLength(10);
    expect(decomp.blocks.find(block => block.id === 'block-rsf-18')?.decompDiagramId).toBe('diag-rsf-18');
    const leaf = proj.diagrams.find(diagram => diagram.id === 'diag-rsf-18')!;
    expect(leaf.blocks).toHaveLength(0);
    expect(leaf.arrows.map(arrow => arrow.id).sort()).toEqual(['flow-rsf-23', 'flow-rsf-24']);
    expect(leaf.arrows.find(arrow => arrow.id === 'flow-rsf-23')?.target.type).toBe('unattached');
  });

  it('preserves stored bends, distinct ports on one face, and same-sheet branch topology', async () => {
    const { project } = await importProjectFromRsf(sample);
    const diagram = project!.diagrams.find(diagram => diagram.code === 'A0')!;
    const find = (id: number) => diagram.arrows.find(arrow => arrow.id === `flow-rsf-${id}`)!;

    expect(find(10).points).toHaveLength(4);
    expect(find(10).points[1].y).toBe(find(10).source.point.y);
    expect(find(10).points[2].x).toBe(find(10).points[1].x);
    expect(find(10).target.side).toBe('right');
    expect(find(8).role).toBe('control');
    expect(find(39).role).toBe('mechanism');
    expect(find(39).target.point.x).not.toBe(find(8).target.point.x);
    expect(diagram.junctions).toHaveLength(1);
    const [branch] = diagram.junctions;
    expect(branch).toMatchObject({ type: 'branch', parentArrowId: 'flow-rsf-12', childArrowIds: ['flow-rsf-39', 'flow-rsf-41'] });
    for (const endpoint of [find(12).target, find(39).source, find(41).source]) {
      expect(endpoint).toEqual({ type: 'junction', id: branch.id, point: branch.point });
    }

    for (const sheet of project!.diagrams) {
      for (const arrow of sheet.arrows) {
        expect(arrow.points.length).toBeGreaterThanOrEqual(2);
        expect(arrow.points[0]).toEqual(arrow.source.point);
        expect(arrow.points.at(-1)).toEqual(arrow.target.point);
        expect(arrow.points.slice(1).every((pt, i) => isOrthogonal(arrow.points[i], pt) &&
          (pt.x !== arrow.points[i].x || pt.y !== arrow.points[i].y))).toBe(true);
      }
    }
  });

  it('uses attribute names when IDs differ and keeps routes when the points table is missing', async () => {
    const zip = await JSZip.loadAsync(sample);
    for (const file of ['data/attributes.xml', 'data/Core/attribute_other_elements.xml',
      'data/IDEF0/attribute_sector_borders.xml']) {
      const xml = await zip.file(file)!.async('string');
      const column = /<field id="([^"]+)" name="ATTRIBUTE_ID"/.exec(xml)![1];
      zip.file(file, xml.replace(new RegExp(`(<f id="${column}">)(35|36|41|42)(</f>)`, 'g'),
        (_, start, id, end) => `${start}${Number(id) + 100}${end}`));
    }
    zip.remove('data/IDEF0/attribute_sector_points.xml');
    const { project } = await importProjectFromRsf(await zip.generateAsync({ type: 'uint8array' }));
    expect(project!.diagrams.flatMap(diagram => diagram.arrows)).toHaveLength(27);
    expect(project!.diagrams[0].arrows.map(arrow => arrow.role).sort()).toEqual(['control', 'input', 'mechanism', 'output']);
    expect(project!.diagrams[0].arrows.every(arrow => arrow.label && arrow.points.length >= 2)).toBe(true);
    expect(project!.diagrams[1].junctions[0].type).toBe('branch');
  });

  it('joins a merge and keeps sectors whose only geometry is in the points table', async () => {
    const zip = new JSZip();
    const addTable = (file: string, fields: string[], rows: (string | number | null)[][]) => {
      const header = fields.map((field, i) => `<field name='${field}' id='${i}'/>`).join('');
      const data = rows.map(row => '<row>' + row.map((value, i) => value === null
        ? `<f id='${i}'/>` : `<f id='${i}'>${value}</f>`).join('') + '</row>').join('');
      zip.file(`data/${file}.xml`, `<table>${header}${data}</table>`);
    };
    addTable('IDEF0/attribute_rectangles', ['ATTRIBUTE_ID', 'ELEMENT_ID', 'X', 'Y', 'WIDTH', 'HEIGHT'], [
      [24, 1, 100, 100, 100, 80], [24, 2, 100, 240, 100, 80],
    ]);
    addTable('Core/attribute_other_elements', ['ATTRIBUTE_ID', 'ELEMENT_ID', 'OTHER_ELEMENT'], [
      [35, 3, 0], [35, 4, 0], [35, 5, 0], [36, 5, 9],
    ]);
    addTable('Core/attribute_texts', ['UNUSED', 'ATTRIBUTE_ID', 'ELEMENT_ID', 'VALUE'], [
      [null, 39, 9, 'A &amp; B &#x2192; C'],
    ]);
    addTable('IDEF0/attribute_sector_borders', ['ATTRIBUTE_ID', 'ELEMENT_ID', 'BORDER_TYPE', 'FUNCTION', 'FUNCTION_TYPE', 'CROSSPOINT'], [
      [41, 3, -1, 1, 0, 1], [42, 3, -1, -1, -1, 10],
      [41, 4, -1, 2, 0, 2], [42, 4, -1, -1, -1, 10],
      [41, 5, -1, -1, -1, 10], [42, 5, 0, -1, -1, 3],
    ]);
    addTable('IDEF0/attribute_sector_points', ['ATTRIBUTE_ID', 'ELEMENT_ID', 'POSITION', 'X_POSITION', 'Y_POSITION'], [
      [37, 3, 2, 400, 200], [37, 3, 0, 200, 140], [37, 3, 1, 400, 140],
      [37, 4, 0, 200, 280], [37, 4, 1, 400, 280], [37, 4, 2, 400, 200],
      [37, 5, 0, 400, 200], [37, 5, 1, 793, 200],
      [37, 6, 0, 300, 350], [37, 6, 1, 400, 350],
    ]);

    const { project } = await importProjectFromRsf(await zip.generateAsync({ type: 'uint8array' }));
    const [diagram] = project!.diagrams;
    const [merge] = diagram.junctions;
    const trunk = diagram.arrows.find(arrow => arrow.id === 'flow-rsf-5')!;
    expect(diagram.arrows).toHaveLength(4);
    expect(merge).toMatchObject({ type: 'merge', parentArrowId: trunk.id, childArrowIds: ['flow-rsf-3', 'flow-rsf-4'] });
    expect(trunk.source).toMatchObject({ type: 'junction', id: merge.id, point: merge.point });
    expect(trunk.label).toBe('A & B → C');
    expect(getRenderPointsForArrow(trunk, diagram.junctions, diagram.arrows)).toEqual(trunk.points);
    const loose = diagram.arrows.find(arrow => arrow.id === 'flow-rsf-6')!;
    expect(loose.source.type).toBe('unattached');
    expect(loose.target.type).toBe('unattached');
    expect(loose.points).toHaveLength(2);
  });

  it('returns error result for invalid .rsf binary payload', async () => {
    const res = await importProjectFromRsf(new Uint8Array([1, 2, 3, 4]), 'broken.rsf');
    expect(res.success).toBe(false);
    expect(res.error).toBeDefined();
  });
});
