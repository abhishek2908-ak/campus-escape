/**
 * Stylised top-down map of the campus, laid out in the order of the campus tour video.
 * Coordinates are world pixels (10 px ≈ 1 m for the on-screen distance read-out).
 */
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type BuildingStyle = 'hostel' | 'academic' | 'plain' | 'shed' | 'hall' | 'shop' | 'cabin';

export interface Building extends Rect {
  id: string;
  label: string;
  style: BuildingStyle;
}

export interface Zone extends Rect {
  id: string;
  name: string;
  blurb: string;
  /** Frame grabbed from the campus tour video (public/zones). */
  photo: string;
  /** Movement multiplier for anyone standing in the zone. */
  speed: number;
  /** Guards that start patrolling here. */
  guards: number;
  /** Ground tint drawn under the zone, or null for none. */
  tint: string | null;
}

export interface PickupDef {
  kind: 'cycle' | 'id';
  x: number;
  y: number;
}

export const WORLD = { w: 3200, h: 2000 };
export const PLAYER_START = { x: 230, y: 510 };

/** The opening in the east wall – walk through it to be free. */
export const GATE: Rect = { x: WORLD.w, y: 900, w: 40, h: 140 };

const T = 60;
export const WALLS: Rect[] = [
  { x: -T, y: -T, w: WORLD.w + 2 * T, h: T },
  { x: -T, y: WORLD.h, w: WORLD.w + 2 * T, h: T },
  { x: -T, y: 0, w: T, h: WORLD.h },
  { x: WORLD.w, y: 0, w: T, h: GATE.y },
  { x: WORLD.w, y: GATE.y + GATE.h, w: T, h: WORLD.h - (GATE.y + GATE.h) },
];

export const BUILDINGS: Building[] = [
  { id: 'hostel', label: 'Hostel Block', style: 'hostel', x: 140, y: 140, w: 760, h: 240 },
  { id: 'gym', label: 'Gym & Student Centre', style: 'plain', x: 1000, y: 140, w: 420, h: 240 },
  { id: 'academic', label: 'Academic Block', style: 'academic', x: 1560, y: 140, w: 900, h: 300 },
  { id: 'foodshed', label: 'Food Court Sheds', style: 'shed', x: 2600, y: 160, w: 420, h: 220 },
  { id: 'mess', label: 'Mess / Food Court', style: 'plain', x: 1000, y: 560, w: 460, h: 200 },
  { id: 'library', label: 'Library & Reading Hall', style: 'plain', x: 1620, y: 600, w: 560, h: 220 },
  { id: 'stationery', label: 'Stationery & Shakes', style: 'shop', x: 2360, y: 600, w: 300, h: 180 },
  { id: 'sportshall', label: 'Indoor Sports Hall', style: 'hall', x: 140, y: 1380, w: 700, h: 380 },
  { id: 'safal', label: 'Safal & Central Mart', style: 'shop', x: 1500, y: 1380, w: 480, h: 240 },
  { id: 'residential', label: 'Residential Block', style: 'hostel', x: 2160, y: 1400, w: 560, h: 320 },
  { id: 'cabin-n', label: 'Gate Cabin', style: 'cabin', x: 3000, y: 790, w: 160, h: 110 },
  { id: 'cabin-s', label: 'Gate Cabin', style: 'cabin', x: 3000, y: 1040, w: 160, h: 110 },
];

/** Bike racks – solid, tiny obstacles that make the cycle stand and parking a maze. */
export const RACKS: Rect[] = (() => {
  const racks: Rect[] = [];
  for (const y of [700, 770, 840]) {
    for (const x of [540, 640, 740, 840]) {
      racks.push({ x, y, w: 80, h: 18 });
    }
  }
  for (const y of [960, 1050]) {
    for (let i = 0; i < 4; i++) {
      racks.push({ x: 1030 + i * 130, y, w: 100, h: 30 });
    }
  }
  return racks;
})();

export const SOLIDS: Rect[] = [...BUILDINGS, ...RACKS];
export const OBSTACLES: Rect[] = [...WALLS, ...SOLIDS];

/** Guards per zone add up to exactly 70. */
export const ZONES: Zone[] = [
  { id: 'hostel-lane', name: 'Hostel Lane', photo: 'zones/hostel-lane.jpg', speed: 1, guards: 5, tint: null,
    blurb: 'Where the run begins. The blue hostel block watches you sneak out.', x: 140, y: 400, w: 760, h: 200 },
  { id: 'gym-corridor', name: 'Gym Corridor', photo: 'zones/gym-corridor.jpg', speed: 1, guards: 4, tint: null,
    blurb: 'Open stairwells and long corridors. Nowhere to hide.', x: 1000, y: 400, w: 420, h: 140 },
  { id: 'cycle-stand', name: 'Cycle Stand', photo: 'zones/cycle-stand.jpg', speed: 0.6, guards: 5, tint: 'rgba(60,60,70,0.28)',
    blurb: 'Hundreds of bicycles. Slow going – grab a cycle for a speed boost.', x: 520, y: 660, w: 400, h: 240 },
  { id: 'basketball', name: 'Basketball Court', photo: 'zones/basketball.jpg', speed: 1, guards: 4, tint: 'rgba(190,90,75,0.55)',
    blurb: 'Wide open court. Fast, but everyone can see you.', x: 140, y: 660, w: 340, h: 240 },
  { id: 'mess-court', name: 'Mess Court', photo: 'zones/mess-court.jpg', speed: 1, guards: 5, tint: null,
    blurb: 'Lunch crowd and guards on the prowl. Look for a spare ID.', x: 1000, y: 770, w: 460, h: 130 },
  { id: 'library-front', name: 'Library Front', photo: 'zones/library-front.jpg', speed: 1, guards: 4, tint: null,
    blurb: 'Quiet zone – except for the shouting.', x: 1620, y: 830, w: 560, h: 110 },
  { id: 'parking', name: 'Two-Wheeler Parking', photo: 'zones/parking.jpg', speed: 0.8, guards: 4, tint: 'rgba(200,70,70,0.22)',
    blurb: 'Rows of bikes under the red roof. Squeeze through the gaps.', x: 1000, y: 920, w: 560, h: 200 },
  { id: 'walkway', name: 'Green Walkway', photo: 'zones/walkway.jpg', speed: 1.15, guards: 6, tint: 'rgba(230,215,170,0.8)',
    blurb: 'The covered walkway to the gate. Fast, straight and very exposed.', x: 1600, y: 960, w: 1100, h: 90 },
  { id: 'academic-front', name: 'Academic Block', photo: 'zones/academic-front.jpg', speed: 1, guards: 8, tint: null,
    blurb: 'The big brick-red block. The most guards on campus.', x: 1560, y: 450, w: 900, h: 130 },
  { id: 'food-court', name: 'Food Court', photo: 'zones/food-court.jpg', speed: 1, guards: 3, tint: null,
    blurb: 'Red sheds, dustbins and a lot of hungry witnesses.', x: 2600, y: 400, w: 420, h: 220 },
  { id: 'shake-shop', name: 'Shake Shop', photo: 'zones/shake-shop.jpg', speed: 1, guards: 3, tint: null,
    blurb: 'Even the milkshake guy saw your shorts.', x: 2360, y: 800, w: 300, h: 120 },
  { id: 'sports-hall', name: 'Sports Hall', photo: 'zones/sports-hall.jpg', speed: 1, guards: 3, tint: null,
    blurb: 'Annual Sports Fest banners everywhere. You are the main event.', x: 140, y: 1250, w: 700, h: 120 },
  { id: 'main-road', name: 'Main Road', photo: 'zones/main-road.jpg', speed: 1.1, guards: 4, tint: null,
    blurb: 'Smooth tarmac – the fastest way across campus.', x: 0, y: 1100, w: 3000, h: 130 },
  { id: 'safal-plaza', name: 'Safal & Central Mart', photo: 'zones/safal-plaza.jpg', speed: 1, guards: 4, tint: null,
    blurb: 'Snacks, stationery and a spare ID if you are lucky.', x: 1500, y: 1630, w: 600, h: 140 },
  { id: 'residential', name: 'Residential Lane', photo: 'zones/residential.jpg', speed: 1, guards: 3, tint: null,
    blurb: 'The back lane behind the residential blocks.', x: 2160, y: 1730, w: 520, h: 150 },
  { id: 'gate', name: 'Main Gate', photo: 'zones/gate.jpg', speed: 1, guards: 5, tint: 'rgba(80,200,120,0.18)',
    blurb: 'The gate is right there. Five guards say otherwise.', x: 2700, y: 880, w: 300, h: 200 },
];

export const GUARD_TOTAL = ZONES.reduce((n, z) => n + z.guards, 0);

export const PICKUPS: PickupDef[] = [
  { kind: 'cycle', x: 600, y: 737 },
  { kind: 'cycle', x: 820, y: 737 },
  { kind: 'cycle', x: 580, y: 806 },
  { kind: 'cycle', x: 860, y: 876 },
  { kind: 'id', x: 1700, y: 885 },
  { kind: 'id', x: 1200, y: 835 },
  { kind: 'id', x: 1750, y: 1690 },
];

/** Decor only: roads, pavements, courts. */
export const ROADS: Rect[] = [{ x: 0, y: 1100, w: 3000, h: 130 }];
export const PAVEMENTS: Rect[] = [
  { x: 900, y: 140, w: 100, h: 960 },
  { x: 1470, y: 140, w: 110, h: 960 },
  { x: 140, y: 380, w: 2880, h: 20 },
  { x: 1600, y: 960, w: 1100, h: 90 },
  { x: 2700, y: 900, w: 460, h: 140 },
];
export const COURT: Rect = { x: 150, y: 680, w: 320, h: 200 };
