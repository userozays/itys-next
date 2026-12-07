import { describe, expect, it } from "vitest";
import { DESK, floorRoute, layoutOffice, type LayoutDevice } from "./office-layout";

let nextId = 1;
const device = (overrides: Partial<LayoutDevice>): LayoutDevice => ({
  id: nextId++,
  type: "computer",
  locationId: 1,
  connectedToId: null,
  assignedTo: null,
  ...overrides,
});

const locations = [
  { id: 1, name: "Ofis" },
  { id: 2, name: "Sistem Odası" },
];

function office() {
  nextId = 1;
  const firewall = device({ type: "network", locationId: 2 });
  const server = device({ type: "server", locationId: 2, connectedToId: firewall.id });
  const pc = device({ type: "computer", assignedTo: "Ayşe Yılmaz", connectedToId: firewall.id });
  const monitor = device({ type: "monitor", connectedToId: pc.id });
  const phone = device({ type: "phone", assignedTo: "ayse yilmaz" });
  const other = device({ type: "computer", assignedTo: "Can" });
  const printer = device({ type: "printer" });
  const loose = device({ type: "laptop", locationId: null });
  const many = Array.from({ length: 23 }, (_, i) => device({ type: "computer", assignedTo: `Kişi ${i}` }));
  const devices = [firewall, server, pc, monitor, phone, other, printer, loose, ...many];
  return { devices, firewall, server, pc, monitor, phone, other, printer, loose, layout: layoutOffice(locations, devices, "Konumu yok") };
}

const overlap = (a: { x: number; z: number; w: number; d: number }, b: typeof a) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.z < b.z + b.d && b.z < a.z + a.d;

describe("office layout", () => {
  it("places every device inside its own room", () => {
    const { devices, layout } = office();
    for (const d of devices) {
      const p = layout.placements.get(d.id)!;
      const room = layout.rooms.find((r) => r.key === p.roomKey)!;
      expect(room.key).toBe(d.locationId == null ? "none" : String(d.locationId));
      expect(p.x).toBeGreaterThan(room.x);
      expect(p.x).toBeLessThan(room.x + room.width);
      expect(p.z).toBeGreaterThan(room.z);
      expect(p.z).toBeLessThan(room.z + room.depth);
    }
  });

  it("puts the room with the cabinet first, and rooms never overlap", () => {
    const { layout } = office();
    expect(layout.rooms.map((r) => r.name)).toEqual(["Sistem Odası", "Ofis", "Konumu yok"]);
    const boxes = layout.rooms.map((r) => ({ x: r.x, z: r.z, w: r.width, d: r.depth }));
    boxes.forEach((a, i) => boxes.slice(i + 1).forEach((b) => expect(overlap(a, b)).toBe(false)));
  });

  it("stacks network gear and servers in a cabinet", () => {
    const { firewall, server, layout } = office();
    expect(layout.racks).toHaveLength(1);
    expect(layout.placements.get(firewall.id)).toMatchObject({ slot: "rack" });
    expect(layout.placements.get(server.id)!.y).toBeGreaterThan(layout.placements.get(firewall.id)!.y);
  });

  it("gives each person one desk with their computer, monitor and phone on it", () => {
    const { pc, monitor, phone, other, layout } = office();
    const deskOf = (id: number) => {
      const p = layout.placements.get(id)!;
      return layout.desks.find((d) => Math.abs(d.x - p.x) < DESK.width / 2 + 0.01 && Math.abs(d.z - p.z) < DESK.depth / 2 + 0.01);
    };
    expect(deskOf(pc.id)).toBeDefined();
    expect(deskOf(monitor.id)).toBe(deskOf(pc.id)); // plugged into Ayşe's computer
    expect(deskOf(phone.id)).toBe(deskOf(pc.id)); // the same person, written differently
    expect(deskOf(other.id)).not.toBe(deskOf(pc.id));
    expect(deskOf(pc.id)!.label).toBe("Ayşe Yılmaz");
  });

  it("keeps desks apart in a room with many people", () => {
    const { layout } = office();
    const desks = layout.desks.filter((d) => d.roomKey === "1").map((d) => ({ x: d.x - DESK.width / 2, z: d.z - DESK.depth / 2, w: DESK.width, d: DESK.depth }));
    expect(desks.length).toBe(25);
    desks.forEach((a, i) => desks.slice(i + 1).forEach((b) => expect(overlap(a, b)).toBe(false)));
  });

  it("puts no desks in a system room: a laptop recorded there goes on a shelf", () => {
    nextId = 1;
    const rooms = [
      { id: 1, name: "Ofis" },
      { id: 2, name: "SİSTEM ODASI" },
    ];
    const sw = device({ type: "network", locationId: 2 });
    const spare = device({ type: "laptop", locationId: 2, assignedTo: "Ayşe" });
    const pc = device({ type: "computer", locationId: 2 });
    const layout = layoutOffice(rooms, [sw, spare, pc], "Konumu yok");
    expect(layout.rooms.find((r) => r.key === "2")).toMatchObject({ technical: true });
    expect(layout.desks.filter((d) => d.roomKey === "2")).toEqual([]);
    expect(layout.placements.get(spare.id)).toMatchObject({ slot: "shelf", roomKey: "2" });
    expect(layout.placements.get(pc.id)).toMatchObject({ slot: "shelf", roomKey: "2" });
    expect(layout.shelves).toHaveLength(1);
  });

  it("fits several monitors on one desk side by side, without overlapping", () => {
    nextId = 1;
    const pc = device({ type: "computer", assignedTo: "Can" });
    const monitors = [1, 2, 3].map(() => device({ type: "monitor", connectedToId: pc.id }));
    const layout = layoutOffice([{ id: 1, name: "Ofis" }], [pc, ...monitors], "Konumu yok");
    const [desk] = layout.desks;
    const spans = monitors
      .map((m) => layout.placements.get(m.id)!)
      .map((p) => ({ from: p.x - p.width! / 2, to: p.x + p.width! / 2 }))
      .sort((a, b) => a.from - b.from);
    spans.forEach((span, i) => {
      expect(span.from).toBeGreaterThanOrEqual(desk!.x - DESK.width / 2);
      expect(span.to).toBeLessThanOrEqual(desk!.x + DESK.width / 2);
      if (i > 0) expect(span.from).toBeGreaterThanOrEqual(spans[i - 1]!.to);
    });
    // The case stands on the floor under the desk.
    expect(layout.placements.get(pc.id)!.y).toBe(0);
  });

  it("routes a cable between rooms through doors and corridors, never through another room", () => {
    nextId = 1;
    const rooms = Array.from({ length: 6 }, (_, i) => ({ id: i + 1, name: i === 0 ? "Sistem Odası" : `Oda ${i}` }));
    const core = device({ type: "network", locationId: 1 });
    const pcs = rooms.slice(1).flatMap((r) => Array.from({ length: 12 }, (_, i) => device({ type: "computer", locationId: r.id, assignedTo: `K${r.id}-${i}`, connectedToId: core.id })));
    const layout = layoutOffice(rooms, [core, ...pcs], "Konumu yok");
    expect(new Set(layout.rooms.map((r) => r.corridorZ)).size).toBeGreaterThan(1); // more than one row

    // A point strictly inside a room (walls excluded).
    const inside = (x: number, z: number, r: (typeof layout.rooms)[number]) => x > r.x + 0.01 && x < r.x + r.width - 0.01 && z > r.z + 0.01 && z < r.z + r.depth - 0.01;
    for (const pc of pcs) {
      const from = layout.placements.get(pc.id)!;
      const to = layout.placements.get(core.id)!;
      const route = floorRoute(layout, from, to);
      // Sample every segment; a sample may be inside only the start or end room.
      for (let i = 1; i < route.length; i++) {
        const [x1, z1] = route[i - 1]!;
        const [x2, z2] = route[i]!;
        expect(x1 === x2 || z1 === z2).toBe(true); // straight runs only
        for (let t = 0; t <= 1; t += 0.05) {
          const x = x1 + (x2 - x1) * t;
          const z = z1 + (z2 - z1) * t;
          for (const r of layout.rooms) {
            if (r.key === from.roomKey || r.key === to.roomKey) continue;
            expect(inside(x, z, r), `${pc.id} crosses ${r.name}`).toBe(false);
          }
        }
      }
    }
  });
});
