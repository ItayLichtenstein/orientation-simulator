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
flat in int vTextureId;
flat in float vIsRoof;
in vec2 vPhotoUV0;
in vec2 vPhotoUV1;
in vec2 vPhotoUV2;
flat in uint vObjectId;
flat in vec4 vWall;
flat in vec4 vLook;
flat in vec4 vShades;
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

#if HAS_TEL_AVIV == 1
// Tel Aviv. part, as in facades.ts: 1 old centre and north, 2 housing of the 1950-70s, 3 newer, 4 tower of homes, 5 tower of offices, 6 old Jaffa, 7 industry, 8 small plain house
// Is there a balcony in this column? On all floors the same
#endif

// Columns of a row are not equally wide. A wide wall is divided into flats of two to four columns, one the mirror of the next: the outer column (living room, balcony) is wider, the one at the stairs narrower.
// x = the first column of the flat, y = its columns, z = 1 or -1, the mirrored one. chance = a random number of the wall
vec3 getFlat(float column, float cells, float flats, float chance) {
    float number = floor((column + 0.5) * flats / cells);
    float start = ceil(number * cells / flats - 0.5);
    return vec3(start, ceil((number + 1.) * cells / flats - 0.5) - start, 1. - 2. * (flats < 1.5 ? step(chance, 0.5) : mod(number, 2.)));
}

// How far a line between two columns is moved, in columns. The lines between two flats stay
float getShift(float line, vec3 home, float chance) {
    float inside = home.z > 0. ? line - home.x : home.x + home.y - line;
    return inside < 0.5 || inside > home.y - 0.5 ? 0. : home.z * (0.04 + 0.34 * fract(chance * (7.3 + 5.7 * inside)));
}

#if HAS_TEL_AVIV == 1
float getTelAvivBay(float part, float column, float cells, float look, float start) { // start = a column of the wall
    if (column < -0.5 || column > cells - 0.5) {
        return 0.;
    }

    if (part < 1.5) {
        return cells > 1.5 && cells < 2.5 ? step(abs(column - step(0.5, look)), 0.5) : look < 0.42 || cells < 1.5 ? 1. - step(3.5, cells) * step(1.5, mod(column + floor(look * 50.), 3.)) : look < 0.80 ? step(abs(column - start - 0.5), 0.6) : mod(column + floor(look * 50.), 2.);
    }
    if (part < 2.5) { // in the middle of every stairwell
        float place = mod(column + 0.5, 4.) - 2.;
        return cells < 1.5 ? 1. : cells < 2.5 ? step(abs(column - step(0.5, look)), 0.5) : cells < 3.5 ? step(abs(column - 1.), 0.5) : cells < 5.5 ? step(abs(column - (cells - 1.) * 0.5), 1.1) : step(abs(place), 1.);
    }
    if (part < 3.5) {
        return cells < 1.5 ? 1. : cells < 2.5 ? step(abs(column - start), 0.5) : step(0.5, mod(column - start + 60., 3.));
    }
    if (part < 4.5) {
        return cells < 2.5 ? 1. : step(0.5, mod(column + floor(look * 3.), 3.));
    }
    return step(abs(column - start), 0.5);
}

#endif

// COUNTED in photos, rows as wallRows in extruded.vert: width of a window in metres, a narrow one and a wide one
const vec2 wallWindowsGaza = vec2(1.52, 3.00); // BIG
const vec2 wallWindowsGazaSide = vec2(1.20, 1.86); // BIG
const vec2 wallWindowsKhanYunis = vec2(1.10, 1.58); // BIG
const vec2 wallWindowsKhanYunisSide = vec2(1.10, 1.50); // BIG

#if HAS_TEL_AVIV == 1
vec3 getTelAvivWall(vec3 wall, vec3 weather, vec2 at, vec2 p, vec2 cell, float column, vec2 size, float pixel, float detail, float seed, float wallSeed, float cells, float floors, float front, out float glass, out float dark) {
    float part = mod(floor(vShades.z / 512.), 16.);
    float filled = floor(vShades.z / 8192.); // how many columns have an opening, as in traits.frag
    float level = floor(vUv.y);
    float isBody = step(vUv.y, floors);
    float isFront = min(front, 1.);
    float hasBalconies = mod(floor(front / 2.), 2.);
    float fine = 1. - smoothstep(0.35, 0.9, pixel);
    float design = seed;

    float look = quickHash(vec2(design, 131.));
    float state = quickHash(vec2(column + wallSeed, level + 3.));
    float share = quickHash(vec2(wallSeed, 73.)) * 0.60 + 0.20;
    share = filled < 1.5 ? mix(0.3, 0.7, share) : share;
    float isGround = step(level, 0.5) * step(1.5, floors);
    float isOpenGround = isGround * step(2.5, floors) * step(quickHash(vec2(design, 133.)), part < 1.5 ? 0.45 : part < 2.5 ? 0.60 : part < 4.5 ? 0.5 : 0.);
    float isShop = isGround * (1. - isOpenGround) * step(3.5, front);
    vec3 light = mix(vec3(0.75, 0.75, 0.735), wall, 0.25); // shutters, slats, frames
    vec3 color = wall;
    glass = 0.;
    dark = 0.;

    if (part == 5.) { // all glass: faint lines at the floors and between the panes
        float panes = max(1., floor(cell.x / 1.5 + 0.5));
        float pane = quickHash(vec2(floor(vUv.x * panes) + wallSeed, level));
        float across = (0.5 - abs(fract(vUv.x * panes) - 0.5)) * cell.x / panes;
        vec3 sky = mix(vec3(0.17, 0.24, 0.32), vec3(0.34, 0.43, 0.51), clamp(vUv.y / max(floors, 1.), 0., 1.) * 0.6 + 0.25 * look);
        color = sky * (0.88 + 0.24 * pane * fine + 0.10 * (1. - fine));
        color = mix(color, wall * 0.62, (clamp((0.35 - p.y) / size.y + 0.5, 0., 1.) * min(1., 0.35 / size.y) * 0.55 + clamp((0.05 - across) / size.x + 0.5, 0., 1.) * min(1., 0.10 / size.x) * 0.5) * isBody);
        color = mix(color, wall * 0.75, 1. - isBody);
        dark = isBody * 0.30 * detail * (0.7 + 0.6 * pane);
        glass = isBody * 0.5 * detail;
        return mix(wall * 0.55, color, max(detail, 0.8)) * weather;
    }

    // Faint line of the floor's slab; old stone; ribs of metal walls
    float slab = clamp((0.12 - p.y) / size.y + 0.5, 0., 1.) * min(1., 0.24 / size.y);
    color *= 1. - slab * isBody * detail * (part == 2. ? 0.10 : 0.05);

    if (part == 6.) {
        float row = floor(at.y / 0.32);
        color *= 1. + (quickHash(vec2(floor(at.x / 0.6 + row * 0.5), row + wallSeed)) - 0.5) * 0.16 * (1. - smoothstep(0.10, 0.45, pixel));
    }

    // Balconies: a band over the whole width of its columns. Open = a deep shade over a parapet, closed = white slats or panes over it
    float start = floor(quickHash(vec2(wallSeed, 71.)) * max(1., cells - 1.));
    float isBayColumn = hasBalconies > 0.5 ? getTelAvivBay(part, column, cells, look, start) : 0.;
    float isBay = isBayColumn * isBody * (1. - isGround * step(1.5, floors)) * step(2.2, vWall.z);
    float ceiling = cell.y - 0.22;
    float shadeBelow = 0.;

    if (isBayColumn > 0.5) {
        float before = getTelAvivBay(part, column - 1., cells, look, start);
        float after = getTelAvivBay(part, column + 1., cells, look, start);
        float inset = part == 1. || part == 4. ? 0.25 : 0.55;
        vec2 sides = vec2(before > 0.5 ? -1. : inset, cell.x + (after > 0.5 ? 1. : -inset));
        float flat_ = floor((column + floor(look * 2.)) / 2.); // two columns belong to one flat
        float mine = quickHash(vec2(flat_ * 7. + wallSeed + 3., level + 19.));
        float isClosed = step(mine, part == 1. ? 0.60 : part == 2. ? 0.50 : part == 8. ? 0.25 : part == 6. ? 0. : 0.10);
        float kind = quickHash(vec2(flat_ * 5. + wallSeed, level + 37.));
        float isGlassRail = step(quickHash(vec2(design, 103.)), part == 3. ? 0.55 : part == 4. ? 0.60 : 0.);
        float inside = box(p, vec2(sides.x, 0.90), vec2(sides.y, ceiling), size) * isBay * detail;
        float parapet = box(p, vec2(sides.x - 0.08, 0.), vec2(sides.y + 0.08, 0.95), size) * isBay * detail;

        // Open: the back wall with a wide door, darker under the slab
        vec3 open = wall * mix(0.24, 0.50, smoothstep(0.1, 1.3, ceiling - p.y)) * (0.85 + 0.3 * state);
        float door = cell.x * (0.35 + 0.3 * state);
        open = mix(open, wall * (kind > 0.6 ? 0.62 : 0.15), box(p, vec2(door - 0.95, 0.), vec2(door + 0.95, 2.2), size) * 0.8);
        float split = step(0.5, fract((column + floor(look * 2.)) * 0.5)) * clamp((0.12 - abs(cell.x - p.x)) / size.x + 0.5, 0., 1.) * after; // a wall between two flats
        open = mix(open, wall * 0.66, split);

        // Closed: panels of white slats, or panes in light frames, some of them open
        float panel = floor(at.x / 1.15);
        float along = fract(at.x / 1.15) * 1.15;
        float slide = quickHash(vec2(panel + wallSeed, level + 5.));
        float frame = clamp((0.045 - min(along, 1.15 - along)) / size.x + 0.5, 0., 1.) * min(1., 0.09 / size.x);
        vec3 slats = light * (0.93 + 0.05 * slide) * (1. - 0.16 * step(0.5, fract(p.y / 0.16)) * (1. - smoothstep(0.03, 0.12, pixel))) * (1. - 0.25 * frame);
        vec3 panes = mix(mix(vec3(0.27, 0.31, 0.34), vec3(0.46, 0.50, 0.52), slide), light, max(frame, 0.12));
        float isPane = step(0.70, kind);
        vec3 shut = mix(slats, panes, isPane);
        float isAjar = step(0.86, slide);
        shut = mix(shut, wall * 0.24, isAjar);
        shut *= 1. - 0.30 * clamp((p.y - ceiling + 0.22) / size.y + 0.5, 0., 1.) * min(1., 0.22 / size.y); // the slab's shade

        color = mix(color, mix(open, shut, isClosed), inside);
        dark = max(dark, inside * mix(HEAT_BALCONY, mix(HEAT_SHUTTER, HEAT_WINDOW * 0.5, max(isPane, isAjar)), isClosed));

        float cap = clamp((p.y - 0.83) / size.y + 0.5, 0., 1.) * min(1., 0.12 / size.y);
        float foot = clamp((0.20 - p.y) / size.y + 0.5, 0., 1.) * min(1., 0.20 / size.y);
        float tone = quickHash(vec2(design, 141.)); // in some houses the parapets have another color
        vec3 rail = wall * (tone < 0.76 ? vec3(1.05) : tone < 0.91 ? vec3(0.88, 0.865, 0.85) : vec3(0.95, 0.87, 0.78));
        rail *= 1. + 0.06 * cap - 0.12 * foot;
        rail = mix(rail, mix(vec3(0.36, 0.43, 0.47), wall * 1.05, max(foot, cap * 0.6)), isGlassRail);
        color = mix(color, rail, parapet);
        dark = mix(dark, 0., parapet);

        // The balcony's shade on what is under it
        shadeBelow = step(level + 1.5, floors) * (1. - isBay) * smoothstep(cell.y - 0.9, cell.y - 0.1, p.y) * box(p, vec2(sides.x, 0.), vec2(sides.y, cell.y), max(size, vec2(0.25)));
    }

    if (isOpenGround > 0.5) { // the house stands on columns: a dark open floor, the stairs in the middle of it
        float bays = max(1., floor(cell.x / 3.6 + 0.5));
        float across = abs(fract(p.x / cell.x * bays) - 0.5) * cell.x / bays;
        float post = clamp((across - cell.x / bays * 0.5 + 0.25) / size.x + 0.5, 0., 1.) * min(1., 0.50 / size.x);
        float core = step(quickHash(vec2(column + 5., wallSeed + 9.)), 0.30);
        vec3 hall = vec3(0.71, 0.66, 0.59) * mix(mix(0.24, 0.50, smoothstep(2.0, 0., p.y)), 0.66, core * box(p, vec2(0.5, 0.), vec2(cell.x - 0.5, 9.), size)); // the ground under it still gets light
        float under = clamp((cell.y - 0.38 - p.y) / size.y + 0.5, 0., 1.);
        color = mix(color, mix(hall, wall * 0.94, post), under * detail);
        dark = under * (1. - post) * detail * HEAT_BALCONY;
        return mix(color, wall * 0.90, 1. - detail) * weather;
    }

    if (isShop > 0.5) { // a shop: panes, a shutter, or an awning over it
        float room = cell.x * 0.5 - 0.35;
        float shop = box(p, vec2(cell.x * 0.5 - room, 0.), vec2(cell.x * 0.5 + room, cell.y - 0.75), size) * detail;
        color = mix(color, state < 0.62 ? vec3(0.17, 0.18, 0.19) : light * 0.72, shop);
        float awning = step(state, 0.4) * box(p, vec2(cell.x * 0.5 - room, cell.y - 1.25), vec2(cell.x * 0.5 + room, cell.y - 0.6), size) * detail;
        color = mix(color, state < 0.12 ? vec3(0.62, 0.40, 0.26) : state < 0.22 ? vec3(0.30, 0.42, 0.38) : light, awning);
        dark = max(dark, shop * (1. - awning) * HEAT_SHOP);
    } else if (isBay < 0.5 && isBody > 0.5 && floor((column + 1.) * filled / cells + share) > floor(column * filled / cells + share)) {
        // Windows, one in a column. In some of them shutters are down
        float room = max(0.47, cell.x * 0.5 - 0.45);
        float isGate = step(6.5, part) * step(part, 7.5) * isGround * step(quickHash(vec2(column, wallSeed + 13.)), 0.35);
        float isDoor = isGround * isFront * (1. - isGate) * step(abs(column - floor(quickHash(vec2(wallSeed, 83.)) * cells)), 0.5) * step(1.5, cells);
        vec2 window = vec2(mix(1.50, 1.90, quickHash(vec2(design, 29.))), mix(1.35, 1.55, quickHash(vec2(design, 31.))));
        float isWide = step(quickHash(vec2(column, (part == 2. ? design : wallSeed) + 5.)), part == 6. ? 0. : 0.35);
        window.x *= 1. + 0.45 * isWide - 0.28 * (1. - isWide) * step(quickHash(vec2(column + 31., wallSeed)), 0.35); // a wide one, the usual, a narrow one

        if (part == 6.) window = vec2(0.95, 1.75);
        if (part == 7.) window = vec2(look < 0.5 ? 9. : 2.6, 1.25);

        float halfWidth = min(window.x * 0.5, room);
        float top = max(min(2.40, cell.y - 0.35), cell.y - 0.65); // under the ceiling, or the tall floors leave a blank strip under the roof
        float height = min(window.y, top - 0.5);

        if (isDoor > 0.5) {
            halfWidth = min(0.75, room);
            height = top = min(top, 2.40);
        }
        if (isGate > 0.5) {
            halfWidth = min(1.9, room);
            top = cell.y - 0.3;
            height = top;
        }

        float spare = max(0., room - halfWidth);
        float middle = cell.x * 0.5 + (part == 2. || part == 7. ? 0. : clamp((quickHash(vec2(column, wallSeed)) - 0.5) * 1.6, -spare, spare));
        vec2 q = vec2(p.x - middle, p.y);

        if (p.y < top + size.y && abs(q.x) < max(halfWidth + 0.45, 0.95) + max(size.x, 0.16)) { // the plain wall around it needs none of this
        float opening = box(q, vec2(-halfWidth, top - height), vec2(halfWidth, top), size) * detail;

        if (part == 6. && look < 0.45) { // arches
            float x = min(1., abs(q.x) / halfWidth);
            opening *= clamp((top - halfWidth * (1. - sqrt(1. - x * x)) - p.y) / size.y + 0.5, 0., 1.);
        }

        float down = isDoor > 0.5 ? 0. : isGate > 0.5 ? step(0.3, state) : part == 7. ? 0. : state < 0.55 ? 0. : state < 0.75 ? 0.45 : 1.;
        down = floor(column * filled / cells + share) < 0.5 && isGate < 0.5 ? min(down, 0.45) : down; // the first window of a row never closed: a wall in the shade with all its shutters down looks blank
        float shutter = min(opening, box(q, vec2(-halfWidth, top - height * down), vec2(halfWidth, top), size) * detail) * step(0.01, down);
        vec3 cover = mix(light, wall, 0.6) * mix(0.90, 0.80, fract(state * 9.)); // darker than the wall, or the windows are not seen

        if (part == 6.) {
            cover = wall * (look < 0.3 ? vec3(0.42, 0.62, 0.78) : look < 0.6 ? vec3(0.62, 0.48, 0.36) : vec3(0.50, 0.66, 0.54));
            float leaves = (box(q, vec2(-halfWidth - 0.45, top - height), vec2(-halfWidth, top), size) + box(q, vec2(halfWidth, top - height), vec2(halfWidth + 0.45, top), size)) * detail * (1. - isDoor) * step(down, 0.9);
            color = mix(color, cover, leaves);
        }

        cover *= 0.93 - 0.14 * step(0.5, fract(p.y / 0.20)) * (1. - smoothstep(0.05, 0.16, pixel));
        float reveal = 1. - box(q, vec2(-halfWidth + 0.09, top - height), vec2(halfWidth - 0.09, top - 0.22), size); // the wall's shade on it, above and at the sides
        cover *= 0.96 - 0.50 * reveal;
        glass = max(0., opening - shutter) * mix(0.6, 0.85, fract(state * 7.));
        dark = max(dark, max(glass * HEAT_WINDOW * mix(0.45, 1.1, fract(state * 13.)), shutter * HEAT_SHUTTER));
        color = mix(color, cover, shutter);
        color = mix(color, wall * mix(0.17, 0.33, smoothstep(0.05, 0.6, top - p.y)), glass / max(0.85, 0.001));
        float bars = part == 7. ? clamp((0.05 - abs(fract(q.x / 1.3) - 0.5) * 1.3) / size.x + 0.5, 0., 1.) * min(1., 0.10 / size.x) : clamp((0.035 - abs(q.x)) / size.x + 0.5, 0., 1.) * min(1., 0.07 / size.x);
        color = mix(color, light, opening * bars * 0.7 * (1. - isDoor)); // the frame between the two panes
        float edge = box(q, vec2(-halfWidth - 0.10, top - height - 0.13), vec2(halfWidth + 0.10, top - height), size) * detail * (1. - isDoor) * (1. - isGate);
        color *= 1. + 0.09 * edge;

        // A dirty streak under one sill in three
        float dirt = quickHash(vec2(column + 17. + wallSeed, level));
        color *= 1. - 0.10 * fine * step(dirt, 0.33) * (1. - isDoor) * (1. - isGate) * box(vec2(q.x + (dirt < 0.16 ? halfWidth : -halfWidth), p.y), vec2(-0.13, 0.), vec2(0.13, top - height - 0.13), max(size, vec2(0.16)));

        // An air conditioner under one window in three
        float cooler = quickHash(vec2(column + 21. + wallSeed, level + 7.));
        float hangs = step(cooler, 0.34) * step(part, 3.5) * (1. - isGround) * fine;
        float side = cooler < 0.17 ? -0.45 : 0.45;
        color = mix(color, wall * 0.62, hangs * box(q, vec2(side - 0.36, 0.02), vec2(side + 0.44, 0.60), size));
        color = mix(color, vec3(0.74), hangs * box(q, vec2(side - 0.42, 0.10), vec2(side + 0.38, 0.66), size));
        }
    }

    color *= 1. - shadeBelow * detail * 0.38;
    return mix(color, wall * 0.90, 1. - detail) * weather;
}

#endif

// Walls of plaster or bare concrete. Everything is in meters, and as soft as one pixel or FACADE_SOFTNESS
// dark = windows and the inside of balconies, for the thermal picture
vec3 getFacadeColor(bool hasWindows, out float glass, out float dark) {
    float seed = float(vObjectId % 4096u);
    vec3 wall = getPlaster(seed);
    glass = 0.;
    dark = 0.;

    float facts = floor(vWall.x / 64.);
    float cells = mod(vWall.x, 64.);
    float floors = vWall.y;
    float wallSeed = seed + mod(facts, 8.) * 37.;
    vec2 corners = vec2(mod(floor(facts / 8.), 4.), mod(floor(facts / 32.), 4.));
    float bare = mod(floor(facts / 128.), 4.);
    float front = floor(facts / 512.);
    vec2 cell = vWall.zw;
    vec2 footprint = max(fwidth(vUv), vec2(0.0001)) * cell; // meters in a pixel
    vec2 size = max(footprint, vec2(FACADE_SOFTNESS));
    float pixel = max(footprint.x, footprint.y);
    vec2 at = vUv * cell;
    float toEnd = cells * cell.x - at.x;

    // Weather: large faint patches, streaks that run down from the roof, dust near the ground
    float below = floors > 0. ? (floors + 0.3125 - vUv.y) * cell.y : 9.;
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
    weather *= mix(vec3(1), vec3(0.80, 0.75, 0.68), exp(-max(at.y, 0.) / 0.9) * 0.75 * step(0.5, floors));

    wallHeat = 0.5 + patches * 0.045 + (smoothstep(0., 11., at.y) - 0.6) * 0.02; // patches, and more sun higher up

    // Inward corners are darker
    vec2 inward = step(1.5, corners) * exp(-max(vec2(at.x, toEnd), 0.) / 0.7);
    weather *= 1. - 0.22 * max(inward.x, inward.y);

    // The top of the wall turns into the rim of the roof (getRoofRim)
    float rim = getRim(below, footprint.y, RIM_WALL) * RIM_COLOR;
    weather = mix(weather, vec3(RIM_LIGHT), rim);

    if (floors < 0.5) {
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
    float flats = city == 2. || city == 3. ? max(1., floor(cells / 3.3 + 0.5)) : 0.; // Beirut and South Lebanon. Gaza has its own two flats, below

    vec3 home = vec3(0., cells, 1.);

    if (cells > 1.5 && (flats > 0.5 || city == 4. && mod(floor(vShades.z / 512.), 16.) < 3.5)) { // the lines between the columns move
        float chance = quickHash(vec2(wallSeed, 75.));
        home = flats > 0.5 ? getFlat(column, cells, flats, chance) : vec3(floor(column * 0.5) * 2., min(2., cells - floor(column * 0.5) * 2.), step(0.5, chance) * 2. - 1.); // Tel Aviv: two and two
        float from = getShift(column, home, chance);
        float to = getShift(column + 1., home, chance);
        float x = vUv.x - column;
        float side = step(1. + to, x) - step(x, from); // it belongs to the next column, or to the one before
        if (side != 0. && column + side > -0.5 && column + side < cells - 0.5) {
            column += side;
            x -= side;
            from = side > 0. ? to : getShift(column, home, chance);
            to = getShift(column + 1., home, chance);
        }
        p.x = (x - from) * cell.x;
        cell.x *= 1. + to - from;
    }

    if (city > 0.5 && city != 4.) { // neighbours do not have the same plaster: white, ochre, pink, grey, or as it was
        float paint = fract(seed * 0.618034);
        wall *= paint < 0.24 ? vec3(1.13, 1.15, 1.17) : paint < 0.42 ? vec3(1.05, 0.97, 0.86) : paint < 0.53 ? vec3(1.04, 0.94, 0.89) : paint < 0.70 ? vec3(0.86, 0.89, 0.92) : vec3(1);
        wall *= min(1., WALL_LIMIT / max(dot(wall, vec3(0.3, 0.59, 0.11)), 0.01));
    }

    #if HAS_TEL_AVIV == 1
    if (city == 4.) {
        wall = mix(wall, mix(vec3(dot(wall, vec3(0.3, 0.59, 0.11))), wall, 0.65) * vShades.y, isBare * detail); // the unplastered walls of the approved version, in their shade
        plainWall = wall * weather;
        return getTelAvivWall(wall, weather, at, p, cell, column, size, pixel, detail, seed, wallSeed, cells, floors, front, glass, dark);
    }
    #endif

    float area = city > 4.5 ? 1. : city; // Khan Yunis: not yet its own
    vec4 traits = mod(floor(vShades.z / vec4(8., 16., 32., 64.)), 2.); // stone, a band at every floor, arches, balconies all along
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
        block *= 1. + (0.10 * quickHash(vec2(column + wallSeed, level + 41.)) - 0.05) * isPainted;
    }

    vec3 color = mix(wall, block * (1. + 0.13 * max(slab, post * isBody)), isBare * detail);
    plainWall = mix(wall, block, isBare * detail) * weather;

    if (traits.x > 0.5 && isAdded < 0.5) { // stone: warmer, and from near its rows are not even
        float row = floor(at.y / 0.30);
        float stones = quickHash(vec2(floor(at.x / 0.6 + row * 0.5), row + wallSeed)) - 0.5;
        color *= vec3(1.0, 0.975, 0.925) * (1. + stones * 0.09 * (1. - smoothstep(0.10, 0.40, pixel)));
    }

    float broad = mix(0.09, 0.19, traits.y);
    float line = clamp((broad - abs(cell.y - p.y - broad)) / size.y + 0.5, 0., 1.) * min(1., 2. * broad / size.y);
    vec3 band = area == 2. && vShades.w > 1.00 ? vec3(0.09, 0.24, 0.33) : vec3(vShades.w > 1.06 || area == 2. ? 0.20 : -0.10); // terracotta in half of the villages' houses
    color *= 1. - line * isBody * (1. - isBare) * mix(vec3(vShades.x), band, traits.y) * detail;

    color = mix(color, wall, rim);

    if (!hasWindows) {
        return color * weather;
    }

    #if HAS_OTHER_WINDOWS == 1
    // Every cell has a window or a balcony on every floor. Every building has its own windows; a column is the same on all its floors
    float inHome = home.z > 0. ? column - home.x : home.y - 1. - column + home.x; // the column in its flat, from the outside in
    float kind = quickHash(vec2(inHome, wallSeed + 5.));
    float hasBalconies = mod(floor(front / 2.), 2.);
    float isShop = step(3.5, front) * step(level, 0.5) * step(1.5, floors);
    float state = quickHash(vec2(column + wallSeed, level + 3.));
    float bayColumn = mod(floor(vShades.z / 512.), 64.);
    float isBand = traits.w * hasBalconies * isFront; // balconies all along the front, in half of the wide fronts one column of windows beside them
    float isLong = isBand * (1. - step(2.5, cells) * step(0.5, fract(vShades.y * 100.)) * step(abs(column - bayColumn), 0.5));
    float isPorch = step(1.5, area) * step(area, 2.5);
    float isLow = mod(floor(vShades.z / 32768.), 2.); // in the villages some have one on the ground floor too
    // Gaza and Khan Yunis: a wide front is two flats, one the mirror of the other, with the stairs between them
    bool isGaza = area == 1.;
    bool isCounted = city > 0.5; // not Tel Aviv, it has its own walls
    float how = isCounted ? mod(floor(vShades.z / 131072.), 4.) : 0.; // 0 = evenly, 1 = not, 2 = in pairs, 3 = a side without any
    float hasOpenings = 1. - step(2.5, how);
    float flat_ = isGaza && isFront > 0.5 && cells > 3.5 ? sign(cells * 0.5 - 0.5 - column) : 0.; // 1 = the left flat, -1 = the right one, 0 = not two flats
    float twin = flat_ < 0. ? cells - 1. - column : column; // the column in the flat, from the outside in
    float bayTwin = flat_ != 0. ? min(bayColumn, cells - 1. - bayColumn) : bayColumn;
    float isBayColumn = flats > 1.5 ? step(abs(inHome - mod(bayColumn, 2.)), 0.5) : step(abs(twin - bayTwin), 0.5);
    float isStairs = isGaza ? floor(vShades.z / 524288.) * step(abs(column - mod(bayColumn + 1., cells)), 0.5) : 0.; // the column of the stairs
    float isBay = hasOpenings * (1. - isStairs) * max(isLong, (1. - isBand) * hasBalconies * max(isBayColumn, isGaza ? 0. : step(0.70, kind)));
    float isBalcony = isBay * step(0.5 - isLow, level) * isBody * (1. - isShop) * max(isLong, step(area > 1.5 ? 0.08 : 0.16, state)) * step(2.4, vWall.z); // some were closed and have a window
    float isWindow = (1. - step(0.5, city) * step(3.5, cells) * step(fract(state * 37.), 0.05)) * (1. - isBalcony) * (1. - isShop) * isBody * hasOpenings; // a few were closed with blocks

    // The openings of a column stand above each other, with plain wall between the columns
    float room = max(0.47, cell.x * 0.5 - 0.5); // half of the widest opening, so that none touches a corner
    float wide = min(1.7, room);
    float spare = max(0., cell.x * 0.5 - 0.4 - wide);
    float middle;
    float isLarge = 0.;
    float wideHere; // of the window of this column
    if (isCounted) { // where the openings of a row stand
        if (isGaza) {
            vec2 sizes = (city > 4.5 ? isFront > 0.5 ? wallWindowsKhanYunis : wallWindowsKhanYunisSide : isFront > 0.5 ? wallWindowsGaza : wallWindowsGazaSide);
            float pick = quickHash(vec2(twin + 5., wallSeed + 61.)); // a column is alike on all its floors
            wideHere = mix(sizes.x, sizes.y, pick * pick);
        } else { // a small one, the usual, or the wide one of a living room
            float pick = cells < 1.5 && cell.x > 5.5 ? 1. : quickHash(vec2(inHome + 5., wallSeed + 61.));
            wideHere = (pick < 0.18 ? 1.15 : pick < 0.68 ? 1.45 : 2.0) * vLook.x / 1.55;
        }
        float free = max(0., cell.x * 0.5 - 0.4 - min(wideHere * 0.55, room));
        float aside; // the first that fits: of several only one is worked out
        if (flats > 1.5) { // plain wall at the stairs, between two flats
            aside = home.z * free * (inHome > home.y - 1.5 ? -0.9 : quickHash(vec2(inHome + 11., wallSeed)) * 1.5 - 0.6);
        } else if (flat_ != 0. && how > 0.5) { // the plain strip in the middle of the wall, and the same gaps on both sides of it
            float inner = floor(cells * 0.5) - 1.;
            aside = flat_ * free * (twin > inner - 0.5 ? -0.75 : quickHash(vec2(twin + 11., wallSeed)) * 1.4 - 0.5);
        } else if (how > 1.5) { // two and two, close to each other, and plain wall between the pairs. One that is left over stands alone
            float start = step(0.5, quickHash(vec2(wallSeed, 71.))) * step(2.5, cells);
            float place = column + start;
            float isLeft = 1. - mod(place, 2.);
            float isAlone = max(step(column, 0.5) * start, isLeft * step(cells - 1.5, column));
            aside = (1. - isAlone) * (isLeft * 2. - 1.) * free * 0.85;
        } else if (how > 0.5) {
            aside = (quickHash(vec2(column + 11., wallSeed)) * 1.5 - 0.75 + (quickHash(vec2(wallSeed, 73.)) - 0.5) * 0.8) * free;
        } else { // even
            aside = (quickHash(vec2(column, wallSeed)) - 0.5) * 0.24 * cell.x;
        }
        middle = cell.x * 0.5 + (1. - isShop) * clamp(aside, -free, free);
    } else {
        isLarge = max(step(kind, 0.25), max(step(cells, 1.5) * step(5.5, cell.x), step(6.2, cell.x)));
        middle = cell.x * 0.5 + clamp((quickHash(vec2(column, wallSeed)) - 0.5) * 0.5, -spare, spare);
        wideHere = vLook.x * 1.12 * mix(1., 1.55, isLarge);
    }

    if (isWindow > 0.) {
        vec2 window = vLook.xy * (city > 0.5 ? vec2(1.12, 1.10) : vec2(1)) * mix(vec2(1), vec2(1.55, 1.12), isLarge);
        window *= 0.92 + 0.16 * quickHash(vec2(level + 13., column + wallSeed)); // not all floors alike
        if (isCounted) {
            window = vec2(isStairs > 0.5 ? 1.1 : wideHere, window.y * (isGaza || wideHere > 1.25 ? 1. : 0.85)) * vec2(0.96 + 0.08 * quickHash(vec2(level + 13., column + wallSeed)), 1.);
        }
        float halfWidth = min(window.x * 0.5, room);
        float top = min(2.45, cell.y - 0.35);
        if (city > 0.5) { // under the ceiling: in a tall floor a window at 2.45 leaves a blank strip, and of many walls only the top is seen
            top = max(top, cell.y - 0.70) - 0.40 * step(0.62, quickHash(vec2(column + 3., wallSeed + 27.))) - 0.12 * quickHash(vec2(column + 9., level + wallSeed));
        }
        float height = min(window.y, top - 0.55);
        if (isStairs > 0.5) { // between two floors
            top = cell.y * 0.5 - 0.15;
            height = min(1.2, top - 0.2);
        }
        // The entrance: a door in one column of the ground floor
        float isDoor = step(level, 0.5) * isFront * step(1.5, cells) * step(abs(column - floor(quickHash(vec2(wallSeed, 83.)) * cells)), 0.5);
        if (isDoor > 0.5) {
            halfWidth = min(0.65, room);
            height = top = min(top, 2.45);
        }
        float sill = top - height;
        vec2 q = vec2(p.x - middle, p.y);
        if (abs(q.x) < halfWidth + 0.35 + size.x) { // the plain wall beside it needs none of this
        float opening = box(q, vec2(-halfWidth, sill), vec2(halfWidth, top), size) * detail * isWindow;
        // A light roller shutter: open, partly down, or closed
        float down = isDoor > 0.5 || state < 0.50 ? 0. : state < 0.68 ? 0.3 : state < 0.84 ? 0.6 : 1.;
        down = city > 0.5 && abs(column - bayColumn) < 0.5 ? min(down, 0.3) : down; // in one column never closed: a wall in the shade with all its shutters down looks blank
        float shutter = down > 0. ? min(opening, box(q, vec2(-halfWidth, top - height * down), vec2(halfWidth, top), size) * detail * isWindow) : 0.;
        glass = (opening - shutter) * mix(0.6, 0.85, fract(state * 7.));
        dark = max(glass * HEAT_WINDOW * mix(0.45, 1.1, fract(state * 13.)), shutter * HEAT_SHUTTER); // no two windows are alike: curtains, open ones
        color = mix(color, wall * mix(0.72, 0.77, step(0.5, fract(p.y / 0.32))) * (vLook.x > 1.68 ? vec3(0.78, 0.64, 0.52) : vLook.x < 1.36 ? vec3(0.66, 0.78, 0.70) : vec3(1)) * (1. - 0.24 * step(0.5, city) * isBare), shutter);
        color = mix(color, wall * mix(0.13, 0.27, smoothstep(0.05, 0.6, top - p.y)), isCounted ? min(1., glass / 0.8) : glass); // the top is in the shade of the lintel
        float ledge = box(q, vec2(-halfWidth - 0.1, sill - 0.16), vec2(halfWidth + 0.1, sill), size);
        color *= 1. + isWindow * ledge * detail * 0.10;
        if (isCounted && isDoor < 0.5 && fract(vLook.x * 37.) < 0.6) { // a light frame around the windows, in some of the houses
            color *= 1. + 0.20 * max(0., box(q, vec2(-halfWidth - 0.14, sill - 0.14), vec2(halfWidth + 0.14, top + 0.14), size) * detail * isWindow - opening);
        }
        // A narrow streak from a corner of the sill, under one window in three
        float dirt = quickHash(vec2(column + 17. + wallSeed, level));
        float drip = box(vec2(q.x + (dirt < 0.15 ? halfWidth : -halfWidth), p.y), vec2(-0.12, sill - 0.5 - dirt * 5.), vec2(0.12, sill - 0.1), max(size, vec2(0.16)));
        color *= 1. - isWindow * drip * fine * step(dirt, 0.33) * 0.08;
        }
    }

    // Balconies: a deep shade over a light parapet, and the shade of the slab on the wall under it
    if (isBay > 0.) {
        float half_ = isLong > 0.5 ? cell.x * 0.5 - 0.16 : min(area > 2.5 ? 3.0 : area > 1.5 ? 2.3 : isGaza ? 2.1 : 1.8, isPorch > 0.5 ? max(min(room, 1.1), cell.x * 0.5 - 0.7) : max(room, cell.x * 0.5 - 0.4));
        float center = isLong > 0.5 ? cell.x * 0.5 : cell.x * 0.5 + clamp(middle - cell.x * 0.5, half_ + 0.35 - cell.x * 0.5, cell.x * 0.5 - half_ - 0.35);
        vec2 sides = center + vec2(-half_, half_);

        if (abs(p.x - center) < half_ + 0.3 + max(size.x, 0.25)) {
        float isOpen = isPorch * step(level, 0.5); // a porch on the ground has no parapet
        float ceiling = cell.y - 0.30;
        float recess = box(p, vec2(sides.x, isOpen > 0.5 ? 0. : 0.95), vec2(sides.y, ceiling), size);

        if (isPorch > 0.5) { // thin columns, and arches in some of the houses
            float bay = 2. * half_ / max(1., floor(half_ / 1.3 + 0.5));
            float x = (fract((p.x - sides.x) / bay) - 0.5) * bay;
            recess *= 1. - clamp((abs(x) - bay * 0.5 + 0.13) / size.x + 0.5, 0., 1.) * min(1., 0.26 / size.x) * step(sides.x, p.x) * step(p.x, sides.y);

            if (traits.z > 0.5) {
                float across = min(1., abs(x) / (bay * 0.5));
                recess *= clamp((ceiling - bay * 0.42 * (1. - sqrt(1. - across * across)) - p.y) / size.y + 0.5, 0., 1.);
            }
        }

        float deep = isBalcony * recess * detail;
        vec3 shade = wall * mix(area > 1.5 ? 0.28 : 0.17, area > 1.5 ? 0.64 : 0.50, (1. - smoothstep(ceiling - 1.1, ceiling, p.y)) * (0.7 + 0.3 * state)); // the back wall, darker under the slab; in Lebanon they are lighter
        float doorHalf = isCounted ? min(half_ * 0.55, 1.2) : 0.55; // wide panes
        shade *= 1. - (isCounted ? 0.28 : 0.55) * box(vec2(p.x - center - (state - 0.5) * half_ * 0.8, p.y), vec2(-doorHalf, 0.), vec2(doorHalf, 2.15), size); // and its door

        if (hasCloth > 0.5) { // curtains and awnings on some of the balconies
            float pick = fract(state * 23.);
            float cloth = step(0.60, pick) * step(ceiling - (pick > 0.85 ? 1.6 : 0.7), p.y);
            float hue = quickHash(vec2(wallSeed + 7., column + level * step(0.8, pick)));
            vec3 dye = area < 1.5 ? (hue < 0.4 ? vec3(0.48, 0.56, 0.66) : hue < 0.7 ? vec3(0.85, 0.83, 0.78) : vec3(0.66, 0.57, 0.46))
                : hue < 0.40 ? vec3(0.70, 0.69, 0.67) : hue < 0.70 ? vec3(0.78, 0.71, 0.60) : hue < 0.86 ? vec3(0.54, 0.60, 0.53) : vec3(0.66, 0.49, 0.38);
            shade = mix(shade, dye * grey, cloth);
            deep *= 1. - cloth * 0.12;
            dark = mix(dark, 0., cloth);
        }

        color = mix(color, shade, deep * 0.95);
        float isRail = mod(floor(vShades.z / 65536.), 2.); // a metal rail: half of it is air
        float parapet = isBalcony * (1. - isOpen) * box(p, vec2(sides.x - 0.12, 0.), vec2(sides.y + 0.12, 0.95), size) * detail;
        float cap = clamp((p.y - 0.80) / size.y + 0.5, 0., 1.) * min(1., 0.15 / size.y);
        color = mix(color, wall * (isCounted ? mix(1.15 + 0.10 * cap, 0.64 + 0.36 * cap, isRail) : mix(1.07 + 0.09 * cap, 0.50 + 0.25 * cap, isRail)), parapet);
        float foot = clamp((0.17 - p.y) / size.y + 0.5, 0., 1.) * min(1., 0.17 / size.y);
        color *= 1. + parapet * foot * (isCounted ? isRail * 0.45 : -0.26); // in the cities its edge is light, it stands out of the wall. Else the slab under it, in its own shade
        dark = max(dark, deep * HEAT_BALCONY);

        float under = step(level + 1.5, floors) * smoothstep(cell.y - 1.1, cell.y - 0.1, p.y) * box(p, vec2(sides.x, 0.), vec2(sides.y, cell.y), max(size, vec2(0.25)));
        color *= 1. - under * (1. - isBalcony) * detail * (isCounted ? 0.44 : 0.34);
        }
    }

    // Shops: wide openings with metal shutters
    float shop = isShop * box(p, vec2(middle - wide, -1.), vec2(middle + wide, cell.y - 0.7), size) * detail;
    color = mix(color, wall * mix(0.30, 0.72, step(0.45, state) * (0.6 + 0.4 * state)), shop);
    dark = max(dark, shop * HEAT_SHOP);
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
    vec2 bend = vec2(equal(vec2(mod(corners, 4.), mod(floor(corners / 4.), 4.)), vec2(1))) * (1. - smoothstep(vec2(0), vec2(width), ends));
    float rim = vWall.y > 0.5 ? getRim((vWall.y + 0.3125 - vUv.y) * vWall.w, metres.y, RIM_WALL) : 0.;

    if (bend.x + bend.y > 0.) {
        bend *= 0.5 + 0.7 * smoothNoise(vec2(vUv.y * 2.5, float(vObjectId % 4096u))); // worn, not a straight line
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
    return mix(color, getPlaster(float(vObjectId % 4096u)) * RIM_LIGHT, rim * min(1., RIM_COLOR * strength));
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
        outGlow = vec3(hash(vec2(float(vObjectId % 4096u), 3.)), isWall ? 0.5 : curve, dot(around, vec3(0.3, 0.59, 0.11)));
    #endif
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
        outGlow = vec3(hash(vec2(float(vObjectId % 4096u), 3.)), max(facadeDark, 0.), wallHeat); // for the thermal picture: a random number per building, how much of a window is here, and how warm this part of the wall is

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