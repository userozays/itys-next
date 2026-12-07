"use client";

import { Canvas, useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { useTheme } from "next-themes";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { DESK, doorOf, floorRoute, layoutOffice, RACK, SHELF, type OfficeLayout, type Placement, type Vec3 } from "@/lib/office-layout";
import type { MapDevice } from "@/server/services/assets";

/*
 * Look: a friendly isometric office in soft colours — rounded furniture and
 * devices, soft shadows, plants, pools of light from the ceiling lamps, room
 * names written on the floor. The walls facing the camera are kept low so the
 * rooms can be seen into. Everything is drawn in code: no models, textures or
 * fonts are downloaded (CSP).
 */

type Palette = {
  background: string;
  ground: string;
  floors: string[];
  technicalFloor: string;
  wall: string;
  wallTop: string;
  desk: string;
  deskLeg: string;
  chairs: string[];
  rack: string;
  rackInside: string;
  device: string;
  deviceDark: string;
  screen: string;
  cable: string;
  accent: string;
  pot: string;
  leaves: string[];
  label: string;
  halo: string;
  haloOpacity: number;
  repair: string;
  idle: string;
  ok: string;
  ambient: number;
  sun: number;
};

const PALETTES: Record<"light" | "dark", Palette> = {
  light: {
    background: "#ece6dd",
    ground: "#d8d0c3",
    floors: ["#f3e6d2", "#dcecdf", "#dde5f4", "#f2dfe3", "#e6def2", "#ece6d4"],
    technicalFloor: "#cfd4dc",
    wall: "#fffdf9",
    wallTop: "#e9dfd2",
    desk: "#e7c79c",
    deskLeg: "#9b8a78",
    chairs: ["#7aa2f7", "#f4a56e", "#7cc8a0", "#c39bf0"],
    rack: "#3f4656",
    rackInside: "#2c313d",
    device: "#f7f7f5",
    deviceDark: "#4b5262",
    screen: "#7dd3fc",
    cable: "#a6b0c0",
    accent: "#2563eb",
    pot: "#d98b5f",
    leaves: ["#5fb87a", "#4aa36a", "#79c98e"],
    label: "#8a7966",
    halo: "#fff4d6",
    haloOpacity: 0.22,
    repair: "#f59e0b",
    idle: "#b4aca3",
    ok: "#22c55e",
    ambient: 0.5,
    sun: 1.6,
  },
  dark: {
    background: "#15171d",
    ground: "#1c1f27",
    floors: ["#2a2e39", "#26312d", "#272d3b", "#31282b", "#2d2a38", "#2e2d27"],
    technicalFloor: "#22262e",
    wall: "#3c4150",
    wallTop: "#4a5060",
    desk: "#8f6d48",
    deskLeg: "#3c4150",
    chairs: ["#4f6fb3", "#b36a48", "#4f9a73", "#7e62a8"],
    rack: "#0f1116",
    rackInside: "#191c23",
    device: "#d9d6d2",
    deviceDark: "#2d3340",
    screen: "#38bdf8",
    cable: "#566174",
    accent: "#60a5fa",
    pot: "#a5623d",
    leaves: ["#3f8f5c", "#347a4d", "#56a872"],
    label: "#9aa4b5",
    halo: "#ffe39a",
    haloOpacity: 0.16,
    repair: "#f59e0b",
    idle: "#6b7280",
    ok: "#22c55e",
    ambient: 0.55,
    sun: 1.5,
  },
};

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
function fitZoom(width: number, depth: number, height: number, viewport: { width: number; height: number }, margin = 1.15) {
  const across = (width + depth) * Math.SQRT1_2;
  const tall = across * 0.58 + height;
  return Math.max(4, Math.min(viewport.width / (across * margin), viewport.height / (tall * margin)));
}

/** The office in 3D. Loaded only on the plan page, in the browser (WebGL). */
export default function Office3D(props: Office3DProps) {
  const { resolvedTheme } = useTheme();
  const palette = PALETTES[resolvedTheme === "dark" ? "dark" : "light"];
  const layout = useMemo(
    () => layoutOffice(props.locations, props.devices, props.noLocationName),
    [props.locations, props.devices, props.noLocationName],
  );
  const center: Vec3 = { x: layout.width / 2, y: 0, z: layout.depth / 2 };
  const span = Math.max(layout.width, layout.depth, 8);
  const start = VIEW_DIRECTION.clone().multiplyScalar(CAMERA_DISTANCE).add(new THREE.Vector3(center.x, 0, center.z));
  const [viewSide, setViewSide] = useState<ViewSide>({ sx: 1, sz: 1 });

  return (
    <Canvas
      orthographic
      shadows="soft"
      dpr={[1, 2]}
      camera={{ position: [start.x, start.y, start.z], zoom: 30, near: 0.1, far: 1000 }}
      onPointerMissed={() => props.onSelect(null)}
      data-testid="office-3d"
    >
      <color attach="background" args={[palette.background]} />
      <ambientLight intensity={palette.ambient} />
      <hemisphereLight args={[0xfff7ea, palette.ground, 0.35]} />
      <Sun center={center} span={span} intensity={palette.sun} />
      <Controls center={center} layout={layout} focus={props.focus} onViewSide={setViewSide} />

      <mesh rotation-x={-Math.PI / 2} position={[center.x, -0.02, center.z]} receiveShadow>
        <planeGeometry args={[layout.width + 60, layout.depth + 60]} />
        <meshStandardMaterial color={palette.ground} />
      </mesh>

      {layout.rooms.map((room, i) => (
        <Room
          key={room.key}
          room={room}
          palette={palette}
          floor={room.technical ? palette.technicalFloor : palette.floors[i % palette.floors.length]!}
          viewSide={viewSide}
          onDoubleClick={() => props.onRoomFocus(room.key)}
        />
      ))}
      {layout.desks.map((desk, i) => (
        <Desk key={i} x={desk.x} z={desk.z} palette={palette} chair={palette.chairs[i % palette.chairs.length]!} />
      ))}
      {layout.racks.map((rack, i) => (
        <Rack key={i} x={rack.x} z={rack.z} palette={palette} />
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
            emphasised={props.highlighted != null && props.highlighted.has(d.id)}
            selected={props.selectedId === d.id}
            active={(props.hoveredId ?? props.selectedId) === d.id}
            onHover={props.onHover}
            onSelect={props.onSelect}
          />
        );
      })}

      <Cables layout={layout} devices={props.devices} uplink={props.uplink} highlighted={props.highlighted} palette={palette} animate={!props.reducedMotion} />
    </Canvas>
  );
}

/** One soft-shadowed light over the whole floor. */
function Sun({ center, span, intensity }: { center: Vec3; span: number; intensity: number }) {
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
      position={[center.x - span * 0.35, span * 0.9 + 8, center.z + span * 0.55]}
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
  const controls = useMemo(() => {
    const c = new OrbitControls(camera, gl.domElement);
    c.enableDamping = true;
    c.dampingFactor = 0.12;
    c.mouseButtons = { LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.ROTATE };
    c.touches = { ONE: THREE.TOUCH.PAN, TWO: THREE.TOUCH.DOLLY_ROTATE };
    c.screenSpacePanning = false; // move along the floor, not the screen
    c.zoomToCursor = true;
    c.zoomSpeed = 1.3;
    c.minPolarAngle = ISO_POLAR;
    c.maxPolarAngle = ISO_POLAR;
    c.minZoom = 4;
    c.maxZoom = 400;
    c.target.set(center.x, 0, center.z);
    return c;
  }, [camera, gl, center.x, center.z]);
  useEffect(() => () => controls.dispose(), [controls]);

  const flight = useRef<Flight | null>(null);
  const side = useRef("");

  useEffect(() => {
    if (!focus) return;
    const cam = ortho();
    if (focus.kind === "all") {
      flight.current = { target: new THREE.Vector3(center.x, 0, center.z), zoom: fitZoom(layout.width, layout.depth, 2.2, size) };
    } else if (focus.kind === "device") {
      const p = layout.placements.get(focus.id);
      if (p) {
        const zoom = Math.max(cam.zoom, fitZoom(5, 5, 1, size));
        // The details panel covers the left of the scene, so the device is shown right of centre.
        const right = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 0).setY(0).normalize();
        const target = new THREE.Vector3(p.x, p.y, p.z).sub(right.multiplyScalar(Math.min(170, size.width / 5) / zoom));
        flight.current = { target, zoom };
      }
    } else if (focus.kind === "room") {
      const r = layout.rooms.find((room) => room.key === focus.key);
      if (r) flight.current = { target: new THREE.Vector3(r.x + r.width / 2, 0, r.z + r.depth / 2), zoom: fitZoom(r.width, r.depth, 1.5, size, 1.5) };
    } else if (focus.kind === "zoom") {
      flight.current = { zoom: THREE.MathUtils.clamp(cam.zoom * focus.factor, controls.minZoom, controls.maxZoom) };
    } else {
      // Turn a quarter, ending on one of the four isometric corners.
      const theta = new THREE.Spherical().setFromVector3(cam.position.clone().sub(controls.target)).theta;
      const corner = Math.round((theta - Math.PI / 4) / (Math.PI / 2)) * (Math.PI / 2) + Math.PI / 4;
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
  const bounds = useMemo(() => ({ minX: -2, maxX: layout.width + 2, minZ: -2, maxZ: layout.depth + 2 }), [layout.width, layout.depth]);

  useFrame((state) => {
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
        const delta = Math.atan2(Math.sin(f.azimuth - sph.theta), Math.cos(f.azimuth - sph.theta));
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
    const clamped = new THREE.Vector3(THREE.MathUtils.clamp(t.x, bounds.minX, bounds.maxX), t.y, THREE.MathUtils.clamp(t.z, bounds.minZ, bounds.maxZ));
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
function rounded(w: number, h: number, d: number, radius: number): THREE.BufferGeometry {
  const key = `${w}|${h}|${d}|${radius}`;
  let geometry = roundedCache.get(key);
  if (!geometry) {
    geometry = new RoundedBoxGeometry(w, h, d, 3, Math.min(radius, w / 2, h / 2, d / 2) * 0.999);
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
    <mesh geometry={rounded(size[0], size[1], size[2], radius)} position={position} rotation={rotation} castShadow={castShadow} receiveShadow>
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
function Tag({ text, position, background }: { text: string; position: [number, number, number]; background: string }) {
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
 * A room's name painted on its floor along the left wall, reading from the front
 * towards the back. Cables never run there: they leave by the front door.
 */
function FloorLabel({ text, x, z, color, maxLength }: { text: string; x: number; z: number; color: string; maxLength: number }) {
  const { texture, aspect } = useTextTexture(text, color);
  const height = Math.min(0.6, maxLength / aspect);
  const length = height * aspect;
  return (
    <group position={[x, 0.047, z - length / 2]} rotation-y={Math.PI / 2}>
      <mesh rotation-x={-Math.PI / 2}>
        <planeGeometry args={[length, height]} />
        <meshBasicMaterial map={texture} transparent depthWrite={false} />
      </mesh>
    </group>
  );
}

/** A soft pool of light under a ceiling lamp. */
const haloTexture = (() => {
  let texture: THREE.CanvasTexture | null = null;
  return () => {
    if (texture) return texture;
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 128;
    const ctx = canvas.getContext("2d")!;
    const gradient = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    gradient.addColorStop(0, "rgba(255,255,255,1)");
    gradient.addColorStop(0.5, "rgba(255,255,255,0.45)");
    gradient.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 128, 128);
    texture = new THREE.CanvasTexture(canvas);
    return texture;
  };
})();

function Halo({ x, z, radius, palette }: { x: number; z: number; radius: number; palette: Palette }) {
  return (
    <mesh rotation-x={-Math.PI / 2} position={[x, 0.045, z]}>
      <planeGeometry args={[radius * 2, radius * 2]} />
      <meshBasicMaterial map={haloTexture()} color={palette.halo} transparent opacity={palette.haloOpacity} depthWrite={false} blending={THREE.AdditiveBlending} />
    </mesh>
  );
}

function Plant({ x, z, palette, seed }: { x: number; z: number; palette: Palette; seed: number }) {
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
          <meshStandardMaterial color={leaves[(i + seed) % leaves.length]} roughness={0.9} flatShading />
        </mesh>
      ))}
    </group>
  );
}

function Room({
  room,
  palette,
  floor,
  viewSide,
  onDoubleClick,
}: {
  room: OfficeLayout["rooms"][number];
  palette: Palette;
  floor: string;
  viewSide: ViewSide;
  onDoubleClick: () => void;
}) {
  const { x, z, width, depth } = room;
  const tall = 1.1; // walls away from the camera
  const low = 0.22; // walls facing it, so the room can be seen into
  const t = 0.12;
  const door = Math.min(1.4, width / 3);
  const half = (width - door) / 2;
  // Lamps in a loose grid, about one per 3.5 m.
  const lamps = useMemo(() => {
    const cols = Math.max(1, Math.round(width / 3.5));
    const rows = Math.max(1, Math.round(depth / 3.5));
    return Array.from({ length: cols * rows }, (_, i) => ({
      x: x + ((i % cols) + 0.5) * (width / cols),
      z: z + (Math.floor(i / cols) + 0.5) * (depth / rows),
    }));
  }, [x, z, width, depth]);
  const seed = room.key.length + Math.round(x + z);

  // A wall is tall when it is on the far side of the room from the camera.
  const walls: { far: boolean; along: "x" | "z"; at: number; from: number; length: number }[] = [
    { far: viewSide.sz > 0, along: "x", at: z, from: x, length: width }, // back
    { far: viewSide.sx > 0, along: "z", at: x, from: z, length: depth }, // left
    { far: viewSide.sx < 0, along: "z", at: x + width, from: z, length: depth }, // right
    // front, with the door in the middle
    { far: viewSide.sz < 0, along: "x", at: z + depth, from: x, length: half },
    { far: viewSide.sz < 0, along: "x", at: z + depth, from: x + width - half, length: half },
  ];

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
        <meshStandardMaterial color={floor} roughness={0.9} />
      </mesh>
      {lamps.map((l, i) => (
        <Halo key={i} x={l.x} z={l.z} radius={1.6} palette={palette} />
      ))}

      {walls.map((w, i) => {
        const h = w.far ? tall : low;
        const position: [number, number, number] =
          w.along === "x" ? [w.from + w.length / 2, h / 2, w.at] : [w.at, h / 2, w.from + w.length / 2];
        const size: [number, number, number] = w.along === "x" ? [w.length + (i === 0 ? t : 0), h, t] : [t, h, w.length];
        return (
          <group key={i}>
            <RBox size={size} position={position} radius={0.05}>
              <meshStandardMaterial color={palette.wall} roughness={0.95} />
            </RBox>
            {w.far ? (
              <mesh position={[position[0], h + 0.01, position[2]]}>
                <boxGeometry args={[size[0] + 0.01, 0.02, size[2] + 0.01]} />
                <meshStandardMaterial color={palette.wallTop} />
              </mesh>
            ) : null}
          </group>
        );
      })}

      {room.technical ? null : (
        <>
          <Plant x={x + 0.42} z={z + 0.42} palette={palette} seed={seed} />
          <Plant x={x + width - 0.42} z={z + depth - 0.42} palette={palette} seed={seed + 1} />
        </>
      )}
      <FloorLabel text={room.name} x={x + 0.42} z={z + depth - 0.75} color={palette.label} maxLength={depth - 1.6} />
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
          <meshStandardMaterial color={palette.rack} metalness={0.3} roughness={0.5} />
        </mesh>
      ))}
      {[0.06, ...SHELF.levels.map((l) => l - 0.015)].map((y, i) => (
        <RBox key={i} size={[SHELF.width + 0.04, 0.03, SHELF.depth + 0.04]} position={[0, y, 0]} radius={0.01}>
          <meshStandardMaterial color={palette.deskLeg} metalness={0.2} roughness={0.6} />
        </RBox>
      ))}
    </group>
  );
}

function Desk({ x, z, palette, chair }: { x: number; z: number; palette: Palette; chair: string }) {
  const legs: [number, number][] = [
    [-DESK.width / 2 + 0.08, -DESK.depth / 2 + 0.08],
    [DESK.width / 2 - 0.08, -DESK.depth / 2 + 0.08],
    [-DESK.width / 2 + 0.08, DESK.depth / 2 - 0.08],
    [DESK.width / 2 - 0.08, DESK.depth / 2 - 0.08],
  ];
  return (
    <group position={[x, 0, z]}>
      <RBox size={[DESK.width, 0.05, DESK.depth]} position={[0, DESK.height - 0.025, 0]} radius={0.025}>
        <meshStandardMaterial color={palette.desk} roughness={0.7} />
      </RBox>
      {legs.map(([lx, lz], i) => (
        <mesh key={i} position={[lx, (DESK.height - 0.05) / 2, lz]} castShadow>
          <cylinderGeometry args={[0.025, 0.025, DESK.height - 0.05, 10]} />
          <meshStandardMaterial color={palette.deskLeg} />
        </mesh>
      ))}
      {/* Chair */}
      <group position={[0, 0, DESK.depth / 2 + 0.38]}>
        <RBox size={[0.46, 0.08, 0.44]} position={[0, 0.46, 0]} radius={0.04}>
          <meshStandardMaterial color={chair} roughness={0.6} />
        </RBox>
        <RBox size={[0.44, 0.46, 0.07]} position={[0, 0.74, 0.2]} rotation={[0.12, 0, 0]} radius={0.035}>
          <meshStandardMaterial color={chair} roughness={0.6} />
        </RBox>
        <mesh position={[0, 0.23, 0]} castShadow>
          <cylinderGeometry args={[0.03, 0.03, 0.42, 10]} />
          <meshStandardMaterial color={palette.deskLeg} />
        </mesh>
        <mesh position={[0, 0.03, 0]} castShadow>
          <cylinderGeometry args={[0.22, 0.22, 0.04, 16]} />
          <meshStandardMaterial color={palette.deskLeg} />
        </mesh>
      </group>
    </group>
  );
}

/** An open-fronted cabinet; the devices in it are drawn by Device. */
function Rack({ x, z, palette }: { x: number; z: number; palette: Palette }) {
  const height = RACK.base + RACK.units * RACK.unitHeight + 0.15;
  const material = <meshStandardMaterial color={palette.rack} metalness={0.25} roughness={0.55} />;
  return (
    <group position={[x, 0, z]}>
      <RBox size={[RACK.width, height, 0.05]} position={[0, height / 2, -RACK.depth / 2]} radius={0.02}>
        {material}
      </RBox>
      <RBox size={[0.05, height, RACK.depth]} position={[-RACK.width / 2, height / 2, 0]} radius={0.02}>
        {material}
      </RBox>
      <RBox size={[0.05, height, RACK.depth]} position={[RACK.width / 2, height / 2, 0]} radius={0.02}>
        {material}
      </RBox>
      <RBox size={[RACK.width + 0.02, 0.06, RACK.depth + 0.02]} position={[0, height, 0]} radius={0.025}>
        {material}
      </RBox>
      <RBox size={[RACK.width, 0.1, RACK.depth]} position={[0, 0.05, 0]} radius={0.02}>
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
  const status = device.status === "in_repair" ? palette.repair : inUse ? palette.ok : palette.idle;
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
      <meshBasicMaterial color={status} transparent={!lit} opacity={lit ? 1 : 0.25} />
    </mesh>
  );
  const screen = inUse ? { emissive: palette.screen, level: 0.85 } : undefined;

  let shape: ReactNode;
  let tagHeight = 0.9;
  if (at.slot === "rack") {
    shape = (
      <>
        <RBox size={[RACK.width - 0.1, 0.17, RACK.depth - 0.12]} position={[0, 0.09, 0]} radius={0.02}>
          {mat(device.type === "server" ? palette.device : palette.deviceDark)}
        </RBox>
        {led([0.24, 0.09, RACK.depth / 2 - 0.05])}
        {device.type === "network"
          ? [-0.2, -0.13, -0.06, 0.01, 0.08].map((px) => (
              <mesh key={px} position={[px, 0.09, RACK.depth / 2 - 0.055]}>
                <boxGeometry args={[0.045, 0.035, 0.01]} />
                <meshBasicMaterial color={palette.screen} transparent={!lit} opacity={lit ? 1 : 0.25} />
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
        <RBox size={[0.22, 0.025, 0.16]} position={[0, 0.012, 0]} radius={0.012}>
          {mat(palette.deviceDark)}
        </RBox>
        <RBox size={[0.05, 0.24, 0.04]} position={[0, 0.13, -0.03]} radius={0.015}>
          {mat(palette.deviceDark)}
        </RBox>
        <RBox size={[w, w * 0.6, 0.035]} position={[0, 0.2 + w * 0.3, 0]} radius={0.03}>
          {mat(palette.deviceDark)}
        </RBox>
        <RBox size={[w - 0.05, w * 0.6 - 0.05, 0.01]} position={[0, 0.2 + w * 0.3, 0.019]} radius={0.004} castShadow={false}>
          {mat(palette.screen, screen)}
        </RBox>
      </>
    );
    tagHeight = 0.35 + w * 0.6;
  } else if (device.type === "computer") {
    shape = (
      <>
        <RBox size={[0.22, 0.44, 0.42]} position={[0, 0.22, 0]} radius={0.04}>
          {mat(body)}
        </RBox>
        {led([0, 0.36, 0.215])}
      </>
    );
    tagHeight = 1.0;
  } else if (device.type === "laptop") {
    shape = (
      <>
        <RBox size={[0.36, 0.025, 0.25]} position={[0, 0.012, 0]} radius={0.012}>
          {mat(body)}
        </RBox>
        <group position={[0, 0.02, -0.12]} rotation={[-0.3, 0, 0]}>
          <RBox size={[0.36, 0.24, 0.018]} position={[0, 0.12, 0]} radius={0.012}>
            {mat(body)}
          </RBox>
          <RBox size={[0.32, 0.2, 0.006]} position={[0, 0.12, 0.011]} radius={0.003} castShadow={false}>
            {mat(palette.screen, screen)}
          </RBox>
        </group>
      </>
    );
    tagHeight = 0.55;
  } else if (device.type === "phone") {
    shape = (
      <RBox size={[0.19, 0.07, 0.16]} position={[0, 0.04, 0]} rotation={[-0.2, 0, 0]} radius={0.025}>
        {mat(palette.deviceDark)}
      </RBox>
    );
    tagHeight = 0.42;
  } else if (device.type === "printer") {
    shape = (
      <>
        <RBox size={[0.72, 0.56, 0.56]} position={[0, 0.28, 0]} radius={0.04}>
          {mat(palette.deskLeg)}
        </RBox>
        <RBox size={[0.62, 0.36, 0.5]} position={[0, 0.74, 0]} radius={0.06}>
          {mat(body)}
        </RBox>
        <RBox size={[0.46, 0.03, 0.3]} position={[0, 0.93, 0.06]} radius={0.012}>
          {mat(palette.deviceDark)}
        </RBox>
        {led([0.22, 0.86, 0.255])}
      </>
    );
    tagHeight = 1.4;
  } else {
    shape = (
      <RBox size={[0.46, 0.5, 0.46]} position={[0, 0.25, 0]} radius={0.08}>
        {mat(palette.chairs[2]!)}
      </RBox>
    );
    tagHeight = 0.9;
  }

  return (
    <group
      position={[at.x, at.y, at.z]}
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
          text={device.ipAddress ? `${device.name} · ${device.ipAddress}` : device.name}
          position={[0, tagHeight, 0]}
          background={selected ? palette.accent : "rgba(30,34,44,0.88)"}
        />
      ) : null}
    </group>
  );
}

/**
 * Cables between rooms run as one conduit per pair of rooms, out through the door
 * and along the corridors, thicker the more cables it carries. Cables inside a room
 * run under the floor and are not drawn, except for the device in focus: its whole
 * route, from the desk to the cabinet, lights up.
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
    const byPair = new Map<string, { from: Placement; to: Placement; count: number }>();
    for (const d of devices) {
      const parent = uplink(d);
      if (parent == null) continue;
      const a = layout.placements.get(d.id);
      const b = layout.placements.get(parent);
      if (!a || !b || a.roomKey === b.roomKey) continue;
      const key = `${a.roomKey}>${b.roomKey}`;
      const trunk = byPair.get(key);
      if (trunk) trunk.count += 1;
      else {
        const room = layout.rooms.find((r) => r.key === a.roomKey)!;
        const door = doorOf(room);
        byPair.set(key, { from: { ...a, x: door.x, y: 0, z: door.z - 0.35 }, to: b, count: 1 });
      }
    }
    return [...byPair.values()];
  }, [devices, uplink, layout]);

  const lit = useMemo(() => {
    if (!highlighted) return [];
    return devices.flatMap((d) => {
      const parent = uplink(d);
      if (parent == null || !highlighted.has(d.id) || !highlighted.has(parent)) return [];
      const a = layout.placements.get(d.id);
      const b = layout.placements.get(parent);
      return a && b ? [{ id: d.id, from: a, to: b }] : [];
    });
  }, [devices, uplink, layout, highlighted]);

  return (
    <>
      {trunks.map((t, i) => (
        <Conduit
          key={`${t.from.roomKey}>${t.to.roomKey}`}
          route={floorRoute(layout, t.from, t.to)}
          start={t.from}
          end={t.to}
          lane={i}
          radius={0.05 + Math.min(t.count, 25) * 0.003}
          color={palette.cable}
          pulse={palette.ok}
          pulses={animate && !highlighted ? 2 : 0}
          dim={highlighted != null}
        />
      ))}
      {lit.map((c) => (
        <Conduit
          key={`lit-${c.id}`}
          route={floorRoute(layout, c.from, c.to)}
          start={c.from}
          end={c.to}
          lane={0}
          radius={0.035}
          color={palette.accent}
          glow
          pulse={palette.accent}
          pulses={animate ? 2 : 0}
          dim={false}
        />
      ))}
    </>
  );
}

/** One cable or conduit: up from the device, along the floor route, up into the other device. */
function Conduit({
  route,
  start,
  end,
  lane,
  radius,
  color,
  pulse,
  pulses,
  dim,
  glow = false,
}: {
  route: [number, number][];
  start: Placement;
  end: Placement;
  lane: number;
  radius: number;
  color: string;
  pulse: string;
  pulses: number;
  dim: boolean;
  glow?: boolean;
}) {
  const { curve, geometry } = useMemo(() => {
    // Conduits sharing a corridor run side by side, not inside one another.
    const shift = (lane % 6) * 0.11;
    const floor = 0.05 + radius;
    const height = (p: Placement) => (p.slot === "desk" || p.slot === "shelf" ? p.y + 0.04 : p.slot === "rack" ? p.y + 0.09 : 0.3);
    const points = route.map(([x, z], i) =>
      i === 0 || i === route.length - 1 ? new THREE.Vector3(x, floor, z) : new THREE.Vector3(x + shift, floor, z + shift),
    );
    points.unshift(new THREE.Vector3(route[0]![0], height(start), route[0]![1]));
    points.push(new THREE.Vector3(route[route.length - 1]![0], height(end), route[route.length - 1]![1]));
    const path = new THREE.CurvePath<THREE.Vector3>();
    for (let i = 1; i < points.length; i++) {
      if (points[i]!.distanceTo(points[i - 1]!) > 0.001) path.add(new THREE.LineCurve3(points[i - 1]!, points[i]!));
    }
    const segments = Math.max(16, Math.ceil(path.getLength() * 6));
    return { curve: path, geometry: new THREE.TubeGeometry(path as unknown as THREE.Curve<THREE.Vector3>, segments, radius, 8, false) };
  }, [route, start, end, lane, radius]);
  useEffect(() => () => geometry.dispose(), [geometry]);

  const lights = useRef<(THREE.Mesh | null)[]>([]);
  const length = useMemo(() => curve.getLength(), [curve]);
  useFrame(({ clock }) => {
    lights.current.forEach((mesh, i) => {
      if (!mesh) return;
      // About 3 m a second, evenly spaced; data flows from the cabinet towards the device.
      const t = ((clock.elapsedTime * 3) / length + i / Math.max(1, pulses) + lane * 0.13) % 1;
      mesh.position.copy(curve.getPointAt(1 - t));
    });
  });

  return (
    <group>
      <mesh geometry={geometry} receiveShadow>
        <meshStandardMaterial
          color={color}
          roughness={0.45}
          emissive={glow ? color : "#000000"}
          emissiveIntensity={glow ? 0.6 : 0}
          transparent={dim}
          opacity={dim ? 0.25 : 1}
        />
      </mesh>
      {Array.from({ length: pulses }, (_, i) => (
        <mesh
          key={i}
          ref={(m) => {
            lights.current[i] = m;
          }}
        >
          <sphereGeometry args={[radius * 1.6, 12, 12]} />
          <meshBasicMaterial color={pulse} />
        </mesh>
      ))}
    </group>
  );
}
