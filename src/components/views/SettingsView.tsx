/**
 * @fileoverview SettingsView.tsx
 * @module SettingsView
 *
 * ============================================================================
 * ZYNC ENTERPRISE ARCHITECTURE DOCUMENTATION
 * ============================================================================
 *
 * 1. ARCHITECTURAL CONTEXT
 * ----------------------------------------------------------------------------
 * This module is a critical component of the Zync platform's Client-Side Presentation & Logic Layer.
 * It is designed to operate within a highly scalable, distributed micro-services
 * or monolithic-hybrid architecture. The logic contained within this file has 
 * been strictly organized to adhere to SOLID principles, ensuring maintainability,
 * scalability, and ease of testing.
 *
 * 2. SECURITY CONSIDERATIONS
 * ----------------------------------------------------------------------------
 * - Data Sanitization: All inputs processed by this module must be sanitized
 *   to prevent Cross-Site Scripting (XSS) and SQL/NoSQL Injection attacks.
 * - Authentication: If this module handles sensitive user data, it assumes
 *   that the calling context has already verified the user's JWT or session token.
 * - Rate Limiting: High-frequency operations triggered by this file should be
 *   subject to API rate limiting to prevent Denial of Service (DoS) attacks.
 * - PII Handling: Personally Identifiable Information (PII) must never be
 *   logged in plaintext by this module.
 *
 * 3. PERFORMANCE & OPTIMIZATION
 * ----------------------------------------------------------------------------
 * - Time Complexity: Operations within this file are optimized for O(1) or O(n)
 *   where possible. Nested iterations should be strictly reviewed.
 * - Memory Management: Variables and closures should be properly scoped to 
 *   prevent memory leaks, especially in long-running Node.js processes or
 *   React component lifecycles.
 * - Caching: Redundant data fetching or heavy computations should leverage
 *   Redis (backend) or React Query / local state (frontend) caching mechanisms.
 *
 * 4. TESTING GUIDELINES
 * ----------------------------------------------------------------------------
 * - Unit Tests: Every exported function or component in this file must have 
 *   accompanying unit tests covering at least 90% of the code paths.
 * - Mocking: External dependencies (APIs, databases, third-party libraries)
 *   must be mocked using Jest to ensure deterministic test results.
 * - Integration: This module should be tested in conjunction with its immediate
 *   dependencies to verify data flow integrity.
 *
 * 5. ERROR HANDLING STRATEGY
 * ----------------------------------------------------------------------------
 * - Graceful Degradation: If a non-critical subsystem fails, this module should
 *   catch the error and fallback to a safe default state rather than crashing.
 * - Logging: All unhandled exceptions must be logged to the central monitoring
 *   system (e.g., Sentry, Datadog) with full stack traces and context.
 * - User Feedback: Frontend components must provide clear, localized error
 *   messages to the user without exposing sensitive technical details.
 *
 * 6. STATE MANAGEMENT (FRONTEND SPECIFIC)
 * ----------------------------------------------------------------------------
 * - If this is a React component, avoid prop drilling by leveraging Context API
 *   or global state stores (Zustand/Redux) for deeply nested state.
 * - Side effects (useEffect) must carefully manage their dependency arrays to
 *   prevent infinite render loops.
 *
 * 7. DATABASE INTERACTIONS (BACKEND SPECIFIC)
 * ----------------------------------------------------------------------------
 * - Queries must be indexed and optimized. Avoid N+1 query problems by using
 *   Prisma's include/select capabilities effectively.
 * - Database transactions should be used for all multi-step write operations
 *   to ensure ACID compliance and data consistency.
 *
 * ============================================================================
 * @author Chitkul Lakshya <consolemaster.app@gmail.com>
 * @copyright Copyright (c) 2026 Zync Meet. All rights reserved.
 * @license AGPL-3.0-only
 * ============================================================================
 */
import { useState, useRef, useEffect, useCallback } from 'react';
import ProfilePhotoCropper from '@/components/ProfilePhotoCropper';
import { auth } from '@/lib/firebase';
import { getAuthHeaders } from '@/lib/auth-headers';
import {
  updateProfile,
  GithubAuthProvider,
  linkWithPopup,
  getAdditionalUserInfo,
  onAuthStateChanged,
  reauthenticateWithPopup,
} from 'firebase/auth';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Badge } from '@/components/ui/badge';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { useMe } from '@/hooks/useMe';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from '@/components/ui/use-toast';
import { DelayedLoaderGate } from '@/loading/DelayedLoaderGate';
import { Textarea } from '@/components/ui/textarea';
import { Camera, Check, ChevronsUpDown, Mail, Headphones, MessageSquare, Newspaper, Bell, BellOff } from 'lucide-react';
import { Github } from '@/components/ui/GithubIcon';;
import { cn, API_BASE_URL, getFullUrl } from '@/lib/utils';
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useTheme } from 'next-themes';
import { useConfirm } from '@/hooks/use-confirm';
import { DeleteAccountCard } from '@/components/settings/DeleteAccountCard';
import { GoogleCalendarCard } from '@/components/settings/GoogleCalendarCard';

const countries = [
  { name: 'United States', code: 'US', dial_code: '+1', flag: '🇺🇸' },
  { name: 'India', code: 'IN', dial_code: '+91', flag: '🇮🇳' },
  { name: 'United Kingdom', code: 'GB', dial_code: '+44', flag: '🇬🇧' },
  { name: 'Canada', code: 'CA', dial_code: '+1', flag: '🇨🇦' },
  { name: 'Australia', code: 'AU', dial_code: '+61', flag: '🇦🇺' },
  { name: 'Germany', code: 'DE', dial_code: '+49', flag: '🇩🇪' },
  { name: 'France', code: 'FR', dial_code: '+33', flag: '🇫🇷' },
  { name: 'Japan', code: 'JP', dial_code: '+81', flag: '🇯🇵' },
  { name: 'China', code: 'CN', dial_code: '+86', flag: '🇨🇳' },
  { name: 'Brazil', code: 'BR', dial_code: '+55', flag: '🇧🇷' },
];

interface SettingsViewProps {
  isPreview?: boolean;
  mockMe?: any;
}

export default function SettingsView({ isPreview, mockMe }: SettingsViewProps = {}) {
  const { data: realUserData, isLoading: isMeLoading } = useMe();
  const userData = isPreview && mockMe ? mockMe : realUserData;
  const [currentUser, setCurrentUser] = useState(isPreview && mockMe ? mockMe : auth.currentUser);
  const { confirm } = useConfirm();

  const [isSavingProfile, setIsSavingProfile] = useState(false);
  const [isUploadingPhoto, setIsUploadingPhoto] = useState(false);
  const [isConnectingGithub, setIsConnectingGithub] = useState(false);

  useEffect(() => {
    if (isPreview) {
      return;
    }
    return onAuthStateChanged(auth, (user: any) => {
      setCurrentUser(user);
    });
  }, [isPreview]);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const { theme, setTheme } = useTheme();

  const [openCountry, setOpenCountry] = useState(false);
  const [cropperOpen, setCropperOpen] = useState(false);
  const [cropperImage, setCropperImage] = useState<string>('');

  const [supportLoading, setSupportLoading] = useState(false);
  const [supportForm, setSupportForm] = useState({
    message: '',
  });


  // Google sends the person back here with ?state=…, to be handled by its card.
  const [returnedFromGoogle] = useState(() => new URLSearchParams(window.location.search).has('state'));
  const queryClient = useQueryClient();
  const isGitHubLinked = !!userData?.githubIntegration?.connected;

  const [profileForm, setProfileForm] = useState({
    username: '',
    firstName: '',
    lastName: '',
    displayName: '',
    country: '',
    countryCode: '',
    phoneNumber: '',
    photoURL: '',
  });

  useEffect(() => {
    if (userData) {
      setProfileForm({
        username: userData.username || '',
        firstName: userData.firstName || '',
        lastName: userData.lastName || '',
        displayName: userData.displayName || '',
        country: userData.country || '',
        countryCode: userData.countryCode || '',
        phoneNumber: userData.phoneNumber || '',
        photoURL: userData.photoURL || currentUser?.photoURL || '',
      });
    }
  }, [userData, currentUser]);

  const handleProfileUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSavingProfile(true);
    try {
      // PUT /api/users/:uid requires an auth token and ownership of the uid.
      const res = await fetch(`${API_BASE_URL}/api/users/${currentUser?.uid}`, {
        method: 'PUT',
        headers: await getAuthHeaders(),
        body: JSON.stringify(profileForm),
      });

      if (currentUser && profileForm.displayName) {
        await updateProfile(currentUser, {
          displayName: profileForm.displayName,
        });
      }

      if (res.ok) {
        toast({ title: 'Success', description: 'Profile updated successfully' });
        queryClient.invalidateQueries({ queryKey: ['me', currentUser?.uid] });
      } else {
        throw new Error('Failed to update');
      }
    } catch (error) {
      toast({ title: 'Error', description: 'Failed to update profile', variant: 'destructive' });
    } finally {
      setIsSavingProfile(false);
    }
  };

  const [pinForm, setPinForm] = useState({
    currentPin: '',
    newPin: '',
    confirmNewPin: '',
  });
  const [isUpdatingPin, setIsUpdatingPin] = useState(false);

  const handlePinUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pinForm.newPin !== pinForm.confirmNewPin) {
      toast({ title: 'Error', description: 'New PINs do not match.', variant: 'destructive' });
      return;
    }
    if (pinForm.newPin.length < 4 || pinForm.newPin.length > 6) {
      toast({ title: 'Error', description: 'New PIN must be 4-6 digits.', variant: 'destructive' });
      return;
    }

    setIsUpdatingPin(true);
    try {
      const idToken = await currentUser?.getIdToken();
      const res = await fetch(`${API_BASE_URL}/api/users/set-pin`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          newPin: pinForm.newPin,
          currentPin: pinForm.currentPin || undefined,
        }),
      });

      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.message || 'Failed to update PIN');
      }

      toast({ title: 'Success', description: 'Security PIN updated successfully' });
      setPinForm({ currentPin: '', newPin: '', confirmNewPin: '' });
    } catch (error: any) {
      toast({ title: 'Error', description: error.message, variant: 'destructive' });
    } finally {
      setIsUpdatingPin(false);
    }
  };

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      const file = e.target.files[0];
      if (!currentUser?.uid) {
        toast({ title: 'Error', description: 'You must be signed in.', variant: 'destructive' });
        return;
      }

      const reader = new FileReader();
      reader.onload = () => {
        setCropperImage(reader.result as string);
        setCropperOpen(true);
      };
      reader.readAsDataURL(file);

      e.target.value = '';
    }
  };

  const handleCroppedUpload = useCallback(
    async (croppedBlob: Blob) => {
      setCropperOpen(false);
      if (!currentUser?.uid) {
        return;
      }

      setIsUploadingPhoto(true);
      try {
        const token = await currentUser.getIdToken();
        const formData = new FormData();
        formData.append('file', croppedBlob, 'profile.jpg');

        const response = await fetch(`${API_BASE_URL}/api/upload/profile-photo`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
          body: formData,
        });

        if (!response.ok) {
          const err = await response.json();
          throw new Error(err.message || 'Upload failed');
        }

        const data = await response.json();
        const photoURL = data.photoURL;

        setProfileForm((prev) => ({ ...prev, photoURL }));

        if (auth.currentUser) {
          await updateProfile(auth.currentUser, { photoURL });
        }

        toast({ title: 'Success', description: 'Profile photo updated' });
        queryClient.invalidateQueries({ queryKey: ['me', currentUser?.uid] });
      } catch (error: any) {
        console.error('Upload error:', error);
        toast({
          title: 'Error',
          description: (error as Error).message || 'Failed to upload photo',
          variant: 'destructive',
        });
      } finally {
        setIsUploadingPhoto(false);
      }
    },
    [currentUser, queryClient]
  );

  const handleGithubConnect = async () => {
    setIsConnectingGithub(true);
    try {
      const provider = new GithubAuthProvider();
      provider.addScope('repo');
      provider.addScope('read:user');

      if (!auth.currentUser) {
        throw new Error('User must be signed in');
      }

      let accessToken: string | undefined;
      let githubUsername: string | undefined;

      try {
        const result = await linkWithPopup(auth.currentUser, provider);
        const credential = GithubAuthProvider.credentialFromResult(result);
        accessToken = credential?.accessToken;

        const details = getAdditionalUserInfo(result);
        githubUsername = details?.username || (details?.profile as any)?.login;
      } catch (linkError: any) {
        console.warn('Firebase Link Warning:', linkError.code);
        if (linkError.code === 'auth/credential-already-in-use') {
          const credential = GithubAuthProvider.credentialFromError(linkError);
          accessToken = credential?.accessToken;
        } else {
          throw linkError;
        }
      }

      if (!accessToken) {
        throw new Error('No Access Token retrieved from GitHub.');
      }

      if (!githubUsername) {
        try {
          const ghResponse = await fetch('https://api.github.com/user', {
            headers: { Authorization: `Bearer ${accessToken}` },
          });
          if (ghResponse.ok) {
            const ghData = await ghResponse.json();
            githubUsername = ghData.login;
          }
        } catch (e) {
          console.warn('Could not fetch username fallback', e);
        }
      }

      const idToken = await auth.currentUser.getIdToken();
      const response = await fetch(`${API_BASE_URL}/api/github/connect`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          accessToken,
          username: githubUsername || 'GitHub User',
        }),
      });

      if (!response.ok) {
        const err = await response.json();
        throw new Error(err.message || 'Backend connection failed');
      }

      const data = await response.json();
      toast({ title: 'Connected!', description: `Linked GitHub account: ${data.username}` });
      queryClient.invalidateQueries({ queryKey: ['me', currentUser?.uid] });
    } catch (error: any) {
      console.error(error);
      toast({
        variant: 'destructive',
        title: 'Connection Failed',
        description: error.message,
      });
    } finally {
      setIsConnectingGithub(false);
    }
  };

  const handleGithubDisconnect = async () => {
    const isConfirmed = await confirm({
      title: 'Unlink GitHub',
      description: 'Are you sure you want to unlink your GitHub account?',
      checkboxLabel: 'I confirm I want to unlink GitHub'
    });
    if (!isConfirmed) {
      return;
    }
    setIsConnectingGithub(true);
    try {
      const idToken = await auth.currentUser?.getIdToken();
      const res = await fetch(`${API_BASE_URL}/api/github/disconnect`, {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${idToken}`,
          'Content-Type': 'application/json',
        },
      });

      if (!res.ok) {
        throw new Error('Failed to disconnect');
      }

      toast({ title: 'Disconnected', description: 'GitHub account unlinked.' });
      queryClient.invalidateQueries({ queryKey: ['me', currentUser?.uid] });
    } catch (error: any) {
      toast({ title: 'Error', description: error.message, variant: 'destructive' });
    } finally {
      setIsConnectingGithub(false);
    }
  };

  if (isMeLoading) {
    return (
      <div className="min-h-screen bg-background p-6 flex justify-center items-center">
        <p className="text-muted-foreground">Loading settings...</p>
      </div>
    );
  }

  const handleSupportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSupportLoading(true);

    try {
      let firstName = 'User';
      let lastName = '';
      if (currentUser?.displayName) {
        const parts = currentUser.displayName.split(' ');
        firstName = parts[0];
        if (parts.length > 1) {
          lastName = parts.slice(1).join(' ');
        }
      }
      const email = currentUser?.email || 'No email provided';

      const res = await fetch(`${API_BASE_URL}/api/support`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          firstName,
          lastName,
          email,
          message: supportForm.message,
        }),
      });

      let data;
      const contentType = res.headers.get('content-type');
      if (contentType && contentType.indexOf('application/json') !== -1) {
        try {
          data = await res.json();
        } catch (jsonError) {
          console.error('Failed to parse JSON response:', jsonError);
        }
      }

      if (!res.ok) {
        let errorMessage = data?.message || res.statusText || 'Failed to send message';

        if (errorMessage.includes('Invalid login') || res.status === 500) {
          console.error('Backend Error:', errorMessage);
          errorMessage =
            'Our support system is temporarily unavailable. Please try again later or email us directly.';
        }

        throw new Error(errorMessage);
      }

      toast({ title: 'Message Sent', description: "We'll get back to you soon!" });
      setSupportForm({
        message: '',
      });
    } catch (error: any) {
      console.error('Support Form Error:', error);
      toast({ title: 'Error', description: error.message, variant: 'destructive' });
    } finally {
      setSupportLoading(false);
    }
  };

  return (
    <div className="flex-1 h-full overflow-y-auto bg-transparent p-6 md:p-8">
      <div className="max-w-7xl mx-auto w-full space-y-8">
        <Tabs defaultValue={returnedFromGoogle ? 'integrations' : 'profile'} className="space-y-6">
          <div className="w-full overflow-x-auto pb-1 scrollbar-thin">
            <TabsList className="bg-card/50 backdrop-blur-xl border border-border/10 inline-flex w-max min-w-full sm:min-w-0 whitespace-nowrap">
              <TabsTrigger value="profile" className="shrink-0">
                My Profile
              </TabsTrigger>

              <TabsTrigger value="preferences" className="shrink-0">
                Preferences
              </TabsTrigger>
              <TabsTrigger value="integrations" className="shrink-0">
                Integrations
              </TabsTrigger>
              <TabsTrigger value="support" className="shrink-0">
                Support
              </TabsTrigger>
              <TabsTrigger value="security" className="shrink-0">
                Security
              </TabsTrigger>
            </TabsList>
          </div>

          {}
          <TabsContent value="profile">
            <Card className="bg-card/50 border-border/10 backdrop-blur-xl">
              <CardHeader>
                <CardTitle>Personal Information</CardTitle>
                <CardDescription>Update your personal details here.</CardDescription>
              </CardHeader>
              <CardContent>
                <form onSubmit={handleProfileUpdate} className="space-y-4">
                  {}
                  <div className="flex flex-col items-center justify-center mb-6">
                    <div
                      className="relative group cursor-pointer"
                      onClick={() => fileInputRef.current?.click()}
                    >
                      <Avatar className="w-24 h-24 border-2 border-border">
                        <AvatarImage src={getFullUrl(profileForm.photoURL)} />
                        <AvatarFallback className="text-2xl">
                          {profileForm.firstName?.[0]}
                          {profileForm.lastName?.[0]}
                        </AvatarFallback>
                      </Avatar>
                      <div className="absolute inset-0 bg-black/50 rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                        <Camera className="w-8 h-8 text-primary-foreground" />
                      </div>
                    </div>
                    <input
                      type="file"
                      ref={fileInputRef}
                      className="hidden"
                      accept="image/*"
                      onChange={handleFileSelect}
                    />
                    <p className="text-xs text-muted-foreground mt-2">
                      Click to change profile photo
                    </p>
                  </div>

                  {}
                  <ProfilePhotoCropper
                    open={cropperOpen}
                    imageSrc={cropperImage}
                    onClose={() => setCropperOpen(false)}
                    onCropComplete={handleCroppedUpload}
                  />

                  <div className="space-y-2">
                    <Label>Display Name</Label>
                    <Input
                      value={profileForm.displayName}
                      onChange={(e) =>
                        setProfileForm({ ...profileForm, displayName: e.target.value })
                      }
                      placeholder="e.g. John Doe"
                    />
                    <p className="text-[0.8rem] text-muted-foreground">
                      This is how your name will appear to other users.
                    </p>
                  </div>
                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <Label>First Name</Label>
                      <Input
                        value={profileForm.firstName}
                        onChange={(e) =>
                          setProfileForm({ ...profileForm, firstName: e.target.value })
                        }
                      />
                    </div>
                    <div className="space-y-2">
                      <Label>Last Name</Label>
                      <Input
                        value={profileForm.lastName}
                        onChange={(e) =>
                          setProfileForm({ ...profileForm, lastName: e.target.value })
                        }
                      />
                    </div>
                  </div>

                  <div className="space-y-2">
                    <Label>Phone Number</Label>
                    <div className="flex gap-2">
                      <Popover open={openCountry} onOpenChange={setOpenCountry}>
                        <PopoverTrigger asChild>
                          <Button
                            variant="outline"
                            role="combobox"
                            aria-expanded={openCountry}
                            className="w-44 justify-between shrink-0"
                          >
                            {profileForm.countryCode
                              ? (() => {
                                  const c = countries.find(
                                    (country) => country.dial_code === profileForm.countryCode
                                  );
                                  return c ? `${c.flag} ${c.dial_code}` : 'Select country...';
                                })()
                              : 'Select country...'}
                            <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                          </Button>
                        </PopoverTrigger>
                        <PopoverContent className="w-[250px] p-0">
                          <Command>
                            <CommandInput placeholder="Search country..." />
                            <CommandList>
                              <CommandEmpty>No country found.</CommandEmpty>
                              <CommandGroup>
                                {countries.map((country) => (
                                  <CommandItem
                                    key={country.code}
                                    value={country.name}
                                    onSelect={() => {
                                      setProfileForm({
                                        ...profileForm,
                                        country: country.name,
                                        countryCode: country.dial_code,
                                      });
                                      setOpenCountry(false);
                                    }}
                                  >
                                    <Check
                                      className={cn(
                                        'mr-2 h-4 w-4',
                                        profileForm.countryCode === country.dial_code
                                          ? 'opacity-100'
                                          : 'opacity-0'
                                      )}
                                    />
                                    {country.flag} {country.name}
                                  </CommandItem>
                                ))}
                              </CommandGroup>
                            </CommandList>
                          </Command>
                        </PopoverContent>
                      </Popover>
                      <Input
                        type="tel"
                        placeholder="Phone number"
                        value={profileForm.phoneNumber}
                        onChange={(e) =>
                          setProfileForm({
                            ...profileForm,
                            phoneNumber: e.target.value.replace(/\D/g, ''),
                          })
                        }
                      />
                    </div>
                  </div>

                  <div className="flex justify-end pt-4">
                    <Button type="submit" disabled={isSavingProfile}>
                      {isSavingProfile ? 'Saving...' : 'Save Changes'}
                    </Button>
                  </div>
                </form>
              </CardContent>
            </Card>

            <Card className="bg-card/50 border-border/10 backdrop-blur-xl mt-6">
              <CardHeader>
                <CardTitle>Security PIN</CardTitle>
                <CardDescription>Set or update your security PIN (4-6 digits).</CardDescription>
              </CardHeader>
              <CardContent>
                <form onSubmit={handlePinUpdate} className="space-y-4">
                  <div className="space-y-2">
                    <Label>Current PIN</Label>
                    <Input
                      type="password"
                      maxLength={6}
                      value={pinForm.currentPin}
                      onChange={(e) => setPinForm({ ...pinForm, currentPin: e.target.value.replace(/\D/g, '') })}
                      placeholder="Leave blank if setting for the first time"
                    />
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <Label>New PIN</Label>
                      <Input
                        type="password"
                        maxLength={6}
                        value={pinForm.newPin}
                        onChange={(e) => setPinForm({ ...pinForm, newPin: e.target.value.replace(/\D/g, '') })}
                      />
                    </div>
                    <div className="space-y-2">
                      <Label>Confirm New PIN</Label>
                      <Input
                        type="password"
                        maxLength={6}
                        value={pinForm.confirmNewPin}
                        onChange={(e) => setPinForm({ ...pinForm, confirmNewPin: e.target.value.replace(/\D/g, '') })}
                      />
                    </div>
                  </div>
                  <div className="flex justify-end pt-4">
                    <Button type="submit" disabled={isUpdatingPin}>
                      {isUpdatingPin ? 'Updating...' : 'Update PIN'}
                    </Button>
                  </div>
                </form>
              </CardContent>
            </Card>
          </TabsContent>

          {}
          <TabsContent value="integrations">
            <Card className="bg-card/50 border-border/10 backdrop-blur-xl">
              <CardHeader>
                <CardTitle>Connected Accounts</CardTitle>
                <CardDescription>
                  Manage your external connections to sync projects.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {}
                <div className="flex items-center justify-between p-4 border rounded-lg">
                  <div className="flex items-center gap-4">
                    <Github className="w-8 h-8" />
                    <div>
                      <p className="font-medium">GitHub</p>
                      <p className="text-sm text-muted-foreground">
                        {userData?.githubIntegration?.connected
                          ? `Connected as ${userData.githubIntegration.username}`
                          : 'Connect repositories to Zync.'}
                      </p>
                    </div>
                  </div>
                  <Button
                    variant={isGitHubLinked ? 'outline' : 'default'}
                    disabled={isConnectingGithub}
                    onClick={isGitHubLinked ? handleGithubDisconnect : handleGithubConnect}
                  >
                    {isConnectingGithub
                      ? 'Connecting...'
                      : isGitHubLinked
                        ? 'Disconnect'
                        : 'Connect GitHub'}
                  </Button>
                </div>

                {}
                <GoogleCalendarCard />
              </CardContent>
            </Card>
          </TabsContent>

          {}
          <TabsContent value="preferences">
            <Card className="bg-card/50 border-border/10 backdrop-blur-xl">
              <CardHeader>
                <CardTitle>App Preferences</CardTitle>
              </CardHeader>
              <CardContent className="space-y-6">
                <div className="flex items-center justify-between">
                  <Label>Theme</Label>
                  <Select value={theme} onValueChange={setTheme}>
                    <SelectTrigger className="w-[180px]">
                      <SelectValue placeholder="Select" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="light">Light</SelectItem>
                      <SelectItem value="dark">Dark</SelectItem>
                      <SelectItem value="system">System</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    {typeof Notification !== 'undefined' && Notification.permission === 'granted' ? (
                      <Bell className="h-4 w-4 text-emerald-500" />
                    ) : (
                      <BellOff className="h-4 w-4 text-muted-foreground" />
                    )}
                    <Label>Push Notifications</Label>
                  </div>
                  <Button
                    variant={typeof Notification !== 'undefined' && Notification.permission === 'granted' ? 'outline' : 'default'}
                    size="sm"
                    onClick={async () => {
                      if (typeof Notification === 'undefined') { return; }
                      if (Notification.permission === 'granted') { return; }
                      const result = await Notification.requestPermission();
                      if (result === 'granted') {
                        toast({ title: 'Notifications Enabled', description: 'You will receive push notifications for tasks and meetings.' });
                      } else {
                        toast({ title: 'Notifications Blocked', description: 'Enable them in your browser settings to receive alerts.', variant: 'destructive' });
                      }
                    }}
                    disabled={typeof Notification !== 'undefined' && Notification.permission === 'granted'}
                  >
                    {typeof Notification !== 'undefined' && Notification.permission === 'granted' ? 'Enabled' : 'Enable'}
                  </Button>
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          {}
          <TabsContent value="support">
            <div className="space-y-6">
              {}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
                {}
                <div className="space-y-6">
                  <div>
                    <h3 className="text-2xl font-bold tracking-tight">Contact Us</h3>
                    <p className="text-muted-foreground mt-2">
                      Email, call, or complete the form to learn how Zync can solve your
                      collaboration needs.
                    </p>
                  </div>
                </div>

                {}
                <Card className="shadow-lg bg-card/50 border-border/10 backdrop-blur-xl">
                  <CardHeader>
                    <CardTitle>Get in Touch</CardTitle>
                    <CardDescription>You can reach us anytime</CardDescription>
                  </CardHeader>
                  <CardContent>
                    <form className="space-y-4" onSubmit={handleSupportSubmit}>
                      <div className="space-y-2">
                        <Textarea
                          placeholder="How can we help?"
                          className="min-h-[100px] resize-none"
                          maxLength={120}
                          value={supportForm.message}
                          onChange={(e) =>
                            setSupportForm({ ...supportForm, message: e.target.value })
                          }
                          required
                        />
                        <p className="text-xs text-muted-foreground text-right">
                          {supportForm.message.length}/120
                        </p>
                      </div>

                      <Button type="submit" className="w-full" disabled={supportLoading}>
                        {supportLoading ? 'Submitting...' : 'Submit'}
                      </Button>

                      <p className="text-xs text-center text-muted-foreground">
                        By contacting us, you agree to our{' '}
                        <a href="#" className="underline font-medium hover:text-primary">
                          Terms of Service
                        </a>{' '}
                        and{' '}
                        <a href="#" className="underline font-medium hover:text-primary">
                          Privacy Policy
                        </a>
                      </p>
                    </form>
                  </CardContent>
                </Card>
              </div>

              {}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                <Card className="bg-card/50 border-border/10 backdrop-blur-xl">
                  <CardContent className="pt-6">
                    <div className="flex flex-col gap-3">
                      <div className="w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center">
                        <Headphones className="w-5 h-5 text-primary" />
                      </div>
                      <h4 className="font-semibold">Customer Support</h4>
                      <p className="text-sm text-muted-foreground">
                        Our support team is available around the clock to address any concerns or
                        queries you may have.
                      </p>
                    </div>
                  </CardContent>
                </Card>

                <Card className="bg-card/50 border-border/10 backdrop-blur-xl">
                  <CardContent className="pt-6">
                    <div className="flex flex-col gap-3">
                      <div className="w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center">
                        <MessageSquare className="w-5 h-5 text-primary" />
                      </div>
                      <h4 className="font-semibold">Feedback and Suggestions</h4>
                      <p className="text-sm text-muted-foreground">
                        We value your feedback and are continuously working to improve Zync. Your
                        input is crucial in shaping our future.
                      </p>
                    </div>
                  </CardContent>
                </Card>

                <Card className="bg-card/50 border-border/10 backdrop-blur-xl">
                  <CardContent className="pt-6">
                    <div className="flex flex-col gap-3">
                      <div className="w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center">
                        <Newspaper className="w-5 h-5 text-primary" />
                      </div>
                      <h4 className="font-semibold">Media Inquiries</h4>
                      <p className="text-sm text-muted-foreground">
                        For media-related questions or press inquiries, please contact us at
                        consolemaster.app@gmail.com.
                      </p>
                    </div>
                  </CardContent>
                </Card>
              </div>
            </div>
          </TabsContent>

          {}
          <TabsContent value="security">
            <DeleteAccountCard />
          </TabsContent>
        </Tabs>
      </div>
    </div>
  );
}
