import { describe, expect, it } from "vitest";
import { FieldErrors } from "../errors";
import { addCompany, addUser, assetInput, testDb } from "../testing/fixtures";
import { createAsset, deleteAsset, deviceConnections, officeMap, updateAsset } from "./assets";
import { createLocation } from "./locations";

async function world() {
  const db = testDb();
  const a = addCompany(db, "A");
  const b = addCompany(db, "B");
  const admin = await addUser(db, "admin", "admin");
  const tech = await addUser(db, "tech", "technician", { companyIds: [a] });
  const viewer = await addUser(db, "viewer", "viewer", { companyIds: [a] });
  const firewall = createAsset(db, admin, a, assetInput({ name: "Firewall", type: "network" }));
  const sw = createAsset(db, admin, a, assetInput({ name: "Switch", type: "network", connectedToId: firewall.id }));
  const pc = createAsset(db, admin, a, assetInput({ name: "PC", connectedToId: sw.id }));
  const otherCompany = createAsset(db, admin, b, assetInput({ name: "B Switch", type: "network" }));
  return { db, a, b, admin, tech, viewer, firewall, sw, pc, otherCompany };
}

/** The field problems a call reports, as "field: key". */
function issues(fn: () => unknown): string[] {
  try {
    fn();
  } catch (e) {
    if (e instanceof FieldErrors) return e.issues.map((i) => `${i.field}: ${i.key}`);
    throw e;
  }
  return [];
}

describe("device connections", () => {
  it("are read both ways", async () => {
    const { db, tech, sw, pc, firewall } = await world();
    expect(deviceConnections(db, tech, sw.id)).toMatchObject({
      connectedTo: { id: firewall.id, name: "Firewall" },
      connected: [{ id: pc.id, name: "PC" }],
    });
    expect(deviceConnections(db, tech, pc.id).connected).toEqual([]);
  });

  it("stay inside the company and never point at the device itself", async () => {
    const { db, a, admin, pc, otherCompany } = await world();
    expect(issues(() => createAsset(db, admin, a, assetInput({ connectedToId: otherCompany.id })))).toEqual([
      "connectedToId: errors.connectionInvalid",
    ]);
    expect(issues(() => updateAsset(db, admin, pc.id, assetInput({ name: "PC", connectedToId: pc.id })))).toEqual([
      "connectedToId: errors.connectionSelf",
    ]);
  });

  it("cannot form a loop", async () => {
    const { db, admin, firewall, pc } = await world();
    // Firewall → Switch → PC already; putting the firewall under the PC would close the circle.
    expect(issues(() => updateAsset(db, admin, firewall.id, assetInput({ name: "Firewall", type: "network", connectedToId: pc.id })))).toEqual([
      "connectedToId: errors.connectionLoop",
    ]);
  });

  it("deleting a device leaves what was plugged into it unconnected", async () => {
    const { db, admin, tech, sw, pc } = await world();
    deleteAsset(db, admin, sw.id);
    expect(deviceConnections(db, tech, pc.id).connectedTo).toBeNull();
  });
});

describe("office plan", () => {
  it("shows rooms and the devices in use, for every role that can see the company", async () => {
    const { db, a, b, admin, tech, viewer } = await world();
    const room = createLocation(db, admin, a, { name: "Sistem Odası" });
    createAsset(db, admin, a, assetInput({ name: "Eski PC", status: "retired", locationId: room.id }));

    for (const actor of [admin, tech, viewer]) {
      const map = officeMap(db, actor, a);
      expect(map.locations.map((l) => l.name)).toEqual(["Sistem Odası"]);
      expect(map.devices.map((d) => d.name).sort()).toEqual(["Firewall", "PC", "Switch"]);
    }
    expect(() => officeMap(db, tech, b)).toThrow("notFound");
  });
});
