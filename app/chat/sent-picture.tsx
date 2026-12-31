"use client";

import { useEffect, useState } from "react";

import { keptPicture } from "@/app/chat/kept-pictures";
import { SCREENSHOT_LABEL } from "@/lib/ocr/screenshot-body";

/** The picture in their bubble, or the label on a device that doesn't have it. */
export function SentPicture({ ownerId, clientId, justSent }: { ownerId: string; clientId: string; justSent?: string }) {
  const [kept, setKept] = useState<string | null>(null);

  useEffect(() => {
    if (justSent) return;
    let gone = false;
    let url: string | null = null;
    void keptPicture(ownerId, clientId).then((picture) => {
      if (!picture || gone) return;
      url = URL.createObjectURL(picture);
      setKept(url);
    });
    return () => {
      gone = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [ownerId, clientId, justSent]);

  const src = justSent ?? kept;
  // eslint-disable-next-line @next/next/no-img-element -- it's a blob in this browser, so there's nothing to optimize.
  return src ? <img className="alfred-production-chat-picture" src={src} alt="Picture you sent" /> : <p>{SCREENSHOT_LABEL}</p>;
}
