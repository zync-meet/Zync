import type { Edge, Node } from '@xyflow/react';

export type NodeType = 'service' | 'database' | 'frontend' | 'external';

export interface Architecture {
  highLevel?: string;
  frontend?: { structure?: string; pages?: string[]; components?: string[]; routing?: string };
  backend?: { structure?: string; apis?: string[]; controllers?: string[]; services?: string[]; authFlow?: string };
  database?: { design?: string; collections?: string[]; relationships?: string[] | string };
  apiFlow?: string;
  integrations?: string[];
  source?: { kind: 'code' | 'idea'; branch?: string; files?: number; at?: string };
}

export interface ArchitectureChange {
  action: 'add' | 'remove' | 'replace';
  kind: 'page' | 'component' | 'api' | 'service' | 'collection' | 'technology';
  name: string;
  newName?: string;
}

export interface DiagramNode {
  id: string;
  type: NodeType;
  label: string;
  sublabel?: string;
  status?: string;
  techStack?: string;
  icon?: string;
  position?: { x: number; y: number };
}

export interface DiagramEdge {
  id: string;
  source: string;
  target: string;
  label?: string;
  animated?: boolean;
}

export interface Diagram {
  name?: string;
  description?: string;
  nodes: DiagramNode[];
  edges: DiagramEdge[];
}

interface SavedDiagram extends Diagram {
  /** The nodes and edges that came from the architecture, not from the person. Missing in old copies. */
  generated?: string[];
}

const COLUMN = 280;
const ROW = 150;
const FIRST_ROW = 220;
const PER_ROW = 2;

const clean = (name: unknown) => String(name ?? '').replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();

/** The same architecture always gives the same ids, so a person's own changes can be kept when it is updated. */
export const toDiagram = (architecture?: Architecture | null): Diagram => {
  if (!architecture?.highLevel) {return { nodes: [], edges: [] };}
  const { frontend, backend, database } = architecture;
  const hub = (id: string, type: NodeType, label: string, column: number, sublabel?: string): DiagramNode => ({
    id, type, label, sublabel: sublabel || undefined, position: { x: (column + 0.5) * COLUMN, y: 0 },
  });
  const nodes: DiagramNode[] = [
    hub('frontend', 'frontend', 'Frontend', 0, frontend?.structure),
    hub('backend', 'service', 'Backend', 2, backend?.structure),
    hub('database', 'database', 'Database', 4, database?.design),
  ];
  const edges: DiagramEdge[] = [
    { id: 'frontend-backend', source: 'frontend', target: 'backend', label: 'API calls', animated: true },
    { id: 'backend-database', source: 'backend', target: 'database', label: 'Data access' },
  ];
  const groups = [
    { kind: 'technology', names: architecture.integrations, type: 'external', from: 'backend', label: 'Uses', column: 0 },
    { kind: 'service', names: backend?.services, type: 'service', from: 'backend', label: 'Internal', column: 2 },
    { kind: 'collection', names: database?.collections, type: 'database', from: 'database', label: 'Stores', column: 4 },
  ] as const;
  for (const { kind, names, type, from, label, column } of groups) {
    const unique = new Map((names || []).map(clean).filter(Boolean).map((name) => [`${kind}:${name.toLowerCase()}`, name]));
    [...unique].forEach(([id, name], index) => {
      nodes.push({
        id,
        type,
        label: name,
        techStack: kind === 'technology' ? name : undefined,
        position: { x: (column + (index % PER_ROW)) * COLUMN, y: FIRST_ROW + Math.floor(index / PER_ROW) * ROW },
      });
      edges.push({ id: `${from}-${id}`, source: from, target: id, label });
    });
  }
  return { nodes, edges };
};

export const generatedIds = ({ nodes, edges }: Diagram) => [...nodes, ...edges].map((item) => item.id);

/**
 * Puts a new architecture into a diagram that the person may have changed.
 * What came from the old architecture and is gone from the new one is removed,
 * what is new is added, and everything the person moved, renamed, added or
 * deleted stays that way.
 */
export const mergeDiagram = <N extends { id: string }, E extends { id: string; source: string; target: string }>(
  current: { nodes: N[]; edges: E[] },
  before: string[],
  next: { nodes: N[]; edges: E[] }
) => {
  const old = new Set(before);
  const merge = <T extends { id: string }>(items: T[], incoming: T[]): T[] => {
    const wanted = new Set(incoming.map((item) => item.id));
    const kept = items.filter((item) => wanted.has(item.id) || !old.has(item.id));
    const present = new Set(kept.map((item) => item.id));
    return [...kept, ...incoming.filter((item) => !old.has(item.id) && !present.has(item.id))];
  };
  const nodes = merge(current.nodes, next.nodes);
  const ids = new Set(nodes.map((node) => node.id));
  return { nodes, edges: merge(current.edges, next.edges).filter((edge) => ids.has(edge.source) && ids.has(edge.target)) };
};

export const toFlow = ({ nodes, edges }: Diagram): { nodes: Node[]; edges: Edge[] } => ({
  nodes: nodes
    .filter((node) => node?.id)
    .map(({ id, position, label, sublabel, status, techStack, icon, type }, index) => ({
      id,
      type: 'liquidGlass',
      position: position || { x: (index % 4) * 320, y: Math.floor(index / 4) * 250 },
      data: { label: label || id, sublabel, status, techStack, icon, type: type || 'service' },
    })),
  edges: (edges || [])
    .filter((edge) => edge?.id && edge.source && edge.target)
    .map(({ id, source, target, label, animated }) => ({ id, source, target, label, animated, type: 'smoothstep' })),
});

export const fromFlow = (nodes: Node[], edges: Edge[]): Diagram => ({
  nodes: nodes.map(({ id, position, data }) => ({ ...(data as unknown as DiagramNode), id, position })),
  edges: edges.map(({ id, source, target, label, animated }) => ({
    id, source, target, animated, label: typeof label === 'string' ? label : undefined,
  })),
});

const storageKey = (projectId: string) => `zync-zlam-diagram-${projectId}`;

export const saveDiagram = (projectId: string, diagram: Diagram, generated: string[]) => {
  try {
    localStorage.setItem(storageKey(projectId), JSON.stringify({ ...diagram, generated }));
  } catch (error) {
    console.error('Failed to save diagram:', error);
  }
};

/** The diagram to show: the person's own copy in this browser, brought up to date with the architecture. */
export const loadDiagram = (projectId: string, architecture?: Architecture | null): Diagram => {
  const fresh = toDiagram(architecture);
  try {
    const saved: SavedDiagram | null = JSON.parse(localStorage.getItem(storageKey(projectId)) || 'null');
    if (!Array.isArray(saved?.nodes)) {return fresh;}
    if (saved.generated) {return mergeDiagram({ nodes: saved.nodes, edges: saved.edges || [] }, saved.generated, fresh);}
    return fresh.nodes.length > 0 ? fresh : { nodes: saved.nodes, edges: saved.edges || [] };
  } catch (error) {
    console.error('Failed to load diagram:', error);
    return fresh;
  }
};

const KIND_NAMES: Record<ArchitectureChange['kind'], string> = {
  page: 'page', component: 'component', api: 'API', service: 'service', collection: 'collection', technology: 'technology',
};

export const describeChange = ({ action, kind, name, newName }: ArchitectureChange) => {
  if (action === 'replace') {return `Replace ${KIND_NAMES[kind]} “${name}” with “${newName}”`;}
  return `${action === 'add' ? 'Add' : 'Remove'} ${KIND_NAMES[kind]} “${name}”`;
};
