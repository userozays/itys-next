"use client";

import {
  Canvas,
  useFrame,
  useThree,
  type ThreeEvent,
} from "@react-three/fiber";
import { useTheme } from "next-themes";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import {
  DESK,
  EXTRA,
  floorRoute,
  layoutOffice,
  RACK,
  SHELF,
  WALL_CABINET,
  type FurnitureKind,
  type OfficeLayout,
  type Placement,
  type RoomBox,
  type RoomTheme,
  type Vec3,
} from "@/lib/office-layout";
import type { MapDevice } from "@/server/services/assets";
import {
  pick,
  SeatedPerson,
  screenTexture,
  StandingPerson,
  Walkers,
} from "./office-life";

/*
 * Look: a dollhouse model of one office floor, seen from above — a wooden base,
 * parquet floors, painted walls on the far sides and glass partitions with dark
 * frames on the sides facing the camera, wooden desks with drawers, light office
 * chairs, filing cabinets, plants and a few things on the walls. The model keeps
 * its daylight colours in both themes; only the background follows the theme.
 * Everything is drawn in code: no models, textures or fonts are downloaded (CSP).
 */

const PALETTE = {
  wood: "#b46a3a",
  base: "#6b4630",
  hall: "#ebe4d6",
  technicalFloor: "#cfd5dc",
  wall: "#a9d08f",
  /** Each office room gets its own wall colour, in turn. */
  roomWalls: ["#a9d08f", "#9fc9e6", "#f2d48b", "#efb6a5", "#c3b5e6", "#9fd8c8"],
  window: "#a9d8f0",
  darkWood: "#7a4a2c",
  concrete: "#bdb9b2",
  carpet: "#5f6f86",
  epoxy: "#eef3f2",
  /** Walls of rooms that have a type of their own; offices take roomWalls in turn. */
  themeWalls: {
    meeting: "#9fc9e6",
    storage: "#b8c2cc",
    lab: "#d6ece6",
    workshop: "#e6d58f",
    executive: "#c9ad8f",
    library: "#dcc6a2",
    reception: "#efb6a5",
  } as Record<string, string>,
  steel: "#3b6fb6",
  beam: "#f08a24",
  box: "#c9a06a",
  stone: "#e4dccb",
  counter: "#f7f5f0",
  kitchen: "#5b6b7d",
  technicalWall: "#c3cbd6",
  wallTop: "#f4f1ea",
  baseboard: "#8f86c8",
  glass: "#d4ecf5",
  frame: "#4a4f57",
  desk: "#e2a463",
  deskSide: "#c98a4c",
  chair: "#f3eee6",
  chairBase: "#3d4148",
  panel: "#8e9aa8",
  sofa: "#4f6d8f",
  rug: "#d9cbb0",
  metal: "#8d97a6",
  rack: "#3a404c",
  rackInside: "#262a33",
  device: "#f5f5f3",
  deviceDark: "#3a3f4a",
  other: "#7cc8a0",
  screen: "#a6d8ff",
  accent: "#2563eb",
  pot: "#c9774c",
  leaves: ["#5fb87a", "#4aa36a", "#79c98e"],
  label: "#2b2118",
  labelBackground: "rgba(255,255,255,0.92)",
  repair: "#f59e0b",
  idle: "#a8a29e",
  ok: "#22c55e",
  cable: "#16a34a",
  flow: "#6ee7a0",
};
type Palette = typeof PALETTE;

const BACKGROUND = { light: "#e9e7e2", dark: "#1b1e25" };

/** Height of the walls; the cabinets stay below it. */
const WALL = 1.8;
/** The open floor around the rooms, where the cables run. */
const BUILDING_MARGIN = 1.6;

export type Office3DProps = {
  locations: { id: number; name: string }[];
  devices: MapDevice[];
  noLocationName: string;
  /** Devices to light up (the hovered or selected one with its chain); null lights everything. */
  highlighted: Set<number> | null;
  selectedId: number | null;
  hoveredId: number | null;
  /** Bumped to fly the camera to the selected device, a room, or back to the whole floor. */
  focus:
    | { kind: "device"; id: number; n: number }
    | { kind: "room"; key: string; n: number }
    | { kind: "all"; n: number }
    | { kind: "zoom"; factor: number; n: number }
    | { kind: "rotate"; dir: 1 | -1; n: number }
    | null;
  onHover: (id: number | null) => void;
  onSelect: (id: number | null) => void;
  onRoomFocus: (key: string) => void;
  /** A link to a device that is not drawn counts as no link. */
  uplink: (d: MapDevice) => number | null;
  reducedMotion: boolean;
};

/** The classic isometric direction: from front-right, above. */
const VIEW_DIRECTION = new THREE.Vector3(1, 1.05, 1).normalize();
const CAMERA_DISTANCE = 120;

/** Pixels per metre that show the given footprint whole, in an isometric view. */
function fitZoom(
  width: number,
  depth: number,
  height: number,
  viewport: { width: number; height: number },
  margin = 1.15,
) {
  const across = (width + depth) * Math.SQRT1_2;
  const tall = across * 0.58 + height;
  return Math.max(
    4,
    Math.min(
      viewport.width / (across * margin),
      viewport.height / (tall * margin),
    ),
  );
}

/** The office in 3D. Loaded only on the plan page, in the browser (WebGL). */
export default function Office3D(props: Office3DProps) {
  const { resolvedTheme } = useTheme();
  const palette = PALETTE;
  const background = BACKGROUND[resolvedTheme === "dark" ? "dark" : "light"];
  const layout = useMemo(
    () => layoutOffice(props.locations, props.devices, props.noLocationName),
    [props.locations, props.devices, props.noLocationName],
  );
  const center: Vec3 = { x: layout.width / 2, y: 0, z: layout.depth / 2 };
  const span = Math.max(layout.width, layout.depth, 8);
  const start = VIEW_DIRECTION.clone()
    .multiplyScalar(CAMERA_DISTANCE)
    .add(new THREE.Vector3(center.x, 0, center.z));
  const [viewSide, setViewSide] = useState<ViewSide>({ sx: 1, sz: 1 });
  const deskItems = useMemo(() => {
    const types = props.devices.map((d) => ({ d, p: layout.placements.get(d.id) }));
    return layout.desks.map((desk) => {
      const on = new Set<string>();
      for (const { d, p } of types) {
        if (!p || p.slot !== "desk" || p.roomKey !== desk.roomKey) continue;
        if (Math.abs(p.x - desk.x) <= DESK.width / 2 && Math.abs(p.z - desk.z) <= DESK.depth / 2 + 0.05)
          on.add(d.type);
      }
      return on;
    });
  }, [layout, props.devices]);

  return (
    <Canvas
      orthographic
      shadows="soft"
      dpr={[1, 2]}
      camera={{
        position: [start.x, start.y, start.z],
        zoom: 30,
        near: 0.1,
        far: 1000,
      }}
      onPointerMissed={() => props.onSelect(null)}
      data-testid="office-3d"
    >
      <color attach="background" args={[background]} />
      <ambientLight intensity={0.75} />
      <hemisphereLight args={[0xffffff, "#b9a58a", 0.5]} />
      <Sun center={center} span={span} intensity={1.5} />
      <Controls
        center={center}
        layout={layout}
        focus={props.focus}
        onViewSide={setViewSide}
      />

      <Building layout={layout} palette={palette} viewSide={viewSide} />
      {layout.lobby ? <Lobby area={layout.lobby} palette={palette} /> : null}
      {layout.rooms.map((room, i) => (
        <Room
          key={room.key}
          room={room}
          wallColor={wallOf(room, i, palette)}
          palette={palette}
          viewSide={viewSide}
          onDoubleClick={() => props.onRoomFocus(room.key)}
        />
      ))}
      {layout.desks.map((desk, i) => (
        <Desk
          key={i}
          x={desk.x}
          z={desk.z}
          facing={desk.facing}
          palette={palette}
          seed={i * 13 + desk.roomKey.length}
          items={deskItems[i]!}
          // Someone sits at a desk that has an owner, unless they are out (about one in six).
          occupied={desk.label != null && (i * 7 + 3) % 6 !== 0}
        />
      ))}
      {layout.furniture.map((f, i) => (
        <Furniture key={i} kind={f.kind} x={f.x} z={f.z} palette={palette} />
      ))}
      {layout.racks.map((rack, i) => (
        <Rack
          key={i}
          x={rack.x}
          z={rack.z}
          wall={rack.wall}
          palette={palette}
        />
      ))}
      {layout.shelves.map((shelf, i) => (
        <Shelf key={i} x={shelf.x} z={shelf.z} palette={palette} />
      ))}

      {props.devices.map((d) => {
        const p = layout.placements.get(d.id);
        if (!p) return null;
        return (
          <Device
            key={d.id}
            device={d}
            at={p}
            palette={palette}
            lit={props.highlighted == null || props.highlighted.has(d.id)}
            emphasised={
              props.highlighted != null && props.highlighted.has(d.id)
            }
            selected={props.selectedId === d.id}
            active={(props.hoveredId ?? props.selectedId) === d.id}
            onHover={props.onHover}
            onSelect={props.onSelect}
          />
        );
      })}

      <Walkers layout={layout} animate={!props.reducedMotion} />

      <Cables
        layout={layout}
        devices={props.devices}
        uplink={props.uplink}
        highlighted={props.highlighted}
        palette={palette}
        animate={!props.reducedMotion}
      />
    </Canvas>
  );
}

/** One soft-shadowed light over the whole floor. */
function Sun({
  center,
  span,
  intensity,
}: {
  center: Vec3;
  span: number;
  intensity: number;
}) {
  const light = useRef<THREE.DirectionalLight>(null);
  const { scene } = useThree();
  useEffect(() => {
    const l = light.current;
    if (!l) return;
    l.target.position.set(center.x, 0, center.z);
    scene.add(l.target);
    return () => {
      scene.remove(l.target);
    };
  }, [scene, center.x, center.z]);
  const reach = span * 0.75 + 4;
  return (
    <directionalLight
      ref={light}
      position={[
        center.x - span * 0.35,
        span * 0.9 + 8,
        center.z + span * 0.55,
      ]}
      intensity={intensity}
      castShadow
      shadow-mapSize={[2048, 2048]}
      shadow-bias={-0.0004}
      shadow-normalBias={0.02}
      shadow-radius={6}
      shadow-camera-left={-reach}
      shadow-camera-right={reach}
      shadow-camera-top={reach}
      shadow-camera-bottom={-reach}
      shadow-camera-near={0.5}
      shadow-camera-far={span * 4 + 40}
    />
  );
}

/** Which sides of a room face the camera; those walls are drawn low. */
export type ViewSide = { sx: 1 | -1; sz: 1 | -1 };

/** The tilt stays isometric; only the turn around the floor changes. */
const ISO_POLAR = Math.acos(VIEW_DIRECTION.y);

type Flight = { target?: THREE.Vector3; zoom?: number; azimuth?: number };

/**
 * Map-like controls: dragging moves the floor, the wheel zooms where the pointer is,
 * right-drag (or two fingers) turns it. Buttons outside the canvas send zoom, turn,
 * room and device requests through `focus`; each is animated.
 */
function Controls({
  center,
  layout,
  focus,
  onViewSide,
}: {
  center: Vec3;
  layout: OfficeLayout;
  focus: Office3DProps["focus"];
  onViewSide: (side: ViewSide) => void;
}) {
  const { camera, gl, size, get } = useThree();
  // The camera is read through get() where it is changed, so React does not treat it as render state.
  const ortho = () => get().camera as THREE.OrthographicCamera;
  // Made in an effect, not a memo: a memo may run twice in development, and a second, forgotten
  // OrbitControls on the same canvas fights the first one and turns the view on every drag.
  const controlsRef = useRef<OrbitControls | null>(null);
  useEffect(() => {
    const c = new OrbitControls(camera, gl.domElement);
    c.enableDamping = true;
    c.dampingFactor = 0.12;
    c.mouseButtons = {
      LEFT: THREE.MOUSE.PAN,
      MIDDLE: THREE.MOUSE.DOLLY,
      RIGHT: THREE.MOUSE.ROTATE,
    };
    c.touches = { ONE: THREE.TOUCH.PAN, TWO: THREE.TOUCH.DOLLY_ROTATE };
    c.screenSpacePanning = false; // move along the floor, not the screen
    c.zoomToCursor = true;
    c.zoomSpeed = 1.3;
    c.minPolarAngle = ISO_POLAR;
    c.maxPolarAngle = ISO_POLAR;
    c.minZoom = 4;
    c.maxZoom = 400;
    c.target.set(center.x, 0, center.z);
    controlsRef.current = c;
    return () => {
      c.dispose();
      controlsRef.current = null;
    };
  }, [camera, gl, center.x, center.z]);

  const flight = useRef<Flight | null>(null);
  const side = useRef("");

  useEffect(() => {
    const controls = controlsRef.current;
    if (!focus || !controls) return;
    const cam = ortho();
    if (focus.kind === "all") {
      flight.current = {
        target: new THREE.Vector3(center.x, 0, center.z),
        zoom: fitZoom(layout.width, layout.depth, 2.2, size),
      };
    } else if (focus.kind === "device") {
      const p = layout.placements.get(focus.id);
      if (p) {
        const zoom = Math.max(cam.zoom, fitZoom(5, 5, 1, size));
        // The details panel covers the left of the scene, so the device is shown right of centre.
        const right = new THREE.Vector3()
          .setFromMatrixColumn(cam.matrixWorld, 0)
          .setY(0)
          .normalize();
        const target = new THREE.Vector3(p.x, p.y, p.z).sub(
          right.multiplyScalar(Math.min(170, size.width / 5) / zoom),
        );
        flight.current = { target, zoom };
      }
    } else if (focus.kind === "room") {
      const r = layout.rooms.find((room) => room.key === focus.key);
      if (r)
        flight.current = {
          target: new THREE.Vector3(r.x + r.width / 2, 0, r.z + r.depth / 2),
          zoom: fitZoom(r.width, r.depth, 1.5, size, 1.5),
        };
    } else if (focus.kind === "zoom") {
      flight.current = {
        zoom: THREE.MathUtils.clamp(
          cam.zoom * focus.factor,
          controls.minZoom,
          controls.maxZoom,
        ),
      };
    } else {
      // Turn a quarter, ending on one of the four isometric corners.
      const theta = new THREE.Spherical().setFromVector3(
        cam.position.clone().sub(controls.target),
      ).theta;
      const corner =
        Math.round((theta - Math.PI / 4) / (Math.PI / 2)) * (Math.PI / 2) +
        Math.PI / 4;
      flight.current = { azimuth: corner + focus.dir * (Math.PI / 2) };
    }
    // Only a new request (n) starts a flight; the layout object changing must not repeat it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus?.n]);

  // Open fitted to the whole floor: done in the first frames, once the canvas has its final size,
  // and again when the floor changes (another company).
  const fitted = useRef(0);
  useEffect(() => {
    fitted.current = 0;
  }, [layout]);
  const bounds = useMemo(
    () => ({
      minX: -2,
      maxX: layout.width + 2,
      minZ: -2,
      maxZ: layout.depth + 2,
    }),
    [layout.width, layout.depth],
  );

  useFrame((state) => {
    const controls = controlsRef.current;
    if (!controls) return;
    const cam = state.camera as THREE.OrthographicCamera;
    if (fitted.current < 3 && state.size.width > 0) {
      fitted.current += 1;
      cam.zoom = fitZoom(layout.width, layout.depth, 2.2, state.size);
      cam.updateProjectionMatrix();
    }
    const f = flight.current;
    if (f) {
      const offset = cam.position.clone().sub(controls.target);
      let done = true;
      if (f.azimuth !== undefined) {
        const sph = new THREE.Spherical().setFromVector3(offset);
        const delta = Math.atan2(
          Math.sin(f.azimuth - sph.theta),
          Math.cos(f.azimuth - sph.theta),
        );
        sph.theta += delta * 0.16;
        offset.setFromSpherical(sph);
        if (Math.abs(delta) > 0.002) done = false;
      }
      if (f.target) {
        controls.target.lerp(f.target, 0.14);
        if (controls.target.distanceTo(f.target) > 0.01) done = false;
      }
      cam.position.copy(controls.target).add(offset);
      if (f.zoom !== undefined) {
        cam.zoom += (f.zoom - cam.zoom) * 0.16;
        cam.updateProjectionMatrix();
        if (Math.abs(cam.zoom - f.zoom) > 0.05) done = false;
      }
      if (done) flight.current = null;
    }
    controls.update();

    // Keep the floor in reach: the point looked at never leaves the office.
    const t = controls.target;
    const clamped = new THREE.Vector3(
      THREE.MathUtils.clamp(t.x, bounds.minX, bounds.maxX),
      t.y,
      THREE.MathUtils.clamp(t.z, bounds.minZ, bounds.maxZ),
    );
    if (!clamped.equals(t)) {
      cam.position.add(clamped.clone().sub(t));
      t.copy(clamped);
    }

    // Tell the rooms which of their walls face the camera.
    const sx = cam.position.x - t.x >= 0 ? 1 : -1;
    const sz = cam.position.z - t.z >= 0 ? 1 : -1;
    const key = `${sx}${sz}`;
    if (key !== side.current) {
      side.current = key;
      onViewSide({ sx, sz });
    }
  });
  return null;
}

// Rounded boxes are shared by size, so hundreds of devices need only a handful of geometries.
const roundedCache = new Map<string, THREE.BufferGeometry>();
function rounded(
  w: number,
  h: number,
  d: number,
  radius: number,
): THREE.BufferGeometry {
  const key = `${w}|${h}|${d}|${radius}`;
  let geometry = roundedCache.get(key);
  if (!geometry) {
    geometry = new RoundedBoxGeometry(
      w,
      h,
      d,
      3,
      Math.min(radius, w / 2, h / 2, d / 2) * 0.999,
    );
    roundedCache.set(key, geometry);
  }
  return geometry;
}

function RBox({
  size,
  position,
  rotation,
  radius = 0.04,
  children,
  castShadow = true,
}: {
  size: [number, number, number];
  position: [number, number, number];
  rotation?: [number, number, number];
  radius?: number;
  children: ReactNode;
  castShadow?: boolean;
}) {
  return (
    <mesh
      geometry={rounded(size[0], size[1], size[2], radius)}
      position={position}
      rotation={rotation}
      castShadow={castShadow}
      receiveShadow
    >
      {children}
    </mesh>
  );
}

/** Text drawn on a canvas. No fonts are downloaded. */
function useTextTexture(text: string, color: string, background?: string) {
  const texture = useMemo(() => {
    const scale = 4;
    const font = `600 ${28 * scale}px ui-sans-serif, system-ui, sans-serif`;
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d")!;
    ctx.font = font;
    canvas.width = Math.ceil(ctx.measureText(text).width) + 28 * scale;
    canvas.height = 46 * scale;
    ctx.font = font;
    if (background) {
      ctx.fillStyle = background;
      ctx.beginPath();
      ctx.roundRect(0, 0, canvas.width, canvas.height, 23 * scale);
      ctx.fill();
    }
    ctx.fillStyle = color;
    ctx.textBaseline = "middle";
    ctx.fillText(text, 14 * scale, canvas.height / 2 + scale);
    const t = new THREE.CanvasTexture(canvas);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    return t;
  }, [text, color, background]);
  useEffect(() => () => texture.dispose(), [texture]);
  return { texture, aspect: texture.image.width / texture.image.height };
}

/** Height of a device tag on screen, in pixels, whatever the zoom. */
const TAG_PIXELS = 26;

/** A tag above a device, always facing the camera and always the same size on screen. */
function Tag({
  text,
  position,
  background,
}: {
  text: string;
  position: [number, number, number];
  background: string;
}) {
  const { texture, aspect } = useTextTexture(text, "#ffffff", background);
  const sprite = useRef<THREE.Sprite>(null);
  useFrame((state) => {
    // An orthographic zoom is pixels per metre, so this keeps the tag TAG_PIXELS high.
    const height = TAG_PIXELS / (state.camera as THREE.OrthographicCamera).zoom;
    sprite.current?.scale.set(height * aspect, height, 1);
  });
  return (
    <sprite ref={sprite} position={position} renderOrder={10}>
      <spriteMaterial map={texture} transparent depthTest={false} />
    </sprite>
  );
}

/**
 * A room's name on a sign painted on the hall floor in front of the room, left of
 * its door. Cables cross the hall further out, along the middle of the corridor.
 */
function FloorLabel({
  text,
  x,
  z,
  color,
  background,
  maxLength,
}: {
  text: string;
  x: number;
  z: number;
  color: string;
  background: string;
  maxLength: number;
}) {
  const { texture, aspect } = useTextTexture(text, color, background);
  const height = Math.min(0.5, maxLength / aspect);
  const length = height * aspect;
  return (
    <group position={[x + length / 2, 0.01, z]}>
      <mesh rotation-x={-Math.PI / 2}>
        <planeGeometry args={[length, height]} />
        <meshBasicMaterial
          map={texture}
          transparent
          depthWrite={false}
          toneMapped={false}
        />
      </mesh>
    </group>
  );
}

type Floor =
  | "wood"
  | "darkwood"
  | "tile"
  | "hall"
  | "concrete"
  | "carpet"
  | "epoxy"
  | "stone";
/** Metres of floor one copy of each pattern covers. */
const PATTERN_SIZE: Record<Floor, number> = {
  wood: 1.6,
  darkwood: 1.6,
  tile: 1.2,
  hall: 2.4,
  concrete: 4,
  carpet: 2,
  epoxy: 4,
  stone: 2.4,
};

/** Floor patterns painted on a canvas once: parquet planks, tiles, concrete, carpet tiles, epoxy. */
const patterns = new Map<Floor, THREE.CanvasTexture>();
function pattern(kind: Floor, palette: Palette): THREE.CanvasTexture {
  const cached = patterns.get(kind);
  if (cached) return cached;
  const size = 512;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  // A fixed seed, so the floor looks the same on every visit.
  let seed = 7;
  const random = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const shade = (hex: string, amount: number) => {
    const c = new THREE.Color(hex);
    c.offsetHSL(0, 0, amount);
    return `#${c.getHexString()}`;
  };
  const speckle = (count: number, alpha: number) => {
    for (let i = 0; i < count; i++) {
      ctx.fillStyle =
        random() > 0.5 ? `rgba(255,255,255,${alpha})` : `rgba(0,0,0,${alpha})`;
      ctx.fillRect(random() * size, random() * size, 2, 2);
    }
  };
  const grid = (
    count: number,
    base: string,
    line: string,
    variation: number,
  ) => {
    const step = size / count;
    for (let i = 0; i < count; i++) {
      for (let j = 0; j < count; j++) {
        ctx.fillStyle = shade(base, (random() - 0.5) * variation);
        ctx.fillRect(i * step, j * step, step, step);
      }
    }
    ctx.fillStyle = line;
    for (let i = 0; i < count; i++) {
      ctx.fillRect(i * step, 0, 3, size);
      ctx.fillRect(0, i * step, size, 3);
    }
  };
  if (kind === "wood" || kind === "darkwood") {
    const base = kind === "wood" ? palette.wood : palette.darkWood;
    const row = size / 8;
    for (let r = 0; r < 8; r++) {
      let x = -random() * 200;
      while (x < size) {
        const length = 160 + random() * 140;
        ctx.fillStyle = shade(base, (random() - 0.5) * 0.08);
        ctx.fillRect(x, r * row, length, row);
        ctx.fillStyle = "rgba(60,30,10,0.35)";
        ctx.fillRect(x, r * row, 2, row);
        x += length;
      }
      ctx.fillStyle = "rgba(60,30,10,0.35)";
      ctx.fillRect(0, r * row, size, 2);
    }
  } else if (kind === "concrete") {
    ctx.fillStyle = palette.concrete;
    ctx.fillRect(0, 0, size, size);
    speckle(9000, 0.06);
    ctx.fillStyle = "rgba(0,0,0,0.10)";
    ctx.fillRect(0, 0, size, 2);
    ctx.fillRect(0, 0, 2, size);
  } else if (kind === "carpet") {
    grid(4, palette.carpet, "rgba(0,0,0,0.08)", 0.04);
    speckle(14000, 0.05);
  } else if (kind === "epoxy") {
    ctx.fillStyle = palette.epoxy;
    ctx.fillRect(0, 0, size, size);
    speckle(3000, 0.025);
  } else if (kind === "stone") {
    grid(2, palette.stone, "rgba(0,0,0,0.10)", 0.05);
    speckle(4000, 0.03);
  } else {
    grid(
      kind === "tile" ? 4 : 2,
      kind === "tile" ? palette.technicalFloor : palette.hall,
      "rgba(0,0,0,0.12)",
      0.03,
    );
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  patterns.set(kind, texture);
  return texture;
}

/** A floor of the given pattern, repeated to the real size of the area it covers. */
function useFloor(kind: Floor, width: number, depth: number, palette: Palette) {
  const texture = useMemo(() => {
    const t = pattern(kind, palette).clone();
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(width / PATTERN_SIZE[kind], depth / PATTERN_SIZE[kind]);
    t.needsUpdate = true;
    return t;
  }, [kind, width, depth, palette]);
  useEffect(() => () => texture.dispose(), [texture]);
  return texture;
}

/** A painted wall with a skirting board and a light top edge. */
function SolidWall({
  position,
  size,
  color,
  palette,
}: {
  position: [number, number, number];
  size: [number, number, number];
  color: string;
  palette: Palette;
}) {
  const [w, h, d] = size;
  return (
    <group position={position}>
      <mesh position={[0, h / 2, 0]} castShadow receiveShadow>
        <boxGeometry args={size} />
        <meshStandardMaterial color={color} roughness={0.95} />
      </mesh>
      <mesh position={[0, 0.05, 0]}>
        <boxGeometry args={[w + 0.02, 0.1, d + 0.02]} />
        <meshStandardMaterial color={palette.baseboard} roughness={0.8} />
      </mesh>
      <mesh position={[0, h + 0.01, 0]}>
        <boxGeometry args={[w + 0.01, 0.02, d + 0.01]} />
        <meshStandardMaterial color={palette.wallTop} />
      </mesh>
    </group>
  );
}

/** A glass partition in a dark frame, with a post about every 1.5 m. */
function GlassWall({
  position,
  length,
  along,
  palette,
}: {
  position: [number, number, number];
  length: number;
  along: "x" | "z";
  palette: Palette;
}) {
  const posts = Math.max(1, Math.round(length / 1.5));
  const t = 0.06;
  const box = (l: number, h: number): [number, number, number] =>
    along === "x" ? [l, h, t] : [t, h, l];
  const at = (offset: number, y: number): [number, number, number] =>
    along === "x" ? [offset, y, 0] : [0, y, offset];
  return (
    <group position={position}>
      <mesh position={[0, WALL / 2, 0]} renderOrder={2}>
        <boxGeometry args={box(length, WALL)} />
        <meshStandardMaterial
          color={palette.glass}
          transparent
          opacity={0.22}
          roughness={0.1}
          metalness={0.1}
          depthWrite={false}
        />
      </mesh>
      {[0.04, WALL - 0.03].map((y) => (
        <mesh key={y} position={at(0, y)} castShadow>
          <boxGeometry args={box(length, y < 1 ? 0.08 : 0.06)} />
          <meshStandardMaterial color={palette.frame} roughness={0.5} />
        </mesh>
      ))}
      {Array.from({ length: posts + 1 }, (_, i) => (
        <mesh
          key={i}
          position={at(-length / 2 + (i * length) / posts, WALL / 2)}
          castShadow
        >
          <boxGeometry args={[0.06, WALL, 0.06]} />
          <meshStandardMaterial color={palette.frame} roughness={0.5} />
        </mesh>
      ))}
    </group>
  );
}

/**
 * The floor the rooms stand on: a wooden base, hall tiles between the rooms (where
 * the cables run) and the building's outer walls on the two far sides.
 */
function Building({
  layout,
  palette,
  viewSide,
}: {
  layout: OfficeLayout;
  palette: Palette;
  viewSide: ViewSide;
}) {
  const m = BUILDING_MARGIN;
  const width = layout.width + m * 2;
  const depth = layout.depth + m * 2;
  const cx = layout.width / 2;
  const cz = layout.depth / 2;
  const hall = useFloor("hall", width, depth, palette);
  const t = 0.14;
  const back = viewSide.sz > 0 ? -m - t / 2 : layout.depth + m + t / 2;
  const side = viewSide.sx > 0 ? -m - t / 2 : layout.width + m + t / 2;
  return (
    <group>
      <mesh position={[cx, -0.16, cz]} receiveShadow>
        <boxGeometry args={[width + t * 2, 0.32, depth + t * 2]} />
        <meshStandardMaterial color={palette.base} roughness={0.8} />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} position={[cx, 0.001, cz]} receiveShadow>
        <planeGeometry args={[width, depth]} />
        <meshStandardMaterial map={hall} roughness={0.85} />
      </mesh>
      <SolidWall
        position={[cx, 0, back]}
        size={[width + t * 2, WALL, t]}
        color={palette.wall}
        palette={palette}
      />
      <SolidWall
        position={[side, 0, cz]}
        size={[t, WALL, depth + t * 2]}
        color={palette.wall}
        palette={palette}
      />
      <Windows
        position={[cx, 0, back]}
        length={width}
        along="x"
        thickness={t}
        palette={palette}
      />
      <Windows
        position={[side, 0, cz]}
        length={depth}
        along="z"
        thickness={t}
        palette={palette}
      />
    </group>
  );
}

/** Windows along an outer wall, about one every 2.6 m, seen from both sides. */
function Windows({
  position,
  length,
  along,
  thickness,
  palette,
}: {
  position: [number, number, number];
  length: number;
  along: "x" | "z";
  thickness: number;
  palette: Palette;
}) {
  const count = Math.max(1, Math.floor(length / 2.6));
  const step = length / count;
  const size = (w: number, h: number, d: number): [number, number, number] =>
    along === "x" ? [w, h, d] : [d, h, w];
  return (
    <group position={position}>
      {Array.from({ length: count }, (_, i) => {
        const offset = -length / 2 + step * (i + 0.5);
        const at: [number, number, number] =
          along === "x" ? [offset, 1.12, 0] : [0, 1.12, offset];
        return (
          <group key={i} position={at}>
            <mesh>
              <boxGeometry args={size(1.6, 0.9, thickness + 0.02)} />
              <meshStandardMaterial color={palette.wallTop} roughness={0.6} />
            </mesh>
            <mesh>
              <boxGeometry args={size(1.46, 0.76, thickness + 0.04)} />
              <meshStandardMaterial
                color={palette.window}
                roughness={0.15}
                metalness={0.2}
                emissive={palette.window}
                emissiveIntensity={0.25}
              />
            </mesh>
            <mesh>
              <boxGeometry args={size(0.04, 0.76, thickness + 0.05)} />
              <meshStandardMaterial color={palette.wallTop} />
            </mesh>
          </group>
        );
      })}
    </group>
  );
}

/**
 * The lobby by the entrance, an open area with no walls: a reception desk facing the
 * viewer, a waiting corner with sofas, a kitchen counter with a fridge and a coffee
 * machine, two high tables with stools, and big plants. Nothing here is a device.
 */
function Lobby({
  area,
  palette,
}: {
  area: NonNullable<OfficeLayout["lobby"]>;
  palette: Palette;
}) {
  const { x, z, width, depth } = area;
  return (
    <group position={[x, 0, z]}>
      {/* A stone floor with a border, so the area reads as one place. */}
      <mesh position={[width / 2, 0.008, depth / 2]} receiveShadow>
        <boxGeometry args={[width, 0.016, depth]} />
        <meshStandardMaterial color={palette.base} roughness={0.9} />
      </mesh>
      <mesh position={[width / 2, 0.012, depth / 2]} receiveShadow>
        <boxGeometry args={[width - 0.16, 0.02, depth - 0.16]} />
        <meshStandardMaterial color={palette.stone} roughness={0.7} />
      </mesh>

      {/* Kitchen counter along the back, fridge at its right end. */}
      <group position={[width - 2.4, 0, 0.45]}>
        <RBox size={[3.0, 0.88, 0.6]} position={[0, 0.44, 0]} radius={0.02}>
          <meshStandardMaterial color={palette.kitchen} roughness={0.6} />
        </RBox>
        <RBox size={[3.04, 0.05, 0.64]} position={[0, 0.9, 0]} radius={0.015}>
          <meshStandardMaterial color={palette.counter} roughness={0.4} />
        </RBox>
        {[-1.1, -0.4, 0.3].map((dx) => (
          <mesh key={dx} position={[dx, 0.6, 0.305]}>
            <boxGeometry args={[0.5, 0.02, 0.01]} />
            <meshStandardMaterial color={palette.counter} />
          </mesh>
        ))}
        {/* Coffee machine and a kettle */}
        <RBox
          size={[0.3, 0.38, 0.32]}
          position={[-0.9, 1.11, -0.05]}
          radius={0.04}
        >
          <meshStandardMaterial color={palette.frame} roughness={0.4} />
        </RBox>
        <mesh position={[-0.35, 1.02, 0]} castShadow>
          <cylinderGeometry args={[0.08, 0.1, 0.2, 16]} />
          <meshStandardMaterial
            color="#d9d9d9"
            metalness={0.5}
            roughness={0.3}
          />
        </mesh>
        <RBox
          size={[0.72, 1.85, 0.66]}
          position={[1.9, 0.925, 0.03]}
          radius={0.05}
        >
          <meshStandardMaterial color={palette.counter} roughness={0.35} />
        </RBox>
        <mesh position={[1.62, 1.2, 0.37]}>
          <boxGeometry args={[0.03, 0.5, 0.03]} />
          <meshStandardMaterial color={palette.frame} />
        </mesh>
      </group>

      {/* Two high tables with stools in front of the kitchen. */}
      {[width - 3.2, width - 1.5].map((tx) => (
        <group key={tx} position={[tx, 0, 1.9]}>
          <mesh position={[0, 1.02, 0]} castShadow>
            <cylinderGeometry args={[0.38, 0.38, 0.04, 28]} />
            <meshStandardMaterial color={palette.desk} roughness={0.6} />
          </mesh>
          <mesh position={[0, 0.5, 0]} castShadow>
            <cylinderGeometry args={[0.04, 0.04, 1.0, 12]} />
            <meshStandardMaterial color={palette.chairBase} />
          </mesh>
          <mesh position={[0, 0.02, 0]}>
            <cylinderGeometry args={[0.25, 0.25, 0.04, 20]} />
            <meshStandardMaterial color={palette.chairBase} />
          </mesh>
          {[-0.55, 0.55].map((sx) => (
            <group key={sx} position={[sx, 0, 0]}>
              <mesh position={[0, 0.72, 0]} castShadow>
                <cylinderGeometry args={[0.17, 0.17, 0.07, 20]} />
                <meshStandardMaterial color={palette.sofa} roughness={0.8} />
              </mesh>
              <mesh position={[0, 0.36, 0]}>
                <cylinderGeometry args={[0.03, 0.03, 0.72, 10]} />
                <meshStandardMaterial color={palette.chairBase} />
              </mesh>
            </group>
          ))}
        </group>
      ))}

      {/* A coffee break: one at the machine, two at the first high table. */}
      <group position={[width - 3.3, 0, 1.08]}>
        <StandingPerson seed={7} />
      </group>
      <group position={[width - 3.2, 0, 2.5]}>
        <StandingPerson seed={23} holding="cup" />
      </group>
      <group position={[width - 2.68, 0, 2.25]} rotation-y={Math.atan2(0.5, 0.3)}>
        <StandingPerson seed={31} holding="cup" />
      </group>

      {/* Waiting corner at the back left. */}
      <Lounge
        x={EXTRA.width / 2 + 0.3}
        z={EXTRA.depth / 2 + 0.2}
        palette={palette}
      />

      {/* Reception desk near the front, the receptionist behind it facing the viewer. */}
      <ReceptionDesk x={width / 2 - 0.6} z={depth - 1.5} palette={palette} />

      <Plant x={0.45} z={depth - 0.45} palette={palette} seed={0} />
      <Plant x={width - 0.45} z={depth - 0.45} palette={palette} seed={1} />
      <Plant x={width - 4.3} z={0.5} palette={palette} seed={2} />
    </group>
  );
}

/** A reception desk: a high counter in front, a desk and chair behind it, facing the viewer. */
function ReceptionDesk({
  x,
  z,
  palette,
}: {
  x: number;
  z: number;
  palette: Palette;
}) {
  return (
    <group position={[x, 0, z]}>
      <RBox size={[2.4, 1.05, 0.5]} position={[0, 0.525, 0.25]} radius={0.04}>
        <meshStandardMaterial color={palette.counter} roughness={0.5} />
      </RBox>
      <RBox size={[2.5, 0.05, 0.62]} position={[0, 1.07, 0.22]} radius={0.02}>
        <meshStandardMaterial color={palette.desk} roughness={0.6} />
      </RBox>
      <RBox
        size={[0.5, 1.05, 1.1]}
        position={[-1.2, 0.525, -0.3]}
        radius={0.04}
      >
        <meshStandardMaterial color={palette.counter} roughness={0.5} />
      </RBox>
      <RBox
        size={[2.2, 0.04, 0.5]}
        position={[0, DESK.height, -0.15]}
        radius={0.02}
      >
        <meshStandardMaterial color={palette.desk} roughness={0.6} />
      </RBox>
      <RBox
        size={[0.5, 0.32, 0.03]}
        position={[0.3, DESK.height + 0.26, -0.2]}
        rotation={[0, Math.PI, 0]}
        radius={0.015}
      >
        <meshStandardMaterial color={palette.deviceDark} />
      </RBox>
      <group rotation-y={Math.PI}>
        <Chair z={0.75} palette={palette} />
        <group position={[0, 0, 0.75]}>
          <SeatedPerson seed={42} />
        </group>
      </group>
    </group>
  );
}

/** A wall clock and two framed pictures on a room's back wall. */
function WallDecor({
  x,
  z,
  palette,
  seed,
}: {
  x: number;
  z: number;
  palette: Palette;
  seed: number;
}) {
  const pictures = ["#f2c879", "#8ec5e8", "#e89a8e", "#b7d98b"];
  return (
    <group position={[x, 0, z]}>
      <group position={[0, 1.5, 0.03]} rotation-x={Math.PI / 2}>
        <mesh>
          <cylinderGeometry args={[0.15, 0.15, 0.04, 24]} />
          <meshStandardMaterial color={palette.frame} />
        </mesh>
        <mesh position={[0, 0.021, 0]}>
          <cylinderGeometry args={[0.125, 0.125, 0.01, 24]} />
          <meshStandardMaterial color="#ffffff" />
        </mesh>
      </group>
      <mesh position={[0.02, 1.53, 0.06]} rotation-z={-0.6}>
        <boxGeometry args={[0.015, 0.08, 0.005]} />
        <meshBasicMaterial color={palette.frame} />
      </mesh>
      {[-0.75, -1.35].map((dx, i) => (
        <group key={dx} position={[dx, 1.25, 0.025]}>
          <mesh castShadow>
            <boxGeometry args={[0.42, 0.32, 0.03]} />
            <meshStandardMaterial color="#6b4a33" />
          </mesh>
          <mesh position={[0, 0, 0.016]}>
            <planeGeometry args={[0.34, 0.24]} />
            <meshStandardMaterial
              color={pictures[(seed + i) % pictures.length]}
            />
          </mesh>
        </group>
      ))}
    </group>
  );
}

/** A grey metal filing cabinet against the left wall, drawers facing into the room. */
function FilingCabinet({
  x,
  z,
  palette,
}: {
  x: number;
  z: number;
  palette: Palette;
}) {
  return (
    <group position={[x, 0, z]} rotation-y={Math.PI}>
      <RBox size={[0.5, 1.0, 0.45]} position={[0, 0.5, 0]} radius={0.02}>
        <meshStandardMaterial
          color={palette.metal}
          metalness={0.3}
          roughness={0.5}
        />
      </RBox>
      {[0.25, 0.55, 0.85].map((y) => (
        <mesh key={y} position={[-0.255, y, 0]}>
          <boxGeometry args={[0.01, 0.025, 0.16]} />
          <meshStandardMaterial color={palette.frame} />
        </mesh>
      ))}
    </group>
  );
}

/** An oval meeting table with three chairs on each long side, on a rug. */
function MeetingTable({
  x,
  z,
  palette,
}: {
  x: number;
  z: number;
  palette: Palette;
}) {
  const length = 2.0;
  const width = 0.95;
  const top = useMemo(() => {
    const shape = new THREE.Shape();
    const r = width / 2;
    shape.absarc(-length / 2 + r, 0, r, Math.PI / 2, (Math.PI * 3) / 2, false);
    shape.absarc(length / 2 - r, 0, r, -Math.PI / 2, Math.PI / 2, false);
    const geometry = new THREE.ExtrudeGeometry(shape, {
      depth: 0.05,
      bevelEnabled: true,
      bevelSize: 0.015,
      bevelThickness: 0.015,
      bevelSegments: 2,
    });
    geometry.rotateX(-Math.PI / 2);
    return geometry;
  }, []);
  useEffect(() => () => top.dispose(), [top]);
  return (
    <group position={[x, 0, z]}>
      <mesh position={[0, 0.006, 0]} receiveShadow>
        <boxGeometry args={[EXTRA.width - 0.3, 0.012, EXTRA.depth - 0.3]} />
        <meshStandardMaterial color={palette.rug} roughness={1} />
      </mesh>
      <mesh
        geometry={top}
        position={[0, DESK.height - 0.05, 0]}
        castShadow
        receiveShadow
      >
        <meshStandardMaterial color={palette.desk} roughness={0.6} />
      </mesh>
      {[-0.55, 0.55].map((lx) => (
        <mesh key={lx} position={[lx, (DESK.height - 0.05) / 2, 0]} castShadow>
          <boxGeometry args={[0.08, DESK.height - 0.05, 0.4]} />
          <meshStandardMaterial color={palette.deskSide} />
        </mesh>
      ))}
      {[-0.65, 0, 0.65].flatMap((cx, ci) =>
        [1, -1].map((side, si) => (
          <group
            key={`${cx}${side}`}
            rotation-y={side === 1 ? 0 : Math.PI}
            position={[cx, 0, 0]}
          >
            <Chair z={0.48} palette={palette} />
            {/* A meeting is on: four of the six seats are taken. */}
            {(ci * 2 + si + Math.round(x + z)) % 3 !== 0 ? (
              <group position={[0, 0, 0.48]}>
                <SeatedPerson seed={Math.round(x * 5 + z * 3) + ci * 2 + si} />
              </group>
            ) : null}
          </group>
        )),
      )}
    </group>
  );
}

/** A sofa corner: a sofa against the back, a coffee table, an armchair and a plant, on a rug. */
function Lounge({ x, z, palette }: { x: number; z: number; palette: Palette }) {
  const sofa = <meshStandardMaterial color={palette.sofa} roughness={0.9} />;
  return (
    <group position={[x, 0, z]}>
      <mesh position={[0, 0.006, 0.1]} receiveShadow>
        <boxGeometry args={[EXTRA.width - 0.5, 0.012, EXTRA.depth - 0.7]} />
        <meshStandardMaterial color={palette.rug} roughness={1} />
      </mesh>
      {/* Sofa, facing the viewer */}
      <group position={[0, 0, -0.75]}>
        <RBox size={[1.9, 0.22, 0.8]} position={[0, 0.25, 0]} radius={0.06}>
          {sofa}
        </RBox>
        <RBox size={[1.9, 0.5, 0.2]} position={[0, 0.5, -0.3]} radius={0.07}>
          {sofa}
        </RBox>
        {[-0.95, 0.95].map((ax) => (
          <RBox
            key={ax}
            size={[0.18, 0.42, 0.8]}
            position={[ax, 0.36, 0]}
            radius={0.06}
          >
            {sofa}
          </RBox>
        ))}
        {[-0.45, 0.45].map((cx) => (
          <RBox
            key={cx}
            size={[0.85, 0.1, 0.6]}
            position={[cx, 0.41, 0.06]}
            radius={0.05}
          >
            <meshStandardMaterial color={palette.sofa} roughness={0.95} />
          </RBox>
        ))}
      </group>
      {/* Coffee table */}
      <RBox size={[0.9, 0.06, 0.5]} position={[0, 0.4, 0.25]} radius={0.03}>
        <meshStandardMaterial color={palette.desk} roughness={0.6} />
      </RBox>
      {[-0.38, 0.38].map((lx) => (
        <mesh key={lx} position={[lx, 0.19, 0.25]} castShadow>
          <boxGeometry args={[0.05, 0.38, 0.42]} />
          <meshStandardMaterial color={palette.deskSide} />
        </mesh>
      ))}
      <mesh position={[0.2, 0.46, 0.22]} castShadow>
        <cylinderGeometry args={[0.05, 0.04, 0.1, 14]} />
        <meshStandardMaterial color="#ffffff" />
      </mesh>
      {/* Armchair beside the table */}
      <group position={[1.15, 0, 0.45]} rotation-y={-Math.PI / 2}>
        <RBox size={[0.75, 0.22, 0.7]} position={[0, 0.25, 0]} radius={0.06}>
          {sofa}
        </RBox>
        <RBox
          size={[0.75, 0.45, 0.18]}
          position={[0, 0.48, -0.26]}
          radius={0.06}
        >
          {sofa}
        </RBox>
      </group>
      <Plant x={-1.25} z={-0.75} palette={palette} seed={2} />
    </group>
  );
}

/** A water cooler with a blue bottle. */
function WaterCooler({
  x,
  z,
  palette,
}: {
  x: number;
  z: number;
  palette: Palette;
}) {
  return (
    <group position={[x, 0, z]}>
      <RBox size={[0.34, 0.95, 0.34]} position={[0, 0.475, 0]} radius={0.04}>
        <meshStandardMaterial color={palette.device} roughness={0.5} />
      </RBox>
      <mesh position={[0, 1.13, 0]} castShadow>
        <cylinderGeometry args={[0.13, 0.13, 0.36, 20]} />
        <meshStandardMaterial
          color="#5bb6ea"
          transparent
          opacity={0.75}
          roughness={0.1}
        />
      </mesh>
    </group>
  );
}

function Plant({
  x,
  z,
  palette,
  seed,
}: {
  x: number;
  z: number;
  palette: Palette;
  seed: number;
}) {
  const leaves = palette.leaves;
  return (
    <group position={[x, 0, z]}>
      <mesh position={[0, 0.2, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.2, 0.15, 0.4, 20]} />
        <meshStandardMaterial color={palette.pot} roughness={0.8} />
      </mesh>
      {[
        [0, 0.62, 0, 0.3],
        [0.13, 0.78, 0.05, 0.22],
        [-0.12, 0.8, -0.04, 0.2],
        [0.02, 0.95, -0.08, 0.17],
      ].map(([lx, ly, lz, r], i) => (
        <mesh key={i} position={[lx!, ly!, lz!]} castShadow>
          <icosahedronGeometry args={[r!, 1]} />
          <meshStandardMaterial
            color={leaves[(i + seed) % leaves.length]}
            roughness={0.9}
            flatShading
          />
        </mesh>
      ))}
    </group>
  );
}

function Room({
  room,
  wallColor,
  palette,
  viewSide,
  onDoubleClick,
}: {
  room: OfficeLayout["rooms"][number];
  wallColor: string;
  palette: Palette;
  viewSide: ViewSide;
  onDoubleClick: () => void;
}) {
  const { x, z, width, depth } = room;
  const t = 0.1;
  const door = Math.min(1.2, width / 3);
  const half = (width - door) / 2;
  const seed = room.key.length + Math.round(x + z);
  const floor = useFloor(FLOOR_OF[room.theme], width, depth, palette);
  const homely = [
    "office",
    "meeting",
    "executive",
    "library",
    "reception",
  ].includes(room.theme);

  // Walls on the far side of the room from the camera are painted; those facing it are glass.
  const walls: {
    far: boolean;
    along: "x" | "z";
    at: number;
    from: number;
    length: number;
  }[] = [
    { far: viewSide.sz > 0, along: "x", at: z, from: x, length: width }, // back
    { far: viewSide.sx > 0, along: "z", at: x, from: z, length: depth }, // left
    { far: viewSide.sx < 0, along: "z", at: x + width, from: z, length: depth }, // right
    // front, with the door in the middle
    { far: viewSide.sz < 0, along: "x", at: z + depth, from: x, length: half },
    {
      far: viewSide.sz < 0,
      along: "x",
      at: z + depth,
      from: x + width - half,
      length: half,
    },
  ];
  const frontFar = viewSide.sz < 0;

  return (
    <group>
      <mesh
        position={[x + width / 2, 0.02, z + depth / 2]}
        receiveShadow
        onDoubleClick={(e: ThreeEvent<MouseEvent>) => {
          e.stopPropagation();
          onDoubleClick();
        }}
      >
        <boxGeometry args={[width, 0.04, depth]} />
        <meshStandardMaterial map={floor} roughness={0.75} />
      </mesh>

      {walls.map((w, i) => {
        const centre: [number, number, number] =
          w.along === "x"
            ? [w.from + w.length / 2, 0, w.at]
            : [w.at, 0, w.from + w.length / 2];
        if (!w.far)
          return (
            <GlassWall
              key={i}
              position={centre}
              length={w.length}
              along={w.along}
              palette={palette}
            />
          );
        const size: [number, number, number] =
          w.along === "x"
            ? [w.length + (i === 0 ? t : 0), WALL, t]
            : [t, WALL, w.length];
        return (
          <SolidWall
            key={i}
            position={centre}
            size={size}
            color={wallColor}
            palette={palette}
          />
        );
      })}
      {/* Over the door: a lintel on a painted wall, the frame's top rail on glass. */}
      <mesh
        position={[
          x + width / 2,
          frontFar ? 1.55 + (WALL - 1.55) / 2 : WALL - 0.03,
          z + depth,
        ]}
      >
        <boxGeometry
          args={[door, frontFar ? WALL - 1.55 : 0.06, frontFar ? t : 0.06]}
        />
        <meshStandardMaterial color={frontFar ? wallColor : palette.frame} />
      </mesh>

      {homely ? (
        <>
          <Plant x={x + 0.42} z={z + 0.42} palette={palette} seed={seed} />
          <Plant
            x={x + width - 0.42}
            z={z + depth - 0.42}
            palette={palette}
            seed={seed + 1}
          />
          <WaterCooler x={x + width - 0.35} z={z + 0.4} palette={palette} />
          <FilingCabinet x={x + 0.32} z={z + depth / 2} palette={palette} />
        </>
      ) : null}
      {room.theme === "lab" ? (
        <Plant
          x={x + width - 0.42}
          z={z + depth - 0.42}
          palette={palette}
          seed={seed}
        />
      ) : null}
      {room.theme === "workshop" ? <SafetyStripes room={room} /> : null}
      {room.theme === "system" ? (
        <>
          <CoolingUnit x={x + width - 0.55} z={z + 0.45} palette={palette} />
          <Extinguisher x={x + width - 0.25} z={z + depth - 0.35} />
        </>
      ) : null}
      {room.theme === "storage" || room.theme === "workshop" ? (
        <Extinguisher x={x + width - 0.25} z={z + depth - 0.35} />
      ) : null}
      {viewSide.sz > 0 && width >= 5 ? (
        room.theme === "meeting" ? (
          <Screen x={x + width / 2} z={z + t / 2} />
        ) : homely ? (
          <WallDecor
            x={x + width - 0.9}
            z={z + t / 2}
            palette={palette}
            seed={seed}
          />
        ) : room.theme === "workshop" || room.theme === "storage" ? (
          <WarningSign x={x + width - 1.0} z={z + t / 2} />
        ) : null
      ) : null}
      <FloorLabel
        text={room.name}
        x={x + 0.2}
        z={z + depth + 0.4}
        color={palette.label}
        background={palette.labelBackground}
        maxLength={half - 0.4}
      />
    </group>
  );
}

/** A metal shelf unit in a system room, for computers and spare devices kept there. */
function Shelf({ x, z, palette }: { x: number; z: number; palette: Palette }) {
  const top = SHELF.levels[SHELF.levels.length - 1]! + 0.45;
  const posts: [number, number][] = [
    [-SHELF.width / 2, -SHELF.depth / 2],
    [SHELF.width / 2, -SHELF.depth / 2],
    [-SHELF.width / 2, SHELF.depth / 2],
    [SHELF.width / 2, SHELF.depth / 2],
  ];
  return (
    <group position={[x, 0, z]}>
      {posts.map(([px, pz], i) => (
        <mesh key={i} position={[px, top / 2, pz]} castShadow>
          <boxGeometry args={[0.04, top, 0.04]} />
          <meshStandardMaterial
            color={palette.rack}
            metalness={0.3}
            roughness={0.5}
          />
        </mesh>
      ))}
      {[0.06, ...SHELF.levels.map((l) => l - 0.015)].map((y, i) => (
        <RBox
          key={i}
          size={[SHELF.width + 0.04, 0.03, SHELF.depth + 0.04]}
          position={[0, y, 0]}
          radius={0.01}
        >
          <meshStandardMaterial
            color={palette.metal}
            metalness={0.2}
            roughness={0.6}
          />
        </RBox>
      ))}
    </group>
  );
}

/**
 * A wooden desk: a drawer unit on the left (the computer case stands on the floor
 * on the right), a side panel on the right, and an office chair in front.
 */
function Desk({
  x,
  z,
  facing,
  palette,
  seed,
  items,
  occupied,
}: {
  x: number;
  z: number;
  facing: 1 | -1;
  palette: Palette;
  seed: number;
  /** The types of the devices on this desk, so the small things keep clear of them. */
  items: Set<string>;
  occupied: boolean;
}) {
  const under = DESK.height - 0.05;
  const chairZ = DESK.depth / 2 + 0.38;
  return (
    <group position={[x, 0, z]} rotation-y={facing === 1 ? 0 : Math.PI}>
      {/* A low fabric panel along the back, between facing desks. */}
      <RBox
        size={[DESK.width - 0.04, 0.32, 0.03]}
        position={[0, DESK.height + 0.16, -DESK.depth / 2 + 0.015]}
        radius={0.012}
      >
        <meshStandardMaterial color={palette.panel} roughness={0.95} />
      </RBox>
      <RBox
        size={[DESK.width, 0.05, DESK.depth]}
        position={[0, DESK.height - 0.025, 0]}
        radius={0.02}
      >
        <meshStandardMaterial color={palette.desk} roughness={0.65} />
      </RBox>
      <RBox
        size={[0.42, under, DESK.depth - 0.08]}
        position={[-0.45, under / 2, 0]}
        radius={0.015}
      >
        <meshStandardMaterial color={palette.deskSide} roughness={0.7} />
      </RBox>
      {[0.18, 0.4, 0.6].map((y) => (
        <mesh key={y} position={[-0.45, y, (DESK.depth - 0.08) / 2 + 0.004]}>
          <boxGeometry args={[0.12, 0.02, 0.01]} />
          <meshStandardMaterial color={palette.frame} />
        </mesh>
      ))}
      <RBox
        size={[0.04, under, DESK.depth - 0.06]}
        position={[DESK.width / 2 - 0.04, under / 2, 0]}
        radius={0.01}
      >
        <meshStandardMaterial color={palette.deskSide} roughness={0.7} />
      </RBox>
      <DeskThings items={items} seed={seed} />
      {occupied ? (
        <>
          <Chair z={chairZ} palette={palette} />
          <group position={[0, 0, chairZ]}>
            <SeatedPerson seed={seed} />
          </group>
        </>
      ) : (
        // An empty chair is pushed back and turned, as people leave it.
        <group position={[0.15, 0, 0.12]} rotation-y={0.45}>
          <Chair z={chairZ} palette={palette} />
        </group>
      )}
    </group>
  );
}

const MUGS = ["#ffffff", "#ef6f53", "#3b82f6", "#f2c230", "#2f2f33", "#4f9a73"];

/**
 * The small things on a desk: a keyboard and mouse in front of the monitors, a mug,
 * a pile of papers, a succulent. Each desk gets its own mix; none is a device.
 */
function DeskThings({ items, seed }: { items: Set<string>; seed: number }) {
  const top = DESK.height;
  const laptop = items.has("laptop");
  const screen = items.has("monitor");
  return (
    <group>
      {screen && !laptop ? (
        <>
          <RBox size={[0.42, 0.02, 0.14]} position={[-0.16, top + 0.01, 0.17]} radius={0.008}>
            <meshStandardMaterial color="#2f3440" roughness={0.6} />
          </RBox>
          <RBox size={[0.06, 0.025, 0.1]} position={[0.2, top + 0.012, 0.18]} radius={0.012}>
            <meshStandardMaterial color="#2f3440" roughness={0.5} />
          </RBox>
        </>
      ) : null}
      {seed % 5 !== 0 ? (
        <group position={[0.63, top, 0.26]}>
          <mesh position={[0, 0.05, 0]} castShadow>
            <cylinderGeometry args={[0.04, 0.035, 0.1, 14]} />
            <meshStandardMaterial color={pick(MUGS, seed, 1)} roughness={0.4} />
          </mesh>
          <mesh position={[0.045, 0.05, 0]} rotation-z={Math.PI / 2}>
            <torusGeometry args={[0.022, 0.007, 6, 12]} />
            <meshStandardMaterial color={pick(MUGS, seed, 1)} roughness={0.4} />
          </mesh>
        </group>
      ) : null}
      {!laptop && seed % 3 !== 1 ? (
        <group position={[-0.56, top, 0.2]} rotation-y={((seed % 7) - 3) * 0.08}>
          {[0, 1, 2].slice(0, 1 + (seed % 3)).map((i) => (
            <mesh key={i} position={[i * 0.01, 0.004 + i * 0.006, -i * 0.01]} rotation-y={i * 0.12}>
              <boxGeometry args={[0.21, 0.005, 0.29]} />
              <meshStandardMaterial color={i === 2 ? "#fde68a" : "#fbfbf8"} roughness={0.9} />
            </mesh>
          ))}
        </group>
      ) : null}
      {!items.has("computer") && seed % 4 !== 2 ? (
        <group position={[0.56, top, -0.2]}>
          <mesh position={[0, 0.045, 0]} castShadow>
            <cylinderGeometry args={[0.06, 0.05, 0.09, 14]} />
            <meshStandardMaterial color="#e7dccb" roughness={0.8} />
          </mesh>
          {[0, 1, 2, 3, 4].map((i) => (
            <mesh
              key={i}
              position={[Math.cos(i * 1.26) * 0.03, 0.12, Math.sin(i * 1.26) * 0.03]}
              rotation={[Math.sin(i * 1.26) * 0.5, 0, -Math.cos(i * 1.26) * 0.5]}
              castShadow
            >
              <coneGeometry args={[0.022, 0.1, 6]} />
              <meshStandardMaterial color="#5fb87a" roughness={0.8} flatShading />
            </mesh>
          ))}
        </group>
      ) : null}
    </group>
  );
}

function Chair({ z, palette }: { z: number; palette: Palette }) {
  return (
    <group position={[0, 0, z]}>
      <RBox size={[0.46, 0.09, 0.44]} position={[0, 0.47, 0]} radius={0.045}>
        <meshStandardMaterial color={palette.chair} roughness={0.6} />
      </RBox>
      <RBox
        size={[0.44, 0.5, 0.08]}
        position={[0, 0.78, 0.21]}
        rotation={[0.12, 0, 0]}
        radius={0.04}
      >
        <meshStandardMaterial color={palette.chair} roughness={0.6} />
      </RBox>
      <mesh position={[0, 0.25, 0]} castShadow>
        <cylinderGeometry args={[0.03, 0.03, 0.42, 10]} />
        <meshStandardMaterial color={palette.chairBase} />
      </mesh>
      {/* Five-legged base */}
      {[0, 1, 2, 3, 4].map((i) => (
        <group key={i} rotation-y={(i * 2 * Math.PI) / 5}>
          <mesh position={[0, 0.04, 0.12]} castShadow>
            <boxGeometry args={[0.05, 0.035, 0.25]} />
            <meshStandardMaterial color={palette.chairBase} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

/** An open-fronted cabinet; the devices in it are drawn by Device. */
function Rack({
  x,
  z,
  wall,
  palette,
}: {
  x: number;
  z: number;
  wall: boolean;
  palette: Palette;
}) {
  // A wall cabinet is the same shape, smaller, hung at WALL_CABINET.mount.
  const width = wall ? WALL_CABINET.width : RACK.width;
  const depth = wall ? WALL_CABINET.depth : RACK.depth;
  const height = wall
    ? WALL_CABINET.base + WALL_CABINET.units * RACK.unitHeight + 0.08
    : RACK.base + RACK.units * RACK.unitHeight + 0.15;
  const floor = wall ? WALL_CABINET.base : 0.1;
  const material = (
    <meshStandardMaterial
      color={palette.rack}
      metalness={0.25}
      roughness={0.55}
    />
  );
  return (
    <group position={[x, wall ? WALL_CABINET.mount : 0, z]}>
      <RBox
        size={[width, height, 0.05]}
        position={[0, height / 2, -depth / 2]}
        radius={0.02}
      >
        {material}
      </RBox>
      <RBox
        size={[0.05, height, depth]}
        position={[-width / 2, height / 2, 0]}
        radius={0.02}
      >
        {material}
      </RBox>
      <RBox
        size={[0.05, height, depth]}
        position={[width / 2, height / 2, 0]}
        radius={0.02}
      >
        {material}
      </RBox>
      <RBox
        size={[width + 0.02, 0.06, depth + 0.02]}
        position={[0, height, 0]}
        radius={0.025}
      >
        {material}
      </RBox>
      <RBox
        size={[width, floor, depth]}
        position={[0, floor / 2, 0]}
        radius={0.02}
      >
        <meshStandardMaterial color={palette.rackInside} />
      </RBox>
    </group>
  );
}

function Device({
  device,
  at,
  palette,
  lit,
  emphasised,
  selected,
  active,
  onHover,
  onSelect,
}: {
  device: MapDevice;
  at: Placement;
  palette: Palette;
  lit: boolean;
  emphasised: boolean;
  selected: boolean;
  /** The one device whose name tag is shown: the one pointed at, else the selected one. */
  active: boolean;
  onHover: (id: number | null) => void;
  onSelect: (id: number | null) => void;
}) {
  const inUse = device.status === "in_use";
  const status =
    device.status === "in_repair"
      ? palette.repair
      : inUse
        ? palette.ok
        : palette.idle;
  const body = inUse ? palette.device : palette.idle;
  const glow = selected || emphasised ? palette.accent : "#000000";
  const glowLevel = selected ? 0.5 : emphasised ? 0.3 : 0;
  const mat = (color: string, light?: { emissive: string; level: number }) => (
    <meshStandardMaterial
      color={color}
      roughness={0.55}
      emissive={light?.emissive ?? glow}
      emissiveIntensity={light?.level ?? glowLevel}
      transparent={!lit}
      opacity={lit ? 1 : 0.25}
    />
  );
  const led = (position: [number, number, number]) => (
    <mesh position={position}>
      <sphereGeometry args={[0.022, 10, 10]} />
      <meshBasicMaterial
        color={status}
        transparent={!lit}
        opacity={lit ? 1 : 0.25}
      />
    </mesh>
  );
  // A screen in use shows someone's work; one not in use is dark.
  const work = inUse ? screenTexture(device.id) : null;
  const screenMat = work ? (
    <meshStandardMaterial
      map={work}
      emissive="#ffffff"
      emissiveMap={work}
      emissiveIntensity={0.65}
      roughness={0.35}
      transparent={!lit}
      opacity={lit ? 1 : 0.25}
    />
  ) : (
    mat(inUse ? palette.screen : "#1f2430")
  );

  let shape: ReactNode;
  let tagHeight = 0.9;
  if (at.slot === "rack" || at.slot === "cabinet") {
    const box =
      at.slot === "rack"
        ? { width: RACK.width - 0.1, depth: RACK.depth - 0.12 }
        : { width: WALL_CABINET.width - 0.1, depth: WALL_CABINET.depth - 0.1 };
    shape = (
      <>
        <RBox
          size={[box.width, 0.15, box.depth]}
          position={[0, 0.085, 0]}
          radius={0.02}
        >
          {mat(device.type === "server" ? palette.device : palette.deviceDark)}
        </RBox>
        {led([box.width / 2 - 0.06, 0.09, box.depth / 2 + 0.01])}
        {device.type === "network"
          ? [-0.2, -0.13, -0.06, 0.01, 0.08].map((px) => (
              <mesh
                key={px}
                position={[px * (box.width / 0.6), 0.09, box.depth / 2 + 0.005]}
              >
                <boxGeometry args={[0.045, 0.035, 0.01]} />
                <meshBasicMaterial
                  color={palette.screen}
                  transparent={!lit}
                  opacity={lit ? 1 : 0.25}
                />
              </mesh>
            ))
          : null}
      </>
    );
    tagHeight = 0.45;
  } else if (device.type === "monitor") {
    // The width comes from the layout, so monitors sharing a desk never overlap.
    const w = at.width ?? 0.56;
    shape = (
      <>
        <RBox
          size={[0.22, 0.025, 0.16]}
          position={[0, 0.012, 0]}
          radius={0.012}
        >
          {mat(palette.deviceDark)}
        </RBox>
        <RBox
          size={[0.05, 0.24, 0.04]}
          position={[0, 0.13, -0.03]}
          radius={0.015}
        >
          {mat(palette.deviceDark)}
        </RBox>
        <RBox
          size={[w, w * 0.6, 0.035]}
          position={[0, 0.2 + w * 0.3, 0]}
          radius={0.03}
        >
          {mat(palette.deviceDark)}
        </RBox>
        <RBox
          size={[w - 0.05, w * 0.6 - 0.05, 0.01]}
          position={[0, 0.2 + w * 0.3, 0.019]}
          radius={0.004}
          castShadow={false}
        >
          {screenMat}
        </RBox>
      </>
    );
    tagHeight = 0.35 + w * 0.6;
  } else if (device.type === "computer") {
    shape = (
      <>
        <RBox size={[0.2, 0.4, 0.38]} position={[0, 0.2, 0]} radius={0.035}>
          {mat(body)}
        </RBox>
        {led([0, 0.33, 0.195])}
      </>
    );
    tagHeight = 0.6;
  } else if (device.type === "laptop") {
    shape = (
      <>
        <RBox
          size={[0.36, 0.025, 0.25]}
          position={[0, 0.012, 0]}
          radius={0.012}
        >
          {mat(body)}
        </RBox>
        <group position={[0, 0.02, -0.12]} rotation={[-0.3, 0, 0]}>
          <RBox
            size={[0.36, 0.24, 0.018]}
            position={[0, 0.12, 0]}
            radius={0.012}
          >
            {mat(body)}
          </RBox>
          <RBox
            size={[0.32, 0.2, 0.006]}
            position={[0, 0.12, 0.011]}
            radius={0.003}
            castShadow={false}
          >
            {screenMat}
          </RBox>
        </group>
      </>
    );
    tagHeight = 0.55;
  } else if (device.type === "phone") {
    shape = (
      <RBox
        size={[0.19, 0.07, 0.16]}
        position={[0, 0.04, 0]}
        rotation={[-0.2, 0, 0]}
        radius={0.025}
      >
        {mat(palette.deviceDark)}
      </RBox>
    );
    tagHeight = 0.42;
  } else if (device.type === "printer") {
    shape = (
      <>
        <RBox size={[0.72, 0.56, 0.56]} position={[0, 0.28, 0]} radius={0.04}>
          {mat(palette.metal)}
        </RBox>
        <RBox size={[0.62, 0.36, 0.5]} position={[0, 0.74, 0]} radius={0.06}>
          {mat(body)}
        </RBox>
        <RBox
          size={[0.46, 0.03, 0.3]}
          position={[0, 0.93, 0.06]}
          radius={0.012}
        >
          {mat(palette.deviceDark)}
        </RBox>
        {led([0.22, 0.86, 0.255])}
      </>
    );
    tagHeight = 1.4;
  } else {
    shape = (
      <RBox size={[0.46, 0.5, 0.46]} position={[0, 0.25, 0]} radius={0.08}>
        {mat(palette.other)}
      </RBox>
    );
    tagHeight = 0.9;
  }

  return (
    <group
      position={[at.x, at.y, at.z]}
      rotation-y={at.facing === -1 ? Math.PI : 0}
      onPointerOver={(e) => {
        e.stopPropagation();
        document.body.style.cursor = "pointer";
        onHover(device.id);
      }}
      onPointerOut={() => {
        document.body.style.cursor = "";
        onHover(null);
      }}
      onClick={(e) => {
        e.stopPropagation();
        onSelect(device.id);
      }}
    >
      {shape}
      {active ? (
        <Tag
          text={
            device.ipAddress
              ? `${device.name} · ${device.ipAddress}`
              : device.name
          }
          position={[0, tagHeight, 0]}
          background={selected ? palette.accent : "rgba(30,34,44,0.88)"}
        />
      ) : null}
    </group>
  );
}

/**
 * Cables are thin green lines on the floor with green light flowing along them, from
 * the cabinet towards the rooms: one line per pair of rooms, from the device that
 * leaves the room (a room's own switch, say), out through the door and along the
 * corridors. Lines sharing a corridor lie on top of one another, so the corridor
 * shows one line, not a bundle. Cables inside a room are not drawn. The device in
 * focus lights its own chain in blue, and the rest fades.
 */
function Cables({
  layout,
  devices,
  uplink,
  highlighted,
  palette,
  animate,
}: {
  layout: OfficeLayout;
  devices: MapDevice[];
  uplink: (d: MapDevice) => number | null;
  highlighted: Set<number> | null;
  palette: Palette;
  animate: boolean;
}) {
  const trunks = useMemo(() => {
    const byPair = new Map<string, { from: Placement; to: Placement }>();
    for (const d of devices) {
      const parent = uplink(d);
      if (parent == null) continue;
      const a = layout.placements.get(d.id);
      const b = layout.placements.get(parent);
      if (!a || !b || a.roomKey === b.roomKey) continue;
      const key = `${a.roomKey}>${b.roomKey}`;
      if (!byPair.has(key)) byPair.set(key, { from: a, to: b });
    }
    return [...byPair.entries()].map(([key, t]) => ({ key, ...t }));
  }, [devices, uplink, layout]);

  const lit = useMemo(() => {
    if (!highlighted) return [];
    return devices.flatMap((d) => {
      const parent = uplink(d);
      if (parent == null || !highlighted.has(d.id) || !highlighted.has(parent))
        return [];
      const a = layout.placements.get(d.id);
      const b = layout.placements.get(parent);
      return a && b ? [{ id: d.id, from: a, to: b }] : [];
    });
  }, [devices, uplink, layout, highlighted]);

  return (
    <>
      {trunks.map((t, i) => (
        <Conduit
          key={t.key}
          route={floorRoute(layout, t.from, t.to)}
          start={t.from}
          end={t.to}
          phase={i * 0.37}
          radius={0.032}
          color={palette.cable}
          opacity={highlighted ? 0.15 : 0.85}
          pulse={palette.flow}
          pulses={animate && !highlighted ? 3 : 0}
        />
      ))}
      {lit.map((c, i) => (
        <Conduit
          key={`lit-${c.id}`}
          route={floorRoute(layout, c.from, c.to)}
          start={c.from}
          end={c.to}
          phase={i * 0.37}
          radius={0.035}
          color={palette.accent}
          opacity={1}
          pulse={palette.accent}
          pulses={animate ? 2 : 0}
        />
      ))}
    </>
  );
}

/** One cable: up from the device, along the floor route, up into the other device; lights run along it. */
function Conduit({
  route,
  start,
  end,
  phase,
  radius,
  color,
  opacity,
  pulse,
  pulses,
}: {
  route: [number, number][];
  start: Placement;
  end: Placement;
  /** Offsets this cable's lights, so cables sharing a corridor do not flash in step. */
  phase: number;
  radius: number;
  color: string;
  opacity: number;
  pulse: string;
  pulses: number;
}) {
  const { curve, geometry } = useMemo(() => {
    const floor = 0.05 + radius;
    const height = (p: Placement) =>
      p.slot === "desk" || p.slot === "shelf"
        ? p.y + 0.04
        : p.slot === "rack" || p.slot === "cabinet"
          ? p.y + 0.09
          : 0.3;
    const points = route.map(([x, z]) => new THREE.Vector3(x, floor, z));
    points.unshift(
      new THREE.Vector3(route[0]![0], height(start), route[0]![1]),
    );
    points.push(
      new THREE.Vector3(
        route[route.length - 1]![0],
        height(end),
        route[route.length - 1]![1],
      ),
    );
    const path = new THREE.CurvePath<THREE.Vector3>();
    for (let i = 1; i < points.length; i++) {
      if (points[i]!.distanceTo(points[i - 1]!) > 0.001)
        path.add(new THREE.LineCurve3(points[i - 1]!, points[i]!));
    }
    const segments = Math.max(16, Math.ceil(path.getLength() * 6));
    return {
      curve: path,
      geometry: new THREE.TubeGeometry(
        path as unknown as THREE.Curve<THREE.Vector3>,
        segments,
        radius,
        6,
        false,
      ),
    };
  }, [route, start, end, radius]);
  useEffect(() => () => geometry.dispose(), [geometry]);

  const lights = useRef<(THREE.Mesh | null)[]>([]);
  const length = useMemo(() => curve.getLength(), [curve]);
  useFrame(({ clock }) => {
    lights.current.forEach((mesh, i) => {
      if (!mesh) return;
      // About 2.5 m a second, evenly spaced; data flows from the cabinet towards the device.
      const t =
        ((clock.elapsedTime * 2.5) / length + i / Math.max(1, pulses) + phase) %
        1;
      mesh.position.copy(curve.getPointAt(1 - t));
    });
  });

  return (
    <group>
      <mesh geometry={geometry}>
        <meshBasicMaterial
          color={color}
          transparent
          opacity={opacity}
          depthWrite={false}
          toneMapped={false}
        />
      </mesh>
      {Array.from({ length: pulses }, (_, i) => (
        <mesh
          key={i}
          ref={(m) => {
            lights.current[i] = m;
          }}
        >
          <sphereGeometry args={[Math.max(0.08, radius * 2.6), 12, 12]} />
          <meshBasicMaterial color={pulse} toneMapped={false} />
          {/* A soft glow around each light. */}
          <mesh>
            <sphereGeometry args={[Math.max(0.16, radius * 5), 12, 12]} />
            <meshBasicMaterial
              color={pulse}
              transparent
              opacity={0.25}
              depthWrite={false}
              toneMapped={false}
            />
          </mesh>
        </mesh>
      ))}
    </group>
  );
}

const FLOOR_OF: Record<RoomTheme, Floor> = {
  system: "tile",
  office: "wood",
  meeting: "carpet",
  storage: "concrete",
  lab: "epoxy",
  workshop: "concrete",
  executive: "darkwood",
  library: "wood",
  reception: "stone",
};

/** Offices take the pastel colours in turn; other kinds of room have a colour of their own. */
function wallOf(room: RoomBox, index: number, palette: Palette): string {
  if (room.theme === "system") return palette.technicalWall;
  if (room.theme === "office")
    return palette.roomWalls[index % palette.roomWalls.length]!;
  return palette.themeWalls[room.theme] ?? palette.wall;
}

/** The furniture beside a room's desks, chosen by the kind of room. */
function Furniture({
  kind,
  x,
  z,
  palette,
}: {
  kind: FurnitureKind;
  x: number;
  z: number;
  palette: Palette;
}) {
  switch (kind) {
    case "meeting":
      return <MeetingTable x={x} z={z} palette={palette} />;
    case "lounge":
      return <Lounge x={x} z={z} palette={palette} />;
    case "shelving":
      return <Shelving x={x} z={z} palette={palette} />;
    case "bench":
      return <LabBench x={x} z={z} palette={palette} />;
    case "workbench":
      return <Workbench x={x} z={z} palette={palette} />;
    case "counter":
      return (
        <group>
          <ReceptionDesk x={x} z={z + 0.4} palette={palette} />
          <Plant x={x + 1.35} z={z - 0.9} palette={palette} seed={3} />
        </group>
      );
    case "bookcases":
      return <Bookcases x={x} z={z} palette={palette} />;
  }
}

/** Cardboard boxes in slightly different sizes and shades, the same on every visit. */
function boxesFor(seed: number, count: number) {
  return Array.from({ length: count }, (_, i) => {
    const n = (seed * 31 + i * 17) % 23;
    return {
      w: 0.5 + (n % 4) * 0.06,
      h: 0.28 + (n % 3) * 0.06,
      shade: (n % 5) * 0.025 - 0.05,
    };
  });
}

/** Two pallet racks with blue uprights, orange beams and boxes on every level. */
function Shelving({
  x,
  z,
  palette,
}: {
  x: number;
  z: number;
  palette: Palette;
}) {
  const length = 2.8;
  const deep = 0.8;
  const levels = [0.12, 0.62, 1.12];
  const shade = (amount: number) =>
    `#${new THREE.Color(palette.box).offsetHSL(0, 0, amount).getHexString()}`;
  return (
    <group position={[x, 0, z]}>
      {[-0.75, 0.55].map((rz, r) => (
        <group key={rz} position={[0, 0, rz]}>
          {[-length / 2, 0, length / 2].flatMap((ux) =>
            [-deep / 2, deep / 2].map((uz) => (
              <mesh key={`${ux}${uz}`} position={[ux, 0.8, uz]} castShadow>
                <boxGeometry args={[0.06, 1.6, 0.06]} />
                <meshStandardMaterial
                  color={palette.steel}
                  metalness={0.3}
                  roughness={0.5}
                />
              </mesh>
            )),
          )}
          {[...levels, 1.58].flatMap((y) =>
            [-deep / 2, deep / 2].map((uz) => (
              <mesh key={`${y}${uz}`} position={[0, y, uz]} castShadow>
                <boxGeometry args={[length, 0.07, 0.05]} />
                <meshStandardMaterial color={palette.beam} roughness={0.5} />
              </mesh>
            )),
          )}
          {levels.map((y, li) => (
            <group key={y}>
              <mesh position={[0, y + 0.04, 0]} receiveShadow>
                <boxGeometry args={[length, 0.02, deep]} />
                <meshStandardMaterial color="#9c7a52" roughness={0.9} />
              </mesh>
              {boxesFor(r * 7 + li, 4).map((b, bi) => (
                <RBox
                  key={bi}
                  size={[b.w, b.h, 0.55]}
                  position={[-1.05 + bi * 0.7, y + 0.05 + b.h / 2, 0]}
                  radius={0.015}
                >
                  <meshStandardMaterial
                    color={shade(b.shade)}
                    roughness={0.9}
                  />
                </RBox>
              ))}
            </group>
          ))}
        </group>
      ))}
    </group>
  );
}

/** A lab bench: white cupboards, a dark worktop with a sink, a microscope and flasks, two stools. */
function LabBench({
  x,
  z,
  palette,
}: {
  x: number;
  z: number;
  palette: Palette;
}) {
  return (
    <group position={[x, 0, z]}>
      <group position={[0, 0, -0.7]}>
        <RBox size={[2.7, 0.85, 0.72]} position={[0, 0.425, 0]} radius={0.02}>
          <meshStandardMaterial color={palette.counter} roughness={0.5} />
        </RBox>
        {[-1.0, -0.35, 0.3, 0.95].map((dx) => (
          <mesh key={dx} position={[dx, 0.62, 0.365]}>
            <boxGeometry args={[0.3, 0.02, 0.01]} />
            <meshStandardMaterial color={palette.frame} />
          </mesh>
        ))}
        <RBox size={[2.76, 0.05, 0.78]} position={[0, 0.875, 0]} radius={0.015}>
          <meshStandardMaterial color="#4a5361" roughness={0.4} />
        </RBox>
        {/* Sink and tap */}
        <mesh position={[0.9, 0.9, 0.05]}>
          <boxGeometry args={[0.45, 0.02, 0.35]} />
          <meshStandardMaterial
            color="#9aa3ad"
            metalness={0.6}
            roughness={0.3}
          />
        </mesh>
        <mesh position={[0.9, 1.02, -0.18]}>
          <cylinderGeometry args={[0.015, 0.015, 0.24, 8]} />
          <meshStandardMaterial
            color="#c0c6cc"
            metalness={0.7}
            roughness={0.2}
          />
        </mesh>
        {/* Microscope */}
        <group position={[-0.9, 0.9, 0]}>
          <RBox
            size={[0.22, 0.05, 0.28]}
            position={[0, 0.025, 0]}
            radius={0.015}
          >
            <meshStandardMaterial color={palette.counter} />
          </RBox>
          <mesh position={[0, 0.2, -0.08]} rotation-x={0.35}>
            <boxGeometry args={[0.06, 0.32, 0.06]} />
            <meshStandardMaterial color={palette.counter} />
          </mesh>
          <mesh position={[0, 0.3, 0]} rotation-x={-0.5}>
            <cylinderGeometry args={[0.03, 0.03, 0.2, 12]} />
            <meshStandardMaterial color={palette.frame} />
          </mesh>
        </group>
        {/* Flasks */}
        {[-0.3, -0.12, 0.06].map((dx, i) => (
          <mesh key={dx} position={[dx, 0.98, 0.05]} castShadow>
            <cylinderGeometry args={[0.03, 0.07, 0.16 + i * 0.03, 16]} />
            <meshStandardMaterial
              color={["#7cc4f0", "#9be3b4", "#f5b4c8"][i]}
              transparent
              opacity={0.8}
              roughness={0.1}
            />
          </mesh>
        ))}
        {/* Shelf above the worktop */}
        <RBox size={[2.6, 0.04, 0.3]} position={[0, 1.45, -0.2]} radius={0.01}>
          <meshStandardMaterial color={palette.counter} />
        </RBox>
        {[-1.25, 1.25].map((dx) => (
          <mesh key={dx} position={[dx, 1.18, -0.2]}>
            <boxGeometry args={[0.03, 0.55, 0.03]} />
            <meshStandardMaterial color={palette.frame} />
          </mesh>
        ))}
      </group>
      {[-0.6, 0.6].map((sx) => (
        <group key={sx} position={[sx, 0, 0.15]}>
          <mesh position={[0, 0.62, 0]} castShadow>
            <cylinderGeometry args={[0.17, 0.17, 0.06, 20]} />
            <meshStandardMaterial color={palette.chairBase} />
          </mesh>
          <mesh position={[0, 0.31, 0]}>
            <cylinderGeometry args={[0.03, 0.03, 0.62, 10]} />
            <meshStandardMaterial color="#c0c6cc" metalness={0.6} />
          </mesh>
          <mesh position={[0, 0.02, 0]}>
            <cylinderGeometry args={[0.2, 0.2, 0.03, 16]} />
            <meshStandardMaterial color={palette.chairBase} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

/** A workshop corner: a wooden workbench with a pegboard of tools, a drill press and a red tool chest. */
function Workbench({
  x,
  z,
  palette,
}: {
  x: number;
  z: number;
  palette: Palette;
}) {
  const tools = [
    "#d94141",
    "#3b6fb6",
    "#f2c230",
    "#3d4148",
    "#3d4148",
    "#d94141",
  ];
  return (
    <group position={[x, 0, z]}>
      <group position={[-0.35, 0, -0.75]}>
        <RBox size={[2.1, 0.07, 0.8]} position={[0, 0.9, 0]} radius={0.015}>
          <meshStandardMaterial color="#b98a55" roughness={0.8} />
        </RBox>
        {[-0.95, 0.95].flatMap((lx) =>
          [-0.33, 0.33].map((lz) => (
            <mesh key={`${lx}${lz}`} position={[lx, 0.43, lz]} castShadow>
              <boxGeometry args={[0.07, 0.86, 0.07]} />
              <meshStandardMaterial color={palette.chairBase} />
            </mesh>
          )),
        )}
        <mesh position={[0, 0.25, 0]}>
          <boxGeometry args={[1.95, 0.03, 0.66]} />
          <meshStandardMaterial color="#8d6a42" />
        </mesh>
        {/* Pegboard with tools */}
        <mesh position={[0, 1.4, -0.38]} castShadow>
          <boxGeometry args={[2.0, 0.8, 0.03]} />
          <meshStandardMaterial color="#d7c3a0" roughness={0.95} />
        </mesh>
        {tools.map((c, i) => (
          <mesh
            key={i}
            position={[-0.75 + i * 0.3, 1.4 + (i % 2) * 0.12, -0.355]}
          >
            <boxGeometry args={[0.06, 0.3 - (i % 3) * 0.06, 0.02]} />
            <meshStandardMaterial color={c} />
          </mesh>
        ))}
        {/* Vice */}
        <RBox size={[0.2, 0.14, 0.2]} position={[0.75, 1.0, 0.2]} radius={0.02}>
          <meshStandardMaterial color={palette.steel} metalness={0.4} />
        </RBox>
      </group>
      {/* Drill press */}
      <group position={[1.15, 0, -0.75]}>
        <RBox size={[0.5, 0.08, 0.5]} position={[0, 0.04, 0]} radius={0.02}>
          <meshStandardMaterial color={palette.chairBase} />
        </RBox>
        <mesh position={[0, 0.8, -0.12]} castShadow>
          <cylinderGeometry args={[0.05, 0.05, 1.5, 12]} />
          <meshStandardMaterial
            color="#9aa3ad"
            metalness={0.6}
            roughness={0.3}
          />
        </mesh>
        <RBox
          size={[0.28, 0.06, 0.28]}
          position={[0, 0.75, 0.02]}
          radius={0.02}
        >
          <meshStandardMaterial color={palette.chairBase} />
        </RBox>
        <RBox size={[0.34, 0.32, 0.5]} position={[0, 1.4, 0.02]} radius={0.05}>
          <meshStandardMaterial color="#f2c230" roughness={0.5} />
        </RBox>
      </group>
      {/* Tool chest on wheels */}
      <group position={[1.0, 0, 0.6]}>
        <RBox size={[0.8, 0.85, 0.5]} position={[0, 0.5, 0]} radius={0.03}>
          <meshStandardMaterial color="#d94141" roughness={0.45} />
        </RBox>
        {[0.3, 0.5, 0.7].map((y) => (
          <mesh key={y} position={[0, y, 0.255]}>
            <boxGeometry args={[0.6, 0.02, 0.01]} />
            <meshStandardMaterial color="#e6e6e6" metalness={0.5} />
          </mesh>
        ))}
        {[-0.32, 0.32].flatMap((wx) =>
          [-0.18, 0.18].map((wz) => (
            <mesh
              key={`${wx}${wz}`}
              position={[wx, 0.05, wz]}
              rotation-z={Math.PI / 2}
            >
              <cylinderGeometry args={[0.05, 0.05, 0.04, 12]} />
              <meshStandardMaterial color={palette.chairBase} />
            </mesh>
          )),
        )}
      </group>
    </group>
  );
}

/** Three tall bookcases full of books, and a round reading table with two chairs. */
function Bookcases({
  x,
  z,
  palette,
}: {
  x: number;
  z: number;
  palette: Palette;
}) {
  const colours = [
    "#c0392b",
    "#2e86c1",
    "#f1c40f",
    "#27ae60",
    "#8e44ad",
    "#e67e22",
    "#34495e",
    "#ecf0f1",
  ];
  const shelves = [0.1, 0.5, 0.9, 1.3];
  return (
    <group position={[x, 0, z]}>
      {[-0.98, 0, 0.98].map((bx, b) => (
        <group key={bx} position={[bx, 0, -1.05]}>
          <RBox size={[0.95, 1.7, 0.36]} position={[0, 0.85, 0]} radius={0.02}>
            <meshStandardMaterial color={palette.darkWood} roughness={0.8} />
          </RBox>
          {shelves.map((y, si) => (
            <group key={y}>
              {Array.from({ length: 7 }, (_, k) => {
                const n = (b * 13 + si * 7 + k * 5) % 11;
                const h = 0.24 + (n % 4) * 0.03;
                return (
                  <mesh
                    key={k}
                    position={[-0.36 + k * 0.12, y + 0.06 + h / 2, 0.06]}
                  >
                    <boxGeometry args={[0.09, h, 0.26]} />
                    <meshStandardMaterial
                      color={colours[n % colours.length]}
                      roughness={0.8}
                    />
                  </mesh>
                );
              })}
            </group>
          ))}
        </group>
      ))}
      <group position={[0, 0, 0.45]}>
        <mesh position={[0, DESK.height - 0.02, 0]} castShadow>
          <cylinderGeometry args={[0.55, 0.55, 0.04, 28]} />
          <meshStandardMaterial color={palette.desk} roughness={0.6} />
        </mesh>
        <mesh position={[0, (DESK.height - 0.04) / 2, 0]}>
          <cylinderGeometry args={[0.05, 0.05, DESK.height - 0.04, 12]} />
          <meshStandardMaterial color={palette.chairBase} />
        </mesh>
        {[-1, 1].map((side) => (
          <group
            key={side}
            position={[side * 0.85, 0, 0]}
            rotation-y={(side * Math.PI) / 2}
          >
            <Chair z={0} palette={palette} />
          </group>
        ))}
      </group>
    </group>
  );
}

/** Yellow safety lines around a workshop floor. */
function SafetyStripes({ room }: { room: RoomBox }) {
  const inset = 0.3;
  const w = room.width - inset * 2;
  const d = room.depth - inset * 2;
  const cx = room.x + room.width / 2;
  const cz = room.z + room.depth / 2;
  const lines: [number, number, number, number][] = [
    [cx, room.z + inset, w, 0.08],
    [cx, room.z + room.depth - inset, w, 0.08],
    [room.x + inset, cz, 0.08, d],
    [room.x + room.width - inset, cz, 0.08, d],
  ];
  return (
    <group>
      {lines.map(([lx, lz, lw, ld], i) => (
        <mesh key={i} position={[lx, 0.043, lz]}>
          <boxGeometry args={[lw, 0.005, ld]} />
          <meshStandardMaterial color="#f2c230" roughness={0.6} />
        </mesh>
      ))}
    </group>
  );
}

/** A cooling unit against the right wall of a system room. */
function CoolingUnit({
  x,
  z,
  palette,
}: {
  x: number;
  z: number;
  palette: Palette;
}) {
  return (
    <group position={[x, 0, z + 0.6]}>
      <RBox size={[0.6, 1.6, 1.0]} position={[0, 0.8, 0]} radius={0.03}>
        <meshStandardMaterial color={palette.counter} roughness={0.5} />
      </RBox>
      {Array.from({ length: 6 }, (_, i) => (
        <mesh key={i} position={[-0.305, 1.0 + i * 0.08, 0]}>
          <boxGeometry args={[0.01, 0.02, 0.8]} />
          <meshStandardMaterial color="#9aa3ad" />
        </mesh>
      ))}
      <mesh position={[-0.305, 0.5, 0.3]}>
        <boxGeometry args={[0.01, 0.1, 0.16]} />
        <meshBasicMaterial color="#4ade80" toneMapped={false} />
      </mesh>
    </group>
  );
}

function Extinguisher({ x, z }: { x: number; z: number }) {
  return (
    <group position={[x, 0, z]}>
      <mesh position={[0, 0.28, 0]} castShadow>
        <cylinderGeometry args={[0.09, 0.09, 0.5, 16]} />
        <meshStandardMaterial color="#d62f2f" roughness={0.4} />
      </mesh>
      <mesh position={[0, 0.58, 0]}>
        <cylinderGeometry args={[0.03, 0.05, 0.1, 10]} />
        <meshStandardMaterial color="#222222" />
      </mesh>
    </group>
  );
}

/** A large screen on a meeting room's back wall. */
function Screen({ x, z }: { x: number; z: number }) {
  return (
    <group position={[x, 1.15, z + 0.04]}>
      <RBox size={[1.7, 0.95, 0.05]} position={[0, 0, 0]} radius={0.02}>
        <meshStandardMaterial color="#1f2329" roughness={0.4} />
      </RBox>
      <mesh position={[0, 0, 0.027]}>
        <planeGeometry args={[1.6, 0.86]} />
        <meshStandardMaterial
          color="#2c4a6e"
          emissive="#3b6fb6"
          emissiveIntensity={0.35}
          roughness={0.2}
        />
      </mesh>
    </group>
  );
}

/** A yellow warning triangle on a workshop or storage wall. */
function WarningSign({ x, z }: { x: number; z: number }) {
  return (
    <group position={[x, 1.25, z + 0.02]} rotation-x={Math.PI / 2}>
      <mesh>
        <cylinderGeometry args={[0.26, 0.26, 0.01, 3]} />
        <meshStandardMaterial color="#222222" />
      </mesh>
      <mesh position={[0, 0.008, 0.02]}>
        <cylinderGeometry args={[0.21, 0.21, 0.01, 3]} />
        <meshStandardMaterial color="#f2c230" />
      </mesh>
    </group>
  );
}
