import { useState } from 'react';
import { useTheme } from 'next-themes';
import { Bell, BellOff } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { pushAvailable, registerPush } from '@/hooks/use-push-notifications';
import { auth } from '@/lib/firebase';

export const PreferencesCard = () => {
  const { theme, setTheme } = useTheme();
  const [permission, setPermission] = useState(() => (typeof Notification === 'undefined' ? 'denied' : Notification.permission));
  const available = pushAvailable();
  const enabled = available && permission === 'granted';

  const enable = async () => {
    const answer = await Notification.requestPermission();
    setPermission(answer);
    if (answer !== 'granted') { return; }
    try {
      await registerPush(auth.currentUser!);
      toast.success('You now get notifications on this device');
    } catch {
      toast.error('Notifications could not be turned on. Please try again.');
    }
  };

  return (
    <Card className="bg-card/50 border-border/10 backdrop-blur-xl">
      <CardHeader><CardTitle>App preferences</CardTitle></CardHeader>
      <CardContent className="space-y-6">
        <div className="flex items-center justify-between gap-4">
          <Label htmlFor="theme">Theme</Label>
          <Select value={theme} onValueChange={setTheme}>
            <SelectTrigger id="theme" className="w-[180px]"><SelectValue placeholder="Select" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="light">Light</SelectItem>
              <SelectItem value="dark">Dark</SelectItem>
              <SelectItem value="system">System</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="flex items-center justify-between gap-4">
          <div>
            <p className="flex items-center gap-2 text-sm font-medium">
              {enabled ? <Bell className="h-4 w-4 text-emerald-500" /> : <BellOff className="h-4 w-4 text-muted-foreground" />}
              Notifications on this device
            </p>
            <p className="text-xs text-muted-foreground">
              {!available
                ? 'This browser or this copy of Zync cannot send them. The bell inside Zync always works.'
                : permission === 'denied'
                  ? 'Your browser blocks them. Allow them for this site in the browser settings.'
                  : 'For tasks, meetings and messages, also when Zync is closed.'}
            </p>
          </div>
          <Button size="sm" variant={enabled ? 'outline' : 'default'} disabled={!available || permission !== 'default'} onClick={enable}>
            {enabled ? 'On' : 'Turn on'}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
};
