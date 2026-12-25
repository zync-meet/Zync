import { useSearchParams } from 'react-router-dom';
import { LogOut } from 'lucide-react';
import { DeleteAccountCard } from '@/components/settings/DeleteAccountCard';
import { GitHubCard } from '@/components/settings/GitHubCard';
import { GoogleCalendarCard } from '@/components/settings/GoogleCalendarCard';
import { PasswordCard } from '@/components/settings/PasswordCard';
import { PinCard } from '@/components/settings/PinCard';
import { PreferencesCard } from '@/components/settings/PreferencesCard';
import { ProfileCard } from '@/components/settings/ProfileCard';
import { SupportCard } from '@/components/settings/SupportCard';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useMe, type UserData } from '@/hooks/useMe';
import { signOutAndClearState } from '@/lib/auth-signout';
import { auth } from '@/lib/firebase';

const TABS = { profile: 'My profile', preferences: 'Preferences', integrations: 'Integrations', support: 'Support', security: 'Security' };

const logOut = async () => {
  await signOutAndClearState(auth).catch(console.error);
  window.location.href = '/login';
};

/** Settings on the computer and on the phone. The landing page shows it with a made-up person. */
export default function SettingsView({ mockMe }: { mockMe?: UserData }) {
  const { data, isLoading, refetch } = useMe();
  const [params, setParams] = useSearchParams();
  const me = mockMe || data;

  if (!me) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-sm text-muted-foreground">
        {isLoading ? 'Loading settings...' : <>Your settings could not be loaded.<Button variant="outline" size="sm" onClick={() => refetch()}>Try again</Button></>}
      </div>
    );
  }

  // Google comes back from its own page with a "state" in the address.
  const asked = params.get('tab') || (params.has('state') ? 'integrations' : 'profile');
  const tabs = mockMe ? { defaultValue: 'profile' } : {
    value: asked in TABS ? asked : 'profile',
    onValueChange: (tab: string) => setParams({ tab }, { replace: true }),
  };

  return (
    <div className="flex-1 h-full overflow-y-auto bg-transparent p-4 pb-28 md:p-8">
      <Tabs {...tabs} className="mx-auto w-full max-w-4xl space-y-6">
        <div className="w-full overflow-x-auto pb-1 scrollbar-thin">
          <TabsList className="bg-card/50 backdrop-blur-xl border border-border/10 inline-flex w-max min-w-full sm:min-w-0 whitespace-nowrap">
            {Object.entries(TABS).map(([value, label]) => <TabsTrigger key={value} value={value} className="shrink-0">{label}</TabsTrigger>)}
          </TabsList>
        </div>
        <div inert={!!mockMe}>
          <TabsContent value="profile"><ProfileCard me={me} /></TabsContent>
          <TabsContent value="preferences"><PreferencesCard /></TabsContent>
          <TabsContent value="integrations" className="space-y-4">
            <GitHubCard />
            <GoogleCalendarCard />
          </TabsContent>
          <TabsContent value="support"><SupportCard me={me} /></TabsContent>
          <TabsContent value="security" className="space-y-6">
            <PasswordCard />
            <PinCard />
            <Button variant="outline" className="w-full" onClick={logOut}><LogOut className="mr-2 h-4 w-4" />Log out</Button>
            <DeleteAccountCard />
          </TabsContent>
        </div>
      </Tabs>
    </div>
  );
}
