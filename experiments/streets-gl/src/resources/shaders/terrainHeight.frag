#include <versionPrecision>

out vec4 FragColor;

in vec2 vUv;

uniform MainBlock {
    vec4 transform;
    vec2 scale; // at the north and at the south edge of the tile
};

uniform sampler2D tMap;

void main() {
    float height = texture(tMap, vUv).r;

    FragColor = vec4(height * mix(scale.x, scale.y, vUv.y));
}