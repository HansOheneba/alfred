"use client";

import { useEffect, useRef, useState } from "react";

import {
  browserCanNotify, connectNotificationDevice, existingPushManager, hostPushManager, readNotificationSettings, sendNotificationJson, usesServerKey,
  type NotificationSettingsData,
} from "@/app/settings/notifications-section";

type State = { data: NotificationSettingsData | null; deviceId: string | null; checked: boolean };

/** This device's notifications: whether anything can reach it, and the switch that changes that. */
export type DeviceNotifications = {
  /** This phone or browser is linked and can get notifications. */
  on: boolean;
  /** Whether `on` is known yet. */
  checked: boolean;
  busy: boolean;
  error: string;
  toggle: () => Promise<void>;
};

/**
 * The "Notifications" switch in Settings: on links this phone or browser for
 * Alfred's notifications, off unlinks it. Permission is only asked on a tap,
 * which iPhones need, and only from Alfred on the Home Screen.
 */
export function useDeviceNotifications(): DeviceNotifications {
  const [state, setState] = useState<State>({ data: null, deviceId: null, checked: false });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    const controller = new AbortController();
    void (async () => {
      try {
        const data = await readNotificationSettings(undefined, controller.signal);
        let deviceId: string | null = null;
        if (browserCanNotify()) {
          const subscription = await (await existingPushManager())?.getSubscription();
          if (subscription && (!data.push.publicKey || usesServerKey(subscription, data.push.publicKey))) {
            const response = await fetch("/api/notifications/subscriptions/status", {
              method: "POST", credentials: "same-origin", cache: "no-store", signal: controller.signal,
              headers: { "content-type": "application/json", "x-alfred-owner": data.ownerId },
              body: JSON.stringify({ endpoint: subscription.toJSON().endpoint }),
            });
            const result = await response.json().catch(() => null) as { ok?: boolean; device?: { id?: string } | null } | null;
            if (response.ok && result?.ok === true && typeof result.device?.id === "string") deviceId = result.device.id;
          }
        }
        // A linked device means payment notifications are on. Linking can
        // happen before push is ready, so catch up once it is.
        if (deviceId && !data.preferences.paymentPush && data.push.recoveryReady)
          await sendNotificationJson("/api/notifications", "PATCH", { paymentPush: true }, data.ownerId).catch(() => null);
        if (alive.current) setState({ data, deviceId, checked: true });
      } catch {
        if (alive.current && !controller.signal.aborted) setState((previous) => ({ ...previous, checked: true }));
      }
    })();
    return () => { alive.current = false; controller.abort(); };
  }, []);

  const on = Boolean(state.deviceId);

  const turnOn = async (data: NotificationSettingsData) => {
    const key = data.push.publicKey;
    if (!browserCanNotify()) throw new Error("On iPhone, add Alfred to your Home Screen and open it from there first.");
    if (!key || !data.push.configured || !data.push.deliveryEnabled) throw new Error("Notifications aren’t ready yet.");
    const deviceId = await connectNotificationDevice(key, {
      requestPermission: () => Notification.requestPermission(),
      register: async () => {
        const manager = hostPushManager();
        if (manager) return { pushManager: manager };
        await navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" });
        return navigator.serviceWorker.ready;
      },
      save: async (subscription) => {
        const result = await sendNotificationJson("/api/notifications/subscriptions", "POST", subscription, data.ownerId);
        if (!result.deviceId) throw new Error("This device couldn’t be linked.");
        return { deviceId: result.deviceId };
      },
    });
    await sendNotificationJson("/api/notifications", "PATCH", { paymentPush: true }, data.ownerId).catch(() => null);
    return deviceId;
  };

  const turnOff = async (data: NotificationSettingsData, deviceId: string) => {
    await sendNotificationJson("/api/notifications/subscriptions", "DELETE", { id: deviceId }, data.ownerId);
    try { await (await (await existingPushManager())?.getSubscription())?.unsubscribe(); } catch { /* The server has already stopped sending. */ }
  };

  const toggle = async () => {
    if (busy || !state.checked) return;
    setError("");
    if (!state.data) { setError("Couldn’t load your notifications. Try again later."); return; }
    setBusy(true);
    try {
      if (state.deviceId) {
        await turnOff(state.data, state.deviceId);
        if (alive.current) setState((previous) => ({ ...previous, deviceId: null }));
      } else {
        const deviceId = await turnOn(state.data);
        if (alive.current) setState((previous) => ({ ...previous, deviceId }));
      }
    } catch (cause) {
      if (alive.current) setError(cause instanceof Error ? cause.message : "Couldn’t save");
    } finally {
      if (alive.current) setBusy(false);
    }
  };

  return { on, checked: state.checked, busy: busy || !state.checked, error, toggle };
}
