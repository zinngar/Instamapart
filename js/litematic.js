// Builds a Litematica (.litematic) schematic: gzipped NBT with one region.
import { nbt, writeNbt, gzip } from './nbt.js';

// 1.21.1. Litematica upgrades older data versions, and the blocks used here
// exist in every version since 1.19.
const DATA_VERSION = 3955;

/**
 * @param {{sizeX:number, sizeY:number, sizeZ:number, hits:Int32Array}} shape  from voxelize()
 * @param {string[]} blockNames  palette index -> block id, e.g. "minecraft:white_wool". Panes,
 *        iron bars and fences get their connections worked out automatically.
 * @param {{name:string, author?:string, description?:string}} info
 * @returns {Promise<Uint8Array>} file contents
 */
export async function buildLitematic(shape, blockNames, info) {
    const { sizeX, sizeY, sizeZ } = shape;
    const volume = sizeX * sizeY * sizeZ;
    const { hits, names } = connectThinBlocks(shape, blockNames);

    // Litematica requires air at palette index 0.
    const palette = ['minecraft:air', ...names];
    const bits = Math.max(2, Math.ceil(Math.log2(palette.length)));

    // Litematica packs entries back to back across longs (unlike vanilla chunks,
    // entries may straddle two longs). Pack into 32-bit words, then view them as
    // little-endian 64-bit longs.
    const longCount = Math.ceil(volume * bits / 64);
    const words = new Uint32Array(longCount * 2);
    for (let i = 0; i < hits.length; i += 4) {
        const index = hits[i + 1] * sizeX * sizeZ + hits[i + 2] * sizeX + hits[i];
        const value = hits[i + 3] + 1;
        const bit = index * bits;
        for (let b = 0; b < bits; b++) {
            if (value & (1 << b)) {
                const g = bit + b;
                words[g >>> 5] |= 1 << (g & 31);
            }
        }
    }
    const blockStates = new BigInt64Array(words.buffer);

    const now = Date.now();
    const region = nbt.compound({
        Position: nbt.compound({ x: nbt.int(0), y: nbt.int(0), z: nbt.int(0) }),
        Size: nbt.compound({ x: nbt.int(sizeX), y: nbt.int(sizeY), z: nbt.int(sizeZ) }),
        BlockStatePalette: nbt.list('compound', palette.map(blockStateTag)),
        BlockStates: nbt.longArray(blockStates),
        TileEntities: nbt.list('compound', []),
        Entities: nbt.list('compound', []),
        PendingBlockTicks: nbt.list('compound', []),
        PendingFluidTicks: nbt.list('compound', [])
    });

    const root = nbt.compound({
        Version: nbt.int(6),
        SubVersion: nbt.int(1),
        MinecraftDataVersion: nbt.int(DATA_VERSION),
        Metadata: nbt.compound({
            Name: nbt.string(info.name),
            Author: nbt.string(info.author ?? 'Instamapart'),
            Description: nbt.string(info.description ?? ''),
            RegionCount: nbt.int(1),
            TotalBlocks: nbt.int(hits.length / 4),
            TotalVolume: nbt.int(volume),
            TimeCreated: nbt.long(now),
            TimeModified: nbt.long(now),
            EnclosingSize: nbt.compound({ x: nbt.int(sizeX), y: nbt.int(sizeY), z: nbt.int(sizeZ) })
        }),
        Regions: nbt.compound({ [info.name]: region })
    });

    return gzip(writeNbt(root));
}

// "minecraft:glass_pane[east=true,west=false]" -> { Name, Properties }
function blockStateTag(state) {
    const match = state.match(/^([^[]+)(?:\[(.*)\])?$/);
    const tag = { Name: nbt.string(match[1]) };
    if (match[2]) {
        tag.Properties = nbt.compound(Object.fromEntries(
            match[2].split(',').map((pair) => pair.split('=')).map(([k, v]) => [k, nbt.string(v)])
        ));
    }
    return tag;
}

const isPane = (name) => /(_pane|:iron_bars)$/.test(name);
const isFence = (name) => /_fence$/.test(name);

// Panes, iron bars and fences only look right in a pasted schematic when
// their sides are set to join their neighbours, so work those out here.
// Panes join anything except fences; fences join anything except panes.
function connectThinBlocks(shape, blockNames) {
    if (!blockNames.some((name) => isPane(name) || isFence(name))) {
        return { hits: shape.hits, names: blockNames };
    }

    const { sizeX, sizeY, sizeZ } = shape;
    const hits = shape.hits.slice();
    const at = new Map();
    for (let i = 0; i < hits.length; i += 4) {
        at.set((hits[i + 1] * sizeZ + hits[i + 2]) * sizeX + hits[i], hits[i + 3]);
    }
    const neighbour = (x, y, z) => {
        if (x < 0 || x >= sizeX || z < 0 || z >= sizeZ) return null;
        const id = at.get((y * sizeZ + z) * sizeX + x);
        return id === undefined ? null : blockNames[id];
    };

    const names = blockNames.slice();
    const stateIndex = new Map();
    for (let i = 0; i < hits.length; i += 4) {
        const name = blockNames[hits[i + 3]];
        const pane = isPane(name);
        if (!pane && !isFence(name)) continue;
        const [x, y, z] = [hits[i], hits[i + 1], hits[i + 2]];
        const joins = (other) => other !== null && (pane ? !isFence(other) : !isPane(other));
        const sides = {
            east: joins(neighbour(x + 1, y, z)),
            north: joins(neighbour(x, y, z - 1)),
            south: joins(neighbour(x, y, z + 1)),
            west: joins(neighbour(x - 1, y, z))
        };
        const state = `${name}[${Object.entries(sides).map(([k, v]) => `${k}=${v}`).join(',')},waterlogged=false]`;
        let index = stateIndex.get(state);
        if (index === undefined) {
            index = names.length;
            names.push(state);
            stateIndex.set(state, index);
        }
        hits[i + 3] = index;
    }
    return { hits, names };
}
