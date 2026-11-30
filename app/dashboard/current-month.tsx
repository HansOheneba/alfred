"use client";

import { useSyncExternalStore } from "react";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const noSubscribe = () => () => {};

/**
 * This month's name, read in the browser: the loading shell is prerendered
 * ahead of any request, where the clock can't be read, so it starts empty.
 */
export function CurrentMonth() {
  return useSyncExternalStore(
    noSubscribe,
    () => {
      const now = new Date();
      return `${MONTHS[now.getUTCMonth()]} ${now.getUTCFullYear()}`;
    },
    () => "",
  );
}
