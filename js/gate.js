// Builds a gateway: a wall with an opening (square or arched), optional
// battlements along the top, an optional fill across the opening, an optional
// picture on the front, and a pair of player-statue guards standing in front.
//
// The gate faces south (+Z). Block x runs west to east along the wall, y up,
// z from the back of the wall towards the front.

import { buildStatue, mainHandTip, POSES } from './statue.js';

// Approximate colours, for the previews.
export const WALL_BLOCKS = {
    'minecraft:stone_bricks': [122, 121, 122],
    'minecraft:cobblestone': [127, 127, 127],
    'minecraft:deepslate_bricks': [70, 70, 71],
    'minecraft:polished_blackstone_bricks': [48, 42, 49],
    'minecraft:bricks': [150, 97, 83],
    'minecraft:sandstone': [216, 203, 155],
    'minecraft:quartz_block': [235, 229, 222],
    'minecraft:oak_planks': [162, 130, 78]
};

export const FILL_BLOCKS = {
    iron_bars: { id: 'minecraft:iron_bars', color: [140, 140, 140] },
    oak_fence: { id: 'minecraft:oak_fence', color: [162, 130, 78] },
    glass: { id: 'minecraft:glass_pane', color: [200, 220, 230] }
};

const GUARD_GAP = 2;

/**
 * @param {object} options
 * @param {number} options.width       wall width in blocks
 * @param {number} options.height      wall height, not counting battlements
 * @param {number} options.thickness   wall thickness
 * @param {string} options.wallBlock   a key of WALL_BLOCKS
 * @param {{width:number, height:number, arched:boolean}} options.opening
 * @param {string} options.fill        'none' or a key of FILL_BLOCKS
 * @param {boolean} options.battlements
 * @param {((x: number, yFromTop: number) => number) | null} options.pictureAt
 *        0xRRGGBB for a spot on the wall's front, or -1 to leave it plain
 * @param {{skin:object, statue:object, mirror:boolean, facing:'out'|'each-other'} | null} options.guards
 * @returns {{sizeX:number, sizeY:number, sizeZ:number, voxels:Int32Array, names:string[], warning:string}}
 *          [x, y, z, value] quadruples: value >= 0 is a colour (0xRRGGBB) to
 *          match to blocks, value < 0 is the named block names[-value - 1]
 */
export function buildGate(options) {
    const { width: W, height: H, thickness: T, wallBlock, fill, battlements, pictureAt, guards } = options;
    const ow = Math.min(options.opening.width, W - 2);
    const oh = Math.min(options.opening.height, H);
    const names = [];
    const named = (id) => {
        let i = names.indexOf(id);
        if (i < 0) i = names.push(id) - 1;
        return -(i + 1);
    };
    const wall = named(wallBlock);
    const fillBlock = FILL_BLOCKS[fill] ? named(FILL_BLOCKS[fill].id) : null;
    const out = [];
    let warning = '';

    // The opening, centred along the wall. An arched top is a half circle as
    // wide as the opening.
    const cx = W / 2;
    const r = ow / 2;
    const inOpening = (x, y) => {
        const dx = x + 0.5 - cx;
        const cy = y + 0.5;
        if (Math.abs(dx) >= r || cy >= oh) return false;
        if (!options.opening.arched || cy < oh - r) return true;
        return dx * dx + (cy - (oh - r)) ** 2 < r * r;
    };

    const fillZ = Math.floor(T / 2);
    for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
            if (inOpening(x, y)) {
                if (fillBlock !== null) out.push(x, y, fillZ, fillBlock);
                continue;
            }
            for (let z = 0; z < T; z++) {
                let value = wall;
                if (z === T - 1 && pictureAt) {
                    const c = pictureAt(x, H - 1 - y);
                    if (c >= 0) value = c;
                }
                out.push(x, y, z, value);
            }
        }
    }

    // Battlements: two blocks up, two blocks gap, with a merlon at each end.
    if (battlements) {
        const pattern = (x) => {
            const fromEdge = Math.min(x, W - 1 - x);
            return fromEdge % 4 < 2;
        };
        for (let x = 0; x < W; x++) {
            if (!pattern(x)) continue;
            for (let y = H; y < H + 2; y++) for (let z = 0; z < T; z++) out.push(x, y, z, wall);
        }
    }

    // Guards stand in front of the wall either side of the opening, facing out
    // or turned to face each other across it. The left guard is placed with its
    // centre (between the feet) at guardX; the right guard is its mirror image
    // across the middle of the wall (or, facing out, the same statue moved over).
    if (guards) {
        const s = guards.statue.scale;
        const facing = guards.facing === 'each-other';
        let guardX = Math.floor(cx - r) - GUARD_GAP - (facing ? 3 : 8) * s;
        let statueOptions = guards.statue;
        if (guards.statue.pose === 'crossed' && facing) {
            // Facing each other, each guard holds its sword forward and up at
            // the other; stand them so the tips just meet over the middle.
            const joints = { rightArm: { pitch: 70 }, leftArm: { pitch: 15 } };
            const tip = mainHandTip(guards.statue, joints);
            if (tip) guardX = Math.ceil(cx - tip[2] * s);
            statueOptions = { ...guards.statue, joints };
        } else if (guards.statue.pose === 'crossed') {
            // Lean the upright sword in just far enough that its tip reaches
            // the middle (a touch past, so the two tips overlap and touch).
            const target = (cx - guardX) / s + 0.25;
            const jointsFor = (roll) => ({ ...POSES.crossed, leftArm: { ...POSES.crossed.leftArm, roll } });
            const tipX = (roll) => mainHandTip(guards.statue, jointsFor(roll))?.[0] ?? 0;
            // Rolling the arm the negative way leans the blade towards +x, the middle.
            let lo = -90;
            let hi = 0;
            for (let i = 0; i < 30; i++) {
                const mid = (lo + hi) / 2;
                if (tipX(mid) < target) hi = mid;
                else lo = mid;
            }
            statueOptions = { ...guards.statue, joints: jointsFor(lo) };
            if (tipX(-90) < target - 0.5) {
                warning = 'The opening is too wide for the guards\' swords to meet. Make it narrower or the guards bigger.';
            }
        }
        // Facing each other, the left guard turns to face east (+x), into the gateway.
        const statue = buildStatue(guards.skin, statueOptions, { tilt: 0, turn: facing ? -90 : 0, spin: 0 });
        const { voxels, origin } = statue;
        const z0 = T + 1;
        const left = guardX - origin[0];
        // Crossed swords, and guards facing each other, only work as a mirrored pair.
        const mirror = guards.mirror || facing || guards.statue.pose === 'crossed';
        for (let i = 0; i < voxels.length; i += 4) {
            const [x, y, z, c] = [voxels[i], voxels[i + 1], voxels[i + 2], voxels[i + 3]];
            // Statue blocks named by the statue (armour) get our own numbering.
            const value = c < 0 ? named(statue.names[-c - 1]) : c;
            out.push(left + x, y, z0 + z, value);
            out.push(mirror ? W - 1 - (left + x) : W - 2 * guardX + left + x, y, z0 + z, value);
        }
    }

    // Where two things land on the same block (the sword tips), keep the last.
    const seen = new Map();
    for (let i = 0; i < out.length; i += 4) seen.set(`${out[i]},${out[i + 1]},${out[i + 2]}`, i);
    if (seen.size * 4 < out.length) {
        const kept = [];
        for (const i of seen.values()) kept.push(out[i], out[i + 1], out[i + 2], out[i + 3]);
        out.length = 0;
        out.push(...kept);
    }

    // Shift so everything starts at 0,0,0.
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < out.length; i += 4) {
        for (let k = 0; k < 3; k++) {
            min[k] = Math.min(min[k], out[i + k]);
            max[k] = Math.max(max[k], out[i + k]);
        }
    }
    const voxels = new Int32Array(out);
    for (let i = 0; i < voxels.length; i += 4) {
        for (let k = 0; k < 3; k++) voxels[i + k] -= min[k];
    }
    return {
        sizeX: max[0] - min[0] + 1,
        sizeY: max[1] - min[1] + 1,
        sizeZ: max[2] - min[2] + 1,
        voxels,
        names,
        warning
    };
}
