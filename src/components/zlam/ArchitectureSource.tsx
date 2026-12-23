import type { Architecture } from '@/lib/architecture';

/** Says what the AI based an architecture on, so nobody takes a plan for a description of the code. */
export const ArchitectureSource = ({ architecture, className = '' }: { architecture?: Architecture | null; className?: string }) => {
  if (!architecture?.highLevel) {return null;}
  const { source } = architecture;
  const day = source?.at ? ` on ${new Date(source.at).toLocaleDateString()}` : '';
  const text =
    source?.kind === 'code'
      ? `Written by AI from ${source.files} file${source.files === 1 ? '' : 's'} on the ${source.branch} branch${day}. It can contain mistakes.`
      : source?.kind === 'idea'
        ? `A plan written by AI from the project description${day}. It does not describe your code.`
        : 'Made by an older version of Zync that did not read your code. Read the code again to replace it.';
  return <p className={`text-xs text-muted-foreground ${className}`}>{text}</p>;
};
