#include <versionPrecision>

in vec2 position; // column and row in the grid of this ring

out vec4 vClipPos;
out vec4 vClipPosPrev;
out vec4 vNormalUV;
out vec2 vDetailUV;
out vec2 vWaterUV;
out vec2 vMaskUV;
out vec3 vNormal;
out vec3 vPosition;
out vec3 vCenter;
out vec3 vBiomeColor;
out float vMixFactor;
out vec2 vPhotoUV0;
out vec2 vPhotoUV1;
out vec2 vPhotoUV2;
out vec2 vHidden;

uniform PerMesh {
	mat4 modelViewMatrix;
	mat4 modelViewMatrixPrev;
	vec4 transformNormal0;
	vec4 transformNormal1;
	vec4 transformWater0;
	vec4 transformWater1;
	vec3 transformMask;
	float size;
	float segmentCount;
	vec2 detailTextureOffset;
	int levelId;
	vec2 cameraPosition;
    vec4 photoTransform0;
    vec4 photoTransform1;
    vec4 photoTransform2;
    vec4 hiddenTransform;
};

uniform PerMaterial {
	mat4 projectionMatrix;
	vec2 biomeCoordinates;
	float time;
	vec2 usageRange;
};

uniform sampler2DArray tRingHeight;
uniform sampler2D tBiomeMap;

void main() {
    vec2 uv = position / segmentCount;
    vec3 groundPosition = vec3(uv.x - 0.5, 0, 0.5 - uv.y) * size;

    vPhotoUV0 = photoTransform0.xy + vec2(groundPosition.z, -groundPosition.x) * photoTransform0.z;
    vPhotoUV1 = photoTransform1.xy + vec2(groundPosition.z, -groundPosition.x) * photoTransform1.z;
    vPhotoUV2 = photoTransform2.xy + vec2(groundPosition.z, -groundPosition.x) * photoTransform2.z;
    vHidden = hiddenTransform.xy + vec2(groundPosition.z, -groundPosition.x) * hiddenTransform.z;
	vBiomeColor = texture(tBiomeMap, biomeCoordinates).rgb * 1.5;

	vCenter = vec3(0);
	int centerIndex = gl_VertexID - 3 * int(float(gl_VertexID) / 3.);
	vCenter[centerIndex] = 1.;

	vNormal = vec3(modelViewMatrix * vec4(vec3(0, 1, 0), 0));

	vec2 heightUV = vec2(1. - uv.y, uv.x);
	//heightUV.y = 1. - heightUV.y;

	vNormalUV = vec4(
		transformNormal0.xy + heightUV * transformNormal0.zw,
		transformNormal1.xy + heightUV * transformNormal1.zw
	);
	vDetailUV = (vec2(uv.x, 1. - uv.y) * size + detailTextureOffset);
	vMaskUV = transformMask.xy + vec2(uv.x, 1. - uv.y) * transformMask.z;
	vMaskUV = vec2(vMaskUV.y, 1. - vMaskUV.x);
	vWaterUV = vec2(1. - uv.y, uv.x);

	vMixFactor = max(abs(cameraPosition.x - groundPosition.x), abs(cameraPosition.y - groundPosition.z));

	#if USE_HEIGHT == 1
		float height = texelFetch(tRingHeight, ivec3(uv * segmentCount + 0.5 / segmentCount, levelId), 0).r;
	#else
		float height = 0.;
	#endif

	vec3 transformedPosition = groundPosition + vec3(0, height, 0);
	vec4 cameraSpacePosition = modelViewMatrix * vec4(transformedPosition, 1.0);
	vec4 cameraSpacePositionPrev = modelViewMatrixPrev * vec4(transformedPosition, 1.0);

	vPosition = vec3(cameraSpacePosition);

	vClipPos = projectionMatrix * cameraSpacePosition;
	vClipPosPrev = projectionMatrix * cameraSpacePositionPrev;

	gl_Position = vClipPos;
}
