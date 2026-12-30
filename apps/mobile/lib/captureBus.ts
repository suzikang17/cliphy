// Lets the bottom bar's plus button open the capture sheet owned by Library.
// A request made before Library has mounted (the app opens on Inbox) waits
// for it.
type Listener = () => void;
const listeners = new Set<Listener>();
let pending = false;

export function onCaptureRequested(listener: Listener): () => void {
  listeners.add(listener);
  if (pending) {
    pending = false;
    listener();
  }
  return () => {
    listeners.delete(listener);
  };
}

export function requestCapture(): void {
  if (listeners.size === 0) {
    pending = true;
    return;
  }
  for (const l of listeners) l();
}
