import '@/lib/excalidraw-assets';
import '@excalidraw/excalidraw/index.css';
import { useEffect, useMemo, useRef, useState } from 'react';
import { CaptureUpdateAction, Excalidraw, MainMenu, reconcileElements, restoreElements } from '@excalidraw/excalidraw';
import type { Collaborator, ExcalidrawImperativeAPI, SocketId } from '@excalidraw/excalidraw/types';
import { useTheme } from 'next-themes';
import { toast } from 'sonner';
import { useLiveNote, type LiveNoteKind, type LiveNoteView } from '@/hooks/useLiveNote';
import {
  canvasText, elementsOf, emptyCanvas, filesOf, keepVersions, LOCAL, pushElements, pushFiles, settingsOf, tidy, type CanvasElement, type CanvasFile,
} from '@/lib/canvas-sync';
import { updateNote, type Note } from '@/services/notesService';

interface CanvasEditorProps {
  note: Note;
  user: { uid: string; displayName?: string; email?: string; photoURL?: string };
  onUpdate: (note: Note) => void;
}

/** While drawing, changes are sent this often. */
const SEND_EVERY_MS = 100;
const POINTER_EVERY_MS = 60;
const SAVE_TEXT_AFTER_MS = 3000;

const CANVAS: LiveNoteKind = {
  createSeed: async () => emptyCanvas(),
  hasContent: (doc) => settingsOf(doc).size > 0,
  preview: emptyCanvas,
  isBlank: () => true,
};

/** Runs at most once per `ms`, always with the newest values. `flush` runs a waiting call now. */
const throttle = <A extends unknown[]>(run: (...args: A) => void, ms: number) => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let next: A | undefined;
  const flush = () => {
    clearTimeout(timer);
    timer = undefined;
    const args = next;
    next = undefined;
    if (args) {run(...args);}
  };
  const call = (...args: A) => {
    next = args;
    timer ??= setTimeout(flush, ms);
  };
  return Object.assign(call, { flush });
};

const Board = ({ note, user, onUpdate, doc, provider, isEditable, notice }: CanvasEditorProps & LiveNoteView) => {
  const { resolvedTheme } = useTheme();
  const [api, setApi] = useState<ExcalidrawImperativeAPI | null>(null);
  const [title, setTitle] = useState(note.title);
  const refusedRef = useRef(new Set<string>());
  const { awareness } = provider;
  const editableRef = useRef(isEditable);
  editableRef.current = isEditable;

  useEffect(() => setTitle(note.title), [note.title]);

  const initialData = useMemo(() => {
    if (isEditable) {tidy(doc);}
    return {
      elements: restoreElements([...elementsOf(doc).values()] as never, null),
      files: Object.fromEntries(filesOf(doc).entries()) as never,
      appState: { viewBackgroundColor: (settingsOf(doc).get('background') as string) || '#ffffff' },
      scrollToContent: true,
    };
    // Only the first picture; later changes are drawn below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc]);

  // Our changes → everybody
  const send = useMemo(
    () =>
      throttle((elements: readonly CanvasElement[], background: string, files: Record<string, CanvasFile>) => {
        if (!editableRef.current) {return;}
        const used = new Set(elements.filter((element) => !element.isDeleted).map((element) => (element as { fileId?: string }).fileId || ''));
        const refused = pushFiles(doc, files, used).filter((id) => !refusedRef.current.has(id));
        if (refused.length) {
          refused.forEach((id) => refusedRef.current.add(id));
          toast.error('This image is too large for the canvas. Other people will not see it, and it will not be saved.');
        }
        pushElements(doc, elements);
        const settings = settingsOf(doc);
        if (background !== (settings.get('background') || '#ffffff')) {doc.transact(() => settings.set('background', background), LOCAL);}
      }, SEND_EVERY_MS),
    [doc]
  );
  useEffect(() => () => send.flush(), [send]);

  // Everybody's changes → our picture
  useEffect(() => {
    if (!api) {return;}
    const draw = (_events: unknown, transaction: { origin: unknown }) => {
      if (transaction.origin === LOCAL) {return;}
      const local = api.getSceneElementsIncludingDeleted();
      if (editableRef.current) {pushElements(doc, local as never);}
      const remote = restoreElements([...elementsOf(doc).values()] as never, null);
      const elements = reconcileElements(local as never, remote as never, api.getAppState());
      keepVersions(doc, elements as never);
      const viewBackgroundColor = (settingsOf(doc).get('background') as string) || '#ffffff';
      api.addFiles([...filesOf(doc).values()] as never);
      api.updateScene({ elements, appState: { viewBackgroundColor }, captureUpdate: CaptureUpdateAction.NEVER });
    };
    // Text is measured when it is typed, so its font must be there by then.
    document.fonts?.load('20px Excalifont').catch(() => {});
    const maps = [elementsOf(doc), filesOf(doc), settingsOf(doc)];
    maps.forEach((map) => map.observe(draw as never));
    // Something may have arrived while the board was loading.
    draw(null, { origin: null });
    return () => maps.forEach((map) => map.unobserve(draw as never));
  }, [api, doc]);

  // Other people's pointers
  const sendPointer = useMemo(
    () => throttle((pointer: unknown, button: string) => awareness.setLocalStateField('pointer', { ...(pointer as object), button }), POINTER_EVERY_MS),
    [awareness]
  );
  useEffect(() => {
    if (!api) {return;}
    const show = () => {
      const collaborators = new Map<SocketId, Collaborator>();
      awareness.getStates().forEach((state, id) => {
        if (id === awareness.clientID || !state.user) {return;}
        const color = state.user.color || '#3b82f6';
        collaborators.set(String(id) as SocketId, {
          username: state.user.name,
          color: { background: color, stroke: color },
          ...(state.pointer ? { pointer: state.pointer, button: state.pointer.button } : {}),
        });
      });
      api.updateScene({ collaborators });
    };
    awareness.on('change', show);
    show();
    return () => awareness.off('change', show);
  }, [api, awareness]);

  // The words on the canvas are kept with the note, so searching finds it.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let saved = canvasText(elementsOf(doc).values());
    const save = () => {
      clearTimeout(timer);
      timer = undefined;
      const text = canvasText(elementsOf(doc).values());
      if (text === saved) {return;}
      saved = text;
      updateNote(note.id, { content: [{ type: 'canvas', text }], fromLiveDoc: true }).catch((error) => console.warn('[Canvas] Text not saved:', error));
    };
    const later = (_events: unknown, transaction: { origin: unknown }) => {
      if (transaction.origin !== LOCAL) {return;}
      clearTimeout(timer);
      timer = setTimeout(save, SAVE_TEXT_AFTER_MS);
    };
    elementsOf(doc).observe(later as never);
    return () => {
      elementsOf(doc).unobserve(later as never);
      if (timer) {save();}
    };
  }, [doc, note.id]);

  const saveTitle = () => {
    const next = title.trim() || 'Untitled canvas';
    if (next === note.title) {return;}
    updateNote(note.id, { title: next })
      .then(() => onUpdate({ ...note, title: next }))
      .catch((error: Error) => toast.error(error.message));
  };

  return (
    <div className="flex h-full w-full flex-col">
      {/* On a computer the title is in the bar above. */}
      <input
        value={title}
        onChange={(event) => setTitle(event.target.value)}
        onBlur={saveTitle}
        readOnly={!isEditable}
        maxLength={200}
        aria-label="Canvas title"
        className="border-b border-border bg-transparent px-4 py-2 text-base font-semibold outline-none md:hidden"
      />
      {notice && <p role="status" className="border-b border-border bg-muted px-4 py-2 text-xs text-muted-foreground">{notice}</p>}
      <div className="min-h-0 flex-1">
        <Excalidraw
          excalidrawAPI={setApi}
          initialData={initialData}
          onChange={(elements, appState, files) => {
            if (api) {send(elements as never, appState.viewBackgroundColor, files as never);}
          }}
          onPointerUpdate={({ pointer, button }) => sendPointer(pointer, button)}
          viewModeEnabled={!isEditable}
          isCollaborating
          theme={resolvedTheme === 'dark' ? 'dark' : 'light'}
          name={note.title}
          aiEnabled={false}
          validateEmbeddable={false}
          UIOptions={{ canvasActions: { loadScene: false, toggleTheme: false } }}
        >
          <MainMenu>
            <MainMenu.DefaultItems.SaveAsImage />
            <MainMenu.DefaultItems.Export />
            <MainMenu.DefaultItems.SearchMenu />
            <MainMenu.DefaultItems.Help />
            {isEditable && (
              <>
                <MainMenu.DefaultItems.ClearCanvas />
                <MainMenu.Separator />
                <MainMenu.DefaultItems.ChangeCanvasBackground />
              </>
            )}
          </MainMenu>
        </Excalidraw>
      </div>
    </div>
  );
};

const CanvasEditor = (props: CanvasEditorProps) => {
  const { view, isDenied } = useLiveNote(props.note, props.user, CANVAS);
  if (view && !isDenied) {return <Board key={view.doc.guid} {...props} {...view} />;}
  return (
    <div className="flex h-full w-full items-center justify-center text-sm text-muted-foreground">
      {isDenied ? 'You no longer have access to this canvas.' : 'Opening canvas…'}
    </div>
  );
};

export default CanvasEditor;
