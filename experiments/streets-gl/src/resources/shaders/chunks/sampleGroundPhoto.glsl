#define HIDDEN_TILE_PIXELS 512.
#define HIDDEN_REACH 4. // distance between the dots that are mixed, in dots

vec4 getHidden(vec2 dot, float size) {
    return texelFetch(tHidden, ivec2(mod(dot, size)), 0);
}

// The photo was taken from the side, so in it buildings cover some of the ground. There the picture comes from a similar
// place nearby, as prepared by scripts-clean-ground.py (see HiddenGround.ts)
vec3 sampleGroundPhoto(vec3 fallback, out vec3 surroundings) {
    vec3 color = sampleAerialPhoto(fallback);
    surroundings = vec3(0);

    #if DRONE_MODE == 1
        surroundings = getThermalSurroundings(color);
    #endif

    if (hiddenTransform.z == 0. || any(lessThan(vHidden, vec2(0))) || any(greaterThanEqual(vHidden, vec2(HIDDEN_TILES)))) {
        return color;
    }

    float size = float(textureSize(tHidden, 0).x);
    vec2 place = (vHidden + vec2(mod(hiddenTransform.w, 64.), floor(hiddenTransform.w / 64.))) * HIDDEN_TILE_PIXELS;
    float share = textureLod(tHidden, place / size, 0.).b;

    if (share < 0.004) {
        return color;
    }

    // Four dots around, mixed softly, so that the seams between the pieces are not seen
    vec2 cell = place / HIDDEN_REACH - 0.5;
    vec2 corner = floor(cell);
    vec2 part = smoothstep(0.1, 0.9, cell - corner);
    float meters = 1. / (hiddenTransform.z * HIDDEN_TILE_PIXELS);
    vec4 sum = vec4(0);
    vec3 around = vec3(0);

    for (int i = 0; i < 4; i++) {
        vec2 side = vec2(i & 1, i >> 1);
        vec2 weights = mix(1. - part, part, side);
        vec4 hidden = getHidden((corner + side + 0.5) * HIDDEN_REACH, size);
        float weight = weights.x * weights.y * step(0.002, hidden.b);

        if (weight > 0.01) {
            vec2 away = floor(hidden.rg * 255. + 0.5) - 128.;
            vec3 photo = readAerialPhoto(away * meters, color);
            sum += vec4(photo, 1) * weight;
            #if DRONE_MODE == 1
                around += getThermalSurroundingsAway(photo, away * meters) * weight;
            #endif
        }
    }

    if (sum.a == 0.) {
        return color;
    }

    surroundings = mix(surroundings, around / sum.a, share);
    return mix(color, sum.rgb / sum.a, share);
}
