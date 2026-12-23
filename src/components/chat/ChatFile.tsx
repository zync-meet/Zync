import { useEffect, useRef, useState } from 'react';
import { Download, ImageOff, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { getAuthToken } from '@/lib/auth-headers';
import { fileSizeLabel, type ChatMessage } from '@/lib/chat';
import { cn, getFullUrl } from '@/lib/utils';

/** Chat files are private, so they are fetched with the person's sign-in instead of by a plain link. */
const fetchFile = async (url: string): Promise<Blob> => {
  if (!url.startsWith('/api/')) {throw new Error('This file is no longer available');}
  const response = await fetch(getFullUrl(url) as string, { headers: { Authorization: `Bearer ${await getAuthToken()}` } });
  if (!response.ok) {throw new Error('This file is no longer available');}
  return response.blob();
};

const download = async (message: ChatMessage) => {
  try {
    const address = URL.createObjectURL(await fetchFile(message.fileUrl!));
    const link = document.createElement('a');
    link.href = address;
    link.download = message.fileName || 'file';
    link.click();
    setTimeout(() => URL.revokeObjectURL(address), 60_000);
  } catch (error) {
    toast.error((error as Error).message);
  }
};

export function ChatImage({ message, className }: { message: ChatMessage; className?: string }) {
  const [address, setAddress] = useState<string>();
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLButtonElement>(null);
  const name = message.fileName || 'Photo';

  useEffect(() => {
    let created: string | undefined;
    let stopped = false;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) {return;}
      observer.disconnect();
      fetchFile(message.fileUrl!)
        .then((blob) => {
          if (stopped) {return;}
          created = URL.createObjectURL(blob);
          setAddress(created);
        })
        .catch(() => !stopped && setFailed(true));
    }, { rootMargin: '300px' });
    if (box.current) {observer.observe(box.current);}
    return () => {
      stopped = true;
      observer.disconnect();
      if (created) {URL.revokeObjectURL(created);}
    };
  }, [message.fileUrl]);

  return (
    <>
      <button
        ref={box}
        type="button"
        disabled={!address}
        onClick={() => setOpen(true)}
        aria-label={failed ? `${name} is no longer available` : `Open ${name}`}
        className={cn('flex h-44 w-60 max-w-full items-center justify-center overflow-hidden rounded-lg bg-black/10', className)}
      >
        {address ? (
          <img src={address} alt={name} className="h-full w-full object-cover" onError={() => setFailed(true)} />
        ) : failed ? (
          <ImageOff className="h-6 w-6 opacity-50" />
        ) : (
          <Loader2 className="h-5 w-5 animate-spin opacity-50" />
        )}
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-4xl">
          <DialogTitle className="truncate pr-6 text-sm">{name}</DialogTitle>
          <img src={address} alt={name} className="max-h-[75vh] w-full object-contain" />
          <button type="button" onClick={() => download(message)} className="flex items-center gap-2 justify-self-start text-sm underline">
            <Download className="h-4 w-4" /> Download
          </button>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function FileLink({ message, className }: { message: ChatMessage; className?: string }) {
  return (
    <button type="button" onClick={() => download(message)} className={cn('flex max-w-full items-center gap-2 rounded-lg p-2 text-left', className)}>
      <Download className="h-4 w-4 shrink-0" />
      <span className="min-w-0">
        <span className="block break-all text-sm underline">{message.fileName || 'Download file'}</span>
        {!!message.fileSize && <span className="text-xs opacity-70">{fileSizeLabel(message.fileSize)}</span>}
      </span>
    </button>
  );
}
