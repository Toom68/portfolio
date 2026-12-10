// Two passes. The scene pass ray-marches the current object at one sample per glyph cell.
// The glyph pass draws each cell as a character taken from Thomas's own source code.

export const VERT = /* glsl */ `#version 300 es
in vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }
`;

export const SCENE = /* glsl */ `#version 300 es
//DEFINES
precision highp float;
uniform vec2 uCell;
uniform vec4 uSlot;      // centre x, centre y (device px, bottom-left), radius px, alpha
uniform int uA;
uniform int uB;
uniform float uMix;
uniform float uTime;
uniform mat3 uRot;
uniform int uZero;    // always 0; keeps loop bounds dynamic so D3D compilers do not unroll them
out vec4 outColor;

float smin(float a, float b, float k) {
  float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0);
  return mix(b, a, h) - k * h * (1.0 - h);
}
float sdBox(vec3 p, vec3 b) {
  vec3 q = abs(p) - b;
  return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0);
}
float sdRBox(vec3 p, vec3 b, float r) { return sdBox(p, b - r) - r; }
float sdTorus(vec3 p, vec2 t) { return length(vec2(length(p.xz) - t.x, p.y)) - t.y; }
float sdSeg(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a, ba = b - a;
  return length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0));
}
mat2 rot(float a) { float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }
float hash1(float n) { return fract(sin(n) * 43758.5453); }
float noise2(vec2 x) {
  vec2 i = floor(x), f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  float n = i.x + i.y * 57.0;
  return mix(mix(hash1(n), hash1(n + 1.0), f.x), mix(hash1(n + 57.0), hash1(n + 58.0), f.x), f.y);
}

// 0: agents on three orbits round one hub (me, reviewing)
float objSwarm(vec3 q) {
  float d = length(q) - 0.5;
  for (int i = 0; i < 3 + uZero; i++) {
    float fi = float(i);
    vec3 p = q;
    p.yz *= rot(0.35 + fi * 0.62);
    p.xy *= rot(fi * 1.05);
    float R = 0.82 + 0.17 * fi;
    d = min(d, sdTorus(p, vec2(R, 0.012)));
    for (int k = 0; k < 2 + uZero; k++) {
      float a = uTime * (0.55 - 0.12 * fi) + fi * 2.1 + float(k) * 3.14159;
      d = min(d, length(p - vec3(cos(a) * R, 0.0, sin(a) * R)) - 0.085);
    }
  }
  return d;
}

// 1: fifteen seats round a scribe
float objCouncil(vec3 q) {
  q.yz *= rot(1.15);
  q.xz *= rot(uTime * 0.25);
  float sector = 6.2831853 / 15.0;
  float a = atan(q.z, q.x);
  float id = floor((a + sector * 0.5) / sector);
  a = mod(a + sector * 0.5, sector) - sector * 0.5;
  float l = length(q.xz);
  vec3 s = vec3(cos(a) * l - 1.05, q.y - 0.05 * sin(uTime * 1.4 + id * 1.3), sin(a) * l);
  float seats = length(s) - 0.12;
  float ring = sdTorus(q, vec2(1.05, 0.022));
  float scribe = sdRBox(q, vec3(0.2), 0.03);
  return min(min(seats, ring), scribe);
}

// 2: a RAM module: what ram-borrower and clean are about
float objRam(vec3 q) {
  q.yz *= rot(0.35);
  q.xy *= rot(0.5);
  float pcb = sdRBox(q, vec3(1.3, 0.46, 0.04), 0.012);
  float cx = q.x - (clamp(floor(q.x / 0.3), -4.0, 3.0) + 0.5) * 0.3;
  float chips = sdRBox(vec3(cx, q.y - 0.08, q.z - 0.08), vec3(0.12, 0.22, 0.05), 0.01);
  float px = q.x - clamp(floor(q.x / 0.065 + 0.5), -18.0, 18.0) * 0.065;
  float pins = sdBox(vec3(px, q.y + 0.4, q.z), vec3(0.022, 0.06, 0.05));
  float d = min(min(pcb, chips), pins);
  return max(d, -sdBox(q - vec3(0.22, -0.46, 0.0), vec3(0.04, 0.11, 0.2)));
}

// 3: a padlock that only opens now and then
float objLock(vec3 q) {
  float lift = 0.16 * smoothstep(0.0, 0.2, sin(uTime * 0.6)) ;
  float body = sdRBox(q - vec3(0.0, -0.3, 0.0), vec3(0.52, 0.4, 0.2), 0.06);
  vec3 s = q - vec3(0.0, 0.1 + lift, 0.0);
  float arch = max(sdTorus(s.xzy, vec2(0.34, 0.07)), -s.y);
  float legL = sdBox(s - vec3(-0.34, -0.2, 0.0), vec3(0.07, 0.2, 0.07));
  float legR = sdBox(s - vec3(0.34, -0.12 - lift * 0.5, 0.0), vec3(0.07, 0.12 + lift * 0.5, 0.07));
  float shackle = min(arch, min(legL, legR));
  float d = min(body, shackle);
  float hole = min(length(q.xy - vec2(0.0, -0.22)) - 0.07, sdBox(q - vec3(0.0, -0.36, 0.0), vec3(0.03, 0.12, 1.0)));
  return max(d, -max(hole, abs(q.z) - 0.3));
}

// 4: a record spinning, for a music app
float objVinyl(vec3 q) {
  q.yz *= rot(1.05);
  q.xz *= rot(uTime * 0.9);
  float r = length(q.xz);
  float disc = max(r - 1.12, abs(q.y) - 0.025);
  // grooves: fine rings with a few wider gaps between tracks
  float groove = 0.006 * sin(r * 110.0) + 0.012 * smoothstep(0.9, 1.0, abs(sin(r * 9.0)));
  disc += r > 0.42 && r < 1.08 ? groove : 0.0;
  float label = max(r - 0.38, abs(q.y) - 0.045);
  float mark = sdBox(q - vec3(0.2, 0.045, 0.0), vec3(0.11, 0.012, 0.035));
  float d = min(min(disc, label), mark);
  return max(d, -(r - 0.04));
}

// 5: a map pin standing on a tile with the river cut into it
float sdRoundCone(vec3 p, vec3 a, vec3 b, float r1, float r2) {
  vec3 ba = b - a;
  float l2 = dot(ba, ba);
  float rr = r1 - r2;
  float a2 = l2 - rr * rr;
  float il2 = 1.0 / l2;
  vec3 pa = p - a;
  float y = dot(pa, ba);
  float z = y - l2;
  vec3 xv = pa * l2 - ba * y;
  float x2 = dot(xv, xv);
  float y2 = y * y * l2;
  float z2 = z * z * l2;
  float k = sign(rr) * rr * rr * x2;
  if (sign(z) * a2 * z2 > k) return sqrt(x2 + z2) * il2 - r2;
  if (sign(y) * a2 * y2 < k) return sqrt(x2 + y2) * il2 - r1;
  return (sqrt(x2 * a2 * il2) + y * rr) * il2 - r1;
}
float objPin(vec3 q) {
  q.y += 0.18;
  q.yz *= rot(0.32);
  float bob = 0.04 * sin(uTime * 1.6);
  vec3 p = q - vec3(0.0, bob, 0.0);
  float pin = sdRoundCone(p, vec3(0.0, -0.78, 0.0), vec3(0.0, 0.32, 0.0), 0.03, 0.52);
  float hole = length(p.xy - vec2(0.0, 0.32)) - 0.2;
  pin = max(pin, -max(hole, abs(p.z) - 1.0));
  float zr = 0.28 * sin(2.4 * q.x + 0.6) + 0.1 * sin(5.6 * q.x);
  float tile = sdRBox(q - vec3(0.0, -0.9, 0.0), vec3(0.72, 0.035, 0.72), 0.02);
  float river = max(abs(q.z - zr) - 0.07, abs(q.y + 0.86) - 0.03);
  tile = max(tile, -river);
  return min(pin, tile);
}

// 6: a takeaway coffee lid, revolved from a profile
float objLid(vec3 q) {
  q.yz *= rot(0.5);
  vec2 p = vec2(length(q.xz), q.y);
  float d = sdSeg(p, vec2(0.98, -0.22), vec2(1.02, -0.02));
  d = min(d, sdSeg(p, vec2(1.02, -0.02), vec2(0.96, 0.05)));
  d = min(d, sdSeg(p, vec2(0.96, 0.05), vec2(0.62, 0.07)));
  d = min(d, sdSeg(p, vec2(0.62, 0.07), vec2(0.5, 0.22)));
  d = min(d, sdSeg(p, vec2(0.5, 0.22), vec2(0.0, 0.25)));
  d -= 0.024;
  float sip = length(vec3(q.x - 0.8, q.y - 0.07, q.z * 0.5)) - 0.07;
  return max(d, -sip);
}

// 7: smaller things
float objSmall(vec3 q) {
  float d = 1e5;
  for (int i = 0; i < 5 + uZero; i++) {
    float fi = float(i);
    vec3 p = (q - vec3((fi - 2.0) * 0.56, 0.12 * sin(uTime + fi), 0.0)) / 1.3;
    p.xz *= rot(uTime * (0.5 + 0.2 * fi));
    p.xy *= rot(uTime * 0.3 + fi);
    float s;
    if (i == 0) s = length(p) - 0.2;
    else if (i == 1) s = sdRBox(p, vec3(0.17), 0.02);
    else if (i == 2) s = sdTorus(p, vec2(0.17, 0.06));
    else if (i == 3) s = (abs(p.x) + abs(p.y) + abs(p.z) - 0.25) * 0.577;
    else s = length(vec3(p.x, max(abs(p.y) - 0.12, 0.0), p.z)) - 0.1;
    d = min(d, s * 1.3);
  }
  return d;
}

float obj(int k, vec3 q) {
#ifndef FULL
  return objSwarm(q);
#endif
  if (k == 0) return objSwarm(q);
  if (k == 1) return objCouncil(q);
  if (k == 2) return objRam(q);
  if (k == 3) return objLock(q);
  if (k == 4) return objVinyl(q);
  if (k == 5) return objPin(q);
  if (k == 6) return objLid(q);
  return objSmall(q);
}

// Each object body is inlined once per call site by some compilers (D3D through ANGLE), so the
// object switch and map() are only ever called from inside loops: one site each.
float map(vec3 p) {
  vec3 q = uRot * p;
  int n = uMix <= 0.001 ? 1 : 2;
  float d[2];
  d[1] = 0.0;
  for (int k = uZero; k < n; k++) d[k] = obj(k == 0 ? uA : uB, q);
  return n == 1 ? d[0] : mix(d[0], d[1], uMix);
}

vec3 normalAt(vec3 p) {
  vec3 n = vec3(0.0);
  for (int i = uZero; i < 4; i++) {
    vec3 e = 0.5773 * (2.0 * vec3(float(((i + 3) >> 1) & 1), float((i >> 1) & 1), float(i & 1)) - 1.0);
    n += e * map(p + 0.0015 * e);
  }
  return normalize(n);
}

void main() {
  vec2 px = (gl_FragCoord.xy) * uCell;
  vec2 uv = (px - uSlot.xy) / uSlot.z;
  if (uSlot.w <= 0.0 || dot(uv, uv) > 2.6) { outColor = vec4(0.0); return; }
  vec3 ro = vec3(0.0, 0.0, 4.0);
  vec3 rd = normalize(vec3(uv * 0.34, -1.0));
  float t = 2.2;
  float hit = -1.0;
  for (int i = 0; i < 80 + uZero; i++) {
    float d = map(ro + rd * t);
    if (d < 0.0015) { hit = t; break; }
    t += d;
    if (t > 6.0) break;
  }
  if (hit < 0.0) { outColor = vec4(0.0); return; }
  vec3 p = ro + rd * hit;
  vec3 n = normalAt(p);
  vec3 l = normalize(vec3(-0.55, 0.65, 0.55));
  float diff = max(dot(n, l), 0.0);
  float facing = max(dot(n, -rd), 0.0);
  float rim = pow(1.0 - facing, 2.2);
  float spec = pow(max(dot(reflect(-l, n), -rd), 0.0), 28.0);
  float ao = 1.0;
  float I = clamp(0.1 + 0.85 * diff * ao + 0.35 * rim + 0.55 * spec, 0.0, 1.0);
  float depth = clamp((hit - 2.2) / 3.8, 0.02, 1.0);
  outColor = vec4(max(I * uSlot.w, 0.004), depth, 0.0, 1.0);
}
`;

// Cell pass: one fragment per character cell. Picks which character each cell shows and how bright.
export const CELL = /* glsl */ `#version 300 es
precision highp float;
uniform sampler2D uScene;
uniform sampler2D uMask;
uniform sampler2D uCode;
uniform sampler2D uDense;  // the same source with only high-ink characters kept, in order
uniform sampler2D uDens;
uniform vec2 uCell;
uniform vec2 uGrid;
uniform int uBandA;
uniform int uBandB;
uniform float uMix;
uniform float uTime;
uniform vec4 uMouse;     // device px bottom-left, strength, radius px
uniform int uZero;
out vec4 outColor;

const int COLS = 256;
const int ROWS = 32;
const int DOT = 46 - 32;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

int codeAt(int band, int x, int y) {
  ivec2 t = ivec2(x % COLS, band * ROWS + (y % ROWS));
  return int(texelFetch(uCode, t, 0).r * 255.0 + 0.5);
}
int denseAt(int band, int x, int y) {
  ivec2 t = ivec2(x % COLS, band * ROWS + (y % ROWS));
  return int(texelFetch(uDense, t, 0).r * 255.0 + 0.5);
}
float dens(int idx) { return texelFetch(uDens, ivec2(idx, 0), 0).r; }

// the character from this project's source, near this cell, whose ink density best matches the target
int pick(int band, int x, int y, float target, int tries) {
  int best = codeAt(band, x, y);
  float err = abs(dens(best) - target);
  for (int k = 1 + uZero; k < tries; k++) {
    int c = codeAt(band, x + k * 23, y + k * 5);
    float e = abs(dens(c) - target);
    if (e < err) { err = e; best = c; }
  }
  return best;
}

void main() {
  vec2 cellF = floor(gl_FragCoord.xy);
  ivec2 cell = ivec2(cellF);
  int rowTop = int(uGrid.y) - 1 - cell.y;
  float h = hash(cellF);
  float tick = floor(uTime * 1.2 + h * 37.0);
  int jx = cell.x + (hash(cellF + tick) > 0.997 ? int(h * 61.0) + 1 : 0);

  vec4 scene = texelFetch(uScene, cell, 0);
  vec4 mask = texelFetch(uMask, ivec2(cell.x, rowTop), 0);

  // decide band, target ink density and brightness first, then pick once (one call site keeps D3D compiles short)
  int idx = -1;
  int band = uBandA;
  float target = -1.0;
  float level = 0.0;

  // letters: alpha is the glyph coverage, snapped at one half so edges are crisp; red is the reveal
  bool type = mask.a > 0.5 && h < mask.r * 1.02;
  if (type) {
    band = int(mask.g * 255.0 / 32.0 + 0.5);
    idx = denseAt(band, jx, rowTop);
    level = 1.0;
  } else if (scene.r > 0.0) {
    band = h < uMix ? uBandB : uBandA;
    float lum = scene.r;
    float dl = texelFetch(uScene, cell + ivec2(-1, 0), 0).g;
    float dr = texelFetch(uScene, cell + ivec2(1, 0), 0).g;
    float dd = texelFetch(uScene, cell + ivec2(0, -1), 0).g;
    float du = texelFetch(uScene, cell + ivec2(0, 1), 0).g;
    float far = 1.4;
    dl = dl > 0.0 ? dl : far; dr = dr > 0.0 ? dr : far; dd = dd > 0.0 ? dd : far; du = du > 0.0 ? du : far;
    vec2 grad = vec2((dr - dl) / uCell.x, (du - dd) / uCell.y) * uCell.y;
    if (length(grad) > 0.5) {
      // silhouette: a stroke that follows the edge
      float a = fract(atan(grad.y, grad.x) / 3.14159265 + 1.0);
      idx = a < 0.125 || a > 0.875 ? 124 - 32 : (a < 0.375 ? 92 - 32 : (a < 0.625 ? 45 - 32 : 47 - 32));
      level = 0.55 + 0.45 * lum;
    } else if (lum < 0.07) {
      idx = DOT;
      level = 0.3;
    } else {
      // lit solid: luminance picks ink density, so the grey comes from the characters themselves
      target = smoothstep(0.05, 0.95, lum);
      level = 0.42 + 0.58 * lum;
    }
  } else {
    vec2 d = gl_FragCoord.xy * uCell - uMouse.xy;
    level = uMouse.z * 0.2 * exp(-dot(d, d) / (2.0 * uMouse.w * uMouse.w));
    level += step(0.9965, h) * 0.08;
  }
  if (level < 0.025) { outColor = vec4(0.0); return; }
  if (idx < 0) idx = target < 0.0 ? codeAt(band, jx, rowTop) : pick(band, jx, rowTop, target, type ? 9 : 6);
  if (idx == 0 || level < 0.025) { outColor = vec4(0.0); return; }
  outColor = vec4(float(idx) / 255.0, level, type ? 1.0 : 0.0, 1.0);
}
`;

// Compose pass: draws each cell's character from the atlas at full resolution.
export const COMPOSE = /* glsl */ `#version 300 es
precision highp float;
uniform sampler2D uCells;
uniform sampler2D uAtlas;
uniform vec2 uCell;
uniform float uFade;
out vec4 outColor;

void main() {
  vec2 cellF = floor(gl_FragCoord.xy / uCell);
  vec4 c = texelFetch(uCells, ivec2(cellF), 0);
  if (c.g < 0.01) { outColor = vec4(0.0, 0.0, 0.0, 1.0); return; }
  int idx = int(c.r * 255.0 + 0.5);
  vec2 local = fract(gl_FragCoord.xy / uCell);
  bool type = c.b > 0.5;
  if (type) local = clamp((local - 0.5) * vec2(0.84, 0.72) + 0.5, 0.0, 0.999);
  vec2 slot = vec2(float(idx % 16), float(idx / 16));
  float g = texture(uAtlas, (slot + vec2(local.x, 1.0 - local.y)) / vec2(16.0, 6.0)).r;
  // letters: heavier strokes, so each word reads as a solid shape made of characters
  g = min(1.0, g * (type ? 1.9 : 1.45));
  outColor = vec4(vec3(g * c.g * uFade), 1.0);
}
`;
