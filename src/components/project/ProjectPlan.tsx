import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Loader2, Map } from 'lucide-react';
import { toast } from 'sonner';
import { analyzeArchitecture } from '@/api/project-ai';
import { planProject, type Project } from '@/api/projects';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ArchitectureSource } from '@/components/zlam/ArchitectureSource';

const Part = ({ title, children }: { title: string; children?: string | string[] | null }) => {
  const items = [children].flat().filter(Boolean) as string[];
  if (!items.length) {return null;}
  return (
    <div>
      <h4 className="mb-1 text-sm font-medium">{title}</h4>
      {Array.isArray(children) ? (
        <ul className="list-inside list-disc text-sm text-muted-foreground">{items.map((item) => <li key={item}>{item}</li>)}</ul>
      ) : (
        <p className="text-sm text-muted-foreground">{items[0]}</p>
      )}
    </div>
  );
};

const Section = ({ title, parts }: { title: string; parts: [string, string | string[] | undefined][] }) => {
  const filled = parts.filter(([, value]) => value?.length);
  if (!filled.length) {return null;}
  return (
    <Card className="border-border/20 bg-card/50">
      <CardHeader className="pb-3"><CardTitle className="text-base">{title}</CardTitle></CardHeader>
      <CardContent className="space-y-3">{filled.map(([name, value]) => <Part key={name} title={name}>{value}</Part>)}</CardContent>
    </Card>
  );
};

/** How the project is built: planned from its description, or read from its code. */
export const ProjectPlan = ({ project, onChanged, onDescribe }: { project: Project; onChanged: () => unknown; onDescribe?: () => void }) => {
  const { pathname } = useLocation();
  const [working, setWorking] = useState(false);
  const plan = project.architecture;
  const hasRepo = Boolean(project.githubRepoName);

  const run = async (action: () => Promise<{ warning?: string }>, done: string) => {
    setWorking(true);
    try {
      const { warning } = await action();
      if (warning) {toast.warning(warning, { duration: 10000 });} else {toast.success(done);}
      await onChanged();
    } catch (error) {
      toast.error((error as Error).message, { duration: 10000 });
    } finally {
      setWorking(false);
    }
  };
  const readCode = () => run(() => analyzeArchitecture(project.id), 'The plan was written from your code');
  const fromDescription = () => run(() => planProject(project.id), 'The plan is ready');

  const buttons = (
    <div className="flex flex-wrap gap-2">
      {hasRepo && <Button variant={plan?.highLevel ? 'outline' : 'default'} size="sm" disabled={working} onClick={readCode}>Read the code with AI</Button>}
      {project.description ? (
        <Button variant={plan?.highLevel || hasRepo ? 'outline' : 'default'} size="sm" disabled={working} onClick={fromDescription}>Plan it with AI</Button>
      ) : (
        onDescribe && <Button variant="outline" size="sm" onClick={onDescribe}>Describe the project</Button>
      )}
      {plan?.highLevel && <Button asChild variant="outline" size="sm"><Link to={`${pathname.replace(/\/$/, '')}/architecture`}><Map className="mr-2 h-4 w-4" />Open the map</Link></Button>}
    </div>
  );
  const status = working && (
    <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> The AI is working. This can take a minute.</p>
  );

  if (!plan?.highLevel) {
    return (
      <div className="flex flex-col items-start gap-4 rounded-xl border border-dashed p-6">
        <div>
          <h3 className="font-semibold">No plan yet</h3>
          <p className="mt-1 text-sm text-muted-foreground">
            AI can suggest how to build the project{hasRepo ? ', or describe how the code in your repository is built' : ''}.
            {!project.description && ' For a suggestion it needs a description of the project.'}
          </p>
        </div>
        {buttons}
        {status}
      </div>
    );
  }
  const { frontend, backend, database } = plan;
  return (
    <div className="space-y-4">
      <Card className="border-border/20 bg-card/50">
        <CardContent className="space-y-3 pt-6">
          <p className="text-sm">{plan.highLevel}</p>
          <ArchitectureSource architecture={plan} />
          {buttons}
          {status}
        </CardContent>
      </Card>
      <div className="grid items-start gap-4 md:grid-cols-2 xl:grid-cols-3">
        <Section title="Frontend" parts={[['Structure', frontend?.structure], ['Pages', frontend?.pages], ['Components', frontend?.components]]} />
        <Section title="Backend" parts={[['Structure', backend?.structure], ['APIs', backend?.apis], ['Services', backend?.services]]} />
        <Section title="Database" parts={[['Design', database?.design], ['Collections', database?.collections], ['Relationships', database?.relationships]]} />
        <Section title="Other" parts={[['How the parts talk to each other', plan.apiFlow], ['Technologies', plan.integrations]]} />
      </div>
    </div>
  );
};
