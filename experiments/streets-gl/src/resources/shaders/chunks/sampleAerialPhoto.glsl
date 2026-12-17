#define PHOTO_TILE_PIXELS 256.
#define PHOTO_SPARE_TILES 2.

float getPhotoMask(vec2 uv, float scale) {
    vec2 d = abs(uv - 0.5);
    return scale == 0. ? 0. : 1. - smoothstep(0.46, 0.498, max(d.x, d.y));
}

// The texture repeats, and the square starts somewhere in the middle of it (see AerialPhoto.ts)
vec2 getPhotoPlace(sampler2D photo, vec2 uv, float start) {
    float tiles = float(textureSize(photo, 0).x) / PHOTO_TILE_PIXELS;
    return (uv * (tiles - PHOTO_SPARE_TILES) + vec2(mod(start, 64.), floor(start / 64.))) / tiles;
}

// One square: its color, and in w how much of it to use
vec4 getPhoto(sampler2D photo, vec2 uv, vec4 transform, vec2 dx, vec2 dy) {
    float tiles = float(textureSize(photo, 0).x) / PHOTO_TILE_PIXELS;
    float scale = (tiles - PHOTO_SPARE_TILES) / tiles;
    vec4 color = textureGrad(photo, getPhotoPlace(photo, uv, transform.w), dx * scale, dy * scale);
    return vec4(color.rgb, color.a * getPhotoMask(uv, transform.z));
}

// The photo already has sunlight in it, so bright areas are toned down before our own light is added
vec3 toneDownPhoto(vec3 color) {
    return color * mix(0.95, 0.62, smoothstep(0.2, 0.9, dot(color, vec3(0.3, 0.59, 0.11))));
}

// How fast the picture changes between pixels. Kept, because it can not be asked for inside a condition
vec2 photoDx0, photoDy0, photoDx1, photoDy1, photoDx2, photoDy2;

// Three photo squares around the camera: small and sharp, medium, large and coarse. A coarser one is read only where the
// sharper ones do not cover. away = look at another place, that many meters east and south
vec3 readAerialPhoto(vec2 away, vec3 fallback) {
    vec2 uv0 = vPhotoUV0 + away * photoTransform0.z;
    vec2 uv1 = vPhotoUV1 + away * photoTransform1.z;
    vec2 uv2 = vPhotoUV2 + away * photoTransform2.z;
    vec4 color = vec4(0);

    if (photoTransform0.z > 0. && all(lessThan(abs(uv0 - 0.5), vec2(0.5)))) {
        vec4 photo = getPhoto(tPhoto0, uv0, photoTransform0, photoDx0, photoDy0);
        color = vec4(photo.rgb * photo.a, photo.a);
    }
    if (color.a < 0.999 && photoTransform1.z > 0. && all(lessThan(abs(uv1 - 0.5), vec2(0.5)))) {
        vec4 photo = getPhoto(tPhoto1, uv1, photoTransform1, photoDx1, photoDy1);
        color += vec4(photo.rgb * photo.a, photo.a) * (1. - color.a);
    }
    if (color.a < 0.999 && photoTransform2.z > 0.) {
        vec4 photo = getPhoto(tPhoto2, uv2, photoTransform2, photoDx2, photoDy2);
        color += vec4(photo.rgb * photo.a, photo.a) * (1. - color.a);
    }

    color.rgb += fallback * (1. - color.a);
    return toneDownPhoto(color.rgb);
}

vec3 sampleAerialPhoto(vec3 fallback) {
    photoDx0 = dFdx(vPhotoUV0);
    photoDy0 = dFdy(vPhotoUV0);
    photoDx1 = dFdx(vPhotoUV1);
    photoDy1 = dFdy(vPhotoUV1);
    photoDx2 = dFdx(vPhotoUV2);
    photoDy2 = dFdy(vPhotoUV2);
    return readAerialPhoto(vec2(0), fallback);
}

// The usual color of the place, about as wide as `meters`. The compression of the photo leaves square color stains, so a
// material is recognized from this and not from a single dot
vec3 sampleAerialPhotoAround(float meters, vec2 away, vec3 fallback) {
    vec2 uv = vPhotoUV1 + away * photoTransform1.z;
    vec2 edge = abs(uv - 0.5);

    if (photoTransform1.z > 0. && max(edge.x, edge.y) < 0.49) {
        float size = meters * photoTransform1.z;
        vec2 dx = max(abs(photoDx1), vec2(size, 0)), dy = max(abs(photoDy1), vec2(0, size));
        vec4 photo = getPhoto(tPhoto1, uv, photoTransform1, dx, dy);
        return toneDownPhoto(mix(fallback, photo.rgb, photo.a > 0.5 ? 1. : 0.));
    }
    return fallback;
}

// What the thermal picture needs to know about the place: plants, red tiles, usual brightness
// Call it after sampleAerialPhoto
vec3 getThermalSurroundingsAway(vec3 photo, vec2 away) {
    vec3 around = sampleAerialPhotoAround(4., away, photo);
    float sum = around.r + around.g + around.b + 0.08; // in the dark the color is only noise, and counts less
    float plants = smoothstep(0.02, 0.10, (2. * around.g - around.r - around.b) / sum);
    float redTiles = smoothstep(0.08, 0.18, (around.r - around.b) / sum) * smoothstep(1.10, 1.26, around.r / (around.g + 0.001));
    return vec3(plants, redTiles, dot(around, vec3(0.3, 0.59, 0.11)));
}

vec3 getThermalSurroundings(vec3 photo) {
    return getThermalSurroundingsAway(photo, vec2(0));
}

// A roof in the thermal picture is one even surface, with only what clearly stands out of the photo on it: a water
// tank, a solar heater, the shade of a parapet or of a taller neighbour. Each spot gets a sharp edge, so the blur of the
// photo does not turn into stains. Returns red tiles (0 or 1) and the mark: 0.5 = plain roof, 0 = dark spot, 1 = light spot
// Call it after sampleAerialPhoto
vec2 getRoofMarks(vec3 photo) {
    vec3 surroundings = getThermalSurroundings(photo);
    vec3 roof = sampleAerialPhotoAround(10., vec2(0), photo);
    float light = dot(photo, vec3(0.3, 0.59, 0.11));
    float usual = dot(roof, vec3(0.3, 0.59, 0.11));
    float difference = (light - usual) / max(usual, 0.12);
    float edge = max(fwidth(difference), 0.01);
    float dark = 1. - smoothstep(-0.24 - edge, -0.24 + edge, difference);
    float bright = smoothstep(0.20 - edge, 0.20 + edge, difference);
    float tiles = smoothstep(0.45, 0.55, surroundings.y);
    return vec2(tiles, 0.5 + 0.5 * (bright - dark));
}
