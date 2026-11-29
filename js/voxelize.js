// Places a picture into 3D block space as a shape, at any orientation.
//
// The picture starts upright, facing south (+Z), so someone standing south of
// it looking north sees it the right way round. Its middle sits at 0,0,0.
// It can be:
//   flat     - a plain wall
//   cylinder - wrapped around a vertical tower (or the inside of a curved wall)
//   sphere   - wrapped onto a ball (or the inside of a dome)
//   wave     - rippled like a flag, still at the left edge (the pole side)
// and it can be made thick (extruded backwards) or carved in relief (each
// pixel pushed towards the viewer by its own height). Thick pictures can be
// double-sided: the back half shows the picture mirrored, so it reads the
// right way round from behind too.
//
// Then the whole shape is rotated by:
//   spin - turns the picture within its own plane (around Z)
//   tilt - leans the top away from the viewer (around X); 90 = lying flat, top pointing north
//   turn - turns the whole thing around the vertical axis (around Y)
//
// Every candidate block is mapped back into picture space (u across, v up, w
// out of the picture); blocks whose centre lies within the picture's surface
// get that pixel's colour. This inverse mapping means rotated and curved
// pictures never end up with missing pixels.

const EPS = 1e-6;
const rad = (deg) => deg * Math.PI / 180;

// Rounds away float noise so exact angles (0, 90, 45...) give clean grids.
const snap = (v) => Math.abs(v - Math.round(v)) < 1e-9 ? Math.round(v) : v;

function multiply(a, b) {
    const out = [];
    for (let r = 0; r < 3; r++) {
        for (let c = 0; c < 3; c++) {
            out[r * 3 + c] = a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c];
        }
    }
    return out;
}

export function rotationMatrix({ tilt, turn, spin }) {
    const [t, y, s] = [rad(-tilt), rad(-turn), rad(spin)];
    const rx = [1, 0, 0, 0, Math.cos(t), -Math.sin(t), 0, Math.sin(t), Math.cos(t)];
    const ry = [Math.cos(y), 0, Math.sin(y), 0, 1, 0, -Math.sin(y), 0, Math.cos(y)];
    const rz = [Math.cos(s), -Math.sin(s), 0, Math.sin(s), Math.cos(s), 0, 0, 0, 1];
    return multiply(ry, multiply(rx, rz)).map(snap);
}

// The maths for one shape: picture space <-> unrotated block space.
function makeSurface(type, width, wrap, inside, waveHeight, waves) {
    if (type === 'wave') {
        // Sideways offset grows from the pole so that edge stays put.
        const k = 2 * Math.PI * waves;
        const along = (u) => Math.max(0, Math.min(1, (u + width / 2) / width));
        const offset = (u) => { const s = along(u); return waveHeight * s * Math.sin(k * s); };
        const slope = (u) => { const s = along(u); return waveHeight / width * (Math.sin(k * s) + s * k * Math.cos(k * s)); };
        // Steepest the ripple gets, to know how far a line can be from the surface.
        const stretch = Math.hypot(waveHeight / width * (1 + k), 1);
        return {
            radius: Infinity,
            toPicture: (q, out) => {
                const g = slope(q[0]);
                const len = Math.hypot(g, 1);
                // Depth is measured square-on to the cloth, not straight back.
                out[0] = q[0]; out[1] = q[1]; out[2] = (q[2] - offset(q[0])) / len;
                out[3] = -g / len; out[4] = 0; out[5] = 1 / len;
            },
            fromPicture: (u, v, w) => [u, v, w + offset(u)],
            span: (o, e, wLo, wHi) => {
                const lo = Math.min(wLo, wLo * stretch) - waveHeight;
                const hi = Math.max(wHi, wHi * stretch) + waveHeight;
                if (Math.abs(e[2]) < 1e-12) return o[2] >= lo && o[2] <= hi ? [-Infinity, Infinity] : null;
                const t1 = (lo - o[2]) / e[2];
                const t2 = (hi - o[2]) / e[2];
                return [Math.min(t1, t2), Math.max(t1, t2)];
            }
        };
    }

    if (type === 'flat') {
        return {
            radius: Infinity,
            toPicture: (q, out) => {
                out[0] = q[0]; out[1] = q[1]; out[2] = q[2];
                out[3] = 0; out[4] = 0; out[5] = 1;
            },
            fromPicture: (u, v, w) => [u, v, w],
            // w along a line is linear, so the line is inside for one stretch.
            span: (o, e, wLo, wHi) => {
                if (Math.abs(e[2]) < 1e-12) return o[2] >= wLo && o[2] <= wHi ? [-Infinity, Infinity] : null;
                const t1 = (wLo - o[2]) / e[2];
                const t2 = (wHi - o[2]) / e[2];
                return [Math.min(t1, t2), Math.max(t1, t2)];
            }
        };
    }

    // The picture's width covers `wrap` degrees of the circle.
    const R = width / rad(Math.max(1, Math.min(360, wrap)));
    // Outside: centre behind the picture, picture faces away from it.
    // Inside: centre in front, picture faces towards it.
    const sign = inside ? -1 : 1;
    const cz = -sign * R;
    const sphere = type === 'sphere';

    return {
        radius: R,
        toPicture: (q, out) => {
            const dx = q[0];
            const dy = sphere ? q[1] : 0;
            const dz = q[2] - cz;
            const r = Math.hypot(dx, dy, dz) || EPS;
            out[0] = R * Math.atan2(dx, sign * dz);
            out[1] = sphere ? R * Math.asin(dy / r) : q[1];
            out[2] = sign * (r - R);
            out[3] = dx / r; out[4] = dy / r; out[5] = dz / r;
        },
        fromPicture: (u, v, w) => {
            const r = R + sign * w;
            const lon = u / R;
            const lat = sphere ? Math.max(-Math.PI / 2, Math.min(Math.PI / 2, v / R)) : 0;
            return [
                r * Math.cos(lat) * Math.sin(lon),
                sphere ? r * Math.sin(lat) : v,
                cz + sign * r * Math.cos(lat) * Math.cos(lon)
            ];
        },
        // Distance from the centre (or the axis) along a line is a quadratic,
        // so the line crosses the shell in up to two stretches. Returns the
        // outer stretch plus the hollow middle to skip.
        span: (o, e, wLo, wHi) => {
            const radii = [R + sign * wLo, R + sign * wHi];
            const rOut = Math.max(...radii);
            const rIn = Math.max(0, Math.min(...radii));
            const oz = o[2] - cz;
            const oy = sphere ? o[1] : 0;
            const ey = sphere ? e[1] : 0;
            const A = e[0] * e[0] + ey * ey + e[2] * e[2];
            const B = 2 * (o[0] * e[0] + oy * ey + oz * e[2]);
            const C = o[0] * o[0] + oy * oy + oz * oz;
            const roots = (r) => {
                if (A < 1e-12) return C <= r * r ? [-Infinity, Infinity] : null;
                const disc = B * B - 4 * A * (C - r * r);
                if (disc < 0) return null;
                const s = Math.sqrt(disc);
                return [(-B - s) / (2 * A), (-B + s) / (2 * A)];
            };
            const outer = roots(rOut);
            if (!outer) return null;
            const hollow = rIn > 0 ? roots(rIn) : null;
            return hollow ? [...outer, ...hollow] : outer;
        }
    };
}

/**
 * @param {number} width   picture width in pixels (= blocks)
 * @param {number} height  picture height in pixels
 * @param {(px: number, py: number) => number} pixelAt  palette index at a pixel, or -1 for empty
 * @param {{tilt:number, turn:number, spin:number}} angles  degrees
 * @param {boolean} solid  thicken diagonal surfaces so there are no see-through gaps
 * @param {object} [shape]
 * @param {'flat'|'cylinder'|'sphere'|'wave'} [shape.type]
 * @param {number} [shape.wrap]       degrees of the circle the picture's width covers
 * @param {boolean} [shape.inside]    picture on the inside of the curve
 * @param {number} [shape.thickness]  blocks deep, extruded backwards
 * @param {(px: number, py: number) => number} [shape.reliefAt]  blocks a pixel sticks out
 * @param {number} [shape.maxRelief]  largest value reliefAt can return
 * @param {number} [shape.waveHeight] how far a wave ripples, in blocks
 * @param {number} [shape.waves]      how many ripples across the picture
 * @param {(px: number, py: number) => number} [shape.backAt]  colour for the back half of a
 *        thick picture (usually the mirrored pixel), so it reads correctly from behind
 * @returns {{sizeX:number, sizeY:number, sizeZ:number, hits: Int32Array, radius:number}}
 *          filled blocks as flat [x, y, z, paletteIndex, ...] quadruples; everything else is air
 */
export function voxelize(width, height, pixelAt, angles, solid, shape = {}) {
    const {
        type = 'flat', wrap = 180, inside = false,
        thickness = 1, reliefAt = null, maxRelief = 0,
        waveHeight = 4, waves = 1.5, backAt = null
    } = shape;
    const m = rotationMatrix(angles);
    const surface = makeSurface(type, width, wrap, inside, waveHeight, waves);
    const fullWrap = type !== 'flat' && wrap >= 360;
    // Depth of the picture, before allowing for the surface's own thickness.
    const wBack = -(Math.max(1, thickness) - 1);
    const wFront = reliefAt ? maxRelief : 0;

    // Bounding box: sample the shape's outline and rotate it.
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    const steps = type === 'flat' ? 1 : 64;
    for (let i = 0; i <= steps; i++) {
        for (let j = 0; j <= steps; j++) {
            for (const w of [wBack - 1, wFront + 1]) {
                const q = surface.fromPicture(-width / 2 + width * i / steps, -height / 2 + height * j / steps, w);
                for (let k = 0; k < 3; k++) {
                    const p = m[k * 3] * q[0] + m[k * 3 + 1] * q[1] + m[k * 3 + 2] * q[2];
                    min[k] = Math.min(min[k], p);
                    max[k] = Math.max(max[k], p);
                }
            }
        }
    }
    const lo = min.map((v) => Math.floor(v) - 2);
    const hi = max.map((v) => Math.ceil(v) + 2);

    // Walk lines of blocks along the box's longest side. For each line, work
    // out where it passes through the shape and only test those blocks, so the
    // work stays proportional to the number of blocks, not the box volume.
    const extent = [0, 1, 2].map((i) => hi[i] - lo[i]);
    const d = [0, 1, 2].reduce((best, i) => extent[i] > extent[best] ? i : best, 0);
    const [a, b] = [0, 1, 2].filter((i) => i !== d);
    // Direction of the line in unrotated space (the inverse rotation is the transpose).
    const e = [m[d * 3], m[d * 3 + 1], m[d * 3 + 2]];

    const hits = [];
    const tightMin = [Infinity, Infinity, Infinity];
    const tightMax = [-Infinity, -Infinity, -Infinity];
    const p = [0, 0, 0];
    const q = [0, 0, 0];
    const o = [0, 0, 0];
    const pic = new Float64Array(6);
    for (p[a] = lo[a]; p[a] <= hi[a]; p[a]++) {
        for (p[b] = lo[b]; p[b] <= hi[b]; p[b]++) {
            for (let i = 0; i < 3; i++) o[i] = m[a * 3 + i] * p[a] + m[b * 3 + i] * p[b];
            const span = surface.span(o, e, wBack - 1, wFront + 1);
            if (!span) continue;
            const start = Math.max(lo[d], Math.floor(span[0]) - 1);
            const end = Math.min(hi[d], Math.ceil(span[1]) + 1);
            const [skipFrom, skipTo] = span.length > 2 ? [span[2] + 1, span[3] - 1] : [Infinity, -Infinity];
            for (p[d] = start; p[d] <= end; p[d]++) {
                if (p[d] > skipFrom && p[d] < skipTo) {
                    p[d] = Math.floor(skipTo);
                    continue;
                }
                for (let i = 0; i < 3; i++) q[i] = o[i] + e[i] * p[d];
                surface.toPicture(q, pic);
                let px = Math.floor(pic[0] + width / 2 + EPS);
                // A full wrap joins up at the back: the seam belongs to the first column.
                if (fullWrap) px = ((px % width) + width) % width;
                const py = Math.floor(height / 2 - pic[1] + EPS);
                if (px < 0 || px >= width || py < 0 || py >= height) continue;
                // How thick the surface must be here to leave no gaps, from
                // its facing direction in block space.
                const n0 = Math.abs(m[0] * pic[3] + m[1] * pic[4] + m[2] * pic[5]);
                const n1 = Math.abs(m[3] * pic[3] + m[4] * pic[4] + m[5] * pic[5]);
                const n2 = Math.abs(m[6] * pic[3] + m[7] * pic[4] + m[8] * pic[5]);
                const half = (solid ? n0 + n1 + n2 : Math.max(n0, n1, n2)) / 2;
                const w = pic[2];
                if (w < wBack - half - EPS) continue;
                const front = reliefAt ? reliefAt(px, py) : 0;
                if (w >= front + half - EPS) continue;
                let id = pixelAt(px, py);
                if (id < 0) continue;
                // Back half of a double-sided picture: same outline, mirrored colours.
                if (backAt && w < wBack / 2 - EPS) {
                    const back = backAt(px, py);
                    if (back >= 0) id = back;
                }
                hits.push(p[0], p[1], p[2], id);
                for (let i = 0; i < 3; i++) {
                    if (p[i] < tightMin[i]) tightMin[i] = p[i];
                    if (p[i] > tightMax[i]) tightMax[i] = p[i];
                }
            }
        }
    }

    if (!hits.length) {
        return { sizeX: 0, sizeY: 0, sizeZ: 0, hits: new Int32Array(0), radius: surface.radius };
    }

    // Shift so the box starts at 0,0,0.
    const out = new Int32Array(hits);
    for (let i = 0; i < out.length; i += 4) {
        out[i] -= tightMin[0];
        out[i + 1] -= tightMin[1];
        out[i + 2] -= tightMin[2];
    }
    return {
        sizeX: tightMax[0] - tightMin[0] + 1,
        sizeY: tightMax[1] - tightMin[1] + 1,
        sizeZ: tightMax[2] - tightMin[2] + 1,
        hits: out,
        radius: surface.radius
    };
}
