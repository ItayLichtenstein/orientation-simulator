#include <versionPrecision>
#include <gBufferOut>

#define FACADE_SOFTNESS 0.07 // in facade cells of about 5 m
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

// Plaster walls: some columns are blank, some have a small window, some have balconies
// dark = windows and the inside of balconies, for the thermal picture
vec3 getFacadeColor(bool hasWindows, out float glass, out float dark) {
    float seed = float(vObjectId % 4096u);
    float tint = hash(vec2(seed, 7.));
    vec3 wall = vColor * (tint < 0.4 ? vec3(0.80, 0.76, 0.68) : tint < 0.7 ? vec3(0.72, 0.66, 0.57) : vec3(0.74, 0.74, 0.72));
    glass = 0.;
    dark = 0.;

    if (!hasWindows) {
        return wall;
    }

    vec2 footprint = max(fwidth(vUv), vec2(0.0001));
    vec2 size = max(footprint, vec2(FACADE_SOFTNESS)); // as soft as the photo around it
    vec2 p = fract(vUv);
    float kind = hash(vec2(floor(vUv.x), seed));
    float window = box(p, vec2(0.34, 0.36), vec2(0.66, 0.70), size);
    float recess = box(p, vec2(0.10, 0.42), vec2(0.90, 0.84), size);
    float railing = box(p, vec2(0.08, 0.16), vec2(0.92, 0.42), size);
    float isWindow = step(0.45, kind) * step(kind, 0.78);
    float isBalcony = step(0.78, kind);
    // Far away the details melt into an even wall
    float detail = 1. - smoothstep(0.35, 0.9, max(footprint.x, footprint.y));
    // Not all windows look the same: shutters, curtains, reflections
    float strength = mix(0.45, 1., hash(floor(vUv) + seed));

    glass = isWindow * window * detail * strength;
    dark = max(glass, isBalcony * recess * detail * 0.4);
    vec3 color = mix(wall, wall * 0.42, glass);
    color = mix(color, wall * 0.55, isBalcony * recess * detail);
    color = mix(color, wall * 1.08, isBalcony * railing * detail);
    return mix(wall * 0.93, color, detail);
}

void main() {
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
    #if USE_PHOTO_ROOFS == 1
        if (vIsRoof > 0.5) {
            outColor = vec4(sampleAerialPhoto(outColor.rgb), 1);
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
            facadeDark = dark;
            outGlow *= glass;
            outNormal = packNormal(normalize(vNormal));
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
        outGlow = vec3(hash(vec2(float(vObjectId % 4096u), 3.)), max(facadeDark, 0.), 0); // for the thermal picture: a random number per building, and how much of a window is here

        #if USE_PHOTO_ROOFS == 1
            if (vIsRoof > 1.5) {
                vec3 surroundings = getThermalSurroundings(outColor.rgb);
                outGlow = vec3(0.5, surroundings.x, surroundings.z); // the same as the ground around the pile
            } else if (vIsRoof > 0.5) {
                outGlow.gb = getThermalSurroundings(outColor.rgb).yz;
            }
        #endif
    #endif

    outMotion = getMotionVector(vClipPos, vClipPosPrev);
    outObjectId = vObjectId;
}