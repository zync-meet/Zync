import { beforeEach, describe, expect, it } from 'vitest';
import { fromFlow, generatedIds, loadDiagram, saveDiagram, toDiagram, toFlow } from './architecture';

const shop = { highLevel: 'A shop', backend: { services: ['Mail', 'Search'] }, integrations: ['React (likely)', 'react'] };
const labels = (nodes: { label: string }[]) => nodes.map((node) => node.label);

describe('architecture diagram', () => {
  beforeEach(() => localStorage.clear());

  it('draws nothing without an architecture, and never the same thing twice', () => {
    expect(toDiagram({}).nodes).toEqual([]);
    expect(labels(toDiagram(shop).nodes)).toEqual(['Frontend', 'Backend', 'Database', 'react', 'Mail', 'Search']);
  });

  it('keeps moved, renamed, added and deleted nodes when the architecture changes', () => {
    const { nodes, edges } = toFlow(loadDiagram('p', shop));
    const mine = nodes
      .filter((node) => node.id !== 'service:search')
      .map((node) => (node.id === 'service:mail' ? { ...node, position: { x: 9, y: 9 }, data: { ...node.data, label: 'Email' } } : node));
    mine.push({ ...nodes[0], id: 'own', data: { label: 'Mine', type: 'service' } });
    saveDiagram('p', fromFlow(mine, edges), generatedIds(toDiagram(shop)));

    const next = loadDiagram('p', { ...shop, integrations: ['Vue'], backend: { services: ['Mail', 'Search', 'Cache'] } });
    expect(labels(next.nodes)).toEqual(['Frontend', 'Backend', 'Database', 'Email', 'Mine', 'Vue', 'Cache']);
    expect(next.nodes.find((node) => node.id === 'service:mail')?.position).toEqual({ x: 9, y: 9 });
    expect(next.edges.every((edge) => next.nodes.some((node) => node.id === edge.target))).toBe(true);
  });
});
