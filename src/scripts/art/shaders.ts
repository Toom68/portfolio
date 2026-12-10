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
uniform vec4 uRect[6];
uniform int uKind[6];
uniform float uIgnite[6];
uniform sampler2D uOrca;
uniform sampler2D uType0;
uniform sampler2D uType1;
out vec4 outC;

const float TAU = 6.2831853;

vec4 orcaAt(vec2 m, float t, float sharpTail, vec3 warm, vec3 cool) {
  // m in mask space (0..1), returns light rgb and focus
  if (m.x < 0.0 || m.x > 1.0 || m.y < 0.0 || m.y > 1.0) return vec4(0.0);
  float tail = smoothstep(0.45, 1.0, m.x);
  float d = sin(m.x * 5.0 - t * 1.7) * 0.05 * tail * tail;
  vec2 s = vec2(m.x, m.y - d);
  vec4 M = texture(uOrca, s);
  float body = smoothstep(0.3, 0.7, M.r);
  if (body < 0.002) return vec4(0.0);
  float e = 0.006;
  float bx = texture(uOrca, s + vec2(e, 0)).b - texture(uOrca, s - vec2(e, 0)).b;
  float by = texture(uOrca, s + vec2(0, e)).b - texture(uOrca, s - vec2(0, e)).b;
  vec3 n = normalize(vec3(-bx * 9.0, -by * 9.0, 1.0));
  vec3 L = normalize(vec3(cos(t * 0.23) * 0.8, -0.65, 0.75));
  float diff = max(dot(n, L), 0.0);
  float h = M.b;
  float rim = smoothstep(0.6, 0.08, h);
  float core = pow(h, 3.0);
  float patchW = M.g;
  // dark body lit from inside by spectral light; the white patches burn bright, so it reads as an orca
  float I = body * (0.1 + 0.2 * diff + 0.42 * rim + 0.22 * core) * (1.0 - patchW) + patchW * body * 1.5;
  float wander = fbm(s * 3.0 + t * 0.05);
  vec3 c = mix(cool, warm, smoothstep(0.25, 0.85, h + (wander - 0.5) * 0.5));
  c = mix(c, vec3(1.0, 0.43, 0.69), smoothstep(0.72, 0.95, wander) * rim * 0.6);
  c = mix(c, vec3(1.0, 0.98, 0.95), clamp(patchW * 0.95, 0.0, 1.0));
  float focus = 1.0 - 0.75 * smoothstep(0.7, 0.99, s.x) * sharpTail;
  return vec4(c * I, clamp(focus, 0.0, 1.0));
}

const vec3 AMBER = vec3(1.0, 0.70, 0.36);
const vec3 PINK = vec3(1.0, 0.43, 0.69);
const vec3 VIOLET = vec3(0.60, 0.48, 1.0);
const vec3 CYAN = vec3(0.36, 0.86, 1.0);
const vec3 WHITE = vec3(1.0, 0.97, 0.93);

vec4 kindOrca(vec2 q, float t) { return orcaAt(q, t, 1.0, AMBER, VIOLET); }

vec4 kindType(vec2 q, float t, int slot) {
  float v = slot == 0 ? texture(uType0, q).r : texture(uType1, q).r;
  if (v < 0.02) return vec4(0.0);
  float flick = 0.85 + 0.25 * vnoise(q * 40.0 + t * 1.3);
  vec3 c = mix(vec3(1.0, 0.98, 0.95), spectral(q.x * 0.7 + q.y * 0.3 + t * 0.03), 0.38);
  // the letters themselves are drawn crisp in the glyph pass; here they only feed a soft aura
  return vec4(c * v * flick * 0.3, 0.0);
}

vec4 kindPod(vec2 q, float t, float aspect) {
  vec2 p = vec2(q.x * aspect, q.y);
  vec4 acc = vec4(0.0);
  float wsum = 0.0;
  for (int k = 0; k < 4; k++) {
    float fk = float(k);
    float size = 0.26 + 0.2 * fract(fk * 0.618 + 0.45);           // height units
    float speed = 0.01 + 0.012 * size;
    float span = aspect + size * 2.5 * 1.2;
    float x = mod(fk * 0.29 * span - t * speed, span) - size * 2.5 * 0.6;
    float y = 0.06 + 0.5 * fract(fk * 0.37 + 0.1);
    vec2 m = (p - vec2(x, y)) / vec2(size * 2.5, size);
    vec4 o = orcaAt(m, t + fk * 1.3, 0.4, CYAN, VIOLET);
    float depth = smoothstep(0.28, 0.42, size);
    o.a *= mix(0.25, 1.0, depth);
    o.rgb *= mix(0.6, 1.0, depth);
    float w = dot(o.rgb, vec3(0.333));
    acc.rgb += o.rgb; acc.a += o.a * w; wsum += w;
  }
  return vec4(acc.rgb, wsum > 0.0 ? acc.a / wsum : 1.0);
}

vec2 nodeP(float fi, vec2 C, float R, float t) {
  float a = fi / 15.0 * TAU + t * 0.04;
  return C + vec2(cos(a) * R * 1.45, sin(a) * R);
}

vec4 kindCouncil(vec2 q, float t, float aspect) {
  vec2 p = vec2(q.x * aspect, q.y);
  vec2 C = vec2(0.5 * aspect, 0.46);
  float R = 0.33;
  vec3 col = vec3(0.0);
  for (int i = 0; i < 15; i++) {
    float fi = float(i);
    vec2 ni = nodeP(fi, C, R, t);
    vec2 nj = nodeP(mod(fi + 4.0, 15.0), C, R, t);
    vec3 nc = mix(AMBER, PINK, 0.5 + 0.5 * sin(fi * 1.7 + t * 0.2));
    float dn = length(p - ni);
    float node = exp(-dn * dn / 0.0011) * 1.1;
    float s;
    float ds = segDist(p, ni, C, s);
    float spoke = exp(-ds * ds / 0.00012) * 0.07;
    float pulse = exp(-pow(s - fract(t * 0.22 + fi * 0.37), 2.0) / 0.003) * exp(-ds * ds / 0.0003);
    float s2;
    float dc = segDist(p, ni, nj, s2);
    bool challenge = (i == 2 || i == 7 || i == 11);
    float chord = exp(-dc * dc / 0.00012) * (challenge ? 0.28 : 0.045);
    float pk = exp(-pow(s2 - fract(t * 0.15 + fi * 0.21), 2.0) / 0.003) * exp(-dc * dc / 0.0003) * (challenge ? 1.0 : 0.3);
    col += nc * (node + spoke + pulse * 0.8) + (challenge ? WHITE : VIOLET) * (chord + pk);
  }
  float dcen = length(p - C);
  col += WHITE * exp(-dcen * dcen / 0.0035) * (1.1 + 0.2 * sin(t * 2.0));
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
    float total = 0.0;
    float lens[3];
    for (int k = 0; k < 3; k++) {
      vec2 a = lineP(l, k) * vec2(aspect, 1.0), b = lineP(l, k + 1) * vec2(aspect, 1.0);
      lens[k] = length(b - a); total += lens[k];
      float s;
      float d = segDist(p, a, b, s);
      lines += exp(-d * d / 0.00014);
    }
    for (int j = 0; j < 3; j++) {
      float u = fract(t * (0.025 + 0.006 * float(l)) + float(j) / 3.0 + float(l) * 0.21) * total;
      vec2 vp = lineP(l, 0) * vec2(aspect, 1.0);
      float acc = 0.0;
      for (int k = 0; k < 3; k++) {
        vec2 a = lineP(l, k) * vec2(aspect, 1.0), b = lineP(l, k + 1) * vec2(aspect, 1.0);
        if (u >= acc && u <= acc + lens[k]) vp = mix(a, b, (u - acc) / lens[k]);
        acc += lens[k];
      }
      float dv = length(p - vp);
      float v = exp(-dv * dv / 0.0005);
      veh += v;
      vehC += mix(AMBER, PINK, float(l % 2)) * v;
    }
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
  vec3 farC = mix(VIOLET, CYAN, smoothstep(0.3, 0.8, fbm(p * 0.0011 - t * 0.01)));
  vec3 col = farC * (0.03 + 0.13 * shafts) * vign;
  float wI = dot(col, vec3(0.333));
  float fSum = wI * 0.2;
  float iSum = wI;

  for (int i = 0; i < 6; i++) {
    if (i >= uCount) break;
    vec4 r = uRect[i];
    vec2 q = (p - r.xy) / r.zw;
    if (q.x < -0.05 || q.x > 1.05 || q.y < -0.05 || q.y > 1.05) continue;
    float aspect = r.z / r.w;
    int k = uKind[i];
    vec4 o;
    if (k == 0) o = kindOrca(q, t);
    else if (k == 1 || k == 2) {
      // dilate by half a cell so cells on a letter's edge are lit and the crisp contour is filled
      vec2 hc = 0.5 * uCellPx / r.zw;
      int slot = k - 1;
      o = kindType(q, t, slot);
      vec4 o1 = kindType(q + vec2(hc.x, 0.0), t, slot), o2 = kindType(q - vec2(hc.x, 0.0), t, slot);
      vec4 o3 = kindType(q + vec2(0.0, hc.y), t, slot), o4 = kindType(q - vec2(0.0, hc.y), t, slot);
      o = max(max(max(o, o1), max(o2, o3)), o4);
    }
    else if (k == 3) o = kindCouncil(q, t, aspect);
    else if (k == 4) o = kindPod(q, t, aspect);
    else if (k == 5) o = kindGate(q, t, aspect);
    else if (k == 6) o = kindWave(q, t, aspect);
    else o = kindRiver(q, t, aspect);
    // fade toward the bottom edge so headings below stay readable, and at the frame edges
    float edge = smoothstep(0.0, 0.05, q.x) * smoothstep(1.0, 0.95, q.x) * smoothstep(0.0, 0.04, q.y) * smoothstep(1.0, 0.94, q.y);
    if (k == 1 || k == 2) edge = 1.0;
    float ig = uIgnite[i];
    float h = hash21(cell + float(i) * 7.1) * 0.55 + q.x * 0.45;
    float reveal = smoothstep(h - 0.06, h, ig * 1.08);
    float flash = (reveal - smoothstep(h, h + 0.08, ig * 1.08)) * step(ig, 0.999);
    o.rgb = o.rgb * reveal * edge + vec3(1.0, 0.95, 0.9) * flash * step(0.02, dot(o.rgb, vec3(1.0))) * 0.6;
    float w = dot(o.rgb, vec3(0.333));
    col += o.rgb;
    fSum += o.a * w;
    iSum += w;
  }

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
uniform vec4 uRect[6];
uniform int uSrc[6];
uniform int uKind[6];
uniform float uScroll;
uniform sampler2D uCells;
uniform sampler2D uAtlas;
uniform sampler2D uCode;
uniform sampler2D uType0;
uniform sampler2D uType1;
out vec4 outC;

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
  float typeM = 0.0;
  float typeNear = 0.0;
  for (int i = 0; i < 6; i++) {
    if (i >= uCount) break;
    vec4 r = uRect[i];
    if (cssP.x >= r.x && cssP.x <= r.x + r.z && cssP.y >= r.y && cssP.y <= r.y + r.w) src = uSrc[i];
    int k = uKind[i];
    if ((k == 1 || k == 2) && pxP.x >= r.x - 10.0 && pxP.x <= r.x + r.z + 10.0 && pxP.y >= r.y - 10.0 && pxP.y <= r.y + r.w + 10.0) {
      vec2 tq = (pxP - r.xy) / r.zw;
      bool inside = tq.x >= 0.0 && tq.x <= 1.0 && tq.y >= 0.0 && tq.y <= 1.0;
      float m = k == 1 ? texture(uType0, tq).r : texture(uType1, tq).r;
      float nb = k == 1 ? textureLod(uType0, tq, 3.0).r : textureLod(uType1, tq, 3.0).r;
      typeM = max(typeM, inside ? m : 0.0);
      typeNear = max(typeNear, nb);
    }
  }
  int row = int(mod(float(cell.y) + uScroll, 128.0));
  int col = int(mod(float(cell.x) + floor(uTime * 2.0), 128.0));
  float ch = texelFetch(uCode, ivec2(col, src * 128 + row), 0).r * 255.0;
  vec2 g = vec2(mod(ch, 16.0), floor(ch / 16.0));
  vec2 auv = (g + vec2(0.04, 0.02) + cuv * vec2(0.92, 0.96)) / vec2(16.0, 6.0);
  float glyph = texture(uAtlas, auv).r;

  vec2 uv = vec2(fc.x / (uGrid.x * uCellDev.x), 1.0 - fc.y / (uGrid.y * uCellDev.y));
  vec3 near = textureLod(uCells, uv, 1.6).rgb * 4.0;
  vec3 wide = textureLod(uCells, uv, 3.4).rgb * 4.0;
  vec3 sharp = light * glyph * 1.7;
  vec3 soft = mix(near, light, 0.12) * 0.85;
  vec3 col3 = mix(soft, sharp, focus) + near * 0.16 + wide * 0.32;

  // headline letterforms: crisp contours cut from the field, filled with lit code
  if (typeNear > 0.0) {
    float lit = clamp(dot(light, vec3(0.333)) / 0.2, 0.0, 1.0);
    vec3 tint = mix(vec3(1.0, 0.97, 0.93), light / max(max(light.r, max(light.g, light.b)), 0.001), 0.3);
    vec3 letter = tint * (0.85 + glyph * 1.4) * lit;
    // dim the field just around the letters so the contour reads
    float near = clamp(typeNear * 4.0, 0.0, 1.0);
    vec3 around = col3 * (1.0 - near * 0.35);
    col3 = mix(around, letter, typeM);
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
  vec3 outc = base + vec3(1.0) - exp(-col3 * 1.25);
  outc -= base * 0.0;
  outC = vec4(outc, 1.0);
}
`;
