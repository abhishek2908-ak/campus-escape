/**
 * 3D campus layout, in metres. x = east, y = south (becomes Three.js z).
 *
 * Built from the Google Maps screenshots and the distances you gave:
 * Boys Hostel (10 blocks) → Academic Block 2 ≈ 1 km, → Academic Block 1 ≈ 2 km.
 * Real distances are compressed (about 0.3×) so a run takes 1½–3 minutes.
 * Academic Block 1, the lab complex and the main gate (VIT BHOPAL sign) are in the north-west.
 */
import { PickupDef, Rect, Zone } from '../game/campus-map';

export type Kind3 = 'hostel' | 'ab1' | 'ab2' | 'lab' | 'plain' | 'round' | 'shop' | 'cabin' | 'mess';

export interface Building3 extends Rect {
  id: string;
  label: string;
  kind: Kind3;
  floors: number;
  /** Centre, derived from the rect. */
  cx: number;
  cy: number;
}

export const FLOOR_H = 3.6;

export const WORLD3 = { minX: -420, maxX: 560, minY: -380, maxY: 200 };
export const START3 = { x: 140, y: -62 };
export const GATE3 = { x: -250, y: -380, halfW: 6 };

function bld(id: string, label: string, kind: Kind3, cx: number, cy: number, w: number, d: number, floors: number): Building3 {
  return { id, label, kind, floors, cx, cy, x: cx - w / 2, y: cy - d / 2, w, h: d };
}

export const BUILDINGS3: Building3[] = (() => {
  const list: Building3[] = [];
  let n = 1;
  for (const row of [-160, -95]) {
    for (const col of [200, 250, 300, 350, 400]) {
      list.push(bld(`hostel-${n}`, `Boys Hostel ${n}`, 'hostel', col, row, 40, 12, 5));
      n++;
    }
  }
  list.push(
    bld('ab2-a', 'Academic Block 2', 'ab2', -24, 0, 12, 22, 6),
    bld('ab2-b', 'Academic Block 2', 'ab2', 0, 0, 24, 22, 6),
    bld('ab2-c', 'Academic Block 2', 'ab2', 24, 0, 12, 22, 6),
    bld('mess', 'Makuri Mess', 'mess', 330, 0, 40, 26, 3),
    bld('round', 'Round Building', 'round', 110, 70, 40, 40, 3),
    bld('sq1', 'VIT Bhopal Square', 'plain', -95, -135, 34, 16, 4),
    bld('sq2', 'VIT Bhopal Square', 'plain', -45, -135, 34, 16, 4),
    bld('sq3', 'VIT Bhopal Square', 'plain', -70, -170, 30, 14, 5),
    bld('audi', 'Open Auditorium', 'plain', -300, -100, 46, 30, 3),
    bld('ab1-n1', 'Academic Block 1', 'ab1', -172.5, -285, 39, 14, 6),
    bld('ab1-n2', 'Academic Block 1', 'ab1', -127.5, -285, 39, 14, 6),
    bld('ab1-s1', 'Academic Block 1', 'ab1', -172.5, -215, 39, 14, 6),
    bld('ab1-s2', 'Academic Block 1', 'ab1', -127.5, -215, 39, 14, 6),
    bld('ab1-w1', 'Academic Block 1', 'ab1', -185, -266.5, 14, 23, 6),
    bld('ab1-w2', 'Academic Block 1', 'ab1', -185, -233.5, 14, 23, 6),
    bld('ab1-e1', 'Academic Block 1', 'ab1', -115, -265.5, 14, 25, 6),
    bld('ab1-e2', 'Academic Block 1', 'ab1', -115, -234.5, 14, 25, 6),
    bld('lab-a', 'Lab Complex', 'lab', -320, -215, 44, 24, 4),
    bld('lab-b', 'Lab Complex', 'lab', -320, -285, 44, 24, 4),
    bld('mayuri', 'Mayuri Fast Food', 'shop', -215, -170, 14, 10, 1),
    bld('cabin', 'Gate Cabin', 'cabin', -268, -362, 6, 6, 1),
  );
  return list;
})();

/**
 * Walk-through entrances. The ground floor is open (no collision); the floors above
 * bridge the gap so the building still looks solid from outside.
 * axis 'z' = you walk north–south through it, 'x' = east–west.
 */
export interface Entry3 {
  id: string;
  label: string;
  kind: Kind3;
  cx: number;
  cy: number;
  /** size across the opening and along the walking direction */
  w: number;
  d: number;
  floors: number;
  axis: 'x' | 'z';
}

export const ENTRIES3: Entry3[] = [
  { id: 'ab2-west-entry', label: 'AB2 Entry', kind: 'ab2', cx: -15, cy: 0, w: 6, d: 22, floors: 6, axis: 'z' },
  { id: 'ab2-east-entry', label: 'AB2 Entry', kind: 'ab2', cx: 15, cy: 0, w: 6, d: 22, floors: 6, axis: 'z' },
  { id: 'ab1-north-entry', label: 'AB1 Entry', kind: 'ab1', cx: -150, cy: -285, w: 6, d: 14, floors: 6, axis: 'z' },
  { id: 'ab1-south-entry', label: 'AB1 Entry', kind: 'ab1', cx: -150, cy: -215, w: 6, d: 14, floors: 6, axis: 'z' },
  { id: 'ab1-east-entry', label: 'AB1 Entry', kind: 'ab1', cx: -115, cy: -250, w: 6, d: 14, floors: 6, axis: 'x' },
];

export const WALLS3: Rect[] = [
  { x: -440, y: -400, w: 20, h: 620 },
  { x: 560, y: -400, w: 20, h: 620 },
  { x: -440, y: 200, w: 1020, h: 20 },
  { x: -440, y: -400, w: 184, h: 20 },
  { x: -244, y: -400, w: 804, h: 20 },
];

export const SOLIDS3: Rect[] = BUILDINGS3.map((b) => ({ x: b.x, y: b.y, w: b.w, h: b.h }));
export const OBSTACLES3: Rect[] = [...WALLS3, ...SOLIDS3];

export type RoadKind = 'road' | 'pad';
export interface Road extends Rect {
  kind: RoadKind;
}
export const ROADS3: Road[] = [
  { kind: 'road', x: -300, y: -65, w: 860, h: 10 },
  { kind: 'road', x: -254.5, y: -380, w: 9, h: 320 },
  { kind: 'road', x: -370, y: -254, w: 120, h: 8 },
  { kind: 'road', x: -250, y: -199, w: 190, h: 8 },
  { kind: 'road', x: 170, y: -128, w: 4, h: 68 },
  { kind: 'road', x: 430, y: -128, w: 4, h: 68 },
  { kind: 'pad', x: -42, y: -34, w: 84, h: 50 },
  { kind: 'pad', x: -112, y: -118, w: 84, h: 40 },
  { kind: 'pad', x: -200, y: -258, w: 20, h: 16 },
  { kind: 'pad', x: 175, y: -125, w: 250, h: 6 },
];

export const LAWNS: Rect[] = [
  { x: -246, y: -330, w: 42, h: 130 },
  { x: -250, y: -378, w: 70, h: 40 },
  { x: -50, y: 20, w: 100, h: 30 },
  { x: 180, y: -190, w: 250, h: 20 },
  { x: 200, y: -75, w: 220, h: 8 },
  { x: -150, y: -275, w: 56, h: 50 },
];

export const PICKUPS3: PickupDef[] = [
  { kind: 'cycle', x: -18, y: 30 },
  { kind: 'cycle', x: -6, y: 33 },
  { kind: 'cycle', x: 6, y: 33 },
  { kind: 'cycle', x: 18, y: 30 },
  { kind: 'cycle', x: 125, y: -52 },
  { kind: 'id', x: 330, y: -30 },
  { kind: 'id', x: -70, y: -120 },
  { kind: 'id', x: -222, y: -195 },
];

function zone(
  id: string, name: string, photo: string, blurb: string, guards: number,
  x: number, y: number, w: number, h: number,
): Zone {
  return { id, name, photo, blurb, guards, x, y, w, h, speed: 1, tint: null };
}

/** Guards per zone add up to exactly 70. */
export const ZONES3: Zone[] = [
  zone('hostel', 'Boys Hostel', 'zones/hostel-lane.jpg', 'Ten blocks, narrow alleys and plenty of eyes. Slip out quietly.', 11, 180, -190, 240, 120),
  zone('hostel-road', 'Hostel Road', 'zones3d/campus-road.jpg', 'The yellow-black kerb road that leads away from the hostels.', 4, 230, -80, 290, 40),
  zone('mess', 'Makuri Mess', 'zones/mess-court.jpg', 'Dinner crowd and guards on the prowl. Look for a spare ID.', 5, 280, -35, 100, 70),
  zone('round', 'Round Building', 'zones/basketball.jpg', 'Wide open ground around the round building. Fast, but exposed.', 3, 70, 40, 80, 60),
  zone('ab2', 'Academic Block 2', 'zones/academic-front.jpg', 'The brick-red block. Grab a cycle from the stand out front.', 6, -60, -45, 120, 90),
  zone('square', 'VIT Bhopal Square', 'zones/walkway.jpg', 'The square: three blocks, lots of corners to break line of sight.', 6, -120, -185, 100, 90),
  zone('audi', 'Open Auditorium', 'zones/gym-corridor.jpg', 'Big open building to the west. Watch the dark side.', 4, -340, -130, 80, 60),
  zone('r1-west', 'Main Road West', 'zones3d/campus-road.jpg', 'Long lit road. Fast but every guard can see you.', 4, -250, -95, 200, 60),
  zone('ab1', 'Academic Block 1', 'zones3d/ab1.jpg', 'Six floors of glowing windows around a courtyard. Guards everywhere.', 9, -215, -310, 130, 120),
  zone('lab', 'Lab Complex', 'zones3d/lab.jpg', 'Two glass lab blocks with a dark avenue between them.', 6, -350, -310, 95, 120),
  zone('mayuri', 'Mayuri Fast Food', 'zones/shake-shop.jpg', 'Midnight snacks, and a guard who saw your shorts.', 3, -240, -185, 50, 30),
  zone('r2', 'Road to the Gate', 'zones3d/dirt-road.jpg', 'Streetlights all the way up. The gate is at the far end.', 4, -275, -372, 50, 300),
  zone('gate', 'Main Gate', 'zones3d/gate.jpg', 'The VIT BHOPAL sign. Five guards stand between you and freedom.', 5, -300, -378, 100, 50),
];

export const GUARD_TOTAL3 = ZONES3.reduce((n, z) => n + z.guards, 0);
