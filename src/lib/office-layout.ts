/**
 * Places a company's devices in a made-up office for the 3D plan. Locations have
 * no size or shape in the data, so rooms are sized from what they hold:
 * a cabinet along the back wall for network gear and servers (in an ordinary room
 * with only a switch or two, a small cabinet hung on the wall), printers and other
 * devices beside it, and desks in groups of four facing each other — one desk per
 * person, with that person's computer, monitors and phone on it. Beside the desks an
 * office room gets a meeting table (a busy room) or a sofa corner. A monitor or phone
 * with no owner and no computer joins a desk that lacks one, rather than getting a
 * desk of its own. A system room (server room, cabinet room)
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
  slot: "rack" | "cabinet" | "desk" | "wall" | "shelf";
  /** For a monitor: its width, so several fit side by side on one desk. */
  width?: number;
  /** On a desk: which way the desk faces (see DeskBox), so screens face the person. */
  facing?: 1 | -1;
};
export type RoomBox = {
  key: string;
  name: string;
  x: number;
  z: number;
  width: number;
  depth: number;
  technical: boolean;
  /** What kind of room it is, from its name: sets its floor, walls and furniture. */
  theme: RoomTheme;
  /** The corridor in front of this room's row, where cables between rooms run. */
  corridorZ: number;
};
/** facing: 1 when the person sits on the +z side (towards the viewer), −1 on the −z side. */
export type DeskBox = { roomKey: string; x: number; z: number; label: string | null; facing: 1 | -1 };
/** A piece of furniture with no devices: a meeting table with chairs, or a sofa corner. */
export type FurnitureKind = "meeting" | "lounge" | "shelving" | "bench" | "workbench" | "counter" | "bookcases";
export type FurnitureBox = { roomKey: string; kind: FurnitureKind; x: number; z: number };
/** A floor-standing cabinet, or (wall) a small one hung on the back wall. */
export type RackBox = { roomKey: string; x: number; z: number; units: number; wall: boolean };
export type ShelfBox = { roomKey: string; x: number; z: number };
export type OfficeLayout = {
  rooms: RoomBox[];
  desks: DeskBox[];
  racks: RackBox[];
  shelves: ShelfBox[];
  furniture: FurnitureBox[];
  /** The lobby's floor area, when the office has anyone sitting in it. */
  lobby: { x: number; z: number; width: number; depth: number } | null;
  placements: Map<number, Placement>;
  width: number;
  depth: number;
};

export const DESK = { width: 1.4, depth: 0.7, height: 0.75 };
export const RACK = { width: 0.7, depth: 0.8, unitHeight: 0.18, base: 0.15, units: 8 };
/** A wall cabinet: holds a room's own switches; its bottom hangs at `mount`. */
export const WALL_CABINET = { width: 0.6, depth: 0.45, base: 0.06, units: 3, mount: 0.95 };
export const SHELF = { width: 1.2, depth: 0.45, levels: [0.35, 0.8, 1.25], perLevel: 3 };
const SHELF_CAPACITY = SHELF.levels.length * SHELF.perLevel;
const SHELF_ZONE = 1.3;

/** Rooms where equipment lives and nobody sits: no desks are drawn there. */
const TECHNICAL_ROOM = /(sistem|sunucu|server|veri merkezi|data ?cent|kabin|network|ag odasi|bilgi islem|it odasi|santral)/;
export const isTechnicalRoom = (name: string) => TECHNICAL_ROOM.test(searchFold(name));

export type RoomTheme = "system" | "office" | "meeting" | "storage" | "lab" | "workshop" | "executive" | "library" | "reception";
/** Room names, folded (no Turkish letters, lower case), that give a room its look. First match wins. */
const THEMES: [RoomTheme, RegExp][] = [
  ["meeting", /(toplanti|konferans|meeting|brifing)/],
  ["storage", /(depo|arsiv|sevkiyat|ambar|stok|antrepo)/],
  ["lab", /(laboratuvar|\blab|muayene|klinik|revir)/],
  ["workshop", /(atolye|uretim|santiye|imalat|\bhat\b|servis|bakim)/],
  ["executive", /(mudur|yonetim|direktor|makam|baskan)/],
  ["library", /(kutuphane|ogretmen|okuma)/],
  ["reception", /(resepsiyon|magaza|acente|karsilama|danisma|guvenlik|bekleme)/],
];
export function roomTheme(name: string): RoomTheme {
  if (isTechnicalRoom(name)) return "system";
  const folded = searchFold(name);
  return THEMES.find(([, pattern]) => pattern.test(folded))?.[0] ?? "office";
}
/** The furniture beside the desks, by room type; an office gets a meeting table when busy. */
const THEME_EXTRA: Record<Exclude<RoomTheme, "system" | "office">, FurnitureKind> = {
  meeting: "meeting",
  storage: "shelving",
  lab: "bench",
  workshop: "workbench",
  executive: "lounge",
  library: "bookcases",
  reception: "counter",
};

const PADDING = 1.1;
/** Desks stand in groups of four: two side by side, two facing them across a low panel. */
const POD = { gap: 0.02, chairs: 0.85, walkX: 1.8, walkZ: 1.3 };
const POD_WIDTH = DESK.width * 2 + POD.gap;
const POD_DEPTH = DESK.depth * 2 + POD.gap + POD.chairs * 2;
const CELL = { x: POD_WIDTH + POD.walkX, z: POD_DEPTH + POD.walkZ };
/** Floor kept beside the desks for a meeting table or a sofa corner. */
export const EXTRA = { width: 3.0, depth: 2.6, gap: 1.6 };
/** The open lobby by the entrance: reception, a waiting corner and a kitchen counter. */
export const LOBBY = { width: 8, depth: 6 };
const MEETING_FROM = 6; // desks in a room that has a meeting table
const WALL_ITEM_GAP = 1.2;
const BACK_ZONE = 1.5; // depth taken by the cabinet / printer row
const MIN_ROOM = { width: 6, depth: 5 };
const ROOM_GAP = 2.4; // corridor between rooms
const MAX_ROW_WIDTH = 36;

const RACK_TYPES = new Set<DeviceType>(["network", "server"]);
const DESK_TYPES = new Set<DeviceType>(["computer", "laptop", "monitor", "phone"]);
const MAIN_DESK_TYPES = new Set<DeviceType>(["computer", "laptop"]);

export const MONITOR = { maxWidth: 0.56, gap: 0.06 };

/** The part of the desk, left of the computer case, where monitors stand. */
const MONITOR_SPAN = { from: -0.66, to: 0.34 };

/**
 * Where each device sits at its desk, relative to the desk's centre as seen by the
 * person sitting at it (+z towards them): monitors in a row along the back, sharing
 * the desk's width left of the case; the computer case standing on the desk at the
 * right, where it is easy to see and click; laptops at the front left; the phone at
 * the front right.
 */
function deskSpot(type: DeviceType, index: number, count: number): { dx: number; dy: number; dz: number; width?: number } {
  switch (type) {
    case "monitor": {
      const span = MONITOR_SPAN.to - MONITOR_SPAN.from;
      const width = Math.min(MONITOR.maxWidth, span / count - MONITOR.gap);
      const step = width + MONITOR.gap;
      const centre = (MONITOR_SPAN.from + MONITOR_SPAN.to) / 2;
      return { dx: centre - ((count - 1) / 2) * step + index * step, dy: DESK.height, dz: -0.17, width };
    }
    case "computer":
      return { dx: 0.52 - index * 0.25, dy: DESK.height, dz: -0.1 };
    case "laptop":
      return { dx: -0.4 + index * 0.4, dy: DESK.height, dz: 0.16 };
    case "phone":
      return { dx: 0.5, dy: DESK.height, dz: 0.23 };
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

  const result: OfficeLayout = { rooms: [], desks: [], racks: [], shelves: [], furniture: [], lobby: null, placements: new Map(), width: 0, depth: 0 };

  // Size each room and lay out its contents at local coordinates first.
  const sized = rooms.map((room) => {
    const theme: RoomTheme = room.key === "none" ? "office" : roomTheme(room.name);
    const technical = theme === "system";
    const rackDevices = room.devices.filter((d) => RACK_TYPES.has(d.type));
    const wallDevices = room.devices.filter((d) => !RACK_TYPES.has(d.type) && !DESK_TYPES.has(d.type));
    const shelfDevices = technical ? room.devices.filter((d) => DESK_TYPES.has(d.type)) : [];
    const deskDevices = technical ? [] : room.devices.filter((d) => DESK_TYPES.has(d.type));

    // One desk per person; unassigned computers get their own desk. A monitor or phone
    // goes to its owner's desk, else the desk of the computer it is plugged into, else
    // a desk that has none of its kind yet: it never gets a desk of its own while the
    // room has desks.
    const deskOf = new Map<number, string>();
    const kinds = new Map<string, Set<DeviceType>>();
    const put = (d: LayoutDevice, key: string) => {
      deskOf.set(d.id, key);
      kinds.set(key, (kinds.get(key) ?? new Set()).add(d.type));
    };
    const person = (d: LayoutDevice) => (d.assignedTo?.trim() ? `p:${searchFold(d.assignedTo)}` : null);
    for (const d of deskDevices.filter((d) => MAIN_DESK_TYPES.has(d.type))) put(d, person(d) ?? `d:${d.id}`);
    const mainDesks = [...new Set(deskOf.values())];
    const orphans: LayoutDevice[] = [];
    for (const d of deskDevices.filter((d) => !MAIN_DESK_TYPES.has(d.type))) {
      const host = d.connectedToId != null ? deskOf.get(d.connectedToId) : undefined;
      const key = person(d) ?? host;
      if (key) put(d, key);
      else orphans.push(d);
    }
    let turn = 0;
    for (const d of orphans) {
      const free = mainDesks.find((k) => !kinds.get(k)!.has(d.type));
      put(d, free ?? (mainDesks.length > 0 ? mainDesks[turn++ % mainDesks.length]! : `d:${d.id}`));
    }
    const deskKeys = [...new Set(deskDevices.map((d) => deskOf.get(d.id)!))];
    const extra: FurnitureKind | null =
      theme === "system" ? null : theme !== "office" ? THEME_EXTRA[theme] : deskKeys.length === 0 ? null : deskKeys.length >= MEETING_FROM ? "meeting" : "lounge";

    // An office room with only a switch or two gets a wall cabinet, which takes no floor.
    const wallCabinet =
      !technical && rackDevices.length > 0 && rackDevices.length <= WALL_CABINET.units && rackDevices.every((d) => d.type === "network");
    const racks = wallCabinet ? 0 : Math.ceil(rackDevices.length / RACK.units);
    const backItems = racks + wallDevices.length;
    const pods = Math.ceil(deskKeys.length / 4);
    const cols = Math.max(1, Math.min(3, Math.ceil(Math.sqrt(pods * 1.5))));
    const rows = Math.ceil(pods / cols);
    // Desks take the width of their groups; a lone pair only one desk wide.
    const desksWidth = pods === 0 ? 0 : deskKeys.length <= 2 ? DESK.width : cols * CELL.x - POD.walkX;
    const desksDepth = rows * CELL.z - (rows > 0 ? POD.walkZ : 0);
    const shelves = Math.ceil(shelfDevices.length / SHELF_CAPACITY);
    const backLength = racks * 1.0 + wallDevices.length * WALL_ITEM_GAP;
    const floorWidth = desksWidth + (extra ? (desksWidth > 0 ? EXTRA.gap : 0) + EXTRA.width : 0);
    const floorDepth = Math.max(desksDepth, extra ? EXTRA.depth : 0);
    const width = Math.max(MIN_ROOM.width, PADDING * 2 + Math.max(floorWidth, backLength, shelves * 1.5));
    const depth = Math.max(MIN_ROOM.depth, PADDING * 2 + (backItems > 0 ? BACK_ZONE : 0) + floorDepth + (shelves > 0 ? SHELF_ZONE : 0));
    return {
      room,
      technical,
      theme,
      wallCabinet,
      rackDevices,
      wallDevices,
      deskDevices,
      shelfDevices,
      deskOf,
      deskKeys,
      extra,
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
  const nextRowIfFull = (width: number) => {
    if (cursorX > 0 && cursorX + width > MAX_ROW_WIDTH) {
      closeRow();
      cursorX = 0;
      cursorZ += rowDepth + ROOM_GAP;
      rowDepth = 0;
    }
  };
  for (const s of sized) {
    nextRowIfFull(s.width);
    const ox = cursorX;
    const oz = cursorZ;
    const box: RoomBox = { key: s.room.key, name: s.room.name, x: ox, z: oz, width: s.width, depth: s.depth, technical: s.technical, theme: s.theme, corridorZ: 0 };
    result.rooms.push(box);
    row.push(box);

    // Back wall: cabinets, then printers and other devices.
    let backX = ox + PADDING + 0.4;
    const backZ = oz + PADDING + 0.4;
    for (let r = 0; r < s.racks; r++) {
      const inRack = s.rackDevices.slice(r * RACK.units, (r + 1) * RACK.units);
      result.racks.push({ roomKey: s.room.key, x: backX, z: backZ, units: inRack.length, wall: false });
      inRack.forEach((d, i) => {
        result.placements.set(d.id, { roomKey: s.room.key, slot: "rack", x: backX, y: RACK.base + i * RACK.unitHeight, z: backZ });
      });
      backX += 1.0;
    }
    if (s.wallCabinet) {
      const cx = ox + PADDING + 0.4;
      const cz = oz + 0.05 + WALL_CABINET.depth / 2;
      result.racks.push({ roomKey: s.room.key, x: cx, z: cz, units: s.rackDevices.length, wall: true });
      s.rackDevices.forEach((d, i) => {
        const y = WALL_CABINET.mount + WALL_CABINET.base + i * RACK.unitHeight;
        result.placements.set(d.id, { roomKey: s.room.key, slot: "cabinet", x: cx, y, z: cz });
      });
    }
    for (const d of s.wallDevices) {
      backX += WALL_ITEM_GAP / 2;
      result.placements.set(d.id, { roomKey: s.room.key, slot: "wall", x: backX, y: 0, z: backZ });
      backX += WALL_ITEM_GAP / 2;
    }

    // Desks in groups of four below the back zone: in each group the front pair faces
    // the viewer and the back pair faces them across the panel. A group fills front
    // left, back left, front right, back right, so two desks always face each other.
    const floorZ = oz + PADDING + (s.hasBack ? BACK_ZONE : 0);
    s.deskKeys.forEach((key, i) => {
      const pod = Math.floor(i / 4);
      const seat = i % 4;
      const px = ox + PADDING + (pod % s.cols) * CELL.x;
      const pz = floorZ + Math.floor(pod / s.cols) * CELL.z;
      const back = seat % 2 === 1;
      const facing: 1 | -1 = back ? -1 : 1;
      const dx = px + DESK.width / 2 + (seat >= 2 ? DESK.width + POD.gap : 0);
      const backZ = pz + POD.chairs + DESK.depth / 2;
      const dz = back ? backZ : backZ + DESK.depth + POD.gap;
      const onDesk = s.deskDevices.filter((d) => s.deskOf.get(d.id) === key);
      const owner = onDesk.find((d) => d.assignedTo?.trim())?.assignedTo?.trim() ?? null;
      result.desks.push({ roomKey: s.room.key, x: dx, z: dz, label: owner, facing });
      const seen = new Map<DeviceType, number>();
      for (const d of onDesk) {
        const n = seen.get(d.type) ?? 0;
        seen.set(d.type, n + 1);
        const spot = deskSpot(d.type, n, onDesk.filter((o) => o.type === d.type).length);
        // A desk facing away is the same desk turned round.
        result.placements.set(d.id, {
          roomKey: s.room.key,
          slot: "desk",
          x: dx + spot.dx * facing,
          y: spot.dy,
          z: dz + spot.dz * facing,
          width: spot.width,
          facing,
        });
      }
    });

    // The meeting table or sofa corner, at the right of the desks.
    if (s.extra) {
      result.furniture.push({ roomKey: s.room.key, kind: s.extra, x: ox + s.width - PADDING - EXTRA.width / 2, z: floorZ + EXTRA.depth / 2 });
    }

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

  // The lobby takes the next place after the rooms, like a room without walls.
  if (sized.some((s) => s.deskKeys.length > 0)) {
    nextRowIfFull(LOBBY.width);
    result.lobby = { x: cursorX, z: cursorZ, width: LOBBY.width, depth: LOBBY.depth };
    rowDepth = Math.max(rowDepth, LOBBY.depth);
    result.width = Math.max(result.width, cursorX + LOBBY.width);
    result.depth = Math.max(result.depth, cursorZ + LOBBY.depth);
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
