"use client";

import { useSyncExternalStore } from "react";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const noSubscribe = () => () => {};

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
