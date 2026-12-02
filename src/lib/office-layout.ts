/**
 * Places a company's devices in a made-up office for the 3D plan. Locations have
 * no size or shape in the data, so rooms are sized from what they hold:
 * a cabinet along the back wall for network gear and servers, printers and other
 * devices beside it, and desks in rows — one desk per person, with that person's
 * computer, monitors and phone on it. Units are metres; x runs right, z towards
 * the viewer, y up. Pure, so it is tested without a browser.
 */
import { searchFold } from "./turkish";

type DeviceType = "computer" | "laptop" | "server" | "printer" | "network" | "monitor" | "phone" | "other";

export type LayoutDevice = {
  id: number;
  type: DeviceType;
  locationId: number | null;
  connectedToId: number | null;
  assignedTo: string | null;
};

export type Vec3 = { x: number; y: number; z: number };
export type Placement = Vec3 & { roomKey: string; slot: "rack" | "desk" | "wall" };
export type RoomBox = { key: string; name: string; x: number; z: number; width: number; depth: number };
export type DeskBox = { roomKey: string; x: number; z: number; label: string | null };
export type RackBox = { roomKey: string; x: number; z: number; units: number };
export type OfficeLayout = {
  rooms: RoomBox[];
  desks: DeskBox[];
  racks: RackBox[];
  placements: Map<number, Placement>;
  width: number;
  depth: number;
};

export const DESK = { width: 1.4, depth: 0.7, height: 0.75 };
export const RACK = { width: 0.7, depth: 0.8, unitHeight: 0.22, base: 0.15, units: 8 };

const PADDING = 0.8;
const CELL = { x: 2.1, z: 1.9 }; // a desk and the walkway around it
const WALL_ITEM_GAP = 1.2;
const BACK_ZONE = 1.5; // depth taken by the cabinet / printer row
const MIN_ROOM = { width: 5, depth: 4 };
const ROOM_GAP = 1.6; // corridor between rooms
const MAX_ROW_WIDTH = 26;

const RACK_TYPES = new Set<DeviceType>(["network", "server"]);
const DESK_TYPES = new Set<DeviceType>(["computer", "laptop", "monitor", "phone"]);
const MAIN_DESK_TYPES = new Set<DeviceType>(["computer", "laptop"]);

/** Where each kind of device sits on its desk, relative to the desk's centre. */
function deskSpot(type: DeviceType, index: number): { dx: number; dz: number } {
  switch (type) {
    case "monitor":
      return { dx: -0.3 + index * 0.45, dz: -0.15 };
    case "computer":
      return { dx: -0.55, dz: 0.05 - index * 0.25 };
    case "laptop":
      return { dx: 0.15 + index * 0.3, dz: 0.12 };
    case "phone":
      return { dx: 0.55, dz: 0.15 };
    default:
      return { dx: 0, dz: 0 };
  }
}

type Room = { key: string; name: string; devices: LayoutDevice[] };

export function layoutOffice(
  locations: { id: number; name: string }[],
  devices: LayoutDevice[],
  noLocationName: string,
): OfficeLayout {
  const known = new Set(locations.map((l) => l.id));
  const rooms: Room[] = locations.map((l) => ({ key: String(l.id), name: l.name, devices: devices.filter((d) => d.locationId === l.id) }));
  const unplaced = devices.filter((d) => d.locationId == null || !known.has(d.locationId));
  if (unplaced.length > 0) rooms.push({ key: "none", name: noLocationName, devices: unplaced });
  // Rooms with a cabinet first: that is where the cables start.
  rooms.sort((a, b) => Number(!a.devices.some((d) => RACK_TYPES.has(d.type))) - Number(!b.devices.some((d) => RACK_TYPES.has(d.type))));

  const result: OfficeLayout = { rooms: [], desks: [], racks: [], placements: new Map(), width: 0, depth: 0 };

  // Size each room and lay out its contents at local coordinates first.
  const sized = rooms.map((room) => {
    const rackDevices = room.devices.filter((d) => RACK_TYPES.has(d.type));
    const wallDevices = room.devices.filter((d) => !RACK_TYPES.has(d.type) && !DESK_TYPES.has(d.type));
    const deskDevices = room.devices.filter((d) => DESK_TYPES.has(d.type));

    // One desk per person; unassigned computers get their own desk, and a monitor
    // or phone joins the desk of the computer it is plugged into.
    const deskOf = new Map<number, string>();
    const person = (d: LayoutDevice) => (d.assignedTo?.trim() ? `p:${searchFold(d.assignedTo)}` : null);
    for (const d of deskDevices.filter((d) => MAIN_DESK_TYPES.has(d.type))) deskOf.set(d.id, person(d) ?? `d:${d.id}`);
    for (const d of deskDevices.filter((d) => !MAIN_DESK_TYPES.has(d.type))) {
      const host = d.connectedToId != null ? deskOf.get(d.connectedToId) : undefined;
      deskOf.set(d.id, person(d) ?? host ?? `d:${d.id}`);
    }
    const deskKeys = [...new Set(deskDevices.map((d) => deskOf.get(d.id)!))];

    const racks = Math.ceil(rackDevices.length / RACK.units);
    const backItems = racks + wallDevices.length;
    const cols = Math.max(1, Math.min(4, Math.ceil(Math.sqrt(deskKeys.length * 1.5))));
    const rows = Math.ceil(deskKeys.length / cols);
    const backLength = racks * 1.0 + wallDevices.length * WALL_ITEM_GAP;
    const width = Math.max(MIN_ROOM.width, PADDING * 2 + Math.max(cols * CELL.x, backLength));
    const depth = Math.max(MIN_ROOM.depth, PADDING * 2 + (backItems > 0 ? BACK_ZONE : 0) + rows * CELL.z);
    return { room, rackDevices, wallDevices, deskDevices, deskOf, deskKeys, racks, cols, width, depth, hasBack: backItems > 0 };
  });

  // Pack rooms in rows, left to right.
  let cursorX = 0;
  let cursorZ = 0;
  let rowDepth = 0;
  for (const s of sized) {
    if (cursorX > 0 && cursorX + s.width > MAX_ROW_WIDTH) {
      cursorX = 0;
      cursorZ += rowDepth + ROOM_GAP;
      rowDepth = 0;
    }
    const ox = cursorX;
    const oz = cursorZ;
    result.rooms.push({ key: s.room.key, name: s.room.name, x: ox, z: oz, width: s.width, depth: s.depth });

    // Back wall: cabinets, then printers and other devices.
    let backX = ox + PADDING + 0.4;
    const backZ = oz + PADDING + 0.4;
    for (let r = 0; r < s.racks; r++) {
      const inRack = s.rackDevices.slice(r * RACK.units, (r + 1) * RACK.units);
      result.racks.push({ roomKey: s.room.key, x: backX, z: backZ, units: inRack.length });
      inRack.forEach((d, i) => {
        result.placements.set(d.id, { roomKey: s.room.key, slot: "rack", x: backX, y: RACK.base + i * RACK.unitHeight, z: backZ });
      });
      backX += 1.0;
    }
    for (const d of s.wallDevices) {
      backX += WALL_ITEM_GAP / 2;
      result.placements.set(d.id, { roomKey: s.room.key, slot: "wall", x: backX, y: 0, z: backZ });
      backX += WALL_ITEM_GAP / 2;
    }

    // Desks in rows below the back zone.
    const deskStartZ = oz + PADDING + (s.hasBack ? BACK_ZONE : 0) + CELL.z / 2;
    s.deskKeys.forEach((key, i) => {
      const col = i % s.cols;
      const row = Math.floor(i / s.cols);
      const dx = ox + PADDING + CELL.x / 2 + col * CELL.x;
      const dz = deskStartZ + row * CELL.z;
      const onDesk = s.deskDevices.filter((d) => s.deskOf.get(d.id) === key);
      const owner = onDesk.find((d) => d.assignedTo?.trim())?.assignedTo?.trim() ?? null;
      result.desks.push({ roomKey: s.room.key, x: dx, z: dz, label: owner });
      const seen = new Map<DeviceType, number>();
      for (const d of onDesk) {
        const n = seen.get(d.type) ?? 0;
        seen.set(d.type, n + 1);
        const spot = deskSpot(d.type, n);
        result.placements.set(d.id, { roomKey: s.room.key, slot: "desk", x: dx + spot.dx, y: DESK.height, z: dz + spot.dz });
      }
    });

    cursorX += s.width + ROOM_GAP;
    rowDepth = Math.max(rowDepth, s.depth);
    result.width = Math.max(result.width, ox + s.width);
    result.depth = Math.max(result.depth, oz + s.depth);
  }

  // Anything not placed above (should not happen) goes to the middle of its room.
  for (const d of devices) {
    if (result.placements.has(d.id)) continue;
    const room = result.rooms.find((r) => r.key === (d.locationId != null && known.has(d.locationId) ? String(d.locationId) : "none"))!;
    result.placements.set(d.id, { roomKey: room.key, slot: "wall", x: room.x + room.width / 2, y: 0, z: room.z + room.depth / 2 });
  }
  return result;
}
