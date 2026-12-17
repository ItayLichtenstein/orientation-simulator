#include <versionPrecision>

in vec3 position;
in vec2 uv;
in vec3 instancePosition;
in float instanceScale;
in float instanceRotation;
in float instanceSeed;

out vec2 vUv;
flat out int vTextureId;

uniform MainBlock {
	mat4 projectionMatrix;
	mat4 modelViewMatrix;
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

	vec3 transformedPosition = position;
	#if DRONE_MODE == 1
		transformedPosition = getCrownPosition(position, uv.x, instanceScale, instanceRotation);
	#endif
	transformedPosition.xz = rotate2d(instanceRotation) * transformedPosition.xz;
	transformedPosition *= instanceScale;
	transformedPosition += instancePosition;

	vec4 cameraSpacePosition = modelViewMatrix * vec4(transformedPosition, 1);

	gl_Position = projectionMatrix * cameraSpacePosition;
}
