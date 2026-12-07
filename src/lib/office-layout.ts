/**
 * Places a company's devices in a made-up office for the 3D plan. Locations have
 * no size or shape in the data, so rooms are sized from what they hold:
 * a cabinet along the back wall for network gear and servers, printers and other
 * devices beside it, and desks in rows — one desk per person, with that person's
 * computer, monitors and phone on it. A system room (server room, cabinet room)
 * has no desks: a computer or laptop recorded there sits on a shelf. Units are
 * metres; x runs right, z towards the viewer, y up. Pure, so it is tested without
 * a browser.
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
export type Placement = Vec3 & {
  roomKey: string;
  slot: "rack" | "desk" | "wall" | "shelf";
  /** For a monitor: its width, so several fit side by side on one desk. */
  width?: number;
};
export type RoomBox = {
  key: string;
  name: string;
  x: number;
  z: number;
  width: number;
  depth: number;
  technical: boolean;
  /** The corridor in front of this room's row, where cables between rooms run. */
  corridorZ: number;
};
export type DeskBox = { roomKey: string; x: number; z: number; label: string | null };
export type RackBox = { roomKey: string; x: number; z: number; units: number };
export type ShelfBox = { roomKey: string; x: number; z: number };
export type OfficeLayout = {
  rooms: RoomBox[];
  desks: DeskBox[];
  racks: RackBox[];
  shelves: ShelfBox[];
  placements: Map<number, Placement>;
  width: number;
  depth: number;
};

export const DESK = { width: 1.4, depth: 0.7, height: 0.75 };
export const RACK = { width: 0.7, depth: 0.8, unitHeight: 0.22, base: 0.15, units: 8 };
export const SHELF = { width: 1.2, depth: 0.45, levels: [0.35, 0.8, 1.25], perLevel: 3 };
const SHELF_CAPACITY = SHELF.levels.length * SHELF.perLevel;
const SHELF_ZONE = 1.3;

/** Rooms where equipment lives and nobody sits: no desks are drawn there. */
const TECHNICAL_ROOM = /(sistem|sunucu|server|veri merkezi|data ?cent|kabin|network|ag odasi|bilgi islem|it odasi|santral)/;
export const isTechnicalRoom = (name: string) => TECHNICAL_ROOM.test(searchFold(name));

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

export const MONITOR = { maxWidth: 0.56, gap: 0.06 };

/**
 * Where each device sits at its desk, relative to the desk's centre: monitors in a
 * row along the back, sharing the desk's width; laptops at the front left; the phone
 * at the front right; computer cases on the floor under the desk.
 */
function deskSpot(type: DeviceType, index: number, count: number): { dx: number; dy: number; dz: number; width?: number } {
  switch (type) {
    case "monitor": {
      const width = Math.min(MONITOR.maxWidth, (DESK.width - 0.1) / count - MONITOR.gap);
      const step = width + MONITOR.gap;
      return { dx: -((count - 1) / 2) * step + index * step, dy: DESK.height, dz: -0.17, width };
    }
    case "computer":
      return { dx: 0.42 - index * 0.28, dy: 0, dz: -0.08 };
    case "laptop":
      return { dx: -0.4 + index * 0.4, dy: DESK.height, dz: 0.16 };
    case "phone":
      return { dx: 0.5, dy: DESK.height, dz: 0.18 };
    default:
      return { dx: 0, dy: DESK.height, dz: 0 };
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

  const result: OfficeLayout = { rooms: [], desks: [], racks: [], shelves: [], placements: new Map(), width: 0, depth: 0 };

  // Size each room and lay out its contents at local coordinates first.
  const sized = rooms.map((room) => {
    const technical = room.key !== "none" && isTechnicalRoom(room.name);
    const rackDevices = room.devices.filter((d) => RACK_TYPES.has(d.type));
    const wallDevices = room.devices.filter((d) => !RACK_TYPES.has(d.type) && !DESK_TYPES.has(d.type));
    const shelfDevices = technical ? room.devices.filter((d) => DESK_TYPES.has(d.type)) : [];
    const deskDevices = technical ? [] : room.devices.filter((d) => DESK_TYPES.has(d.type));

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
    const shelves = Math.ceil(shelfDevices.length / SHELF_CAPACITY);
    const backLength = racks * 1.0 + wallDevices.length * WALL_ITEM_GAP;
    const width = Math.max(MIN_ROOM.width, PADDING * 2 + Math.max(cols * CELL.x, backLength, shelves * 1.5));
    const depth = Math.max(MIN_ROOM.depth, PADDING * 2 + (backItems > 0 ? BACK_ZONE : 0) + rows * CELL.z + (shelves > 0 ? SHELF_ZONE : 0));
    return {
      room,
      technical,
      rackDevices,
      wallDevices,
      deskDevices,
      shelfDevices,
      deskOf,
      deskKeys,
      racks,
      shelves,
      cols,
      width,
      depth,
      hasBack: backItems > 0,
    };
  });

  // Pack rooms in rows, left to right, with corridors between rows and rooms.
  let cursorX = 0;
  let cursorZ = 0;
  let rowDepth = 0;
  let row: RoomBox[] = [];
  const closeRow = () => {
    for (const r of row) r.corridorZ = cursorZ + rowDepth + ROOM_GAP / 2;
    row = [];
  };
  for (const s of sized) {
    if (cursorX > 0 && cursorX + s.width > MAX_ROW_WIDTH) {
      closeRow();
      cursorX = 0;
      cursorZ += rowDepth + ROOM_GAP;
      rowDepth = 0;
    }
    const ox = cursorX;
    const oz = cursorZ;
    const box: RoomBox = { key: s.room.key, name: s.room.name, x: ox, z: oz, width: s.width, depth: s.depth, technical: s.technical, corridorZ: 0 };
    result.rooms.push(box);
    row.push(box);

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
        const spot = deskSpot(d.type, n, onDesk.filter((o) => o.type === d.type).length);
        result.placements.set(d.id, { roomKey: s.room.key, slot: "desk", x: dx + spot.dx, y: spot.dy, z: dz + spot.dz, width: spot.width });
      }
    });

    // Shelves in a row below the back zone (system rooms only).
    const shelfZ = oz + PADDING + (s.hasBack ? BACK_ZONE : 0) + SHELF.depth / 2 + 0.2;
    for (let i = 0; i < s.shelves; i++) {
      const sx = ox + PADDING + SHELF.width / 2 + 0.1 + i * 1.5;
      result.shelves.push({ roomKey: s.room.key, x: sx, z: shelfZ });
      s.shelfDevices.slice(i * SHELF_CAPACITY, (i + 1) * SHELF_CAPACITY).forEach((d, j) => {
        const level = SHELF.levels[Math.floor(j / SHELF.perLevel)]!;
        const dx = ((j % SHELF.perLevel) - 1) * 0.38;
        result.placements.set(d.id, { roomKey: s.room.key, slot: "shelf", x: sx + dx, y: level, z: shelfZ });
      });
    }

    cursorX += s.width + ROOM_GAP;
    rowDepth = Math.max(rowDepth, s.depth);
    result.width = Math.max(result.width, ox + s.width);
    result.depth = Math.max(result.depth, oz + s.depth);
  }

  closeRow();

  // Anything not placed above (should not happen) goes to the middle of its room.
  for (const d of devices) {
    if (result.placements.has(d.id)) continue;
    const room = result.rooms.find((r) => r.key === (d.locationId != null && known.has(d.locationId) ? String(d.locationId) : "none"))!;
    result.placements.set(d.id, { roomKey: room.key, slot: "wall", x: room.x + room.width / 2, y: 0, z: room.z + room.depth / 2 });
  }
  return result;
}

/** Where cables leave a room: the door in the middle of its front wall. */
export const doorOf = (room: RoomBox) => ({ x: room.x + room.width / 2, z: room.z + room.depth });

/** Inside a room, cables run along the front wall to the door. */
const FRONT_RUN = 0.35;
/** The corridor west of every room, for cables that change rows. */
const WEST_CORRIDOR = -ROOM_GAP / 2;

/**
 * The path a cable takes along the floor, as [x, z] points: inside a room it runs
 * to the front wall and out through the door, then along corridors only, never
 * through a room, and in through the other room's door. Within one room it is a
 * simple L under the floor.
 */
export function floorRoute(
  layout: Pick<OfficeLayout, "rooms">,
  from: { x: number; z: number; roomKey: string },
  to: { x: number; z: number; roomKey: string },
): [number, number][] {
  const a = layout.rooms.find((r) => r.key === from.roomKey);
  const b = layout.rooms.find((r) => r.key === to.roomKey);
  let points: [number, number][];
  if (!a || !b || a === b) {
    points = [
      [from.x, from.z],
      [from.x, to.z],
      [to.x, to.z],
    ];
  } else {
    const da = doorOf(a);
    const db = doorOf(b);
    const corridor: [number, number][] =
      a.corridorZ === b.corridorZ
        ? [
            [da.x, a.corridorZ],
            [db.x, a.corridorZ],
          ]
        : [
            [da.x, a.corridorZ],
            [WEST_CORRIDOR, a.corridorZ],
            [WEST_CORRIDOR, b.corridorZ],
            [db.x, b.corridorZ],
          ];
    points = [
      [from.x, from.z],
      [from.x, da.z - FRONT_RUN],
      [da.x, da.z - FRONT_RUN],
      ...corridor,
      [db.x, db.z - FRONT_RUN],
      [to.x, db.z - FRONT_RUN],
      [to.x, to.z],
    ];
  }
  return points.filter((p, i) => i === 0 || p[0] !== points[i - 1]![0] || p[1] !== points[i - 1]![1]);
}
