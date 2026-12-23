
import { useEffect, useState } from 'react';
import { ReactFlowProvider } from '@xyflow/react';
import { ChevronLeft, Info, Layers, RefreshCw, Sparkles, Zap } from 'lucide-react';
import { useNavigate, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import { analyzeArchitecture, fetchAiQuota, fetchProject } from '@/api/project-ai';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import type { Architecture } from '@/lib/architecture';
import { ArchitectureChat } from './ArchitectureChat';
import ArchitectureMap from './ArchitectureMap';
import { ArchitectureSource } from './ArchitectureSource';

const SOURCE_BADGE = { code: 'From the code', idea: 'Plan', none: 'Old analysis' } as const;

const ArchitectureView = () => {
  const { id: projectId = '' } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [project, setProject] = useState<any>(null);
  const [loadError, setLoadError] = useState('');
  const [infoOpen, setInfoOpen] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [quota, setQuota] = useState<Awaited<ReturnType<typeof fetchAiQuota>> | null>(null);

  // The number of runs left is an extra: without it everything else still works.
  const loadQuota = () => fetchAiQuota().then(setQuota, () => undefined);

  useEffect(() => {
    let cancelled = false;
    setProject(null);
    setLoadError('');
    fetchProject(projectId).then(
      (data) => !cancelled && setProject(data),
      (error) => !cancelled && setLoadError((error as Error).message)
    );
    loadQuota();
    return () => {
      cancelled = true;
    };
  }, [projectId]);

  const setArchitecture = (architecture?: Architecture) => setProject((current: any) => current && { ...current, architecture });

  const analyze = async () => {
    setAnalyzing(true);
    try {
      const updated = await analyzeArchitecture(projectId);
      setArchitecture(updated.architecture);
      toast.success('The architecture was written from your code.');
    } catch (error) {
      toast.error((error as Error).message, { duration: 10000 });
    } finally {
      setAnalyzing(false);
      loadQuota();
    }
  };

  const architecture: Architecture = project?.architecture || {};
  const { frontend = {}, backend = {}, database = {}, integrations = [] } = architecture;
  const highLevel = architecture.highLevel || 'There is no architecture yet.';
  const hasRepo = Boolean(project?.githubRepoOwner && project?.githubRepoName);
  const pageCount = frontend.pages?.length || 0;
  const apiCount = backend.apis?.length || 0;
  const collectionCount = database.collections?.length || 0;
  const techCount = integrations.length;

  return (
    <div className="flex flex-col h-full bg-background">
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-border/50 bg-background/50 backdrop-blur-sm">
        <div className="flex items-center gap-3">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => navigate('/dashboard/workspace')}
            className="h-8 w-8"
          >
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <div>
            <h1 className="text-lg font-bold tracking-tight">Architecture</h1>
            <p className="text-xs text-muted-foreground">
              {hasRepo ? `${project.githubRepoOwner}/${project.githubRepoName}` : project?.name || ' '}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {/* Quick Stats */}
          <div className="hidden md:flex items-center gap-3 text-xs text-muted-foreground mr-2">
            <span className="flex items-center gap-1">
              <span className="font-semibold text-foreground">{pageCount}</span> pages
            </span>
            <span className="flex items-center gap-1">
              <span className="font-semibold text-foreground">{apiCount}</span> APIs
            </span>
            <span className="flex items-center gap-1">
              <span className="font-semibold text-foreground">{collectionCount}</span> collections
            </span>
            <span className="flex items-center gap-1">
              <span className="font-semibold text-foreground">{techCount}</span> tech
            </span>
          </div>
          
          {architecture.highLevel && (
            <Badge variant="outline" className="text-xs">{SOURCE_BADGE[architecture.source?.kind || 'none']}</Badge>
          )}

          {quota && (
            <Badge
              variant={quota.gensUsed >= quota.gensLimit ? 'destructive' : 'outline'}
              className="text-xs"
              title={`Resets ${new Date(quota.resetOn).toLocaleDateString()}`}
            >
              {quota.gensUsed}/{quota.gensLimit} runs this week
            </Badge>
          )}
          
          {hasRepo && architecture.highLevel && (
            <Button
              variant="ghost"
              size="icon"
              onClick={analyze}
              disabled={analyzing}
              className="h-8 w-8"
              title="Read the code again"
            >
              <RefreshCw className={`h-4 w-4 ${analyzing ? 'animate-spin' : ''}`} />
            </Button>
          )}
          <Button
            variant="ghost"
            size="icon"
            onClick={() => setInfoOpen(true)}
            className="h-8 w-8"
            title="Architecture details"
          >
            <Info className="h-4 w-4" />
          </Button>
          
          <Button
            variant="ghost"
            size="icon"
            onClick={() => setChatOpen(!chatOpen)}
            className="h-8 w-8"
            title="Architecture assistant"
          >
            <Sparkles className="h-4 w-4" />
          </Button>
        </div>
      </div>

      {/* Main Content */}
      <div className="relative flex-1 flex overflow-hidden">
        {/* Main Diagram Area */}
        <div className="flex-1 relative">
          <ReactFlowProvider>
            {project ? (
              <ArchitectureMap
                key={projectId}
                projectId={projectId}
                project={project}
                analyzing={analyzing}
                onAnalyze={hasRepo ? analyze : undefined}
              />
            ) : (
              <div role={loadError ? 'alert' : 'status'} className="flex h-full items-center justify-center text-sm text-muted-foreground">
                {loadError || 'Loading the architecture…'}
              </div>
            )}
          </ReactFlowProvider>
          
          {/* Floating Quick Info Panel for Mobile */}
          {project && !chatOpen && (
            <div className="absolute bottom-4 left-4 md:hidden">
              <Button
                variant="secondary"
                size="sm"
                className="gap-2 bg-surface-glass-regular backdrop-blur-regular border border-border/50"
                onClick={() => setInfoOpen(true)}
              >
                <Info className="w-4 h-4" />
                <span className="text-xs">Details</span>
              </Button>
            </div>
          )}
          
          {/* Mobile AI Agent Button */}
          {project && !chatOpen && (
            <div className="absolute bottom-4 right-4 md:hidden">
              <Button
                variant="secondary"
                size="sm"
                className="gap-2 bg-surface-glass-regular backdrop-blur-regular border border-border/50"
                onClick={() => setChatOpen(true)}
              >
                <Sparkles className="w-4 h-4" />
                <span className="text-xs">Assistant</span>
              </Button>
            </div>
          )}
        </div>
        
        {chatOpen && project && (
          <ArchitectureChat
            key={projectId}
            projectId={projectId}
            canAnalyze={hasRepo}
            analyzing={analyzing}
            onAnalyze={analyze}
            onArchitecture={setArchitecture}
            onClose={() => setChatOpen(false)}
          />
        )}
      </div>

      {/* Details Dialog */}
      <Dialog open={infoOpen} onOpenChange={setInfoOpen}>
        <DialogContent className="max-w-2xl max-h-[80vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Info className="w-5 h-5" />
              Architecture Details
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4 mt-4">
            {/* Overview */}
            <Card className="bg-surface-glass-regular backdrop-blur-regular border-border/30">
              <CardHeader className="pb-3">
                <CardTitle className="text-sm">Overview</CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  {highLevel}
                </p>
                <ArchitectureSource architecture={architecture} className="mt-2" />
              </CardContent>
            </Card>

            {/* Components */}
            <Card className="bg-surface-glass-regular backdrop-blur-regular border-border/30">
              <CardHeader className="pb-3">
                <CardTitle className="text-sm flex items-center gap-2">
                  <Layers className="w-4 h-4" />
                  Components
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                {/* Frontend */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-medium">Frontend</span>
                    <Badge variant="outline" className="text-[10px]">Client</Badge>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {frontend.structure || 'Not specified'}
                  </p>
                  {frontend.pages && frontend.pages.length > 0 && (
                    <div className="mt-2">
                      <p className="text-[10px] text-muted-foreground mb-2">Pages ({frontend.pages.length}):</p>
                      <div className="flex flex-wrap gap-1">
                        {frontend.pages.map((page, i) => (
                          <Badge key={i} variant="secondary" className="text-[10px]">
                            {page}
                          </Badge>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Backend */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-medium">Backend</span>
                    <Badge variant="outline" className="text-[10px]">Server</Badge>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {backend.structure || 'Not specified'}
                  </p>
                  {backend.apis && backend.apis.length > 0 && (
                    <div className="mt-2">
                      <p className="text-[10px] text-muted-foreground mb-2">APIs ({backend.apis.length}):</p>
                      <div className="flex flex-wrap gap-1">
                        {backend.apis.map((api, i) => (
                          <Badge key={i} variant="secondary" className="text-[10px]">
                            {api}
                          </Badge>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Database */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-medium">Database</span>
                    <Badge variant="outline" className="text-[10px]">Data</Badge>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {database.design || 'Not specified'}
                  </p>
                  {database.collections && database.collections.length > 0 && (
                    <div className="mt-2">
                      <p className="text-[10px] text-muted-foreground mb-2">Collections ({database.collections.length}):</p>
                      <div className="flex flex-wrap gap-1">
                        {database.collections.map((collection, i) => (
                          <Badge key={i} variant="secondary" className="text-[10px]">
                            {collection}
                          </Badge>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>

            {/* Tech Stack */}
            {integrations.length > 0 && (
              <Card className="bg-surface-glass-regular backdrop-blur-regular border-border/30">
                <CardHeader className="pb-3">
                  <CardTitle className="text-sm flex items-center gap-2">
                    <Zap className="w-4 h-4" />
                    Tech Stack
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <div className="flex flex-wrap gap-1">
                    {integrations.map((tech, i) => (
                      <Badge key={i} variant="outline" className="text-[10px]">
                        {tech}
                      </Badge>
                    ))}
                  </div>
                </CardContent>
              </Card>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default ArchitectureView;
