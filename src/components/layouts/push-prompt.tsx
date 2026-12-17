"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { BellRing, Plus, Share, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { pushOptedOut, usePush } from "@/hooks/use-push";

const SNOOZE_KEY = "push-prompt-snoozed-until";
const DAY = 24 * 60 * 60 * 1000;
/** "Not now" / the X, or closing the browser's own question without choosing: ask again after this long. */
const LATER_MS = 3 * DAY;
/** "Don't ask again": the bell menu always stays available, so we only ask again after this long. */
const NEVER_MS = 90 * DAY;

const snoozed = () => { try { return Number(localStorage.getItem(SNOOZE_KEY) ?? 0) > Date.now(); } catch { return false; } };
const snoozeFor = (ms: number) => { try { localStorage.setItem(SNOOZE_KEY, String(Date.now() + ms)); } catch { /* private mode: ignore */ } };

/**
 * A small card in the corner (it never blocks the page or steals focus) that offers pop-up reminders, only when it can make a difference:
 *  - the browser has not been asked yet  -> this card first, then the browser's own question after the click;
 *  - already allowed but this browser lost its subscription -> quietly re-subscribe (unless the person turned it off on purpose);
 *  - blocked, or the browser cannot do pop-ups -> stay silent (the bell menu explains).
 */
export function PushPrompt() {
  const push = usePush();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (push.state === "install") { // iPhone/iPad in Safari: explain how to install the app first (Apple's rule), nothing else can work there
      if (snoozed()) return;
      const t = setTimeout(() => setOpen(true), 2500);
      return () => clearTimeout(t);
    }
    if (push.state !== "off") return;
    if (Notification.permission === "granted") {
      if (!pushOptedOut()) void push.enable().then((problem) => { if (problem) console.warn("[reminders]", problem); }); // no question needed: permission was already given
      return;
    }
    if (Notification.permission !== "default" || snoozed()) return;
    const t = setTimeout(() => setOpen(true), 2500); // let the page settle first
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only the state matters here
  }, [push.state]);

  // Turned on (or blocked) some other way, e.g. from the bell menu: the card has nothing left to ask, so it goes away for good.
  if (open && push.state !== "off" && push.state !== "install") setOpen(false);

  function dismiss(ms: number) {
    snoozeFor(ms);
    setOpen(false);
  }

  async function turnOn() {
    const problem = await push.enable(); // this click is what lets the browser show its own allow/block question
    setOpen(false);
    if (problem) toast.error(problem);
    else if (Notification.permission === "granted") toast.success("Reminders are on. You will get a pop-up before a follow-up, payment or dispatch is due.");
    else if (Notification.permission === "default") snoozeFor(LATER_MS); // they closed the browser's question without choosing: do not nag on the very next page
  }

  if (!open) return null;
  const install = push.state === "install";
  // Rendered at the document root: the header's blur effect would otherwise become the "screen" for a fixed card.
  return createPortal(
    <section
      role="region"
      aria-labelledby="push-prompt-title"
      className="fixed inset-x-4 bottom-[max(1rem,env(safe-area-inset-bottom))] z-40 grid gap-4 overflow-hidden rounded-2xl bg-popover/95 p-5 text-sm text-popover-foreground shadow-[0_24px_60px_-16px_rgb(24_16_64/0.35),0_4px_12px_rgb(24_16_64/0.08)] ring-1 ring-foreground/10 backdrop-blur-xl animate-in fade-in-0 slide-in-from-bottom-6 duration-500 ease-out motion-reduce:animate-none! sm:inset-x-auto sm:right-5 sm:w-[24rem]"
    >
      <span aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-primary/80 via-primary to-primary/60" />
      <button type="button" onClick={() => dismiss(LATER_MS)} aria-label="Dismiss" className="absolute right-2 top-3 flex size-8 items-center justify-center rounded-full text-muted-foreground outline-none transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 pointer-coarse:size-11">
        <X className="size-4" />
      </button>
      <div className="flex gap-3.5 pr-8">
        <span aria-hidden className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-primary to-primary/70 text-primary-foreground shadow-md shadow-primary/30"><BellRing className="size-5" /></span>
        <div className="grid gap-1">
          <p id="push-prompt-title" className="font-heading text-[0.95rem] font-semibold leading-snug tracking-tight">{install ? "Get reminders on your iPhone" : "Never miss a due date"}</p>
          <p className="text-[0.8rem] leading-relaxed text-muted-foreground">{install ? "Apple only allows pop-up reminders for apps added to the Home Screen. It takes a few seconds:" : "Get a pop-up on this computer before a follow-up, promised payment or dispatch is due, even when the CRM is in another tab."}</p>
        </div>
      </div>
      {install ? (
        <ol className="grid gap-2.5 rounded-xl border bg-muted/50 px-3.5 py-3 text-[0.8rem] leading-snug">
          <li className="flex items-center gap-2.5"><span className="grid size-6 shrink-0 place-items-center rounded-full bg-primary text-[0.7rem] font-bold text-primary-foreground">1</span><span>Tap <Share aria-label="Share" className="mx-0.5 inline size-4 align-text-bottom text-primary" /> <b>Share</b> at the bottom of Safari</span></li>
          <li className="flex items-center gap-2.5"><span className="grid size-6 shrink-0 place-items-center rounded-full bg-primary text-[0.7rem] font-bold text-primary-foreground">2</span><span>Choose <Plus aria-label="Plus" className="mx-0.5 inline size-4 align-text-bottom text-primary" /> <b>Add to Home Screen</b>, then <b>Add</b></span></li>
          <li className="flex items-center gap-2.5"><span className="grid size-6 shrink-0 place-items-center rounded-full bg-primary text-[0.7rem] font-bold text-primary-foreground">3</span><span>Open <b>Cloth-Aura</b> from your Home Screen, sign in, and turn on reminders</span></li>
        </ol>
      ) : (
      <div aria-hidden className="flex items-center gap-3 rounded-xl border bg-muted/50 px-3 py-2.5">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary text-[0.7rem] font-bold text-primary-foreground">CA</span>
        <span className="grid min-w-0 gap-0.5 leading-tight">
          <span className="truncate text-xs font-semibold">Follow-up reminder</span>
          <span className="truncate text-xs text-muted-foreground">Sharma Textiles · today at 4:30 PM</span>
        </span>
        <span className="ml-auto shrink-0 text-[0.65rem] font-medium text-muted-foreground">Example</span>
      </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {install ? (
          <Button className="h-9 px-4 shadow-sm shadow-primary/30 pointer-coarse:h-11" onClick={() => dismiss(LATER_MS)}>Got it</Button>
        ) : (
          <>
            <Button className="h-9 px-4 shadow-sm shadow-primary/30 pointer-coarse:h-11" onClick={turnOn} disabled={push.busy}>{push.busy ? "Turning on…" : "Turn on reminders"}</Button>
            <Button variant="ghost" className="h-9 pointer-coarse:h-11" onClick={() => dismiss(LATER_MS)} disabled={push.busy}>Not now</Button>
          </>
        )}
        <button type="button" onClick={() => dismiss(NEVER_MS)} disabled={push.busy} className="ml-auto rounded-md px-1 py-1 text-xs text-muted-foreground underline-offset-2 outline-none hover:text-foreground hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50 pointer-coarse:py-3">Don&apos;t ask again</button>
      </div>
    </section>,
    document.body,
  );
}
