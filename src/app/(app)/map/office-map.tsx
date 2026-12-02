"use client";

import { Box, Computer, Laptop, Monitor, Phone, Printer, Router, Server, Unplug, type LucideIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import type { AssetType } from "@/server/db/schema";
import type { MapDevice } from "@/server/services/assets";

const ICONS: Record<AssetType, LucideIcon> = {
  network: Router,
  server: Server,
  printer: Printer,
  computer: Computer,
  laptop: Laptop,
  monitor: Monitor,
  phone: Phone,
  other: Box,
};

/** Devices that start a chain without being "loose": a modem or firewall has nothing above it. */
const ROOT_TYPES = new Set<AssetType>(["network"]);

/** The cabinet at the top of a room: where the lines come from. */
const RACK_TYPES = new Set<AssetType>(["network", "server"]);

/** Inside a room: equipment first, then what people use, then accessories. */
const ROOM_ORDER: AssetType[] = ["network", "server", "printer", "computer", "laptop", "phone", "monitor", "other"];
const byRoomOrder = (a: MapDevice, b: MapDevice) => ROOM_ORDER.indexOf(a.type) - ROOM_ORDER.indexOf(b.type);

/** Only a device in use is expected to be plugged in; one in stock or in repair is not "loose". */
const isLooseDevice = (d: MapDevice, uplink: number | null) => uplink == null && !ROOT_TYPES.has(d.type) && d.status === "in_use";

type Room = { key: string; name: string; devices: MapDevice[] };
type Line = { id: number; from: number; d: string };

/**
 * The company drawn as an office: each location is a room holding its devices,
 * and a line runs from every device to the one it is plugged into.
 */
export function OfficeMap({ locations, devices }: { locations: { id: number; name: string }[]; devices: MapDevice[] }) {
  const t = useTranslations();
  const byId = useMemo(() => new Map(devices.map((d) => [d.id, d])), [devices]);
  // A link to a device that is not drawn (retired) counts as no link.
  const uplink = useCallback((d: MapDevice) => (d.connectedToId != null && byId.has(d.connectedToId) ? d.connectedToId : null), [byId]);

  const rooms = useMemo<Room[]>(() => {
    const list: Room[] = locations.map((l) => ({
      key: String(l.id),
      name: l.name,
      devices: devices.filter((d) => d.locationId === l.id).sort(byRoomOrder),
    }));
    const unplaced = devices.filter((d) => d.locationId == null || !locations.some((l) => l.id === d.locationId));
    if (unplaced.length > 0) list.push({ key: "none", name: t("map.noLocation"), devices: unplaced.sort(byRoomOrder) });
    // Rooms with network equipment first: that is where the lines start.
    const hasNetwork = (r: Room) => (r.devices.some((d) => d.type === "network") ? 0 : 1);
    return list.sort((a, b) => hasNetwork(a) - hasNetwork(b));
  }, [locations, devices, t]);

  const loose = devices.filter((d) => isLooseDevice(d, uplink(d)));
  const linkCount = devices.filter((d) => uplink(d) != null).length;

  // The device under the pointer or keyboard focus, with what it hangs from and what hangs from it.
  const [active, setActive] = useState<number | null>(null);
  const highlighted = useMemo(() => {
    if (active == null) return null;
    const ids = new Set<number>([active]);
    for (let id = uplink(byId.get(active)!); id != null && !ids.has(id); id = uplink(byId.get(id)!)) ids.add(id);
    for (const d of devices) if (uplink(d) === active) ids.add(d.id);
    return ids;
  }, [active, byId, devices, uplink]);

  // Lines are drawn between the measured tile positions, so they follow the layout at any width.
  const container = useRef<HTMLDivElement>(null);
  const tiles = useRef(new Map<number, HTMLElement>());
  const [lines, setLines] = useState<Line[]>([]);
  const [size, setSize] = useState({ width: 0, height: 0 });

  useLayoutEffect(() => {
    const box = container.current;
    if (!box) return;
    const measure = () => {
      const origin = box.getBoundingClientRect();
      const center = (id: number) => {
        const r = tiles.current.get(id)?.getBoundingClientRect();
        return r ? { x: r.left - origin.left + r.width / 2, y: r.top - origin.top + r.height / 2 } : null;
      };
      const next: Line[] = [];
      for (const d of devices) {
        const parent = uplink(d);
        if (parent == null) continue;
        const a = center(parent);
        const b = center(d.id);
        if (!a || !b) continue;
        const bend = Math.max(30, Math.abs(b.y - a.y) / 2);
        next.push({ id: d.id, from: parent, d: `M ${a.x} ${a.y} C ${a.x} ${a.y + bend}, ${b.x} ${b.y - bend}, ${b.x} ${b.y}` });
      }
      setLines(next);
      setSize({ width: origin.width, height: origin.height });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    return () => observer.disconnect();
  }, [devices, uplink]);

  const lit = (id: number) => highlighted == null || highlighted.has(id);

  const renderTile = (d: MapDevice) => {
    const Icon = ICONS[d.type];
    const parent = uplink(d);
    const isLoose = isLooseDevice(d, parent);
    return (
      <li key={d.id}>
        <Link
          href={`/assets/${d.id}`}
          ref={(el) => {
            if (el) tiles.current.set(d.id, el);
            else tiles.current.delete(d.id);
          }}
          onPointerEnter={() => setActive(d.id)}
          onPointerLeave={() => setActive(null)}
          onFocus={() => setActive(d.id)}
          onBlur={() => setActive(null)}
          data-device={d.tag}
          className={cn(
            "relative z-10 grid w-32 justify-items-center gap-1 rounded-xl border bg-card px-2 py-2.5 text-center shadow-sm transition-[opacity,box-shadow] outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
            isLoose && "border-dashed border-amber-500",
            d.status !== "in_use" && "bg-muted text-muted-foreground",
            highlighted?.has(d.id) && "ring-2 ring-primary",
            !lit(d.id) && "opacity-40",
          )}
        >
          <Icon className={cn("size-6", d.type === "network" ? "text-primary" : "text-foreground/80")} aria-hidden />
          <span className="line-clamp-2 text-xs leading-tight font-medium">{d.name}</span>
          <span className="font-mono text-[10px] text-muted-foreground">{d.ipAddress ?? d.tag}</span>
          {d.status !== "in_use" ? <span className="text-[10px]">{t(`assets.statuses.${d.status}`)}</span> : null}
          {isLoose ? (
            <span className="flex items-center gap-1 text-[10px] text-amber-600 dark:text-amber-400">
              <Unplug className="size-3" aria-hidden />
              {t("map.loose")}
            </span>
          ) : null}
          <span className="sr-only">{parent != null ? t("map.connectedTo", { name: byId.get(parent)!.name }) : null}</span>
        </Link>
      </li>
    );
  };

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
        <span data-testid="map-summary">{t("map.summary", { devices: devices.length, links: linkCount, loose: loose.length })}</span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block size-3 rounded border border-dashed border-amber-500" aria-hidden />
          {t("map.looseLegend")}
        </span>
      </div>
      <p className="text-sm text-muted-foreground">{t("map.hint")}</p>

      <div ref={container} className="relative">
        <svg
          className="pointer-events-none absolute inset-0 z-[5] overflow-visible"
          width={size.width}
          height={size.height}
          aria-hidden
          data-testid="map-lines"
        >
          {lines.map((line) => {
            const on = highlighted != null && highlighted.has(line.id) && highlighted.has(line.from);
            return (
              <path
                key={line.id}
                d={line.d}
                fill="none"
                className={cn(
                  "transition-[stroke,opacity]",
                  on ? "stroke-primary" : "stroke-muted-foreground/40",
                  highlighted != null && !on && "opacity-20",
                )}
                strokeWidth={on ? 2.5 : 1.5}
              />
            );
          })}
        </svg>

        <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-3">
          {rooms.map((room) => (
            <section
              key={room.key}
              aria-label={room.name}
              className={cn(
                "grid content-start gap-3 rounded-2xl border-2 bg-muted/20 p-4",
                room.key === "none" ? "border-dashed" : "border-border",
              )}
            >
              <h2 className="flex items-baseline justify-between gap-2 text-sm font-semibold">
                <span>{room.name}</span>
                <span className="text-xs font-normal text-muted-foreground">{t("map.roomCount", { count: room.devices.length })}</span>
              </h2>
              {room.devices.length === 0 ? (
                <p className="text-xs text-muted-foreground">{t("map.emptyRoom")}</p>
              ) : (
                <>
                  {room.devices.some((d) => RACK_TYPES.has(d.type)) ? (
                    <ul aria-label={t("map.rack")} className="flex flex-wrap gap-3 rounded-xl border border-dashed bg-background/60 p-2">
                      {room.devices.filter((d) => RACK_TYPES.has(d.type)).map(renderTile)}
                    </ul>
                  ) : null}
                  <ul className="flex flex-wrap gap-3">{room.devices.filter((d) => !RACK_TYPES.has(d.type)).map(renderTile)}</ul>
                </>
              )}
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}
