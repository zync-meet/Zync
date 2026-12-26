import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { BlockNoteEditor } from '@blocknote/core';
import { yDocToBlocks } from '@blocknote/core/yjs';
import oldNote from './fixtures/note-blocknote-0.51.json';
import { NOTE_FRAGMENT, blocksToUpdate, createSeed, isBlank, toBlocks } from './noteSeed';

const read = (update: Uint8Array) => {
  const doc = new Y.Doc();
  Y.applyUpdate(doc, update);
  return doc.getXmlFragment(NOTE_FRAGMENT).toString();
};

describe('noteSeed', () => {
  it('keeps saved editor blocks', async () => {
    const saved = [{ type: 'heading', props: { level: 2 }, content: [{ type: 'text', text: 'Plan', styles: {} }] }];
    expect(read(await createSeed('n', saved))).toMatch(/<heading[^>]*level="2"[^>]*>Plan/);
  });

  it('turns plain text from the old mobile editor into paragraphs', () => {
    expect(read(blocksToUpdate(toBlocks('one\n\ntwo'))).match(/<paragraph/g)).toHaveLength(3);
  });

  it.each([[{}], [null], [[]], ['']])('gives an empty note one paragraph (%j)', (content) => {
    expect(read(blocksToUpdate(toBlocks(content)))).toMatch(/<paragraph/);
  });

  it('does not mistake nested text or an image for a blank note', () => {
    const empty = { type: 'paragraph', content: [] };
    expect(isBlank(toBlocks([empty, empty]))).toBe(true);
    expect(isBlank(toBlocks([{ ...empty, children: [{ type: 'paragraph', content: 'x' }] }]))).toBe(false);
    expect(isBlank(toBlocks([{ type: 'image', props: { url: 'u' } }]))).toBe(false);
  });

  it('opens a note that an earlier version of the editor wrote, with everything in it', () => {
    const doc = new Y.Doc();
    Y.applyUpdate(doc, Uint8Array.from(atob(oldNote.update), (c) => c.charCodeAt(0)));
    const text = doc.getXmlFragment(NOTE_FRAGMENT).toString();
    const blocks = yDocToBlocks(BlockNoteEditor.create(), doc, NOTE_FRAGMENT);
    expect(blocks.map((block) => block.type)).toEqual([
      'heading', 'heading', 'heading', 'heading', 'paragraph', 'paragraph', 'bulletListItem', 'numberedListItem',
      'checkListItem', 'toggleListItem', 'quote', 'codeBlock', 'divider', 'image', 'file', 'video', 'audio', 'table',
      'paragraph',
    ]);
    const saved = JSON.stringify(blocks);
    for (const part of ['line1\\nline2', 'deep', 'https://e.com/x', 'https://e.com/a.png', 'const a = 1;', '"checked":true', 'h2']) {
      expect(saved).toContain(part);
    }
    // Reading must not change the document that everybody shares.
    expect(doc.getXmlFragment(NOTE_FRAGMENT).toString()).toBe(text);
  });
});
