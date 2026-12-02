"use client";

import { X } from "lucide-react";
import { useTranslations } from "next-intl";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useCallback, useMemo, useState, useSyncExternalStore } from "react";
import { AssetPicker } from "@/components/asset-picker";
import { Button, buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { MapDevice } from "@/server/services/assets";
import type { Office3DProps } from "./office-3d";
import { OfficeMap } from "./office-map";

// three.js is large and needs the browser, so it is loaded only here and only when shown.
const Office3D = dynamic(() => import("./office-3d"), {
  ssr: false,
  loading: () => <div className="size-full animate-pulse bg-muted" />,
});

type FocusRequest = { kind: "device"; id: number } | { kind: "room"; key: string } | { kind: "all" };

function hasWebGL(): boolean {
  try {
    const canvas = document.createElement("canvas");
    return Boolean(canvas.getContext("webgl2") ?? canvas.getContext("webgl"));
  } catch {
    return false;
  }
}

let webglCache: boolean | undefined;
const webglSupport = () => (webglCache ??= hasWebGL());
const noSubscription = () => () => {};

const MOTION_QUERY = "(prefers-reduced-motion: reduce)";
const prefersReducedMotion = () => window.matchMedia(MOTION_QUERY).matches;
function subscribeReducedMotion(onChange: () => void) {
  const query = window.matchMedia(MOTION_QUERY);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

/** The office plan: 3D by default, 2D on request or where WebGL is missing. */
export function MapView({ locations, devices, view }: { locations: { id: number; name: string }[]; devices: MapDevice[]; view: "3d" | "2d" }) {
  const t = useTranslations();
  const byId = useMemo(() => new Map(devices.map((d) => [d.id, d])), [devices]);
  const uplink = useCallback((d: MapDevice) => (d.connectedToId != null && byId.has(d.connectedToId) ? d.connectedToId : null), [byId]);

  // null on the server, which cannot know.
  const webgl = useSyncExternalStore(noSubscription, webglSupport, () => null);
  const reducedMotion = useSyncExternalStore(subscribeReducedMotion, prefersReducedMotion, () => false);
  const show3d = view === "3d" && webgl !== false;

  const [hovered, setHovered] = useState<number | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [focus, setFocus] = useState<Office3DProps["focus"]>(null);
  const fly = (next: FocusRequest) => setFocus((current) => ({ ...next, n: (current?.n ?? 0) + 1 }));

  // The device in focus lights up with the chain it hangs from and what is plugged into it.
  const active = hovered ?? selected;
  const highlighted = useMemo(() => {
    if (active == null || !byId.has(active)) return null;
    const ids = new Set<number>([active]);
    for (let id = uplink(byId.get(active)!); id != null && !ids.has(id); id = uplink(byId.get(id)!)) ids.add(id);
    for (const d of devices) if (uplink(d) === active) ids.add(d.id);
    return ids;
  }, [active, byId, devices, uplink]);

  const roomName = (d: MapDevice) => locations.find((l) => l.id === d.locationId)?.name ?? t("map.noLocation");
  const finderGroups = useMemo(() => {
    const groups = new Map<string, { value: string; label: string }[]>();
    for (const d of devices) {
      const room = locations.find((l) => l.id === d.locationId)?.name ?? t("map.noLocation");
      if (!groups.has(room)) groups.set(room, []);
      groups.get(room)!.push({ value: String(d.id), label: `${d.name} (${d.tag})` });
    }
    return [...groups].map(([value, items]) => ({ value, items }));
  }, [devices, locations, t]);

  const chosen = selected != null ? byId.get(selected) : undefined;
  const chosenUplink = chosen ? uplink(chosen) : null;
  const pluggedIn = chosen ? devices.filter((d) => uplink(d) === chosen.id) : [];

  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div role="group" aria-label={t("map.view")} className="inline-flex rounded-lg border p-0.5">
          {(["3d", "2d"] as const).map((v) => (
            <Link
              key={v}
              href={v === "3d" ? "/map" : "/map?view=2d"}
              aria-current={view === v ? "page" : undefined}
              className={cn(
                "rounded-md px-3 py-1 text-sm",
                view === v ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {t(`map.views.${v}`)}
            </Link>
          ))}
        </div>
        {show3d ? (
          <div className="flex min-w-0 flex-1 items-center justify-end gap-2 sm:flex-none">
            <AssetPicker
              key={selected ?? "none"}
              name="find"
              groups={finderGroups}
              ariaLabel={t("map.find")}
              placeholder={t("map.find")}
              emptyText={t("assets.pickerEmpty")}
              className="w-full sm:w-64"
              onValueChange={(value) => {
                if (!value) return;
                setSelected(Number(value));
                fly({ kind: "device", id: Number(value) });
              }}
            />
            <Button type="button" variant="outline" size="sm" onClick={() => fly({ kind: "all" })}>
              {t("map.resetView")}
            </Button>
          </div>
        ) : null}
      </div>

      {view === "3d" && webgl === false ? (
        <p role="status" className="rounded-lg bg-muted px-3 py-2 text-sm">
          {t("map.noWebgl")}
        </p>
      ) : null}

      {show3d ? (
        <>
          <p className="text-sm text-muted-foreground">{t("map.hint3d")}</p>
          <div className="relative h-[70vh] min-h-[420px] overflow-hidden rounded-xl border" data-testid="office-3d-frame">
            {webgl ? (
              <Office3D
                locations={locations}
                devices={devices}
                noLocationName={t("map.noLocation")}
                highlighted={highlighted}
                selectedId={selected}
                focus={focus}
                onHover={setHovered}
                onSelect={setSelected}
                onRoomFocus={(key) => fly({ kind: "room", key })}
                uplink={uplink}
                reducedMotion={reducedMotion}
              />
            ) : (
              <div className="size-full animate-pulse bg-muted" />
            )}
            {chosen ? (
              <aside
                aria-label={t("map.details")}
                className="absolute top-3 left-3 grid w-72 max-w-[calc(100%-1.5rem)] gap-2 rounded-xl border bg-card/95 p-4 text-sm shadow-lg backdrop-blur"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate font-semibold">{chosen.name}</p>
                    <p className="font-mono text-xs text-muted-foreground">{chosen.tag}</p>
                  </div>
                  <Button type="button" variant="ghost" size="icon-sm" aria-label={t("common.close")} onClick={() => setSelected(null)}>
                    <X className="size-4" aria-hidden />
                  </Button>
                </div>
                <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
                  <dt className="text-muted-foreground">{t("assets.type")}</dt>
                  <dd>{t(`assets.types.${chosen.type}`)}</dd>
                  <dt className="text-muted-foreground">{t("assets.status")}</dt>
                  <dd>{t(`assets.statuses.${chosen.status}`)}</dd>
                  <dt className="text-muted-foreground">{t("assets.location")}</dt>
                  <dd>{roomName(chosen)}</dd>
                  {chosen.ipAddress ? (
                    <>
                      <dt className="text-muted-foreground">{t("assets.ipAddress")}</dt>
                      <dd className="font-mono text-xs leading-5">{chosen.ipAddress}</dd>
                    </>
                  ) : null}
                  {chosen.assignedTo ? (
                    <>
                      <dt className="text-muted-foreground">{t("assets.assignedTo")}</dt>
                      <dd>{chosen.assignedTo}</dd>
                    </>
                  ) : null}
                  <dt className="text-muted-foreground">{t("assets.connectedTo")}</dt>
                  <dd>
                    {chosenUplink != null ? (
                      <button
                        type="button"
                        className="text-left underline-offset-4 hover:underline"
                        onClick={() => {
                          setSelected(chosenUplink);
                          fly({ kind: "device", id: chosenUplink });
                        }}
                      >
                        {byId.get(chosenUplink)!.name}
                      </button>
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </dd>
                  <dt className="text-muted-foreground">{t("map.pluggedIn")}</dt>
                  <dd>{pluggedIn.length}</dd>
                </dl>
                <Link href={`/assets/${chosen.id}`} className={buttonVariants({ variant: "outline", size: "sm" })}>
                  {t("map.openDevice")}
                </Link>
              </aside>
            ) : null}
          </div>
        </>
      ) : (
        <OfficeMap locations={locations} devices={devices} />
      )}
    </div>
  );
}
