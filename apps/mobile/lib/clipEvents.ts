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
