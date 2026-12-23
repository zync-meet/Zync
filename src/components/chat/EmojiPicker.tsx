import Picker, { EmojiStyle, Theme } from 'emoji-picker-react';

/** Kept apart because it is large: it loads when somebody opens it. */
export default function EmojiPicker({ onPick }: { onPick: (emoji: string) => void }) {
  return (
    <Picker
      emojiStyle={EmojiStyle.NATIVE}
      theme={document.documentElement.classList.contains('dark') ? Theme.DARK : Theme.LIGHT}
      onEmojiClick={({ emoji }) => onPick(emoji)}
    />
  );
}
