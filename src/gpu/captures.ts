import { GLASS_FIELD as field, GLASS_WORDS } from './glass-list.ts';
import type { Plan } from './plan.ts';

export type Region = [left: number, top: number, right: number, bottom: number];

// The fifth mip spans 32 pixels. Leave room for the bicubic taps, all five tent
// filters and rounding when an odd-sized level is halved.
const TILE = 32;
const MARGIN = 6 * TILE;

const area = (r: Region) => (r[2] - r[0]) * (r[3] - r[1]);

function merge(regions: Region[], box: Region) {
  for (let i = 0; i < regions.length;) {
    const r = regions[i]!;
    const union: Region = [Math.min(box[0], r[0]), Math.min(box[1], r[1]), Math.max(box[2], r[2]), Math.max(box[3], r[3])];
    // One extra draw and copy per mip can cost more than filtering the gap.
    const apart = box[0] > r[2] || box[1] > r[3] || box[2] < r[0] || box[3] < r[1];
    if (apart && area(union) > 1.5 * (area(box) + area(r))) {
      i++;
      continue;
    }
    box = union;
    regions.splice(i, 1);
    i = 0;
  }
  regions.push(box);
}

export function captures(plan: Plan, data: Float32Array, width: number, height: number, ppp: number, pass?: Plan['passes'][number]): Region[] {
  const regions: Region[] = [];
  function add(index: number) {
    const at = index * GLASS_WORDS;
    const x = data[at]!, y = data[at + 1]!, right = data[at + 2]!, bottom = data[at + 3]!;
    // Use the unclipped quad: a clipped lens can still sample its original centre and shadow.
    const half = Math.max(right - x, bottom - y) * .5;
    const shrink = half * Math.max(0, 1 / Math.max(.05, data[at + field.magnify]!) - 1);
    const dispersion = Math.abs(data[at + field.dispersion]!);
    const side = Math.max(1, Math.abs(1 - data[at + field.tint]!));
    const corner = data[at + field.tint + 1]!;
    const bend = (Math.abs(data[at + field.outerAmount]!) + side * (Math.abs(data[at + field.innerAmount]!)
      + Math.abs(data[at + field.pinch]!) * (1 + .3 * dispersion * Math.abs(corner)))) *
      (1 + dispersion * Math.abs(1 - corner));
    const pad = MARGIN + shrink + bend + Math.abs(data[at + field.innerHeight]!) * .8 + 6 * ppp;
    merge(regions, [
      Math.max(0, Math.floor((x - pad) / TILE) * TILE),
      Math.max(0, Math.floor((y - pad) / TILE) * TILE),
      Math.min(width, Math.ceil((right + pad) / TILE) * TILE),
      Math.min(height, Math.ceil((bottom + pad) / TILE) * TILE),
    ]);
  }
  if (pass) {
    for (const run of pass.runs) {
      if (run.glass) for (let i = run.start; i < run.start + run.count; i++) add(plan.glassOrder[i]!);
    }
  } else {
    for (const index of plan.glassOrder) add(index);
  }
  return regions;
}

// Each external image upload can synchronize with its producer. Use one crop even for disjoint lenses.
export function envelope(regions: Region[]): Region {
  let [x, y, right, bottom] = regions[0]!;
  for (let i = 1; i < regions.length; i++) {
    const r = regions[i]!;
    x = Math.min(x, r[0]);
    y = Math.min(y, r[1]);
    right = Math.max(right, r[2]);
    bottom = Math.max(bottom, r[3]);
  }
  return [x, y, right, bottom];
}

export function mipRect([x, y, right, bottom]: Region, level: number): Region {
  const left = x >> level, top = y >> level;
  return [left, top, Math.max(1, right >> level), Math.max(1, bottom >> level)];
}
