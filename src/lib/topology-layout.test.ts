import { describe, expect, it } from "vitest";
import { INTERNET, layoutTopology, NODE, type TopologyDevice } from "./topology-layout";

let nextId = 1;
const device = (o: Partial<TopologyDevice>): TopologyDevice => ({ id: nextId++, type: "computer", locationId: 1, connectedToId: null, name: `D${nextId}`, ...o });
const names = { noLocation: "Konumu yok", loose: "Bağlantısı girilmemiş", all: "Tüm cihazlar" };
const locations = [
  { id: 1, name: "Ofis" },
  { id: 2, name: "Sistem Odası" },
  { id: 3, name: "Depo" },
];

function network() {
  nextId = 1;
  const firewall = device({ type: "network", locationId: 2, name: "Firewall" });
  const core = device({ type: "network", locationId: 2, connectedToId: firewall.id, name: "Core" });
  const server = device({ type: "server", locationId: 2, connectedToId: core.id, name: "Sunucu" });
  const pc = device({ connectedToId: core.id, name: "PC" });
  const monitor = device({ type: "monitor", connectedToId: pc.id, name: "Monitör" });
  const printer = device({ type: "printer", locationId: 3, connectedToId: core.id, name: "Yazıcı" });
  const others = Array.from({ length: 14 }, (_, i) => device({ connectedToId: core.id, name: `PC ${i}`, locationId: i % 2 ? 1 : 3 }));
  const lonely = device({ name: "Kayıp PC" });
  const lonelyServer = device({ type: "server", name: "Kayıp sunucu" });
  const devices = [firewall, core, server, pc, monitor, printer, ...others, lonely, lonelyServer];
  return { devices, firewall, core, server, pc, monitor, printer, lonely, lonelyServer, layout: layoutTopology(locations, devices, names) };
}

describe("topology layout", () => {
  it("places every device once, without two on the same spot", () => {
    const { devices, layout } = network();
    expect(devices.every((d) => layout.nodes.has(d.id))).toBe(true);
    const spots = new Set([...layout.nodes.values()].map((n) => `${Math.round(n.x)}|${Math.round(n.y)}`));
    expect(spots.size).toBe(layout.nodes.size);
  });

  it("puts the internet on top and each piece of network gear below what it hangs from", () => {
    const { firewall, core, server, layout } = network();
    const y = (id: number) => layout.nodes.get(id)!.y;
    expect(y(INTERNET)).toBeLessThan(y(firewall.id));
    expect(y(firewall.id)).toBeLessThan(y(core.id));
    expect(y(core.id)).toBeLessThan(y(server.id)); // the server hangs from the core switch
  });

  it("groups the other devices by room, below all network gear", () => {
    const { pc, printer, core, server, layout } = network();
    const zone = (id: number) => layout.zones.find((z) => {
      const n = layout.nodes.get(id)!;
      return n.x > z.x && n.x < z.x + z.width && n.y > z.y && n.y < z.y + z.height;
    });
    expect(zone(pc.id)?.name).toBe("Ofis");
    expect(zone(printer.id)?.name).toBe("Depo");
    const lowestGear = Math.max(layout.nodes.get(core.id)!.y, layout.nodes.get(server.id)!.y);
    expect(Math.min(...layout.zones.map((z) => z.y))).toBeGreaterThan(lowestGear);
  });

  it("keeps a monitor right after the computer it is plugged into", () => {
    const { pc, monitor, layout } = network();
    const a = layout.nodes.get(pc.id)!;
    const b = layout.nodes.get(monitor.id)!;
    const sameRowNext = b.y === a.y && b.x - a.x === NODE.cellWidth;
    const nextRowStart = b.y > a.y;
    expect(sameRowNext || nextRowStart).toBe(true);
  });

  it("collects devices with no connection in a group of their own, without lines", () => {
    const { lonely, lonelyServer, layout } = network();
    const loose = layout.zones.find((z) => z.loose)!;
    expect(loose).toMatchObject({ name: "Bağlantısı girilmemiş", count: 2 });
    expect(layout.edges.some((e) => e.child === lonely.id || e.child === lonelyServer.id)).toBe(false);
  });

  it("draws every line from the device up to the one it hangs from", () => {
    const { layout, devices } = network();
    const byId = new Map(devices.map((d) => [d.id, d]));
    for (const e of layout.edges) {
      const [first, last] = [e.points[0]!, e.points[e.points.length - 1]!];
      const child = layout.nodes.get(e.child)!;
      const parent = layout.nodes.get(e.parent)!;
      expect(first[0]).toBe(child.x);
      // Ends on the parent's box: under it, or at its side.
      expect(Math.abs(last[0] - parent.x)).toBeLessThanOrEqual(NODE.icon / 2);
      expect(Math.abs(last[1] - parent.y)).toBeLessThanOrEqual(NODE.icon / 2);
      if (e.parent !== INTERNET) expect(byId.get(e.child)!.connectedToId).toBe(e.parent);
      // Straight runs only.
      for (let i = 1; i < e.points.length; i++) {
        const [x1, y1] = e.points[i - 1]!;
        const [x2, y2] = e.points[i]!;
        expect(x1 === x2 || y1 === y2).toBe(true);
      }
    }
  });

  it("can show all devices in one group instead of by room", () => {
    nextId = 1;
    const sw = device({ type: "network" });
    const pcs = [1, 2, 3].map((l) => device({ locationId: l, connectedToId: sw.id }));
    const layout = layoutTopology(locations, [sw, ...pcs], names, false);
    expect(layout.zones.map((z) => z.name)).toEqual(["Tüm cihazlar"]);
  });

  it("never runs a line through a piece of network gear it does not connect to", () => {
    nextId = 1;
    // A modem with three servers right under it and a room of computers hanging from the modem.
    const modem = device({ type: "network", name: "Modem" });
    const servers = [1, 2, 3].map((i) => device({ type: "server", connectedToId: modem.id, name: `S${i}` }));
    const pcs = Array.from({ length: 6 }, (_, i) => device({ connectedToId: modem.id, name: `PC${i}` }));
    const layout = layoutTopology(locations, [modem, ...servers, ...pcs], names);
    for (const e of layout.edges) {
      for (const s of servers) {
        if (e.child === s.id || e.parent === s.id) continue;
        const n = layout.nodes.get(s.id)!;
        for (let i = 1; i < e.points.length; i++) {
          const [x1, y1] = e.points[i - 1]!;
          const [x2, y2] = e.points[i]!;
          const crossesX = Math.min(x1, x2) <= n.x + NODE.icon / 2 && Math.max(x1, x2) >= n.x - NODE.icon / 2;
          const crossesY = Math.min(y1, y2) <= n.y + NODE.icon / 2 && Math.max(y1, y2) >= n.y - NODE.icon / 2;
          expect(crossesX && crossesY, `${e.child}→${e.parent} through ${s.name}`).toBe(false);
        }
      }
    }
  });

  it("draws a switch that serves one room inside that room, with a single line out", () => {
    nextId = 1;
    const core = device({ type: "network", locationId: 2, name: "Core" });
    const roomSwitch = device({ type: "network", locationId: 2, connectedToId: core.id, name: "Ofis switch" });
    const pcs = Array.from({ length: 7 }, (_, i) => device({ connectedToId: roomSwitch.id, name: `PC${i}`, locationId: 1 }));
    const guest = device({ connectedToId: roomSwitch.id, name: "Depodaki", locationId: 3 });
    const layout = layoutTopology(locations, [core, roomSwitch, ...pcs, guest], names);

    const office = layout.zones.find((z) => z.name === "Ofis")!;
    expect(office.switches).toEqual([roomSwitch.id]);
    expect(layout.nodes.get(roomSwitch.id)!.zone).toBe(office.key);
    expect(office.count).toBe(7); // the switch itself is not counted among the room's devices
    expect(office.byType).toEqual({ computer: 7 });

    // Out of the room: the switch's own line, and the device that sits in another room.
    const leaving = layout.edges.filter((e) => !e.inZone && layout.nodes.get(e.child)!.zone === office.key);
    expect(leaving.map((e) => e.child)).toEqual([roomSwitch.id]);
    expect(layout.edges.filter((e) => e.parent === roomSwitch.id && e.inZone)).toHaveLength(7);
    expect(layout.edges.find((e) => e.child === guest.id)!.inZone).toBe(false);
  });

  it("keeps a switch in the tiers when its devices are spread over rooms", () => {
    nextId = 1;
    const sw = device({ type: "network", name: "Dağıtım" });
    const pcs = [1, 3, 1, 3].map((l, i) => device({ connectedToId: sw.id, locationId: l, name: `PC${i}` }));
    const layout = layoutTopology(locations, [sw, ...pcs], names);
    expect(layout.nodes.get(sw.id)!.zone).toBeNull();
    expect(layout.zones.every((z) => z.switches.length === 0)).toBe(true);
  });
});
