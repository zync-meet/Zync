import { lazy, Suspense, useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { File as FileIcon, Paperclip, Send, Smile, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Textarea } from '@/components/ui/textarea';
import { fileSizeLabel, messagePreview, type ChatMessage } from '@/lib/chat';
import { MAX_FILE_BYTES } from '@/lib/upload';

const EmojiPicker = lazy(() => import('./EmojiPicker'));

interface ComposerProps {
  replyTo: ChatMessage | null;
  editing: ChatMessage | null;
  onCancel: () => void;
  onSend: (text: string, file: File | null) => void;
  /** Ends the editing when it worked; what was typed stays when it did not. */
  onSaveEdit: (text: string) => Promise<void>;
  onTyping: (isTyping: boolean) => void;
}

const MAX_HEIGHT = 160;

export function Composer({ replyTo, editing, onCancel, onSend, onSaveEdit, onTyping }: ComposerProps) {
  const [text, setText] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const draft = useRef('');

  useEffect(() => {
    if (editing) {
      setText((current) => {
        draft.current = current;
        return editing.text || '';
      });
    } else {
      setText(draft.current);
      draft.current = '';
    }
    if (editing || replyTo) {input.current?.focus();}
  }, [editing, replyTo]);

  useEffect(() => {
    const box = input.current;
    if (!box) {return;}
    box.style.height = 'auto';
    box.style.height = `${Math.min(box.scrollHeight + 2, MAX_HEIGHT)}px`;
  }, [text]);

  const choose = (chosen?: File | null) => {
    if (!chosen) {return;}
    if (chosen.size > MAX_FILE_BYTES) {
      toast.error(`Files can be up to ${fileSizeLabel(MAX_FILE_BYTES)}.`);
      return;
    }
    setFile(chosen);
  };

  const submit = async () => {
    const value = text.trim();
    if (busy || (!value && !file)) {return;}
    if (editing) {
      setBusy(true);
      await onSaveEdit(value);
      setBusy(false);
      return;
    }
    onSend(value, file);
    setText('');
    setFile(null);
    onTyping(false);
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      submit();
    } else if (event.key === 'Escape' && (editing || replyTo)) {
      onCancel();
    }
  };

  const note = editing ? 'Editing your message' : replyTo ? `Reply to ${replyTo.senderName}: ${messagePreview(replyTo)}` : null;

  return (
    <div className="border-t border-border/10 p-3">
      {note && (
        <div className="mb-2 flex items-center gap-2 rounded-lg bg-secondary/40 px-3 py-1.5 text-xs">
          <span className="min-w-0 flex-1 truncate">{note}</span>
          <button type="button" onClick={onCancel} aria-label="Cancel"><X className="h-3.5 w-3.5" /></button>
        </div>
      )}
      {file && (
        <div className="mb-2 flex items-center gap-2 rounded-lg bg-secondary/40 px-3 py-1.5 text-sm">
          <FileIcon className="h-4 w-4 shrink-0" />
          <span className="min-w-0 flex-1 truncate">{file.name}</span>
          <span className="text-xs text-muted-foreground">{fileSizeLabel(file.size)}</span>
          <button type="button" onClick={() => setFile(null)} aria-label="Remove file"><X className="h-3.5 w-3.5" /></button>
        </div>
      )}
      <form
        className="flex items-end gap-1"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        {!editing && (
          <>
            <input
              ref={picker}
              type="file"
              hidden
              aria-label="File to send"
              onChange={(event) => {
                choose(event.target.files?.[0]);
                event.target.value = '';
              }}
            />
            <Button type="button" variant="ghost" size="icon" aria-label="Attach a file" onClick={() => picker.current?.click()}>
              <Paperclip className="h-4 w-4" />
            </Button>
          </>
        )}
        <Popover>
          <PopoverTrigger asChild>
            <Button type="button" variant="ghost" size="icon" aria-label="Add an emoji"><Smile className="h-4 w-4" /></Button>
          </PopoverTrigger>
          <PopoverContent className="w-auto border-none p-0" align="start">
            <Suspense fallback={<p className="p-4 text-sm">Loading…</p>}>
              <EmojiPicker onPick={(emoji) => setText((current) => current + emoji)} />
            </Suspense>
          </PopoverContent>
        </Popover>
        <Textarea
          ref={input}
          rows={1}
          value={text}
          maxLength={10000}
          aria-label="Message"
          placeholder="Write a message…"
          onChange={(event) => {
            setText(event.target.value);
            if (!editing) {onTyping(!!event.target.value);}
          }}
          onKeyDown={onKeyDown}
          onPaste={(event) => {
            const pasted = [...event.clipboardData.files][0];
            if (pasted && !editing) {
              event.preventDefault();
              choose(pasted);
            }
          }}
          className="min-h-10 flex-1 resize-none py-2"
        />
        <Button type="submit" size="icon" aria-label={editing ? 'Save' : 'Send'} disabled={busy || (!text.trim() && !file)}>
          <Send className="h-4 w-4" />
        </Button>
      </form>
    </div>
  );
}
