import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useReactFlow } from '@xyflow/react';
import {
  ReactFlow,
  Background,
  BackgroundVariant,
  Controls,
  MiniMap,
  Panel,
  useNodesState,
  useEdgesState,
  addEdge,
  type Node,
  type Edge,
  type Connection,
} from '@xyflow/react';
import { Download, Upload, Sparkles } from 'lucide-react';
import '@xyflow/react/style.css';
import { Button } from '@/components/ui/button';
import LiquidGlassNode from './LiquidGlassNode';
import { Diagram, fromFlow, generatedIds, loadDiagram, mergeDiagram, saveDiagram, toDiagram, toFlow } from '@/lib/architecture';
import { toast } from 'sonner';

const nodeTypes = {
  liquidGlass: LiquidGlassNode,
};

const nodePaletteItems = [
  { type: 'service', label: 'Service', icon: '🛠️', color: '#10b981' },
  { type: 'database', label: 'Database', icon: '🗄️', color: '#3b82f6' },
  { type: 'frontend', label: 'Frontend', icon: '🌐', color: '#8b5cf6' },
  { type: 'external', label: 'External', icon: '☁️', color: '#6b7280' },
];

const NodePalette: React.FC<{ onAddNode: (type: string) => void }> = ({ onAddNode }) => {
  const [dragType, setDragType] = useState<string | null>(null);
  const [isExpanded, setIsExpanded] = useState(false);

  return (
    <div className="absolute top-4 left-4 z-10">
      {!isExpanded ? (
        <button
          onClick={() => setIsExpanded(true)}
          className="p-2 bg-surface-glass-regular backdrop-blur-regular rounded-lg border border-border/50 shadow-md hover:bg-secondary/50 transition-colors"
          title="Add components"
        >
          <svg className="w-5 h-5 text-foreground" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
          </svg>
        </button>
      ) : (
        <div className="bg-surface-glass-regular backdrop-blur-regular rounded-xl border border-border/50 shadow-md flex flex-col gap-1 p-2 min-w-[160px]">
          <div className="flex items-center justify-between mb-1">
            <h3 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Add Node</h3>
            <button
              onClick={() => setIsExpanded(false)}
              className="text-muted-foreground hover:text-foreground transition-colors"
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
          {nodePaletteItems.map((item) => (
            <button
              type="button"
              key={item.type}
              draggable
              onClick={() => onAddNode(item.type)}
              onDragStart={(e) => {
                e.dataTransfer.setData('application/reactflow', item.type);
                e.dataTransfer.effectAllowed = 'move';
                setDragType(item.type);
              }}
              onDragEnd={() => setDragType(null)}
              className={`flex items-center gap-2 p-2 rounded-lg cursor-grab border border-border/30 transition-colors text-xs ${
                dragType === item.type ? 'bg-primary/10 border-primary/50' : 'bg-background/50 hover:bg-secondary/50'
              }`}
            >
              <span className="text-sm">{item.icon}</span>
              <span className="font-medium">{item.label}</span>
            </button>
          ))}
          <p className="text-[9px] text-muted-foreground mt-1 pt-1 border-t border-border/30">
            Click, or drag to the canvas
          </p>
        </div>
      )}
    </div>
  );
};

const SelectedNodePanel: React.FC<{
  node: Node | null;
  onClose: () => void;
  onUpdate: (nodeId: string, data: Partial<Node['data']>) => void;
  onDelete: (nodeId: string) => void;
}> = ({ node, onClose, onUpdate, onDelete }) => {
  if (!node) {return null;}

  const data = node.data as any;

  return (
    <div className="w-64 p-3 bg-surface-glass-regular backdrop-blur-regular rounded-xl border border-border/50 shadow-md flex flex-col gap-2 shrink-0 overflow-y-auto">
      <div className="flex items-center justify-between">
        <h3 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Edit Node</h3>
        <button onClick={onClose} className="text-muted-foreground hover:text-foreground text-xs p-1">
          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
          </svg>
        </button>
      </div>
      <div className="flex flex-col gap-1.5">
        <label className="text-[9px] text-muted-foreground">Label</label>
        <input
          className="text-xs bg-background/50 border border-border/50 rounded-lg px-2 py-1 text-foreground"
          value={data.label || ''}
          onChange={(e) => onUpdate(node.id, { label: e.target.value })}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <label className="text-[9px] text-muted-foreground">Tech Stack</label>
        <input
          className="text-xs bg-background/50 border border-border/50 rounded-lg px-2 py-1 text-foreground"
          value={data.techStack || ''}
          onChange={(e) => onUpdate(node.id, { techStack: e.target.value })}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <label className="text-[9px] text-muted-foreground">Status</label>
        <select
          className="text-xs bg-background/50 border border-border/50 rounded-lg px-2 py-1 text-foreground"
          value={data.status || ''}
          onChange={(e) => onUpdate(node.id, { status: e.target.value || undefined })}
        >
          <option value="">Not set</option>
          <option value="healthy">Healthy</option>
          <option value="degraded">Degraded</option>
          <option value="down">Down</option>
        </select>
      </div>
      <div className="pt-2 border-t border-border/30 mt-1">
        <button
          onClick={() => onDelete(node.id)}
          className="w-full text-xs text-destructive hover:bg-destructive/10 rounded-lg px-2 py-1 transition-colors"
        >
          Delete
        </button>
      </div>
    </div>
  );
};

const EdgePanel: React.FC<{
  edge: Edge | null;
  onClose: () => void;
  onUpdate: (edgeId: string, data: { label: string }) => void;
  onDelete: (edgeId: string) => void;
}> = ({ edge, onClose, onUpdate, onDelete }) => {
  if (!edge) {return null;}


  return (
    <div className="w-56 p-3 bg-surface-glass-regular backdrop-blur-regular rounded-xl border border-border/50 shadow-md flex flex-col gap-2 shrink-0 overflow-y-auto">
      <div className="flex items-center justify-between">
        <h3 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Edit Edge</h3>
        <button onClick={onClose} className="text-muted-foreground hover:text-foreground text-xs p-1">
          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
          </svg>
        </button>
      </div>
      <div className="flex flex-col gap-1.5">
        <label className="text-[9px] text-muted-foreground">Label</label>
        <input
          className="text-xs bg-background/50 border border-border/50 rounded-lg px-2 py-1 text-foreground"
          value={typeof edge.label === 'string' ? edge.label : ''}
          onChange={(e) => onUpdate(edge.id, { label: e.target.value })}
        />
      </div>
      <div className="flex flex-col gap-1">
        <span className="text-[9px] text-muted-foreground">Source</span>
        <span className="text-xs text-foreground truncate">{edge.source}</span>
      </div>
      <div className="flex flex-col gap-1">
        <span className="text-[9px] text-muted-foreground">Target</span>
        <span className="text-xs text-foreground truncate">{edge.target}</span>
      </div>
      <div className="pt-2 border-t border-border/30 mt-1">
        <button
          onClick={() => onDelete(edge.id)}
          className="w-full text-xs text-destructive hover:bg-destructive/10 rounded-lg px-2 py-1 transition-colors"
        >
          Delete
        </button>
      </div>
    </div>
  );
};

const SearchPanel: React.FC<{ value: string; onChange: (v: string) => void }> = ({ value, onChange }) => {
  const [isExpanded, setIsExpanded] = useState(false);

  return (
    <div className="bg-surface-glass-regular backdrop-blur-regular rounded-lg border border-border/50 shadow-md">
      {!isExpanded ? (
        <button
          onClick={() => setIsExpanded(true)}
          className="p-2 hover:bg-secondary/50 transition-colors"
          title="Search nodes"
        >
          <svg className="w-4 h-4 text-foreground" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
          </svg>
        </button>
      ) : (
        <div className="p-2 flex items-center gap-2">
          <input
            type="text"
            placeholder="Search nodes..."
            value={value}
            onChange={(e) => onChange(e.target.value)}
            className="text-xs bg-background/50 border border-border/50 rounded-md px-2 py-1 text-foreground w-40 placeholder:text-muted-foreground"
            autoFocus
          />
          <button
            onClick={() => setIsExpanded(false)}
            className="text-muted-foreground hover:text-foreground transition-colors"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>
      )}
    </div>
  );
};

interface ArchitectureMapProps {
  projectId: string;
  project: any;
  analyzing: boolean;
  /** Missing when the project has no repository to read */
  onAnalyze?: () => void;
}

const ArchitectureMap: React.FC<ArchitectureMapProps> = ({ projectId, project, analyzing, onAnalyze }) => {
  const [selectedNode, setSelectedNode] = useState<Node | null>(null);
  const [selectedEdge, setSelectedEdge] = useState<Edge | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const flowInstanceRef = useReactFlow();

  const { architecture } = project;

  const [initial] = useState(() => toFlow(loadDiagram(projectId, architecture)));
  const [nodes, setNodes, onNodesChange] = useNodesState(initial.nodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState(initial.edges);
  const generated = useRef(generatedIds(toDiagram(architecture)));

  const setNodesTyped = useCallback((updater: any) => {
    setNodes(updater);
  }, [setNodes]);

  const setEdgesTyped = useCallback((updater: any) => {
    setEdges(updater);
  }, [setEdges]);

  // A new architecture came in: from the code, or from the assistant.
  useEffect(() => {
    const next = toDiagram(architecture);
    const before = generated.current;
    generated.current = generatedIds(next);
    if (before.join() === generated.current.join()) {return;}
    const merged = mergeDiagram({ nodes, edges }, before, toFlow(next));
    setNodes(merged.nodes);
    setEdges(merged.edges);
    const timer = setTimeout(() => flowInstanceRef.fitView({ padding: '12%' }), 50);
    return () => clearTimeout(timer);
  }, [architecture]);

  useEffect(() => {
    saveDiagram(projectId, fromFlow(nodes, edges), generated.current);
  }, [nodes, edges, projectId]);

  useEffect(() => {
    if (!searchTerm.trim()) {
      setNodesTyped((nds: Node[]) => nds.map((n) => ({ ...n, style: undefined })));
      return;
    }
    const term = searchTerm.toLowerCase();
    setNodesTyped((nds: Node[]) =>
      nds.map((n) => {
        const data = n.data as any;
        const matches =
          (data?.label?.toLowerCase().includes(term)) ||
          (data?.sublabel?.toLowerCase().includes(term)) ||
          (data?.techStack?.toLowerCase().includes(term)) ||
          (n.id?.toLowerCase().includes(term));
        return { ...n, style: { opacity: matches ? 1 : 0.2, transition: 'opacity 0.2s' } };
      })
    );
  }, [searchTerm, setNodesTyped]);

  const isValidConnection = useCallback(
    (connection: any) => {
      const source = connection?.source;
      const target = connection?.target;
      if (!source || !target) {return false;}
      if (source === target) {return false;}
      return !edges.some((e) => e.source === source && e.target === target);
    },
    [edges]
  );

  const onConnect = useCallback(
    (params: Connection) => {
      setEdgesTyped((eds: Edge[]) => addEdge(params, eds));
    },
    [setEdgesTyped]
  );

  const onDrop = useCallback(
    (event: React.DragEvent) => {
      event.preventDefault();
      const type = event.dataTransfer.getData('application/reactflow');
      if (!type) {return;}

      const converter = flowInstanceRef.screenToFlowPosition;
      if (typeof converter !== 'function') {return;}

      let position: { x: number; y: number } | undefined;
      try {
        position = converter({ x: event.clientX, y: event.clientY });
      } catch {
        position = undefined;
      }
      if (!position) {return;}

      const paletteItem = nodePaletteItems.find((item) => item.type === type);
      const newNode: Node = {
        id: `node-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        type: 'liquidGlass',
        position,
        data: {
          label: `${paletteItem?.label || type} Node`,
          sublabel: '',
          techStack: '',
          icon: paletteItem?.icon || '📦',
          type: type,
        },
      };

      setNodesTyped((nds: Node[]) => [...nds, newNode as Node]);
    },
    [setNodesTyped]
  );

  const onDragOver = useCallback((event: React.DragEvent) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
  }, []);

  const onNodesDelete = useCallback(
    (deleted: Node[]) => {
      const deletedIds = new Set(deleted.map((n) => n.id));
      setEdgesTyped((eds: Edge[]) => eds.filter((e: Edge) => !deletedIds.has(e.source) && !deletedIds.has(e.target)));
      setSelectedNode((prev) => (prev && deletedIds.has(prev.id) ? null : prev));
      setSelectedEdge((prev) => (prev && (deletedIds.has(prev.source) || deletedIds.has(prev.target)) ? null : prev));
    },
    [setEdgesTyped]
  );

  const onEdgesDelete = useCallback(
    (deleted: Edge[]) => {
      setEdgesTyped((eds: Edge[]) => eds.filter((e: Edge) => !deleted.some((d: Edge) => d.id === e.id)));
      setSelectedEdge((prev) => (prev && deleted.some((d: Edge) => d.id === prev.id) ? null : prev));
    },
    [setEdgesTyped]
  );

  const handleAddNode = useCallback(
    (type: string) => {
      const paletteItem = nodePaletteItems.find((item) => item.type === type);
      const newNode: Node = {
        id: `node-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        type: 'liquidGlass',
        position: { x: 200 + Math.random() * 400, y: 200 + Math.random() * 300 },
        data: {
          label: `${paletteItem?.label || type} Node`,
          sublabel: '',
          techStack: '',
          icon: paletteItem?.icon || '📦',
          type: type,
        },
      };
      setNodesTyped((nds: Node[]) => [...nds, newNode as Node]);
    },
    [setNodesTyped]
  );

  const onNodeClick = useCallback((_: React.MouseEvent, node: Node) => {
    setSelectedNode(node);
  }, []);

  const onNodeDoubleClick = useCallback((_: React.MouseEvent, node: Node) => {
    setSelectedNode(node);
  }, []);

  const onEdgeClick = useCallback((_: React.MouseEvent, edge: Edge) => {
    setSelectedEdge(edge);
  }, []);

  const updateNodeData = useCallback(
    (nodeId: string, data: Partial<Node['data']>) => {
      setNodesTyped((nds: Node[]) =>
        nds.map((n) => (n.id === nodeId ? { ...n, data: { ...n.data, ...data } } : n))
      );
      setSelectedNode((prev) => (prev && prev.id === nodeId ? { ...prev, data: { ...prev.data, ...data } } : prev));
    },
    [setNodesTyped]
  );

  const deleteSelectedNode = useCallback(
    (nodeId: string) => {
      setNodesTyped((nds: Node[]) => nds.filter((n) => n.id !== nodeId));
      setEdgesTyped((eds: Edge[]) => eds.filter((e) => e.source !== nodeId && e.target !== nodeId));
      setSelectedNode(null);
      toast.success('Deleted', { description: 'Node removed from diagram.' });
    },
    [setNodesTyped, setEdgesTyped]
  );

  const deleteSelectedEdge = useCallback(
    (edgeId: string) => {
      setEdgesTyped((eds: Edge[]) => eds.filter((e) => e.id !== edgeId));
      setSelectedEdge(null);
      toast.success('Deleted', { description: 'Edge removed from diagram.' });
    },
    [setEdgesTyped]
  );

  const handleExport = useCallback(() => {
    const data: Diagram = { name: `${project.name} architecture`, ...fromFlow(nodes, edges) };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'architecture-diagram.json';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    toast.success('Exported', { description: 'Architecture diagram exported successfully.' });
  }, [nodes, edges, project.name]);

  const handleImport = useCallback(() => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'application/json';
    input.onchange = (e: any) => {
      const file = e.target.files[0];
      if (!file) {return;}
      const reader = new FileReader();
      reader.onload = (ev) => {
        try {
          const raw = JSON.parse(ev.target?.result as string) as Diagram;
          if (!raw.nodes || !Array.isArray(raw.nodes)) {
            alert('Invalid architecture file');
            return;
          }
          const imported = toFlow(raw);
          setNodesTyped(imported.nodes);
          setEdgesTyped(imported.edges);
          setSelectedNode(null);
          setSelectedEdge(null);
          toast.success('Imported', { description: 'Architecture diagram imported successfully.' });
        } catch {
          toast.error('Import Failed', { description: 'Failed to parse architecture file.' });
        }
      };
      reader.readAsText(file);
    };
    document.body.appendChild(input);
    input.click();
    document.body.removeChild(input);
  }, [setNodesTyped, setEdgesTyped]);


  return (
    <div className="w-full h-full min-h-[600px] rounded-3xl border border-border/50 bg-transparent overflow-hidden flex relative">
      
      {/* Floating Node Palette */}
      <NodePalette onAddNode={handleAddNode} />
      
      {/* Floating Search Panel - only show when no node/edge selected */}
      {!selectedNode && !selectedEdge && (
        <div className="absolute top-4 right-4 z-10">
          <SearchPanel value={searchTerm} onChange={setSearchTerm} />
        </div>
      )}
      
      {/* Floating Selected Node Panel */}
      {selectedNode && (
        <div className="absolute top-4 right-4 z-10">
          <SelectedNodePanel
            node={selectedNode}
            onClose={() => setSelectedNode(null)}
            onUpdate={updateNodeData}
            onDelete={deleteSelectedNode}
          />
        </div>
      )}
      
      {/* Floating Edge Panel */}
      {selectedEdge && !selectedNode && (
        <div className="absolute top-4 right-4 z-10">
          <EdgePanel
            edge={selectedEdge}
            onClose={() => setSelectedEdge(null)}
            onUpdate={(edgeId, data) => {
              setEdgesTyped((eds: Edge[]) => eds.map((e) => e.id === edgeId ? { ...e, ...data } : e));
              setSelectedEdge((prev) => (prev && prev.id === edgeId ? { ...prev, ...data } : prev));
            }}
            onDelete={deleteSelectedEdge}
          />
        </div>
      )}
      
      {/* Empty State Overlay */}
      {nodes.length === 0 && !analyzing && (
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none z-10 p-4">
          <div className="max-w-md w-full bg-surface-glass-regular backdrop-blur-regular rounded-2xl border border-border/50 p-6 shadow-xl text-center pointer-events-auto flex flex-col items-center gap-4">
            <div className="w-12 h-12 rounded-2xl bg-primary/10 flex items-center justify-center text-primary">
              <Sparkles className="w-6 h-6" />
            </div>
            <div>
              <h3 className="text-base font-semibold text-foreground">No architecture yet</h3>
              <p className="text-xs text-muted-foreground mt-1">
                {onAnalyze
                  ? `Zync can read the main files of ${project.githubRepoOwner}/${project.githubRepoName} and draw how it is built. You can also add nodes yourself.`
                  : 'Start designing your architecture using the node palette in the top-left.'}
              </p>
            </div>
            {onAnalyze && (
              <Button
                onClick={onAnalyze}
                size="sm"
                className="gap-2 text-xs"
              >
                <Sparkles className="w-4 h-4" />
                Read my code
              </Button>
            )}
          </div>
        </div>
      )}

      {/* Analyzing Overlay */}
      {analyzing && (
        <div className="absolute inset-0 bg-background/60 backdrop-blur-sm flex items-center justify-center z-50 pointer-events-auto">
          <div className="flex flex-col items-center gap-3 text-sm text-muted-foreground bg-surface-glass-regular backdrop-blur-regular border border-border/50 p-6 rounded-2xl shadow-xl">
            <div className="h-8 w-8 border-2 border-primary border-t-transparent rounded-full animate-spin" />
            <span className="font-medium text-foreground text-xs">Reading your code. This can take a minute.</span>
          </div>
        </div>
      )}
      
      <div className="flex-1 relative min-h-0">
        <ReactFlow
          nodes={nodes}
          edges={edges}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onConnect={onConnect}
          onDrop={onDrop}
          onDragOver={onDragOver}
          onNodesDelete={onNodesDelete}
          onEdgesDelete={onEdgesDelete}
          onNodeClick={onNodeClick}
          onNodeDoubleClick={onNodeDoubleClick}
          onEdgeClick={onEdgeClick}
          isValidConnection={isValidConnection}
          onInit={() => {
            // Auto-fit on init can be added here if needed
          }}
          nodeTypes={nodeTypes}
          fitView
          fitViewOptions={{ padding: '12%', includeHiddenNodes: false }}
          minZoom={0.1}
          maxZoom={3}
          defaultViewport={{ x: 0, y: 0, zoom: 0.6 }}
          deleteKeyCode={['Delete', 'Backspace']}
          className="h-full cursor-grab"
          proOptions={{ hideAttribution: true }}
        >
          <Background variant={BackgroundVariant.Dots} gap={24} size={1} className="opacity-20" />
          <Controls className="!bg-surface-glass-regular !backdrop-blur-regular !rounded-xl !border !border-border/50 !shadow-md !gap-1" />
          <MiniMap
            className="!bg-surface-glass-regular !backdrop-blur-regular !rounded-xl !border !border-border/50 !shadow-md"
            nodeColor={(node) => {
              const data = node.data as any;
              if (data.type === 'database') {return '#3b82f6';}
              if (data.type === 'frontend') {return '#8b5cf6';}
              if (data.type === 'external') {return '#6b7280';}
              return '#10b981';
            }}
            maskColor="rgba(0, 0, 0, 0.5)"
            zoomable
            pannable
          />
          <Panel position="top-center">
            <div className="flex gap-2 bg-surface-glass-regular backdrop-blur-regular rounded-xl border border-border/50 p-2 shadow-md">
              <button
                onClick={handleExport}
                className="px-2 py-1 text-xs bg-background/50 rounded-lg border border-border/30 hover:bg-secondary/50 transition-colors flex items-center gap-1"
                title="Export diagram"
              >
                <Download className="w-3 h-3" />
              </button>
              <button
                onClick={handleImport}
                className="px-2 py-1 text-xs bg-background/50 rounded-lg border border-border/30 hover:bg-secondary/50 transition-colors flex items-center gap-1"
                title="Import diagram"
              >
                <Upload className="w-3 h-3" />
              </button>
            </div>
          </Panel>
        </ReactFlow>
      </div>
    </div>
  );
};

export default ArchitectureMap;
