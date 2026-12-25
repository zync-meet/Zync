import { FormEvent, useState } from 'react';
import type { RepoDetails } from '@/api/projects';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

interface RepoFormProps {
  details: RepoDetails;
  saving: boolean;
  onSave: (details: RepoDetails) => unknown;
}

/** The texts that GitHub shows about a repository. */
export const RepoForm = ({ details, saving, onSave }: RepoFormProps) => {
  const [form, setForm] = useState({
    description: details.description,
    homepage: details.homepage,
    topics: details.topics.join(', '),
  });
  const set = (values: Partial<typeof form>) => setForm((current) => ({ ...current, ...values }));
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const topics = form.topics.split(',').map((topic) => topic.trim()).filter(Boolean);
    onSave({ ...form, topics });
  };
  return (
    <form onSubmit={submit} className="space-y-3">
      <div className="space-y-2">
        <Label htmlFor="repo-description">Description on GitHub</Label>
        <Input id="repo-description" maxLength={350} value={form.description} onChange={(event) => set({ description: event.target.value })} />
      </div>
      <div className="space-y-2">
        <Label htmlFor="repo-homepage">Website</Label>
        <Input id="repo-homepage" type="url" placeholder="https://" value={form.homepage} onChange={(event) => set({ homepage: event.target.value })} />
      </div>
      <div className="space-y-2">
        <Label htmlFor="repo-topics">Topics, with commas between them</Label>
        <Input id="repo-topics" value={form.topics} onChange={(event) => set({ topics: event.target.value })} />
      </div>
      <Button type="submit" size="sm" variant="outline" disabled={saving}>{saving ? 'Saving...' : 'Save on GitHub'}</Button>
    </form>
  );
};
