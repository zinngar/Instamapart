// Builds a 3D statue of a Minecraft player from a skin.
//
// The model is worked out in skin pixels (the player is 32 pixels tall, feet
// at y = 0, facing south / +Z, the player's right arm on the -X side). Each
// block of the statue is mapped back into the model to find which part it is
// in and which skin pixel colours it, the same inverse mapping the picture
// shapes use, so posed and rotated parts never have holes.
//
// The armour, weapon and shield looks are simple designs of our own, coloured
// by material, not copies of the game's textures.

import { rotationMatrix } from './voxelize.js';

const rad = (deg) => deg * Math.PI / 180;

function multiply(a, b) {
    const out = [];
    for (let r = 0; r < 3; r++) {
        for (let c = 0; c < 3; c++) {
            out[r * 3 + c] = a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c];
        }
    }
    return out;
}
const rotX = (t) => [1, 0, 0, 0, Math.cos(t), -Math.sin(t), 0, Math.sin(t), Math.cos(t)];
const rotY = (t) => [Math.cos(t), 0, Math.sin(t), 0, 1, 0, -Math.sin(t), 0, Math.cos(t)];
const rotZ = (t) => [Math.cos(t), -Math.sin(t), 0, Math.sin(t), Math.cos(t), 0, 0, 0, 1];
const apply = (m, v) => [
    m[0] * v[0] + m[1] * v[1] + m[2] * v[2],
    m[3] * v[0] + m[4] * v[1] + m[5] * v[2],
    m[6] * v[0] + m[7] * v[1] + m[8] * v[2]
];
const applyInverse = (m, v) => [
    m[0] * v[0] + m[3] * v[1] + m[6] * v[2],
    m[1] * v[0] + m[4] * v[1] + m[7] * v[2],
    m[2] * v[0] + m[5] * v[1] + m[8] * v[2]
];

// Joint angles in degrees. pitch swings a limb forward, roll lifts it out to
// the side, yaw turns it (positive towards the statue's left).
export const POSES = {
    standing: {},
    walking: { rightArm: { pitch: 30 }, leftArm: { pitch: -30 }, rightLeg: { pitch: -25 }, leftLeg: { pitch: 25 } },
    waving: { rightArm: { pitch: 10, roll: 150 }, leftArm: { roll: 5 } },
    attacking: { rightArm: { pitch: 160, roll: 10 }, leftArm: { pitch: 25 }, rightLeg: { pitch: 15 }, leftLeg: { pitch: -15 } },
    victory: { rightArm: { roll: 150 }, leftArm: { roll: 150 } },
    aiming: { rightArm: { pitch: 90, yaw: 20 }, leftArm: { pitch: 90, yaw: -35 } },
    zombie: { rightArm: { pitch: 90 }, leftArm: { pitch: 90 } },
    sitting: { rightArm: { pitch: 20 }, leftArm: { pitch: 20 }, rightLeg: { pitch: 90, roll: 5 }, leftLeg: { pitch: 90, roll: 5 } }
};

export const ARMOUR_COLORS = {
    chainmail: [150, 150, 155],
    iron: [205, 205, 205],
    gold: [236, 200, 60],
    diamond: [92, 219, 213],
    netherite: [74, 64, 66]
};

export const TOOL_COLORS = {
    wood: [150, 116, 65],
    stone: [128, 128, 128],
    iron: [216, 216, 216],
    gold: [250, 214, 60],
    diamond: [75, 227, 212],
    netherite: [70, 60, 62]
};

const HANDLE = [92, 64, 32];
const STRING = [220, 220, 220];
const TRIDENT = [58, 150, 140];
const SHIELD_WOOD = [150, 112, 66];
const SHIELD_RIM = [170, 170, 175];

// --- Skin ---------------------------------------------------------------------

// Where each face of a box sits on the skin, for a box w wide, h tall, d deep
// whose texture starts at (u, v).
function faceRects(u, v, w, h, d) {
    return {
        top: [u + d, v],
        bottom: [u + d + w, v],
        right: [u, v + d],
        front: [u + d, v + d],
        left: [u + d + w, v + d],
        back: [u + 2 * d + w, v + d]
    };
}

function pixel(skin, x, y) {
    if (x < 0 || y < 0 || x >= skin.width || y >= skin.height) return null;
    const i = (y * skin.width + x) * 4;
    return [skin.data[i], skin.data[i + 1], skin.data[i + 2], skin.data[i + 3]];
}

// Slim (Alex-style) skins leave this pixel of the right arm empty.
export function looksSlim(skin) {
    return skin.height === 64 && pixel(skin, 54, 20)[3] === 0;
}

// A plain mannequin, so there is something to see before a skin is loaded.
export function mannequinSkin() {
    const width = 64;
    const height = 64;
    const data = new Uint8ClampedArray(width * height * 4);
    const skin = { width, height, data };
    const paint = (u, v, w, h, d, colorAt) => {
        const rects = faceRects(u, v, w, h, d);
        for (const [face, [rx, ry]] of Object.entries(rects)) {
            const fw = face === 'left' || face === 'right' ? d : w;
            const fh = face === 'top' || face === 'bottom' ? d : h;
            for (let y = 0; y < fh; y++) {
                for (let x = 0; x < fw; x++) {
                    const c = colorAt(face, x, y);
                    const i = ((ry + y) * width + rx + x) * 4;
                    data.set([...c, 255], i);
                }
            }
        }
    };
    const SKIN = [214, 166, 125];
    const HAIR = [88, 60, 34];
    const SHIRT = [64, 152, 168];
    const PANTS = [56, 64, 140];
    const SHOES = [70, 70, 74];
    paint(0, 0, 8, 8, 8, (face, x, y) => {
        if (face === 'top' || face === 'back' || (face !== 'bottom' && y < 2)) return HAIR;
        if ((face === 'left' || face === 'right') && y < 3) return HAIR;
        if (face === 'front' && y === 4 && (x === 1 || x === 6)) return [240, 240, 240];
        if (face === 'front' && y === 4 && (x === 2 || x === 5)) return [60, 80, 160];
        if (face === 'front' && y === 6 && x >= 3 && x <= 4) return [150, 96, 80];
        return SKIN;
    });
    paint(16, 16, 8, 12, 4, () => SHIRT);
    for (const [u, v] of [[40, 16], [32, 48]]) {
        paint(u, v, 4, 12, 4, (face, x, y) => (face === 'top' || (face !== 'bottom' && y < 4) ? SHIRT : SKIN));
    }
    for (const [u, v] of [[0, 16], [16, 48]]) {
        paint(u, v, 4, 12, 4, (face, x, y) => (face === 'bottom' || (face !== 'top' && y >= 9) ? SHOES : PANTS));
    }
    return skin;
}

// --- Model parts ----------------------------------------------------------------

function makePart(name, box, pivot, angles, side) {
    const { pitch = 0, roll = 0, yaw = 0 } = angles ?? {};
    const m = multiply(rotY(rad(yaw)), multiply(rotZ(rad(side * roll)), rotX(rad(-pitch))));
    return {
        name, box, pivot, m,
        // Model point -> this part's unposed space.
        toLocal: (p) => {
            const q = applyInverse(m, [p[0] - pivot[0], p[1] - pivot[1], p[2] - pivot[2]]);
            return [q[0] + pivot[0], q[1] + pivot[1], q[2] + pivot[2]];
        },
        toModel: (q) => {
            const p = apply(m, [q[0] - pivot[0], q[1] - pivot[1], q[2] - pivot[2]]);
            return [p[0] + pivot[0], p[1] + pivot[1], p[2] + pivot[2]];
        }
    };
}

// Box in model space around a posed part, so most empty space is skipped fast.
function modelBounds(part, b, grow = 0) {
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    for (const x of [b[0] - grow, b[3] + grow]) for (const y of [b[1] - grow, b[4] + grow]) for (const z of [b[2] - grow, b[5] + grow]) {
        const c = part.toModel([x, y, z]);
        for (let i = 0; i < 3; i++) {
            min[i] = Math.min(min[i], c[i]);
            max[i] = Math.max(max[i], c[i]);
        }
    }
    return [...min, ...max];
}

const near = (p, b) => p[0] >= b[0] && p[0] <= b[3] && p[1] >= b[1] && p[1] <= b[4] && p[2] >= b[2] && p[2] <= b[5];

const inside = (q, b, grow = 0) =>
    q[0] >= b[0] - grow && q[0] < b[3] + grow &&
    q[1] >= b[1] - grow && q[1] < b[4] + grow &&
    q[2] >= b[2] - grow && q[2] < b[5] + grow;

// Colour of the skin at the surface nearest to q, inside a part's box.
function texel(skin, part, q) {
    const [x0, y0, z0, x1, y1, z1] = part.box;
    const w = x1 - x0, h = y1 - y0, d = z1 - z0;
    const dist = {
        right: q[0] - x0, left: x1 - q[0],
        bottom: q[1] - y0, top: y1 - q[1],
        back: q[2] - z0, front: z1 - q[2]
    };
    let face = 'front';
    for (const f in dist) if (dist[f] < dist[face]) face = f;
    const clamp = (v, n) => Math.max(0, Math.min(n - 1, Math.floor(v)));
    let fx = clamp(q[0] - x0, w);
    const fy = clamp(y1 - q[1], h);
    const fz = clamp(q[2] - z0, d);
    // Old 64x32 skins have no left arm or leg: those copy the right ones, mirrored.
    if (part.mirror) {
        fx = w - 1 - fx;
        if (face === 'left') face = 'right';
        else if (face === 'right') face = 'left';
    }
    const at = {
        front: [fx, fy], back: [w - 1 - fx, fy],
        right: [fz, fy], left: [d - 1 - fz, fy],
        top: [fx, fz], bottom: [fx, d - 1 - fz]
    }[face];
    for (const uv of [part.overlay, part.uv]) {
        if (!uv) continue;
        const [rx, ry] = faceRects(uv[0], uv[1], w, h, d)[face];
        const c = pixel(skin, rx + at[0], ry + at[1]);
        if (c && (c[3] > 128 || uv === part.uv)) return c;
    }
    return [0, 0, 0, 255];
}

// --- Held items ---------------------------------------------------------------

// Items are 16x16 sprites, handle towards the bottom left, held with the
// grip pixel in the hand. Each returns a Map of "x,y" -> colour.
function sprite(type, material) {
    const px = new Map();
    const set = (x, y, c) => { if (x >= 0 && x < 16 && y >= 0 && y < 16) px.set(`${x},${y}`, c); };
    const main = TOOL_COLORS[material] ?? TOOL_COLORS.iron;
    const light = main.map((c) => Math.min(255, c * 1.2 + 20));
    const dark = main.map((c) => c * 0.7);
    if (type === 'sword') {
        for (let t = 0; t < 10; t++) {
            set(6 + t, 9 - t, main);
            if (t < 9) set(7 + t, 9 - t, light);
        }
        for (const [x, y] of [[3, 8], [4, 9], [5, 10], [6, 11], [7, 12]]) set(x, y, dark);
        for (const [x, y] of [[4, 11], [3, 12], [2, 13]]) set(x, y, HANDLE);
        set(1, 14, dark);
        return { px, grip: [3, 12] };
    }
    if (type === 'axe' || type === 'pickaxe') {
        const top = type === 'axe' ? 9 : 10;
        for (let t = 0; t <= top; t++) set(2 + t, 13 - t, HANDLE);
        if (type === 'axe') {
            for (let y = 1; y <= 6; y++) for (let x = 8; x <= 10; x++) set(x, y, main);
            for (let y = 0; y <= 7; y++) for (let x = 11; x <= 12; x++) set(x, y, light);
        } else {
            for (let k = -4; k <= 4; k++) set(10 + k, 5 + k, main);
            for (let k = -3; k <= 3; k++) set(10 + k, 4 + k, light);
            set(6, 2, dark);
            set(14, 10, dark);
        }
        return { px, grip: [3, 12] };
    }
    if (type === 'bow') {
        for (let a = 0; a <= 90; a += 3) {
            set(Math.round(3 + 10 * Math.sin(rad(a))), Math.round(12 - 10 * Math.cos(rad(a))), TOOL_COLORS.wood);
        }
        for (let t = 0; t <= 10; t++) set(3 + t, 2 + t, STRING);
        return { px, grip: [10, 5] };
    }
    if (type === 'trident') {
        for (let t = 0; t < 10; t++) set(1 + t, 14 - t, TRIDENT);
        const tip = TRIDENT.map((c) => Math.min(255, c * 1.3));
        for (const [x, y] of [[8, 3], [9, 4], [10, 5], [11, 6], [12, 7],
            [9, 2], [10, 1], [11, 4], [12, 3], [13, 2], [14, 1], [15, 0], [13, 6], [14, 5], [15, 4]]) set(x, y, tip);
        return { px, grip: [3, 12] };
    }
    return null;
}

// --- Armour -------------------------------------------------------------------

function armourShells(parts, pieces) {
    const shells = [];
    const { head, body, rightArm, leftArm, rightLeg, leftLeg } = parts;
    if (pieces.helmet) {
        // Open at the front so the face shows.
        shells.push({ part: head, mask: (q) => q[1] >= 24 && !(q[2] > 4 && q[1] < 30 && q[0] >= -3 && q[0] < 3) });
    }
    if (pieces.chestplate) {
        shells.push({ part: body, mask: (q) => q[1] >= 12 });
        for (const arm of [rightArm, leftArm]) shells.push({ part: arm, mask: (q) => q[1] >= 16 });
    }
    if (pieces.boots) {
        for (const leg of [rightLeg, leftLeg]) shells.push({ part: leg, mask: (q) => q[1] < 4 });
    }
    if (pieces.leggings) {
        for (const leg of [rightLeg, leftLeg]) shells.push({ part: leg, mask: (q) => q[1] >= 4 });
        shells.push({ part: body, mask: (q) => q[1] < 15 });
    }
    return shells;
}

// Light pattern so armour isn't one flat colour: darker trim along the
// edges and chainmail links in a checkerboard.
function armourColor(color, material, q, box) {
    const near = (v, a, b) => v - a < 1 || b - v < 1;
    const edges = [near(q[0], box[0] - 1, box[3] + 1), near(q[1], box[1] - 1, box[4] + 1), near(q[2], box[2] - 1, box[5] + 1)]
        .filter(Boolean).length;
    let shade = edges >= 2 ? 0.8 : 1;
    const [ix, iy, iz] = q.map(Math.floor);
    if (material === 'chainmail' && (ix + iy + iz) % 2) shade *= 0.65;
    return color.map((c) => Math.min(255, c * shade));
}

// --- Building -------------------------------------------------------------------

/**
 * @param {{width:number, height:number, data:Uint8ClampedArray}} skin  64x64 or old 64x32 skin
 * @param {object} options
 * @param {boolean} options.slim         3-pixel-wide arms
 * @param {number} options.scale         blocks per skin pixel
 * @param {string} options.pose          a key of POSES
 * @param {number} options.headTurn      degrees, positive towards the statue's left
 * @param {{material:string, color?:number[], helmet:boolean, chestplate:boolean, leggings:boolean, boots:boolean}} options.armour
 * @param {{type:string, material:string}} options.weapon
 * @param {boolean} options.shield
 * @param {boolean} options.hollow       leave the inside empty
 * @param {{tilt:number, turn:number, spin:number}} angles
 * @returns {{sizeX:number, sizeY:number, sizeZ:number, voxels:Int32Array}} filled blocks as
 *          [x, y, z, 0xRRGGBB, ...] quadruples
 */
export function buildStatue(skin, options, angles) {
    const { slim, scale, pose, headTurn, armour, weapon, shield, hollow } = options;
    const legacy = skin.height === 32;
    const joints = POSES[pose] ?? {};
    const aw = slim ? 3 : 4;

    const parts = {
        head: makePart('head', [-4, 24, -4, 4, 32, 4], [0, 24, 0],
            { ...joints.head, yaw: (joints.head?.yaw ?? 0) + headTurn }, 1),
        body: makePart('body', [-4, 12, -2, 4, 24, 2], [0, 24, 0], null, 1),
        rightArm: makePart('rightArm', [-4 - aw, 12, -2, -4, 24, 2], [-5, 22, 0], joints.rightArm, -1),
        leftArm: makePart('leftArm', [4, 12, -2, 4 + aw, 24, 2], [5, 22, 0], joints.leftArm, 1),
        rightLeg: makePart('rightLeg', [-4, 0, -2, 0, 12, 2], [-2, 12, 0], joints.rightLeg, -1),
        leftLeg: makePart('leftLeg', [0, 0, -2, 4, 12, 2], [2, 12, 0], joints.leftLeg, 1)
    };
    // Skin layout: base texture, overlay layer (64x64 skins only), mirroring for old skins.
    Object.assign(parts.head, { uv: [0, 0], overlay: [32, 0] });
    Object.assign(parts.body, { uv: [16, 16], overlay: legacy ? null : [16, 32] });
    Object.assign(parts.rightArm, { uv: [40, 16], overlay: legacy ? null : [40, 32] });
    Object.assign(parts.leftArm, legacy ? { uv: [40, 16], mirror: true } : { uv: [32, 48], overlay: [48, 48] });
    Object.assign(parts.rightLeg, { uv: [0, 16], overlay: legacy ? null : [0, 32] });
    Object.assign(parts.leftLeg, legacy ? { uv: [0, 16], mirror: true } : { uv: [16, 48], overlay: [0, 48] });
    const baseParts = Object.values(parts);

    const armourColorBase = armour.material === 'leather' ? armour.color : ARMOUR_COLORS[armour.material];
    const shells = armourColorBase ? armourShells(parts, armour) : [];

    // The weapon sits in the right hand, in the plane of the arm, blade forward.
    const arm = parts.rightArm;
    const armX = (arm.box[0] + arm.box[3]) / 2;
    const grip = [armX, 12, 2];
    const item = sprite(weapon.type, weapon.material);

    // The shield is strapped to the outside of the left arm.
    const shieldBox = [parts.leftArm.box[3], 4, -6, parts.leftArm.box[3] + 1, 24, 6];

    // Model-space bounds: each part with room for armour, the weapon, the shield.
    for (const part of baseParts) part.bounds = modelBounds(part, part.box, 1);
    // The sprite's 16x16 square, placed so its grip pixel is in the hand.
    const itemBounds = item && modelBounds(arm, [
        armX - 0.5, grip[1] - (16 - item.grip[1]), grip[2] - item.grip[0],
        armX + 0.5, grip[1] + item.grip[1] + 1, grip[2] + 16 - item.grip[0]
    ]);
    const shieldBounds = shield && modelBounds(parts.leftArm, shieldBox);

    const colorAt = (p) => {
        for (const part of baseParts) {
            if (!near(p, part.bounds)) continue;
            const q = part.toLocal(p);
            if (inside(q, part.box)) return texel(skin, part, q);
        }
        if (item && near(p, itemBounds)) {
            const q = arm.toLocal(p);
            if (q[0] >= armX - 0.5 && q[0] < armX + 0.5) {
                const sx = Math.floor(item.grip[0] + (q[2] - grip[2]));
                const sy = Math.floor(item.grip[1] - (q[1] - grip[1]));
                const c = item.px.get(`${sx},${sy}`);
                if (c) return c;
            }
        }
        if (shield && near(p, shieldBounds)) {
            const q = parts.leftArm.toLocal(p);
            if (inside(q, shieldBox)) {
                const rim = q[1] < 5 || q[1] >= 23 || q[2] < -5 || q[2] >= 5;
                const boss = Math.abs(q[1] - 14) < 2 && Math.abs(q[2]) < 2;
                if (rim || boss) return SHIELD_RIM;
                return Math.floor(q[2] + 6) % 3 === 0 ? SHIELD_WOOD.map((c) => c * 0.8) : SHIELD_WOOD;
            }
        }
        for (const shell of shells) {
            if (!near(p, shell.part.bounds)) continue;
            const q = shell.part.toLocal(p);
            if (inside(q, shell.part.box, 1) && shell.mask(q)) {
                return armourColor(armourColorBase, armour.material, q, shell.part.box);
            }
        }
        return null;
    };

    // Bounding box: every part (with room for armour), the weapon and the shield.
    const m = rotationMatrix(angles);
    const corners = [];
    for (const b of [...baseParts.map((part) => part.bounds), itemBounds, shieldBounds]) {
        if (!b) continue;
        for (const x of [b[0], b[3]]) for (const y of [b[1], b[4]]) for (const z of [b[2], b[5]]) corners.push([x, y, z]);
    }
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    for (const c of corners) {
        const w = apply(m, c);
        for (let i = 0; i < 3; i++) {
            min[i] = Math.min(min[i], w[i] * scale);
            max[i] = Math.max(max[i], w[i] * scale);
        }
    }
    const lo = min.map((v) => Math.floor(v) - 1);
    const size = max.map((v, i) => Math.ceil(v) + 1 - lo[i]);
    const [sx, sy, sz] = size;

    // Fill the grid: each block's centre, back through the rotation, into the model.
    const grid = new Int32Array(sx * sy * sz);
    const p = [0, 0, 0];
    for (let y = 0; y < sy; y++) {
        const wy = (lo[1] + y + 0.5) / scale;
        for (let z = 0; z < sz; z++) {
            const wz = (lo[2] + z + 0.5) / scale;
            for (let x = 0; x < sx; x++) {
                const wx = (lo[0] + x + 0.5) / scale;
                p[0] = m[0] * wx + m[3] * wy + m[6] * wz;
                p[1] = m[1] * wx + m[4] * wy + m[7] * wz;
                p[2] = m[2] * wx + m[5] * wy + m[8] * wz;
                const c = colorAt(p);
                if (c) grid[(y * sz + z) * sx + x] = ((c[0] << 16) | (c[1] << 8) | c[2]) + 1;
            }
        }
    }

    // Hollow: drop blocks that are completely surrounded.
    const filled = (x, y, z) => x >= 0 && y >= 0 && z >= 0 && x < sx && y < sy && z < sz && grid[(y * sz + z) * sx + x] !== 0;
    const out = [];
    const tightMin = [Infinity, Infinity, Infinity];
    const tightMax = [-Infinity, -Infinity, -Infinity];
    for (let y = 0; y < sy; y++) {
        for (let z = 0; z < sz; z++) {
            for (let x = 0; x < sx; x++) {
                const v = grid[(y * sz + z) * sx + x];
                if (!v) continue;
                if (hollow && filled(x + 1, y, z) && filled(x - 1, y, z) && filled(x, y + 1, z) &&
                    filled(x, y - 1, z) && filled(x, y, z + 1) && filled(x, y, z - 1)) continue;
                out.push(x, y, z, v - 1);
                const p = [x, y, z];
                for (let i = 0; i < 3; i++) {
                    if (p[i] < tightMin[i]) tightMin[i] = p[i];
                    if (p[i] > tightMax[i]) tightMax[i] = p[i];
                }
            }
        }
    }
    if (!out.length) return { sizeX: 0, sizeY: 0, sizeZ: 0, voxels: new Int32Array(0) };
    const voxels = new Int32Array(out);
    for (let i = 0; i < voxels.length; i += 4) {
        voxels[i] -= tightMin[0];
        voxels[i + 1] -= tightMin[1];
        voxels[i + 2] -= tightMin[2];
    }
    return {
        sizeX: tightMax[0] - tightMin[0] + 1,
        sizeY: tightMax[1] - tightMin[1] + 1,
        sizeZ: tightMax[2] - tightMin[2] + 1,
        voxels
    };
}
