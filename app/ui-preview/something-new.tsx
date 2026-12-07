"use client";

import { useState } from "react";

import { SomethingNewSheet } from "@/app/components/something-new";
import { isAnnouncementId } from "@/lib/announcements/catalog";

/** The Something new pop-up over a preview, as Home shows it the first time. */
export function SomethingNewPreview({ id }: { id: string | undefined }) {
  const [open, setOpen] = useState(isAnnouncementId(id));
  return open && isAnnouncementId(id) ? <SomethingNewSheet id={id} onClose={() => setOpen(false)} /> : null;
}
