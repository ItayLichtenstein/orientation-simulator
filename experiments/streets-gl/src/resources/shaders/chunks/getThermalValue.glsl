#define GLASS_SHADE 0.480
#define GLASS_SUN 0.680
// How warm a surface looks around noon, 0 = cold and dark, 1 = hot and bright. Each material gets its own even level, and
// the photo adds the fine details on top of it: only how a dot differs from the place around it, so that shade and stains
// of the photo do not turn into cold holes.
// place: r = a random number per building, g = window (walls), red tiles (roofs) or plants (ground), b = usual brightness, and on
// walls how warm this part of the wall is (0.5 = as the whole wall, 0 = not known)
float getPhotoBrightness(float value) {
	return value * (1. + 0.65 * smoothstep(0.25, 0.56, value)); // undoes the toning down in sampleAerialPhoto
}

float getThermalValue(float id, vec3 place, vec3 photo, float sunlight, float shadow, float occlusion, float up, float distanceToCamera) {
	float brightness = getPhotoBrightness(dot(photo, vec3(0.3, 0.59, 0.11)));
	float usual = getPhotoBrightness(place.b);
	float fine = brightness - usual;
	fine *= thermal2.y / (1. + 1.2 * abs(fine)); // strong differences are softened, without flat stains
	float broad = (0.42 - clamp(usual, 0.2, 0.7)) * thermal2.y; // dark things in the sun are warmer
	float random = (place.r - 0.5) * thermal2.y;
	float shade = thermal2.z;
	float shaded = (1. - shadow) * shade;
	float dark = smoothstep(0.16, 0.05, usual) * shade; // shade that is part of the photo itself
	float value = 0.5;

	if (id == THERMAL_GROUND || id == THERMAL_PAVING || id == THERMAL_RUBBLE) {
		value = thermal0.w + broad * 0.20 - fine * 0.42; // paving (squares, parking lots) is ground: no patch of its own
		value = mix(value, thermal1.z + 0.11 + fine * 0.30, place.g);
		value -= dark * 0.05 + shaded * 0.05;

		if (id == THERMAL_RUBBLE) {
			// A pile of rubble is a little warmer than the ground around it (broken concrete holds the heat), with a soft
			// hint of its slopes: toward the sun a little warmer still
			value += 0.08 + (sunlight - shadow * max(-CSMLightDirectionAndIntensity.y, 0.)) * 0.16;
		}
	} else if (id == THERMAL_ROAD) {
		// Asphalt is one even warm band. The marks and the cars are only a little different
		value = thermal0.z + broad * 0.08 - fine * 0.26;
		value = mix(value, thermal1.z + 0.16, place.g * 0.45);
		value -= dark * 0.04 + shaded * 0.07;
	} else if (id == THERMAL_ROOF) {
		// A roof keeps the heat level of a roof (concrete and whitewash; red tiles warmer, more so toward the sun), as a
		// thermal camera sees it, and takes from the photo only its details: how each dot differs from the roof right
		// around it (parapets, stains, things standing on it). Not the brightness of the photo itself. The details are
		// turned over, dark in the photo is light here: what stands dark on a light roof (solar panels, water heaters)
		// comes out warm, as in a thermal camera
		float detail = -clamp(brightness - usual, -0.35, 0.35) * 0.62 * thermal2.y;
		value = mix(thermal0.x - 0.04, thermal0.y, place.g) + detail;
		value += (sunlight - 0.65) * (up < 0.98 ? 0.30 : 0.10) + random * 0.08;
		value -= shaded * 0.05;
	} else if (id == THERMAL_WALL) {
		value = thermal1.x + (sunlight * 0.23 - 0.10) * shade + random * 0.10;
		value += (place.b > 0. ? place.b - 0.5 : 0.) * thermal2.y; // parts of the wall, see extruded.frag
		// Seen from above, a window mirrors the street and not the cold sky: a little cooler than a wall in the sun, and hardly
		// different from a wall in the shade
		value = mix(value, thermal1.y - 0.03 + sunlight * 0.06, place.g * mix(GLASS_SHADE, GLASS_SUN, smoothstep(0.05, 0.45, sunlight)));
	} else if (id == THERMAL_GLASS) {
		value = thermal1.y - 0.03 + sunlight * 0.06;
	} else if (id == THERMAL_METAL) {
		value = 0.20 + sunlight * 0.10; // reflects the cold sky
	} else if (id == THERMAL_TREE) {
		// The sunny side and the clumps of leaves are seen
		value = thermal1.z + 0.01 + sunlight * 0.07 + (brightness - 0.16) * 0.28 * thermal2.y;
	} else if (id == THERMAL_WATER) {
		value = thermal1.w;
	}

	value *= mix(0.88, 1., occlusion);

	// Air between the camera and the ground washes the differences out
	value = mix(0.42, value, exp(-distanceToCamera / 22000.));

	// Far ground fades into the sky at the horizon, which also hides where the photo ends
	value = mix(value, thermal2.x * 1.1, smoothstep(12000., 36000., distanceToCamera));

	return clamp(value, 0.02, 0.98);
}
