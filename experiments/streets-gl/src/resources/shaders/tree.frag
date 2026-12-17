#include <versionPrecision>
#include <gBufferOut>

in vec2 vUv;
in vec3 vNormal;
in vec3 vPosition;
in vec4 vClipPos;
in vec4 vClipPosPrev;
flat in int vTextureId;
flat in vec2 vTree;
in vec3 vCrown;
in vec2 vPhotoUV0;
in vec2 vPhotoUV1;
in vec2 vPhotoUV2;

uniform MainBlock {
    mat4 projectionMatrix;
    mat4 modelMatrix;
    mat4 viewMatrix;
    mat4 modelViewMatrixPrev;
	vec4 photoTransform0;
	vec4 photoTransform1;
	vec4 photoTransform2;
};

uniform sampler2DArray tMap;
uniform sampler2D tVolumeNormal;
uniform sampler2D tPhoto0;
uniform sampler2D tPhoto1;
uniform sampler2D tPhoto2;

#include <packNormal>
#include <getMotionVector>
#include <getTBN>
#include <RNM>
#include <thermalClass>
#include <sampleAerialPhoto>

vec4 readDiffuse(vec2 uv) {
    return texture(tMap, vec3(uv, vTextureId * 2));
}

vec4 readNormal(vec2 uv) {
    return texture(tMap, vec3(uv, vTextureId * 2 + 1));
}

vec4 readVolumeNormal(vec2 uv) {
    return texture(tVolumeNormal, uv);
}

vec3 getNormal() {
    /*vec2 uv = gl_FrontFacing ? vUv : -vUv;

    vec3 pos_dx = dFdx(vPosition);
    vec3 pos_dy = dFdy(vPosition);
    vec3 tex_dx = dFdx(vec3(uv, 0));
    vec3 tex_dy = dFdy(vec3(uv, 0));
    vec3 t = (tex_dy.t * pos_dx - tex_dx.t * pos_dy) / (tex_dx.s * tex_dy.t - tex_dy.s * tex_dx.t);

    vec3 ng = normalize(vNormal);

    t = normalize(t - ng * dot(ng, t));
    vec3 b = normalize(cross(ng, t));
    mat3 tbn = mat3(t, b, ng);*/
    mat3 tbn = getTBN(vNormal, vPosition, vUv);

    /*vec3 map1 = readNormal(vUv).rgb * 2. - 1.;
    vec3 map2 = readVolumeNormal(vUv).rgb * 2. - 1.;

    vec3 normal = normalize(tbn * mix(map1, map2, 0.5));*/

    vec3 mixed = normalBlendRNM(readVolumeNormal(vUv).rgb, readNormal(vUv).rgb);
    vec3 normal = normalize(tbn * mixed);

    normal *= float(gl_FrontFacing) * 2.0 - 1.0;

    return normal;
}

#if DRONE_MODE == 1
float hash(vec3 p) {
    p = fract(p * 0.3183 + 0.1);
    p *= 17.;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}

float noise(vec3 p) {
    vec3 i = floor(p);
    vec3 f = fract(p);
    f = f * f * (3. - 2. * f);

    return mix(
        mix(mix(hash(i), hash(i + vec3(1, 0, 0)), f.x), mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y),
        mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x), mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x), f.y),
        f.z
    );
}

// A full crown: the color comes from the photo of the same tree, the clumps of leaves are made here
void drawCrown() {
    vec3 place = vCrown + vTree.x * 40.;
    // A far tree is only a few dots, and its leaves are not seen
    vec3 dot3 = fwidth(vCrown);
    bool isFar = max(dot3.x, max(dot3.y, dot3.z)) > 1.6;
    float clumps = isFar ? 0.5 : noise(place * 0.9);
    float leaves = isFar ? 0.5 : noise(place * 2.6);
    vec3 normal = normalize(vNormal);
    bool isTrunk = vUv.x > 0.5;

    // A ragged edge instead of the straight sides of the model
    if (!isTrunk && dot(normal, -normalize(vPosition)) < 0.34 * clumps * leaves + 0.12 * leaves) {
        discard;
    }

    vec3 photo = sampleAerialPhoto(vec3(0.2, 0.25, 0.14));
    float light = dot(photo, vec3(0.3, 0.59, 0.11));
    vec3 green = vec3(0.74, 1., 0.56) * clamp(light, 0.13, 0.32) * 1.12;
    vec3 color = mix(green, photo, 0.35 * smoothstep(0., 0.1, (2. * photo.g - photo.r - photo.b) / (photo.r + photo.g + photo.b + 0.01)));
    color *= 0.62 + 0.42 * clumps + 0.36 * leaves;
    color *= mix(0.55, 1.05, smoothstep(0.2, 0.85, vCrown.y / vTree.y)); // darker inside and below
    color *= 0.92 + 0.16 * fract(vTree.x * 7.3);

    vec3 bump = isFar ? vec3(0) : vec3(clumps, noise(place.yzx * 0.9 + 9.), noise(place.zxy * 0.9 + 23.)) - 0.5;

    outColor = vec4(isTrunk ? vec3(0.2, 0.16, 0.12) : color, 1);
    outGlow = vec3(0);
    outNormal = packNormal(normalize(normal + bump * 0.9));
    outRoughnessMetalnessF0 = vec3(0.95, encodeThermalClass(THERMAL_TREE), 0.02);
    outMotion = getMotionVector(vClipPos, vClipPosPrev);
    outObjectId = 0u;
}
#endif

void main() {
    #if DRONE_MODE == 1
        drawCrown();
        return;
    #endif

    vec4 color = readDiffuse(vUv);

    if (color.a < 0.5) {
        discard;
    }

    outColor = vec4(color.rgb, 1);
    outGlow = vec3(0);
    outNormal = packNormal(getNormal());
    outRoughnessMetalnessF0 = vec3(0.9, DRONE_MODE == 1 ? encodeThermalClass(THERMAL_TREE) : 0., 0.03);
    outMotion = getMotionVector(vClipPos, vClipPosPrev);
    outObjectId = 0u;
}
