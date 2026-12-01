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
// the side, yaw turns it (positive towards the statue's left). Held items are
// fixed to the hand like in the game, so a sword hanging at the side points
// forward; raising the arm forward to about 100 degrees stands it upright.
// weaponHand: 'left' swaps what the hands hold.
export const POSES = {
    standing: {},
    walking: { rightArm: { pitch: 30 }, leftArm: { pitch: -30 }, rightLeg: { pitch: -25 }, leftLeg: { pitch: 25 } },
    waving: { rightArm: { pitch: 10, roll: 150 }, leftArm: { roll: 5 } },
    attacking: { rightArm: { pitch: 100 }, leftArm: { pitch: 20 }, rightLeg: { pitch: 15 }, leftLeg: { pitch: -15 } },
    victory: { rightArm: { roll: 150 }, leftArm: { roll: 150 } },
    aiming: { rightArm: { pitch: 90, yaw: 20 }, leftArm: { pitch: 90, yaw: -35 } },
    zombie: { rightArm: { pitch: 90 }, leftArm: { pitch: 90 } },
    sitting: { rightArm: { pitch: 20 }, leftArm: { pitch: 20 }, rightLeg: { pitch: 90, roll: 5 }, leftLeg: { pitch: 90, roll: 5 } },
    // Sword upright in the left hand, arm reaching in across the body and the
    // blade leaning in. Gate guards get the lean worked out so their tips meet
    // over the gate.
    crossed: { leftArm: { pitch: 100, yaw: 45, roll: -20 }, weaponHand: 'left' }
};

// Armour is built from the real blocks of its material, with a darker block
// for the trim along the edges, so it looks like the armour in game. Leather
// is the exception: it's dyed, so its colour is matched to blocks instead.
// The colours are approximate, for the previews.
export const ARMOUR_BLOCKS = {
    chainmail: { main: 'minecraft:light_gray_concrete', trim: 'minecraft:gray_concrete' },
    iron: { main: 'minecraft:iron_block', trim: 'minecraft:light_gray_concrete' },
    gold: { main: 'minecraft:gold_block', trim: 'minecraft:raw_gold_block' },
    diamond: { main: 'minecraft:diamond_block', trim: 'minecraft:prismarine_bricks' },
    netherite: { main: 'minecraft:netherite_block', trim: 'minecraft:polished_blackstone' },
    copper: { main: 'minecraft:copper_block', trim: 'minecraft:cut_copper' }
};

export const ARMOUR_BLOCK_COLORS = {
    'minecraft:light_gray_concrete': [125, 125, 115],
    'minecraft:gray_concrete': [54, 57, 61],
    'minecraft:iron_block': [220, 220, 220],
    'minecraft:gold_block': [246, 208, 61],
    'minecraft:raw_gold_block': [221, 169, 46],
    'minecraft:diamond_block': [98, 237, 228],
    'minecraft:prismarine_bricks': [99, 171, 158],
    'minecraft:netherite_block': [66, 61, 63],
    'minecraft:polished_blackstone': [53, 48, 56],
    'minecraft:copper_block': [192, 107, 79],
    'minecraft:cut_copper': [191, 106, 80]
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

// Which face of a box q is nearest, and which pixel of that face it's on, for
// a texture laid out for a w x h x d box. grow stretches the texture over a
// box that's that much bigger on every side (as the game does for armour).
function surfacePixel(box, size, grow, mirror, q) {
    const [x0, y0, z0, x1, y1, z1] = [box[0] - grow, box[1] - grow, box[2] - grow, box[3] + grow, box[4] + grow, box[5] + grow];
    const [w, h, d] = size;
    const dist = {
        right: q[0] - x0, left: x1 - q[0],
        bottom: q[1] - y0, top: y1 - q[1],
        back: q[2] - z0, front: z1 - q[2]
    };
    let face = 'front';
    for (const f in dist) if (dist[f] < dist[face]) face = f;
    const clamp = (v, n) => Math.max(0, Math.min(n - 1, Math.floor(v)));
    let fx = clamp((q[0] - x0) * w / (x1 - x0), w);
    const fy = clamp((y1 - q[1]) * h / (y1 - y0), h);
    const fz = clamp((q[2] - z0) * d / (z1 - z0), d);
    if (mirror) {
        fx = w - 1 - fx;
        if (face === 'left') face = 'right';
        else if (face === 'right') face = 'left';
    }
    const at = {
        front: [fx, fy], back: [w - 1 - fx, fy],
        right: [fz, fy], left: [d - 1 - fz, fy],
        top: [fx, fz], bottom: [fx, d - 1 - fz]
    }[face];
    return { face, at };
}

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

// Items are 16x16 pictures like the game's item icons (our own drawings, not
// the game's textures): handle at the bottom left, head at the top right.
// Each returns { px: Map of "x,y" -> colour, tip: [x, y], hold }.
const TOOLS = ['sword', 'axe', 'pickaxe', 'shovel', 'hoe'];
export const HAND_ITEMS = [...TOOLS, 'mace', 'bow', 'crossbow', 'trident', 'shield'];
export const takesMaterial = (type) => TOOLS.includes(type);

const MACE_HANDLE = [150, 140, 112];
const MACE_HEAD = [72, 72, 78];

function sprite(type, material) {
    const px = new Map();
    const metal = new Set();
    const set = (x, y, c, isMetal = false) => {
        if (x < 0 || x > 15 || y < 0 || y > 15) return;
        px.set(`${x},${y}`, c);
        if (isMetal) metal.add(`${x},${y}`);
        else metal.delete(`${x},${y}`);
    };
    const main = TOOL_COLORS[material] ?? TOOL_COLORS.iron;
    const light = main.map((c) => Math.min(255, c * 1.2 + 25));
    const dark = main.map((c) => c * 0.7);
    // Handle along the diagonal from the bottom left.
    const handle = (length, color = HANDLE) => { for (let t = 0; t < length; t++) set(2 + t, 13 - t, color); };
    let tip = [14, 1];
    let hold = 'handheld';

    if (type === 'sword') {
        for (let t = 0; t < 9; t++) {
            set(6 + t, 9 - t, main, true);
            set(5 + t, 9 - t, light, true);
        }
        set(14, 1, main, true);
        for (const [x, y] of [[3, 8], [4, 9], [5, 10], [6, 11], [7, 12]]) set(x, y, dark, true);
        handle(3);
        set(1, 14, dark, true);
    } else if (type === 'axe') {
        handle(10);
        const rows = { 1: [9, 10], 2: [8, 12], 3: [8, 13], 4: [9, 13], 5: [10, 12], 6: [11, 11] };
        for (const [y, [x0, x1]] of Object.entries(rows)) {
            for (let x = x0; x <= x1; x++) set(x, Number(y), x === x1 ? light : main, true);
        }
        tip = [13, 3];
    } else if (type === 'pickaxe') {
        handle(11);
        // The head curves round the top of the handle.
        for (const [radius, color] of [[10.5, main], [11.5, light]]) {
            for (let a = 0; a <= 90; a += 2) {
                set(Math.round(4 + radius * Math.cos(rad(a))), Math.round(12 - radius * Math.sin(rad(a))), color, true);
            }
        }
        tip = [12, 4];
    } else if (type === 'shovel') {
        handle(9);
        for (let y = 0; y < 7; y++) {
            for (let x = 9; x < 16; x++) {
                const d = (x - 12) ** 2 + (y - 3) ** 2;
                if (d <= 6) set(x, y, d <= 2 ? light : main, true);
            }
        }
        tip = [14, 1];
    } else if (type === 'hoe') {
        handle(11);
        for (const [x, y] of [[8, 3], [9, 2], [10, 2], [11, 2], [12, 2], [13, 3]]) set(x, y, main, true);
        for (const [x, y] of [[9, 3], [12, 3]]) set(x, y, light, true);
        tip = [13, 3];
    } else if (type === 'mace') {
        handle(8, MACE_HANDLE);
        for (let y = 2; y <= 6; y++) for (let x = 9; x <= 13; x++) set(x, y, MACE_HEAD, true);
        for (let y = 3; y <= 5; y++) for (let x = 10; x <= 12; x++) set(x, y, MACE_HEAD.map((c) => c * 1.5), true);
        for (const [x, y] of [[8, 1], [14, 1], [8, 7], [14, 7], [11, 0]]) set(x, y, [190, 190, 195], true);
        tip = [11, 0];
    } else if (type === 'bow') {
        // Curved limbs bowing out to the top right, string straight across.
        for (let a = 0; a <= 90; a += 3) {
            set(Math.round(3 + 10 * Math.sin(rad(a))), Math.round(12 - 10 * Math.cos(rad(a))), TOOL_COLORS.wood);
        }
        for (let t = 1; t < 10; t++) set(3 + t, 2 + t, STRING);
        tip = [3, 2];
        hold = 'bow';
    } else if (type === 'crossbow') {
        handle(10, TOOL_COLORS.wood);
        for (let k = -5; k <= 4; k++) set(10 + k, 6 + k, [110, 80, 45]);
        for (let k = 0; k <= 8; k++) set(4 + k, 3 + k, STRING);
        set(10, 6, TOOL_COLORS.iron, true);
        tip = [14, 10];
        hold = 'crossbow';
    } else if (type === 'trident') {
        for (let t = 0; t < 10; t++) set(1 + t, 14 - t, TRIDENT);
        const prong = TRIDENT.map((c) => Math.min(255, c * 1.3));
        for (const [x, y] of [[8, 3], [9, 4], [10, 5], [11, 6], [12, 7],
            [9, 2], [10, 1], [11, 4], [12, 3], [13, 2], [14, 1], [15, 0], [13, 6], [14, 5], [15, 4]]) set(x, y, prong, true);
        tip = [15, 0];
    } else {
        return null;
    }

    // A darker edge round the metal parts, like the outlines on the game's items.
    for (const key of metal) {
        const [x, y] = key.split(',').map(Number);
        if ([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => !px.has(`${x + dx},${y + dy}`))) {
            px.set(key, px.get(key).map((c) => c * 0.8));
        }
    }
    return { px, tip, hold };
}

// How the game holds items in third person (the item models' "third person
// right hand" display settings): rotation in degrees, then a shift in pixels,
// then a scale. Tridents and maces are held like swords here.
const HOLDS = {
    handheld: { rotation: [0, -90, 55], translation: [0, 4, 0.5], scale: 0.85 },
    bow: { rotation: [-80, 260, -40], translation: [-1, -2, 2.5], scale: 0.9 },
    crossbow: { rotation: [-90, 0, -60], translation: [2, 0.1, -3], scale: 0.9 }
};

// An item held in a hand: maps between the arm's unposed space and the item's
// own pixels. The hand is 10 pixels down from the shoulder joint, 2 forward
// and 1 out; the item's middle sits there (plus its display shift), turned so
// a sword points forward. The left hand is the mirror image of the right.
function heldItem(item, arm, left, scale) {
    const hold = HOLDS[item.hold];
    const turn = multiply(rotX(rad(hold.rotation[0])), multiply(rotY(rad(hold.rotation[1])), rotZ(rad(hold.rotation[2]))));
    const side = left ? -1 : 1;
    const pivotX = left ? 5 : -5;
    // The game's hand frame -> arm space. In the game, the item's frame is
    // the arm's turned so its y points forward out of the fist and its z
    // points up the arm; x points across (towards the body for the right
    // hand). The left hand is the mirror image, as in the game.
    const toArm = (v) => [-side * v[0], v[2], v[1]];
    const shift = toArm(hold.translation);
    const centre = [pivotX - side + shift[0], 12 + shift[1], 2 + shift[2]];
    const k = hold.scale;
    // Items are one item-pixel thick, but at least one block, so a flat item
    // lined up with the block grid can't fall between two layers of blocks.
    const half = Math.max(0.5 * k, 0.5 / scale);
    return {
        arm,
        // Arm-space point -> item pixel (x, y from the top left), or null if off the item.
        pixelAt: (q) => {
            const d = [q[0] - centre[0], q[1] - centre[1], q[2] - centre[2]];
            const v = [-side * d[0], d[2], d[1]];
            const s = applyInverse(turn, v);
            if (s[2] < -half || s[2] >= half) return null;
            return item.px.get(`${Math.floor(s[0] / k + 8)},${Math.floor(8 - s[1] / k)}`) ?? null;
        },
        // Item pixel centre -> arm-space point.
        toArm: (x, y) => {
            const v = apply(turn, [(x + 0.5 - 8) * k, (8 - y - 0.5) * k, 0]);
            const a = toArm(v);
            return [centre[0] + a[0], centre[1] + a[1], centre[2] + a[2]];
        },
        box: [centre[0] - 12, centre[1] - 12, centre[2] - 12, centre[0] + 12, centre[1] + 12, centre[2] + 12]
    };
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

// Armour drawn with the game's own armour textures, loaded by the user from
// their copy of the game. Laid out exactly as the game does it: helmet, chest
// and boots use the first texture on boxes 1 pixel bigger than the body
// parts; leggings use the second on boxes half a pixel bigger. Arms are always
// the classic 4 pixels wide, and the left arm and leg mirror the right.
// Transparent pixels in the texture are left empty, so the helmet's face
// opening and the gaps between pieces match the game.
function texturedShells(parts, armour, scale) {
    const { layer1, layer2, overlay1, overlay2 } = armour.textures;
    const shells = [];
    const arm = (part, left) => ({ part, box: left ? [4, 12, -2, 8, 24, 2] : [-8, 12, -2, -4, 24, 2], size: [4, 12, 4], uv: [40, 16], mirror: left });
    const leg = (part, left) => ({ part, box: part.box, size: [4, 12, 4], uv: [0, 16], mirror: left });
    const add = (pieces, grow, texture, overlay) => {
        for (const piece of pieces) shells.push({ ...piece, grow, texture, overlay });
    };
    const body = { part: parts.body, box: parts.body.box, size: [8, 12, 4], uv: [16, 16] };
    if (armour.helmet) add([{ part: parts.head, box: parts.head.box, size: [8, 8, 8], uv: [0, 0] }], 1, layer1, overlay1);
    if (armour.chestplate) add([body, arm(parts.rightArm, false), arm(parts.leftArm, true)], 1, layer1, overlay1);
    if (armour.boots) add([leg(parts.rightLeg, false), leg(parts.leftLeg, true)], 1, layer1, overlay1);
    if (armour.leggings) add([body, leg(parts.rightLeg, false), leg(parts.leftLeg, true)], 0.5, layer2, overlay2);

    const tint = armour.material === 'leather' ? armour.color : null;
    return shells.map((shell) => ({
        part: shell.part,
        // Armour is at least one block thick, so thin layers don't vanish between blocks.
        colorAt: (q) => {
            const grow = Math.max(shell.grow, 1 / scale);
            if (!inside(q, shell.box, grow)) return undefined;
            const { face, at } = surfacePixel(shell.box, shell.size, grow, shell.mirror, q);
            const [rx, ry] = faceRects(shell.uv[0], shell.uv[1], ...shell.size)[face];
            const top = shell.overlay && pixel(shell.overlay, rx + at[0], ry + at[1]);
            if (top && top[3] >= 128) return top;
            const c = pixel(shell.texture, rx + at[0], ry + at[1]);
            if (!c || c[3] < 128) return undefined;
            return tint ? c.map((v, i) => (i < 3 ? v * tint[i] / 255 : v)) : c;
        }
    }));
}

// What a spot on the armour is made of: the trim block along the edges, the
// main block elsewhere. Chainmail has gaps in a checkerboard so the skin shows
// through, like the mesh in game. Leather is its dyed colour, a little darker
// on the trim. Returns a block id, an [r, g, b] colour, or null for a gap.
function armourAt(armour, q, box) {
    const near = (v, a, b) => v - a < 1 || b - v < 1;
    const edges = [near(q[0], box[0] - 1, box[3] + 1), near(q[1], box[1] - 1, box[4] + 1), near(q[2], box[2] - 1, box[5] + 1)]
        .filter(Boolean).length;
    const trim = edges >= 2;
    if (armour.material === 'leather') return armour.color.map((c) => (trim ? c * 0.8 : c));
    const [ix, iy, iz] = q.map(Math.floor);
    if (armour.material === 'chainmail' && !trim && (ix + iy + iz) & 1) return null;
    const blocks = ARMOUR_BLOCKS[armour.material];
    return trim ? blocks.trim : blocks.main;
}

// --- Building -------------------------------------------------------------------

/**
 * @param {{width:number, height:number, data:Uint8ClampedArray}} skin  64x64 or old 64x32 skin
 * @param {object} options
 * @param {boolean} options.slim         3-pixel-wide arms
 * @param {number} options.scale         blocks per skin pixel
 * @param {string} options.pose          a key of POSES
 * @param {object} [options.joints]      joint angles to use instead of the pose's
 * @param {number} options.headTurn      degrees, positive towards the statue's left
 * @param {{material:string, color?:number[], helmet:boolean, chestplate:boolean, leggings:boolean, boots:boolean,
 *          textures?:{layer1:object, layer2:object, overlay1?:object, overlay2?:object}}} options.armour
 *        textures: the game's armour textures for this material, if the user loaded them
 * @param {{type:string, material:string}} options.mainHand  held in the right hand
 * @param {{type:string, material:string}} options.offHand   held in the left hand
 * @param {object} [options.cape]        cape texture (64x32 layout), or nothing for no cape
 * @param {boolean} options.hollow       leave the inside empty
 * @param {{tilt:number, turn:number, spin:number}} angles
 * @returns {{sizeX:number, sizeY:number, sizeZ:number, voxels:Int32Array, names:string[]}}
 *          filled blocks as [x, y, z, value] quadruples: value >= 0 is a colour
 *          (0xRRGGBB) to match to blocks, value < 0 is the block names[-value - 1]
 */
export function buildStatue(skin, options, angles) {
    const { slim, scale, pose, headTurn, armour, hollow } = options;
    const legacy = skin.height === 32;
    const joints = options.joints ?? POSES[pose] ?? {};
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

    // The cape hangs from the shoulders behind the body (outside a chestplate),
    // swinging back a little, more when walking. Its texture uses the game's
    // cape layout, turned round so the front of the cape faces out behind.
    if (options.cape) {
        const back = armour.chestplate && armour.material !== 'none' ? -3 : -2;
        const cape = makePart('cape', [-5, 8, back - 1, 5, 24, back], [0, 24, back],
            { pitch: pose === 'walking' ? -20 : -8 }, 1);
        cape.colorAt = (q) => {
            const turned = [-q[0], q[1], 2 * (back - 0.5) - q[2]];
            const { face, at } = surfacePixel(cape.box, [10, 16, 1], 0, false, turned);
            const [rx, ry] = faceRects(0, 0, 10, 16, 1)[face];
            const c = pixel(options.cape, rx + at[0], ry + at[1]);
            return c && c[3] >= 128 ? c : null;
        };
        baseParts.push(cape);
    }

    // Each shell's colorAt gives a colour or block, null for a gap, or
    // undefined if the spot isn't covered by that piece.
    const wearing = armour.material === 'leather' || ARMOUR_BLOCKS[armour.material];
    let shells = [];
    if (armour.textures) {
        shells = texturedShells(parts, armour, scale);
    } else if (wearing) {
        shells = armourShells(parts, armour).map((shell) => ({
            part: shell.part,
            colorAt: (q) => (inside(q, shell.part.box, 1) && shell.mask(q) ? armourAt(armour, q, shell.part.box) : undefined)
        }));
    }

    // What each hand holds. A shield is a board strapped to the outside of
    // its arm; anything else is an item picture held like in the game.
    const swap = joints.weaponHand === 'left';
    const holding = [
        { arm: parts.rightArm, left: false, thing: swap ? options.offHand : options.mainHand },
        { arm: parts.leftArm, left: true, thing: swap ? options.mainHand : options.offHand }
    ];
    const items = [];
    const shields = [];
    for (const { arm, left, thing } of holding) {
        if (thing?.type === 'shield') {
            const box = left ? [arm.box[3], 4, -6, arm.box[3] + 1, 24, 6] : [arm.box[0] - 1, 4, -6, arm.box[0], 24, 6];
            shields.push({ arm, box, bounds: modelBounds(arm, box) });
            continue;
        }
        const picture = thing && sprite(thing.type, thing.material);
        if (!picture) continue;
        const held = heldItem(picture, arm, left, scale);
        held.bounds = modelBounds(arm, held.box);
        items.push(held);
    }

    // Model-space bounds: each part with room for armour.
    for (const part of baseParts) part.bounds = modelBounds(part, part.box, 1);

    const colorAt = (p) => {
        for (const part of baseParts) {
            if (!near(p, part.bounds)) continue;
            const q = part.toLocal(p);
            if (inside(q, part.box)) return part.colorAt ? part.colorAt(q) : texel(skin, part, q);
        }
        for (const held of items) {
            if (!near(p, held.bounds)) continue;
            const c = held.pixelAt(held.arm.toLocal(p));
            if (c) return c;
        }
        for (const shield of shields) {
            if (!near(p, shield.bounds)) continue;
            const q = shield.arm.toLocal(p);
            if (inside(q, shield.box)) {
                const rim = q[1] < 5 || q[1] >= 23 || q[2] < -5 || q[2] >= 5;
                const boss = Math.abs(q[1] - 14) < 2 && Math.abs(q[2]) < 2;
                if (rim || boss) return SHIELD_RIM;
                return Math.floor(q[2] + 6) % 3 === 0 ? SHIELD_WOOD.map((c) => c * 0.8) : SHIELD_WOOD;
            }
        }
        for (const shell of shells) {
            if (!near(p, shell.part.bounds)) continue;
            const c = shell.colorAt(shell.part.toLocal(p));
            if (c !== undefined) return c;
        }
        return null;
    };

    // Bounding box: every part (with room for armour), and what the hands hold.
    const m = rotationMatrix(angles);
    const corners = [];
    for (const b of [...baseParts, ...items, ...shields].map((thing) => thing.bounds)) {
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
    // Grid values: 0 empty, colour + 1, or -(index + 1) of a named block.
    const names = [];
    const named = (id) => {
        let i = names.indexOf(id);
        if (i < 0) i = names.push(id) - 1;
        return -(i + 1);
    };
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
                if (typeof c === 'string') grid[(y * sz + z) * sx + x] = named(c);
                else if (c) grid[(y * sz + z) * sx + x] = ((c[0] << 16) | (c[1] << 8) | c[2]) + 1;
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
                out.push(x, y, z, v > 0 ? v - 1 : v);
                const p = [x, y, z];
                for (let i = 0; i < 3; i++) {
                    if (p[i] < tightMin[i]) tightMin[i] = p[i];
                    if (p[i] > tightMax[i]) tightMax[i] = p[i];
                }
            }
        }
    }
    if (!out.length) return { sizeX: 0, sizeY: 0, sizeZ: 0, voxels: new Int32Array(0), names, origin: [0, 0, 0] };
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
        voxels,
        names,
        // Where the model's 0,0,0 (between the feet) ends up: the low corner of this block.
        origin: [-lo[0] - tightMin[0], -lo[1] - tightMin[1], -lo[2] - tightMin[2]]
    };
}

// Where the tip of the main-hand item ends up, in model pixels, for the given
// joints (used to aim gate guards' crossed swords). Null if nothing is held.
export function mainHandTip(options, joints) {
    const left = joints.weaponHand === 'left';
    const picture = sprite(options.mainHand?.type, options.mainHand?.material);
    if (!picture) return null;
    const aw = options.slim ? 3 : 4;
    const arm = left
        ? makePart('leftArm', [4, 12, -2, 4 + aw, 24, 2], [5, 22, 0], joints.leftArm, 1)
        : makePart('rightArm', [-4 - aw, 12, -2, -4, 24, 2], [-5, 22, 0], joints.rightArm, -1);
    return arm.toModel(heldItem(picture, arm, left, options.scale).toArm(...picture.tip));
}
