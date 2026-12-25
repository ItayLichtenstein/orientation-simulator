#include <versionPrecision>

out vec4 FragColor;

in vec2 vUv;

uniform sampler2D tHDR;
uniform sampler2D tDepth;
uniform sampler2D tLabels;
uniform sampler2D tSlippyMap;

uniform Uniforms {
	vec2 resolution;
	float slippyMapFactor;
	float sensorTime;
	vec4 sensor; // thermal mode, contrast, noise, pixels across
	vec4 sensorLook; // brightness, sharpening, blur, dark corners
	vec4 sensorColor; // saturation, haze, whether this is drone mode
	vec4 sensorEdges; // width of the smear on the edges of buildings and of the whole picture, in meters
	mat4 projectionMatrixInverse;
};

#include <gamma>
#include <reconstructPositionFromDepth>

// from https://iquilezles.org/articles/distfunctions
float roundedBoxSDF(vec2 CenterPosition, vec2 Size, float Radius) {
	return length(max(abs(CenterPosition) - Size + Radius, 0.0)) - Radius;
}

float sensorHash(vec2 p) {
	vec3 q = fract(vec3(p.xyx) * 0.1031);
	q += dot(q, q.yzx + 33.33);
	return fract((q.x + q.y) * q.z);
}

float getDistance(vec2 uv) {
	return -reconstructPositionFromDepth(uv, texture(tDepth, uv).r, projectionMatrixInverse).z;
}

// The photo is soft but the buildings are drawn with perfectly sharp outlines. Where the distance breaks (the edge of a
// roof, a corner), this returns a smeared color, and in w how much of it to use
vec4 getSoftEdge(vec2 uv, vec3 center) {
	float radius = clamp(sensorEdges.x / sensorEdges.y, sensorEdges.x / sensor.w, 0.012);
	vec2 size = vec2(1, resolution.x / resolution.y) * radius;
	float middle = getDistance(uv);
	float edge = 0.;
	vec3 color = center;

	for (int i = 0; i < 4; i++) {
		float angle = float(i) * 0.7854 + 0.39;
		vec2 direction = vec2(cos(angle), sin(angle)) * size;
		// On any flat surface, however tilted, the two sides cancel out
		edge = max(edge, abs(getDistance(uv + direction) + getDistance(uv - direction) - 2. * middle));
		color += LINEARtoSRGB(texture(tHDR, uv + direction).rgb) + LINEARtoSRGB(texture(tHDR, uv - direction).rgb);
		color += LINEARtoSRGB(texture(tHDR, uv + direction * 0.5).rgb) + LINEARtoSRGB(texture(tHDR, uv - direction * 0.5).rgb);
	}

	float start = max(0.4, radius * sensorEdges.y * 0.4);
	return vec4(color / 17., smoothstep(start, start * 4., edge));
}

// How the thermal camera turns warmth into grey: dark and hard. Things as warm as SCENE_MIDDLE become SCREEN_MIDDLE, the
// slope there is the contrast, and both ends bend softly, so that shade does not become a black hole
#define SCENE_MIDDLE .40
#define SCREEN_MIDDLE .33
#define SCREEN_LOW .075
#define SCREEN_HIGH .96

vec3 getThermalGrey(vec3 warmth, float contrast) {
	vec3 away = (warmth - SCENE_MIDDLE) * contrast;
	vec3 room = mix(vec3(SCREEN_MIDDLE - SCREEN_LOW), vec3(SCREEN_HIGH - SCREEN_MIDDLE), step(0., away));
	return SCREEN_MIDDLE + room * tanh(away / room);
}

// The picture as the sensor delivers it, day or thermal: a limited number of soft pixels, sharpened edges,
// its own contrast, and grain
vec3 getSensorPicture(vec2 uv) {
	bool isThermal = sensor.x > 0.5;
	vec2 pixel = vec2(1, resolution.x / resolution.y) / sensor.w;
	vec3 center = LINEARtoSRGB(texture(tHDR, uv).rgb);
	vec3 near = vec3(0);
	vec3 far = vec3(0);

	for (int i = 0; i < 8; i++) {
		float angle = float(i) * 0.7854;
		vec2 direction = vec2(cos(angle), sin(angle)) * pixel;
		near += LINEARtoSRGB(texture(tHDR, uv + direction * sensorLook.z).rgb);
		far += LINEARtoSRGB(texture(tHDR, uv + direction * (1.6 + sensorLook.z)).rgb);
	}

	vec3 value = (center + near) / 9.;
	vec4 soft = sensorEdges.x > 0. ? getSoftEdge(uv, center) : vec4(0);
	value += (value - far / 8.) * sensorLook.y * (1. - soft.w * 0.8);
	value = mix(value, soft.rgb, soft.w);

	if (!isThermal) {
		value = mix(vec3(dot(value, vec3(0.3, 0.59, 0.11))), value, sensorColor.x);
		value = mix(value, vec3(0.70, 0.74, 0.78), sensorColor.y);
	}

	value = (isThermal ? getThermalGrey(value, sensor.y) : 0.5 + (value - 0.5) * sensor.y) + sensorLook.x;

	vec2 cell = floor(uv / pixel);
	float grain = sensorHash(cell + floor(sensorTime * 25.) * 17.) + sensorHash(cell * 1.7 + floor(sensorTime * 25.) * 31.) - 1.;
	float columns = isThermal ? sensorHash(vec2(cell.x, 5.)) - 0.5 : 0.;
	value += grain * sensor.z + columns * sensor.z * 0.25;
	value *= 1. - sensorLook.w * 2. * dot(uv - 0.5, uv - 0.5);

	return clamp(sensor.x > 2.5 ? 1. - value : value, 0., 1.);
}

void main() {
	vec2 uv = vUv;

	if (sensorColor.z > 0.5) {
		FragColor = vec4(getSensorPicture(uv), 1);
		return;
	}

	vec4 labels = vec4(0);

	#if LABELS_ENABLED == 1
		labels = texture(tLabels, uv);

		float bordersSDF = roundedBoxSDF(vUv * resolution - resolution * 0.5, resolution * 0.5, 100.);
		labels.a *= smoothstep(0., -100., bordersSDF);
	#endif

	vec3 sceneColor = LINEARtoSRGB(texture(tHDR, uv).rgb);
	vec3 sceneWithLabelsColor = mix(sceneColor, labels.rgb, labels.a);

	vec3 withSlippyMap = mix(sceneWithLabelsColor, texture(tSlippyMap, uv).rgb, slippyMapFactor);

	FragColor = vec4(withSlippyMap, 1);
}