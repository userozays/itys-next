/**
 * Lays a company's network out as a tree, like a network diagram: the internet at
 * the top, then network gear and servers in tiers by how far they are from it, and
 * at the bottom every other device, grouped by room. A switch that serves one room
 * (most of what is plugged into it is there) is drawn inside that room, so a room
 * has a single line up to the rest of the network. A device plugged into another
 * end device (a monitor into a computer) sits right after it. Devices with nothing
 * entered as their connection get a group of their own. Units are pixels of the
 * drawing; pure, so it is tested without a browser.
 */

type DeviceType = "computer" | "laptop" | "server" | "printer" | "network" | "monitor" | "phone" | "other";

export type TopologyDevice = { id: number; type: DeviceType; locationId: number | null; connectedToId: number | null; name: string };

export const INTERNET = -1;
export const NODE = { icon: 40, cellWidth: 104, cellHeight: 92 };

export type TopologyNode = { id: number; x: number; y: number; zone: string | null };
export type TopologyZone = {
  key: string;
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  loose: boolean;
  /** Devices in the room (its own switches not counted), by type, for the summary shown from afar. */
  count: number;
  byType: Partial<Record<DeviceType, number>>;
  /** Switches drawn inside this room. */
  switches: number[];
};
/** A line from a device up to the one it is plugged into, as a polyline. `inZone` lines stay inside one room. */
export type TopologyEdge = { child: number; parent: number; points: [number, number][]; inZone: boolean };
export type TopologyLayout = { nodes: Map<number, TopologyNode>; zones: TopologyZone[]; edges: TopologyEdge[]; width: number; height: number };

const INFRA = new Set<DeviceType>(["network", "server"]);
const TYPE_ORDER: DeviceType[] = ["network", "server", "computer", "laptop", "monitor", "phone", "printer", "other"];

const MARGIN = 40;
const TIER_GAP = 120;
const TIER_SPACING = 140;
const ZONE = { columns: 5, padding: 14, header: 40, switchRow: 92, gutter: 36, rowGap: 36, perRow: 3 };
const LANE = 6; // lines sharing a gutter run side by side, this far apart
/** A switch belongs to a room when at least this share of what is plugged into it is there. */
const LOCAL_SHARE = 0.6;

export function layoutTopology(
  locations: { id: number; name: string }[],
  devices: TopologyDevice[],
  names: { noLocation: string; loose: string; all: string },
  grouped = true,
): TopologyLayout {
  const byId = new Map(devices.map((d) => [d.id, d]));
  const up = (d: TopologyDevice) => (d.connectedToId != null && byId.has(d.connectedToId) && d.connectedToId !== d.id ? d.connectedToId : null);

  // Infrastructure with no connection that is not network gear (a lone server) is loose.
  const isLoose = (d: TopologyDevice) => up(d) == null && d.type !== "network";
  const infra = devices.filter((d) => INFRA.has(d.type) && !isLoose(d));
  const ends = devices.filter((d) => !INFRA.has(d.type) && !isLoose(d));
  const loose = devices.filter(isLoose);
  const attachedTo = (d: TopologyDevice) => {
    const p = up(d);
    return p != null && !INFRA.has(byId.get(p)!.type) && !isLoose(byId.get(p)!) ? p : null;
  };

  const known = new Set(locations.map((l) => l.id));
  const roomKey = (d: TopologyDevice) => (!grouped ? "all" : d.locationId != null && known.has(d.locationId) ? String(d.locationId) : "none");

  // Room switches: network gear with no gear under it, serving mostly one room.
  const localZone = new Map<number, string>();
  if (grouped) {
    for (const s of infra.filter((d) => d.type === "network")) {
      if (infra.some((g) => up(g) === s.id)) continue;
      const served = ends.filter((e) => up(e) === s.id);
      if (served.length < 2) continue;
      const counts = new Map<string, number>();
      served.forEach((e) => counts.set(roomKey(e), (counts.get(roomKey(e)) ?? 0) + 1));
      const [room, n] = [...counts].sort((a, b) => b[1] - a[1])[0]!;
      if (n / served.length >= LOCAL_SHARE) localZone.set(s.id, room);
    }
  }

  // Tiers of the remaining gear: a root (no gear above it) hangs from the internet.
  const depth = new Map<number, number>();
  const depthOf = (d: TopologyDevice, seen = new Set<number>()): number => {
    if (depth.has(d.id)) return depth.get(d.id)!;
    const parent = up(d);
    const p = parent != null ? byId.get(parent)! : null;
    const value = p && INFRA.has(p.type) && !isLoose(p) && !seen.has(p.id) ? depthOf(p, seen.add(d.id)) + 1 : 1;
    depth.set(d.id, value);
    return value;
  };
  const tiers: TopologyDevice[][] = [];
  for (const d of infra.filter((d) => !localZone.has(d.id))) (tiers[depthOf(d) - 1] ??= []).push(d);
  const tierList = tiers.filter((t) => t && t.length > 0);

  // Zones: rooms, or a single group; loose devices last.
  const zoneNames = new Map<string, string>([["all", names.all], ["none", names.noLocation], ...locations.map((l) => [String(l.id), l.name] as [string, string])]);
  const zoneKeys = [...new Set([...ends.map(roomKey), ...localZone.values()])].sort((a, b) =>
    (zoneNames.get(a) ?? "").localeCompare(zoneNames.get(b) ?? "", "tr"),
  );
  const zoneDevices = new Map(zoneKeys.map((k) => [k, ends.filter((d) => roomKey(d) === k)]));
  if (loose.length > 0) zoneDevices.set("loose", loose);
  const allZoneKeys = [...zoneKeys, ...(loose.length > 0 ? ["loose"] : [])];

  // Width of the drawing: zones in a grid of equal columns, so the gutters line up.
  const zoneWidth = ZONE.columns * NODE.cellWidth + ZONE.padding * 2;
  const perRow = Math.max(1, Math.min(ZONE.perRow, allZoneKeys.length));
  const zonesWidth = perRow * zoneWidth + (perRow - 1) * ZONE.gutter;
  const tiersWidth = Math.max(1, ...tierList.map((t) => t.length)) * TIER_SPACING;
  const width = MARGIN * 2 + Math.max(zonesWidth, tiersWidth);
  const center = width / 2;

  const nodes = new Map<number, TopologyNode>();
  nodes.set(INTERNET, { id: INTERNET, x: center, y: MARGIN + NODE.icon / 2, zone: null });

  // Tiers, each ordered under its parents so lines cross as little as possible.
  tierList.forEach((tier, i) => {
    const parentX = (d: TopologyDevice) => {
      const p = up(d);
      return p != null && nodes.has(p) ? nodes.get(p)!.x : center;
    };
    tier.sort((a, b) => parentX(a) - parentX(b) || a.name.localeCompare(b.name, "tr"));
    const y = MARGIN + NODE.icon / 2 + (i + 1) * TIER_GAP;
    tier.forEach((d, j) => nodes.set(d.id, { id: d.id, x: center + (j - (tier.length - 1) / 2) * TIER_SPACING, y, zone: null }));
  });

  const zonesTop = MARGIN + NODE.icon / 2 + (tierList.length + 1) * TIER_GAP;
  const zones: TopologyZone[] = [];
  const zoneRow = new Map<string, number>();
  let rowTop = zonesTop;
  let rowHeight = 0;
  allZoneKeys.forEach((key, i) => {
    const col = i % perRow;
    if (col === 0 && i > 0) {
      rowTop += rowHeight + ZONE.rowGap;
      rowHeight = 0;
    }
    zoneRow.set(key, Math.floor(i / perRow));
    const x = MARGIN + (width - MARGIN * 2 - zonesWidth) / 2 + col * (zoneWidth + ZONE.gutter);
    const switches = [...localZone].filter(([, z]) => z === key).map(([id]) => id);
    const members = zoneDevices.get(key)!;

    // The room's switches in a row under the title.
    const switchRow = switches.length > 0 ? ZONE.switchRow : 0;
    switches.forEach((id, j) => {
      nodes.set(id, { id, x: x + zoneWidth / 2 + (j - (switches.length - 1) / 2) * (NODE.cellWidth * 1.5), y: rowTop + ZONE.header + NODE.icon / 2 + 6, zone: key });
    });

    // Order: what hangs from the room's own switches first, then by the device they hang from
    // (left to right), then type and name; attached ones follow their host.
    const hostX = (d: TopologyDevice) => {
      const p = up(d);
      if (p != null && localZone.get(p) === key) return -1e9 + nodes.get(p)!.x;
      return p != null && nodes.has(p) ? nodes.get(p)!.x : Number.MAX_SAFE_INTEGER;
    };
    const primary = members
      .filter((d) => key === "loose" || attachedTo(d) == null)
      .sort((a, b) => hostX(a) - hostX(b) || TYPE_ORDER.indexOf(a.type) - TYPE_ORDER.indexOf(b.type) || a.name.localeCompare(b.name, "tr"));
    const ordered: TopologyDevice[] = [];
    const placed = new Set<number>();
    const add = (d: TopologyDevice) => {
      if (placed.has(d.id)) return;
      placed.add(d.id);
      ordered.push(d);
      if (key !== "loose") members.filter((m) => attachedTo(m) === d.id).forEach(add);
    };
    primary.forEach(add);
    members.forEach(add); // attached to something in another room, or in a loop
    const rows = Math.max(1, Math.ceil(ordered.length / ZONE.columns));
    const gridTop = rowTop + ZONE.header + switchRow;
    const height = ZONE.header + switchRow + rows * NODE.cellHeight + ZONE.padding;
    const byType: Partial<Record<DeviceType, number>> = {};
    ordered.forEach((d) => (byType[d.type] = (byType[d.type] ?? 0) + 1));
    zones.push({ key, name: key === "loose" ? names.loose : zoneNames.get(key)!, x, y: rowTop, width: zoneWidth, height, loose: key === "loose", count: ordered.length, byType, switches });
    ordered.forEach((d, k) => {
      nodes.set(d.id, {
        id: d.id,
        x: x + ZONE.padding + (k % ZONE.columns) * NODE.cellWidth + NODE.cellWidth / 2,
        y: gridTop + Math.floor(k / ZONE.columns) * NODE.cellHeight + NODE.icon / 2 + 6,
        zone: key,
      });
    });
    rowHeight = Math.max(rowHeight, height);
  });
  const height = (zones.length > 0 ? rowTop + rowHeight : zonesTop) + MARGIN;

  // Lines.
  const edges: TopologyEdge[] = [];
  const top = (n: TopologyNode) => n.y - NODE.icon / 2;
  const bottom = (n: TopologyNode) => n.y + NODE.icon / 2;
  const tidy = (points: [number, number][]) => points.filter((q, i) => i === 0 || q[0] !== points[i - 1]![0] || q[1] !== points[i - 1]![1]);
  const elbow = (child: TopologyNode, parent: TopologyNode): [number, number][] => {
    const mid = (bottom(parent) + top(child)) / 2;
    return tidy([
      [child.x, top(child)],
      [child.x, mid],
      [parent.x, mid],
      [parent.x, bottom(parent)],
    ]);
  };
  tierList.flat().forEach((d) => {
    const parent = up(d);
    const p = parent != null && nodes.has(parent) && INFRA.has(byId.get(parent)!.type) && !localZone.has(parent) ? parent : INTERNET;
    edges.push({ child: d.id, parent: p, points: elbow(nodes.get(d.id)!, nodes.get(p)!), inZone: false });
  });

  // A line down from a piece of gear to the zones must not pass through gear below it:
  // it steps aside to the nearest free column first.
  const gear = tierList.flat().map((d) => nodes.get(d.id)!);
  const clearX = (p: TopologyNode) => {
    const below = gear.filter((g) => g.y > p.y);
    const free = (x: number) => below.every((g) => Math.abs(g.x - x) > NODE.icon / 2 + 8);
    for (let k = 0; k < 40; k++) {
      for (const x of [p.x + k * 15, p.x - k * 15]) if (free(x)) return x;
    }
    return p.x;
  };
  const parentLanes = new Map<number, number>();
  const laneOf = (parent: number) => {
    if (!parentLanes.has(parent)) parentLanes.set(parent, parentLanes.size);
    return parentLanes.get(parent)!;
  };

  /**
   * Out of a zone and up to a piece of gear: from the zone's top row straight up when the
   * zone is in the first row, otherwise along the zone's left gutter; then above the zones
   * across to the gear, stepping aside from other gear on the way up.
   */
  const outOfZone = (zone: TopologyZone, from: [number, number][], parentId: number): [number, number][] => {
    const p = nodes.get(parentId)!;
    const lane = laneOf(parentId);
    const aboveY = zonesTop - 24 - (lane % 6) * LANE;
    const [lastX, lastY] = from[from.length - 1]!;
    const downX = clearX(p);
    const stepY = bottom(p) + 10;
    const climb: [number, number][] =
      zoneRow.get(zone.key) === 0
        ? [[lastX, aboveY]]
        : (() => {
            const gutterX = zone.x - ZONE.gutter / 2 + (lane % 4) * LANE - LANE * 1.5;
            return [
              [gutterX, lastY],
              [gutterX, aboveY],
            ];
          })();
    return tidy([...from, ...climb, [downX, aboveY], [downX, stepY], [p.x, stepY], [p.x, bottom(p)]]);
  };

  zones.forEach((zone) => {
    if (zone.loose) return;
    // The room's switches: one line each up to the gear above.
    for (const s of zone.switches) {
      const n = nodes.get(s)!;
      const parent = up(byId.get(s)!);
      const target = parent != null && nodes.has(parent) && !localZone.has(parent) ? parent : INTERNET;
      edges.push({ child: s, parent: target, points: outOfZone(zone, [[n.x, top(n)]], target), inZone: false });
    }
    const busY = zone.y + ZONE.header - 8;
    for (const d of zoneDevices.get(zone.key)!) {
      const n = nodes.get(d.id)!;
      const host = attachedTo(d);
      if (host != null) {
        const h = nodes.get(host)!;
        // A short link to its host, along the gap under their row.
        const y = Math.max(bottom(h), bottom(n)) + 22;
        edges.push({ child: d.id, parent: host, points: tidy([[n.x, bottom(n)], [n.x, y], [h.x, y], [h.x, bottom(h)]]), inZone: true });
        continue;
      }
      const parent = up(d)!;
      const p = nodes.get(parent);
      if (!p) continue;
      if (localZone.get(parent) === zone.key) {
        // To the room's switch: up to the gap above the device's row, across to a spine
        // between two columns, up the spine and into the switch from the side, clear of its name.
        const spineX = p.x - NODE.cellWidth / 2;
        const rowY = top(n) - 8;
        edges.push({
          child: d.id,
          parent,
          points: tidy([[n.x, top(n)], [n.x, rowY], [spineX, rowY], [spineX, p.y], [p.x - NODE.icon / 2, p.y]]),
          inZone: true,
        });
        continue;
      }
      // To gear outside the room: rise to the bus under the title, then out of the zone.
      edges.push({ child: d.id, parent, points: outOfZone(zone, [[n.x, top(n)], [n.x, busY]], parent), inZone: false });
    }
  });

  return { nodes, zones, edges, width, height };
}
