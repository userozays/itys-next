"use client";

import { useFrame } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import * as THREE from "three";
import { doorOf, floorRoute, type OfficeLayout } from "@/lib/office-layout";

/*
 * The people in the office and what is on their screens. People are simple soft
 * figures made of capsules and spheres; they have no pointer handlers, so they never
 * catch a click meant for the device behind them. Materials and geometries are
 * shared, since a big floor has a hundred of them.
 */

const SKIN = ["#f1c7a5", "#e0ac83", "#c68a62", "#8d5a3b", "#f5d6bd", "#d79f7a"];
const HAIR = ["#2b1d14", "#5a3a22", "#a8732f", "#1c1c1c", "#d9b26a", "#8a8a8a", "#7a2f1f"];
const TOPS = [
  "#3b82f6",
  "#ef6f53",
  "#4f9a73",
  "#f2c230",
  "#8b5cf6",
  "#ec4899",
  "#14b8a6",
  "#f97316",
  "#64748b",
  "#f8fafc",
  "#1e3a5f",
];
const BOTTOMS = ["#2f3a4f", "#3d3d42", "#5b4636", "#1f2937", "#4b5563"];
const SHOES = "#2a2522";

/** A stable pick from a list: the same seed always dresses the same person. */
export function pick<T>(list: readonly T[], seed: number, salt = 0): T {
  const h = Math.imul(seed + 1, 2654435761) ^ Math.imul(salt + 7, 40503);
  return list[(h >>> 0) % list.length]!;
}

const materials = new Map<string, THREE.MeshStandardMaterial>();
function cloth(color: string, roughness = 0.85) {
  const key = `${color}|${roughness}`;
  let m = materials.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color, roughness });
    materials.set(key, m);
  }
  return m;
}

const geometries = new Map<string, THREE.BufferGeometry>();
function capsule(radius: number, length: number) {
  const key = `c${radius}|${length}`;
  let g = geometries.get(key);
  if (!g) {
    g = new THREE.CapsuleGeometry(radius, length, 4, 10);
    geometries.set(key, g);
  }
  return g;
}
function ball(radius: number) {
  const key = `s${radius}`;
  let g = geometries.get(key);
  if (!g) {
    g = new THREE.SphereGeometry(radius, 16, 12);
    geometries.set(key, g);
  }
  return g;
}

type Look = { skin: string; hair: string; top: string; bottom: string; long: boolean };
export function lookOf(seed: number): Look {
  return {
    skin: pick(SKIN, seed, 1),
    hair: pick(HAIR, seed, 2),
    top: pick(TOPS, seed, 3),
    bottom: pick(BOTTOMS, seed, 4),
    long: pick([false, false, true], seed, 5),
  };
}

/** Head with hair; the face looks along -z. */
function Head({ look, y }: { look: Look; y: number }) {
  return (
    <group position={[0, y, 0]}>
      <mesh geometry={ball(0.12)} material={cloth(look.skin, 0.7)} castShadow />
      <mesh
        geometry={ball(0.128)}
        material={cloth(look.hair, 0.9)}
        position={[0, 0.03, 0.03]}
        scale={[1, 0.9, 1]}
      />
      {look.long ? (
        <mesh
          geometry={capsule(0.1, 0.16)}
          material={cloth(look.hair, 0.9)}
          position={[0, -0.08, 0.07]}
        />
      ) : null}
    </group>
  );
}

/**
 * Someone sitting on a chair, facing -z, hands on the desk in front of them. The
 * origin is the middle of the chair, on the floor.
 */
export function SeatedPerson({ seed }: { seed: number }) {
  const look = lookOf(seed);
  const top = cloth(look.top);
  const bottom = cloth(look.bottom);
  // Some lean back, some lean in to the screen.
  const lean = pick([-0.12, -0.05, 0.02], seed, 6);
  return (
    <group>
      {[-0.1, 0.1].map((x) => (
        <group key={x} position={[x, 0, 0]}>
          {/* thigh, shin, shoe */}
          <mesh
            geometry={capsule(0.075, 0.3)}
            material={bottom}
            position={[0, 0.57, -0.14]}
            rotation-x={Math.PI / 2}
          />
          <mesh geometry={capsule(0.065, 0.36)} material={bottom} position={[0, 0.3, -0.33]} />
          <mesh
            geometry={capsule(0.05, 0.1)}
            material={cloth(SHOES)}
            position={[0, 0.05, -0.38]}
            rotation-x={Math.PI / 2}
          />
        </group>
      ))}
      <group position={[0, 0.56, 0.04]} rotation-x={lean}>
        <mesh geometry={capsule(0.17, 0.3)} material={top} position={[0, 0.3, 0]} castShadow />
        <Head look={look} y={0.7} />
        {[-1, 1].map((side) => (
          <group key={side} position={[side * 0.22, 0.44, 0]}>
            {/* upper arm down and forward, forearm onto the desk */}
            <mesh
              geometry={capsule(0.055, 0.2)}
              material={top}
              position={[0, -0.12, -0.06]}
              rotation-x={0.5}
            />
            <mesh
              geometry={capsule(0.048, 0.26)}
              material={top}
              position={[-side * 0.03, -0.22, -0.28]}
              rotation-x={Math.PI / 2 - 0.1}
            />
            <mesh
              geometry={ball(0.05)}
              material={cloth(look.skin, 0.7)}
              position={[-side * 0.05, -0.21, -0.45]}
            />
          </group>
        ))}
      </group>
    </group>
  );
}

/** The parts of a standing person that swing when they walk, by object name. */
const LIMBS = ["leg0", "leg1", "arm0", "arm1"] as const;

/** Someone standing, facing -z. A walker swings the legs and arms, found by name. */
export function StandingPerson({
  seed,
  holding,
}: {
  seed: number;
  /** A cup or a folder in the right hand. */
  holding?: "cup" | "folder";
}) {
  const look = lookOf(seed);
  const top = cloth(look.top);
  const bottom = cloth(look.bottom);
  return (
    <group>
      {[-0.1, 0.1].map((x, i) => (
        <group
          key={x}
          position={[x, 0.82, 0]}
          name={`leg${i}`}
        >
          <mesh geometry={capsule(0.075, 0.62)} material={bottom} position={[0, -0.4, 0]} castShadow />
          <mesh
            geometry={capsule(0.05, 0.1)}
            material={cloth(SHOES)}
            position={[0, -0.78, -0.05]}
            rotation-x={Math.PI / 2}
          />
        </group>
      ))}
      <mesh geometry={capsule(0.18, 0.34)} material={top} position={[0, 1.12, 0]} castShadow />
      <Head look={look} y={1.55} />
      {[-1, 1].map((side, i) => (
        <group
          key={side}
          position={[side * 0.24, 1.35, 0]}
          name={`arm${i}`}
        >
          <mesh geometry={capsule(0.055, 0.46)} material={top} position={[0, -0.27, 0]} />
          <mesh geometry={ball(0.05)} material={cloth(look.skin, 0.7)} position={[0, -0.56, 0]} />
          {holding && side === 1 ? (
            holding === "cup" ? (
              <mesh position={[0, -0.5, -0.07]}>
                <cylinderGeometry args={[0.04, 0.035, 0.1, 12]} />
                <meshStandardMaterial color="#ffffff" />
              </mesh>
            ) : (
              <mesh position={[0.03, -0.5, -0.02]}>
                <boxGeometry args={[0.03, 0.3, 0.22]} />
                <meshStandardMaterial color="#3b82f6" />
              </mesh>
            )
          ) : null}
        </group>
      ))}
    </group>
  );
}

const WALK_SPEED = 0.9; // metres a second
const WAIT = 3; // seconds at each end

/** The heading that turns a figure facing -z towards (dx, dz). */
const heading = (dx: number, dz: number) => Math.atan2(-dx, -dz);

/** Someone walking to and fro between two doors along the corridors. */
function Walker({
  route,
  seed,
  animate,
}: {
  route: [number, number][];
  seed: number;
  animate: boolean;
}) {
  const group = useRef<THREE.Group>(null);
  const path = useMemo(() => {
    const ends = [0];
    for (let i = 1; i < route.length; i++) {
      const [x1, z1] = route[i - 1]!;
      const [x2, z2] = route[i]!;
      ends.push(ends[i - 1]! + Math.hypot(x2 - x1, z2 - z1));
    }
    return { ends, length: ends[ends.length - 1]! };
  }, [route]);

  /** Where the walker is `d` metres along, and which way the route goes there. */
  const at = (d: number) => {
    let i = 1;
    while (i < route.length - 1 && path.ends[i]! < d) i++;
    const [x1, z1] = route[i - 1]!;
    const [x2, z2] = route[i]!;
    const span = path.ends[i]! - path.ends[i - 1]! || 1;
    const f = Math.min(1, Math.max(0, (d - path.ends[i - 1]!) / span));
    return { x: x1 + (x2 - x1) * f, z: z1 + (z2 - z1) * f, dx: x2 - x1, dz: z2 - z1 };
  };

  useFrame(({ clock }) => {
    const g = group.current;
    if (!g || path.length === 0) return;
    const walk = path.length / WALK_SPEED;
    const cycle = 2 * (walk + WAIT);
    const t = animate ? (clock.elapsedTime + seed * 4.3) % cycle : walk * 0.4;
    let d: number;
    let dir: 1 | -1;
    let moving = true;
    if (t < walk) [d, dir] = [t * WALK_SPEED, 1];
    else if (t < walk + WAIT) [d, dir, moving] = [path.length, 1, false];
    else if (t < 2 * walk + WAIT) [d, dir] = [path.length - (t - walk - WAIT) * WALK_SPEED, -1];
    else [d, dir, moving] = [0, -1, false];
    const p = at(d);
    const bob = moving ? Math.abs(Math.sin(t * 7)) * 0.03 : 0;
    g.position.set(p.x, bob, p.z);
    // Waiting at a door, they turn to face into the room.
    g.rotation.y = moving ? heading(p.dx * dir, p.dz * dir) : 0;
    const swing = moving ? Math.sin(t * 7) * 0.45 : 0;
    const turn = [swing, -swing, -swing * 0.8, swing * 0.8];
    LIMBS.forEach((name, i) => {
      const limb = g.getObjectByName(name);
      if (limb) limb.rotation.x = turn[i]!;
    });
  });

  return (
    <group ref={group}>
      <StandingPerson seed={seed} holding={pick([undefined, "cup", "folder"], seed, 8)} />
    </group>
  );
}

/**
 * A few people walking between rooms, out of one door, along the corridors (where
 * the cables run) and into another room, then back. With reduced motion they stand
 * still in the corridor.
 */
export function Walkers({ layout, animate }: { layout: OfficeLayout; animate: boolean }) {
  const routes = useMemo(() => {
    const rooms = layout.rooms.filter((r) => r.theme !== "system");
    const n = rooms.length;
    if (n < 2) return [];
    const count = Math.min(6, Math.ceil(n / 2) + 1);
    const result: { route: [number, number][]; seed: number }[] = [];
    for (let i = 0; i < count; i++) {
      const a = rooms[i % n]!;
      const b = rooms[(i + Math.ceil(n / 2) + Math.floor(i / n)) % n]!;
      if (a === b) continue;
      const da = doorOf(a);
      const db = doorOf(b);
      // Keep to one side of the corridor, so two walkers do not walk through each other.
      const side = i % 2 === 0 ? 0.35 : -0.35;
      const route = floorRoute(
        layout,
        { x: da.x, z: da.z - 0.6, roomKey: a.key },
        { x: db.x, z: db.z - 0.6, roomKey: b.key },
      ).map(([x, z]) => [x + side, z + side] as [number, number]);
      result.push({ route, seed: 101 + i * 17 });
    }
    return result;
  }, [layout]);
  return (
    <>
      {routes.map((r, i) => (
        <Walker key={i} route={r.route} seed={r.seed} animate={animate} />
      ))}
    </>
  );
}

/* What is on a screen: a few kinds of work, drawn once and shared. */
const SCREEN_KINDS = ["code", "sheet", "chart", "mail", "chat"] as const;
const screens = new Map<string, THREE.CanvasTexture>();

export function screenTexture(seed: number): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const kind = pick(SCREEN_KINDS, seed, 9);
  const cached = screens.get(kind);
  if (cached) return cached;
  const canvas = document.createElement("canvas");
  canvas.width = 160;
  canvas.height = 100;
  const c = canvas.getContext("2d")!;
  const rect = (color: string, x: number, y: number, w: number, h: number) => {
    c.fillStyle = color;
    c.fillRect(x, y, w, h);
  };
  if (kind === "code") {
    rect("#1e2433", 0, 0, 160, 100);
    rect("#2b3247", 0, 0, 26, 100);
    const colours = ["#7dd3fc", "#f9a8d4", "#a7f3d0", "#fde68a", "#c4b5fd"];
    for (let i = 0; i < 11; i++) {
      const indent = [0, 8, 8, 16, 16, 8, 0, 8, 16, 8, 0][i]!;
      rect(colours[i % colours.length]!, 32 + indent, 8 + i * 8, 20 + ((i * 37) % 70), 4);
    }
  } else if (kind === "sheet") {
    rect("#ffffff", 0, 0, 160, 100);
    rect("#1f8f4e", 0, 0, 160, 12);
    c.strokeStyle = "#d1d5db";
    for (let x = 0; x <= 160; x += 26) c.strokeRect(x, 12, 26, 88);
    for (let y = 12; y <= 100; y += 9) c.strokeRect(0, y, 160, 9);
    for (let i = 0; i < 9; i++) rect("#9ca3af", 30 + ((i * 26) % 104), 15 + i * 9, 16, 3);
  } else if (kind === "chart") {
    rect("#f8fafc", 0, 0, 160, 100);
    rect("#e2e8f0", 0, 0, 160, 12);
    [38, 55, 30, 70, 48, 62].forEach((h, i) => rect(i % 2 ? "#3b82f6" : "#60a5fa", 14 + i * 22, 92 - h, 14, h));
    c.strokeStyle = "#f97316";
    c.lineWidth = 3;
    c.beginPath();
    c.moveTo(14, 70);
    c.lineTo(60, 50);
    c.lineTo(100, 58);
    c.lineTo(146, 22);
    c.stroke();
  } else if (kind === "mail") {
    rect("#ffffff", 0, 0, 160, 100);
    rect("#2563eb", 0, 0, 160, 12);
    rect("#eff6ff", 0, 12, 52, 88);
    for (let i = 0; i < 8; i++) rect(i === 1 ? "#93c5fd" : "#cbd5e1", 4, 16 + i * 10, 44, 6);
    for (let i = 0; i < 7; i++) rect("#94a3b8", 58, 20 + i * 10, 90 - ((i * 23) % 40), 4);
  } else {
    rect("#f1f5f9", 0, 0, 160, 100);
    rect("#4f46e5", 0, 0, 34, 100);
    for (let i = 0; i < 5; i++) {
      const mine = i % 2 === 1;
      rect(mine ? "#a5b4fc" : "#ffffff", mine ? 90 : 42, 10 + i * 17, 60, 11);
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  screens.set(kind, texture);
  return texture;
}
