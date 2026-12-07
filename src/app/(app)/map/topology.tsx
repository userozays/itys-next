"use client";

import { Box, Computer, Globe, Laptop, Monitor, Phone, Printer, Router, Server, type LucideIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { INTERNET, layoutTopology, NODE, type TopologyLayout } from "@/lib/topology-layout";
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

const STATUS_COLOR: Record<string, string> = {
  in_use: "fill-emerald-500",
  in_repair: "fill-amber-500",
  in_stock: "fill-zinc-400",
  retired: "fill-zinc-400",
};

export type TopologyFocus =
  | { kind: "device"; id: number; n: number }
  | { kind: "room"; key: string; n: number }
  | { kind: "all"; n: number }
  | { kind: "zoom"; factor: number; n: number }
  | { kind: "rotate"; dir: 1 | -1; n: number }
  | null;

export type TopologyProps = {
  locations: { id: number; name: string }[];
  devices: MapDevice[];
  grouped: boolean;
  highlighted: Set<number> | null;
  selectedId: number | null;
  focus: TopologyFocus;
  onHover: (id: number | null) => void;
  onSelect: (id: number | null) => void;
  reducedMotion: boolean;
};

type View = { x: number; y: number; scale: number };
const MIN_SCALE = 0.15;
const MAX_SCALE = 3;
const clampScale = (s: number) => Math.min(MAX_SCALE, Math.max(MIN_SCALE, s));
const shorten = (text: string, max = 15) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

/** Below this zoom the rooms close into a summary; below IP_FROM addresses are hidden. */
const COLLAPSE_BELOW = 0.5;
const IP_FROM = 0.75;

const lengthOf = (points: [number, number][]) =>
  points.reduce((sum, [x, y], i) => (i === 0 ? 0 : sum + Math.hypot(x - points[i - 1]![0], y - points[i - 1]![1])), 0);

/** What a closed room holds: an icon and a count per kind of device. */
function ZoneSummary({ zone }: { zone: TopologyLayout["zones"][number] }) {
  const kinds = (Object.keys(ICONS) as AssetType[]).filter((k) => zone.byType[k]);
  const top = zone.y + 40 + (zone.switches.length > 0 ? 92 : 0);
  const midY = top + (zone.y + zone.height - top) / 2;
  const step = 78;
  const startX = zone.x + zone.width / 2 - ((kinds.length - 1) * step) / 2;
  return (
    <g aria-hidden>
      {kinds.map((k, i) => {
        const Icon = ICONS[k];
        const x = startX + i * step;
        return (
          <g key={k} transform={`translate(${x} ${midY})`}>
            <Icon x={-26} y={-14} width={28} height={28} className="text-muted-foreground" />
            <text x={8} y={9} className="fill-foreground text-[26px] font-medium">
              {zone.byType[k]}
            </text>
          </g>
        );
      })}
    </g>
  );
}

/** Room left at the top for the finder and room shortcuts that sit over the drawing. */
const TOP_BAR = 60;

/** Fits a box of the drawing into the visible area below the top bar, with a margin. */
function fitBox(box: { x: number; y: number; width: number; height: number }, size: { width: number; height: number }, maxScale = 1.1): View {
  const height = size.height - TOP_BAR;
  const scale = clampScale(Math.min(size.width / (box.width + 40), height / (box.height + 40), maxScale));
  return { scale, x: size.width / 2 - (box.x + box.width / 2) * scale, y: TOP_BAR + height / 2 - (box.y + box.height / 2) * scale };
}

/**
 * The network as a diagram (like a network simulator): internet, network gear in
 * tiers, devices grouped by room. Drag to move, wheel to zoom where the pointer is.
 */
export function Topology({ locations, devices, grouped, highlighted, selectedId, focus, onHover, onSelect, reducedMotion }: TopologyProps) {
  const t = useTranslations();
  const layout: TopologyLayout = useMemo(
    () => layoutTopology(locations, devices, { noLocation: t("map.noLocation"), loose: t("map.looseGroup"), all: t("map.allDevices") }, grouped),
    [locations, devices, grouped, t],
  );

  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [view, setView] = useState<View>({ x: 0, y: 0, scale: 1 });
  const [animate, setAnimate] = useState(false);
  const whole = { x: 0, y: 0, width: layout.width, height: layout.height };

  // Measure the area; fit the whole network the first time and whenever the network changes.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setSize({ width: entry!.contentRect.width, height: entry!.contentRect.height }));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const [fittedFor, setFittedFor] = useState<TopologyLayout | null>(null);
  if (size.width > 0 && fittedFor !== layout) {
    setFittedFor(layout);
    setView(fitBox(whole, size));
  }

  // Requests from the buttons, the finder and the room shortcuts.
  const [handled, setHandled] = useState(0);
  if (focus && focus.n !== handled && size.width > 0) {
    setHandled(focus.n);
    setAnimate(true);
    if (focus.kind === "all") setView(fitBox(whole, size));
    else if (focus.kind === "zoom") {
      const scale = clampScale(view.scale * focus.factor);
      const cx = size.width / 2;
      const cy = size.height / 2;
      setView({ scale, x: cx - (cx - view.x) * (scale / view.scale), y: cy - (cy - view.y) * (scale / view.scale) });
    } else if (focus.kind === "device") {
      const n = layout.nodes.get(focus.id);
      if (n) {
        const scale = Math.max(view.scale, 1);
        // The details panel covers the left, so the device is shown right of centre.
        setView({ scale, x: size.width * 0.6 - n.x * scale, y: TOP_BAR + (size.height - TOP_BAR) / 2 - n.y * scale });
      }
    } else if (focus.kind === "room") {
      const zone = layout.zones.find((z) => z.key === focus.key);
      if (zone) setView(fitBox(zone, size, 1.3));
    }
  }

  // Wheel zoom around the pointer; React's wheel events are passive, so it is attached by hand.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const px = e.clientX - rect.left;
      const py = e.clientY - rect.top;
      setAnimate(false);
      setView((v) => {
        const scale = clampScale(v.scale * Math.exp(-e.deltaY * 0.0015));
        return { scale, x: px - (px - v.x) * (scale / v.scale), y: py - (py - v.y) * (scale / v.scale) };
      });
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  // The device under the pointer is read on press: once the pointer is captured for
  // dragging, the release is reported on the drawing, not on the device.
  const drag = useRef<{ x: number; y: number; moved: boolean; device: number | null } | null>(null);
  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const target = (e.target as Element).closest("[data-device-id]");
    drag.current = { x: e.clientX, y: e.clientY, moved: false, device: target ? Number(target.getAttribute("data-device-id")) : null };
    e.currentTarget.setPointerCapture(e.pointerId);
    setAnimate(false);
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (!d.moved && Math.hypot(dx, dy) < 4) return;
    d.moved = true;
    d.x = e.clientX;
    d.y = e.clientY;
    setView((v) => ({ ...v, x: v.x + dx, y: v.y + dy }));
  };
  const onPointerUp = () => {
    const d = drag.current;
    drag.current = null;
    // A click: on a device selects it, on empty space clears the selection.
    if (d && !d.moved) onSelect(d.device);
  };

  // From afar the rooms close into a summary and addresses are hidden; up close everything shows.
  const collapsed = view.scale < COLLAPSE_BELOW;
  const showIp = view.scale >= IP_FROM;
  const roomSwitches = useMemo(() => new Set(layout.zones.flatMap((z) => z.switches)), [layout]);

  // A device reaches the internet when it and everything above it is in use: its line carries light.
  const reachable = useMemo(() => {
    const byId = new Map(devices.map((d) => [d.id, d]));
    const memo = new Map<number, boolean>();
    const check = (id: number, seen = new Set<number>()): boolean => {
      if (memo.has(id)) return memo.get(id)!;
      const d = byId.get(id);
      let ok = false;
      if (d && d.status === "in_use" && !seen.has(id)) {
        seen.add(id);
        const parent = d.connectedToId != null && byId.has(d.connectedToId) ? d.connectedToId : null;
        ok = parent == null ? d.type === "network" : check(parent, seen);
      }
      memo.set(id, ok);
      return ok;
    };
    return check;
  }, [devices]);

  const lit = (id: number) => highlighted == null || highlighted.has(id);
  const edgeOn = (child: number, parent: number) => highlighted != null && highlighted.has(child) && (parent === INTERNET || highlighted.has(parent));
  const path = (points: [number, number][]) => points.map(([x, y], i) => `${i ? "L" : "M"}${x} ${y}`).join(" ");
  const half = NODE.icon / 2;

  return (
    <div
      ref={box}
      className="size-full cursor-grab touch-none select-none active:cursor-grabbing"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={() => (drag.current = null)}
      data-testid="topology"
    >
      <svg width="100%" height="100%" role="img" aria-label={t("map.topologyLabel")}>
        <g
          style={{
            transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})`,
            transformOrigin: "0 0",
            transition: animate ? "transform 350ms cubic-bezier(0.22, 1, 0.36, 1)" : undefined,
          }}
        >
          {layout.zones.map((z) => (
            <g key={z.key} data-zone={z.key}>
              <rect
                x={z.x}
                y={z.y}
                width={z.width}
                height={z.height}
                rx={14}
                className={cn("stroke-border fill-muted/30", z.loose && "stroke-amber-500/70 fill-amber-500/5")}
                strokeWidth={1.5}
                strokeDasharray="6 5"
              />
              <text x={z.x + 14} y={z.y + 20} className={cn("text-[13px] font-medium", z.loose ? "fill-amber-600 dark:fill-amber-400" : "fill-foreground")}>
                {z.name}
                <tspan className="fill-muted-foreground font-normal"> · {t("map.roomCount", { count: z.count })}</tspan>
              </text>
              {collapsed ? <ZoneSummary zone={z} /> : null}
            </g>
          ))}

          {layout.edges
            .filter((e) => !(collapsed && e.inZone))
            .map((e) => (
              <path
                key={`${e.child}-${e.parent}`}
                d={path(e.points)}
                fill="none"
                className={cn("stroke-muted-foreground transition-opacity", highlighted != null ? "opacity-15" : e.inZone ? "opacity-30" : "opacity-50")}
                strokeWidth={e.inZone ? 1 : 1.4}
                strokeLinejoin="round"
              />
            ))}
          {/* Lines of the device in focus, on top of the others. */}
          {layout.edges
            .filter((e) => edgeOn(e.child, e.parent))
            .map((e) => (
              <path key={`on-${e.child}`} d={path(e.points)} fill="none" className="stroke-primary" strokeWidth={2.6} strokeLinejoin="round" />
            ))}
          {/* Light running down every line that reaches the internet; blue and faster on the line in focus. */}
          {reducedMotion
            ? null
            : layout.edges
                .filter((e) => reachable(e.child) && (highlighted == null ? !(collapsed && e.inZone) : edgeOn(e.child, e.parent)))
                .map((e) => {
                  const on = highlighted != null;
                  const seconds = Math.max(0.8, lengthOf(e.points) / (on ? 220 : 110));
                  return (
                    <circle key={`pulse-${e.child}`} r={on ? 4 : 3} className={on ? "fill-primary" : "fill-emerald-500"} data-pulse>
                      <animateMotion
                        dur={`${seconds}s`}
                        begin={`-${((e.child * 0.37) % 1) * seconds}s`}
                        repeatCount="indefinite"
                        path={path(e.points)}
                        keyPoints="1;0"
                        keyTimes="0;1"
                        calcMode="linear"
                      />
                    </circle>
                  );
                })}

          {(() => {
            const n = layout.nodes.get(INTERNET)!;
            const on = highlighted != null && layout.edges.some((e) => e.parent === INTERNET && edgeOn(e.child, e.parent));
            return (
              <g transform={`translate(${n.x} ${n.y})`} className={cn(highlighted != null && !on && "opacity-35")}>
                <circle r={half} className={cn("fill-card stroke-border", on && "stroke-primary")} strokeWidth={on ? 2.5 : 1} />
                <Globe x={-12} y={-12} width={24} height={24} className="text-violet-500" aria-hidden />
                <text y={half + 16} textAnchor="middle" className="fill-foreground text-[12px] font-medium">
                  {t("map.internet")}
                </text>
              </g>
            );
          })()}

          {devices.map((d) => {
            const n = layout.nodes.get(d.id);
            if (!n) return null;
            // Closed rooms show their summary instead, except their switches and the device in focus.
            if (collapsed && n.zone != null && !roomSwitches.has(d.id) && !(highlighted?.has(d.id) || selectedId === d.id)) return null;
            const Icon = ICONS[d.type];
            const selected = selectedId === d.id;
            const on = highlighted != null && highlighted.has(d.id);
            return (
              <g
                key={d.id}
                transform={`translate(${n.x} ${n.y})`}
                data-device-id={d.id}
                role="button"
                tabIndex={0}
                aria-label={[d.name, d.ipAddress, t(`assets.statuses.${d.status}`)].filter(Boolean).join(", ")}
                aria-pressed={selected}
                className={cn("cursor-pointer outline-none transition-opacity [&:focus-visible>rect]:stroke-ring", !lit(d.id) && "opacity-35")}
                onPointerEnter={() => onHover(d.id)}
                onPointerLeave={() => onHover(null)}
                onFocus={() => onHover(d.id)}
                onBlur={() => onHover(null)}
                onKeyDown={(e: KeyboardEvent) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onSelect(d.id);
                  }
                }}
              >
                <title>{[d.name, d.tag, d.ipAddress].filter(Boolean).join(" · ")}</title>
                <rect
                  x={-half}
                  y={-half}
                  width={NODE.icon}
                  height={NODE.icon}
                  rx={10}
                  className={cn("fill-card stroke-border", (on || selected) && "stroke-primary", selected && "fill-primary/10")}
                  strokeWidth={selected ? 2.8 : on ? 2 : 1}
                />
                <Icon
                  x={-11}
                  y={-11}
                  width={22}
                  height={22}
                  className={cn(d.type === "network" ? "text-sky-600 dark:text-sky-400" : d.type === "server" ? "text-teal-600 dark:text-teal-400" : "text-foreground/80")}
                  aria-hidden
                />
                <circle cx={half - 2} cy={-half + 2} r={5} className={cn(STATUS_COLOR[d.status], "stroke-card")} strokeWidth={2} />
                <text y={half + 15} textAnchor="middle" className="fill-foreground text-[11.5px]">
                  {shorten(d.name)}
                </text>
                {d.ipAddress && showIp ? (
                  <text y={half + 29} textAnchor="middle" className="fill-muted-foreground font-mono text-[10.5px]">
                    {d.ipAddress}
                  </text>
                ) : null}
              </g>
            );
          })}
        </g>
      </svg>
    </div>
  );
}

