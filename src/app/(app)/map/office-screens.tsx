"use client";

import * as THREE from "three";

/*
 * What is on a screen in use: a few kinds of work (code, a spreadsheet, a chart,
 * e-mail, chat), drawn once on a canvas and shared by every screen of that kind.
 */

/** A stable pick from a list: the same seed always dresses the same person. */
export function pick<T>(list: readonly T[], seed: number, salt = 0): T {
  const h = Math.imul(seed + 1, 2654435761) ^ Math.imul(salt + 7, 40503);
  return list[(h >>> 0) % list.length]!;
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
