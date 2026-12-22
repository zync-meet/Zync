import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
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
});
