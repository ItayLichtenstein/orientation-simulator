#include <versionPrecision>

in vec3 position;
in vec2 uv;
in vec3 normal;
in vec3 color;
in uint textureId;
in uint localId;
in uint display;

out vec3 vColor;
out vec2 vUv;
out vec3 vNormal;
out vec3 vPosition;
out vec4 vClipPos;
out vec4 vClipPosPrev;
flat out int vTextureId;
flat out float vIsRoof;
out vec2 vPhotoUV0;
out vec2 vPhotoUV1;
out vec2 vPhotoUV2;
flat out uint vObjectId;
flat out vec4 vWall;
flat out vec4 vLook;
flat out vec4 vShades;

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
    float isThermalPicture;
};

// Like hash(), without a sine: the walls ask for many random numbers
float quickHash(vec2 p) {
    vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
}


// COUNTED IN PHOTOS OF REAL WALLS (this table is written by a script): Gaza front, Gaza side, Khan Yunis front, side.
// Share of walls with an even row, with an uneven one (the rest: pairs), share of walls with balconies, share of walls with a column of stair windows
const vec4 wallRowsGaza = vec4(0.24, 0.58, 0.52, 0.03); // BIG
const vec4 wallRowsGazaSide = vec4(0.35, 0.50, 0.17, 0.03); // BIG
const vec4 wallRowsKhanYunis = vec4(0.39, 0.48, 0.33, 0.03); // BIG
const vec4 wallRowsKhanYunisSide = vec4(0.29, 0.46, 0.13, 0.03); // BIG

void main() {
    if(display > 0u) {
        gl_Position = vec4(2, 0, 0, 1);
        return;
    }

    // Roof textures come first in the list. With a photo, a roof's uv is its shift in the photo, in meters
    // A pile of rubble is marked by a far uv: a roof with no shift (2), which the thermal picture treats as ground
    bool isRubble = uv.x < -1000.;
    vIsRoof = textureId < 12u && normal.y > 0.01 ? (isRubble ? 2. : 1.) : 0.;
    vec2 photoShift = (uv.x < 4096. ? uv : mod(uv, 4096.) / 32. - 64.) * vIsRoof * (isRubble ? 0. : 1.);

    // A greenhouse (GreenhouseBuilder): 240 + its cover, + 4 on a wall. Its uv: 4096 * (1 + distance) + (shift + 64) * 32
    bool isGreenhouse = textureId > 239u;
    if (isGreenhouse) {
        photoShift = mod(uv, 4096.) / 32. - 64.;
    }

    vPhotoUV0 = photoTransform0.xy + vec2(position.z, -position.x) * photoTransform0.z + photoShift * photoTransform0.z;
    vPhotoUV1 = photoTransform1.xy + vec2(position.z, -position.x) * photoTransform1.z + photoShift * photoTransform1.z;
    vPhotoUV2 = photoTransform2.xy + vec2(position.z, -position.x) * photoTransform2.z + photoShift * photoTransform2.z;
    vColor = color;
    vNormal = vec3(modelViewMatrix * vec4(normal, 0));
    vUv = uv;
    // A wall's uv also carries facts about the wall, whole numbers above the place itself (WallsBuilder). A flat roof's uv
    // carries the distances to the two nearest sides of the outline (addRoof)
    vWall = vLook = vShades = vec4(0);
    float seed = float(((tileId << 16u) + localId + 1u) % 4096u);
    float buildingShade = mix(0.94, 1.12, quickHash(vec2(seed, 79.)));

    if (vIsRoof > 0.5) {
        vShades.w = buildingShade;
        if (uv.x >= 4096. && !isRubble) {
            vWall.x = 1.; // the distances are known
            vUv = (floor(uv / 4096.) - 1.) / 32.;
        }
    }

    if (isGreenhouse) {
        float kind = float(textureId) - 240.;
        vWall = vec4(mod(kind, 4.), step(3.5, kind), 0, 0); // cover, is it a wall
        vShades.w = buildingShade;
        vUv = (floor(uv / 4096.) - 1.) * (kind > 3.5 ? vec2(1. / 16., 1. / 64.) : vec2(1. / 1024., 1. / 16.)); // meters; across a tunnel 0-2
    } else if (textureId > 11u) {
        vUv = mod(uv, 64.) - 0.25;
        float cells = floor(mod(uv.x, 4096.) / 64.);
        float number = floor(mod(uv.x, 32768.) / 4096.); // which wall of the building
        float corners = floor(mod(uv.y, 65536.) / 4096.); // start + 4 * end: 1 = outward, 2 = inward

        // Choices of a whole building (seed) or of one wall (wallSeed). A front has balconies and shops
        float wallSeed = seed + number * 37.;
        // What repeats in photos of each area: 0 = not known, 1 = Gaza, 2 = South Lebanon, 3 = Beirut, 4 = Tel Aviv, 5 = Khan Yunis
        int place = textureId > 19u ? int(textureId) - 20 : 0; // 8 x (the city, or 10 + part of Tel Aviv) + the number of the wall in the outline
        int city = place > 79 ? 4 : place / 8;
        int part = place > 79 ? place / 8 - 10 : 0; // of Tel Aviv (facades.ts)
        int area = city == 5 ? 1 : city; // Khan Yunis has no row of its own yet
        float high = floor(mod(uv.y, 4096.) / 64.);
        float metres = cells * floor(uv.x / 32768.) * 0.48; // the length of the wall
        // how many of the walls are fronts: three openings or more, two, one
        vec3 fronts = area == 4 ? (part == 2 ? vec3(metres > 12.5 ? 0.97 : metres > 9.5 ? 0.20 : 0.55) : vec3(0.92, 0.75, 0.45)) : area == 1 ? vec3(0.70, 0.50, 0.20) : area == 2 ? vec3(0.80, 0.60, 0.25) : area == 3 ? vec3(0.85, 0.55, 0.15) : vec3(0.85, 0.65, 0.40);
        // unplastered: whole houses, other side walls, and a floor that was added later
        vec3 raw = area == 4 ? vec3(0) : area == 1 ? vec3(0.24, 0.42, 0.22) : area == 2 ? vec3(0.13, 0.22, 0.12) : area == 3 ? vec3(0.07, 0.20, 0.) : vec3(0.14, 0.32, 0.);
        // balconies, shops, stone, a band at every floor
        vec4 has = area == 4 ? vec4(part == 1 ? 0.85 : part == 2 ? 0.94 : part == 3 ? 0.95 : part == 4 ? 1. : part == 6 ? 0.20 : part == 8 ? 0.35 : 0., part == 1 ? 0.22 : part == 2 ? 0.05 : part == 3 ? 0.35 : part == 6 ? 0.25 : 0.05, 0., 0.) : area == 1 ? vec4(high > 2.5 ? 0.65 : 0.35, 0.30, 0.08, 0.10) : area == 2 ? vec4(0.80, 0.12, 0.18, 0.38) : area == 3 ? vec4(1.0, 0.45, 0.22, 0.25) : vec4(0.60, 0.40, 0., 0.);
        // arches, balconies all along the front, cloth in the balconies
        vec3 more = area == 1 ? vec3(0., 0., 0.25) : area == 2 ? vec3(0.22, 0., 0.15) : area == 3 ? vec3(0., 0.36, 0.72) : vec3(0);

        // HOW MANY OPENINGS IN A ROW, the one place for these numbers (counted in photos of real walls). Metres per opening in a front, metres per opening in another wall that has any,
        // nothing (every wall has an opening), metres per column. An opening = a window or a balcony; a column may stay empty. Floors: facades.ts. vec4(0) = as the engine does
        vec4 openings = city == 1 ? vec4(4.9, 6.2, 0., 4.1)
            : city == 5 ? vec4(4.9, 6.2, 0., 4.1) // from 18 m on as in Gaza, too few such walls were counted
            : area == 2 ? vec4(4.0, 6.2, 0., 4.2)
            : area == 3 ? vec4(4.4, 4.4, 0., 4.1)
            : area == 4 ? (
              part == 1 ? vec4(3.1, 3.6, 0., 3.1)   // old centre and north
            : part == 2 ? vec4(3.1, 3.7, 0., 3.3)   // housing of the 1950-70s
            : part == 3 ? vec4(3.2, 3.7, 0., 3.3)   // newer
            : part == 4 ? vec4(3.4, 3.9, 0., 3.5)   // tower of homes
            : part == 5 ? vec4(6.0, 6.0, 0., 6.0)   // tower of offices
            : part == 6 ? vec4(5.0, 5.7, 0., 4.0)   // old Jaffa
            : part == 7 ? vec4(7.0, 9.0, 0., 7.0)   // industry
            :             vec4(5.2, 5.7, 0., 4.3))  // small plain house
            : vec4(0);

        // The kind and the shade of a wall stay those of the approved walls, whatever its windows do: they are chosen by the number of the wall in the outline (place) and by the
        // columns it had (few = two)
        float few = 0.;
        if (place > 7) {
            few = floor(number / 4.);
            number = mod(number, 4.);
            wallSeed = seed + number * 37.;
        }
        // In the cities number = where the wall looks: 0 = as the longest wall of the house, 1 and 3 = its sides, 2 = its back. So the two walls seen at a corner are a front and a side,
        // and the pieces of a stepped wall are alike
        float isFront = step(quickHash(vec2(wallSeed, 23.)), cells > 2.5 ? fronts.x : cells > 1.5 ? fronts.y : fronts.z);
        float across = 0.; // 1 = a side
        if (openings.x > 0.) {
            across = mod(number, 2.);
            float turned = step(quickHash(vec2(seed, 25.)), part == 2 || part == 3 ? 0. : area == 4 ? 0.18 : 0.40); // houses with the front on the short wall
            across = abs(across - turned);
            isFront = across > 0.5 ? 0. : number > 1.5 ? step(quickHash(vec2(seed, 27.)), area > 2 ? 0.75 : 0.55) : step(4.5, metres);
        }
        float shadeSeed = place > 7 ? seed + float(place % 8) * 37. : wallSeed;
        vec3 were = city == 4 || city == 5 ? vec3(0.85, 0.65, 0.40) : fronts; // Tel Aviv and Khan Yunis keep the general ones
        float wasFront = step(quickHash(vec2(shadeSeed, 23.)), few > 0.5 ? were.y : cells > 2.5 ? were.x : cells > 1.5 ? were.y : were.z);
        float isRaw = step(quickHash(vec2(seed, 11.)), raw.x);
        float isBare = max(isRaw, (1. - wasFront) * step(quickHash(vec2(shadeSeed, 11.)), raw.y));
        if (city == 0 || city > 3) {
            isRaw = isBare = step(quickHash(vec2(wasFront > 0.5 ? seed : shadeSeed, 11.)), wasFront > 0.5 ? 0.14 : 0.32);
            raw.z = 0.;
        }
        float posts = area == 1 && city == 1 ? 0.45 : 0.6;
        float bare = isBare * (1. + step(posts, quickHash(vec2(shadeSeed, 61.)))); // 1 = bare concrete and blocks, 2 = with posts
        float front = isFront * (1. + 2. * step(quickHash(vec2(seed, 41.)), has.x) + 4. * step(quickHash(vec2(seed, 43.)), has.y)); // + 2 = balconies, + 4 = shops
        // The side of a house is what is seen most: some have balconies too, each in place of a window (openings.vert counts it as one)
        bool isGaza = area == 1;
        vec4 rows = area == 2 ? vec4(0.33, 0.53, 0., 0.) : area == 3 ? vec4(0.47, 0.45, 0., 0.) : (city == 5 ? isFront > 0.5 ? wallRowsKhanYunis : wallRowsKhanYunisSide : isFront > 0.5 ? wallRowsGaza : wallRowsGazaSide); // South Lebanon: 93 walls counted, Beirut: 86
        if (isGaza && isFront > 0.5) {
            front = 1. + 2. * step(quickHash(vec2(seed, 41.)), rows.z) + 4. * step(quickHash(vec2(seed, 43.)), has.y);
        }
        front += 2. * (1. - isFront) * step(quickHash(vec2(wallSeed, 45.)), area == 1 ? rows.z : area == 2 ? 0.35 : area == 3 ? (cells > 2.5 ? 0.57 : 0.31) : part > 0 && part < 5 ? 0.30 : 0.); // Beirut: 8 of the 20 sides with openings that were counted, Tel Aviv: 14 of 43
        if (area == 3 && metres >= 16. && front < 1.5) { // all the 18 walls of this width that were counted have balconies
            front += 2.;
        }
        float traits = float(city) + 512. * float(part)
            + 8. * (1. - isBare) * step(quickHash(vec2(seed, 91.)), has.z)
            + 16. * step(quickHash(vec2(seed, 93.)), has.w)
            + 32. * step(quickHash(vec2(seed, 95.)), more.x)
            + 64. * step(quickHash(vec2(seed, 97.)), more.y) * step(2.5, high)
            + 128. * step(quickHash(vec2(seed, 99.)), raw.z) * step(1.5, high) * step(high, area == 1 ? 5.5 : 6.5)
            + 256. * step(quickHash(vec2(seed, 101.)), more.z);
        vWall = vec4(
            cells + 64. * (number + 8. * (corners + 16. * (bare + 4. * front))),
            floor(mod(uv.y, 4096.) / 64.), // floors
            floor(uv.x / 32768.) * 0.48, // width of a cell, meters
            (area == 1 && high > 2.5 ? 2.98 : 1.9) + 0.35 * floor(uv.y / 65536.) // height of a floor, meters (getFloorHeightCode in facades.ts)
        );
        bool isBlock = area == 1 && (high > 3.5 || high > 2.5 && uv.y >= 4. * 65536.); // four floors and more, Gaza and Khan Yunis
        float filled = cells; // how many of the columns have an opening
        if (openings.x > 0. && cells > 0.5 && vWall.y > 0.5) { // divides the wall again by choices.vert: the same length, another number of columns
            float some = quickHash(vec2(wallSeed, 33.));
            float wanted = isFront > 0.5 ? metres / openings.x + (some - 0.5) * 0.7 : metres / openings.y * mix(0.7, 1.15, some);
            bool isPlainSide = false;
            if (area == 1) { // houses of up to three floors have more of them than blocks. Khan Yunis is as Gaza from 18 m on, its sides as before
                bool isLow = metres < 18. && !isBlock;
                if (isFront > 0.5) {
                    wanted = metres / (isLow || metres < 18. && city == 5 ? 3.6 : 4.4) + (some - 0.5) * 1.2;
                } else if (city == 1) {
                    wanted = metres / (isLow ? 4.2 : 5.7) * mix(0.6, 1.3, some);
                    isPlainSide = !isLow && metres < 12.; // one opening is usual there
                }
            }
            float least = metres >= (isFront > 0.5 ? 6.8 : area == 2 || area == 4 ? 8. : isPlainSide ? 12. : 9.5) ? 2. : 1.;
            float columns;
            if (area == 4) { // some columns stay empty: the long balconies of Tel Aviv go over them
                columns = clamp(floor(metres / openings.w + 0.5), 1., 60.);
                filled = clamp(floor(wanted + 0.5), least, columns);
                if (mod(floor(front / 2.), 2.) < 0.5 && part != 5 && part != 7) { // no balconies: nothing goes over an empty column, it is only a blank piece
                    columns = filled;
                }
            } else { // an opening in every column, never more than 7 m (Beirut 7.5) from the next one (no large bare area) and never more of them than the engine's own division has
                filled = clamp(floor(wanted + 0.5), max(least, ceil(metres / (area == 3 ? 7.5 : isPlainSide ? 12. : 7.))), 60.);
                filled = min(filled, area > 0 && area < 3 ? 8. : area == 3 ? 12. : max(least, cells));
                columns = filled;
            }
            vUv.x *= columns / cells;
            vWall = vec4(vWall.x + columns - cells, vWall.y, vWall.z * cells / columns, vWall.w);
            cells = columns;
        }
        if (city == 4) {
            traits += 8192. * filled;
        } else { // what is the same on a whole wall is chosen here: the column of the balconies, a balcony on the ground floor, a metal rail
            traits += 512. * min(63., floor(quickHash(vec2(wallSeed, 71.)) * cells))
                + 32768. * (area == 2 ? step(quickHash(vec2(seed, 105.)), 0.45) : 0.)
                + 65536. * step(quickHash(vec2(seed, 103.)), area > 1 ? 0.35 : 0.12);
            if (area > 0 && area < 4) { // how the openings of a row are spread: 0 = evenly, 1 = not, 2 = in pairs, 3 = none. And one column of stair windows
                float how = quickHash(vec2(wallSeed, 107.));
                bool isBlank = isFront < 0.5 && across > 0.5 && metres < (area == 2 ? 12. : 18.) && quickHash(vec2(wallSeed, 111.)) < (area == 3 ? 0.30 : 0.15); // as counted, a side with no opening at all, never a long one
                traits += 131072. * (isBlank ? 3. : how < rows.x ? 0. : how < rows.x + rows.y || cells < 2. ? 1. : 2.);
                traits += 524288. * (isGaza && high > 2.5 && cells > 2.5 ? step(quickHash(vec2(wallSeed, 109.)), rows.w) : 0.);
            }
        }        vLook = vec4(
            mix(1.3, 1.8, quickHash(vec2(seed, 29.))), mix(1.2, 1.55, quickHash(vec2(seed, 31.))), // a window, meters
            0.5 + quickHash(vec2(seed, 19.)), // age
            step(0.5, quickHash(vec2(shadeSeed, 59.))) * mix(0.6, 1.2, quickHash(vec2(shadeSeed, 57.))) // width of the streaks, 0 = none
        );
        vShades = vec4(
            max(0., 0.22 * quickHash(vec2(seed, 47.)) - 0.10), // the line at every floor
            mix(0.72, 0.88, quickHash(vec2(shadeSeed, 67.))), // shade of the blocks
            traits,
            buildingShade
        );
    }
    vTextureId = int(textureId);
    vObjectId = (tileId << 16u) + localId + 1u;

    vec3 transformedPosition = position;
    vec4 cameraSpacePosition = modelViewMatrix * vec4(transformedPosition, 1.);
    vec4 cameraSpacePositionPrev = modelViewMatrixPrev * vec4(transformedPosition, 1.0);

    vPosition = vec3(cameraSpacePosition);

    vClipPos = projectionMatrix * cameraSpacePosition;
    vClipPosPrev = projectionMatrix * cameraSpacePositionPrev;

    gl_Position = projectionMatrix * cameraSpacePosition;
}