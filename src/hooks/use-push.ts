"use client";

import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api/client";

/** unsupported = this browser cannot do pop-ups; blocked = the person said "Block" in the browser; off/on = this computer's choice. */
export type PushState = "checking" | "unsupported" | "blocked" | "off" | "on";

const OPT_OUT_KEY = "push-opted-out";
const CHANGED = "push-state-changed";

/** True when this person deliberately turned reminders off here, so we must not switch them back on by ourselves. */
export const pushOptedOut = () => { try { return localStorage.getItem(OPT_OUT_KEY) === "1"; } catch { return false; } };
const setOptedOut = (v: boolean) => { try { if (v) localStorage.setItem(OPT_OUT_KEY, "1"); else localStorage.removeItem(OPT_OUT_KEY); } catch { /* private mode: ignore */ } };

const supported = () => typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

function keyBytes(base64Url: string) {
  const padded = base64Url + "=".repeat((4 - (base64Url.length % 4)) % 4);
  const raw = atob(padded.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

/**
 * Called when someone signs out: this browser stops getting THAT person's reminders (the next person to sign in here is signed up
 * again quietly, if the browser still allows notifications). Best effort and quick: it must never get in the way of signing out.
 */
export async function forgetPushOnThisBrowser(): Promise<void> {
  try {
    if (!supported()) return;
    const sub = await (await navigator.serviceWorker.getRegistration("/sw.js"))?.pushManager.getSubscription();
    if (!sub) return;
    await api("DELETE", "/push/subscription", { endpoint: sub.endpoint }, { timeoutMs: 3000 }).catch(() => undefined);
    await sub.unsubscribe().catch(() => undefined);
  } catch { /* ignore */ }
}

/** Turning pop-up reminders on or off for THIS browser. The server keeps one saved subscription per browser. */
export function usePush() {
  const [state, setState] = useState<PushState>("checking");
  const [busy, setBusy] = useState(false);

  // Several parts of the page use this hook (bell menu, first-visit prompt); they stay in step through one window event.
  useEffect(() => {
    if (!supported()) { Promise.resolve().then(() => setState("unsupported")); return; }
    const read = () => navigator.serviceWorker.getRegistration("/sw.js")
      .then((reg) => reg?.pushManager.getSubscription())
      .then((sub) => setState(Notification.permission === "denied" ? "blocked" : sub ? "on" : "off"))
      .catch(() => setState("off"));
    read();
    window.addEventListener(CHANGED, read);
    return () => window.removeEventListener(CHANGED, read);
  }, []);

  /** Returns a message to show when it did not work, otherwise null. */
  const enable = useCallback(async (): Promise<string | null> => {
    setBusy(true);
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") { setState(permission === "denied" ? "blocked" : "off"); window.dispatchEvent(new Event(CHANGED)); return permission === "denied" ? "Pop-ups are blocked for this site. Allow notifications in the browser's site settings, then try again." : null; }
      const { publicKey } = (await api<{ publicKey: string | null }>("GET", "/push/key")).data;
      if (!publicKey) return "Reminders are not switched on at the server yet. Ask your administrator.";
      const reg = await navigator.serviceWorker.register("/sw.js");
      await navigator.serviceWorker.ready;
      const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) }));
      await api("POST", "/push/subscription", sub.toJSON());
      setOptedOut(false);
      setState("on");
      window.dispatchEvent(new Event(CHANGED));
      return null;
    } catch (e) {
      return e instanceof Error ? e.message : "Could not turn on reminders";
    } finally {
      setBusy(false);
    }
  }, []);

  const disable = useCallback(async (): Promise<string | null> => {
    setBusy(true);
    try {
      const sub = await (await navigator.serviceWorker.getRegistration("/sw.js"))?.pushManager.getSubscription();
      if (sub) {
        await api("DELETE", "/push/subscription", { endpoint: sub.endpoint });
        await sub.unsubscribe();
      }
      setOptedOut(true);
      setState("off");
      window.dispatchEvent(new Event(CHANGED));
      return null;
    } catch (e) {
      return e instanceof Error ? e.message : "Could not turn off reminders";
    } finally {
      setBusy(false);
    }
  }, []);

  return { state, busy, enable, disable };
}
