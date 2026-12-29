import { beforeEach, describe, expect, it, vi } from "vitest";

import { forgetVideos, loadVideo } from "@/lib/onboarding/guide-video";

const FILE = "/guides/automated-logging/ios27/turn-on-the-automation-dark.mp4";
const video = () => new Response(new Blob([new Uint8Array([0, 0, 0, 24])], { type: "video/mp4" }), { headers: { "content-type": "video/mp4" } });

describe("fetching the setup video whole", () => {
  beforeEach(() => forgetVideos());

  it("fetches with the sign-in cookie, once, however often it's asked for", async () => {
    const fetchFile = vi.fn(async () => video());
    const [first, second] = await Promise.all([loadVideo(FILE, fetchFile), loadVideo(FILE, fetchFile)]);
    expect(first.size).toBe(4);
    expect(second).toBe(first);
    expect(fetchFile).toHaveBeenCalledTimes(1);
    expect(fetchFile).toHaveBeenCalledWith(FILE, expect.objectContaining({ credentials: "same-origin" }));
  });

  it("doesn't take a sign-in page for the video, even one that says 200", async () => {
    await expect(loadVideo(FILE, async () => new Response("<html>Sign in</html>", { headers: { "content-type": "text/html" } }))).rejects.toThrow();
    await expect(loadVideo(FILE, async () => new Response("", { status: 401, headers: { "content-type": "video/mp4" } }))).rejects.toThrow();
  });

  it("gives up on a request that hangs, instead of waiting for ever", async () => {
    const hangs = (_input: string, init?: RequestInit) => new Promise<Response>((_resolve, reject) => init?.signal?.addEventListener("abort", () => reject(new Error("aborted"))));
    await expect(loadVideo(FILE, hangs, 20)).rejects.toThrow("aborted");
  });

  it("forgets a failure, so Try again fetches anew", async () => {
    const fetchFile = vi.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValue(video());
    await expect(loadVideo(FILE, fetchFile)).rejects.toThrow("offline");
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect((await loadVideo(FILE, fetchFile)).size).toBe(4);
    expect(fetchFile).toHaveBeenCalledTimes(2);
  });
});
