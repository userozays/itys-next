"use client";

import { Canvas, useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { useTheme } from "next-themes";
import { useEffect, useMemo, useRef, type ReactNode } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { DESK, layoutOffice, RACK, type OfficeLayout, type Placement, type Vec3 } from "@/lib/office-layout";
import type { MapDevice } from "@/server/services/assets";

type Palette = {
  background: string;
  ground: string;
  floor: string;
  wall: string;
  desk: string;
  chair: string;
  rack: string;
  device: string;
  screen: string;
  cable: string;
  accent: string;
  label: string;
  repair: string;
  idle: string;
  ok: string;
};

const PALETTES: Record<"light" | "dark", Palette> = {
  light: {
    background: "#eef0f3",
    ground: "#e2e5ea",
    floor: "#ffffff",
    wall: "#c9ced6",
    desk: "#c9a877",
    chair: "#4b5563",
    rack: "#30343b",
    device: "#3f4450",
    screen: "#1e3a5f",
    cable: "#8b95a5",
    accent: "#2563eb",
    label: "#1f2937",
    repair: "#f59e0b",
    idle: "#9ca3af",
    ok: "#22c55e",
  },
  dark: {
    background: "#0e1014",
    ground: "#171a20",
    floor: "#2a2e38",
    wall: "#4a5060",
    desk: "#6b5236",
    chair: "#2b2f38",
    rack: "#0f1116",
    device: "#c9ccd3",
    screen: "#1d4ed8",
    cable: "#4b5365",
    accent: "#60a5fa",
    label: "#e5e7eb",
    repair: "#f59e0b",
    idle: "#6b7280",
    ok: "#22c55e",
  },
};

export type Office3DProps = {
  locations: { id: number; name: string }[];
  devices: MapDevice[];
  noLocationName: string;
  /** Devices to light up (the hovered or selected one with its chain); null lights everything. */
  highlighted: Set<number> | null;
  selectedId: number | null;
  /** Bumped to fly the camera to the selected device, or to a room by key. */
  focus: { kind: "device"; id: number; n: number } | { kind: "room"; key: string; n: number } | { kind: "all"; n: number } | null;
  onHover: (id: number | null) => void;
  onSelect: (id: number | null) => void;
  onRoomFocus: (key: string) => void;
  /** A link to a device that is not drawn counts as no link. */
  uplink: (d: MapDevice) => number | null;
  reducedMotion: boolean;
};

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

  return (
    <Canvas
      dpr={[1, 2]}
      camera={{ position: [center.x + span * 0.25, span * 0.58, center.z + span * 0.72], fov: 45, near: 0.1, far: 500 }}
      onPointerMissed={() => props.onSelect(null)}
      data-testid="office-3d"
    >
      <color attach="background" args={[palette.background]} />
      <ambientLight intensity={resolvedTheme === "dark" ? 0.9 : 0.9} />
      <directionalLight position={[center.x + 12, 25, center.z + 18]} intensity={resolvedTheme === "dark" ? 1.6 : 1.4} />
      <hemisphereLight args={[0xffffff, palette.ground, 0.35]} />
      <Controls center={center} span={span} layout={layout} focus={props.focus} />

      <mesh rotation-x={-Math.PI / 2} position={[center.x, -0.01, center.z]}>
        <planeGeometry args={[layout.width + 30, layout.depth + 30]} />
        <meshStandardMaterial color={palette.ground} />
      </mesh>

      {layout.rooms.map((room) => (
        <Room key={room.key} room={room} palette={palette} onDoubleClick={() => props.onRoomFocus(room.key)} />
      ))}
      {layout.desks.map((desk, i) => (
        <Desk key={i} x={desk.x} z={desk.z} palette={palette} />
      ))}
      {layout.racks.map((rack, i) => (
        <Rack key={i} x={rack.x} z={rack.z} palette={palette} />
      ))}

      {props.devices.map((d) => {
        const p = layout.placements.get(d.id);
        if (!p) return null;
        const lit = props.highlighted == null || props.highlighted.has(d.id);
        return (
          <Device
            key={d.id}
            device={d}
            at={p}
            palette={palette}
            lit={lit}
            emphasised={props.highlighted != null && props.highlighted.has(d.id)}
            selected={props.selectedId === d.id}
            onHover={props.onHover}
            onSelect={props.onSelect}
          />
        );
      })}

      {props.devices.map((d) => {
        const parent = props.uplink(d);
        if (parent == null) return null;
        const a = layout.placements.get(d.id);
        const b = layout.placements.get(parent);
        if (!a || !b) return null;
        const on = props.highlighted != null && props.highlighted.has(d.id) && props.highlighted.has(parent);
        return (
          <Cable
            key={d.id}
            from={a}
            to={b}
            seed={d.id}
            palette={palette}
            on={on}
            dim={props.highlighted != null && !on}
            animate={!props.reducedMotion}
          />
        );
      })}
    </Canvas>
  );
}

/** Orbit, zoom and pan; flies to a device or a room when asked. */
function Controls({ center, span, layout, focus }: { center: Vec3; span: number; layout: OfficeLayout; focus: Office3DProps["focus"] }) {
  const { camera, gl } = useThree();
  const controls = useMemo(() => {
    const c = new OrbitControls(camera, gl.domElement);
    c.enableDamping = true;
    c.dampingFactor = 0.08;
    c.maxPolarAngle = Math.PI / 2.15; // never under the floor
    c.minDistance = 2;
    c.maxDistance = span * 3;
    c.target.set(center.x, 0, center.z);
    return c;
  }, [camera, gl, span, center.x, center.z]);
  useEffect(() => () => controls.dispose(), [controls]);

  const flight = useRef<{ target: THREE.Vector3; position: THREE.Vector3 } | null>(null);
  useEffect(() => {
    if (!focus) return;
    if (focus.kind === "all") {
      flight.current = {
        target: new THREE.Vector3(center.x, 0, center.z),
        position: new THREE.Vector3(center.x + span * 0.25, span * 0.58, center.z + span * 0.72),
      };
    } else if (focus.kind === "device") {
      const p = layout.placements.get(focus.id);
      if (!p) return;
      flight.current = { target: new THREE.Vector3(p.x, p.y, p.z), position: new THREE.Vector3(p.x + 2.2, p.y + 3.2, p.z + 4) };
    } else {
      const r = layout.rooms.find((room) => room.key === focus.key);
      if (!r) return;
      const size = Math.max(r.width, r.depth);
      const target = new THREE.Vector3(r.x + r.width / 2, 0, r.z + r.depth / 2);
      flight.current = { target, position: new THREE.Vector3(target.x + size * 0.3, size * 0.9, target.z + size * 0.95) };
    }
    // Only a new request (n) starts a flight; the layout object changing must not repeat it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus?.n]);

  useFrame(() => {
    const f = flight.current;
    if (f) {
      controls.target.lerp(f.target, 0.12);
      camera.position.lerp(f.position, 0.12);
      if (camera.position.distanceTo(f.position) < 0.05) flight.current = null;
    }
    controls.update();
  });
  return null;
}

/** A text label drawn on a canvas, always facing the camera. No fonts are downloaded. */
function Label({ text, position, color, size = 0.45, background }: { text: string; position: [number, number, number]; color: string; size?: number; background?: string }) {
  const texture = useMemo(() => {
    const scale = 4;
    const font = `600 ${28 * scale}px ui-sans-serif, system-ui, sans-serif`;
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d")!;
    ctx.font = font;
    const width = Math.ceil(ctx.measureText(text).width) + 24 * scale;
    canvas.width = width;
    canvas.height = 44 * scale;
    ctx.font = font;
    if (background) {
      ctx.fillStyle = background;
      ctx.beginPath();
      ctx.roundRect(0, 0, canvas.width, canvas.height, 12 * scale);
      ctx.fill();
    }
    ctx.fillStyle = color;
    ctx.textBaseline = "middle";
    ctx.fillText(text, 12 * scale, canvas.height / 2);
    const t = new THREE.CanvasTexture(canvas);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
  }, [text, color, background]);
  useEffect(() => () => texture.dispose(), [texture]);
  const aspect = texture.image.width / texture.image.height;
  return (
    <sprite position={position} scale={[size * aspect, size, 1]} renderOrder={10}>
      <spriteMaterial map={texture} transparent depthTest={false} />
    </sprite>
  );
}

function Room({ room, palette, onDoubleClick }: { room: OfficeLayout["rooms"][number]; palette: Palette; onDoubleClick: () => void }) {
  const { x, z, width, depth } = room;
  const h = 0.55;
  const t = 0.08;
  const door = Math.min(1.4, width / 3);
  const half = (width - door) / 2;
  return (
    <group>
      <mesh
        position={[x + width / 2, 0.02, z + depth / 2]}
        onDoubleClick={(e: ThreeEvent<MouseEvent>) => {
          e.stopPropagation();
          onDoubleClick();
        }}
      >
        <boxGeometry args={[width, 0.04, depth]} />
        <meshStandardMaterial color={palette.floor} />
      </mesh>
      <Wall position={[x + width / 2, h / 2, z]} size={[width, h, t]} color={palette.wall} />
      <Wall position={[x, h / 2, z + depth / 2]} size={[t, h, depth]} color={palette.wall} />
      <Wall position={[x + width, h / 2, z + depth / 2]} size={[t, h, depth]} color={palette.wall} />
      {/* Front wall with a door in the middle. */}
      <Wall position={[x + half / 2, h / 2, z + depth]} size={[half, h, t]} color={palette.wall} />
      <Wall position={[x + width - half / 2, h / 2, z + depth]} size={[half, h, t]} color={palette.wall} />
      <Label text={room.name} position={[x + width / 2, 2.4, z + 0.2]} color={palette.label} size={0.75} />
    </group>
  );
}

function Wall({ position, size, color }: { position: [number, number, number]; size: [number, number, number]; color: string }) {
  return (
    <mesh position={position}>
      <boxGeometry args={size} />
      <meshStandardMaterial color={color} />
    </mesh>
  );
}

function Desk({ x, z, palette }: { x: number; z: number; palette: Palette }) {
  const legs: [number, number][] = [
    [-DESK.width / 2 + 0.05, -DESK.depth / 2 + 0.05],
    [DESK.width / 2 - 0.05, -DESK.depth / 2 + 0.05],
    [-DESK.width / 2 + 0.05, DESK.depth / 2 - 0.05],
    [DESK.width / 2 - 0.05, DESK.depth / 2 - 0.05],
  ];
  return (
    <group position={[x, 0, z]}>
      <mesh position={[0, DESK.height - 0.02, 0]}>
        <boxGeometry args={[DESK.width, 0.04, DESK.depth]} />
        <meshStandardMaterial color={palette.desk} />
      </mesh>
      {legs.map(([lx, lz], i) => (
        <mesh key={i} position={[lx, (DESK.height - 0.04) / 2, lz]}>
          <boxGeometry args={[0.04, DESK.height - 0.04, 0.04]} />
          <meshStandardMaterial color={palette.chair} />
        </mesh>
      ))}
      {/* Chair */}
      <group position={[0, 0, DESK.depth / 2 + 0.35]}>
        <mesh position={[0, 0.45, 0]}>
          <boxGeometry args={[0.45, 0.06, 0.45]} />
          <meshStandardMaterial color={palette.chair} />
        </mesh>
        <mesh position={[0, 0.72, 0.2]}>
          <boxGeometry args={[0.45, 0.5, 0.05]} />
          <meshStandardMaterial color={palette.chair} />
        </mesh>
        <mesh position={[0, 0.22, 0]}>
          <cylinderGeometry args={[0.03, 0.03, 0.44]} />
          <meshStandardMaterial color={palette.chair} />
        </mesh>
      </group>
    </group>
  );
}

/** An open-fronted cabinet; the devices in it are drawn by Device. */
function Rack({ x, z, palette }: { x: number; z: number; palette: Palette }) {
  const height = RACK.base + RACK.units * RACK.unitHeight + 0.15;
  const panel = (position: [number, number, number], size: [number, number, number]) => (
    <mesh position={position}>
      <boxGeometry args={size} />
      <meshStandardMaterial color={palette.rack} metalness={0.3} roughness={0.6} />
    </mesh>
  );
  return (
    <group position={[x, 0, z]}>
      {panel([0, height / 2, -RACK.depth / 2], [RACK.width, height, 0.03])}
      {panel([-RACK.width / 2, height / 2, 0], [0.03, height, RACK.depth])}
      {panel([RACK.width / 2, height / 2, 0], [0.03, height, RACK.depth])}
      {panel([0, height, 0], [RACK.width, 0.03, RACK.depth])}
      {panel([0, 0.05, 0], [RACK.width, 0.1, RACK.depth])}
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
  onHover,
  onSelect,
}: {
  device: MapDevice;
  at: Placement;
  palette: Palette;
  lit: boolean;
  emphasised: boolean;
  selected: boolean;
  onHover: (id: number | null) => void;
  onSelect: (id: number | null) => void;
}) {
  const status = device.status === "in_repair" ? palette.repair : device.status === "in_use" ? palette.ok : palette.idle;
  const body = device.status === "in_use" ? palette.device : palette.idle;
  const glow = selected || emphasised ? palette.accent : "#000000";
  const material = (color: string, extra: { emissive?: string; emissiveIntensity?: number } = {}) => (
    <meshStandardMaterial
      color={color}
      emissive={extra.emissive ?? glow}
      emissiveIntensity={extra.emissiveIntensity ?? (selected ? 0.55 : emphasised ? 0.35 : 0)}
      transparent={!lit}
      opacity={lit ? 1 : 0.22}
    />
  );
  const box = (position: [number, number, number], size: [number, number, number], color: string, rotation?: [number, number, number], extra?: { emissive?: string; emissiveIntensity?: number }) => (
    <mesh position={position} rotation={rotation}>
      <boxGeometry args={size} />
      {material(color, extra)}
    </mesh>
  );

  let shape: ReactNode;
  let labelHeight = 0.9;
  if (at.slot === "rack") {
    shape = (
      <>
        {box([0, 0.09, 0], [RACK.width - 0.08, 0.17, RACK.depth - 0.1], device.type === "server" ? palette.device : palette.rack)}
        {box([0.22, 0.09, RACK.depth / 2 - 0.04], [0.04, 0.04, 0.02], status, undefined, { emissive: status, emissiveIntensity: 1.2 })}
        {device.type === "network"
          ? [-0.2, -0.13, -0.06, 0.01, 0.08].map((px) => <group key={px}>{box([px, 0.09, RACK.depth / 2 - 0.045], [0.04, 0.03, 0.02], palette.screen)}</group>)
          : null}
      </>
    );
    labelHeight = 0.4;
  } else if (device.type === "monitor") {
    shape = (
      <>
        {box([0, 0.01, 0], [0.22, 0.02, 0.16], body)}
        {box([0, 0.14, -0.02], [0.05, 0.26, 0.04], body)}
        {box([0, 0.34, 0], [0.56, 0.33, 0.03], body)}
        {box([0, 0.34, 0.017], [0.52, 0.29, 0.005], palette.screen, undefined, {
          emissive: device.status === "in_use" ? palette.screen : glow,
          emissiveIntensity: device.status === "in_use" ? 0.6 : 0,
        })}
      </>
    );
    labelHeight = 0.75;
  } else if (device.type === "computer") {
    shape = (
      <>
        {box([0, 0.21, 0], [0.2, 0.42, 0.42], body)}
        {box([0.0, 0.36, 0.212], [0.03, 0.03, 0.005], status, undefined, { emissive: status, emissiveIntensity: 1.2 })}
      </>
    );
    labelHeight = 0.7;
  } else if (device.type === "laptop") {
    shape = (
      <>
        {box([0, 0.01, 0], [0.34, 0.02, 0.24], body)}
        {box([0, 0.12, -0.13], [0.34, 0.22, 0.015], body, [-0.25, 0, 0])}
        {box([0, 0.12, -0.12], [0.31, 0.19, 0.004], palette.screen, [-0.25, 0, 0], {
          emissive: device.status === "in_use" ? palette.screen : glow,
          emissiveIntensity: device.status === "in_use" ? 0.6 : 0,
        })}
      </>
    );
    labelHeight = 0.5;
  } else if (device.type === "phone") {
    shape = box([0, 0.04, 0], [0.18, 0.07, 0.15], body, [-0.2, 0, 0]);
    labelHeight = 0.4;
  } else if (device.type === "printer") {
    shape = (
      <>
        {box([0, 0.28, 0], [0.7, 0.56, 0.55], palette.chair)}
        {box([0, 0.76, 0], [0.6, 0.38, 0.5], body)}
        {box([0, 0.97, 0.05], [0.5, 0.04, 0.35], palette.screen)}
        {box([0.2, 0.9, 0.252], [0.04, 0.04, 0.005], status, undefined, { emissive: status, emissiveIntensity: 1.2 })}
      </>
    );
    labelHeight = 1.4;
  } else {
    shape = box([0, 0.25, 0], [0.45, 0.5, 0.45], body);
    labelHeight = 0.9;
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
      {selected || emphasised ? (
        <Label
          text={device.ipAddress ? `${device.name} · ${device.ipAddress}` : device.name}
          position={[0, labelHeight, 0]}
          color="#ffffff"
          background={selected ? palette.accent : "rgba(17,24,39,0.85)"}
          size={0.17}
        />
      ) : null}
    </group>
  );
}

/** A cable along the floor from a device to the one it is plugged into, with a moving light on it. */
function Cable({
  from,
  to,
  seed,
  palette,
  on,
  dim,
  animate,
}: {
  from: Placement;
  to: Placement;
  seed: number;
  palette: Palette;
  on: boolean;
  dim: boolean;
  animate: boolean;
}) {
  const { curve, geometry } = useMemo(() => {
    const floor = 0.06 + (seed % 7) * 0.008; // slightly apart, so overlapping cables stay visible
    const start = new THREE.Vector3(from.x, from.y + (from.slot === "rack" ? 0.09 : 0.05), from.z - (from.slot === "rack" ? RACK.depth / 2 - 0.05 : 0));
    const end = new THREE.Vector3(to.x, to.y + 0.09, to.z - (to.slot === "rack" ? RACK.depth / 2 - 0.05 : 0));
    const points = [
      start,
      new THREE.Vector3(start.x, floor, start.z),
      new THREE.Vector3(start.x, floor, end.z),
      new THREE.Vector3(end.x, floor, end.z),
      end,
    ].filter((p, i, all) => i === 0 || p.distanceTo(all[i - 1]!) > 0.01);
    const path = new THREE.CurvePath<THREE.Vector3>();
    for (let i = 1; i < points.length; i++) path.add(new THREE.LineCurve3(points[i - 1]!, points[i]!));
    return { curve: path, geometry: new THREE.TubeGeometry(path as unknown as THREE.Curve<THREE.Vector3>, 64, 0.022, 6, false) };
  }, [from, to, seed]);
  useEffect(() => () => geometry.dispose(), [geometry]);

  const pulse = useRef<THREE.Mesh>(null);
  useFrame(({ clock }) => {
    if (!pulse.current) return;
    const speed = on ? 0.45 : 0.18;
    const t = (clock.elapsedTime * speed + (seed % 13) / 13) % 1;
    // Data flows from the switch towards the device.
    pulse.current.position.copy(curve.getPointAt(1 - t));
  });

  const color = on ? palette.accent : palette.cable;
  return (
    <group>
      <mesh geometry={geometry}>
        <meshStandardMaterial color={color} emissive={on ? palette.accent : "#000000"} emissiveIntensity={on ? 0.5 : 0} transparent={dim} opacity={dim ? 0.15 : 1} />
      </mesh>
      {animate && !dim ? (
        <mesh ref={pulse}>
          <sphereGeometry args={[on ? 0.06 : 0.045, 10, 10]} />
          <meshBasicMaterial color={on ? palette.accent : palette.ok} />
        </mesh>
      ) : null}
    </group>
  );
}
