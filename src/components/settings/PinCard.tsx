import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { apiRequest } from '@/lib/api-request';

const EMPTY = { currentPin: '', newPin: '', repeated: '' };
const LABELS = { currentPin: 'Current PIN', newPin: 'New PIN', repeated: 'New PIN again' };

/** The PIN protects what cannot be undone for a team: deleting it or giving it away. */
export const PinCard = () => {
  const [form, setForm] = useState(EMPTY);
  const [saving, setSaving] = useState(false);

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (form.newPin !== form.repeated) {
      toast.error('The two new PINs are not the same.');
      return;
    }
    setSaving(true);
    try {
      await apiRequest('/api/users/set-pin', { method: 'POST', body: { newPin: form.newPin, currentPin: form.currentPin || undefined } });
      setForm(EMPTY);
      toast.success('Your PIN is saved');
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const field = (name: keyof typeof EMPTY) => (
    <div className="space-y-2">
      <Label htmlFor={`pin-${name}`}>{LABELS[name]}</Label>
      <Input
        id={`pin-${name}`}
        type="password"
        inputMode="numeric"
        autoComplete="off"
        minLength={4}
        maxLength={6}
        required={name !== 'currentPin'}
        placeholder={name === 'currentPin' ? 'Empty if you have none yet' : undefined}
        value={form[name]}
        onChange={(event) => setForm({ ...form, [name]: event.target.value.replace(/\D/g, '') })}
      />
    </div>
  );

  return (
    <Card className="bg-card/50 border-border/10 backdrop-blur-xl">
      <CardHeader>
        <CardTitle>Security PIN</CardTitle>
        <CardDescription>4 to 6 digits. Zync asks for it before you delete a team or give it to somebody else.</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={save} className="space-y-4">
          {field('currentPin')}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {field('newPin')}
            {field('repeated')}
          </div>
          <p className="text-xs text-muted-foreground">Forgot it? Log out and log in again. For 10 minutes after that you can set a new PIN without the old one.</p>
          <div className="flex justify-end">
            <Button type="submit" disabled={saving}>{saving ? 'Saving...' : 'Save PIN'}</Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
};
