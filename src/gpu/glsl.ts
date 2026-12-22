// Keep the material equations and record layouts in sync with shaders.ts and rust-glass.
const header = `#version 300 es
precision highp float;
precision highp int;
uniform vec2 size;
`;

const quad = `
uniform int first;
flat out uint id;
out vec2 pixel;
out vec2 uv;

void main() {
    id = uint(gl_InstanceID + first);
    vec2 c = vec2(gl_VertexID & 1, gl_VertexID >> 1);
    ivec2 base = ivec2(0, int(id));
#ifdef GLASS
    vec4 bounds = uintBitsToFloat(texelFetch(glasses, base, 0));
    vec4 clip = uintBitsToFloat(texelFetch(glasses, base + ivec2(1, 0), 0));
    pixel = mix(max(bounds.xy, clip.xy), min(bounds.zw, clip.zw), c);
#else
    vec4 r = uintBitsToFloat(texelFetch(shapes, base, 0));
    vec4 coords = uintBitsToFloat(texelFetch(shapes, base + ivec2(1, 0), 0));
    vec4 style = uintBitsToFloat(texelFetch(shapes, base + ivec2(4, 0), 0));
    uint kind = texelFetch(shapes, base + ivec2(6, 0), 0).x;
    vec2 lo = r.xy;
    vec2 hi = r.zw;
    if (kind == 5u) {
        lo = min(r.xy, r.zw) - (style.z + 1.0);
        hi = max(r.xy, r.zw) + (style.z + 1.0);
    } else if (kind == 0u || kind == 4u) {
        lo -= style.w * 2.5 + 1.0;
        hi += style.w * 2.5 + 1.0;
    }
    pixel = mix(lo, hi, c);
    uv = mix(coords.xy, coords.zw, c);
#endif
    gl_Position = vec4(pixel / size * 2.0 - 1.0, 0.0, 1.0);
}
`;

const common = header + `
flat in uint id;
in vec2 pixel;
out vec4 frag;
struct Mask {
    vec4 rect;
    vec2 radius;
    float power;
    float invert;
    vec4 feather;
    uint parent;
    uint pad0;
    uint pad1;
    uint pad2;
};
uniform highp usampler2D masks;
Mask readMask(uint id) {
    uvec4 v0 = texelFetch(masks, ivec2(0, int(id)), 0);
    uvec4 v1 = texelFetch(masks, ivec2(1, int(id)), 0);
    uvec4 v2 = texelFetch(masks, ivec2(2, int(id)), 0);
    uvec4 v3 = texelFetch(masks, ivec2(3, int(id)), 0);
    return Mask(
        uintBitsToFloat(v0),
        uintBitsToFloat(v1.xy),
        uintBitsToFloat(v1.z),
        uintBitsToFloat(v1.w),
        uintBitsToFloat(v2),
        v3.x,
        v3.y,
        v3.z,
        v3.w
    );
}
vec3 sd_squircle(vec2 p, vec2 extent, vec2 r_in, float n) {
    vec2 r = max(min(r_in, extent), vec2(0.001));
    vec2 s = step(vec2(0.0), p) * 2.0 - 1.0;
    vec2 q = abs(p) - (extent - r);
    if (q.x > 0.0 && q.y > 0.0) {
        vec2 u = q / r;
        float l = pow(pow(u.x, n) + pow(u.y, n), 1.0 / n);
        float k = pow(l, 1.0 - n);
        vec2 g = vec2(pow(u.x, n - 1.0), pow(u.y, n - 1.0)) * k / r;
        float gl = max(length(g), 1e-5);
        return vec3((l - 1.0) / gl, s * g / gl);
    }
    vec2 e = q - r;
    if (e.x > e.y) {
        return vec3(e.x, s.x, 0.0);
    }
    return vec3(e.y, 0.0, s.y);
}

// Coverage of a pixel at signed distance \`d\`. Slightly wider than one pixel,
// which hides the stair steps of nearly straight edges.
float edge_aa(float d) {
    return 1.0 - smoothstep(-0.72, 0.72, d);
}

// Coverage of one mask, without the masks it is combined with.
float one_mask(uint index, vec2 p) {
    Mask m = readMask(index - 1u);
    vec2 c = (m.rect.xy + m.rect.zw) * 0.5;
    vec2 h = (m.rect.zw - m.rect.xy) * 0.5;
    float d = sd_squircle(p - c, h, m.radius, m.power).x;
    float a = edge_aa(d);
    if (m.invert > 0.5) {
        a = 1.0 - a;
    }
    vec4 f = m.feather;
    if (f.x > 0.0) { a *= smoothstep(0.0, 1.0, (p.x - m.rect.x) / f.x); }
    if (f.y > 0.0) { a *= smoothstep(0.0, 1.0, (p.y - m.rect.y) / f.y); }
    if (f.z > 0.0) { a *= smoothstep(0.0, 1.0, (m.rect.z - p.x) / f.z); }
    if (f.w > 0.0) { a *= smoothstep(0.0, 1.0, (m.rect.w - p.y) / f.w); }
    return a;
}

// Coverage of a mask and every mask it is combined with. A mask is always
// added after its parent, so the chain ends.
float mask_coverage(uint index, vec2 p) {
    float a = 1.0;
    uint i = index;
    for (int depth = 0; depth < 8 && i != 0u && a > 0.0; depth++) {
        a *= one_mask(i, p);
        i = readMask(i - 1u).parent;
    }
    return a;
}

float clip_coverage(vec4 clip, vec2 p) {
    if (p.x < clip.x || p.y < clip.y || p.x > clip.z || p.y > clip.w) {
        return 0.0;
    }
    return 1.0;
}

float luma(vec3 c) {
    return dot(c, vec3(0.299, 0.587, 0.114));
}

`;

export const glassVertex = header + `#define GLASS
uniform highp usampler2D glasses;
` + quad;
export const shapeVertex = header + `uniform highp usampler2D shapes;
` + quad;

export const glassFragment = common + `
uniform highp sampler2D backdrop;
uniform int maxLevel;
uniform vec2 lightDir;
uniform float ppp;
struct Glass {
    vec4 bounds;
    vec4 clip;
    vec4 tint;
    uint shape_start;
    uint shape_count;
    uint mask;
    float fuse;
    float inner_amount;
    float inner_height;
    float outer_amount;
    float outer_height;
    float dispersion;
    float blur;
    float magnify;
    float opacity;
    float face_lo;
    float face_hi;
    float saturation;
    float light_bend;
    float rim;
    float rim_width;
    float dark_edge;
    float light_spill;
    float inner_glow;
    float inner_shadow;
    float brightness;
    float rim_base;
    float pinch;
    float pinch_width;
    vec2 origin;
    float shadow;
    float shadow_radius;
    float shadow_y;
    float shadow_tint;
    vec2 glow_pos;
    float glow;
    float glow_radius;
    vec4 interior;
};
uniform highp usampler2D glasses;
Glass readGlass(uint id) {
    uvec4 v0 = texelFetch(glasses, ivec2(0, int(id)), 0);
    uvec4 v1 = texelFetch(glasses, ivec2(1, int(id)), 0);
    uvec4 v2 = texelFetch(glasses, ivec2(2, int(id)), 0);
    uvec4 v3 = texelFetch(glasses, ivec2(3, int(id)), 0);
    uvec4 v4 = texelFetch(glasses, ivec2(4, int(id)), 0);
    uvec4 v5 = texelFetch(glasses, ivec2(5, int(id)), 0);
    uvec4 v6 = texelFetch(glasses, ivec2(6, int(id)), 0);
    uvec4 v7 = texelFetch(glasses, ivec2(7, int(id)), 0);
    uvec4 v8 = texelFetch(glasses, ivec2(8, int(id)), 0);
    uvec4 v9 = texelFetch(glasses, ivec2(9, int(id)), 0);
    uvec4 v10 = texelFetch(glasses, ivec2(10, int(id)), 0);
    uvec4 v11 = texelFetch(glasses, ivec2(11, int(id)), 0);
    uvec4 v12 = texelFetch(glasses, ivec2(12, int(id)), 0);
    return Glass(
        uintBitsToFloat(v0),
        uintBitsToFloat(v1),
        uintBitsToFloat(v2),
        v3.x,
        v3.y,
        v3.z,
        uintBitsToFloat(v3.w),
        uintBitsToFloat(v4.x),
        uintBitsToFloat(v4.y),
        uintBitsToFloat(v4.z),
        uintBitsToFloat(v4.w),
        uintBitsToFloat(v5.x),
        uintBitsToFloat(v5.y),
        uintBitsToFloat(v5.z),
        uintBitsToFloat(v5.w),
        uintBitsToFloat(v6.x),
        uintBitsToFloat(v6.y),
        uintBitsToFloat(v6.z),
        uintBitsToFloat(v6.w),
        uintBitsToFloat(v7.x),
        uintBitsToFloat(v7.y),
        uintBitsToFloat(v7.z),
        uintBitsToFloat(v7.w),
        uintBitsToFloat(v8.x),
        uintBitsToFloat(v8.y),
        uintBitsToFloat(v8.z),
        uintBitsToFloat(v8.w),
        uintBitsToFloat(v9.x),
        uintBitsToFloat(v9.y),
        uintBitsToFloat(v9.zw),
        uintBitsToFloat(v10.x),
        uintBitsToFloat(v10.y),
        uintBitsToFloat(v10.z),
        uintBitsToFloat(v10.w),
        uintBitsToFloat(v11.xy),
        uintBitsToFloat(v11.z),
        uintBitsToFloat(v11.w),
        uintBitsToFloat(v12)
    );
}
struct GShape {
    vec2 center;
    vec2 extent;
    vec2 radius;
    float power;
    float tint_a;
    vec4 tint;
};
uniform highp usampler2D gshapes;
GShape readGShape(uint id) {
    uvec4 v0 = texelFetch(gshapes, ivec2(0, int(id)), 0);
    uvec4 v1 = texelFetch(gshapes, ivec2(1, int(id)), 0);
    uvec4 v2 = texelFetch(gshapes, ivec2(2, int(id)), 0);
    return GShape(
        uintBitsToFloat(v0.xy),
        uintBitsToFloat(v0.zw),
        uintBitsToFloat(v1.xy),
        uintBitsToFloat(v1.z),
        uintBitsToFloat(v1.w),
        uintBitsToFloat(v2)
    );
}
struct Field {
    float d;
    vec2 n;
    vec4 tint;
    float extent;
};

Field field(uint start, uint count, float k, vec2 p) {
    GShape s0 = readGShape(start);
    vec3 f0 = sd_squircle(p - s0.center, s0.extent, s0.radius, s0.power);
    Field f;
    f.d = f0.x;
    f.n = f0.yz;
    f.tint = s0.tint;
    f.extent = min(s0.extent.x, s0.extent.y);
    for (uint i = 1u; i < count; i++) {
        GShape s = readGShape(start + i);
        vec3 b = sd_squircle(p - s.center, s.extent, s.radius, s.power);
        float kk = max(k, 0.001);
        float t = clamp(0.5 + 0.5 * (b.x - f.d) / kk, 0.0, 1.0);
        f.n = mix(b.yz, f.n, t);
        f.tint = mix(s.tint, f.tint, t);
        f.extent = mix(min(s.extent.x, s.extent.y), f.extent, t);
        f.d = mix(b.x, f.d, t) - kk * t * (1.0 - t);
    }
    f.n = f.n / max(length(f.n), 1e-4);
    return f;
}

float field_d(uint start, uint count, float k, vec2 p) {
    GShape s0 = readGShape(start);
    float d = sd_squircle(p - s0.center, s0.extent, s0.radius, s0.power).x;
    for (uint i = 1u; i < count; i++) {
        GShape s = readGShape(start + i);
        float b = sd_squircle(p - s.center, s.extent, s.radius, s.power).x;
        float kk = max(k, 0.001);
        float t = clamp(0.5 + 0.5 * (b - d) / kk, 0.0, 1.0);
        d = mix(b, d, t) - kk * t * (1.0 - t);
    }
    return d;
}

// Profile of a quarter circle bevel: 1 at the rim, falling steeply to 0 at the
// end of the curved part.
float bevel(float t) {
    float u = 1.0 - clamp(t, 0.0, 1.0);
    return 1.0 - sqrt(max(1.0 - u * u, 0.0));
}

// Displacement along the outward normal at \`depth\` pixels below the outline.
// \`w\` widens the curved part for one color.
float lens(Glass g, float depth, float side, float w) {
    float wide = clamp(1.0 + 1.5 * w, 0.4, 3.0);
    float d = g.outer_amount * bevel(depth / max(g.outer_height, 0.5))
        - g.inner_amount * mix(1.0, side, g.tint.x) * bevel(depth / max(g.inner_height * wide, 0.5));
    if (g.pinch > 0.0) {
        float h = sin(3.14159265 * clamp(depth / max(g.pinch_width, 1.0), 0.0, 1.0));
        d += g.pinch * (1.0 + 0.3 * w) * mix(1.0, 1.0 - side, g.tint.x) * h * h;
    }
    return d;
}

float gauss(float x) {
    return exp(-x * x);
}

vec3 bicubic(vec2 uv, float lod) {
    vec2 dim = vec2(textureSize(backdrop, min(int(lod), maxLevel)));
    vec2 x = uv * dim - 0.5;
    vec2 f = fract(x);
    vec2 i = floor(x);
    vec2 w0 = (1.0 - f) * (1.0 - f) * (1.0 - f) / 6.0;
    vec2 w1 = (4.0 - 6.0 * f * f + 3.0 * f * f * f) / 6.0;
    vec2 w3 = f * f * f / 6.0;
    vec2 w2 = 1.0 - w0 - w1 - w3;
    vec2 g0 = w0 + w1;
    vec2 g1 = w2 + w3;
    vec2 h0 = (i - 0.5 + w1 / g0) / dim;
    vec2 h1 = (i + 1.5 + w3 / g1) / dim;
    vec3 a = textureLod(backdrop, vec2(h0.x, h0.y), lod).rgb;
    vec3 b = textureLod(backdrop, vec2(h1.x, h0.y), lod).rgb;
    vec3 c = textureLod(backdrop, vec2(h0.x, h1.y), lod).rgb;
    vec3 d = textureLod(backdrop, vec2(h1.x, h1.y), lod).rgb;
    return mix(mix(d, c, g0.x), mix(b, a, g0.x), g0.y);
}

// Backdrop at pixel \`p\`, blurred with a radius of about \`r\` pixels.
vec3 sample_bg(vec2 p, float r) {
    vec2 q = clamp(p, vec2(0.5), size - 0.5);
    vec2 uv = q / size;
    if (r < 0.35) {
        return textureLod(backdrop, uv, 0.0).rgb;
    }
    float lod = clamp(log2(1.0 + r * 0.75), 0.0, 5.0);
    float l0 = floor(lod);
    vec3 a = bicubic(uv, l0);
    if (lod - l0 < 0.02) {
        return a;
    }
    vec3 first = a;
    if (l0 < 0.5) {
        first = textureLod(backdrop, uv, 0.0).rgb;
    }
    return mix(first, bicubic(uv, min(l0 + 1.0, 5.0)), lod - l0);
}

// Cheaper version for very soft lookups: one level only.
vec3 sample_wide(vec2 p, float r) {
    vec2 q = clamp(p, vec2(0.5), size - 0.5);
    float lod = clamp(round(log2(1.0 + r * 0.75)), 0.0, 5.0);
    return bicubic(q / size, lod);
}

vec3 vibrance(vec3 c, float s) {
    return max(mix(vec3(luma(c)), c, s), vec3(0.0));
}

vec4 shade(Glass g, vec2 p) {
    Field f = field(g.shape_start, g.shape_count, g.fuse, p);
    float d = f.d;
    vec2 n = f.n;
    float cov = edge_aa(d);

    // Shadow, under the glass and tinted by the light that passed through it.
    vec4 under = vec4(0.0);
    if (cov < 1.0 && g.shadow > 0.001) {
        float ds = field_d(g.shape_start, g.shape_count, g.fuse, p - vec2(0.0, g.shadow_y));
        float soft = 1.0 / (1.0 + exp(ds / (g.shadow_radius * 0.38)));
        float contact = exp(-max(d, 0.0) / (1.2 * ppp)) * min(g.dark_edge, 0.3) * 0.30;
        float a = clamp(g.shadow * soft + contact * g.opacity, 0.0, 1.0);
        vec3 rgb = vec3(0.0);
        if (g.shadow_tint > 0.0 && a > 0.004) {
            // Light that crossed the body: from the middle, widely spread.
            vec2 q = p - n * (max(d, 0.0) + f.extent * 0.95);
            float spread_px = max(f.extent * 1.6, 10.0 * ppp);
            vec3 bg = vibrance(sample_wide(mix(q, g.origin, 0.55), spread_px), 2.4);
            rgb = min(bg * bg * 1.05, vec3(1.0)) * g.shadow_tint;
        }
        under = vec4(rgb * a, a);
    }

    vec4 result = under;
    if (cov > 0.0) {
        float depth = max(-d, 0.0);
        float op = g.opacity;

        // Virtual light in element space.
        float cb = cos(g.light_bend);
        float sb = sin(g.light_bend);
        vec2 light = vec2(lightDir.x * cb - lightDir.y * sb, lightDir.x * sb + lightDir.y * cb);
        float facing = dot(n, light);
        float near = max(facing, 0.0);
        float far = max(-facing, 0.0);

        // Lens. Dispersion flips on the far side, where light leaves the body.
        float even = mix(1.0, -0.55, smoothstep(0.0, 0.5, far));
        float dispersion = g.dispersion * even * (1.0 - g.tint.y);
        float corner = g.dispersion * 2.0 * n.x * n.y * g.tint.y;
        vec2 base = g.origin + (p - g.origin) / max(g.magnify, 0.05);
        float side = n.x * n.x * n.x * n.x;
        float shift = lens(g, depth, side, 0.0);
        // How many backdrop pixels one screen pixel covers along the normal.
        // Near the rim this grows quickly, so those pixels are supersampled.
        float foot = abs(1.0 - lens(g, depth + 0.5, side, 0.0) + lens(g, max(depth - 0.5, 0.0), side, 0.0));
        // The rim of real glass stays clearer than its body.
        float blur = g.blur * mix(0.45, 1.0, smoothstep(0.0, max(g.inner_height, 1.0), depth));

        vec3 c;
        float spread = abs(shift * dispersion) + abs(corner) * 4.0 * step(depth, max(g.pinch_width, g.inner_height));
        if (blur < 3.0 && (spread > 0.35 || foot > 1.3)) {
            vec3 sum = vec3(0.0);
            vec3 wsum = vec3(0.0);
            float rr = max((blur < 1.2 ? 0.0 : blur), min(foot * 0.09, 2.0));
            // Wide rainbows need more steps to stay smooth.
            int steps = abs(corner) > 0.1 ? 16 : 8;
            for (int i = 0; i < steps; i++) {
                float t = (float(i) + 0.5) / float(steps);
                // Wavelength and sub pixel depth run through different orders.
                float sub = (float((i * 5 + 2) % steps) + 0.5) / float(steps) - 0.5;
                vec3 w = max(vec3(1.0) - abs(vec3(t) - vec3(0.0, 0.5, 1.0)) * 1.9, vec3(0.0));
                float hue = 1.0 - 2.0 * t;
                float k = lens(g, max(depth + sub, 0.0), side, corner * hue) * (1.0 + dispersion * hue) - sub;
                sum += sample_bg(base + n * k, rr) * w;
                wsum += w;
            }
            c = sum / wsum;
        } else {
            blur = max(blur, min((foot - 1.0) * 0.4, 6.0));
            if (spread > 0.35) {
                c.r = sample_bg(base + n * shift * (1.0 + dispersion), blur).r;
                c.g = sample_bg(base + n * shift, blur).g;
                c.b = sample_bg(base + n * shift * (1.0 - dispersion), blur).b;
            } else {
                c = sample_bg(base + n * shift, blur);
            }
        }

        // Light from the wider surroundings spills onto the edge.
        if (g.light_spill > 0.0) {
            float e = g.light_spill * (1.0 - 0.5 * g.tint.z) * exp(-depth / max(g.inner_height * 0.8, 1.0));
            if (e > 0.008) {
                vec2 q = p + n * (g.inner_height * 0.8 + 6.0 * ppp);
                c = mix(c, vibrance(sample_wide(q, 14.0 * ppp), 1.5), e);
            }
        }

        // Face: vibrancy, range compression, tint.
        c = vibrance(c, mix(1.0, g.saturation, op));
        float lum = luma(c);
        float lo = mix(0.0, g.face_lo, op);
        float hi = mix(1.0, g.face_hi, op);
        c = vec3(lo) + c * (hi - lo);

        float ta = f.tint.a * op;
        if (ta > 0.0) {
            // Colored glass keeps its hue but follows the brightness behind it.
            vec3 toned = f.tint.rgb * (0.86 + 0.26 * lum) + vec3(0.05 * lum);
            c = mix(c, mix(f.tint.rgb, toned, g.tint.a), ta);
        }

        // Directional light. The near side gets a soft shade, the far side the
        // light that was focused through the body.
        float body = max(min(f.extent * 0.95, 34.0 * ppp), 1.0);
        float e = 1.0 - smoothstep(0.0, body, depth);
        c = c * (1.0 - g.inner_shadow * e * e * near * op);
        c = mix(c, vec3(1.0), g.inner_glow * e * e * far * op);

        // Dark line just inside the outline, then the specular rim on top. Both
        // are soft profiles of the signed distance, so they stay even around
        // corners. The rim is where rays turn the most, so the dark line takes
        // the color of the whole body behind it.
        float sd = -d;
        float edge = gauss(max(sd - 0.18 * ppp, 0.0) / max(0.40 * ppp, 0.7));
        if (edge > 0.01 && g.dark_edge > 0.0) {
            vec2 q = mix(p - n * f.extent, g.origin, 0.8);
            vec3 body_c = vibrance(sample_wide(q, max(f.extent * 0.85, 6.0 * ppp)), 10.0);
            float k = g.dark_edge * edge * op * (1.0 - 0.92 * smoothstep(0.1, 0.8, far));
            c = mix(c, body_c * 0.5, k);
        }
        // The end of the glass: a soft band where the surface curves away,
        // a shade darker on light glass and lighter on dark glass, so the
        // edge reads as the body turning rather than a drawn outline.
        float band_w = max(min(g.inner_height * 0.55, f.extent * 0.5), 2.0 * ppp);
        float band = 1.0 - smoothstep(0.0, band_w, depth);
        vec3 toward = mix(vec3(0.0), vec3(1.0), g.tint.z);
        c = mix(c, toward, band * band * mix(0.05, 0.0, g.tint.z) * op);

        // The specular rim: a fine line that fades softly into the body.
        float rw = max(g.rim_width, 0.9);
        float line = gauss((sd - rw * 0.55) / (rw * 0.68));
        float soft = exp(-max(sd, 0.0) / (rw * 3.2));
        float profile = 0.55 * line + 0.45 * soft * (1.0 - 0.5 * g.tint.z);
        float halo = exp(-depth / max(2.0 * ppp, 0.8)) * min(g.inner_glow * 2.4, 0.6) * smoothstep(0.0, 0.5, far);
        float dir = (1.0 - 0.9 * g.dark_edge) * pow(near, 1.6) + pow(far, 1.2);
        float key = g.rim_base + (1.0 - g.rim_base) * min(dir, 1.0);
        vec3 rim_rgb = mix(vec3(1.0), min(vibrance(c, 1.4) * 1.5 + 0.15, vec3(1.0)), 0.25);
        float rim_a = clamp(g.rim * (key * profile + dir * halo), 0.0, 1.0) * op;
        c = mix(c, rim_rgb, rim_a);

        c = mix(c, vec3(1.0), g.brightness * op);

        // Press light: spreads from the touch through the body and catches
        // the rim nearby.
        if (g.glow > 0.001) {
            vec2 q = (p - g.glow_pos) / max(g.glow_radius, 1.0);
            float w = g.glow * exp(-dot(q, q) * 1.6);
            c = mix(c, vec3(1.0), clamp(w * mix(0.42, 0.30, g.tint.z) + w * profile * 0.6, 0.0, 1.0) * op);
        }

        float fade = smoothstep(0.0, 0.25, op);
        float a = cov * fade;
        result = vec4(clamp(c, vec3(0.0), vec3(1.0)) * a, a) + under * (1.0 - a);
    }

    return result;
}
void main() {
    Glass g = readGlass(id);
    frag = shade(g, pixel) * mask_coverage(g.mask, pixel) * clip_coverage(g.clip, pixel);
}
`;

export const shapeFragment = common + `
uniform highp sampler2D glyphs;
uniform highp sampler2D image;
in vec2 uv;
struct Shape {
    vec4 rect;
    vec4 uv;
    vec4 color;
    vec4 color2;
    vec2 radius;
    float stroke;
    float soft;
    vec4 clip;
    uint kind;
    uint mask;
    float power;
    float pad;
};
uniform highp usampler2D shapes;
Shape readShape(uint id) {
    uvec4 v0 = texelFetch(shapes, ivec2(0, int(id)), 0);
    uvec4 v1 = texelFetch(shapes, ivec2(1, int(id)), 0);
    uvec4 v2 = texelFetch(shapes, ivec2(2, int(id)), 0);
    uvec4 v3 = texelFetch(shapes, ivec2(3, int(id)), 0);
    uvec4 v4 = texelFetch(shapes, ivec2(4, int(id)), 0);
    uvec4 v5 = texelFetch(shapes, ivec2(5, int(id)), 0);
    uvec4 v6 = texelFetch(shapes, ivec2(6, int(id)), 0);
    return Shape(
        uintBitsToFloat(v0),
        uintBitsToFloat(v1),
        uintBitsToFloat(v2),
        uintBitsToFloat(v3),
        uintBitsToFloat(v4.xy),
        uintBitsToFloat(v4.z),
        uintBitsToFloat(v4.w),
        uintBitsToFloat(v5),
        v6.x,
        v6.y,
        uintBitsToFloat(v6.z),
        uintBitsToFloat(v6.w)
    );
}
const uint RRECT = 0u;
const uint GLYPH = 1u;
const uint SPRITE = 2u;
const uint IMAGE = 3u;
const uint ARC = 4u;
const uint LINE = 5u;
// The inside of glass drawn at half resolution: premultiplied, scaled up.
const uint HALF = 6u;

vec4 shade() {
    Shape s = readShape(id);
    vec2 p = pixel;
    float cov = 1.0;
    vec4 color = s.color;
    vec2 center = (s.rect.xy + s.rect.zw) * 0.5;
    vec2 extent = (s.rect.zw - s.rect.xy) * 0.5;

    if (s.kind == HALF) {
        vec4 t = textureLod(image, uv, 0.0);
        return t * clip_coverage(s.clip, p) * mask_coverage(s.mask, p);
    }
    if (s.kind == GLYPH) {
        cov = textureLod(glyphs, uv, 0.0).r;
    } else if (s.kind == SPRITE) {
        vec4 t = textureLod(glyphs, uv, 0.0);
        color = vec4(t.rgb / max(t.a, 1e-4), t.a * s.color.a);
    } else if (s.kind == LINE) {
        vec2 a = s.rect.xy;
        vec2 ab = s.rect.zw - a;
        float h = clamp(dot(p - a, ab) / max(dot(ab, ab), 1e-5), 0.0, 1.0);
        float d = length(p - a - ab * h) - s.stroke;
        cov = edge_aa(d);
    } else if (s.kind == ARC) {
        // radius.x = start angle, radius.y = sweep, round caps
        vec2 q = p - center;
        float rr = min(extent.x, extent.y) - s.stroke;
        float ang = atan(q.y, q.x) - s.radius.x;
        ang = ang - floor(ang / 6.2831853) * 6.2831853;
        float d;
        if (ang <= s.radius.y) {
            d = abs(length(q) - rr) - s.stroke;
        } else {
            vec2 e0 = vec2(cos(s.radius.x), sin(s.radius.x)) * rr;
            float e = s.radius.x + s.radius.y;
            vec2 e1 = vec2(cos(e), sin(e)) * rr;
            d = min(length(q - e0), length(q - e1)) - s.stroke;
        }
        cov = edge_aa(d);
        // The round cap before the start keeps the start color.
        float at = clamp(ang / max(s.radius.y, 1e-3), 0.0, 1.0);
        if (ang > s.radius.y && 6.2831853 - ang < ang - s.radius.y) {
            at = 0.0;
        }
        color = mix(s.color, s.color2, at);
    } else {
        float d = sd_squircle(p - center, extent, s.radius, s.power).x;
        if (s.stroke > 0.0) {
            cov = edge_aa(abs(d + s.stroke * 0.5) - s.stroke * 0.5);
        } else if (s.soft > 0.0) {
            cov = 1.0 / (1.0 + exp(d / (s.soft * 0.42)));
        } else {
            cov = edge_aa(d);
        }
        if (s.kind == IMAGE) {
            vec2 texels = abs(s.uv.zw - s.uv.xy) * vec2(textureSize(image, 0));
            vec2 ratio = texels / max(extent * 2.0, vec2(1.0));
            float lod = max(log2(max(max(ratio.x, ratio.y), 0.001)), 0.0);
            vec4 t = textureLod(image, uv, lod);
            color = vec4(t.rgb * s.color.rgb, t.a * s.color.a);
        } else {
            float gradient = clamp(dot((p - s.rect.xy) / max(extent * 2.0, vec2(1.0)), s.uv.xy), 0.0, 1.0);
            color = mix(s.color, s.color2, gradient);
        }
    }

    float a = color.a * cov * clip_coverage(s.clip, p) * mask_coverage(s.mask, p);
    return vec4(color.rgb * a, a);
}
void main() {
    frag = shade();
}
`;

export const screen = header + `
out vec2 uv;
void main() {
    uv = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
    gl_Position = vec4(uv * 2.0 - 1.0, 0., 1.);
}
`;

const pass = header + `
uniform highp sampler2D backdrop;
in vec2 uv;
out vec4 frag;
`;

export const down = pass + `
uniform int level;
void main() {
    vec2 px = 1.0 / vec2(textureSize(backdrop, level));
    vec4 c = textureLod(backdrop, uv, float(level)) * 4.;
    c += textureLod(backdrop, uv - px, float(level));
    c += textureLod(backdrop, uv + px, float(level));
    c += textureLod(backdrop, uv + vec2(px.x, -px.y), float(level));
    c += textureLod(backdrop, uv + vec2(-px.x, px.y), float(level));
    frag = c / 8.;
}
`;

export const overlay = pass + `
void main() {
    vec2 p = vec2(gl_FragCoord.x, size.y - gl_FragCoord.y);
    frag = texelFetch(backdrop, ivec2(p), 0);
}
`;

export const present = pass + `
void main() {
    vec2 p = vec2(gl_FragCoord.x, size.y - gl_FragCoord.y);
    vec3 c = texelFetch(backdrop, ivec2(p), 0).rgb;
    float n = fract(52.9829189 * fract(dot(p, vec2(.06711056, .00583715)))) - .5;
    frag = vec4(c + n / 255., 1.);
}
`;

export const stats = pass + `
uniform highp sampler2D probes;
void main() {
    vec4 r = texelFetch(probes, ivec2(int(gl_FragCoord.x), 0), 0);
    vec2 span = max(r.zw - r.xy, vec2(1.));
    float lod = clamp(log2(max(span.x, span.y) / 8.), 0., 4.);
    vec2 sums = vec2(0.);
    for (int y = 0; y < 8; y++) {
        for (int x = 0; x < 8; x++) {
            vec2 p = clamp(mix(r.xy, r.zw, (vec2(x,y) + .5) / 8.), vec2(.5), size - .5);
            float l = dot(textureLod(backdrop, p / size, lod).rgb, vec3(.299,.587,.114));
            sums += vec2(l, l*l);
        }
    }
    sums /= 64.;
    vec2 values = vec2(sums.x, sqrt(max(sums.y - sums.x*sums.x, 0.)));
    vec2 bits = round(values * 65535.);
    frag = vec4(floor(bits / 256.), mod(bits, 256.)) / 255.;
}
`;
