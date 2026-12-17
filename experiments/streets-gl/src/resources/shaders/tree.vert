#include <versionPrecision>

in vec3 position;
in vec3 normal;
in vec2 uv;
in vec3 instancePosition;
in float instanceScale;
in float instanceRotation;
in float instanceSeed;

out vec2 vUv;
out vec3 vNormal;
out vec3 vPosition;
out vec4 vClipPos;
out vec4 vClipPosPrev;
flat out int vTextureId;
flat out vec2 vTree; // a number that is different for every tree, and its size
out vec3 vCrown; // place inside the crown, in map units
out vec2 vPhotoUV0;
out vec2 vPhotoUV1;
out vec2 vPhotoUV2;

uniform MainBlock {
	mat4 projectionMatrix;
	mat4 modelMatrix;
	mat4 viewMatrix;
	mat4 modelViewMatrixPrev;
	vec4 photoTransform0;
	vec4 photoTransform1;
	vec4 photoTransform2;
};

mat2 rotate2d(float angle){
	return mat2(
		cos(angle), -sin(angle),
		sin(angle), cos(angle)
	);
}

#if DRONE_MODE == 1
	// The crown model is 1 wide. Width comes from the height, as in scripts-refine-buildings.py: height = 3 + 0.75 * width.
	// The scale is in map units, which are about 1.18 of a meter here
	vec3 getCrownPosition(vec3 position, float isTrunk, float scale, float rotation) {
		float height = scale / 1.18;
		float width = clamp((height - 3.) / 0.75, 2., 13.) * 1.22 * 1.18 / scale;
		float uneven = 1. + 0.12 * sin(rotation * 3. + position.x * 7.) * cos(rotation * 5. + position.z * 7.);
		return position * vec3(width, 1., width) * vec3(isTrunk > 0.5 ? 1. : uneven);
	}
#endif

void main() {
	vUv = uv;
	vTextureId = int(instanceSeed);

	mat2 rotationMatrix = rotate2d(instanceRotation);

	vec3 modelNormal = normalize((modelMatrix * vec4(normal, 0)).xyz);
	modelNormal.xz = rotationMatrix * modelNormal.xz;
	vec3 modelViewNormal = normalize((viewMatrix * vec4(modelNormal, 0)).xyz);
	vNormal = modelViewNormal;

	vec3 transformedPosition = position;
	#if DRONE_MODE == 1
		transformedPosition = getCrownPosition(position, uv.x, instanceScale, instanceRotation);
	#endif
	transformedPosition.xz = rotationMatrix * transformedPosition.xz;
	transformedPosition *= instanceScale;
	vCrown = transformedPosition;
	vTree = vec2(instanceRotation, instanceScale);
	transformedPosition += instancePosition;

	vPhotoUV0 = photoTransform0.xy + vec2(transformedPosition.z, -transformedPosition.x) * photoTransform0.z;
	vPhotoUV1 = photoTransform1.xy + vec2(transformedPosition.z, -transformedPosition.x) * photoTransform1.z;
	vPhotoUV2 = photoTransform2.xy + vec2(transformedPosition.z, -transformedPosition.x) * photoTransform2.z;

	vec4 cameraSpacePosition = viewMatrix * modelMatrix * vec4(transformedPosition, 1);
	vec4 cameraSpacePositionPrev = modelViewMatrixPrev * vec4(transformedPosition, 1);

	vPosition = vec3(cameraSpacePosition);

	vClipPos = projectionMatrix * cameraSpacePosition;
	vClipPosPrev = projectionMatrix * cameraSpacePositionPrev;

	gl_Position = vClipPos;
}
