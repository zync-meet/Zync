import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { updateProfile } from 'firebase/auth';
import { Camera, Check, ChevronsUpDown, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import ProfilePhotoCropper from '@/components/ProfilePhotoCropper';
import type { UserData } from '@/hooks/useMe';
import { apiRequest } from '@/lib/api-request';
import { auth } from '@/lib/firebase';
import { API_BASE_URL, cn, getFullUrl, getUserInitials } from '@/lib/utils';
import { countries } from './countries';

const FIELDS = ['displayName', 'firstName', 'lastName', 'phoneNumber', 'country', 'countryCode'] as const;
type Field = (typeof FIELDS)[number];
const valuesOf = (me: Partial<UserData>) => Object.fromEntries(FIELDS.map((field) => [field, me[field] || ''])) as Record<Field, string>;

const MAX_PHOTO_MB = 10;

const uploadPhoto = async (photo: Blob): Promise<string> => {
  const body = new FormData();
  body.append('file', photo, 'profile.jpg');
  const response = await fetch(`${API_BASE_URL}/api/upload/profile-photo`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${await auth.currentUser?.getIdToken()}` },
    body,
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) { throw new Error(data?.message || 'The photo could not be uploaded'); }
  return data.photoURL;
};

export const ProfileCard = ({ me }: { me: UserData }) => {
  const queryClient = useQueryClient();
  const [form, setForm] = useState(() => valuesOf(me));
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [choosingCountry, setChoosingCountry] = useState(false);
  const [photo, setPhoto] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const saved = valuesOf(me);
  const savedKey = JSON.stringify(saved);
  // Only a real change on the server replaces what is being typed here.
  useEffect(() => setForm(JSON.parse(savedKey)), [savedKey]);
  const changes = Object.fromEntries(FIELDS.filter((field) => form[field].trim() !== saved[field]).map((field) => [field, form[field].trim()]));
  const set = (values: Partial<Record<Field, string>>) => setForm((current) => ({ ...current, ...values }));
  const country = countries.find(({ dial_code }) => dial_code === form.countryCode);

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    setSaving(true);
    try {
      await apiRequest(`/api/users/${me.uid}`, { method: 'PUT', body: changes });
      if (changes.displayName && auth.currentUser) {
        await updateProfile(auth.currentUser, { displayName: changes.displayName }).catch(console.warn);
      }
      await queryClient.invalidateQueries({ queryKey: ['me'] });
      toast.success('Your profile is saved');
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const choosePhoto = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) { return; }
    if (!file.type.startsWith('image/')) {
      toast.error('Please choose a picture.');
      return;
    }
    if (file.size > MAX_PHOTO_MB * 1024 * 1024) {
      toast.error(`This picture is larger than ${MAX_PHOTO_MB} MB.`);
      return;
    }
    const reader = new FileReader();
    reader.onload = () => setPhoto(reader.result as string);
    reader.onerror = () => toast.error('This file could not be read.');
    reader.readAsDataURL(file);
  };

  const savePhoto = async (cropped: Blob) => {
    setPhoto(null);
    setUploading(true);
    try {
      const photoURL = await uploadPhoto(cropped);
      if (auth.currentUser) { await updateProfile(auth.currentUser, { photoURL }).catch(console.warn); }
      await queryClient.invalidateQueries({ queryKey: ['me'] });
      toast.success('Your new photo is saved');
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setUploading(false);
    }
  };

  return (
    <Card className="bg-card/50 border-border/10 backdrop-blur-xl">
      <CardHeader>
        <CardTitle>Personal information</CardTitle>
        <CardDescription>{me.email}</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={save} className="space-y-4">
          <div className="flex flex-col items-center gap-2 mb-6">
            <button type="button" aria-label="Change your photo" className="relative group rounded-full" disabled={uploading} onClick={() => fileInput.current?.click()}>
              <Avatar className="w-24 h-24 border-2 border-border">
                <AvatarImage src={getFullUrl(me.photoURL)} alt="" />
                <AvatarFallback className="text-2xl">{getUserInitials(me)}</AvatarFallback>
              </Avatar>
              <span className={cn('absolute inset-0 bg-black/50 rounded-full flex items-center justify-center transition-opacity', !uploading && 'opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100')}>
                {uploading ? <Loader2 className="w-8 h-8 text-white animate-spin" /> : <Camera className="w-8 h-8 text-white" />}
              </span>
            </button>
            <input type="file" ref={fileInput} className="hidden" accept="image/*" aria-label="Photo" onChange={choosePhoto} />
            <p className="text-xs text-muted-foreground">{uploading ? 'Uploading...' : 'Tap to change your photo'}</p>
          </div>
          <ProfilePhotoCropper open={!!photo} imageSrc={photo || ''} onClose={() => setPhoto(null)} onCropComplete={savePhoto} />

          <div className="space-y-2">
            <Label htmlFor="display-name">Display name</Label>
            <Input id="display-name" value={form.displayName} maxLength={80} required pattern=".*\S.*" onChange={(event) => set({ displayName: event.target.value })} />
            <p className="text-[0.8rem] text-muted-foreground">This is the name that other people see.</p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="first-name">First name</Label>
              <Input id="first-name" value={form.firstName} maxLength={80} autoComplete="given-name" onChange={(event) => set({ firstName: event.target.value })} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="last-name">Last name</Label>
              <Input id="last-name" value={form.lastName} maxLength={80} autoComplete="family-name" onChange={(event) => set({ lastName: event.target.value })} />
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="phone-number">Phone number</Label>
            <div className="flex gap-2">
              <Popover open={choosingCountry} onOpenChange={setChoosingCountry}>
                <PopoverTrigger asChild>
                  <Button variant="outline" role="combobox" aria-label="Country" aria-expanded={choosingCountry} className="w-32 justify-between shrink-0">
                    {country ? `${country.flag} ${country.dial_code}` : 'Country'}
                    <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-[250px] p-0">
                  <Command>
                    <CommandInput placeholder="Search country..." />
                    <CommandList>
                      <CommandEmpty>No country found.</CommandEmpty>
                      <CommandGroup>
                        {countries.map(({ code, name, dial_code, flag }) => (
                          <CommandItem key={code} value={name} onSelect={() => { set({ country: name, countryCode: dial_code }); setChoosingCountry(false); }}>
                            <Check className={cn('mr-2 h-4 w-4', form.countryCode === dial_code ? 'opacity-100' : 'opacity-0')} />
                            {flag} {name}
                          </CommandItem>
                        ))}
                      </CommandGroup>
                    </CommandList>
                  </Command>
                </PopoverContent>
              </Popover>
              <Input id="phone-number" type="tel" inputMode="tel" autoComplete="tel-national" maxLength={15} value={form.phoneNumber} onChange={(event) => set({ phoneNumber: event.target.value.replace(/\D/g, '') })} />
            </div>
          </div>
          <div className="flex justify-end pt-4">
            <Button type="submit" disabled={saving || !Object.keys(changes).length}>{saving ? 'Saving...' : 'Save changes'}</Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
};
