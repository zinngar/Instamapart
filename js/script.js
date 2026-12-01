import { colorToBlockId } from './color-to-block-id.js';
import { voxelize } from './voxelize.js';
import { buildLitematic } from './litematic.js';
import { buildStatue, mannequinSkin, looksSlim, takesMaterial, ARMOUR_BLOCK_COLORS } from './statue.js';
import { buildGate, WALL_BLOCKS, FILL_BLOCKS } from './gate.js';
import { readZip } from './zip.js';

const $ = (id) => document.getElementById(id);
const imageLoader = $('imageLoader');
const canvas = $('canvas');
const ctx = canvas.getContext('2d', { willReadFrequently: true });
const preview = $('preview3d');
const previewCtx = preview.getContext('2d');
const sizePreset = $('sizePreset');
const widthInput = $('width');
const heightInput = $('height');
const lockAspect = $('lockAspect');
const blockPalette = $('blockPalette');
const transparent = $('transparent');
const orientation = $('orientation');
const solid = $('solid');
const stats = $('stats');
const downloadLink = $('download');

const MAX_SIZE = 512;
const SUGGESTION_COUNT = 3;

let originalImage = null;
let imageName = 'mapart';
// Result of the latest preview: palette + 3D shape, reused by Generate.
let current = null;

const woolColorToBlockId = {
    "221,221,221": "minecraft:white_wool",
    "219,125,62": "minecraft:orange_wool",
    "179,80,188": "minecraft:magenta_wool",
    "107,138,201": "minecraft:light_blue_wool",
    "177,166,39": "minecraft:yellow_wool",
    "65,174,56": "minecraft:lime_wool",
    "208,132,153": "minecraft:pink_wool",
    "64,64,64": "minecraft:gray_wool",
    "154,161,161": "minecraft:light_gray_wool",
    "46,114,142": "minecraft:cyan_wool",
    "126,61,181": "minecraft:purple_wool",
    "46,56,141": "minecraft:blue_wool",
    "79,50,31": "minecraft:brown_wool",
    "53,70,27": "minecraft:green_wool",
    "150,52,48": "minecraft:red_wool",
    "25,22,22": "minecraft:black_wool"
};

// Approximate colours, as they look with light shining through.
const glassColorToBlockId = {
    "255,255,255": "minecraft:white_stained_glass",
    "216,127,51": "minecraft:orange_stained_glass",
    "178,76,216": "minecraft:magenta_stained_glass",
    "102,153,216": "minecraft:light_blue_stained_glass",
    "229,229,51": "minecraft:yellow_stained_glass",
    "127,204,25": "minecraft:lime_stained_glass",
    "242,127,165": "minecraft:pink_stained_glass",
    "76,76,76": "minecraft:gray_stained_glass",
    "153,153,153": "minecraft:light_gray_stained_glass",
    "76,127,153": "minecraft:cyan_stained_glass",
    "127,63,178": "minecraft:purple_stained_glass",
    "51,76,178": "minecraft:blue_stained_glass",
    "102,76,51": "minecraft:brown_stained_glass",
    "102,127,51": "minecraft:green_stained_glass",
    "153,51,51": "minecraft:red_stained_glass",
    "25,25,25": "minecraft:black_stained_glass"
};

// Panes look the same as the glass. The colour keys get a marker so they
// don't clash with the glass blocks.
const paneColorToBlockId = Object.fromEntries(
    Object.entries(glassColorToBlockId).map(([rgb, id]) => [`${rgb},pane`, `${id}_pane`])
);

const concreteColorToBlockId = Object.fromEntries(
    Object.entries(colorToBlockId).filter(([, blockId]) => blockId.includes('concrete'))
);

const expensiveBlocks = [
    "minecraft:diamond_block",
    "minecraft:gold_block",
    "minecraft:emerald_block",
    "minecraft:lapis_block",
    "minecraft:iron_block",
    "minecraft:redstone_block",
    "minecraft:raw_iron_block"
];

const noExpensiveColorToBlockId = Object.fromEntries(
    Object.entries(colorToBlockId).filter(([, blockId]) => !expensiveBlocks.includes(blockId))
);

// tilt: lean the top back (90 = flat, top pointing north)
// turn: around the vertical axis, same as Minecraft yaw (90 = facing west)
// spin: rotate the picture within its own plane
const orientations = {
    flat: { tilt: 90, turn: 0, spin: 0 },
    south: { tilt: 0, turn: 0, spin: 0 },
    west: { tilt: 0, turn: 90, spin: 0 },
    north: { tilt: 0, turn: 180, spin: 0 },
    east: { tilt: 0, turn: -90, spin: 0 },
    ceiling: { tilt: -90, turn: 0, spin: 0 }
};
const angleNames = ['tilt', 'turn', 'spin'];

function getAngles() {
    return Object.fromEntries(angleNames.map((n) => [n, Number($(n).value)]));
}

function setAngles(angles) {
    for (const n of angleNames) {
        $(n).value = angles[n];
        $(`${n}Value`).value = angles[n];
    }
}

const palettePresets = {
    all: colorToBlockId,
    wool: woolColorToBlockId,
    concrete: concreteColorToBlockId,
    no_expensive: noExpensiveColorToBlockId,
    glass: glassColorToBlockId,
    glass_panes: paneColorToBlockId
};

const allBlocks = [colorToBlockId, woolColorToBlockId, glassColorToBlockId, paneColorToBlockId]
    .flatMap(Object.entries)
    .map(([rgb, id]) => ({ id, color: rgb.split(',').slice(0, 3).map(Number) }));
const blockById = new Map(allBlocks.map((block) => [block.id, block]));
// Not used for matching colours, only for flag poles. It can be swapped like any block.
const POLE_BLOCK = { id: 'minecraft:oak_fence', color: [162, 130, 78] };
blockById.set(POLE_BLOCK.id, POLE_BLOCK);
// Blocks placed by name (armour, gate walls) rather than matched by colour.
const NAMED_COLORS = {
    ...ARMOUR_BLOCK_COLORS,
    ...WALL_BLOCKS,
    ...Object.fromEntries(Object.values(FILL_BLOCKS).map(({ id, color }) => [id, color]))
};
for (const [id, color] of Object.entries(NAMED_COLORS)) {
    if (!blockById.has(id)) blockById.set(id, { id, color });
}
const isMatchable = (id) => allBlocks.some((block) => block.id === id);

// Blocks the image may be matched to.
let enabledBlocks = new Set(Object.values(colorToBlockId));
// Block the image matched -> block to place instead.
const swaps = new Map();

const shortName = (id) => id.replace('minecraft:', '');

// --- Block picker -----------------------------------------------------------

function renderBlockPicker() {
    const grid = $('blockGrid');
    for (const block of allBlocks) {
        const label = document.createElement('label');
        const box = document.createElement('input');
        box.type = 'checkbox';
        box.dataset.block = block.id;
        box.addEventListener('change', () => {
            if (box.checked) enabledBlocks.add(block.id);
            else enabledBlocks.delete(block.id);
            blockPalette.value = 'custom';
            syncBlockPicker();
            schedulePreview();
        });
        label.append(box, makeSwatch(block.color), shortName(block.id).replaceAll('_', ' '));
        grid.appendChild(label);
    }
    syncBlockPicker();
}

// Every other block, closest in colour first.
function blocksByCloseness(source) {
    const [r, g, b] = blockById.get(source).color;
    const distance = ({ color }) => (r - color[0]) ** 2 + (g - color[1]) ** 2 + (b - color[2]) ** 2;
    return allBlocks
        .filter((block) => block.id !== source)
        .sort((x, y) => distance(x) - distance(y));
}

// All the swap boxes share one list, so it is filled in for whichever box is in use.
function fillSwapOptions(source) {
    $('blockOptions').replaceChildren(...blocksByCloseness(source).map((block) => {
        const option = document.createElement('option');
        option.value = shortName(block.id);
        return option;
    }));
}

function syncBlockPicker() {
    for (const box of $('blockGrid').querySelectorAll('input')) {
        box.checked = enabledBlocks.has(box.dataset.block);
    }
    $('enabledCount').textContent = `${enabledBlocks.size} of ${allBlocks.length} on`;
}

function makeSwatch(color) {
    const swatch = document.createElement('span');
    swatch.className = 'swatch';
    if (color) swatch.style.backgroundColor = `rgb(${color.join(',')})`;
    return swatch;
}

blockPalette.addEventListener('change', () => {
    const preset = palettePresets[blockPalette.value];
    if (preset) enabledBlocks = new Set(Object.values(preset));
    syncBlockPicker();
    schedulePreview();
});

function setAllBlocks(on) {
    enabledBlocks = new Set(on ? allBlocks.map((block) => block.id) : []);
    blockPalette.value = 'custom';
    syncBlockPicker();
    schedulePreview();
}
$('enableAll').addEventListener('click', () => setAllBlocks(true));
$('enableNone').addEventListener('click', () => setAllBlocks(false));

$('clearSwaps').addEventListener('click', () => {
    swaps.clear();
    schedulePreview();
});

// Turns what was typed into a full block id, or null if it can't be one.
function parseBlockId(text) {
    const cleaned = text.trim().toLowerCase().replace(/\s+/g, '_');
    const id = cleaned.includes(':') ? cleaned : `minecraft:${cleaned}`;
    return /^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(id) && !id.endsWith(':air') ? id : null;
}

function setSwap(source, text) {
    if (!text.trim()) {
        swaps.delete(source);
    } else {
        const target = parseBlockId(text);
        if (!target) {
            alert(`"${text}" isn't a block name that can be placed. Try something like smooth_stone.`);
        } else if (target === source) {
            swaps.delete(source);
        } else {
            swaps.set(source, target);
        }
    }
    schedulePreview();
}

// --- Inputs -----------------------------------------------------------------

imageLoader.addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (!file) {
        return;
    }

    const img = new Image();
    img.onload = () => {
        originalImage = img;
        imageName = file.name.replace(/\.[^.]+$/, '').replace(/[^\w-]+/g, '_') || 'mapart';
        applySizePreset();
        URL.revokeObjectURL(img.src);
    };
    img.onerror = () => {
        alert("Failed to load the selected file as an image. Please choose a valid image file.");
        URL.revokeObjectURL(img.src);
    };
    img.src = URL.createObjectURL(file);
});

const clampSize = (v) => Math.max(1, Math.min(MAX_SIZE, Math.round(v) || 1));
const aspect = () => originalImage ? originalImage.width / originalImage.height : 1;

function applySizePreset() {
    if (sizePreset.value !== 'custom') {
        const side = 128 * Number(sizePreset.value);
        // Fit the longer side of the image to the map size.
        if (lockAspect.checked && aspect() < 1) {
            heightInput.value = side;
            widthInput.value = clampSize(side * aspect());
        } else {
            widthInput.value = side;
            heightInput.value = lockAspect.checked ? clampSize(side / aspect()) : side;
        }
    }
    schedulePreview();
}

sizePreset.addEventListener('change', applySizePreset);
lockAspect.addEventListener('change', () => {
    if (lockAspect.checked) heightInput.value = clampSize(Number(widthInput.value) / aspect());
    schedulePreview();
});
widthInput.addEventListener('input', () => {
    sizePreset.value = 'custom';
    if (lockAspect.checked) heightInput.value = clampSize(Number(widthInput.value) / aspect());
    schedulePreview();
});
heightInput.addEventListener('input', () => {
    sizePreset.value = 'custom';
    if (lockAspect.checked) widthInput.value = clampSize(Number(heightInput.value) * aspect());
    schedulePreview();
});

orientation.addEventListener('change', () => {
    if (orientations[orientation.value]) setAngles(orientations[orientation.value]);
    schedulePreview();
});

for (const n of angleNames) {
    const slider = $(n);
    const number = $(`${n}Value`);
    slider.addEventListener('input', () => {
        number.value = slider.value;
        orientation.value = 'custom';
        schedulePreview();
    });
    number.addEventListener('input', () => {
        slider.value = number.value;
        orientation.value = 'custom';
        schedulePreview();
    });
}

for (const el of [transparent, solid]) {
    el.addEventListener('change', schedulePreview);
}

// --- Shape -------------------------------------------------------------------

const shapeType = $('shapeType');
const relief = $('relief');
const thicknessInput = $('thickness');
const reliefDepthInput = $('reliefDepth');
const MAX_DEPTH = 32;
let depthImage = null;

const clampDepth = (v) => Math.max(1, Math.min(MAX_DEPTH, Math.round(v) || 1));

function updateShapeControls() {
    $('curveOptions').hidden = !['cylinder', 'sphere'].includes(shapeType.value);
    $('waveOptions').hidden = shapeType.value !== 'wave';
    $('reliefDepthLabel').hidden = relief.value === 'none';
    $('depthButton').hidden = relief.value !== 'depth';
    $('shapeHint').textContent = relief.value === 'depth'
        ? (depthImage
            ? 'Depth image loaded. White sticks out the most, black stays flat.'
            : 'Upload a greyscale depth image the same shape as your picture. White sticks out the most, black stays flat.')
        : '';
}

$('wrap').addEventListener('input', () => {
    $('wrapValue').value = $('wrap').value;
    schedulePreview();
});
$('wrapValue').addEventListener('input', () => {
    $('wrap').value = $('wrapValue').value;
    schedulePreview();
});

for (const el of [shapeType, relief]) {
    el.addEventListener('change', () => {
        updateShapeControls();
        schedulePreview();
    });
}
for (const el of [$('inside'), thicknessInput, reliefDepthInput, $('waveHeight'), $('waves'), $('flagPole')]) {
    el.addEventListener('change', schedulePreview);
}

// Double-sided needs a back layer to put the mirrored picture on.
$('doubleSided').addEventListener('change', () => {
    if ($('doubleSided').checked && clampDepth(Number(thicknessInput.value)) < 2) thicknessInput.value = 2;
    schedulePreview();
});
thicknessInput.addEventListener('change', () => {
    if (clampDepth(Number(thicknessInput.value)) < 2) $('doubleSided').checked = false;
});

$('depthLoader').addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (!file) {
        return;
    }
    const img = new Image();
    img.onload = () => {
        depthImage = img;
        updateShapeControls();
        schedulePreview();
        URL.revokeObjectURL(img.src);
    };
    img.onerror = () => {
        alert("Failed to load the depth image. Please choose a valid image file.");
        URL.revokeObjectURL(img.src);
    };
    img.src = URL.createObjectURL(file);
});

// Brightness (0-1) of each pixel of the depth image, stretched to the picture's size.
function depthImageBrightness(width, height) {
    const depthCanvas = document.createElement('canvas');
    depthCanvas.width = width;
    depthCanvas.height = height;
    const depthCtx = depthCanvas.getContext('2d');
    depthCtx.drawImage(depthImage, 0, 0, width, height);
    const data = depthCtx.getImageData(0, 0, width, height).data;
    const out = new Float32Array(width * height);
    for (let i = 0, p = 0; i < data.length; i += 4, p++) {
        out[p] = luminance(data[i], data[i + 1], data[i + 2]);
    }
    return out;
}

const luminance = (r, g, b) => (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;

// --- Image → blocks ---------------------------------------------------------

let previewTimer = null;
function schedulePreview() {
    downloadLink.style.display = 'none';
    clearTimeout(previewTimer);
    previewTimer = setTimeout(updatePreview, 60);
}

function updatePreview() {
    if (mode.value === 'statue') {
        updateStatue();
        return;
    }
    if (mode.value === 'gate') {
        updateGate();
        return;
    }
    if (!originalImage) {
        // Nothing to show yet (or a statue was showing before switching back).
        current = null;
        stats.textContent = '';
        $('materialsBox').style.display = 'none';
        canvas.width = 0;
        render3d();
        return;
    }

    const width = clampSize(Number(widthInput.value));
    const height = clampSize(Number(heightInput.value));
    canvas.width = width;
    canvas.height = height;
    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(originalImage, 0, 0, width, height);

    const choices = allBlocks.filter((block) => enabledBlocks.has(block.id));
    if (!choices.length) {
        current = null;
        stats.textContent = 'No blocks are switched on. Choose at least one block to use.';
        $('materialsBox').style.display = 'none';
        render3d();
        return;
    }

    const imageData = ctx.getImageData(0, 0, width, height);
    const data = imageData.data;
    const matcher = createMatcher(choices);
    const { blockNames, blockColors, blockGlass } = matcher;
    const pixels = new Int32Array(width * height);
    // Brightness of the original picture, for relief.
    const brightness = new Float32Array(width * height);

    for (let i = 0, p = 0; i < data.length; i += 4, p++) {
        brightness[p] = luminance(data[i], data[i + 1], data[i + 2]);
        if (transparent.checked && data[i + 3] < 128) {
            pixels[p] = -1;
            data[i + 3] = 0;
            continue;
        }
        const idx = matcher.match(data[i], data[i + 1], data[i + 2]);
        pixels[p] = idx;
        // Glass is shown lit from behind, like a window in daylight.
        const shown = blockGlass[idx] ? throughGlass(blockColors[idx], SKY) : blockColors[idx];
        [data[i], data[i + 1], data[i + 2]] = shown;
        data[i + 3] = 255;
    }
    ctx.putImageData(imageData, 0, 0);

    // Relief: how many blocks each pixel sticks out towards the viewer.
    const maxRelief = clampDepth(Number(reliefDepthInput.value));
    let reliefSource = null;
    if (relief.value === 'bright') reliefSource = brightness;
    if (relief.value === 'dark') reliefSource = brightness.map((v) => 1 - v);
    if (relief.value === 'depth' && depthImage) reliefSource = depthImageBrightness(width, height);
    const reliefHeights = reliefSource && Uint8Array.from(reliefSource, (v) => Math.round(v * maxRelief));

    // A flag pole is an extra column on the left, running twice the flag's height.
    const pole = shapeType.value === 'wave' && $('flagPole').checked;
    const poleIndex = pole ? matcher.add(POLE_BLOCK.id, POLE_BLOCK.color) : -1;
    const left = pole ? 1 : 0;
    const gridWidth = width + left;
    const gridHeight = pole ? height * 2 : height;
    const pixelAt = (x, y) => {
        if (x < left) return poleIndex;
        return y < height ? pixels[y * width + x - left] : -1;
    };
    // The back of a double-sided picture shows it mirrored, but the pole stays put.
    const backAt = (x, y) => x < left ? poleIndex : pixelAt(gridWidth - 1 - (x - left), y);

    const shape = voxelize(gridWidth, gridHeight, pixelAt, getAngles(), solid.checked, {
        type: shapeType.value,
        wrap: Number($('wrap').value),
        inside: $('inside').checked,
        thickness: clampDepth(Number(thicknessInput.value)),
        reliefAt: reliefHeights && ((x, y) => x < left || y >= height ? 0 : reliefHeights[y * width + x - left]),
        maxRelief,
        waveHeight: Math.max(0, Math.min(MAX_DEPTH, Number($('waveHeight').value) || 0)),
        waves: Math.max(0.5, Math.min(4, Number($('waves').value) || 1.5)),
        backAt: $('doubleSided').checked ? backAt : null
    });
    current = { shape, blockNames, blockColors, blockGlass };

    const count = shape.hits.length / 4;
    const radius = Number.isFinite(shape.radius) ? ` · radius ${Math.round(shape.radius)}` : '';
    stats.textContent = count
        ? `${shape.sizeX} × ${shape.sizeY} × ${shape.sizeZ} (W × H × L)${radius} · ${count.toLocaleString()} blocks · ${finalBlocks().names.length} block types`
        : 'Nothing to build — the picture is fully transparent.';
    renderMaterials();
    render3d();
}

// Matches colours to the switched-on blocks, numbering each block the first
// time it is used. blockNames holds the matched blocks; blockColors how each
// one looks once any swap is applied (a typed-in block keeps the matched
// colour); blockGlass whether it's see-through glass, for the previews.
function createMatcher(choices) {
    const colors = choices.map((block) => block.color);
    const blockNames = [];
    const blockColors = [];
    const blockGlass = [];
    const indexOfChoice = new Map();
    const nearestCache = new Map();
    // Each block gets one number, whether it was matched or placed by name.
    const indexOfName = new Map();
    const add = (name, color) => {
        if (indexOfName.has(name)) return indexOfName.get(name);
        indexOfName.set(name, blockNames.length);
        blockNames.push(name);
        blockColors.push(blockById.get(swaps.get(name))?.color ?? color);
        blockGlass.push(isGlass(swaps.get(name) ?? name));
        return blockNames.length - 1;
    };
    const match = (r, g, b) => {
        const key = (r << 16) | (g << 8) | b;
        let c = nearestCache.get(key);
        if (c === undefined) {
            c = findClosestColor(r, g, b, colors);
            nearestCache.set(key, c);
        }
        let idx = indexOfChoice.get(c);
        if (idx === undefined) {
            idx = add(choices[c].id, colors[c]);
            indexOfChoice.set(c, idx);
        }
        return idx;
    };
    // A block placed by name, not matched from a colour.
    const namedIds = new Set();
    const named = (id) => {
        namedIds.add(id);
        return add(id, NAMED_COLORS[id] ?? blockById.get(id)?.color ?? [128, 128, 128]);
    };
    return { blockNames, blockColors, blockGlass, namedIds, add, match, named };
}

function findClosestColor(r, g, b, colors) {
    let best = 0;
    let minDistance = Infinity;
    for (let i = 0; i < colors.length; i++) {
        const [mcR, mcG, mcB] = colors[i];
        const distance = (r - mcR) ** 2 + (g - mcG) ** 2 + (b - mcB) ** 2;
        if (distance < minDistance) {
            minDistance = distance;
            best = i;
        }
    }
    return best;
}

function renderMaterials() {
    const { shape, blockNames } = current;
    const counts = new Array(blockNames.length).fill(0);
    for (let i = 3; i < shape.hits.length; i += 4) counts[shape.hits[i]]++;
    const list = $('materials');
    list.innerHTML = '';
    blockNames
        .map((name, i) => [name, counts[i]])
        .filter(([, n]) => n > 0)
        .sort((a, b) => b[1] - a[1])
        .forEach(([name, n]) => {
            const row = document.createElement('div');
            row.className = 'block-row';

            const label = document.createElement('span');
            label.append(makeSwatch(blockById.get(name).color), shortName(name));

            const stacks = Math.floor(n / 64);
            const rest = n % 64;
            const amount = document.createElement('span');
            amount.textContent = n.toLocaleString() +
                (stacks ? ` (${stacks} stack${stacks > 1 ? 's' : ''}${rest ? ` + ${rest}` : ''})` : '');

            const swap = document.createElement('input');
            swap.setAttribute('list', 'blockOptions');
            swap.placeholder = 'Swap to...';
            swap.setAttribute('aria-label', `Swap ${shortName(name)} to`);
            swap.value = swaps.has(name) ? shortName(swaps.get(name)) : '';
            swap.addEventListener('focus', () => fillSwapOptions(name));
            swap.addEventListener('change', () => setSwap(name, swap.value));

            const remove = document.createElement('button');
            remove.type = 'button';
            remove.className = 'small';
            remove.textContent = "Don't use";
            // Blocks placed by name (flag pole, armour, walls) aren't matched
            // from colours, so they can only be swapped.
            remove.hidden = !isMatchable(name) || current.namedIds?.has(name);
            remove.addEventListener('click', () => {
                enabledBlocks.delete(name);
                blockPalette.value = 'custom';
                syncBlockPicker();
                schedulePreview();
            });

            const closest = document.createElement('div');
            closest.className = 'closest';
            closest.append('Closest:');
            for (const block of blocksByCloseness(name).slice(0, SUGGESTION_COUNT)) {
                const chip = document.createElement('button');
                chip.type = 'button';
                chip.className = 'small';
                chip.append(makeSwatch(block.color), shortName(block.id));
                chip.addEventListener('click', () => setSwap(name, shortName(block.id)));
                closest.appendChild(chip);
            }

            row.append(label, amount, swap, remove, closest);
            list.appendChild(row);
        });
    $('materialsBox').style.display = shape.hits.length ? 'block' : 'none';
    $('clearSwaps').style.display = blockNames.some((name) => swaps.has(name)) ? 'inline-block' : 'none';
}

// Blocks to actually place, with swaps applied. Two blocks swapped to the same
// target share one palette entry; remap[i] gives the entry for blockNames[i].
function finalBlocks() {
    const names = [];
    const remap = current.blockNames.map((name) => {
        const target = swaps.get(name) ?? name;
        if (!names.includes(target)) names.push(target);
        return names.indexOf(target);
    });
    return { names, remap };
}

// --- 3D preview ---------------------------------------------------------------

// Camera looks from the south-east, slightly above, like a player would.
const view = { yaw: -35, pitch: 25 };

// How glass is drawn: tinted light from a pale sky behind it, mixed with
// whatever solid blocks are behind it.
const SKY = [205, 225, 245];
const GLASS_OPACITY = 0.75;
const isGlass = (id) => /glass/.test(id);
const throughGlass = (glass, behind, shade = 1) =>
    glass.map((c, i) => behind[i] * (1 - GLASS_OPACITY) + c * shade * GLASS_OPACITY);

function render3d() {
    const W = preview.width;
    const H = preview.height;
    const img = previewCtx.createImageData(W, H);
    const px = img.data;
    // Background
    for (let i = 0; i < px.length; i += 4) {
        px[i] = 30; px[i + 1] = 34; px[i + 2] = 42; px[i + 3] = 255;
    }

    if (current && current.shape.hits.length) {
        const { shape, blockColors, blockGlass } = current;
        const { sizeX, sizeY, sizeZ, hits } = shape;
        // Camera rotation: yaw around Y, then pitch around X.
        const cy = Math.cos(view.yaw * Math.PI / 180), sy = Math.sin(view.yaw * Math.PI / 180);
        const cp = Math.cos(view.pitch * Math.PI / 180), sp = Math.sin(view.pitch * Math.PI / 180);
        const radius = Math.hypot(sizeX, sizeY, sizeZ) / 2 || 1;
        const scale = (Math.min(W, H) * 0.46) / radius;
        const half = Math.max(1, Math.ceil(scale * 0.55));
        const depth = new Float32Array(W * H).fill(Infinity);
        // Glass is kept apart: the nearest glass in front of each pixel, its
        // colour, and which block it is (to draw each block's frame).
        const glassDepth = new Float32Array(W * H).fill(Infinity);
        const glassColor = new Uint8ClampedArray(W * H * 3);
        const glassBlock = new Int32Array(W * H).fill(-1);
        const framed = half >= 3;

        for (let i = 0; i < hits.length; i += 4) {
            const x = hits[i] - sizeX / 2 + 0.5;
            const y = hits[i + 1] - sizeY / 2 + 0.5;
            const z = hits[i + 2] - sizeZ / 2 + 0.5;
            // yaw
            const x1 = x * cy - z * sy;
            const z1 = x * sy + z * cy;
            // pitch
            const y2 = y * cp - z1 * sp;
            const z2 = y * sp + z1 * cp;
            const sx = Math.round(W / 2 + x1 * scale);
            const syy = Math.round(H / 2 - y2 * scale);
            const d = -z2;
            const [r, g, b] = blockColors[hits[i + 3]];
            const glass = blockGlass[hits[i + 3]];
            for (let py = syy - half; py < syy + half; py++) {
                if (py < 0 || py >= H) continue;
                for (let qx = sx - half; qx < sx + half; qx++) {
                    if (qx < 0 || qx >= W) continue;
                    const k = py * W + qx;
                    if (glass) {
                        if (d >= glassDepth[k]) continue;
                        glassDepth[k] = d;
                        glassColor[k * 3] = r;
                        glassColor[k * 3 + 1] = g;
                        glassColor[k * 3 + 2] = b;
                        glassBlock[k] = i;
                        continue;
                    }
                    if (d >= depth[k]) continue;
                    depth[k] = d;
                    px[k * 4] = r;
                    px[k * 4 + 1] = g;
                    px[k * 4 + 2] = b;
                }
            }
        }

        // Shade by depth so curves and relief read as 3D: further parts are a
        // little darker, and a step away from the viewer casts a soft edge.
        for (let k = 0; k < W * H; k++) {
            if (depth[k] === Infinity) continue;
            let shade = 1 - 0.3 * (depth[k] + radius) / (2 * radius);
            const above = k - W - 1;
            if (above >= 0 && depth[above] !== Infinity) {
                shade *= Math.max(0.6, Math.min(1.15, 1 - (depth[k] - depth[above]) * 0.35));
            }
            px[k * 4] *= shade;
            px[k * 4 + 1] *= shade;
            px[k * 4 + 2] *= shade;
        }

        // Lay the glass over what's behind it: solid blocks, or the sky.
        for (let k = 0; k < W * H; k++) {
            if (glassDepth[k] >= depth[k]) continue;
            const behind = depth[k] === Infinity ? SKY : [px[k * 4], px[k * 4 + 1], px[k * 4 + 2]];
            let shade = 1 - 0.3 * (glassDepth[k] + radius) / (2 * radius);
            // Light frame where one glass block meets another, like the game's texture.
            const edge = framed && ((k % W > 0 && glassBlock[k - 1] !== glassBlock[k]) || (k >= W && glassBlock[k - W] !== glassBlock[k]));
            if (edge) shade *= 1.4;
            const color = [glassColor[k * 3], glassColor[k * 3 + 1], glassColor[k * 3 + 2]];
            [px[k * 4], px[k * 4 + 1], px[k * 4 + 2]] = throughGlass(color, behind, shade);
        }
    }
    previewCtx.putImageData(img, 0, 0);
    drawCompass();
}

function drawCompass() {
    const cy = Math.cos(view.yaw * Math.PI / 180), sy = Math.sin(view.yaw * Math.PI / 180);
    const sp = Math.max(0.6, Math.abs(Math.sin(view.pitch * Math.PI / 180)));
    const cx0 = 36, cy0 = preview.height - 36, r = 22;
    previewCtx.font = 'bold 11px sans-serif';
    previewCtx.textAlign = 'center';
    previewCtx.textBaseline = 'middle';
    for (const [label, x, z] of [['N', 0, -1], ['S', 0, 1], ['E', 1, 0], ['W', -1, 0]]) {
        const x1 = x * cy - z * sy;
        const z1 = x * sy + z * cy;
        previewCtx.fillStyle = label === 'N' ? '#ff6b6b' : '#cfd6e0';
        previewCtx.fillText(label, cx0 + x1 * r, cy0 + z1 * sp * r);
    }
}

let drag = null;
preview.addEventListener('pointerdown', (e) => {
    drag = { x: e.clientX, y: e.clientY, yaw: view.yaw, pitch: view.pitch };
    preview.setPointerCapture(e.pointerId);
});
preview.addEventListener('pointermove', (e) => {
    if (!drag) return;
    view.yaw = drag.yaw + (e.clientX - drag.x) * 0.5;
    view.pitch = Math.max(-89, Math.min(89, drag.pitch + (e.clientY - drag.y) * 0.5));
    render3d();
});
preview.addEventListener('pointerup', () => { drag = null; });

// --- Player statue ---------------------------------------------------------------

const mode = $('mode');
let statueSkin = null;
let statueName = 'statue';

function updateStatueControls() {
    const statue = mode.value !== 'picture';
    for (const el of document.querySelectorAll('[data-modes]')) {
        el.hidden = !el.dataset.modes.split(' ').includes(mode.value);
    }
    $('statueLegend').textContent = mode.value === 'gate' ? 'Guards' : 'Player statue';
    $('canvasCaption').textContent = statue ? 'Skin' : 'Picture in blocks';
    canvas.style.width = statue ? '192px' : '';
    const armour = $('armour').value;
    $('armourPieces').hidden = armour === 'none';
    $('leatherColorLabel').hidden = armour !== 'leather';
    $('armourLookLabel').hidden = !armourTextures || armour === 'none';
    const cape = $('cape').value;
    $('capeColorLabel').hidden = cape !== 'colour';
    $('capeUpload').hidden = cape !== 'image';
    $('capeHint').hidden = cape !== 'image';
    $('mainMaterialLabel').hidden = !takesMaterial($('mainHand').value);
    $('offMaterialLabel').hidden = !takesMaterial($('offHand').value);
}

let gateVisited = false;
mode.addEventListener('change', () => {
    // Guards look best a little shorter than the wall, so start them at 32 tall.
    if (mode.value === 'gate' && !gateVisited) {
        gateVisited = true;
        $('statueScale').value = '1';
    }
    updateStatueControls();
    schedulePreview();
});

for (const id of ['armour', 'mainHand', 'offHand', 'cape']) {
    $(id).addEventListener('change', () => {
        updateStatueControls();
        schedulePreview();
    });
}
for (const id of ['slim', 'statueScale', 'hollow', 'pose', 'leatherColor', 'helmet', 'chestplate', 'leggings', 'boots', 'mainMaterial', 'offMaterial', 'armourLook', 'capeColor']) {
    $(id).addEventListener('change', schedulePreview);
}
$('headTurn').addEventListener('input', () => {
    $('headTurnValue').value = $('headTurn').value;
    schedulePreview();
});
$('headTurnValue').addEventListener('input', () => {
    $('headTurn').value = $('headTurnValue').value;
    schedulePreview();
});

function useSkin(img, name) {
    if (img.width !== 64 || (img.height !== 64 && img.height !== 32)) {
        alert('That isn\'t a Minecraft skin. Skins are 64x64 (or old-style 64x32) PNG files.');
        return;
    }
    const skinCanvas = document.createElement('canvas');
    skinCanvas.width = img.width;
    skinCanvas.height = img.height;
    const skinCtx = skinCanvas.getContext('2d');
    skinCtx.drawImage(img, 0, 0);
    statueSkin = skinCtx.getImageData(0, 0, img.width, img.height);
    statueName = name.replace(/[^\w-]+/g, '_') || 'statue';
    $('slim').checked = looksSlim(statueSkin);
    $('skinHint').textContent = `Using ${name}'s skin${$('slim').checked ? ' (slim arms)' : ''}.`;
    schedulePreview();
}

$('skinLoader').addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (!file) {
        return;
    }
    const img = new Image();
    img.onload = () => {
        useSkin(img, file.name.replace(/\.[^.]+$/, ''));
        URL.revokeObjectURL(img.src);
    };
    img.onerror = () => {
        alert('Failed to load the skin. Please choose a PNG skin file.');
        URL.revokeObjectURL(img.src);
    };
    img.src = URL.createObjectURL(file);
});

// Skins by username come from mc-heads.net, which serves them to web pages.
$('loadUsername').addEventListener('click', () => {
    const name = $('username').value.trim();
    if (!/^[A-Za-z0-9_]{1,16}$/.test(name)) {
        alert('Minecraft usernames are 1 to 16 letters, numbers or underscores.');
        return;
    }
    $('skinHint').textContent = `Loading ${name}'s skin...`;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => useSkin(img, name);
    img.onerror = () => {
        $('skinHint').textContent = `Couldn't load a skin for ${name}. Check the spelling, or upload the skin file instead.`;
    };
    img.src = `https://mc-heads.net/skin/${encodeURIComponent(name)}`;
});
$('username').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') $('loadUsername').click();
});

// The statue settings, shared by statues and gate guards.
function statueOptions() {
    const hex = $('leatherColor').value;
    return {
        slim: $('slim').checked,
        scale: Number($('statueScale').value),
        pose: $('pose').value,
        headTurn: Number($('headTurn').value) || 0,
        armour: {
            material: $('armour').value,
            color: [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)),
            helmet: $('helmet').checked,
            chestplate: $('chestplate').checked,
            leggings: $('leggings').checked,
            boots: $('boots').checked,
            textures: $('armourLook').value === 'game' ? armourTextures?.[$('armour').value] : undefined
        },
        cape: capeTexture(),
        mainHand: { type: $('mainHand').value, material: $('mainMaterial').value },
        offHand: { type: $('offHand').value, material: $('offMaterial').value },
        hollow: $('hollow').checked
    };
}

// --- The game's armour textures, read from the player's own game file --------

// Material -> { layer1, layer2, overlay1, overlay2 } as ImageData.
let armourTextures = null;
const ARMOUR_MATERIALS = ['leather', 'chainmail', 'iron', 'gold', 'diamond', 'netherite', 'copper'];

// Where each texture lives: newer versions (1.21.2 and later) first, then older ones.
const armourPaths = (material) => ({
    layer1: [`assets/minecraft/textures/entity/equipment/humanoid/${material}.png`,
        `assets/minecraft/textures/models/armor/${material}_layer_1.png`],
    layer2: [`assets/minecraft/textures/entity/equipment/humanoid_leggings/${material}.png`,
        `assets/minecraft/textures/models/armor/${material}_layer_2.png`],
    overlay1: [`assets/minecraft/textures/entity/equipment/humanoid/${material}_overlay.png`,
        `assets/minecraft/textures/models/armor/${material}_layer_1_overlay.png`],
    overlay2: [`assets/minecraft/textures/entity/equipment/humanoid_leggings/${material}_overlay.png`,
        `assets/minecraft/textures/models/armor/${material}_layer_2_overlay.png`]
});

async function pngToImageData(bytes) {
    const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
    const c = document.createElement('canvas');
    c.width = bitmap.width;
    c.height = bitmap.height;
    const cctx = c.getContext('2d');
    cctx.drawImage(bitmap, 0, 0);
    return cctx.getImageData(0, 0, bitmap.width, bitmap.height);
}

// Textures may be bigger than 64x32 (high-resolution packs): shrink to the game's grid.
function toArmourGrid(image) {
    if (image.width === 64 && image.height === 32) return image;
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 32;
    const cctx = c.getContext('2d');
    cctx.imageSmoothingEnabled = false;
    const src = document.createElement('canvas');
    src.width = image.width;
    src.height = image.height;
    src.getContext('2d').putImageData(image, 0, 0);
    cctx.drawImage(src, 0, 0, 64, 32);
    return cctx.getImageData(0, 0, 64, 32);
}

$('armourJar').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) {
        return;
    }
    $('armourHint').textContent = `Reading ${file.name}...`;
    try {
        const wanted = new Set(ARMOUR_MATERIALS.flatMap((m) => Object.values(armourPaths(m)).flat()));
        const files = await readZip(await file.arrayBuffer(), (name) => wanted.has(name));
        const found = {};
        for (const material of ARMOUR_MATERIALS) {
            const textures = {};
            for (const [layer, paths] of Object.entries(armourPaths(material))) {
                const path = paths.find((p) => files.has(p));
                if (path) textures[layer] = toArmourGrid(await pngToImageData(files.get(path)));
            }
            if (textures.layer1 && textures.layer2) found[material] = textures;
        }
        const names = Object.keys(found);
        if (!names.length) {
            $('armourHint').textContent = `No armour textures found in ${file.name}. Choose a Minecraft version .jar, or a resource pack .zip with armour in it.`;
            return;
        }
        armourTextures = { ...(armourTextures ?? {}), ...found };
        $('armourLook').value = 'game';
        $('armourHint').textContent = `Using the game's armour textures from ${file.name} (${names.join(', ')}). Load another file to add or replace textures.`;
        updateStatueControls();
        schedulePreview();
    } catch (err) {
        $('armourHint').textContent = `Couldn't read ${file.name}: ${err.message}`;
    }
});

// --- Capes ---------------------------------------------------------------------------

let capeImage = null;

// A plain cape: the chosen colour, a little darker round the edges.
function plainCape(color) {
    const data = new Uint8ClampedArray(64 * 32 * 4);
    for (let y = 0; y < 32; y++) {
        for (let x = 0; x < 64; x++) {
            const edge = x === 1 || x === 10 || x === 12 || x === 21 || y === 1 || y === 16;
            const shade = edge ? 0.75 : 1;
            data.set([color[0] * shade, color[1] * shade, color[2] * shade, 255], (y * 64 + x) * 4);
        }
    }
    return { width: 64, height: 32, data };
}

function capeTexture() {
    if ($('cape').value === 'colour') {
        const hex = $('capeColor').value;
        return plainCape([1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)));
    }
    if ($('cape').value === 'image') return capeImage;
    return null;
}

$('capeLoader').addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (!file) {
        return;
    }
    const img = new Image();
    img.onload = () => {
        if (img.width * 2 !== img.height * 4 && img.width !== img.height * 2) {
            alert('Cape images are twice as wide as they are tall, like 64x32.');
        } else {
            const c = document.createElement('canvas');
            c.width = 64;
            c.height = 32;
            const cctx = c.getContext('2d');
            cctx.imageSmoothingEnabled = false;
            cctx.drawImage(img, 0, 0, 64, 32);
            capeImage = cctx.getImageData(0, 0, 64, 32);
            schedulePreview();
        }
        URL.revokeObjectURL(img.src);
    };
    img.onerror = () => {
        alert('Failed to load the cape image.');
        URL.revokeObjectURL(img.src);
    };
    img.src = URL.createObjectURL(file);
});

// Shows the skin in the small preview, and returns it.
function showSkin() {
    const skin = statueSkin ?? mannequinSkin();
    canvas.width = skin.width;
    canvas.height = skin.height;
    ctx.putImageData(new ImageData(new Uint8ClampedArray(skin.data), skin.width, skin.height), 0, 0);
    return skin;
}

// Turns a model (statue or gate) into blocks: colours matched to the
// switched-on blocks, named blocks placed as they are. Then shows it.
function showModel(model) {
    const choices = allBlocks.filter((block) => enabledBlocks.has(block.id));
    if (!choices.length) {
        current = null;
        stats.textContent = 'No blocks are switched on. Choose at least one block to use.';
        $('materialsBox').style.display = 'none';
        render3d();
        return;
    }
    const matcher = createMatcher(choices);
    const hits = new Int32Array(model.voxels.length);
    for (let i = 0; i < hits.length; i += 4) {
        const value = model.voxels[i + 3];
        hits[i] = model.voxels[i];
        hits[i + 1] = model.voxels[i + 1];
        hits[i + 2] = model.voxels[i + 2];
        hits[i + 3] = value < 0
            ? matcher.named(model.names[-value - 1])
            : matcher.match(value >> 16, (value >> 8) & 255, value & 255);
    }
    const shape = { sizeX: model.sizeX, sizeY: model.sizeY, sizeZ: model.sizeZ, hits, radius: Infinity };
    current = {
        shape,
        blockNames: matcher.blockNames,
        blockColors: matcher.blockColors,
        blockGlass: matcher.blockGlass,
        namedIds: matcher.namedIds
    };

    stats.textContent = `${shape.sizeX} × ${shape.sizeY} × ${shape.sizeZ} (W × H × L) · ${(hits.length / 4).toLocaleString()} blocks · ${finalBlocks().names.length} block types`
        + (model.warning ? ` · ${model.warning}` : '');
    renderMaterials();
    render3d();
}

function updateStatue() {
    const skin = showSkin();
    showModel(buildStatue(skin, statueOptions(), getAngles()));
}

// --- Gate -------------------------------------------------------------------------

const intIn = (id, lo, hi) => Math.max(lo, Math.min(hi, Math.round(Number($(id).value)) || lo));

for (const id of ['gateWidth', 'gateHeight', 'gateThickness', 'wallBlock', 'battlements', 'openWidth', 'openHeight',
    'arched', 'gateFill', 'wallPicture', 'guards', 'guardFacing', 'mirrorGuard']) {
    $(id).addEventListener('change', schedulePreview);
}

function updateGate() {
    const skin = showSkin();
    const width = intIn('gateWidth', 5, 256);
    const height = intIn('gateHeight', 5, 256);

    // The picture, stretched over the wall's front.
    let pictureAt = null;
    if ($('wallPicture').checked && originalImage) {
        canvas.width = width;
        canvas.height = height;
        ctx.clearRect(0, 0, width, height);
        ctx.drawImage(originalImage, 0, 0, width, height);
        const data = ctx.getImageData(0, 0, width, height).data;
        pictureAt = (x, y) => {
            const i = (y * width + x) * 4;
            if (transparent.checked && data[i + 3] < 128) return -1;
            return (data[i] << 16) | (data[i + 1] << 8) | data[i + 2];
        };
    }

    showModel(buildGate({
        width,
        height,
        thickness: intIn('gateThickness', 1, 16),
        wallBlock: $('wallBlock').value,
        opening: { width: intIn('openWidth', 1, 254), height: intIn('openHeight', 1, 256), arched: $('arched').checked },
        fill: $('gateFill').value,
        battlements: $('battlements').checked,
        pictureAt,
        guards: $('guards').value === '2'
            ? { skin, statue: statueOptions(), mirror: $('mirrorGuard').checked, facing: $('guardFacing').value }
            : null
    }));
}

// --- Export -------------------------------------------------------------------

$('generate').addEventListener('click', async () => {
    if (mode.value === 'picture' && !originalImage) {
        alert('Upload an image first.');
        return;
    }
    clearTimeout(previewTimer);
    updatePreview();
    if (!current || !current.shape.hits.length) {
        return;
    }

    const { names, remap } = finalBlocks();
    const hits = current.shape.hits.slice();
    for (let i = 3; i < hits.length; i += 4) hits[i] = remap[hits[i]];
    const angles = getAngles();
    const name = { picture: imageName, statue: statueName, gate: `${statueName === 'statue' ? '' : `${statueName}_`}gate` }[mode.value];
    const bytes = await buildLitematic({ ...current.shape, hits }, names, {
        name,
        description: `Made with Instamapart. Tilt ${angles.tilt}°, turn ${angles.turn}°, spin ${angles.spin}°.`
    });
    const blob = new Blob([bytes], { type: 'application/octet-stream' });
    if (downloadLink.href) URL.revokeObjectURL(downloadLink.href);
    downloadLink.href = URL.createObjectURL(blob);
    downloadLink.download = `${name}.litematic`;
    downloadLink.style.display = 'inline-block';
});

renderBlockPicker();
updateShapeControls();
updateStatueControls();
// The browser may have kept the form's choices from last time (e.g. statue
// mode after a reload), so build whatever they ask for.
updatePreview();
render3d();
