"use client";

import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type RefObject } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

/** The form's values as one comparable string (files are not part of these forms). */
function serialize(form: HTMLFormElement): string {
  return JSON.stringify([...new FormData(form)].filter(([, value]) => typeof value === "string"));
}

type Leaving = { kind: "link"; href: string } | { kind: "traverse"; key: string };

/** The parts of the Navigation API used here (not in every browser, nor in TypeScript's DOM types yet). */
type NavigateEventLike = Event & { navigationType: string; cancelable: boolean; destination: { key: string } };
type NavigationLike = {
  addEventListener(type: "navigate", listener: (event: NavigateEventLike) => void): void;
  removeEventListener(type: "navigate", listener: (event: NavigateEventLike) => void): void;
  traverseTo(key: string): unknown;
};

/**
 * Warns before leaving a page whose form has changes that were not saved (QA UX note).
 * - a link inside the app: this dialog;
 * - reload, closing the tab, another site: the browser's own question;
 * - the browser's back and forward buttons: this dialog, where the Navigation API exists.
 * "Changed" means the values differ from when the form appeared, so typing and
 * undoing it again does not count. Saving resets the comparison.
 */
export function UnsavedChangesGuard({ form }: { form: RefObject<HTMLFormElement | null> }) {
  const t = useTranslations("unsaved");
  const router = useRouter();
  const [leaving, setLeaving] = useState<Leaving | null>(null);
  const baseline = useRef<string | null>(null);
  const released = useRef(false);

  useEffect(() => {
    const element = form.current;
    if (!element) return;
    baseline.current = serialize(element);
    released.current = false;

    const isDirty = () => !released.current && baseline.current !== null && serialize(element) !== baseline.current;

    // After a save that keeps the page (form.reset() in useFormAction), the saved values are the new start.
    const onReset = () => setTimeout(() => (baseline.current = serialize(element)), 0);

    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (!isDirty()) return;
      event.preventDefault();
      event.returnValue = "";
    };

    // Capture phase, so this runs before Next's <Link> handler and can stop it.
    const onClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = (event.target as Element | null)?.closest?.("a[href]");
      if (!(link instanceof HTMLAnchorElement)) return;
      if ((link.target && link.target !== "_self") || link.hasAttribute("download")) return;
      const url = new URL(link.href, window.location.href);
      if (url.origin !== window.location.origin) return; // another site: the browser asks (beforeunload)
      if (url.pathname === window.location.pathname && url.search === window.location.search) return;
      if (!isDirty()) return;
      event.preventDefault();
      event.stopPropagation();
      setLeaving({ kind: "link", href: `${url.pathname}${url.search}${url.hash}` });
    };

    // Back and forward go through the Navigation API's "navigate" event, which, unlike
    // popstate, comes before the move and can be cancelled. Browsers without it only
    // get the browser's own question on a full page change.
    const navigation = (window as { navigation?: NavigationLike }).navigation;
    const onNavigate = (event: NavigateEventLike) => {
      if (event.navigationType !== "traverse" || !event.cancelable || !isDirty()) return;
      event.preventDefault();
      setLeaving({ kind: "traverse", key: event.destination.key });
    };

    element.addEventListener("reset", onReset);
    window.addEventListener("beforeunload", onBeforeUnload);
    document.addEventListener("click", onClick, true);
    navigation?.addEventListener("navigate", onNavigate);
    return () => {
      element.removeEventListener("reset", onReset);
      window.removeEventListener("beforeunload", onBeforeUnload);
      document.removeEventListener("click", onClick, true);
      navigation?.removeEventListener("navigate", onNavigate);
    };
  }, [form]);

  function leave() {
    const target = leaving;
    setLeaving(null);
    released.current = true;
    if (target?.kind === "link") router.push(target.href);
    else if (target?.kind === "traverse") (window as { navigation?: NavigationLike }).navigation?.traverseTo(target.key);
  }

  return (
    <Dialog open={leaving !== null} onOpenChange={(open) => (open ? null : setLeaving(null))}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("title")}</DialogTitle>
          <DialogDescription>{t("description")}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => setLeaving(null)}>
            {t("stay")}
          </Button>
          <Button type="button" variant="destructive" onClick={leave}>
            {t("leave")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
