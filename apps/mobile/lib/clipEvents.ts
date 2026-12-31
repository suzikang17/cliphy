// A clip archived or deleted from its own page: the Library, still mounted
// underneath, takes it off its list without reading everything again.
type Listener = (id: string) => void;

const listeners = new Set<Listener>();

export function onClipGone(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function clipGone(id: string): void {
  for (const listener of listeners) listener(id);
}

// A clip opened (or marked unread) from its own page: the Inbox drops it, or
// reads itself again, and the Library's unread dot follows.
type ReadListener = (id: string, readAt: string | null) => void;

const readListeners = new Set<ReadListener>();

export function onClipRead(listener: ReadListener): () => void {
  readListeners.add(listener);
  return () => {
    readListeners.delete(listener);
  };
}

export function clipRead(id: string, readAt: string | null): void {
  for (const listener of readListeners) listener(id, readAt);
}

// A map's clip saved from its own page: the Library reads its first page
// again, and the map's idea list marks it saved.
const savedListeners = new Set<Listener>();

export function onClipSaved(listener: Listener): () => void {
  savedListeners.add(listener);
  return () => {
    savedListeners.delete(listener);
  };
}

export function clipSaved(id: string): void {
  for (const listener of savedListeners) listener(id);
}
