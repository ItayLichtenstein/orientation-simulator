#include <versionPrecision>
#include <gBufferOut>

// What there is in the tile. Code that is only there and never runs also made every dot of a wall slower (about 8 % of the frame), so every
// combination of these three that is met has its own program (GBufferPass)
#ifndef HAS_TEL_AVIV
#define HAS_TEL_AVIV 1
#define HAS_OTHER_WINDOWS 1
#define HAS_GREENHOUSES 1
#endif

#define FACADE_SOFTNESS 0.100 // meters
#define CORNER_WIDTH 0.350
#define CORNER_BEND 0.420
#define ALONG_SIGN -1.
#define WALL_LIMIT 0.76
#define RIM_WALL 1.000
#define RIM_ROOF 1.100
#define RIM_BEND 0.600
#define RIM_COLOR 1.000
#define RIM_LIGHT 0.820

#define HEAT_WINDOW 1.000
#define HEAT_SHUTTER 0.150
#define HEAT_BALCONY 0.400
#define HEAT_SHOP 0.350
#define GREENHOUSE_PHOTO 0.550 // how much of the details of the photo are left on the roof of a greenhouse, the rest is its color
#define GREENHOUSE_MILK 0.100
#define GREENHOUSE_ROUGHNESS 0.560
#define WINDOW_GLOW_COLOR vec3(1, 0.9, 0.7)

in vec3 vColor;
in vec2 vUv;
in vec3 vNormal;
in vec3 vPosition;
flat in int vTextureIdAndSeed;
#define vTextureId (vTextureIdAndSeed & 255)
flat in float vIsRoof;
in vec2 vPhotoUV0;
in vec2 vPhotoUV1;
in vec2 vPhotoUV2;
flat in uint vObjectId;
flat in vec4 vWall;
flat in vec4 vLook;
flat in vec4 vShades;
flat in uvec4 vPlan; // the design of the wall (extruded.vert): x = the kind of every column, y and z = the four kinds of the design, w = its style
in vec4 vClipPos;
in vec4 vClipPosPrev;

uniform PerMesh {
    mat4 modelViewMatrix;
    mat4 modelViewMatrixPrev;
    uint tileId;
    vec4 photoTransform0;
    vec4 photoTransform1;
    vec4 photoTransform2;
};

uniform PerMaterial {
    mat4 projectionMatrix;
    float windowLightThreshold;
    float isThermalPicture; // 0 = by day, where the look around on the roofs would be work for nothing
};

uniform sampler2DArray tMap;
uniform sampler2D tNoise;

uniform sampler2D tPhoto0;
uniform sampler2D tPhoto1;
uniform sampler2D tPhoto2;

#include <packNormal>
#include <getMotionVector>
#include <getTBN>
#include <sampleAerialPhoto>
#include <thermalClass>

vec4 getColorValue(int textureId, float mask, vec3 tintColor) {
    vec3 color = mix(vec3(1), tintColor, mask);
    return texture(tMap, vec3(vUv, textureId * 4)) * vec4(color, 1);
}

vec3 getMaskValue(int textureId) {
    return texture(tMap, vec3(vUv, textureId * 4 + 2)).xyz;
}

vec3 getGlowColor(int textureId) {
    return texture(tMap, vec3(vUv, textureId * 4 + 3)).xyz;
}

vec3 getNormalValue(int textureId) {
    mat3 tbn = getTBN(vNormal, vPosition, vec2(vUv.x, 1. - vUv.y));
    vec3 mapValue = texture(tMap, vec3(vUv, textureId * 4 + 1)).xyz * 2. - 1.;
    vec3 normal = normalize(tbn * mapValue);

    normal *= float(gl_FrontFacing) * 2. - 1.;

    return normal;
}

float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

// How much of the pixel is inside the box
float box(vec2 p, vec2 from, vec2 to, vec2 size) {
    vec2 d = clamp((min(p + size * 0.5, to) - max(p - size * 0.5, from)) / size, 0., 1.);
    return d.x * d.y;
}

// Like hash(), without a sine: the walls ask for many random numbers
float quickHash(vec2 p) {
    vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
}

#define THERMAL_PARTS 0.65 // thermal: windows, balconies and frames differ from the wall by this share of their difference by day
vec3 plainWall = vec3(0); // the wall of this place without its parts, for the thermal picture
float wallHeat = 0.; // for the thermal picture: 0.5 = as the whole wall, 0 = not known

float smoothNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = p - i;
    f *= f * (3. - 2. * f);
    return mix(mix(quickHash(i), quickHash(i + vec2(1, 0)), f.x), mix(quickHash(i + vec2(0, 1)), quickHash(i + vec2(1)), f.x), f.y);
}

// The plaster of a building. Its roof has the same color in vColor, for the rim
vec3 getPlaster(float seed) {
    float tint = hash(vec2(seed, 7.));
    vec3 wall = vColor.b < 0.999 ? min(vColor * (tint < 0.4 ? 1.16 : tint < 0.7 ? 0.90 : 1.04), vec3(0.97)) : vColor * (tint < 0.4 ? vec3(0.80, 0.76, 0.68) : tint < 0.7 ? vec3(0.72, 0.66, 0.57) : vec3(0.74, 0.74, 0.72));
    wall *= vShades.w;
    return wall * min(1., WALL_LIMIT / max(dot(wall, vec3(0.3, 0.59, 0.11)), 0.01)); // in the sun a lighter wall burns out
}

// How near the edge between the roof and the walls: 1 on it, 0 from width meters away. Fades where it is thinner than a pixel
float getRim(float distance, float metres, float width) {
    float near = 1. - clamp(distance / max(width, metres), 0., 1.);
    return near * near * (3. - 2. * near) * min(1., width / (metres * 2.5)); // from afar a light edge would be an outline
}

// Where the two bits of a column are in vPlan.x. After twelve columns the design starts again
int getPlace(float column) {
    int place = 2 * int(column);
    return place < 24 ? place : place % 24;
}

// A column of the wall. One kind of opening on all its floors, 16 bits: 0-2 what it is (0 = plain, 1 = window, 2 = glass along the whole floor, 3 = balcony, 4 = closed balcony, 5 = stairs),
// 3-4 how wide the column is beside its neighbours, 5-9 width / 0.15 m, 10-13 height (0.6 m + 0.15 m each), 14-15 how high it starts
uint getColumn(float column) {
    uint kind = vPlan.x >> getPlace(column) & 3u;
    uint pair = kind > 1u ? vPlan.z : vPlan.y;
    return (kind & 1u) > 0u ? pair >> 16 : pair & 65535u;
}

// How wide a column is beside its neighbours: 0 narrow, 1, 2 wide. The widths of the four kinds stand in the upper bits of vPlan.x
float getWidth(float column) {
    return float(vPlan.x >> 24u + 2u * (vPlan.x >> getPlace(column) & 3u) & 3u);
}

// How far the line between two columns is moved, in columns: a narrow one gives place to a wide one
float getShift(float before, float after) {
    return 0.17 * clamp(before - after, -1., 1.);
}

// A shade of the style, against the wall. 3 bits: 0 = none, -0.3 to -0.1, 0.1 to 0.4
float getAccent(int bit) {
    float code = float(vPlan.w >> bit & 7u);
    return code < 0.5 ? 0. : code < 3.5 ? 0.1 * code - 0.4 : 0.1 * code - 0.3;
}

#if HAS_TEL_AVIV == 1
// How deep the glass of this place is under its lintel, and what is in it: 0.15 to 0.35 of the wall
vec3 getTelAvivGlass(vec3 wall, float below, float state) {
    return mix(wall * mix(0.19, 0.34, smoothstep(0.05, 0.7, below)), vec3(0.30, 0.35, 0.39), 0.25 + 0.25 * state);
}

// Tel Aviv. A wall takes one design (TLV_ in extruded.vert): every column has one kind of opening on all its floors, only the ground floor and the top may differ.
// kind and vPlan.w as for the other cities. Bits 28-31 are its own: 28 = all glass, 29 = a hall, 30 = balconies that jump from floor to floor, 31 = red-brown panels under the windows
vec3 getTelAvivWall(vec3 wall, vec3 weather, vec2 at, vec2 p, vec2 cell, float column, uint kind, vec2 size, float pixel, float detail, float seed, float wallSeed, float cells, float floors, float front, bvec2 isTurn, out float glass, out float dark) {
    uint style = vPlan.w;
    float level = floor(vUv.y);
    float isBody = step(vUv.y, floors);
    float fine = 1. - smoothstep(0.35, 0.9, pixel);
    float state = quickHash(vec2(column + wallSeed, level + 3.));
    vec3 light = mix(vec3(0.84, 0.84, 0.825), wall, 0.15); // shutters, slats, frames
    vec3 color = wall;
    glass = 0.;
    dark = 0.;

    if ((style >> 28 & 1u) > 0u) { // all glass: on every floor a high pane and a lower band before the slab, fine joints, every fourth stronger
        float panes = max(1., floor(cell.x / 1.5 + 0.5));
        float look = quickHash(vec2(seed, 131.));
        float across = (0.5 - abs(fract(vUv.x * panes) - 0.5)) * cell.x / panes;
        vec3 tone = look < 0.30 ? vec3(0.20, 0.27, 0.36) : look < 0.52 ? vec3(0.22, 0.24, 0.26) : look < 0.74 ? vec3(0.23, 0.31, 0.33) : vec3(0.47, 0.51, 0.54); // blue, smoke, green, silver
        float pane = quickHash(vec2(floor(vUv.x * panes) + wallSeed, level));
        float sky = 0.72 + 0.34 * clamp(vUv.y / max(floors, 1.), 0., 1.) + 0.16 * (smoothNoise(at / vec2(21., 34.) + wallSeed) - 0.5); // it mirrors more of the sky higher up
        color = tone * sky * (1. + (0.13 * step(0.88, pane) + 0.10 * pane - 0.06) * fine);
        float band = clamp((1.05 - p.y) / size.y + 0.5, 0., 1.);
        color = mix(color, tone * (look < 0.52 ? 1.38 : 0.80) * sky, band * 0.75 * isBody);
        float slab = clamp((0.16 - abs(p.y - 1.05)) / size.y + 0.5, 0., 1.) * min(1., 0.32 / size.y);
        color = mix(color, wall * 0.78, 0.70 * slab * isBody);
        float strong = mod(column, 2.) < 0.5 ? clamp((0.10 - p.x) / size.x + 0.5, 0., 1.) * min(1., 0.20 / size.x) : 0.;
        color = mix(color, mix(tone * 1.5, wall * 0.7, strong), max(strong * 0.7, 0.45 * clamp((0.05 - across) / size.x + 0.5, 0., 1.) * min(1., 0.10 / size.x)) * isBody);
        float gap = look < 0.40 || look > 0.86 || floors < 19.5 ? 0. : step(floor(floors * 0.55), level) * step(level, floor(floors * 0.55)); // the floor of the machines
        gap = max(gap, floors > 11.5 ? step(level, 1.5) : 0.);
        color = mix(color, tone * 0.50, gap * 0.75 * (1. - strong) * isBody);
        color = mix(color, wall * 0.75, 1. - isBody);
        dark = isBody * 0.30 * detail * (0.7 + 0.6 * state);
        glass = isBody * 0.5 * detail;
        return mix(wall * 0.55, color, max(detail, 0.8)) * weather;
    }

    int what = int(kind & 7u);
    bool isHall = (style >> 29 & 1u) > 0u;
    float scale = clamp(cell.y / 3.1, 1., 1.25);
    float width = float(kind >> 5 & 31u) * 0.15;
    float height = (0.6 + float(kind >> 10 & 15u) * 0.15) * scale;
    uint start = kind >> 14 & 3u;
    float sill = scale * (start < 1u ? 0.1 : start < 2u ? 0.4 : start < 3u ? 0.95 : 1.3);
    bool isTower = floors > (style % 8u == 5u ? 9.5 : 11.5);
    bool isGround = level < (isTower ? 1.5 : 0.5) && floors > 1.5;
    bool isDoor = level < 0.5 && front > 0.5 && abs(column - floor(quickHash(vec2(wallSeed, 83.)) * cells)) < 0.5;
    int ground = isGround ? int(style & 7u) : 0; // 1 = shops, 2 = arches, 3 = open on columns, 4 = plain, 5 = glass
    ground = ground == 1 && (front < 0.5 || quickHash(vec2(seed, 43.)) > 0.55) || ground == 2 && front < 0.5 || ground == 3 && quickHash(vec2(seed, 133.)) > 0.75 ? 4 : ground;
    uint rail = style >> 25 & 3u; // 0 = the wall itself, 1 = lighter, 2 = metal, 3 = glass

    // Lines at the slabs, light strips between the columns, the edge of the roof
    float floorLine = getAccent(10);
    float broad = floorLine == 0. ? 0.08 : 0.17;
    float line = clamp((broad - abs(cell.y - p.y - broad)) / size.y + 0.5, 0., 1.) * min(1., 2. * broad / size.y);
    color *= 1. + (floorLine == 0. ? -0.07 : floorLine) * line * isBody;
    if (isBody < 0.5) {
        color *= 1. + getAccent(22);
    } else if ((style >> 13 & 7u) > 0u) {
        color = wall * mix(0.93, 1. + getAccent(13), clamp((0.50 - min(p.x, cell.x - p.x)) / size.x + 0.5, 0., 1.) * min(1., 1. / size.x)); // strips from the ground to the roof, the wall between them darker
    }

    bool isJaffa = (style >> 3 & 7u) == 2u;
    if (isJaffa && quickHash(vec2(seed, 73.)) < 0.45) { // fine courses of sandstone
        float row = floor(at.y / 0.30);
        color *= 1. + ((quickHash(vec2(floor(at.x / 0.6 + row * 0.5), row + wallSeed)) - 0.5) * 0.09 - 0.05 * step(fract(at.y / 0.30), 0.2)) * (1. - smoothstep(0.08, 0.30, pixel));
    }

    if (isBody < 0.5) {
        return mix(color, wall * 0.90, 1. - detail) * weather;
    }

    if (ground == 3) { // the house stands on columns: a dark open floor, the stairs in the middle of it
        float bays = max(1., floor(cell.x / 3.6 + 0.5));
        float across = abs(fract(p.x / cell.x * bays) - 0.5) * cell.x / bays;
        float post = clamp((across - cell.x / bays * 0.5 + 0.25) / size.x + 0.5, 0., 1.) * min(1., 0.50 / size.x);
        float core = step(quickHash(vec2(column + 5., wallSeed + 9.)), 0.30);
        vec3 hall = vec3(0.71, 0.66, 0.59) * mix(mix(0.24, 0.50, smoothstep(2.0, 0., p.y)), 0.66, core * box(p, vec2(0.5, 0.), vec2(cell.x - 0.5, 9.), size)); // the ground under it still gets light
        float under = clamp((cell.y - 0.40 - p.y) / size.y + 0.5, 0., 1.);
        color = mix(color, mix(hall, wall * 0.94, post), under * detail);
        dark = under * (1. - post) * detail * HEAT_BALCONY;
        return mix(color, wall * 0.90, 1. - detail) * weather;
    }

    if (ground == 1) { // a shop: panes, a shutter, or an awning over it
        float room = cell.x * 0.5 - 0.30;
        float shop = box(p, vec2(cell.x * 0.5 - room, 0.), vec2(cell.x * 0.5 + room, cell.y - 0.70), size) * detail;
        color = mix(color, state < 0.62 ? vec3(0.17, 0.18, 0.19) : light * 0.72, shop);
        float awning = step(state, 0.4) * box(p, vec2(cell.x * 0.5 - room, cell.y - 1.25), vec2(cell.x * 0.5 + room, cell.y - 0.6), size) * detail;
        color = mix(color, state < 0.12 ? vec3(0.62, 0.40, 0.26) : state < 0.22 ? vec3(0.30, 0.42, 0.38) : light, awning);
        dark = max(dark, shop * (1. - awning) * HEAT_SHOP);
        return mix(color, wall * 0.90, 1. - detail) * weather;
    }

    // Only the ground floor and the top have other openings than the column
    if (ground == 2) {
        what = 1;
        width = 2.1;
        height = cell.y - 1.2;
        sill = 0.3;
    } else if (ground == 5) {
        what = 2;
        height = cell.y - 0.8;
        sill = 0.15;
    } else if (level < 0.5 && (what > 2 || isDoor)) {
        what = 1;
        width = isDoor ? 1.5 : 1.5;
        height = isDoor ? 2.2 : 1.3 * scale;
        sill = isDoor ? 0. : 0.95 * scale;
    }
    int top = int(style >> 3 & 7u); // 3 = a terrace, 1 = lower windows, 2 = old Jaffa: the middle windows are arched
    bool isArch = ground == 2 || isJaffa && what == 5 && !isDoor;
    what = isArch || isJaffa && what == 5 ? 1 : what;
    float arches = isJaffa && ground != 2 ? 1. + floor(quickHash(vec2(wallSeed, 77.)) * 2.999) : 1.; // one, two or three beside each other
    width = isArch && arches < 2.5 && ground != 2 ? 0.72 * arches + 0.55 : width;
    if (top > 0 && floors > 5.5 && level > floors - 1.5) {
        what = top == 3 ? 3 : what;
        width = top == 3 ? 9. : width;
        height *= top == 1 && !isTower ? 0.7 : 1.;
    }

    if (isTower && top == 1 && level > floors - 2.5) { // the crown of an office tower: high slots
        height = 9.;
        width *= 0.65;
        sill = -1.;
    }

    float middle = cell.x * 0.5;

    if (what == 1 || what == 2 || what == 5) {
        float halfWidth = min(width * scale * 0.5, middle - 0.22);
        bool isStrip = what == 5; // the stairs: one strip from bottom to top, with a light line at every floor
        float top_ = isStrip || height > 8. ? cell.y + 1. : min(sill + height, cell.y - 0.32);
        sill = isStrip ? -1. : sill;
        vec2 sides = what == 2 ? vec2(isTurn.x ? 0.12 : column < 0.5 ? 0.45 : -1., isTurn.y ? cell.x - 0.12 : column > cells - 1.5 ? cell.x - 0.45 : cell.x + 1.) : middle + vec2(-halfWidth, halfWidth);

        if (p.x > sides.x - 0.75 - size.x && p.x < sides.y + 0.75 + size.x) { // the plain wall beside it needs none of this
            float opening = box(p, vec2(sides.x, sill), vec2(sides.y, top_), size) * detail;
            if (isArch) {
                float half_ = halfWidth / arches;
                float across = abs(fract((p.x - middle + halfWidth) / half_ * 0.5) - 0.5) * 2. * half_;
                half_ -= arches > 1.5 ? 0.10 : 0.;
                float x = min(1., across / half_);
                opening *= clamp((top_ - half_ * 1.15 * (1. - sqrt(1. - x * x)) - p.y) / size.y + 0.5, 0., 1.) * clamp((half_ - across) / size.x + 0.5, 0., 1.);
            }

            // A light shutter: open, partly down, or closed. In the first column never closed: a wall in the shade with all its shutters down looks blank
            float down = isDoor || isArch || what != 1 || isHall || ground > 0 && ground != 4 || state < 0.55 ? 0. : state < 0.86 || column < 0.5 ? 0.42 : 1.;
            vec3 cover = light * 0.86;
            if (isJaffa) { // coloured shutters: blue, brown, green, some white. The open ones hang at both sides of the window
                float dye = quickHash(vec2(seed, 79.));
                cover = dye < 0.24 ? vec3(0.33, 0.44, 0.53) : dye < 0.55 ? vec3(0.44, 0.33, 0.25) : dye < 0.80 ? vec3(0.35, 0.47, 0.39) : vec3(0.76, 0.75, 0.71);
                if (!isArch && !isDoor && down < 0.9) {
                    float leaf = box(p, vec2(middle - halfWidth - 0.62, sill), vec2(middle + halfWidth + 0.62, top_), size) * detail * (1. - opening) * step(quickHash(vec2(seed, 81.)), 0.65);
                    color = mix(color, cover, leaf * 0.9);
                }
                down = down < 0.9 ? 0. : 1.;
            }
            float shutter = opening * clamp((p.y - top_ + (top_ - sill) * down) / size.y + 0.5, 0., 1.) * step(0.01, down);
            opening *= (style >> 13 & 7u) > 0u && what == 1 ? 0.80 : 1.; // among strips the windows are quiet
            glass = max(0., opening - shutter) * mix(0.6, 0.85, fract(state * 7.));
            dark = max(glass * HEAT_WINDOW * mix(0.45, 1.1, fract(state * 13.)), shutter * HEAT_SHUTTER);
            float slats = 1. - 0.13 * step(0.5, fract(p.y / 0.20)) * (1. - smoothstep(0.05, 0.16, pixel));
            vec3 lattice = wall * mix(0.46, 0.80, step(0.4, quickHash(vec2(seed, 83.))) * mix(step(0.45, fract(p.y / 0.42)), 0.55, smoothstep(0.10, 0.36, pixel))); // the stairs: pale blocks with holes, or dim glass
            color = mix(color, isStrip ? lattice : mix(getTelAvivGlass(wall, top_ - p.y, fract(state * 5.)), what == 2 ? vec3(0.13, 0.14, 0.16) : vec3(0.40, 0.45, 0.50), isTower ? what == 2 ? 0.6 : 0.35 : 0.), opening);
            color = mix(color, cover * slats * (1. - 0.3 * clamp((p.y - top_ + 0.18) / size.y + 0.5, 0., 1.)), shutter);
            float pane = what == 2 ? 1.3 : halfWidth;
            float bar = isStrip ? abs(p.y - 0.25) - 0.18 : abs(fract((p.x - middle) / pane + 0.5) - 0.5) * pane;
            float thin = isStrip ? size.y : size.x;
            color = mix(color, isTower && what == 2 ? wall * 0.8 : light, opening * clamp((0.045 - bar) / thin + 0.5, 0., 1.) * min(1., (isStrip ? 0.4 : 0.09) / thin) * 0.75); // the frames between the panes

            if (!isStrip && opening < 0.98) { // around it
                float across = max(sides.x - p.x, p.x - sides.y); // metres from the opening, below 0 = inside
                float under = sill - p.y;
                if ((style >> 7 & 3u) > 0u && what == 1 && !isArch) {
                    float rim = clamp((0.17 - max(across, max(under, p.y - top_))) / size.y + 0.5, 0., 1.);
                    color *= 1. + 0.17 * max(0., rim * detail - opening) * min(1., 0.32 / size.y + 0.5);
                }
                if (under > 0. && across < 0.1 + size.x && !isDoor) { // the sill, the panel under it
                    float wide = clamp(0.5 - across / size.x, 0., 1.) * detail;
                    color *= 1. + 0.10 * wide * clamp((0.16 - under) / size.y + 0.5, 0., 1.);
                    float panel = wide * clamp((under - 0.05) / size.y + 0.5, 0., 1.) * clamp((p.y - 0.05) / size.y + 0.5, 0., 1.);
                    if ((style >> 31 & 1u) > 0u) {
                        color = mix(color, wall * vec3(0.64, 0.45, 0.37), panel);
                    } else {
                        color *= 1. + getAccent(16) * panel;
                    }
                }

                // An air conditioner beside one window in three, on some of its floors
                if (what == 1 && !isDoor && !isHall && fine > 0. && rail != 3u) {
                    float cooler = quickHash(vec2(column + 21. + wallSeed, 7.));
                    float hangs = step(cooler, 0.45) * step(state, 0.75) * fine;
                    float side = middle + (cooler < 0.22 ? -halfWidth * 0.5 : halfWidth * 0.5);
                    color = mix(color, wall * 0.74, hangs * box(p, vec2(side - 0.36, sill - 0.85), vec2(side + 0.48, sill - 0.20), size));
                    color = mix(color, vec3(0.68), hangs * box(p, vec2(side - 0.42, sill - 0.77), vec2(side + 0.40, sill - 0.14), size));
                }
            }
        }
    } else if (what > 2) { // balconies: 3 = open, a deep shade over a parapet, 4 = closed with light shutters or panes. Neighbours make one long line
        int before = column < 0.5 ? 0 : int(getColumn(column - 1.) & 7u);
        int after = column > cells - 1.5 ? 0 : int(getColumn(column + 1.) & 7u);
        bool isTop = width > 8. && level > floors - 1.5;
        bool isLeft = isTop ? column > 0.5 : before == 3 || before == 4; // it goes on there
        bool isRight = isTop ? column < cells - 1.5 : after == 3 || after == 4;
        float inset = isTop ? 0.4 : max(0.14, middle - width * 0.52);
        vec2 sides = vec2(isLeft || isTurn.x ? -1. : inset, cell.x + (isRight || isTurn.y ? 1. : -inset)); // round a corner it goes on too
        if ((style >> 30 & 1u) > 0u && !isTop) { // they jump from floor to floor
            float jump = cell.x * 0.42;
            bool isOdd = mod(level, 2.) > 0.5;
            sides += vec2(!isLeft && !isTurn.x && isOdd ? jump : 0., !isRight && !isTurn.y && !isOdd ? -jump : 0.);
        }
        float rise = 1.0 * scale;
        float ceiling = cell.y - (rail == 3u || floorLine > 0. ? 0.30 : 0.16);
        float inside = box(p, vec2(sides.x, rise - 0.1), vec2(sides.y, ceiling), size) * detail;
        float below = ceiling - p.y;
        float flat_ = floor(column * 0.5);

        // Open: the back wall with a wide door, darker under the slab
        vec3 shade = wall * mix(0.34, 0.70, smoothstep(0.1, 1.5, below)) * (0.85 + 0.3 * state);
        shade = rail == 3u ? mix(shade, vec3(0.30, 0.34, 0.37), 0.55) : shade;
        float door = cell.x * (0.35 + 0.3 * state);
        shade = mix(shade, isTower ? wall * 0.10 + vec3(0.17, 0.19, 0.21) : wall * 0.24, 0.7 * box(p, vec2(door - 1.0, 0.), vec2(door + 1.0, 2.3), size));
        shade = mix(shade, min(light, wall) * (state > 0.45 ? 0.60 : 0.74), step(fract(state * 7.), 0.34) * step(p.x, door)); // a curtain or a shutter on a third of them
        shade = isTower ? mix(shade, rail == 1u ? vec3(0.40, 0.43, 0.45) : wall * 0.62, rail == 1u ? 0.68 : 0.5) : shade; // up there more light comes in
        if (isJaffa) { // only a slab with a rail before the wall, and a high door with coloured leaves
            float dye = quickHash(vec2(seed, 79.));
            shade = wall * mix(0.62, 0.92, smoothstep(0.1, 1.2, below));
            shade = mix(shade, dye < 0.24 ? vec3(0.33, 0.44, 0.53) : dye < 0.55 ? vec3(0.44, 0.33, 0.25) : dye < 0.80 ? vec3(0.35, 0.47, 0.39) : vec3(0.72), 0.85 * box(p, vec2(middle - 1.25, 0.), vec2(middle + 1.25, 2.7), size));
            shade = mix(shade, wall * 0.26, box(p, vec2(middle - 0.65, 0.), vec2(middle + 0.65, 2.7), size));
        }
        float warm = HEAT_BALCONY;

        // Closed: panels of white slats, or panes in light frames. On a few floors it is still open
        float isPane = (style & 7u) == 3u ? 0. : step(0.80, quickHash(vec2((any(isTurn) ? column : flat_) + wallSeed, 37.)));
        bool isShut = !isTop && !isJaffa && !isTower && (what == 4 ? state < ((style >> 13 & 7u) > 0u ? 0.97 : 0.91) : state > 0.90 && rail != 3u);
        if (isShut) {
            float leaf = 2. * middle / max(2., floor(middle / 0.55 + 0.5));
            float x = p.x / leaf;
            float slide = quickHash(vec2(floor(x) + column * 9. + wallSeed, level + 5.));
            float along = (0.5 - abs(fract(x) - 0.5)) * leaf;
            float frame = clamp((0.04 - along) / size.x + 0.5, 0., 1.) * min(1., 0.08 / size.x);
            vec3 slats = min(light, wall * 1.05) * (0.74 + 0.10 * slide) * (1. - 0.26 * mix(step(0.5, fract(p.y / 0.20)), 0.5, smoothstep(0.05, 0.16, pixel))) * (1. - 0.30 * frame);
            vec3 panes = mix(mix(vec3(0.30, 0.34, 0.37), vec3(0.58, 0.62, 0.64), slide), light, max(frame, 0.12));
            float isAjar = step(0.90, slide);
            float mostly = fract(state * 11.) < 0.2 ? 1. - isPane : isPane;
            shade = mix(mix(slats, panes, mostly), wall * 0.36, isAjar);
            shade *= 1. - 0.50 * clamp((0.25 - below) / size.y + 0.5, 0., 1.) * min(1., 0.25 / size.y); // the slab's shade
            warm = mix(HEAT_SHUTTER, HEAT_WINDOW * 0.5, max(mostly, isAjar));
        }

        bool isOut = (style >> 27 & 1u) > 0u;
        float ledge = isOut ? 0.18 : 0.;
        if (level < floors - 1.5) { // the balcony over it throws a soft shade on the wall, so its parapet stands out
            color *= 1. - (isOut ? 0.42 : 0.20) * detail * smoothstep(cell.y - 0.95, cell.y - 0.10, p.y) * clamp((min(p.x - sides.x, sides.y - p.x) + ledge) / max(size.x, 0.25) + 0.5, 0., 1.);
        }
        color = mix(color, shade, inside);
        dark = max(dark, inside * warm);

        // A wall between two flats
        float split = isLeft && mod(column, 2.) < 0.5 ? p.x : isRight && mod(column, 2.) > 0.5 ? cell.x - p.x : 9.;
        color = mix(color, wall * 0.92, inside * clamp((0.10 - split) / size.x + 0.5, 0., 1.) * min(1., 0.10 / size.x + 0.3));

        float parapet = box(p, vec2(sides.x - ledge, 0.), vec2(sides.y + ledge, rise), size) * detail;
        float cap = clamp((p.y - rise + 0.12) / size.y + 0.5, 0., 1.) * min(1., 0.12 / size.y);
        float foot = clamp((0.24 - p.y) / size.y + 0.5, 0., 1.) * min(1., 0.24 / size.y);
        vec3 front_ = rail == 3u ? mix(vec3(0.42, 0.47, 0.50), wall * 1.12, max(foot, cap * 0.5)) : rail == 2u ? wall * mix(0.40, 1.05, max(foot, cap * 0.2)) : rail == 1u ? mix(wall, light, 0.45) * ((isTower ? 0.98 : 1.12) + 0.10 * cap - 0.12 * foot) : wall * (1.03 + 0.12 * cap);
        front_ = isJaffa ? mix(mix(color, shade, 0.5), wall * 0.42, 0.45 + 0.4 * cap) * (1. - foot) + wall * 1.05 * foot : front_;
        color = mix(color, front_, parapet * (rail == 0u && !isOut ? 0.6 : 1.));
        dark = mix(dark, 0., parapet);
    }

    if (isGround && front > 0.5 && (kind & 7u) > 2u && (kind & 7u) < 5u && (style >> 27 & 1u) > 0u) { // the shade of the lowest balcony
        color *= 1. - 0.40 * detail * smoothstep(cell.y - 1.0, cell.y - 0.1, p.y) * box(p, vec2(0.2, 0.), vec2(cell.x - 0.2, cell.y), max(size, vec2(0.25)));
    }

    return mix(color, wall * 0.90, 1. - detail) * weather;
}

#endif

// Walls of plaster or bare concrete. Everything is in meters, and as soft as one pixel or FACADE_SOFTNESS
// dark = windows and the inside of balconies, for the thermal picture
vec3 getFacadeColor(bool hasWindows, out float glass, out float dark) {
    float seed = float(vTextureIdAndSeed >> 8);
    vec3 wall = getPlaster(seed);
    glass = 0.;
    dark = 0.;

    float facts = floor(vWall.x / 64.);
    float cells = mod(vWall.x, 64.);
    float floors = vWall.y;
    float wallSeed = seed + mod(facts, 8.) * 37.;
    vec2 corners = vec2(mod(floor(facts / 8.), 4.), mod(floor(facts / 32.), 4.));
    vec2 turned = step(2.5, corners); // a balcony goes round this corner
    corners -= 2. * turned;
    float bare = mod(floor(facts / 128.), 4.);
    float front = floor(facts / 512.);
    vec2 cell = vWall.zw;
    vec2 footprint = max(fwidth(vUv), vec2(0.0001)) * cell; // meters in a pixel
    vec2 size = max(footprint, vec2(FACADE_SOFTNESS));
    float pixel = max(footprint.x, footprint.y);
    vec2 at = vUv * cell;
    float toEnd = cells * cell.x - at.x;

    // Weather: large faint patches, streaks that run down from the roof, dust near the ground
    bool isPlain = floors < 0.5 || vUv.y < 0.; // under the floors, on a slope
    float below = !isPlain ? (floors + 0.3125 - vUv.y) * cell.y : 9.;
    // Stains of paint and dust have the warmth of the wall: in the thermal picture, with its hard curve, they were clouds
    float isPainted = 1. - isThermalPicture;
    float isKhanYunis = step(4.5, mod(vShades.z, 8.)) * step(mod(vShades.z, 8.), 5.5);
    float patches = isPainted > 0. ? smoothNoise(at / vec2(3.1, 2.3) + wallSeed) - 0.5 : 0.;
    float age = vLook.z;
    float fine = 1. - smoothstep(0.35, 0.9, pixel);
    float grain = fine * isPainted > 0. ? (smoothNoise(at / vec2(0.9, 0.6) + wallSeed) - 0.5) * fine : 0.;
    float streaks = 0.;

    if (vLook.w > 0. && below < 9. && fine * isPainted > 0.) { // on some of the walls, a few on each, of different width and length
        float where = at.x / vLook.w + wallSeed * 3.;
        streaks = smoothstep(0.70, 0.95, smoothNoise(vec2(where, 0.5))) * exp(-max(below, 0.) / mix(0.4, 3.5, quickHash(vec2(floor(where + 0.5), 53.)))) * fine;
    }

    vec3 weather = vec3(1. + ((patches * 0.10 + grain * 0.09) * (1. - 0.7 * isKhanYunis) - streaks * 0.16) * age);
    weather *= mix(vec3(1), vec3(0.80, 0.75, 0.68), exp(-max(at.y, 0.) / 0.9) * (isPlain ? 0. : 0.75));

    wallHeat = 0.5 + patches * 0.045 + (smoothstep(0., 11., at.y) - 0.6) * 0.02; // patches, and more sun higher up

    // Inward corners are darker
    vec2 inward = step(1.5, corners) * exp(-max(vec2(at.x, toEnd), 0.) / 0.7);
    weather *= 1. - 0.22 * max(inward.x, inward.y);

    // The top of the wall turns into the rim of the roof (getRoofRim)
    float rim = getRim(below, footprint.y, RIM_WALL) * RIM_COLOR;
    weather = mix(weather, vec3(RIM_LIGHT), rim);

    if (isPlain) {
        return wall * weather;
    }

    float detail = 1. - smoothstep(1.2, 3.0, pixel); // far away the details melt into an even wall
    vec2 p = vec2(fract(vUv.x), fract(vUv.y)) * cell;
    float level = floor(vUv.y);
    float isBody = step(vUv.y, floors);
    float column = clamp(floor(vUv.x), 0., cells - 1.);

    // Bare concrete frame filled with blocks, or plaster with only a thin line at every floor
    float isFront = min(front, 1.);
    float isBare = min(bare, 1.);
    if (detail <= 0. && hasWindows) { // the same as at the end, without the work
        return wall * 0.90 * weather;
    }

    float city = mod(vShades.z, 8.);
    uint kind = 0u;

    { // the lines between the columns move
        float mine = getWidth(column);
        float before = column > 0.5 ? getWidth(column - 1.) : mine;
        float after = column < cells - 1.5 ? getWidth(column + 1.) : mine;
        float from = getShift(before, mine);
        float to = getShift(mine, after);
        float x = vUv.x - column;
        float side = step(1. + to, x) - step(x, from); // it belongs to the next column, or to the one before (never over the ends: there both are 0)
        if (side != 0.) {
            column += side;
            x -= side;
            float next = column + side < -0.5 || column + side > cells - 0.5 ? -1. : getWidth(column + side);
            if (side > 0.) {
                from = to;
                to = next < 0. ? 0. : getShift(after, next);
            } else {
                to = from;
                from = next < 0. ? 0. : getShift(next, before);
            }
        }
        p.x = (x - from) * cell.x;
        cell.x *= 1. + to - from;
        kind = getColumn(column);
    }
    bvec2 isTurn = bvec2(turned.x > 0.5 && column < 0.5, turned.y > 0.5 && column > cells - 1.5); // beside a corner that a balcony goes round: the same on both sides of the corner
    wallSeed = any(isTurn) ? seed + 5. - column : wallSeed; // so column + wallSeed, the chance there, is the same on both walls
    if (city > 0.5 && city != 4.) { // neighbours do not have the same plaster: white, ochre, pink, grey, or as it was
        vec3 paint = mod(floor(vLook.y / vec3(1., 128., 16384.)), 128.) * 0.01; // from extruded.vert
        wall = (city == 3. ? wall : mix(vec3(dot(wall, vec3(0.3, 0.59, 0.11))), wall, 0.4)) * paint;
        wall *= min(1., WALL_LIMIT / max(dot(wall, vec3(0.3, 0.59, 0.11)), 0.01));
    }

    #if HAS_TEL_AVIV == 1
    if (city == 4.) {
        wall = mix(vec3(dot(wall, vec3(0.3, 0.59, 0.11))), wall, 0.35) * vec3(vLook.xy, vShades.y);
        wall *= min(1., WALL_LIMIT / max(dot(wall, vec3(0.3, 0.59, 0.11)), 0.01));
        plainWall = wall * weather;
        return getTelAvivWall(wall, weather, at, p, cell, column, kind, size, pixel, detail, seed, wallSeed, cells, floors, front, isTurn, glass, dark);
    }
    #endif

    float area = city > 4.5 ? 1. : city; // Khan Yunis: not yet its own
    bool isStone = mod(floor(vShades.z / 8.), 2.) > 0.5;
    int top = int(vPlan.w >> 3 & 7u); // the top floor or two: 0 = as the others, 1 = lower windows, 2 = arches, 3 = open, 4 = closed with glass
    top = floors > (area == 2. ? 1.5 : 2.5) && level > floors - 1.5 - float(vPlan.w >> 6 & 1u) && isBody > 0.5 ? top : 0;
    float isAdded = mod(floor(vShades.z / 128.), 2.) * step(floors - 1.5, level); // the top floor was added and not plastered
    float hasCloth = mod(floor(vShades.z / 256.), 2.);
    isBare = max(isBare, isAdded);
    float edge = min(p.y, cell.y - p.y);
    float slab = clamp((0.13 - edge) / size.y + 0.5, 0., 1.) * min(1., 0.26 / size.y);
    float isFrame = step(1.5, max(bare, isAdded * 2.)); // the posts are seen too
    float post = isFrame * clamp((0.16 - min(p.x, cell.x - p.x)) / size.x + 0.5, 0., 1.) * min(1., 0.32 / size.x);
    float grey = dot(wall, vec3(0.3, 0.59, 0.11));
    vec3 block = city == 1. ? mix(grey * vec3(1.03, 0.99, 0.92), wall, 0.35) * vShades.y * 0.90 : mix(vec3(grey), wall, 0.65) * vShades.y;

    if (isBare > 0.5) { // no two panels of blocks are alike
        block *= 1. + (0.15 * quickHash(vec2(column + wallSeed, level + 41.)) - 0.09) * isPainted;
    }

    vec3 color = mix(wall, block * (1. + (area == 1. ? 0.08 : 0.13) * max(slab, post * isBody)), isBare * detail);
    plainWall = mix(wall, block, isBare * detail) * weather;

    if (isStone && isAdded < 0.5) { // stone: warmer, and from near its rows are not even
        float row = floor(at.y / 0.30);
        float stones = quickHash(vec2(floor(at.x / 0.6 + row * 0.5), row + wallSeed)) - 0.5;
        color *= (area == 2. ? vec3(0.95, 0.89, 0.78) : vec3(1.0, 0.975, 0.925)) * (1. + stones * (area == 2. ? 0.12 : 0.09) * (1. - smoothstep(0.10, 0.40, pixel)));
    }

    // Lines at the slabs, strips between the columns, a belt over the ground floor and under the top one, the edge of the roof
    float slabShade = getAccent(10);
    float broad = slabShade == 0. ? 0.09 : 0.19;
    float line = clamp((broad - abs(cell.y - p.y - broad)) / size.y + 0.5, 0., 1.) * min(1., 2. * broad / size.y);
    vec3 accent = 1. + (slabShade == 0. ? vec3(-vShades.x) : vec3(slabShade)) * line * isBody;
    if ((vPlan.w >> 13 & 4095u) > 0u) {
        float belt = 0.;
        if ((vPlan.w >> 19 & 7u) > 0u && floors > 2.5) {
            belt = clamp((0.22 - min(abs(at.y - cell.y), abs(at.y - (floors - 1.) * cell.y))) / size.y + 0.5, 0., 1.) * min(1., 0.44 / size.y);
            accent += getAccent(19) * belt;
        }
        if (isBody < 0.5) {
            accent += getAccent(22);
        } else if ((vPlan.w >> 13 & 7u) > 0u) {
            accent += getAccent(13) * (1. - belt) * clamp((0.35 - min(p.x, cell.x - p.x)) / size.x + 0.5, 0., 1.) * min(1., 0.70 / size.x);
        }
        if (area == 2. && slabShade < 0. && vShades.w > 1.00) { // the dark lines are terracotta in half of the villages' houses
            accent = 1. + (accent - 1.) * vec3(0.45, 1.15, 1.45);
        }
    }
    color *= mix(vec3(1), accent, (1. - isBare) * detail);

    color = mix(color, wall, rim);

    if (!hasWindows) {
        return color * weather;
    }

    #if HAS_OTHER_WINDOWS == 1
    // The opening of this place: a column has the same one on all its floors. Only the ground floor and the top may have another, as a whole row
    int what = int(kind & 7u);
    float scale = clamp(cell.y / 3.1, 1., 1.4); // our floors are taller than the real ones: the windows rise and grow with them, a little less in width
    vec3 opening_ = vec3(float(kind >> 5 & 31u) * 0.15, 0.6 + float(kind >> 10 & 15u) * 0.15, float(kind >> 14)); // width, height, how high it starts
    opening_ = vec3(opening_.xy * vec2(scale, 0.4 + 0.6 * scale), scale * (opening_.z < 0.5 ? 0. : opening_.z < 1.5 ? 0.4 : opening_.z < 2.5 ? 0.95 : 1.3));
    float state = quickHash(vec2(column + wallSeed, level + 3.));
    bool isGround = level < 0.5 && floors > 1.5;
    bool isPorch = area == 2.;
    int ground = isGround ? int(vPlan.w & 7u) : 0; // 1 = shops, 2 = arches, 3 = open on columns, 4 = plain, 5 = glass
    ground = ground > 0 && ground < 3 && isFront < 0.5 ? 4 : ground; // shops and arches only to the street
    float isArch = top == 2 || ground == 2 ? 1. : 0.;
    float isDoor = level < 0.5 && isFront > 0.5 && (ground < 1 || ground > 3) && abs(column - floor(quickHash(vec2(wallSeed, 83.)) * cells)) < 0.5 && cells > 1.5 ? 1. : 0.;

    if (ground == 2) {
        what = 1;
        opening_ = area == 2. && (kind & 7u) != 3u ? opening_ + vec3(0.2, 0.45, 0.) : vec3(min(3.4, cell.x - (area == 2. ? 0.4 : 0.7)), cell.y - 1.1, 0.3); // arches as wide as their columns; in South Lebanon only under the balconies, beside them small arched windows
    } else if (ground == 5) {
        what = 2;
        opening_ = vec3(9., cell.y - 1.0, 0.3);
    } else if (isGround && what == 5 && (ground == 0 || ground == 4)) {
        what = 1;
        opening_ = vec3(1.0, vec2(0.9, 1.3) * scale);
    } else if (level < 0.5 && (what == 3 || what == 4) && !(isPorch && mod(floor(vShades.z / 32768.), 2.) > 0.5)) { // no balcony on the ground
        what = 1;
        opening_ = vec3(1.8, vec2(1.3, 0.9) * scale);
    }
    if (top == 1) {
        opening_.y *= 0.68;
    } else if (top == 2 && what != 3) { // the arch rises over the line of the windows
        what = 1;
        opening_ = vec3(opening_.x + 0.35, opening_.y + 0.55, min(opening_.z, 0.9 * scale));
    } else if (top > 2) {
        what = top;
        opening_.x = 9.;
    }
    what = isBody < 0.5 || ground == 1 || ground == 3 ? 0 : isDoor > 0.5 ? 1 : what;

    if ((vPlan.w >> 30 & 1u) > 0u && isBody > 0.5 && (vPlan.w >> 31 > 0u ? (kind & 7u) == 5u : (kind & 7u) == 4u || (kind & 31u) == 17u)) { // a strip from bottom to top in another colour: the stairs, or the wide windows and the glazed corners
        float tone = fract(seed * 0.381966);
        vec3 panel = floors < 3.5 ? mix(vec3(0.62, 0.40, 0.34), vec3(0.74, 0.62, 0.50), step(0.5, tone)) : vPlan.w >> 31 > 0u ? mix(vec3(0.66, 0.50, 0.42), vec3(0.62, 0.62, 0.64), step(0.5, tone)) : tone < 0.5 ? vec3(0.52, 0.74, 0.78) : tone < 0.9 ? vec3(0.40, 0.45, 0.54) : vec3(0.44, 0.62, 0.66);
        color = mix(color, wall * panel, detail * clamp((min(p.x, cell.x - p.x) - 0.12) / size.x + 0.5, 0., 1.));
    }

    float middle = cell.x * 0.5;
    float isGlass = what == 1 || what == 2 || what == 5 ? 1. : 0.;

    if (isGlass > 0.) {
        float height = opening_.y;
        float sill = opening_.z;
        float halfWidth = min(opening_.x * 0.5, cell.x * 0.5 - 0.25);
        float py = p.y;
        if (isDoor > 0.5) {
            halfWidth = min(0.65, halfWidth);
            height = min(2.35, cell.y - 0.4);
            sill = 0.;
        } else if (what == 5) { // the windows of the stairs are between the floors
            py = height > 2. ? p.y : fract(vUv.y + 0.5) * cell.y;
            isGlass = height > 2. || vUv.y < floors - 0.5 ? 1. : 0.;
            height = height > 2. ? cell.y : height;
            sill = height > cell.y - 0.1 ? 0. : sill;
        }
        float top_ = min(sill + height, cell.y - (what == 5 ? 0. : 0.30));
        height = top_ - sill;
        vec2 sides = what == 2 ? vec2(isTurn.x ? 0.25 : column < 0.5 ? 0.9 : -1., isTurn.y ? cell.x - 0.25 : column > cells - 1.5 ? cell.x - 0.9 : cell.x + 1.) : middle + vec2(-halfWidth, halfWidth);

        if (p.x > sides.x - 0.35 - size.x && p.x < sides.y + 0.35 + size.x && py < top_ + 0.3 + size.y) { // the plain wall beside it needs none of this
        vec2 q = vec2(p.x, py);
        float opening = box(q, vec2(sides.x, sill), vec2(sides.y, top_), size) * detail * isGlass;
        if (isArch > 0.5) {
            float x = min(1., abs(p.x - middle) / halfWidth);
            opening *= clamp((top_ - min(halfWidth, height) * (ground == 2 ? 0.85 : 0.6) * (1. - sqrt(1. - x * x)) - py) / size.y + 0.5, 0., 1.);
        }
        // A light roller shutter: open, partly down, or closed. In the first column never closed: a wall in the shade with all its shutters down looks blank
        float closed = area == 1. ? fract(state * 5.) < 0.35 ? state : 0. : state; // in Gaza few are down
        float down = isDoor > 0.5 || what == 5 || what == 2 || isArch > 0.5 || closed < 0.64 ? 0. : closed < 0.82 ? 0.3 : closed < 0.94 || column < 0.5 ? 0.5 : 1.;
        float shutter = down > 0. ? min(opening, box(q, vec2(sides.x, top_ - height * down), vec2(sides.y, top_), size) * detail) : 0.;
        glass = (opening - shutter) * mix(0.5, 0.85, fract(state * 7.));
        dark = max(glass * HEAT_WINDOW * mix(0.45, 1.1, fract(state * 13.)), shutter * HEAT_SHUTTER); // no two windows are alike: curtains, open ones
        color = mix(color, wall * mix(0.62, 0.68, step(0.5, fract(p.y / 0.32))) * (vLook.x > 1.68 ? vec3(0.78, 0.64, 0.52) : vLook.x < 1.36 ? vec3(0.66, 0.78, 0.70) : vec3(1)) * (1. - 0.24 * isBare), shutter);
        color = mix(color, wall * mix(0.13, 0.27, smoothstep(0.05, 0.6, top_ - py)), min(1., glass / 0.8)); // the top is in the shade of the lintel
        float pane = what == 2 ? 1.4 : halfWidth * 2.; // the frames between the panes
        float bar = what == 2 ? abs(fract(at.x / pane) - 0.5) * pane : halfWidth > 0.85 ? abs(p.x - middle) : 9.;
        color = mix(color, wall * 0.75, opening * clamp((0.04 - bar) / size.x + 0.5, 0., 1.) * min(1., 0.08 / size.x) * 0.8);

        if (isDoor < 0.5 && opening < 0.98) { // around it
            float outside = isGlass * detail;
            float across = max(sides.x - p.x, p.x - sides.y); // metres from the opening, below 0 = inside
            float under = sill - py;
            uint frame = isBare > 0.5 && state > 0.45 ? 0u : vPlan.w >> 7 & 3u; // in walls of blocks most windows are bare holes
            if (frame > 0u && isArch < 0.5) {
                float rim = clamp(((frame > 1u ? 0.28 : 0.16) - max(across, max(under, py - top_))) / size.y + 0.5, 0., 1.);
                color *= 1. + (frame > 1u ? -0.25 : 0.20) * max(0., rim * outside - opening) * min(1., 0.32 / size.y + 0.5);
            }
            float reach = area == 3. ? 0.3 : 0.; // in Beirut the panel is wider than its window
            if (under > 0. && across < reach + 0.1 + size.x) { // a light sill, the panel under it
                float wide = clamp(0.5 - (across - reach) / size.x, 0., 1.) * outside;
                if ((vPlan.w >> 9 & 1u) > 0u) {
                    color *= 1. + 0.14 * wide * clamp((0.18 - under) / size.y + 0.5, 0., 1.);
                }
                if ((vPlan.w >> 16 & 7u) > 0u && (vPlan.w >> 30 & 1u) < 1u) {
                    color *= 1. + getAccent(16) * wide * (1. - isBare) * clamp((under - 0.12) / size.y + 0.5, 0., 1.) * clamp((p.y - 0.12) / size.y + 0.5, 0., 1.);
                }
            }
        }
        // A narrow streak from a corner of the sill, under one window in three
        float dirt = quickHash(vec2(column + 17. + wallSeed, level));
        if (dirt < 0.33 && fine > 0.) {
            float drip = box(vec2(p.x - (dirt < 0.15 ? sides.x : sides.y), p.y), vec2(-0.12, sill - 0.5 - dirt * 5.), vec2(0.12, sill - 0.1), max(size, vec2(0.16)));
            color *= 1. - isGlass * drip * fine * 0.08;
        }
        }
    }

    // Balconies: a deep shade over a parapet, and the shade of the slab on the wall under it
    if (what == 3 || what == 4) {
        float half_ = min(opening_.x * 0.5, cell.x * 0.5 - (top == 3 ? 0.14 : opening_.x > 4.4 ? 0.06 : 0.18)); // the widest: one long balcony, only thin walls between the flats
        vec2 sides = vec2(isTurn.x ? -0.3 : middle - half_, isTurn.y ? cell.x + 0.3 : middle + half_); // round a corner it has no wall there
        bool isOut = (vPlan.w >> 27 & 1u) > 0u; // it stands out of the wall, else it is a recess

        if (any(isTurn) || abs(p.x - middle) < half_ + 0.3 + max(size.x, 0.25)) {
        float isOpen = isPorch && level < 0.5 ? 1. : 0.; // a porch on the ground has no parapet
        bool isLong = opening_.x > 4.4 && what == 3; // one long balcony, its back wall is seen
        float rise = isPorch ? 0.95 : (isLong ? 1.25 : 1.1) * scale; // how high the parapet stands
        float ceiling = what == 4 && top != 4 ? min(cell.y - 0.30, rise + opening_.y) : cell.y - 0.30;
        float recess = box(p, vec2(sides.x, isOpen > 0.5 ? 0. : rise), vec2(sides.y, ceiling), size);

        if (isPorch) { // thin columns, and arches in some of the houses
            float bay = 2. * half_ / ((vPlan.w >> 28 & 1u) > 0u ? max(1., floor(half_ / 1.3 + 0.5)) : 1.);
            float x = (fract((p.x - sides.x) / bay) - 0.5) * bay;
            recess *= 1. - clamp((abs(x) - bay * 0.5 + 0.13) / size.x + 0.5, 0., 1.) * min(1., 0.26 / size.x) * step(sides.x, p.x) * step(p.x, sides.y);

            if ((vPlan.w >> 28 & 1u) > 0u) {
                float across = min(1., abs(x) / (bay * 0.5));
                recess *= clamp((ceiling - bay * 0.42 * (1. - sqrt(1. - across * across)) - p.y) / size.y + 0.5, 0., 1.);
            }
        }

        float deep = recess * detail;
        if (isOut && level < floors - 1.5) { // the balcony over it throws a soft shade on the wall, so its parapet stands out
            color *= 1. - 0.34 * detail * smoothstep(cell.y - 0.85, cell.y - 0.10, p.y) * clamp((min(p.x - sides.x, sides.y - p.x) + 0.12) / max(size.x, 0.25) + 0.5, 0., 1.);
        }
        vec3 shade = wall * mix(isPorch ? 0.24 : isLong ? 0.32 : 0.28, isPorch ? 0.52 : isLong ? 0.68 : 0.60, (1. - smoothstep(ceiling - 1.1, ceiling, p.y)) * (0.7 + 0.3 * state)); // the back wall, darker under the slab; in Lebanon they are lighter
        float warm = HEAT_BALCONY;

        if (what == 4) { // closed: panes in light frames, behind some of them a curtain
            float pane = 2. * half_ / max(2., floor(half_ / (area == 3. ? 0.75 : 0.42) + 0.5));
            float along = (p.x - sides.x) / pane;
            float bar = min((0.5 - abs(fract(along) - 0.5)) * pane, abs(p.y - ceiling + 0.55)); // and one across, over the panes that open
            float mine = quickHash(vec2(floor(along) + wallSeed, column * 9. + level));
            shade = wall * mix(0.24, mine > 0.7 ? 0.62 : 0.40, mine) * (1. + 0.5 * state * smoothstep(rise, ceiling, p.y)); // glass that shows some sky
            if (area == 3.) { // Beirut: pale curtains, one cloth in the whole column, drawn wholly on a third of the floors
                float cloth = quickHash(vec2(column + wallSeed, 3.));
                float drawn = 2. * half_ * (state < 0.3 ? 0.3 : state < 0.65 ? 0.55 : 1.);
                float from = isTurn.x || !isTurn.y && cloth < 0.5 ? p.x - sides.x : sides.y - p.x; // round a corner: from the corner
                shade = mix(shade * 1.25, grey * mix(vec3(0.76, 0.74, 0.70), vec3(0.58, 0.61, 0.63), cloth) * (0.72 + 0.28 * smoothstep(0., 0.8, ceiling - p.y)), clamp((drawn - from) / size.x + 0.5, 0., 1.));
            }
            shade = mix(shade, wall * (area == 3. ? 0.92 : 1.15), clamp((0.05 - bar) / size.x + 0.5, 0., 1.) * min(1., 0.10 / size.x));
            warm = HEAT_WINDOW * 0.5;
        } else {
            float doorHalf = min(half_ * 0.45, 0.8);
            shade *= 1. - 0.45 * box(vec2(p.x - middle - (state - 0.5) * half_ * 0.8, p.y), vec2(-doorHalf, 0.), vec2(doorHalf, 2.2 * scale), size); // and its door

            if (hasCloth > 0.5) { // curtains and awnings on some of the balconies
                float pick = fract(state * 23.);
                float cloth = step(0.50, pick) * step(ceiling - (pick > 0.90 ? 3. : pick > 0.75 ? 1.6 : 0.7), p.y) * (pick > 0.65 && pick < 0.90 ? step(p.x, middle + half_ * 0.2) : 1.);
                float hue = quickHash(vec2(column + wallSeed, 7. + level * step(0.8, pick)));
                vec3 dye = area < 1.5 ? (hue < 0.4 ? vec3(0.52, 0.56, 0.60) : hue < 0.7 ? vec3(0.85, 0.83, 0.78) : vec3(0.66, 0.57, 0.46))
                    : hue < 0.40 ? vec3(0.70, 0.69, 0.67) : hue < 0.70 ? vec3(0.78, 0.71, 0.60) : hue < 0.86 ? vec3(0.54, 0.60, 0.53) : vec3(0.66, 0.49, 0.38);
                shade = mix(shade, dye * grey, cloth);
                deep *= 1. - cloth * 0.12;
            }
        }

        color = mix(color, shade, deep * 0.95);
        uint rail = vPlan.w >> 25 & 3u; // 0 = the wall itself, 1 = lighter, 2 = metal, half of it is air, 3 = glass
        float ledge = isOut ? opening_.x > 4.4 ? 0.06 : 0.12 : 0.; // balconies that fill their columns make one long line
        float parapet = (1. - isOpen) * box(p, vec2(sides.x - ledge, 0.), vec2(sides.y + ledge, rise), size) * detail;
        float cap = clamp((p.y - rise + 0.15) / size.y + 0.5, 0., 1.) * min(1., 0.15 / size.y);
        // a wall of blocks beside a plastered front: the balcony they share is plastered on both sides
        bool isShared = isBare > 0.5 && any(isTurn) && max(isAdded, mod(floor(vShades.z / 512.), 2.)) < 0.5;
        color = mix(color, mix(wall, block, isShared ? 0. : isBare) * (rail < 1u ? 1.0 + 0.10 * cap : rail < 2u ? 1.15 + 0.10 * cap : rail < 3u ? 0.64 + 0.36 * cap : 0.70 + 0.35 * cap), parapet * (rail < 1u && !isOut && !isShared ? cap : 1.));
        float foot = clamp((0.17 - p.y) / size.y + 0.5, 0., 1.) * min(1., 0.17 / size.y);
        color *= 1. + parapet * foot * (rail > 1u ? 0.45 : 0.); // the edge of the slab is light
        dark = max(dark, deep * warm);
        }
    } else if (isGround && ground != 1 && ground != 3 && (kind & 7u) > 2u && (kind & 7u) < 5u && (vPlan.w >> 27 & 1u) > 0u) { // under the lowest balcony
        color *= 1. - 0.44 * detail * smoothstep(cell.y - 1.1, cell.y - 0.1, p.y) * box(p, vec2(0.18, 0.), vec2(cell.x - 0.18, cell.y), max(size, vec2(0.25)));
    }

    if (ground == 1) { // shops: wide openings with metal shutters
        float wide = min(1.9, cell.x * 0.5 - 0.3);
        float shop = box(p, vec2(middle - wide, -1.), vec2(middle + wide, cell.y - 0.7), size) * detail;
        color = mix(color, wall * mix(0.24, 0.62, step(0.72, state) * (0.6 + 0.4 * state)), shop);
        dark = max(dark, shop * HEAT_SHOP);
    } else if (ground == 3) { // the house stands on columns
        float open = clamp((min(p.x, cell.x - p.x) - 0.25) / size.x + 0.5, 0., 1.) * clamp((cell.y - 0.45 - p.y) / size.y + 0.5, 0., 1.) * detail;
        color = mix(color, wall * mix(0.20, 0.42, smoothstep(2.4, 0., p.y)), open);
        dark = max(dark, open * HEAT_BALCONY);
    }
    #endif

    return mix(color, wall * 0.90, 1. - detail) * weather;
}

// From here into the roof, in meters east and south, so that every side is at least so far. vUv = meters to the two nearest sides
vec2 getWayInside(float far) {
    vec4 place = vec4(dFdx(vPhotoUV1), dFdy(vPhotoUV1)); // how the place in the photo changes between two dots of the picture
    float area = place.x * place.w - place.y * place.z;

    if (abs(area) < 1e-14 || photoTransform1.z <= 0.) {
        return vec2(0);
    }

    vec2 change0 = vec2(dFdx(vUv.x), dFdy(vUv.x));
    vec2 change1 = vec2(dFdx(vUv.y), dFdy(vUv.y));
    vec2 inside0 = vec2(place.w * change0.x - place.y * change0.y, place.x * change0.y - place.z * change0.x) / area;
    vec2 inside1 = vec2(place.w * change1.x - place.y * change1.y, place.x * change1.y - place.z * change1.x) / area;
    vec2 away = vec2(0);

    away += inside0 / max(length(inside0), 1e-6) * clamp(far - vUv.x, 0., far);
    away += inside1 / max(length(inside1), 1e-6) * clamp(far - vUv.y, 0., far);
    return away;
}

// The corners of a building are not sharp as a knife: near an outward corner, and at the top of the wall, the wall turns
// a little toward the other side. It fades out where it is thinner than a pixel, so far walls get no outline
vec3 getFacadeNormal() {
    vec3 normal = normalize(vNormal);
    vec3 up = normalize(modelViewMatrix[1].xyz);
    vec3 along = cross(up, normal);
    float cells = mod(vWall.x, 64.);
    float corners = floor(vWall.x / 512.);
    vec2 metres = max(fwidth(vUv), vec2(0.0001)) * vWall.zw;
    float width = max(metres.x, CORNER_WIDTH);
    vec2 ends = vec2(vUv.x, cells - vUv.x) * vWall.z;
    vec2 bend = mod(vec2(corners, floor(corners / 4.)), 2.) * (1. - smoothstep(vec2(0), vec2(width), ends));
    float rim = vWall.y > 0.5 ? getRim((vWall.y + 0.3125 - vUv.y) * vWall.w, metres.y, RIM_WALL) : 0.;

    if (bend.x + bend.y > 0.) {
        bend *= 0.5 + 0.7 * smoothNoise(vec2(vUv.y * 2.5, float(vTextureIdAndSeed >> 8))); // worn, not a straight line
        normal += along * ALONG_SIGN * (bend.y - bend.x) * CORNER_BEND * min(1., CORNER_WIDTH / metres.x);
    }
    return normalize(normal + up * rim * RIM_BEND);
}

// The rim of a flat roof: over a narrow strip the photo turns into the plaster of the wall. Only the color: a leaning
// normal would draw a hot line around the roof in the thermal picture. vUv = meters to the two nearest sides
vec3 getRoofRim(vec3 color) {
    vec2 metres = max(fwidth(vUv), vec2(0.0001));
    float rim = max(getRim(vUv.x, metres.x, RIM_ROOF), getRim(vUv.y, metres.y, RIM_ROOF));

    if (rim <= 0.) {
        return color;
    }

    // Weaker on a dark roof, and not even along the side, so that it does not frame the roof
    float strength = mix(0.4, 1., smoothstep(0.08, 0.40, dot(color, vec3(0.3, 0.59, 0.11)))) * (0.65 + 0.5 * smoothNoise(vUv.yx * 0.5));
    return mix(color, getPlaster(float(vTextureIdAndSeed >> 8)) * RIM_LIGHT, rim * min(1., RIM_COLOR * strength));
}

// A line of this width at every step, as strong as the part of the pixel it fills
float getLines(float place, float step, float width, float pixel) {
    float distance = abs(fract(place / step + 0.5) - 0.5) * step;
    float size = max(pixel, 0.001);
    return clamp((width * 0.5 - distance) / size + 0.5, 0., 1.) * min(1., width / size);
}

// Plastic over a row of tunnels. The photo has the plants and the patches of the cover, and also the shade of the day it was taken:
// a part of it is replaced by its own color without the details, and the shape is lit by our sun
vec3 getGreenhouseColor() { // where there is no photo
    return vWall.x > 1.5 ? vec3(0.78, 0.79, 0.77) : vWall.x > 0.5 ? vec3(0.30, 0.33, 0.30) : vec3(0.44, 0.53, 0.52);
}

#if HAS_GREENHOUSES == 1
// photo = here, around = the usual color some meters around
void drawGreenhouse(vec3 photo, vec3 around) {
    float cover = vWall.x; // 0 = clear plastic, 1 = netting, 2 = white
    bool isWall = vWall.y > 0.5;
    vec2 pixel = fwidth(vUv);
    vec3 milk = cover > 1.5 ? vec3(0.86, 0.87, 0.86) : cover > 0.5 ? vec3(0.42, 0.45, 0.42) : vec3(0.72, 0.78, 0.77);
    float curve = 0.; // 0 = the ridge or a wall, 1 = a valley
    vec3 color;

    if (isWall) {
        float up = vUv.y - 0.5;
        color = mix(around, milk, 0.35);
        color *= 1. - 0.22 * getLines(vUv.x, 2.5, 0.10, pixel.x); // posts
        color *= 1. - 0.18 * getLines(up - 2.45, 100., 0.12, pixel.y); // the pipe under the tunnels
        color = mix(color, vec3(0.42, 0.36, 0.28), 0.45 * (1. - smoothstep(0.15, 0.75, up))); // sand and dust
        color *= 0.94 + 0.12 * smoothNoise(vUv * vec2(0.8, 1.6) + vShades.w * 50.);
    } else {
        curve = abs(vUv.x - 1.);
        color = mix(around, photo, GREENHOUSE_PHOTO);
        color = mix(color, milk, GREENHOUSE_MILK);
        color += 0.045 * getLines(vUv.y, 2.5, 0.10, pixel.y); // the hoops, seen through the plastic
        // Sheets of plastic, each a little older or newer than the next
        float sheet = floor(vUv.y / 10.);
        color *= (cover > 1.5 ? 0.97 : 0.90) + 0.06 * quickHash(vec2(sheet, vShades.w * 400.));
        // A gutter between two tunnels: metres of a tunnel of about 7.5 m
        float gutter = 1. - clamp((1. - curve) * 3.7 / max(0.22, pixel.x * 3.7), 0., 1.);
        color *= 1. - 0.45 * gutter * min(1., 0.22 / max(pixel.x * 3.7, 0.001));
    }

    outColor = vec4(color, 1);
    outNormal = packNormal(normalize(vNormal));
    outRoughnessMetalnessF0 = vec3(isWall ? 0.6 : cover > 0.5 && cover < 1.5 ? 0.9 : GREENHOUSE_ROUGHNESS, 0, cover > 0.5 && cover < 1.5 ? 0.01 : 0.04);
    outGlow = vec3(0);

    #if DRONE_MODE == 1
        // For the thermal picture: a random number per building, how far from the ridge, and the usual brightness
        outRoughnessMetalnessF0.y = encodeThermalClass(THERMAL_GREENHOUSE);
        outGlow = vec3(hash(vec2(float(vTextureIdAndSeed >> 8), 3.)), isWall ? 0.5 : curve, dot(around, vec3(0.3, 0.59, 0.11)));
    #endif
}
#endif

// Roofs of Tel Aviv, only by day. The photo has a yellow tint there, the same amount in dark and in light, and toneDownPhoto presses
// its light roofs into one grey: the tint is taken out and the steps between dark and light are opened again, with a soft top so
// that no roof burns out, and shade gets no darker than in step with the rest. The same rule at every dot, so nothing is drawn, and plants stay green
#if HAS_TEL_AVIV == 1
vec3 getTelAvivRoof(vec3 photo) {
    const vec3 weights = vec3(0.3, 0.59, 0.11);
    vec3 color = max(photo + vec3(-0.010, -0.007, 0.014) * smoothstep(0.1, 0.45, dot(photo, weights)), 0.);
    float light = dot(color, weights);
    float gain = pow(max(light, 0.36) / 0.50, 1.3);
    return color * gain * pow(1. + pow(light * gain / 0.66, 8.), -0.125);
}
#endif

void main() {
    outMotion = getMotionVector(vClipPos, vClipPosPrev);
    outObjectId = vObjectId;

    #if HAS_GREENHOUSES == 1
    bool isGreenhouse = vTextureId > 239;
    #else
    const bool isGreenhouse = false;
    #endif
    vec3 roofPhoto = vec3(0);
    vec3 roofAround = vec3(0);
    #if DRONE_MODE == 1 && USE_PHOTO_ROOFS == 1
    if (vTextureId < 12) {
    #else
    {
    #endif
    vec3 mask = getMaskValue(vTextureId);
    float noiseTextureWidth = vec2(textureSize(tNoise, 0)).r;

    vec2 windowUV = vec2(
        floor((vUv.x + (floor(vUv.y) * 3.)) * 0.25),
        vUv.y
    ) / noiseTextureWidth;
    float windowNoise = texture(tNoise, windowUV).r;
    float glowFactor = 1.;
    float threshold = 1. - windowLightThreshold * 0.5;

    if (windowNoise <= threshold) {
        glowFactor = 0.;
    } else {
        glowFactor = fract(windowNoise * 10.) * 0.6 + 0.4;
    }

    outColor = getColorValue(vTextureId, mask.b, vColor);
    //outColor = vec4(fract(vUv), 0, 1);
    outGlow = getGlowColor(vTextureId) * WINDOW_GLOW_COLOR * glowFactor;
    outNormal = packNormal(getNormalValue(vTextureId));
    outRoughnessMetalnessF0 = vec3(mask.r, mask.g, 0.03);
    }
    #if USE_PHOTO_ROOFS == 1
        // A greenhouse reads the photo here too: a second place that reads it made every frame 4 % slower, also without greenhouses
        if (vIsRoof > 0.5 || isGreenhouse) {
            outColor = vec4(sampleAerialPhoto(isGreenhouse ? getGreenhouseColor() : outColor.rgb), 1);
            roofPhoto = outColor.rgb;
            if (isGreenhouse || isThermalPicture > 0.5) {
                // The usual brightness of THIS roof: near a side the look around moves inside, away from the street and the shade beside
                bool isFlatRoof = !isGreenhouse && vIsRoof < 1.5 && vWall.x > 0.5;
                roofAround = sampleAerialPhotoAround(isGreenhouse ? 7. : ROOF_AROUND, isFlatRoof ? getWayInside(ROOF_AROUND * 0.5 + 0.5) : vec2(0), roofPhoto);
            }
            #if HAS_GREENHOUSES == 1
            if (isGreenhouse) {
                drawGreenhouse(roofPhoto, roofAround);
                return;
            }
            #endif
            #if HAS_TEL_AVIV == 1
            if (isThermalPicture < 0.5 && vIsRoof > 0.5 && vIsRoof < 1.5) {
                outColor.rgb = getTelAvivRoof(outColor.rgb);
            }
            #endif
            if (vWall.x > 0.5) {
                outColor.rgb = getRoofRim(outColor.rgb);
            }
            outNormal = packNormal(normalize(vNormal));
            outRoughnessMetalnessF0 = vec3(0.95, 0, 0.005);
        }
    #endif

    float facadeDark = -1.;

    #if USE_PHOTO_ROOFS == 1
        if (vTextureId == 15 || vTextureId == 16 || (DRONE_MODE == 1 && vTextureId > 11)) {
            float glass;
            float dark;
            outColor = vec4(getFacadeColor(vTextureId != 15 && vTextureId != 13 && vTextureId != 17 && vTextureId != 19, glass, dark), 1);
            if (isThermalPicture > 0.5 && plainWall.g > 0.) {
                outColor.rgb = mix(plainWall, outColor.rgb, THERMAL_PARTS); // glass and shutters are nearly as warm as the wall around them
            }
            facadeDark = dark;
            outGlow *= glass;
            outNormal = packNormal(getFacadeNormal());
            outRoughnessMetalnessF0 = vec3(mix(0.95, 0.4, glass), 0, 0.02);
        }
    #endif

    #if DRONE_MODE == 1
        float thermalClass = vIsRoof > 1.5 ? THERMAL_RUBBLE : vIsRoof > 0.5 ? THERMAL_ROOF : THERMAL_WALL;

        if (vTextureId == 5) {
            thermalClass = THERMAL_METAL;
        }

        if (vIsRoof < 0.5 && facadeDark < 0. && outRoughnessMetalnessF0.x < 0.7) {
            thermalClass = THERMAL_GLASS;
        }

        outRoughnessMetalnessF0.y = encodeThermalClass(thermalClass);
        outGlow = vec3(hash(vec2(float(vTextureIdAndSeed >> 8), 3.)), max(facadeDark, 0.), wallHeat); // for the thermal picture: a random number per building, how much of a window is here, and how warm this part of the wall is

        #if USE_PHOTO_ROOFS == 1
            if (isThermalPicture < 0.5) {
                outGlow = vec3(0);
            } else if (vIsRoof > 1.5) {
                vec3 surroundings = getThermalKind(roofAround);
                outGlow = vec3(0.5, surroundings.x, surroundings.z); // the same as the ground around the pile
            } else if (vIsRoof > 0.5) {
                outGlow.gb = getThermalKind(roofAround).yz;
            }
        #endif
    #endif
}