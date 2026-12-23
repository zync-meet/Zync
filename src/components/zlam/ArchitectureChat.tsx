import { FormEvent, useEffect, useRef, useState } from 'react';
import { Loader2, RefreshCw, Send, Sparkles, X } from 'lucide-react';
import { applyArchitectureChanges, askArchitect, ChatMessage } from '@/api/project-ai';
import { Button } from '@/components/ui/button';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Architecture, ArchitectureChange, describeChange } from '@/lib/architecture';

interface Entry {
  role: 'user' | 'assistant' | 'error' | 'info';
  content: string;
  changes?: ArchitectureChange[];
  decision?: 'applied' | 'dismissed';
}

interface ArchitectureChatProps {
  projectId: string;
  canAnalyze: boolean;
  analyzing: boolean;
  onAnalyze: () => void;
  onArchitecture: (architecture?: Architecture) => void;
  onClose: () => void;
}

const QUESTIONS = ['Explain this architecture', 'How can it handle more users?', 'What is missing for security?'];
const ON_DIAGRAM = ['service', 'collection', 'technology'];
const STYLE: Record<Entry['role'], string> = {
  user: 'bg-primary text-primary-foreground',
  assistant: 'bg-surface-glass-regular backdrop-blur-regular border border-border/30 text-foreground',
  error: 'border border-destructive/40 bg-destructive/10 text-foreground',
  info: 'bg-muted text-muted-foreground',
};

export const ArchitectureChat = ({ projectId, canAnalyze, analyzing, onAnalyze, onArchitecture, onClose }: ArchitectureChatProps) => {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState<'asking' | 'applying' | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [entries, busy]);

  const add = (entry: Entry) => setEntries((current) => [...current, entry]);

  const ask = async (text: string) => {
    const message = text.trim();
    if (!message || busy) {return;}
    const history = entries.filter((entry): entry is Entry & ChatMessage => entry.role === 'user' || entry.role === 'assistant');
    add({ role: 'user', content: message });
    setInput('');
    setBusy('asking');
    try {
      const { reply, changes } = await askArchitect(projectId, message, history.map(({ role, content }) => ({ role, content })));
      add({ role: 'assistant', content: reply, changes });
    } catch (error) {
      add({ role: 'error', content: (error as Error).message });
      setInput((current) => current || message);
    } finally {
      setBusy(null);
    }
  };

  const decide = (index: number, decision: Entry['decision']) =>
    setEntries((current) => current.map((entry, position) => (position === index ? { ...entry, decision } : entry)));

  const apply = async (index: number, changes: ArchitectureChange[]) => {
    setBusy('applying');
    try {
      const { project } = await applyArchitectureChanges(projectId, changes);
      onArchitecture(project.architecture);
      decide(index, 'applied');
      if (changes.some((change) => !ON_DIAGRAM.includes(change.kind))) {
        add({ role: 'info', content: 'Pages, components and APIs are listed under “Architecture details”, not on the diagram.' });
      }
    } catch (error) {
      add({ role: 'error', content: (error as Error).message });
    } finally {
      setBusy(null);
    }
  };

  return (
    <aside
      aria-label="Architecture assistant"
      className="absolute inset-0 z-20 flex flex-col border-l border-border/50 bg-background md:static md:w-80 md:bg-background/30"
    >
      <div className="flex items-center gap-2 border-b border-border/50 p-4">
        <Sparkles className="h-4 w-4 text-primary" aria-hidden />
        <h3 className="flex-1 text-sm font-semibold">Architecture assistant</h3>
        <Button variant="ghost" size="icon" className="h-6 w-6" aria-label="Close the assistant" onClick={onClose}>
          <X className="h-4 w-4" />
        </Button>
      </div>

      <ScrollArea className="flex-1 p-4">
        <div className="space-y-4" aria-live="polite">
          {entries.length === 0 && (
            <p className="text-xs text-muted-foreground">
              Ask about this architecture, or ask for a change, such as “add a cache”. You decide which changes are applied.
            </p>
          )}
          {entries.map(({ role, content, changes, decision }, index) => (
            <div key={index} className={`flex ${role === 'user' ? 'justify-end' : 'justify-start'}`}>
              <div className={`max-w-[90%] whitespace-pre-wrap break-words rounded-lg px-3 py-2 text-xs ${STYLE[role]}`}>
                {content}
                {changes && changes.length > 0 && (
                  <div className="mt-2 space-y-2 border-t border-border/40 pt-2">
                    <ul className="list-inside list-disc space-y-0.5">
                      {changes.map((change) => <li key={describeChange(change)}>{describeChange(change)}</li>)}
                    </ul>
                    {decision ? (
                      <p className="text-muted-foreground">{decision === 'applied' ? 'Applied.' : 'Not applied.'}</p>
                    ) : (
                      <div className="flex gap-2">
                        <Button size="sm" className="h-7 text-xs" disabled={busy !== null} onClick={() => apply(index, changes)}>
                          Apply to diagram
                        </Button>
                        <Button size="sm" variant="ghost" className="h-7 text-xs" disabled={busy !== null} onClick={() => decide(index, 'dismissed')}>
                          Dismiss
                        </Button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          ))}
          {busy && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" aria-label="Working" />}
          <div ref={endRef} />
        </div>
      </ScrollArea>

      <div className="space-y-3 border-t border-border/50 p-3">
        <div className="flex flex-wrap gap-2">
          {canAnalyze && (
            <Button size="sm" variant="outline" className="h-7 gap-1 text-xs" disabled={analyzing} onClick={onAnalyze}>
              <RefreshCw className={`h-3 w-3 ${analyzing ? 'animate-spin' : ''}`} /> Read the code again
            </Button>
          )}
          {entries.length === 0 && QUESTIONS.map((question) => (
            <Button key={question} size="sm" variant="outline" className="h-7 text-xs" disabled={busy !== null} onClick={() => ask(question)}>
              {question}
            </Button>
          ))}
        </div>
        <form
          className="flex gap-2"
          onSubmit={(event: FormEvent) => {
            event.preventDefault();
            ask(input);
          }}
        >
          <input
            aria-label="Message to the assistant"
            maxLength={4000}
            placeholder="Ask or describe a change…"
            value={input}
            onChange={(event) => setInput(event.target.value)}
            className="min-w-0 flex-1 rounded-lg border border-border/50 bg-background/50 px-3 py-2 text-xs text-foreground placeholder:text-muted-foreground"
          />
          <Button type="submit" size="icon" className="h-8 w-8" aria-label="Send" disabled={!input.trim() || busy !== null}>
            <Send className="h-4 w-4" />
          </Button>
        </form>
      </div>
    </aside>
  );
};
