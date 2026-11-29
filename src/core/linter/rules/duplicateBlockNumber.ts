import type { LinterRule } from '../types';
import { getBlockCode } from '../../geometry';

export const duplicateBlockNumberRule: LinterRule = {
  id: 'FR-LINT-09',
  name: 'Уникальные номера блоков',
  description: 'Функциональные блоки одной диаграммы должны иметь разные номера',
  category: 'syntax',
  defaultSeverity: 'error',

  validate({ diagram }) {
    const numbers = new Set<number>();
    const repeats = new Set<number>();
    for (const { nodeNumber } of diagram.blocks) {
      if (numbers.has(nodeNumber)) repeats.add(nodeNumber);
      numbers.add(nodeNumber);
    }

    return diagram.blocks.filter(block => repeats.has(block.nodeNumber)).map(block => ({
      id: `lint-09-${block.id}`,
      ruleId: 'FR-LINT-09',
      severity: 'error',
      message: `Номер блока ${getBlockCode(diagram.code, block.nodeNumber)} повторяется на диаграмме`,
      elementId: block.id,
      elementType: 'block',
      blockId: block.id,
    }));
  },
};
