import { useState } from 'react';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import type { ChatPerson } from '@/lib/chat';
import { PersonAvatar } from './PersonAvatar';

/** A list of people with tick boxes. */
export function PeoplePicker({ people, chosen, onChange }: { people: ChatPerson[]; chosen: string[]; onChange: (uids: string[]) => void }) {
  const [filter, setFilter] = useState('');
  const shown = people.filter((person) => person.name.toLowerCase().includes(filter.trim().toLowerCase()));
  return (
    <div className="space-y-2">
      {people.length > 6 && <Input value={filter} onChange={(event) => setFilter(event.target.value)} placeholder="Find a person…" aria-label="Find a person" />}
      <ul className="max-h-64 overflow-y-auto">
        {shown.map((person) => (
          <li key={person.uid}>
            <label className="flex cursor-pointer items-center gap-3 rounded-lg p-2 hover:bg-secondary/40">
              <Checkbox
                checked={chosen.includes(person.uid)}
                onCheckedChange={(checked) => onChange(checked ? [...chosen, person.uid] : chosen.filter((uid) => uid !== person.uid))}
              />
              <PersonAvatar name={person.name} photoURL={person.photoURL} className="h-8 w-8" />
              <span className="truncate text-sm">{person.name}</span>
            </label>
          </li>
        ))}
        {!shown.length && (
          <li className="py-4 text-center text-sm text-muted-foreground">
            {people.length ? 'Nobody with this name.' : 'Nobody to add. People from your teams and projects show up here.'}
          </li>
        )}
      </ul>
    </div>
  );
}
