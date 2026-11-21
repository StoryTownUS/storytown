/**
 * compose-homography.ts — EXACT corner pin for Compose (job 9, build step 4). PURE maths + thin painters.
 *
 * A homography is the 3×3 projective map that sends 4 points to 4 points exactly (owner answer:
 * "exact corner pin = true homography", not a 4-triangle bend). `solveHomography` solves the 8
 * unknowns (h33 = 1) with Gaussian elimination; `applyHomography` / `invertHomography` move points.
 *
 * Drawing a picture through it:
 *   - `warpWebGL` — exact per-pixel (fragment shader runs the inverse map). Returns null when
 *     WebGL is missing or the picture is bigger than the GPU allows → caller falls back.
 *   - `drawWarpedMesh` — 2D-canvas fallback: a fine grid of triangles, each drawn with its own
 *     affine transform. The grid is refined (`meshDivisions`) until the worst cell is ≤ 0.5 px off
 *     the true homography, so the result is accurate to ~1 px.
 */

export interface Pt { x: number; y: number }
export type Quad = [Pt, Pt, Pt, Pt];
/** Row-major 3×3: [h0 h1 h2; h3 h4 h5; h6 h7 h8]. */
export type Homography = [number, number, number, number, number, number, number, number, number];

export const IDENTITY_H: Homography = [1, 0, 0, 0, 1, 0, 0, 0, 1];

/** Solves A·x = b in place (Gaussian elimination, partial pivoting). Throws on a singular system. */
function solveLinear(A: number[][], b: number[]): number[] {
    const n = b.length;
    for (let c = 0; c < n; c++) {
        let p = c;
        for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
        if (Math.abs(A[p][c]) < 1e-12) throw new Error('Corner pin: those 4 corners can’t make a picture (3 of them are in a line, or two sit on top of each other).');
        [A[c], A[p]] = [A[p], A[c]];
        [b[c], b[p]] = [b[p], b[c]];
        for (let r = c + 1; r < n; r++) {
            const f = A[r][c] / A[c][c];
            if (f === 0) continue;
            for (let k = c; k < n; k++) A[r][k] -= f * A[c][k];
            b[r] -= f * b[c];
        }
    }
    const x = new Array<number>(n).fill(0);
    for (let r = n - 1; r >= 0; r--) {
        let s = b[r];
        for (let k = r + 1; k < n; k++) s -= A[r][k] * x[k];
        x[r] = s / A[r][r];
    }
    return x;
}

const finitePts = (q: Pt[], what: string) => {
    if (!Array.isArray(q) || q.length !== 4 || !q.every(p => p && Number.isFinite(p.x) && Number.isFinite(p.y))) {
        throw new Error(`Corner pin: ${what} must be 4 points with finite x/y.`);
    }
};

/** The homography H with H(src[i]) = dst[i] for all 4 points (exactly). */
export function solveHomography(src: Pt[], dst: Pt[]): Homography {
    finitePts(src, 'source corners');
    finitePts(dst, 'target corners');
    const A: number[][] = [];
    const b: number[] = [];
    for (let i = 0; i < 4; i++) {
        const { x, y } = src[i];
        const { x: u, y: v } = dst[i];
        A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u);
        A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v);
    }
    const h = solveLinear(A, b);
    const H = [...h, 1] as Homography;
    // A non-convex / folded target quad maps some of the picture "through infinity". Refuse it loudly.
    for (const p of src) {
        if (H[6] * p.x + H[7] * p.y + H[8] <= 0) throw new Error('Corner pin: the corners are folded over (the shape crosses itself) — pull them back into a four-sided shape.');
    }
    return H;
}

export function applyHomography(H: Homography, p: Pt): Pt {
    const w = H[6] * p.x + H[7] * p.y + H[8];
    if (Math.abs(w) < 1e-12) throw new Error('Corner pin: that point maps to infinity.');
    return { x: (H[0] * p.x + H[1] * p.y + H[2]) / w, y: (H[3] * p.x + H[4] * p.y + H[5]) / w };
}

export function invertHomography(H: Homography): Homography {
    const [a, b, c, d, e, f, g, h, i] = H;
    const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
    const det = a * A + b * B + c * C;
    if (Math.abs(det) < 1e-12) throw new Error('Corner pin: this map can’t be undone (it squashes the picture flat).');
    const inv = [
        A, -(b * i - c * h), b * f - c * e,
        B, a * i - c * g, -(a * f - c * d),
        C, -(a * h - b * g), a * e - b * d,
    ].map(v => v / det);
    const s = inv[8];
    return (Math.abs(s) > 1e-12 ? inv.map(v => v / s) : inv) as Homography;
}

/** The picture's own corners (TL, TR, BR, BL), mirrored when flipped — the source side of a pin. */
export function sourceQuad(w: number, h: number, flipX = false, flipY = false): Quad {
    const xs = flipX ? [w, 0] : [0, w];
    const ys = flipY ? [h, 0] : [0, h];
    return [{ x: xs[0], y: ys[0] }, { x: xs[1], y: ys[0] }, { x: xs[1], y: ys[1] }, { x: xs[0], y: ys[1] }];
}

/** Affine (a,b,c,d,e,f as in ctx.setTransform) that maps triangle s → triangle t. */
export function triangleAffine(s: [Pt, Pt, Pt], t: [Pt, Pt, Pt]): [number, number, number, number, number, number] {
    const [s0, s1, s2] = s, [t0, t1, t2] = t;
    const sx1 = s1.x - s0.x, sy1 = s1.y - s0.y, sx2 = s2.x - s0.x, sy2 = s2.y - s0.y;
    const det = sx1 * sy2 - sx2 * sy1;
    if (Math.abs(det) < 1e-12) throw new Error('Corner pin: a mesh triangle has no area.');
    const tx1 = t1.x - t0.x, ty1 = t1.y - t0.y, tx2 = t2.x - t0.x, ty2 = t2.y - t0.y;
    const a = (tx1 * sy2 - tx2 * sy1) / det;
    const c = (tx2 * sx1 - tx1 * sx2) / det;
    const b = (ty1 * sy2 - ty2 * sy1) / det;
    const d = (ty2 * sx1 - ty1 * sx2) / det;
    return [a, b, c, d, t0.x - a * s0.x - c * s0.y, t0.y - b * s0.x - d * s0.y];
}

/**
 * Smallest grid (n × n cells, power of 2, 8…256) whose straight-line triangles stay within
 * `tolPx` of the true homography (checked at every cell's diagonal midpoint and edge midpoints).
 */
export function meshDivisions(H: Homography, w: number, h: number, tolPx = 0.5): number {
    const err = (n: number) => {
        let worst = 0;
        for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
            const x0 = (i / n) * w, x1 = ((i + 1) / n) * w, y0 = (j / n) * h, y1 = ((j + 1) / n) * h;
            const P00 = applyHomography(H, { x: x0, y: y0 }), P11 = applyHomography(H, { x: x1, y: y1 });
            const P10 = applyHomography(H, { x: x1, y: y0 }), P01 = applyHomography(H, { x: x0, y: y1 });
            const checks: Array<[Pt, Pt, Pt]> = [
                [{ x: (x0 + x1) / 2, y: (y0 + y1) / 2 }, P00, P11],
                [{ x: (x0 + x1) / 2, y: y0 }, P00, P10],
                [{ x: x0, y: (y0 + y1) / 2 }, P00, P01],
            ];
            for (const [m, A, B] of checks) {
                const t = applyHomography(H, m);
                worst = Math.max(worst, Math.hypot(t.x - (A.x + B.x) / 2, t.y - (A.y + B.y) / 2));
            }
        }
        return worst;
    };
    let n = 8;
    while (n < 256 && err(n) > tolPx) n *= 2;
    return n;
}

/** The bits of a 2D context the mesh painter uses (real canvases and test fakes both fit). */
export interface MeshCtx {
    save(): void;
    restore(): void;
    beginPath(): void;
    moveTo(x: number, y: number): void;
    lineTo(x: number, y: number): void;
    closePath(): void;
    clip(): void;
    setTransform(a: number, b: number, c: number, d: number, e: number, f: number): void;
    drawImage(img: CanvasImageSource, sx: number, sy: number, sw: number, sh: number, dx: number, dy: number, dw: number, dh: number): void;
}

/**
 * 2D fallback: draws `img` (w × h) so its corners land on `dst` (TL, TR, BR, BL), mirrored by
 * flipX/flipY, onto `ctx` (whose transform is assumed identity = document pixels).
 * Returns the grid size used.
 */
export function drawWarpedMesh(ctx: MeshCtx, img: CanvasImageSource, w: number, h: number, dst: Quad, flipX = false, flipY = false): number {
    const H = solveHomography(sourceQuad(w, h, flipX, flipY), dst);
    const n = meshDivisions(H, w, h);
    const grid: Pt[][] = [];
    for (let j = 0; j <= n; j++) {
        const row: Pt[] = [];
        for (let i = 0; i <= n; i++) row.push(applyHomography(H, { x: (i / n) * w, y: (j / n) * h }));
        grid.push(row);
    }
    const grow = (tri: [Pt, Pt, Pt]): [Pt, Pt, Pt] => {
        // Push each clip triangle out ~0.6 px from its centre so neighbours overlap (no hairline seams).
        const cx = (tri[0].x + tri[1].x + tri[2].x) / 3, cy = (tri[0].y + tri[1].y + tri[2].y) / 3;
        return tri.map(p => {
            const dx = p.x - cx, dy = p.y - cy, L = Math.hypot(dx, dy) || 1;
            return { x: p.x + (dx / L) * 0.6, y: p.y + (dy / L) * 0.6 };
        }) as [Pt, Pt, Pt];
    };
    const cw = w / n, ch = h / n;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
        const s00 = { x: i * cw, y: j * ch }, s10 = { x: (i + 1) * cw, y: j * ch };
        const s01 = { x: i * cw, y: (j + 1) * ch }, s11 = { x: (i + 1) * cw, y: (j + 1) * ch };
        const d00 = grid[j][i], d10 = grid[j][i + 1], d01 = grid[j + 1][i], d11 = grid[j + 1][i + 1];
        // Source rect for this cell (+1 px so linear filtering has its neighbours), clamped to the picture.
        const sx = Math.max(0, Math.floor(s00.x) - 1), sy = Math.max(0, Math.floor(s00.y) - 1);
        const sw = Math.min(w, Math.ceil(s11.x) + 1) - sx, sh = Math.min(h, Math.ceil(s11.y) + 1) - sy;
        for (const [s, d] of [[[s00, s10, s11], [d00, d10, d11]], [[s00, s11, s01], [d00, d11, d01]]] as Array<[[Pt, Pt, Pt], [Pt, Pt, Pt]]>) {
            const clipTri = grow(d);
            ctx.save();
            ctx.beginPath();
            ctx.moveTo(clipTri[0].x, clipTri[0].y);
            ctx.lineTo(clipTri[1].x, clipTri[1].y);
            ctx.lineTo(clipTri[2].x, clipTri[2].y);
            ctx.closePath();
            ctx.clip();
            const [a, b, c, dd, e, f] = triangleAffine(s, d);
            ctx.setTransform(a, b, c, dd, e, f);
            ctx.drawImage(img, sx, sy, sw, sh, sx, sy, sw, sh);
            ctx.restore();
        }
    }
    return n;
}

// ── WebGL (exact per pixel) ───────────────────────────────────────────

type GLState = { canvas: HTMLCanvasElement | OffscreenCanvas; gl: WebGLRenderingContext; prog: WebGLProgram; tex: WebGLTexture; buf: WebGLBuffer };
let glState: GLState | null | undefined; // undefined = not tried yet, null = unavailable

const VS = 'attribute vec2 p; void main(){ gl_Position = vec4(p, 0.0, 1.0); }';
const FS = `precision highp float;
uniform mat3 uInv; uniform vec2 uSrc; uniform float uOutH; uniform sampler2D uTex;
void main(){
  vec2 d = vec2(gl_FragCoord.x, uOutH - gl_FragCoord.y);
  vec3 s = uInv * vec3(d, 1.0);
  if (s.z <= 0.0) discard;
  vec2 uv = (s.xy / s.z) / uSrc;
  if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) discard;
  gl_FragColor = texture2D(uTex, uv);
}`;

function initGL(): GLState | null {
    try {
        const canvas: HTMLCanvasElement | OffscreenCanvas | null =
            typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(1, 1)
                : typeof document !== 'undefined' ? document.createElement('canvas') : null;
        if (!canvas) return null;
        const gl = canvas.getContext('webgl', { premultipliedAlpha: true, preserveDrawingBuffer: true, antialias: false }) as WebGLRenderingContext | null;
        if (!gl) return null;
        const sh = (type: number, src: string) => {
            const s = gl.createShader(type)!;
            gl.shaderSource(s, src); gl.compileShader(s);
            if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'shader failed');
            return s;
        };
        const prog = gl.createProgram()!;
        gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS));
        gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS));
        gl.linkProgram(prog);
        if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog) ?? 'link failed');
        const buf = gl.createBuffer()!;
        gl.bindBuffer(gl.ARRAY_BUFFER, buf);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW);
        const tex = gl.createTexture()!;
        return { canvas, gl, prog, tex, buf };
    } catch (err) {
        console.warn('[compose] WebGL corner pin unavailable — using the 2D mesh fallback.', err);
        return null;
    }
}

/**
 * Exact warp on the GPU into an outW × outH canvas (document pixels). Returns null when WebGL is
 * not available or the sizes exceed the GPU's limits — the caller then uses `drawWarpedMesh`.
 * The returned canvas is shared and overwritten by the next call: draw it straight away.
 */
export function warpWebGL(img: TexImageSource, w: number, h: number, dst: Quad, outW: number, outH: number, flipX = false, flipY = false): HTMLCanvasElement | OffscreenCanvas | null {
    if (glState === undefined) glState = initGL();
    if (!glState) return null;
    const { gl, prog, tex, buf, canvas } = glState;
    const maxTex = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
    const maxView = gl.getParameter(gl.MAX_VIEWPORT_DIMS) as Int32Array;
    if (w > maxTex || h > maxTex || outW > maxView[0] || outH > maxView[1]) return null;
    const inv = invertHomography(solveHomography(sourceQuad(w, h, flipX, flipY), dst));
    canvas.width = outW; canvas.height = outH;
    gl.viewport(0, 0, outW, outH);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(prog);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    // GLSL mat3 is column-major: pass the transpose of our row-major matrix.
    gl.uniformMatrix3fv(gl.getUniformLocation(prog, 'uInv'), false, new Float32Array([inv[0], inv[3], inv[6], inv[1], inv[4], inv[7], inv[2], inv[5], inv[8]]));
    gl.uniform2f(gl.getUniformLocation(prog, 'uSrc'), w, h);
    gl.uniform1f(gl.getUniformLocation(prog, 'uOutH'), outH);
    gl.uniform1i(gl.getUniformLocation(prog, 'uTex'), 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    const loc = gl.getAttribLocation(prog, 'p');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
    const e = gl.getError();
    if (e !== gl.NO_ERROR) throw new Error(`Corner pin: WebGL draw failed (error ${e}).`);
    return canvas;
}

/** Test hook: forget the cached WebGL state. */
export function _resetWebGLForTests() { glState = undefined; }
