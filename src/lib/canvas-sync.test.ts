import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { canvasText, elementsOf, emptyCanvas, filesOf, keepVersions, MAX_IMAGE_BYTES, pushElements, pushFiles, tidy, type CanvasElement } from './canvas-sync';

const element = (id: string, version: number, more: Partial<CanvasElement> = {}): CanvasElement => ({ id, type: 'text', version, versionNonce: 5, updated: Date.now(), isDeleted: false, ...more });
const open = () => {
  const doc = new Y.Doc();
  Y.applyUpdate(doc, emptyCanvas());
  return doc;
};
const sync = (a: Y.Doc, b: Y.Doc) => {
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
  Y.applyUpdate(a, Y.encodeStateAsUpdate(b));
};

describe('canvas-sync', () => {
  it('starts the same for everybody', () => {
    expect(emptyCanvas()).toEqual(emptyCanvas());
  });

  it('sends only elements that changed', () => {
    const doc = open();
    expect(pushElements(doc, [element('a', 1), element('b', 1)])).toBe(2);
    expect(pushElements(doc, [element('a', 2), element('b', 1)])).toBe(1);
    expect(pushElements(doc, [element('a', 1)])).toBe(0);
  });

  it('keeps what two people drew at the same time', () => {
    const [ann, ben] = [open(), open()];
    pushElements(ann, [element('a', 1, { text: 'Ann' })]);
    pushElements(ben, [element('b', 1, { text: 'Ben' })]);
    sync(ann, ben);
    expect([...elementsOf(ann).keys()].sort()).toEqual(['a', 'b']);
    expect(canvasText(elementsOf(ben).values()).split('\n').sort()).toEqual(['Ann', 'Ben']);
  });

  it('does not send back what only joining changed', () => {
    const doc = open();
    pushElements(doc, [element('a', 3)]);
    const joined = [element('a', 4, { versionNonce: 9 }), element('mine', 1)];
    keepVersions(doc, joined);
    expect(joined.map(({ version }) => version)).toEqual([3, 1]);
    expect(pushElements(doc, [joined[0]])).toBe(0);
  });

  it('shares used images, but not one that is too large', () => {
    const doc = open();
    const file = (id: string, length: number) => ({ id, dataURL: 'x'.repeat(length), mimeType: 'image/png', created: 1 });
    const files = { small: file('small', 10), unused: file('unused', 10), huge: file('huge', MAX_IMAGE_BYTES + 1) };
    expect(pushFiles(doc, files, new Set(['small', 'huge']))).toEqual(['huge']);
    expect([...filesOf(doc).keys()]).toEqual(['small']);
  });

  it('tidies up what was deleted long ago', () => {
    const doc = open();
    const old = Date.now() - 3 * 24 * 60 * 60 * 1000;
    pushElements(doc, [element('old', 1, { isDeleted: true, updated: old }), element('new', 1, { isDeleted: true }), element('kept', 1)]);
    filesOf(doc).set('f', { id: 'f', dataURL: 'x', mimeType: 'image/png', created: 1 });
    tidy(doc);
    expect([...elementsOf(doc).keys()].sort()).toEqual(['kept', 'new']);
    expect(filesOf(doc).size).toBe(0);
  });
});
