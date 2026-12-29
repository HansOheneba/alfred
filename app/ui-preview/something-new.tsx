"use client";

import { useState } from "react";

import { SomethingNewSheet } from "@/app/components/something-new";
import { isAnnouncementId } from "@/lib/announcements/catalog";

export function SomethingNewPreview({ id }: { id: string | undefined }) {
  const [open, setOpen] = useState(isAnnouncementId(id));
  return open && isAnnouncementId(id) ? <SomethingNewSheet id={id} onClose={() => setOpen(false)} /> : null;
}
