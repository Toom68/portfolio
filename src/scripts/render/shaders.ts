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

// 0: agents orbiting one centre
float objSwarm(vec3 q) {
  float d = length(q) - 0.6;
  for (int i = 0; i < 7 + uZero; i++) {
    float fi = float(i);
    float a = uTime * (0.35 + 0.06 * fi) + fi * 0.9;
    float r = 1.05 + 0.14 * sin(fi * 1.7);
    vec3 c = vec3(cos(a) * r, sin(a * 1.3 + fi) * 0.48, sin(a) * r);
    d = smin(d, length(q - c) - (0.16 + 0.06 * mod(fi, 3.0)), 0.3);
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

// 2: two RAM sticks, two PCs
float ramStick(vec3 q) {
  float pcb = sdBox(q, vec3(1.15, 0.3, 0.022));
  float cx = q.x - clamp(floor(q.x / 0.28 + 0.5), -3.0, 3.0) * 0.28;
  float chips = sdBox(vec3(cx, q.y - 0.04, q.z - 0.05), vec3(0.105, 0.16, 0.035));
  float px = q.x - clamp(floor(q.x / 0.055 + 0.5), -19.0, 19.0) * 0.055;
  float pins = sdBox(vec3(px, q.y + 0.28, q.z), vec3(0.018, 0.03, 0.03));
  float d = min(min(pcb, chips), pins);
  d = max(d, -sdBox(q - vec3(0.22, -0.3, 0.0), vec3(0.03, 0.07, 0.1)));
  return d;
}
float objRam(vec3 q) {
  q.yz *= rot(0.5);
  q.xy *= rot(0.12);
  float a = ramStick(q - vec3(-0.1, 0.36, -0.12));
  float b = ramStick(q - vec3(0.1, -0.36, 0.12));
  return min(a, b);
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

// 4: a keyboard playing a pattern
float objKeys(vec3 q) {
  q.yz *= rot(0.85);
  float d = 1e5;
  for (int i = 0; i < 10 + uZero; i++) {
    float fi = float(i);
    float x = (fi - 4.5) * 0.23;
    float press = smoothstep(0.75, 1.0, sin(uTime * 3.0 - fi * 0.9)) * 0.045;
    d = min(d, sdRBox(q - vec3(x, -press, 0.0), vec3(0.088, 0.07, 0.55), 0.015));
  }
  for (int i = 0; i < 9 + uZero; i++) {
    float fi = float(i);
    if (i == 2 || i == 6) continue;
    float x = (fi - 4.0) * 0.23;
    d = min(d, sdRBox(q - vec3(x, 0.14, -0.2), vec3(0.055, 0.08, 0.34), 0.012));
  }
  return d;
}

// 5: a tile of the city: terrain, the river, a few towers
float terrainH(vec2 p) {
  float h = 0.12 * noise2(p * 2.2) + 0.06 * noise2(p * 5.1) + 0.03 * noise2(p * 11.0);
  float zr = 0.32 * sin(2.3 * p.x + 0.6) + 0.12 * sin(5.4 * p.x);
  float dr = p.y - zr;
  return h - 0.2 * exp(-dr * dr * 36.0);
}
float objCity(vec3 q) {
  q.yz *= rot(0.62);
  float top = (q.y - terrainH(q.xz)) * 0.55;
  float sides = sdRBox(q - vec3(0.0, -0.1, 0.0), vec3(1.1, 0.3, 1.1), 0.04);
  float d = max(top, sides);
  for (int i = 0; i < 7 + uZero; i++) {
    float fi = float(i);
    vec2 c = vec2(-0.05 + 0.13 * sin(fi * 2.4), 0.12 + 0.12 * cos(fi * 1.7));
    float hgt = 0.12 + 0.2 * hash1(fi * 3.1);
    d = min(d, sdBox(q - vec3(c.x, hgt * 0.5 + 0.05, c.y), vec3(0.035, hgt * 0.5, 0.035)));
  }
  return d;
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
    vec3 p = q - vec3((fi - 2.0) * 0.52, 0.12 * sin(uTime + fi), 0.0);
    p.xz *= rot(uTime * (0.5 + 0.2 * fi));
    p.xy *= rot(uTime * 0.3 + fi);
    float s;
    if (i == 0) s = length(p) - 0.2;
    else if (i == 1) s = sdRBox(p, vec3(0.17), 0.02);
    else if (i == 2) s = sdTorus(p, vec2(0.17, 0.06));
    else if (i == 3) s = (abs(p.x) + abs(p.y) + abs(p.z) - 0.25) * 0.577;
    else s = length(vec3(p.x, max(abs(p.y) - 0.12, 0.0), p.z)) - 0.1;
    d = min(d, s);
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
  if (k == 4) return objKeys(q);
  if (k == 5) return objCity(q);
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
  float I = clamp(0.06 + 0.78 * diff * ao + 0.38 * rim + 0.55 * spec, 0.0, 1.0);
  float depth = clamp((hit - 2.2) / 3.8, 0.02, 1.0);
  outColor = vec4(max(I * uSlot.w, 0.004), depth, 0.0, 1.0);
}
`;

export const GLYPH = /* glsl */ `#version 300 es
precision highp float;
uniform sampler2D uScene;
uniform sampler2D uMask;
uniform sampler2D uAtlas;
uniform sampler2D uCode;
uniform vec2 uCell;
uniform vec2 uGrid;
uniform int uBandA;
uniform int uBandB;
uniform float uMix;
uniform float uTime;
uniform vec4 uMouse;     // device px bottom-left, strength, radius px
uniform float uFade;
out vec4 outColor;

const int COLS = 256;
const int ROWS = 32;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

int codeAt(int band, int x, int y) {
  ivec2 t = ivec2(x % COLS, band * ROWS + (y % ROWS));
  return int(texelFetch(uCode, t, 0).r * 255.0 + 0.5);
}

void main() {
  vec2 cellF = floor(gl_FragCoord.xy / uCell);
  ivec2 cell = ivec2(cellF);
  int rowTop = int(uGrid.y) - 1 - cell.y;
  vec2 local = fract(gl_FragCoord.xy / uCell);
  float h = hash(cellF);

  vec4 scene = texelFetch(uScene, cell, 0);
  vec4 mask = texelFetch(uMask, ivec2(cell.x, rowTop), 0);

  int band;
  int idx;
  float level = 0.0;

  float cov = mask.a;
  float reveal = mask.r;
  bool type = cov > 0.02 && h < reveal * 1.08;
  if (type) {
    band = int(mask.g * 255.0 / 32.0 + 0.5);
    level = smoothstep(0.02, 0.55, cov);
  } else if (scene.r > 0.0) {
    band = h < uMix ? uBandB : uBandA;
    level = scene.r;
  } else {
    band = uBandA;
    vec2 d = gl_FragCoord.xy - uMouse.xy;
    level = uMouse.z * 0.2 * exp(-dot(d, d) / (2.0 * uMouse.w * uMouse.w));
    level += step(0.9965, h) * 0.07;
  }
  if (level < 0.025) { outColor = vec4(0.0, 0.0, 0.0, 1.0); return; }

  float tick = floor(uTime * 1.5 + h * 37.0);
  int jitter = hash(cellF + tick) > 0.996 ? int(h * 61.0) + 1 : 0;
  idx = codeAt(band, cell.x + jitter, rowTop);
  if (idx == 0) idx = codeAt(band, cell.x + 13, rowTop + 7);

  if (!type && scene.r > 0.0) {
    // contours: where depth jumps or the silhouette ends, use a stroke that follows the edge
    float dl = texelFetch(uScene, cell + ivec2(-1, 0), 0).g;
    float dr = texelFetch(uScene, cell + ivec2(1, 0), 0).g;
    float dd = texelFetch(uScene, cell + ivec2(0, -1), 0).g;
    float du = texelFetch(uScene, cell + ivec2(0, 1), 0).g;
    float far = 1.4;
    dl = dl > 0.0 ? dl : far; dr = dr > 0.0 ? dr : far; dd = dd > 0.0 ? dd : far; du = du > 0.0 ? du : far;
    vec2 grad = vec2((dr - dl) / uCell.x, (du - dd) / uCell.y) * uCell.y;
    if (length(grad) > 0.09) {
      float a = fract(atan(grad.y, grad.x) / 3.14159265 + 1.0);
      idx = a < 0.125 || a > 0.875 ? 124 - 32 : (a < 0.375 ? 92 - 32 : (a < 0.625 ? 45 - 32 : 47 - 32));
      level = max(level, 0.55);
    } else if (level < 0.16) {
      idx = 46 - 32;
    }
  }

  vec2 slot = vec2(float(idx % 16), float(idx / 16));
  vec2 auv = (slot + vec2(local.x, 1.0 - local.y)) / vec2(16.0, 6.0);
  float g = texture(uAtlas, auv).r;
  // a faint cell fill under the characters keeps letterforms and silhouettes legible
  float fill = type ? 0.3 : (scene.r > 0.0 ? 0.07 * smoothstep(0.2, 0.9, level) : 0.0);
  float v = max(g, fill) * pow(level, 0.85) * uFade;
  outColor = vec4(vec3(v), 1.0);
}
`;
