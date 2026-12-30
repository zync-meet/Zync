import { Suspense, type ComponentProps } from 'react';
import { lazyView } from '@/lib/lazy-view';
import { ViewLoading } from '@/loading/ViewLoading';

const NoteEditor = lazyView(() => import('./NoteEditor'));
const CanvasEditor = lazyView(() => import('./CanvasEditor'));

/** Opens a note with the editor for its kind. Each editor is loaded when it is first needed. */
export const OpenNote = (props: ComponentProps<typeof NoteEditor>) => {
  const Editor = props.note.kind === 'canvas' ? CanvasEditor : NoteEditor;
  return (
    <Suspense fallback={<ViewLoading />}>
      <Editor {...props} />
    </Suspense>
  );
};
