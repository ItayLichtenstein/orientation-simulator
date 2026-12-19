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

void main() {
    if(display > 0u) {
        gl_Position = vec4(2, 0, 0, 1);
        return;
    }

    // Roof textures come first in the list. With a photo, a roof's uv is its shift in the photo, in meters
    // A pile of rubble is marked by a far uv: a roof with no shift (2), which the thermal picture treats as ground
    bool isRubble = uv.x < -1000.;
    vIsRoof = textureId < 12u && normal.y > 0.01 ? (isRubble ? 2. : 1.) : 0.;
    vec2 photoShift = isRubble ? vec2(0) : uv * vIsRoof;

    vPhotoUV0 = photoTransform0.xy + vec2(position.z, -position.x) * photoTransform0.z + photoShift * photoTransform0.z;
    vPhotoUV1 = photoTransform1.xy + vec2(position.z, -position.x) * photoTransform1.z + photoShift * photoTransform1.z;
    vPhotoUV2 = photoTransform2.xy + vec2(position.z, -position.x) * photoTransform2.z + photoShift * photoTransform2.z;
    vColor = color;
    vNormal = vec3(modelViewMatrix * vec4(normal, 0));
    vUv = uv;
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