import { File, Paths } from 'expo-file-system';
import { useSyncExternalStore } from 'react';

/** One choice kept on this phone, read before the first page draws. */
export function keptChoice<T extends string>(name: string, choices: readonly { value: T }[], fallback: T) {
  const file = () => new File(Paths.document, `alfred-${name}.txt`);
  const listeners = new Set<() => void>();
  let current = read();

  function read(): T {
    try {
      const kept = file().exists ? file().textSync() : null;
      return choices.find((item) => item.value === kept)?.value ?? fallback;
    } catch {
      return fallback;
    }
  }
  function show(next: T) {
    current = next;
    listeners.forEach((listener) => listener());
  }
  const get = () => current;
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  };

  return {
    get,
    set(next: T) {
      show(next);
      try {
        file().writeSync(next);
      } catch {
        // It still holds until the app closes.
      }
    },
    forget() {
      show(fallback);
      try {
        if (file().exists) file().delete();
      } catch {
        // The next choice writes over it.
      }
    },
    useChoice: () => useSyncExternalStore(subscribe, get),
  };
}
