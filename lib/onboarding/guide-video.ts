/**
 * The setup video, fetched whole before it plays. Streaming it was hit or miss on iPhones: iOS asks for a video in
 * pieces, leaves the sign-in cookie off those requests (staging puts every file behind it), and often stalls instead
 * of failing, so the page never knew to try another way. The files are 1–2 MB, so one ordinary request with the
 * cookie is quick, and a video played from memory never waits on the network again.
 */

/** Longer than a slow 3G download of the biggest file, short enough that a stuck request says so. */
export const VIDEO_TIMEOUT_MS = 25_000;

type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

/** One download per file per page, shared by the prefetch and the tap; a failed one is forgotten so Try again fetches anew. */
const loads = new Map<string, Promise<Blob>>();

export function loadVideo(file: string, fetchFile: Fetch = (input, init) => fetch(input, init), timeoutMs = VIDEO_TIMEOUT_MS): Promise<Blob> {
  const known = loads.get(file);
  if (known) return known;
  const load = (async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetchFile(file, { credentials: "same-origin", signal: controller.signal });
      // A sign-in page comes back as HTML, sometimes with 200: only a video counts.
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

/** For tests: forget every download. */
export function forgetVideos(): void {
  loads.clear();
}
