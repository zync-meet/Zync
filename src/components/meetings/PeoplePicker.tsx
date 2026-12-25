import { useState } from 'react';
import { PersonAvatar } from '@/components/chat/PersonAvatar';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import type { Team } from '@/hooks/useTeams';
import { getUserName } from '@/lib/utils';

const SEARCH_FROM = 8;

/** Chooses people one by one, or a whole team at once. */
export const PeoplePicker = ({ people, teams, value, onChange }: {
  people: any[];
  teams: Team[];
  value: string[];
  onChange: (uids: string[]) => void;
}) => {
  const [query, setQuery] = useState('');
  const text = query.trim().toLowerCase();
  const shown = people.filter((person) => `${getUserName(person)} ${person.email || ''}`.toLowerCase().includes(text));
  const groups = teams
    .map(({ id, name, members }) => ({ id, name, uids: people.flatMap(({ uid }) => (members.includes(uid) ? [uid] : [])) }))
    .filter(({ uids }) => uids.length > 0);
  const toggle = (uids: string[], add: boolean) =>
    onChange(add ? [...new Set([...value, ...uids])] : value.filter((uid) => !uids.includes(uid)));

  if (!people.length) {
    return <p className="text-sm text-muted-foreground">There is nobody to invite yet. People from your teams and projects appear here.</p>;
  }
  return (
    <div className="space-y-2">
      {groups.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {groups.map(({ id, name, uids }) => {
            const all = uids.every((uid) => value.includes(uid));
            return (
              <Button key={id} type="button" size="sm" variant={all ? 'secondary' : 'outline'} aria-pressed={all} className="max-w-full" onClick={() => toggle(uids, !all)}>
                <span className="truncate">{name}</span>
              </Button>
            );
          })}
        </div>
      )}
      {people.length > SEARCH_FROM && (
        <Input type="search" aria-label="Search people" placeholder="Search people" value={query} onChange={(event) => setQuery(event.target.value)} />
      )}
      <div className="max-h-52 overflow-y-auto rounded-md border px-3">
        {shown.map((person) => (
          <label key={person.uid} className="flex min-h-11 cursor-pointer items-center gap-3 text-sm">
            <Checkbox checked={value.includes(person.uid)} onCheckedChange={(checked) => toggle([person.uid], checked === true)} />
            <PersonAvatar name={getUserName(person)} photoURL={person.photoURL} className="h-7 w-7" />
            <span className="truncate">{getUserName(person)}</span>
          </label>
        ))}
        {!shown.length && <p className="py-3 text-sm text-muted-foreground">Nobody has this name.</p>}
      </div>
    </div>
  );
};
