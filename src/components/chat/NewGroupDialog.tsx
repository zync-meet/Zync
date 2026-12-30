import { useEffect, useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { apiRequest } from '@/lib/api-request';
import type { ChatPerson } from '@/lib/chat';
import { PeoplePicker } from './PeoplePicker';

interface NewGroupDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  people: ChatPerson[];
  onCreated: (chatId: string) => void;
}

export function NewGroupDialog({ open, onOpenChange, people, onCreated }: NewGroupDialogProps) {
  const [name, setName] = useState('');
  const [members, setMembers] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setName('');
      setMembers([]);
    }
  }, [open]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim() || !members.length || saving) {return;}
    setSaving(true);
    try {
      const { id } = await apiRequest<{ id: string }>('/api/chat/groups', { method: 'POST', body: { name: name.trim(), members } });
      onOpenChange(false);
      onCreated(id);
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>New group</DialogTitle>
          <DialogDescription>Projects with more than one person already have their own chat.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <Input value={name} onChange={(event) => setName(event.target.value)} maxLength={80} placeholder="Name of the group" aria-label="Name of the group" />
          <PeoplePicker people={people} chosen={members} onChange={setMembers} />
          <DialogFooter>
            <Button type="submit" disabled={saving || !name.trim() || !members.length}>{saving ? 'Creating…' : 'Create group'}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
