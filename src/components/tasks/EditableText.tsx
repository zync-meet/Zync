import { useState } from 'react';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';

interface EditableTextProps {
  value: string;
  onSave: (value: string) => void;
  label: string;
  placeholder?: string;
  /** One line: Enter saves, and an empty text is not accepted. */
  singleLine?: boolean;
  maxLength: number;
  className?: string;
}

/** Text that can be changed in place. It is saved when the person leaves the field. */
export const EditableText = ({ value, onSave, label, placeholder, singleLine, maxLength, className }: EditableTextProps) => {
  // null = not being edited, so changes made by others show up.
  const [draft, setDraft] = useState<string | null>(null);

  const finish = () => {
    const text = singleLine ? draft?.replace(/\s+/g, ' ').trim() : draft?.trim();
    setDraft(null);
    if (text === undefined || text === value || (singleLine && !text)) {return;}
    onSave(text);
  };

  return (
    <Textarea
      aria-label={label}
      placeholder={placeholder}
      maxLength={maxLength}
      rows={singleLine ? 1 : 3}
      value={draft ?? value}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={finish}
      onKeyDown={(event) => {
        if (singleLine && event.key === 'Enter') {
          event.preventDefault();
          event.currentTarget.blur();
        }
      }}
      className={cn(
        '[field-sizing:content] resize-none border-transparent bg-transparent px-2 hover:bg-secondary/40 focus-visible:bg-background',
        singleLine && 'min-h-0 py-1',
        className
      )}
    />
  );
};
