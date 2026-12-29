
export const VIDEO_TIMEOUT_MS = 25_000;

type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

const loads = new Map<string, Promise<Blob>>();

export function loadVideo(file: string, fetchFile: Fetch = (input, init) => fetch(input, init), timeoutMs = VIDEO_TIMEOUT_MS): Promise<Blob> {
  const known = loads.get(file);
  if (known) return known;
  const load = (async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetchFile(file, { credentials: "same-origin", signal: controller.signal });
      const type = response.headers.get("content-type") ?? "";
      if (!response.ok || !type.startsWith("video/")) throw new Error(`The video didn't load (${response.status}).`);
      const blob = await response.blob();
      if (blob.size === 0) throw new Error("The video arrived empty.");
      return blob;
    } finally {
      clearTimeout(timer);
    }
  })();
  loads.set(file, load);
  load.catch(() => loads.delete(file));
  return load;
}

export function forgetVideos(): void {
  loads.clear();
}
