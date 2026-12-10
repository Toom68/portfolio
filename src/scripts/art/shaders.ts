export const VERT = /* glsl */ `#version 300 es
in vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }
`;

const COMMON = /* glsl */ `
precision highp float;
float hash21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2(1, 0)), u.x), mix(hash21(i + vec2(0, 1)), hash21(i + vec2(1, 1)), u.x), u.y);
}
float fbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { s += a * vnoise(p); p = p * 2.03 + 17.1; a *= 0.5; } return s; }
// amber -> pink -> violet -> cyan -> amber
vec3 spectral(float t) {
  vec3 A = vec3(1.0, 0.70, 0.36), P = vec3(1.0, 0.43, 0.69), V = vec3(0.60, 0.48, 1.0), C = vec3(0.36, 0.86, 1.0);
  t = fract(t) * 4.0;
  if (t < 1.0) return mix(A, P, t);
  if (t < 2.0) return mix(P, V, t - 1.0);
  if (t < 3.0) return mix(V, C, t - 2.0);
  return mix(C, A, t - 3.0);
}
float segDist(vec2 p, vec2 a, vec2 b, out float s) {
  vec2 pa = p - a, ba = b - a;
  s = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
  return length(pa - ba * s);
}
`;

/* Pass A: one fragment per glyph cell. rgb = light, a = focus (1 sharp, 0 blurred). */
export const CELL_FRAG = /* glsl */ `#version 300 es
${COMMON}
uniform vec2 uGrid;
uniform vec2 uCellPx;
uniform vec2 uView;
uniform float uTime;
uniform vec2 uMouse;
uniform int uCount;
uniform vec4 uRect[8];
uniform int uKind[8];
uniform float uIgnite[8];
uniform vec4 uTypeUV[8];
uniform vec3 uTintA[8];
uniform vec3 uTintB[8];
uniform vec3 uField;
uniform vec4 uVeh[15];
uniform sampler2D uOrca;
uniform sampler2D uType;
out vec4 outC;

const float TAU = 6.2831853;
const vec3 AMBER = vec3(1.0, 0.70, 0.36);
const vec3 PINK = vec3(1.0, 0.43, 0.69);
const vec3 VIOLET = vec3(0.60, 0.48, 1.0);
const vec3 CYAN = vec3(0.36, 0.86, 1.0);
const vec3 WHITE = vec3(1.0, 0.97, 0.93);

// The orca: markings built from brightness (white patches burn, black body glows faintly),
// volume from the blurred mask as a height field, spectral light drifting through the body,
// and focus that falls off toward the rim and the tail.
vec4 orcaAt(vec2 m, float t, float sharpTail, float spectralAmt, vec3 tint, float bodyLift) {
  if (m.x < 0.0 || m.x > 1.0 || m.y < 0.0 || m.y > 1.0) return vec4(0.0);
  float tail = smoothstep(0.42, 1.0, m.x);
  float d = sin(m.x * 5.0 - t * 1.6) * 0.055 * tail * tail + sin(t * 0.6) * 0.008;
  vec2 s = vec2(m.x, m.y - d);
  vec4 M = texture(uOrca, s);
  float body = smoothstep(0.3, 0.7, M.r);
  if (body < 0.002 && M.b < 0.02) return vec4(0.0);
  float e = 0.006;
  float bx = texture(uOrca, s + vec2(e, 0)).b - texture(uOrca, s - vec2(e, 0)).b;
  float by = texture(uOrca, s + vec2(0, e * 2.38)).b - texture(uOrca, s - vec2(0, e * 2.38)).b;
  vec3 n = normalize(vec3(-bx * 7.0, -by * 7.0, 1.0));
  vec3 L1 = normalize(vec3(cos(t * 0.21) * 0.9, -0.75, 0.6));
  vec3 L2 = normalize(vec3(-0.85, 0.45 + 0.3 * sin(t * 0.17), 0.5));
  float d1 = max(dot(n, L1), 0.0);
  float d2 = max(dot(n, L2), 0.0);
  float h = M.b;
  float rim = smoothstep(0.55, 0.06, h) * body;
  float core = h * h;
  float white = M.g;
  float band = s.x * 1.15 + s.y * 0.55 + (vnoise(s * 2.6 + t * 0.04) * 0.6 + vnoise(s * 5.3 - t * 0.03) * 0.3) * 0.85 + t * 0.022;
  vec3 spec = mix(tint, spectral(band), spectralAmt);
  vec3 spec2 = mix(tint, spectral(band + 0.45), spectralAmt);
  vec3 dark = spec * (0.14 + 0.3 * core) + AMBER * d1 * 0.16 * spectralAmt + CYAN * d2 * 0.12 + spec2 * rim * 0.42;
  vec3 bright = mix(WHITE, spec, 0.14) * (1.5 + 0.45 * d1);
  vec3 col = mix(dark + tint * bodyLift * (0.6 + 0.6 * core), bright, white) * body;
  // a faint inner glow just outside the silhouette, so the light seems to spill out of the figure
  col += spec * smoothstep(0.02, 0.25, h) * (1.0 - body) * 0.08;
  float focus = mix(1.0, smoothstep(0.0, 0.22, h), sharpTail) * (1.0 - 0.6 * smoothstep(0.74, 1.0, s.x) * sharpTail);
  focus = max(focus, white * 0.85);
  return vec4(col, clamp(focus, 0.0, 1.0));
}

vec4 kindOrca(vec2 q, float t) { return orcaAt(q, t, 1.0, 1.0, AMBER, 0.0); }

// Headline letters are drawn crisp in the glyph pass; here they only feed a soft aura in their colour.
vec4 kindType(vec2 q, float t, vec4 uv, vec3 ta, vec3 tb) {
  float v = textureLod(uType, mix(uv.xy, uv.zw, clamp(q, 0.0, 1.0)), 1.5).r;
  if (v < 0.02) return vec4(0.0);
  return vec4(mix(ta, tb, q.x) * v * 0.3, 0.0);
}

vec4 kindPod(vec2 q, float t, float aspect) {
  // three large orcas swimming past at different depths; the nearest is sharp, the far one soft
  vec2 p = vec2(q.x * aspect, q.y);
  vec4 acc = vec4(0.0);
  float wsum = 0.0;
  for (int k = 0; k < 3; k++) {
    float fk = float(k);
    float size = 0.58 - 0.12 * fk;                               // height units
    float speed = 0.012 + 0.008 * size;
    float span = aspect + size * 2.38 * 1.1;
    float x = mod(fk * 0.38 * span - t * speed, span) - size * 2.38 * 0.55;
    float y = 0.06 + fk * 0.2;
    vec2 m = (p - vec2(x, y)) / vec2(size * 2.38, size);
    vec4 o = orcaAt(m, t + fk * 1.3, 0.12 + fk * 0.35, 0.3, CYAN, 0.32);
    float near = 1.0 - fk * 0.3;
    o.rgb *= 0.75 + 0.35 * near;
    float w = dot(o.rgb, vec3(0.333));
    acc.rgb += o.rgb; acc.a += o.a * w; wsum += w;
  }
  return vec4(acc.rgb, wsum > 0.0 ? acc.a / wsum : 1.0);
}

vec2 nodeP(float fi, vec2 C, float R) {
  float a = fi / 15.0 * TAU - 1.5708;
  return C + vec2(cos(a) * R * 1.5, sin(a) * R);
}

// Fifteen separate reviewer seats on a ring, one scribe in the middle, and pulses carrying findings
// from the seats to the scribe. Hard-edged discs keep the structure readable; bloom adds atmosphere.
vec4 kindCouncil(vec2 q, float t, float aspect) {
  vec2 p = vec2(q.x * aspect, q.y);
  vec2 C = vec2(0.5 * aspect, 0.47);
  float R = 0.36;
  vec3 col = vec3(0.0);
  float ring = abs(length((p - C) / vec2(1.5, 1.0)) - R);
  col += VIOLET * smoothstep(0.012, 0.0, ring) * 0.18;
  for (int i = 0; i < 15; i++) {
    float fi = float(i);
    vec2 ni = nodeP(fi, C, R);
    vec3 nc = mix(AMBER, PINK, 0.5 + 0.5 * sin(fi * 1.7));
    float dn = length(p - ni);
    float seat = smoothstep(0.05, 0.036, dn);
    float lit = 0.8 + 0.5 * smoothstep(0.85, 1.0, fract(t * 0.22 + fi * 0.37 + 0.5));
    float s;
    float ds = segDist(p, ni, C, s);
    float spoke = smoothstep(0.008, 0.0, ds) * step(0.06, length(p - ni)) * 0.1;
    // a finding travels from the seat to the scribe
    float ph = fract(t * 0.22 + fi * 0.37);
    vec2 pp = mix(ni, C, ph);
    float pulse = smoothstep(0.026, 0.012, length(p - pp)) * smoothstep(0.0, 0.08, ph) * smoothstep(1.0, 0.85, ph);
    col += nc * (seat * 1.25 * lit + spoke) + WHITE * pulse * 1.3;
  }
  float dc = length(p - C);
  col += WHITE * (smoothstep(0.085, 0.07, dc) * (1.35 + 0.15 * sin(t * 2.0)) + smoothstep(0.13, 0.085, dc) * 0.12);
  return vec4(col, 1.0);
}

vec4 kindGate(vec2 q, float t, float aspect) {
  vec2 p = vec2(q.x * aspect, q.y);
  float gx = 0.63 * aspect;
  vec3 col = vec3(0.0);
  for (int k = 0; k < 6; k++) {
    float fk = float(k);
    float ly = 0.17 + fk * 0.12;
    float row = exp(-pow(p.y - ly, 2.0) / 0.0003);
    // the form field the stream comes from
    vec2 b0 = vec2(0.04 * aspect, ly - 0.035), b1 = vec2(0.22 * aspect, ly + 0.035);
    vec2 bd = max(b0 - p, p - b1);
    float box = exp(-pow(max(bd.x, bd.y), 2.0) / 0.00012) * step(max(bd.x, bd.y), 0.012);
    col += CYAN * box * 0.55;
    float stream = smoothstep(0.35, 0.65, fract(p.x * 9.0 - t * 0.7 + fk * 0.31));
    float cyc = fract(t * 0.13 + fk * 0.19);
    float approved = smoothstep(0.0, 0.02, cyc) * smoothstep(0.14, 0.1, cyc);
    float left = step(0.22 * aspect, p.x) * step(p.x, gx);
    float pile = exp(-(gx - p.x) * 14.0) * left;
    col += mix(CYAN, VIOLET, fk / 5.0) * row * (stream * 0.5 * left + pile * 0.8);
    float right = step(gx, p.x) * step(p.x, 0.8 * aspect);
    col += vec3(1.0, 0.95, 0.9) * row * right * stream * approved * 1.1;
  }
  float gate = exp(-pow(p.x - gx, 2.0) / 0.00015) * smoothstep(0.06, 0.12, p.y) * smoothstep(0.88, 0.8, p.y);
  col += vec3(1.0, 0.62, 0.3) * gate * (1.3 + 0.2 * sin(t * 3.0));
  vec2 s0 = vec2(0.81 * aspect, 0.38), s1 = vec2(0.96 * aspect, 0.52);
  vec2 sd = max(s0 - p, p - s1);
  float sub = exp(-pow(max(sd.x, sd.y), 2.0) / 0.00012) * step(max(sd.x, sd.y), 0.012);
  col += vec3(1.0, 0.97, 0.94) * sub * 0.7;
  return vec4(col, 1.0);
}

vec4 kindWave(vec2 q, float t, float aspect) {
  float x = q.x;
  float xs = x * 1.6 + t * 0.06;
  float beat = fract(xs * 8.0);
  float kick = exp(-beat * 5.0);
  float amp = (0.05 + 0.22 * (0.55 + 0.45 * sin(xs * TAU * 0.75)) * (0.4 + 0.6 * kick)) * (0.7 + 0.3 * vnoise(vec2(xs * 60.0, 0.0)));
  float cy = 0.4;
  float d = abs(q.y - cy);
  float fill = step(d, amp) * (0.22 + 0.25 * (d / max(amp, 0.001)));
  float edge = exp(-pow(d - amp, 2.0) / 0.0003);
  vec3 c = mix(VIOLET, PINK, smoothstep(0.1, 0.9, x + 0.15 * sin(t * 0.3)));
  vec3 col = c * (fill + edge * 0.9);
  float ph = exp(-pow(x - 0.5, 2.0) / 0.00004) * step(0.08, q.y) * step(q.y, 0.7);
  col += WHITE * ph * 0.9;
  // keyboard
  if (q.y > 0.74 && q.y < 0.95) {
    float kx = x * 21.0;
    float key = floor(kx);
    float sep = exp(-pow(fract(kx) - 0.0, 2.0) / 0.006) + exp(-pow(fract(kx) - 1.0, 2.0) / 0.006);
    float pos = mod(key, 7.0);
    float prev = mod(key + 6.0, 7.0);
    bool rightBlack = pos != 2.0 && pos != 6.0;
    bool leftBlack = prev != 2.0 && prev != 6.0;
    float fx = fract(kx);
    float black = (q.y < 0.86 && ((rightBlack && fx > 0.7) || (leftBlack && fx < 0.3))) ? 1.0 : 0.0;
    float lit = step(abs(key - floor(mod(floor(t * 3.0) * 5.0, 21.0))), 0.1);
    col += vec3(0.7, 0.75, 1.0) * (0.16 + sep * 0.35) * (1.0 - black * 0.85);
    col += AMBER * lit * (1.0 - black) * 1.1;
  }
  return vec4(col, q.y > 0.72 ? 0.65 : 1.0);
}

vec2 lineP(int l, int k) {
  // five transit lines, x in 0..1 (scaled by aspect later), y in 0..1
  if (l == 0) { vec2 P[4] = vec2[4](vec2(0.03, 0.22), vec2(0.34, 0.22), vec2(0.52, 0.42), vec2(0.97, 0.42)); return P[min(k, 3)]; }
  if (l == 1) { vec2 P[4] = vec2[4](vec2(0.1, 0.92), vec2(0.28, 0.92), vec2(0.44, 0.74), vec2(0.44, 0.06)); return P[min(k, 3)]; }
  if (l == 2) { vec2 P[4] = vec2[4](vec2(0.2, 0.04), vec2(0.2, 0.3), vec2(0.38, 0.5), vec2(0.97, 0.5)); return P[min(k, 3)]; }
  if (l == 3) { vec2 P[4] = vec2[4](vec2(0.62, 0.96), vec2(0.62, 0.72), vec2(0.76, 0.58), vec2(0.76, 0.05)); return P[min(k, 3)]; }
  vec2 P[4] = vec2[4](vec2(0.03, 0.66), vec2(0.3, 0.66), vec2(0.5, 0.86), vec2(0.97, 0.86)); return P[min(k, 3)];
}

vec4 kindRiver(vec2 q, float t, float aspect) {
  vec2 p = vec2(q.x * aspect, q.y);
  float x = q.x;
  float ry = 0.52 + 0.2 * sin(x * 5.2 + 0.6) + 0.07 * sin(x * 14.0 + 1.0);
  float rd = abs(q.y - ry);
  float water = smoothstep(0.075, 0.0, rd);
  float flow = 0.55 + 0.45 * vnoise(vec2(x * 40.0 - t * 0.6, q.y * 30.0));
  vec3 col = CYAN * water * 0.5 * flow;
  float focusW = 0.25;
  float lines = 0.0, veh = 0.0;
  vec3 vehC = vec3(0.0);
  for (int l = 0; l < 5; l++) {
    for (int k = 0; k < 3; k++) {
      vec2 a = lineP(l, k) * vec2(aspect, 1.0), b = lineP(l, k + 1) * vec2(aspect, 1.0);
      float s;
      float d = segDist(p, a, b, s);
      lines += exp(-d * d / 0.00014);
    }
  }
  // vehicle positions along the lines are worked out on the CPU (uVeh: x, y in box space, colour)
  for (int j = 0; j < 15; j++) {
    vec2 vp = uVeh[j].xy * vec2(aspect, 1.0);
    float dv = length(p - vp);
    float v = exp(-dv * dv / 0.0005);
    veh += v;
    vehC += mix(AMBER, PINK, uVeh[j].z) * v;
  }
  col += vec3(0.85, 0.88, 1.0) * min(lines, 1.0) * 0.3 + vehC * 1.5;
  float focus = mix(focusW, 1.0, clamp(lines + veh, 0.0, 1.0));
  return vec4(col, focus);
}

void main() {
  vec2 cell = vec2(gl_FragCoord.x - 0.5, uGrid.y - gl_FragCoord.y - 0.5);
  vec2 p = (cell + 0.5) * uCellPx;
  float t = uTime;

  float n = fbm(p * 0.0022 + vec2(t * 0.018, -t * 0.012));
  float shafts = smoothstep(0.42, 0.95, n);
  vec2 vq = p / uView - 0.5;
  float vign = smoothstep(1.0, 0.15, length(vq * vec2(1.0, 1.3)));
  vec3 farC = mix(uField, mix(uField, VIOLET, 0.55), smoothstep(0.3, 0.8, fbm(p * 0.0011 - t * 0.01)));
  vec3 col = farC * (0.03 + 0.12 * shafts) * vign;
  float bgKeep = 1.0;
  vec3 objCol = vec3(0.0);
  float fSum = 0.0;
  float iSum = 0.0;

  for (int i = 0; i < 8; i++) {
    if (i >= uCount) break;
    vec4 r = uRect[i];
    vec2 q = (p - r.xy) / r.zw;
    if (q.x < -0.05 || q.x > 1.05 || q.y < -0.05 || q.y > 1.05) continue;
    float aspect = r.z / r.w;
    int k = uKind[i];
    vec4 o;
    if (k == 0) o = kindOrca(q, t);
    else if (k == 1) o = kindType(q, t, uTypeUV[i], uTintA[i], uTintB[i]);
    else if (k == 3) o = kindCouncil(q, t, aspect);
    else if (k == 4) o = kindPod(q, t, aspect);
    else if (k == 5) o = kindGate(q, t, aspect);
    else if (k == 6) o = kindWave(q, t, aspect);
    else o = kindRiver(q, t, aspect);
    // glyphs carry the light now (no fill behind them), so the project objects need more of it
    if (k >= 3) o.rgb *= k == 4 ? 1.45 : 1.6;
    // fade toward the bottom edge so headings below stay readable, and at the frame edges
    float edge = smoothstep(0.0, 0.05, q.x) * smoothstep(1.0, 0.95, q.x) * smoothstep(0.0, 0.04, q.y) * smoothstep(1.0, 0.94, q.y);
    if (k == 1) edge = 1.0;
    float ig = uIgnite[i];
    float h = hash21(cell + float(i) * 7.1) * 0.55 + q.x * 0.45;
    float reveal = smoothstep(h - 0.06, h, ig * 1.08);
    float flash = (reveal - smoothstep(h, h + 0.08, ig * 1.08)) * step(ig, 0.999);
    o.rgb = o.rgb * reveal * edge + vec3(1.0, 0.95, 0.9) * flash * step(0.02, dot(o.rgb, vec3(1.0))) * 0.6;
    if (k >= 3) bgKeep = min(bgKeep, 1.0 - 0.7 * smoothstep(0.0, 0.08, min(min(q.x, 1.0 - q.x), min(q.y, 1.0 - q.y))));
    float w = dot(o.rgb, vec3(0.333));
    objCol += o.rgb;
    fSum += o.a * w;
    iSum += w;
  }
  col *= bgKeep;
  float wI = dot(col, vec3(0.333));
  fSum += wI * 0.2;
  iSum += wI;
  col += objCol;

  float dm = length(p - uMouse);
  float ml = exp(-dm * dm / (2.0 * 170.0 * 170.0));
  col += vec3(1.0, 0.9, 0.78) * ml * (0.08 + 0.5 * dot(col, vec3(0.333)));
  float focus = iSum > 0.0 ? fSum / iSum : 0.35;
  focus = mix(focus, 1.0, ml * 0.8);
  outC = vec4(min(col, vec3(4.0)) / 4.0, focus);
}
`;

/* Pass B: draw each cell as a glyph from the real code, plus bloom from the cell texture's mips. */
export const GLYPH_FRAG = /* glsl */ `#version 300 es
${COMMON}
uniform vec2 uRes;
uniform vec2 uGrid;
uniform vec2 uCellDev;
uniform float uTime;
uniform float uDpr;
uniform int uCount;
uniform vec4 uRect[8];
uniform int uSrc[8];
uniform int uKind[8];
uniform float uIgnite[8];
uniform vec4 uTypeUV[8];
uniform vec3 uTintA[8];
uniform vec3 uTintB[8];
uniform float uFill[8];
uniform float uScroll;
uniform float uTimeA;
uniform sampler2D uCells;
uniform sampler2D uAtlas;
uniform sampler2D uCode;
uniform sampler2D uType;
uniform sampler2D uOrca;
out vec4 outC;

float glyphAt(vec2 cellf, vec2 cuv, int src, float scroll) {
  int row = int(mod(cellf.y + scroll, 128.0));
  int col = int(mod(cellf.x + floor(uTime * 2.0), 128.0));
  float ch = texelFetch(uCode, ivec2(col, src * 128 + row), 0).r * 255.0;
  vec2 g = vec2(mod(ch, 16.0), floor(ch / 16.0));
  return texture(uAtlas, (g + vec2(0.04, 0.02) + cuv * vec2(0.92, 0.96)) / vec2(16.0, 6.0)).r;
}

void main() {
  vec2 fc = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y);
  vec2 cf = fc / uCellDev;
  ivec2 cell = ivec2(floor(cf));
  vec2 cuv = fract(cf);
  vec4 c = texelFetch(uCells, ivec2(cell.x, int(uGrid.y) - 1 - cell.y), 0);
  vec3 light = c.rgb * 4.0;
  float focus = c.a;

  vec2 cssP = (vec2(cell) + 0.5) * uCellDev / uDpr;
  vec2 pxP = fc / uDpr;
  int src = 0;
  int ts = -1;
  float typeM = 0.0, typeFill = 0.0, typeNear = 0.0;
  vec2 tq = vec2(0.0);
  vec2 oq = vec2(-1.0);
  int osrc = 0;
  bool objIn = false;
  for (int i = 0; i < 8; i++) {
    if (i >= uCount) break;
    vec4 r = uRect[i];
    if (cssP.x >= r.x && cssP.x <= r.x + r.z && cssP.y >= r.y && cssP.y <= r.y + r.w) src = uSrc[i];
    if (uKind[i] >= 3 && cssP.x >= r.x && cssP.x <= r.x + r.z && cssP.y >= r.y && cssP.y <= r.y + r.w) objIn = true;
    if (uKind[i] == 0 && pxP.x >= r.x && pxP.x <= r.x + r.z && pxP.y >= r.y && pxP.y <= r.y + r.w) { oq = (pxP - r.xy) / r.zw; osrc = uSrc[i]; }
    if (uKind[i] == 1 && pxP.x >= r.x - 12.0 && pxP.x <= r.x + r.z + 12.0 && pxP.y >= r.y - 12.0 && pxP.y <= r.y + r.w + 12.0) {
      vec2 q = (pxP - r.xy) / r.zw;
      vec2 uv = mix(uTypeUV[i].xy, uTypeUV[i].zw, clamp(q, 0.0, 1.0));
      bool inside = q.x >= 0.0 && q.x <= 1.0 && q.y >= 0.0 && q.y <= 1.0;
      float m = inside ? texture(uType, uv).r : 0.0;
      typeNear = max(typeNear, textureLod(uType, uv, 3.0).r);
      if (m > typeM) { typeM = m; ts = i; tq = q; typeFill = textureLod(uType, uv, 1.2).r; }
    }
  }

  // glyphs sit straight on the field: brightness and focus shape the forms, never a box behind them
  float glyph = glyphAt(vec2(cell), cuv, src, uScroll);
  vec2 uv = vec2(fc.x / (uGrid.x * uCellDev.x), 1.0 - fc.y / (uGrid.y * uCellDev.y));
  vec3 near = textureLod(uCells, uv, 1.6).rgb * 4.0;
  vec3 wide = textureLod(uCells, uv, 3.4).rgb * 4.0;
  float lum = dot(light, vec3(0.333));
  float g2 = pow(glyph, mix(1.0, 0.55, clamp(lum * 0.7, 0.0, 1.0)));
  vec3 sharp = light * g2 * 1.8;
  vec3 blurred = mix(near, wide, 0.3) * 0.5;
  vec3 col3 = mix(blurred, sharp, focus) + near * 0.06 + wide * 0.22;

  // project objects use a finer grid of glyphs too, so their shapes read as forms rather than a text cloud
  if (objIn) {
    vec2 cellF = uCellDev * 0.62;
    vec2 cfF = fc / cellF;
    vec2 ctF = floor(cfF);
    vec2 cpx = (ctF + 0.5) * cellF;
    vec4 cF = textureLod(uCells, vec2(cpx.x / (uGrid.x * uCellDev.x), 1.0 - cpx.y / (uGrid.y * uCellDev.y)), 0.0);
    vec3 lightF = cF.rgb * 4.0;
    float gF = glyphAt(ctF, fract(cfF), src, uScroll * 1.6);
    float gF2 = pow(gF, mix(1.0, 0.5, clamp(dot(lightF, vec3(0.333)) * 0.7, 0.0, 1.0)));
    col3 = mix(mix(near, wide, 0.3) * 0.5, lightF * gF2 * 2.0, cF.a) + near * 0.06 + wide * 0.22;
  }

  // the hero orca: a finer grid of glyphs inside a crisp silhouette, lit by the cell pass
  if (oq.x >= 0.0) {
    float tail = smoothstep(0.42, 1.0, oq.x);
    float d = sin(oq.x * 5.0 - uTimeA * 1.6) * 0.055 * tail * tail + sin(uTimeA * 0.6) * 0.008;
    vec4 OM = texture(uOrca, vec2(oq.x, oq.y - d));
    float body = smoothstep(0.35, 0.65, OM.r);
    // hold the field back around the figure so the silhouette reads against the dark
    col3 *= 1.0 - 0.75 * smoothstep(0.0, 0.35, OM.b) * (1.0 - body);
    if (body > 0.0) {
      vec2 cellF = uCellDev * 0.6;
      vec2 cfF = fc / cellF;
      vec2 ctF = floor(cfF);
      vec2 cpx = (ctF + 0.5) * cellF;
      vec4 cF = textureLod(uCells, vec2(cpx.x / (uGrid.x * uCellDev.x), 1.0 - cpx.y / (uGrid.y * uCellDev.y)), 0.0);
      vec3 lightF = cF.rgb * 4.0;
      float gF = glyphAt(ctF, fract(cfF), osrc, uScroll * 1.7);
      float gF2 = pow(gF, mix(1.0, 0.5, clamp(dot(lightF, vec3(0.333)) * 0.7, 0.0, 1.0)));
      vec3 orc = mix(mix(near, wide, 0.3) * 0.5, lightF * gF2 * 2.0, cF.a);
      col3 = mix(col3, orc + wide * 0.2, body);
      // the white markings drawn at pixel resolution: a clean, bright eye patch, chin and belly
      float whiteM = smoothstep(0.55, 0.85, OM.g) * body;
      col3 += vec3(1.0, 0.98, 0.95) * whiteM * (0.32 + gF2 * 1.1);
    }
  }

  // headline letterforms: crisp contours filled with a finer grid of that project's code, in its colour
  if (typeNear > 0.0) {
    col3 *= 1.0 - clamp(typeNear * 4.0, 0.0, 1.0) * 0.45;
    if (ts >= 0) {
      vec2 cellT = uCellDev * 0.62;
      vec2 cfT = fc / cellT;
      vec2 ct = floor(cfT);
      float gT = pow(glyphAt(ct, fract(cfT), uSrc[ts], uScroll * 1.6), 0.7);
      float hh = hash21(ct) * 0.5 + tq.x * 0.5;
      float reveal = smoothstep(hh - 0.05, hh, uIgnite[ts] * 1.08);
      vec3 tint = mix(uTintA[ts], uTintB[ts], smoothstep(0.0, 1.0, tq.x + 0.12 * sin(uTime * 0.4 + tq.y * 3.0)));
      vec3 letter = tint * (gT * 2.2 + typeFill * uFill[ts]) * reveal;
      col3 = mix(col3, letter, typeM);
    }
  }

  // out-of-focus foreground motes
  vec2 bg = fc / uDpr / 190.0 + vec2(0.0, uTime * 0.025);
  vec2 bi = floor(bg);
  float bh = hash21(bi);
  if (bh > 0.8) {
    vec2 bc = vec2(hash21(bi + 3.1), hash21(bi + 7.7)) * 0.6 + 0.2;
    float br = 0.12 + 0.18 * hash21(bi + 1.3);
    float bd = length(fract(bg) - bc);
    float disc = smoothstep(br, br * 0.6, bd);
    col3 += spectral(bh * 3.0 + uTime * 0.01) * disc * 0.05;
  }

  vec3 base = vec3(0.027, 0.043, 0.122);
  outC = vec4(base + vec3(1.0) - exp(-col3 * 1.25), 1.0);
}
`;
