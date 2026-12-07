/**
 * Lays a company's network out as a tree, like a network diagram: the internet at
 * the top, then network gear and servers in tiers by how far they are from it, and
 * at the bottom every other device, grouped by room. A device plugged into another
 * end device (a monitor into a computer) sits right after it. Devices with nothing
 * entered as their connection get a group of their own. Units are pixels of the
 * drawing; pure, so it is tested without a browser.
 */

type DeviceType = "computer" | "laptop" | "server" | "printer" | "network" | "monitor" | "phone" | "other";

export type TopologyDevice = { id: number; type: DeviceType; locationId: number | null; connectedToId: number | null; name: string };

export const INTERNET = -1;
export const NODE = { icon: 40, cellWidth: 104, cellHeight: 92 };

export type TopologyNode = { id: number; x: number; y: number };
export type TopologyZone = { key: string; name: string; x: number; y: number; width: number; height: number; loose: boolean; count: number };
/** A line from a device up to the one it is plugged into, as a polyline. */
export type TopologyEdge = { child: number; parent: number; points: [number, number][] };
export type TopologyLayout = { nodes: Map<number, TopologyNode>; zones: TopologyZone[]; edges: TopologyEdge[]; width: number; height: number };

const INFRA = new Set<DeviceType>(["network", "server"]);
const TYPE_ORDER: DeviceType[] = ["network", "server", "computer", "laptop", "monitor", "phone", "printer", "other"];

const MARGIN = 40;
const TIER_GAP = 120;
const TIER_SPACING = 140;
const ZONE = { columns: 5, padding: 14, header: 40, gutter: 36, rowGap: 36, perRow: 3 };
const LANE = 6; // lines sharing a gutter run side by side, this far apart

export function layoutTopology(
  locations: { id: number; name: string }[],
  devices: TopologyDevice[],
  names: { noLocation: string; loose: string; all: string },
  grouped = true,
): TopologyLayout {
  const byId = new Map(devices.map((d) => [d.id, d]));
  const up = (d: TopologyDevice) => (d.connectedToId != null && byId.has(d.connectedToId) && d.connectedToId !== d.id ? d.connectedToId : null);

  // Tiers of network gear: a root (no infrastructure above it) hangs from the internet.
  const infra = devices.filter((d) => INFRA.has(d.type));
  const depth = new Map<number, number>();
  const depthOf = (d: TopologyDevice, seen = new Set<number>()): number => {
    if (depth.has(d.id)) return depth.get(d.id)!;
    const parent = up(d);
    const p = parent != null ? byId.get(parent)! : null;
    const value = p && INFRA.has(p.type) && !seen.has(p.id) ? depthOf(p, seen.add(d.id)) + 1 : 1;
    depth.set(d.id, value);
    return value;
  };
  infra.forEach((d) => depthOf(d));
  // Infrastructure with no connection that is not network gear (a lone server) is loose.
  const isLoose = (d: TopologyDevice) => up(d) == null && d.type !== "network";
  const tiers: TopologyDevice[][] = [];
  for (const d of infra.filter((d) => !isLoose(d))) (tiers[depth.get(d.id)! - 1] ??= []).push(d);

  // End devices hang from a tier, or from another end device (a monitor from a computer).
  const ends = devices.filter((d) => !INFRA.has(d.type) && !isLoose(d));
  const loose = devices.filter(isLoose);
  const attachedTo = (d: TopologyDevice) => {
    const p = up(d);
    return p != null && !INFRA.has(byId.get(p)!.type) && !isLoose(byId.get(p)!) ? p : null;
  };

  // Zones: rooms, or a single group; loose devices last.
  const known = new Set(locations.map((l) => l.id));
  const roomKey = (d: TopologyDevice) => (!grouped ? "all" : d.locationId != null && known.has(d.locationId) ? String(d.locationId) : "none");
  const zoneNames = new Map<string, string>([["all", names.all], ["none", names.noLocation], ...locations.map((l) => [String(l.id), l.name] as [string, string])]);
  const zoneKeys = [...new Set(ends.map(roomKey))].sort((a, b) => (zoneNames.get(a) ?? "").localeCompare(zoneNames.get(b) ?? "", "tr"));
  const zoneDevices = new Map(zoneKeys.map((k) => [k, ends.filter((d) => roomKey(d) === k)]));
  if (loose.length > 0) zoneDevices.set("loose", loose);
  const allZoneKeys = [...zoneKeys, ...(loose.length > 0 ? ["loose"] : [])];

  // Width of the drawing: zones in a grid of equal columns, so the gutters line up.
  const zoneWidth = ZONE.columns * NODE.cellWidth + ZONE.padding * 2;
  const perRow = Math.max(1, Math.min(ZONE.perRow, allZoneKeys.length));
  const zonesWidth = perRow * zoneWidth + (perRow - 1) * ZONE.gutter;
  const tiersWidth = Math.max(1, ...tiers.map((t) => t.length)) * TIER_SPACING;
  const width = MARGIN * 2 + Math.max(zonesWidth, tiersWidth);
  const center = width / 2;

  const nodes = new Map<number, TopologyNode>();
  nodes.set(INTERNET, { id: INTERNET, x: center, y: MARGIN + NODE.icon / 2 });

  // Tiers, each ordered under its parents so lines cross as little as possible.
  tiers.forEach((tier, i) => {
    const parentX = (d: TopologyDevice) => {
      const p = up(d);
      return p != null && nodes.has(p) ? nodes.get(p)!.x : center;
    };
    tier.sort((a, b) => parentX(a) - parentX(b) || a.name.localeCompare(b.name, "tr"));
    const y = MARGIN + NODE.icon / 2 + (i + 1) * TIER_GAP;
    tier.forEach((d, j) => nodes.set(d.id, { id: d.id, x: center + (j - (tier.length - 1) / 2) * TIER_SPACING, y }));
  });

  const zonesTop = MARGIN + NODE.icon / 2 + (tiers.length + 1) * TIER_GAP;
  const zones: TopologyZone[] = [];
  let rowTop = zonesTop;
  let rowHeight = 0;
  allZoneKeys.forEach((key, i) => {
    const col = i % perRow;
    if (col === 0 && i > 0) {
      rowTop += rowHeight + ZONE.rowGap;
      rowHeight = 0;
    }
    const members = zoneDevices.get(key)!;
    // Order: by the device they hang from (left to right), then type and name; attached ones follow their host.
    const hostX = (d: TopologyDevice) => {
      const p = up(d);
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
    const x = MARGIN + (width - MARGIN * 2 - zonesWidth) / 2 + col * (zoneWidth + ZONE.gutter);
    const height = ZONE.header + rows * NODE.cellHeight + ZONE.padding;
    zones.push({ key, name: key === "loose" ? names.loose : zoneNames.get(key)!, x, y: rowTop, width: zoneWidth, height, loose: key === "loose", count: ordered.length });
    ordered.forEach((d, k) => {
      nodes.set(d.id, {
        id: d.id,
        x: x + ZONE.padding + (k % ZONE.columns) * NODE.cellWidth + NODE.cellWidth / 2,
        y: rowTop + ZONE.header + Math.floor(k / ZONE.columns) * NODE.cellHeight + NODE.icon / 2 + 6,
      });
    });
    rowHeight = Math.max(rowHeight, height);
  });
  const height = (zones.length > 0 ? rowTop + rowHeight : zonesTop) + MARGIN;

  // Lines.
  const edges: TopologyEdge[] = [];
  const top = (n: TopologyNode) => n.y - NODE.icon / 2;
  const bottom = (n: TopologyNode) => n.y + NODE.icon / 2;
  const elbow = (child: TopologyNode, parent: TopologyNode): [number, number][] => {
    const mid = (bottom(parent) + top(child)) / 2;
    return [
      [child.x, top(child)],
      [child.x, mid],
      [parent.x, mid],
      [parent.x, bottom(parent)],
    ];
  };
  tiers.flat().forEach((d) => {
    const parent = up(d);
    const p = parent != null && nodes.has(parent) && INFRA.has(byId.get(parent)!.type) ? parent : INTERNET;
    edges.push({ child: d.id, parent: p, points: elbow(nodes.get(d.id)!, nodes.get(p)!) });
  });

  // Into a zone: each device rises to a bus under the zone's title, the bus runs to the
  // zone's left gutter, up the gutter above the zones, and across to the device it hangs from.
  const parentLanes = new Map<number, number>();
  const laneOf = (parent: number) => {
    if (!parentLanes.has(parent)) parentLanes.set(parent, parentLanes.size);
    return parentLanes.get(parent)!;
  };
  // A line down from a piece of gear to the zones must not pass through gear below it:
  // it steps aside to the nearest free column first.
  const gear = tiers.flat().map((d) => nodes.get(d.id)!);
  const clearX = (p: TopologyNode) => {
    const below = gear.filter((g) => g.y > p.y);
    const free = (x: number) => below.every((g) => Math.abs(g.x - x) > NODE.icon / 2 + 8);
    for (let k = 0; k < 40; k++) {
      for (const x of [p.x + k * 15, p.x - k * 15]) if (free(x)) return x;
    }
    return p.x;
  };
  zones.forEach((zone) => {
    if (zone.loose) return;
    const busY = zone.y + ZONE.header - 8;
    for (const d of zoneDevices.get(zone.key)!) {
      const n = nodes.get(d.id)!;
      const host = attachedTo(d);
      if (host != null) {
        const h = nodes.get(host)!;
        // A short link to its host: along the gap under the host's row if they share it.
        const y = Math.max(bottom(h), bottom(n)) + 22;
        edges.push({ child: d.id, parent: host, points: [[n.x, bottom(n)], [n.x, y], [h.x, y], [h.x, bottom(h)]] });
        continue;
      }
      const parent = up(d)!;
      const p = nodes.get(parent);
      if (!p) continue;
      const lane = laneOf(parent);
      const gutterX = zone.x - ZONE.gutter / 2 + (lane % 4) * LANE - LANE * 1.5;
      const aboveY = zonesTop - 24 - (lane % 6) * LANE;
      const downX = clearX(p);
      const stepY = bottom(p) + 10;
      const points: [number, number][] = [
        [n.x, top(n)],
        [n.x, busY],
        [gutterX, busY],
        [gutterX, aboveY],
        [downX, aboveY],
        [downX, stepY],
        [p.x, stepY],
        [p.x, bottom(p)],
      ];
      edges.push({ child: d.id, parent, points: points.filter((q, i) => i === 0 || q[0] !== points[i - 1]![0] || q[1] !== points[i - 1]![1]) });
    }
  });

  return { nodes, zones, edges, width, height };
}
