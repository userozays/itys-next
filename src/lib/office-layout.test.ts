import { describe, expect, it } from "vitest";
import { DESK, layoutOffice, type LayoutDevice } from "./office-layout";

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
});
