"use client";

import { Group, House, Maximize, Minimize, Minus, Plus, RotateCcw, RotateCw, X } from "lucide-react";
import { useTranslations } from "next-intl";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { AssetPicker } from "@/components/asset-picker";
import { Button, buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { MapDevice } from "@/server/services/assets";
import type { Office3DProps } from "./office-3d";
import { Topology } from "./topology";

// three.js is large and needs the browser, so it is loaded only here and only when shown.
const Office3D = dynamic(() => import("./office-3d"), {
  ssr: false,
  loading: () => <div className="size-full animate-pulse bg-muted" />,
});

type FocusRequest =
  | { kind: "device"; id: number }
  | { kind: "room"; key: string }
  | { kind: "all" }
  | { kind: "zoom"; factor: number }
  | { kind: "rotate"; dir: 1 | -1 };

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

export type MapViewKind = "topology" | "office";

/**
 * The network page: a topology diagram by default, the office in 3D on request.
 * Both share the finder, the room shortcuts, the details panel and full screen.
 */
export function MapView({
  locations,
  devices,
  view,
}: {
  locations: { id: number; name: string }[];
  devices: MapDevice[];
  view: MapViewKind;
}) {
  const t = useTranslations();
  const byId = useMemo(() => new Map(devices.map((d) => [d.id, d])), [devices]);
  const uplink = useCallback((d: MapDevice) => (d.connectedToId != null && byId.has(d.connectedToId) ? d.connectedToId : null), [byId]);

  // null on the server, which cannot know.
  const webgl = useSyncExternalStore(noSubscription, webglSupport, () => null);
  const reducedMotion = useSyncExternalStore(subscribeReducedMotion, prefersReducedMotion, () => false);
  // The office needs WebGL; without it the topology is shown instead.
  const office = view === "office" && webgl !== false;
  const [grouped, setGrouped] = useState(true);

  const [hovered, setHovered] = useState<number | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [focus, setFocus] = useState<Office3DProps["focus"]>(null);

  // Full screen: the scene covers the whole window (works everywhere), and the browser's
  // own full screen is asked for on top where it is allowed. Esc leaves both.
  const [frame, setFrame] = useState<HTMLDivElement | null>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const toggleFullscreen = () => {
    if (fullscreen) {
      setFullscreen(false);
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    } else {
      setFullscreen(true);
      frame?.requestFullscreen?.().catch(() => {});
    }
  };
  const fly = (next: FocusRequest) => setFocus((current) => ({ ...next, n: (current?.n ?? 0) + 1 }));

  useEffect(() => {
    if (!fullscreen) return;
    const leave = () => {
      setFullscreen(false);
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    };
    // Caught before the search field can swallow it, like the browser's own full screen does.
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && leave();
    // The browser's Esc ends its full screen without a key event reaching the page.
    const onChange = () => !document.fullscreenElement && leave();
    window.addEventListener("keydown", onKey, true);
    document.addEventListener("fullscreenchange", onChange);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      document.removeEventListener("fullscreenchange", onChange);
    };
  }, [fullscreen]);

  // The scene changes size on entering or leaving full screen: show the whole floor again.
  const [sizedFor, setSizedFor] = useState(fullscreen);
  useEffect(() => {
    if (sizedFor === fullscreen) return; // not on first render, only on a change
    const timer = setTimeout(() => {
      setSizedFor(fullscreen);
      setFocus((current) => ({ kind: "all", n: (current?.n ?? 0) + 1 }));
    }, 200);
    return () => clearTimeout(timer);
  }, [fullscreen, sizedFor]);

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

  // Rooms to jump to, keyed as the 3D layout keys them.
  const rooms = useMemo(() => {
    const list = locations.filter((l) => devices.some((d) => d.locationId === l.id)).map((l) => ({ key: String(l.id), name: l.name }));
    if (devices.some((d) => d.locationId == null || !locations.some((l) => l.id === d.locationId)))
      list.push({ key: "none", name: t("map.noLocation") });
    return list;
  }, [devices, locations, t]);

  const chosen = selected != null ? byId.get(selected) : undefined;
  const chosenUplink = chosen ? uplink(chosen) : null;
  const pluggedIn = chosen ? devices.filter((d) => uplink(d) === chosen.id) : [];

  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div role="group" aria-label={t("map.view")} className="inline-flex rounded-lg border p-0.5">
          {(["topology", "office"] as const).map((v) => (
            <Link
              key={v}
              href={v === "topology" ? "/map" : "/map?view=office"}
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
      </div>

      {view === "office" && webgl === false ? (
        <p role="status" className="rounded-lg bg-muted px-3 py-2 text-sm">
          {t("map.noWebgl")}
        </p>
      ) : null}

      <p className="text-sm text-muted-foreground">{office ? t("map.hint3d") : t("map.hintTopology")}</p>
      <div
        ref={setFrame}
        className={cn(
          "overflow-hidden bg-background",
          fullscreen ? "fixed inset-0 z-50 h-dvh w-screen" : "relative h-[70vh] min-h-[420px] rounded-xl border",
        )}
        data-testid="map-frame"
      >
        {/* Finding a device and the room shortcuts sit on the scene, so they stay in full screen. */}
        <div className="pointer-events-none absolute inset-x-3 top-3 z-10 flex flex-wrap items-start justify-between gap-2">
          {rooms.length > 1 && (office || grouped) ? (
            <div
              role="group"
              aria-label={t("map.rooms")}
              className="pointer-events-auto flex max-w-full flex-wrap items-center gap-1 rounded-xl border bg-card/90 p-1 shadow-sm backdrop-blur"
            >
              {rooms.map((r) => (
                <Button key={r.key} type="button" variant="ghost" size="xs" onClick={() => fly({ kind: "room", key: r.key })}>
                  {r.name}
                </Button>
              ))}
            </div>
          ) : (
            <span />
          )}
          <div className="pointer-events-auto w-full rounded-lg bg-card/90 shadow-sm backdrop-blur sm:w-64">
            <AssetPicker
              key={selected ?? "none"}
              name="find"
              groups={finderGroups}
              ariaLabel={t("map.find")}
              placeholder={t("map.find")}
              emptyText={t("assets.pickerEmpty")}
              portalContainer={frame}
              className="w-full"
              onValueChange={(value) => {
                if (!value) return;
                setSelected(Number(value));
                fly({ kind: "device", id: Number(value) });
              }}
            />
          </div>
        </div>
        {!office ? (
          <Topology
            locations={locations}
            devices={devices}
            grouped={grouped}
            highlighted={highlighted}
            selectedId={selected}
            focus={focus}
            onHover={setHovered}
            onSelect={setSelected}
            reducedMotion={reducedMotion}
          />
        ) : webgl ? (
          <Office3D
            locations={locations}
            devices={devices}
            noLocationName={t("map.noLocation")}
            highlighted={highlighted}
            selectedId={selected}
            hoveredId={hovered}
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
        {!office || webgl ? (
          <div
            className="absolute right-3 bottom-3 grid gap-1 rounded-xl border bg-card/90 p-1 shadow-md backdrop-blur"
            role="group"
            aria-label={t("map.controls")}
          >
            {(
              [
                { label: t("map.zoomIn"), icon: Plus, request: { kind: "zoom", factor: 1.5 } },
                { label: t("map.zoomOut"), icon: Minus, request: { kind: "zoom", factor: 1 / 1.5 } },
                ...(office
                  ? [
                      { label: t("map.turnLeft"), icon: RotateCcw, request: { kind: "rotate", dir: -1 } as FocusRequest },
                      { label: t("map.turnRight"), icon: RotateCw, request: { kind: "rotate", dir: 1 } as FocusRequest },
                    ]
                  : []),
                { label: t("map.resetView"), icon: House, request: { kind: "all" } },
              ] satisfies { label: string; icon: typeof Plus; request: FocusRequest }[]
            ).map(({ label, icon: Icon, request }) => (
              <Button
                key={label}
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={label}
                title={label}
                onClick={() => fly(request)}
              >
                <Icon className="size-4" aria-hidden />
              </Button>
            ))}
            {!office ? (
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={t("map.groupByRoom")}
                title={t("map.groupByRoom")}
                aria-pressed={grouped}
                className={cn(grouped && "bg-muted")}
                onClick={() => {
                  setGrouped((g) => !g);
                  fly({ kind: "all" });
                }}
              >
                <Group className="size-4" aria-hidden />
              </Button>
            ) : null}
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={fullscreen ? t("map.exitFullscreen") : t("map.fullscreen")}
              title={fullscreen ? t("map.exitFullscreen") : t("map.fullscreen")}
              aria-pressed={fullscreen}
              onClick={toggleFullscreen}
            >
              {fullscreen ? <Minimize className="size-4" aria-hidden /> : <Maximize className="size-4" aria-hidden />}
            </Button>
          </div>
        ) : null}
        {chosen ? (
          <aside
            aria-label={t("map.details")}
            className="absolute top-16 left-3 z-10 grid w-72 max-w-[calc(100%-1.5rem)] gap-2 rounded-xl border bg-card/95 p-4 text-sm shadow-lg backdrop-blur"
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
    </div>
  );
}
