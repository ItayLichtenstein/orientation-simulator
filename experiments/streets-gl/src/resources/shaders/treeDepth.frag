#include <versionPrecision>

in vec2 vUv;
flat in int vTextureId;

uniform sampler2DArray tMap;

void main() {
    // The crowns of drone mode are closed, so there is nothing to cut out
    if (DRONE_MODE == 0 && texture(tMap, vec3(vUv, vTextureId * 2)).a < 0.5) discard;
}
