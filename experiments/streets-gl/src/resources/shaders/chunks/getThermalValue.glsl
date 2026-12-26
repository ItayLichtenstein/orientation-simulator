#define GLASS_SHADE 0.480
#define GLASS_SUN 0.680
// How warm a surface looks around noon to a cooled thermal camera (white hot), 0 = cold and dark, 1 = hot and bright.
// What is bright in the sun is bright here, shade is cooler. A material has its own level, and the photo gives the
// differences inside it: in full how a dot differs from the place around it, and weaker how the place differs from others.
// place: r = a random number per building, g = window (walls), red tiles (roofs) or plants (ground), b = usual brightness, and on
// walls 1 in Tel Aviv, see WALL_SUN_COOLER_TEL_AVIV
float getPhotoBrightness(float value) {
	return value * (1. + 0.65 * smoothstep(0.25, 0.56, value)); // undoes the toning down in sampleAerialPhoto
}

#define ROOF_LEVEL .54 // nearly the same for all roofs, whatever their colour in the photo: each stands out from the ground around it
#define ROOF_TILES .09
#define ROOF_WIDE .62 // strength and limit of the wide stains of the photo, dark = hot
#define ROOF_WIDE_MOST .24
#define ROOF_FLOOR .45 // the wide stains stay above this, and so above the ground
#define ROOF_FLOOR_SHADE .06 // how much lower that is in the shade
#define ROOF_FINE .95 // strength of the small things and the limits of how much brighter and darker they are
#define ROOF_FINE_HOTTER .30
#define ROOF_FINE_COOLER .28
#define ROOF_SHADE .28 // the shade of the engine on a roof is black in the photo too: it must not turn into light
#define ROOF_LOW .12
#define ROOF_HIGH .92
#define PHOTO_HARSH .80 // see harsh: this share of the differences in the ground
#define WALL_SHADE .338
#define WALL_SUN .50
#define WALL_SUN_COOLER .17 // a wall in the sun is darker than the roof above it, its windows as well
#define WALL_SUN_COOLER_TEL_AVIV .04 // there the walls are paler and got the grey of the roofs: the edge of the roof was lost
#define WALL_SHADE_FLOOR .20 // a wall in the shade still gets heat from the sky and the ground: apart from the shaded ground at its foot
#define WALL_USUAL .52
#define TREE_LEVEL .12
#define TREE_SHADE .505
#define TREE_SUN .32
#define GROUND_LEVEL .335 // low and calm, so that the roofs stand out
#define GROUND_BROAD .22
#define GROUND_USUAL .47
#define GROUND_FINE .50
#define GROUND_LOW .108
#define GROUND_LOW_HARSH .138
#define GROUND_HIGH .50
#define ROAD_HIGH .57
#define ROAD_HIGH_HARSH .10 // added to it, see harsh
#define GROUND_SHADE .225 // in the shade the ground is even: what was bright in the sun is hardly brighter there
#define GROUND_SHADE_PHOTO .074
#define ROAD_HARSH .13 // see harsh: a road is warmer than the ground, more even, and is followed through the shade
#define ROAD_HARSH_PHOTO .45
#define ROAD_HARSH_SHADE .04
#define THING_LEVEL .204
#define WATER_LEVEL .24
#define GREENHOUSE_LEVEL .36 // a thin film holds no heat: close to the air and the ground, not to a roof
#define GREENHOUSE_ARCH .045 // the ridge is warmer, the valley between two tunnels cooler
#define GREENHOUSE_SUN .22

// Bends the value towards the ends softly, so that nothing inside a place becomes plain black or white
float bendThermal(float value, float low, float high) {
	float middle = (low + high) * 0.5;
	float half_ = (high - low) * 0.5;
	return middle + half_ * tanh((value - middle) / half_);
}

// A roof in the negative of its photo, as a real camera often sees it: dark concrete and tar are hot, white paint is cool.
// The wide stains of the photo have a soft floor above the ground. The small things on the roof are added after it, so none of them is cut
const vec2 ROOF_PLACES[6] = vec2[](vec2(0.95534, 0.29552), vec2(-0.95533, -0.29553), vec2(0.31043, 1.36515), vec2(-0.31042, -1.36515), vec2(-1.32048, 1.22325), vec2(1.32049, -1.22324)); // around a dot, meters
float getRoofValue(vec3 place, float calm, float warmer, float shaded, float distanceToCamera) {
	vec2 size = vec2(textureSize(tColor, 0));
	// One meter in the picture, along the ground and away from the camera
	vec2 meter = size.y / (distanceToCamera * projectionMatrixInverse[1][1] * 2.) * vec2(1., max(abs(viewMatrix[1].z), 0.2)) / size;
	vec2 near = vec2(calm, 1.); // sum, count

	// Six places of the photo 1 to 1.8 m away, on this roof only
	for (int i = 0; i < 6; i++) {
		vec2 uv = vUv + ROOF_PLACES[i] * meter;

		if (abs(textureLod(tGlow, uv, 0.).r - place.r) < 0.003 && decodeThermalClass(textureLod(tRoughnessMetalness, uv, 0.).y) == THERMAL_ROOF) {
			near += vec2(getPhotoBrightness(dot(textureLod(tColor, uv, 0.).rgb, vec3(0.3, 0.59, 0.11))), 1.);
		}
	}

	near.x /= near.y;
	float wide = ROOF_WIDE * (getPhotoBrightness(place.b) - near.x);
	float value = ROOF_LEVEL + ROOF_WIDE_MOST * tanh(wide / ROOF_WIDE_MOST) + warmer - shaded * ROOF_SHADE;
	float low = ROOF_FLOOR - ROOF_FLOOR_SHADE * shaded;
	value = low + 0.05 * log(1. + exp((value - low) / 0.05)); // a soft max()
	float fine = ROOF_FINE * (near.x - calm);
	float most = fine > 0. ? ROOF_FINE_HOTTER : ROOF_FINE_COOLER;
	return bendThermal(value + most * tanh(fine / most), ROOF_LOW, ROOF_HIGH);
}

// calm = brightness of the photo without its grain, see getCalmBrightness
float getThermalValue(float id, vec3 place, vec3 photo, float calm, float sunlight, float shadow, float occlusion, float up, float distanceToCamera) {
	float detail = thermal2.y;
	float shade = thermal2.z;
	float harsh = thermal2.w; // 1 = the photo of this area has a low sun and rubble: full of black spots that are not cold things
	float usual = getPhotoBrightness(place.b);
	float fine = calm - usual;
	float shaded = (1. - shadow) * shade;
	float value = 0.5;

	if (id == THERMAL_ROOF) {
		float warmer = place.g * ROOF_TILES + (sunlight - 0.74) * (up < 0.98 ? 0.30 : 0.10) * shade;
		value = getRoofValue(place, calm, warmer, shaded, distanceToCamera);
	} else if (id == THERMAL_WALL) {
		// The colour of the wall as the sun lights it, with its windows and balconies
		float sun = pow(mix(0.5, max(sunlight, 0.0001), min(shade, 1.)), 1.1); // the square of the power .55
		sun = sqrt(sqrt(sun * sun + WALL_SHADE_FLOOR * WALL_SHADE_FLOOR * WALL_SHADE_FLOOR * WALL_SHADE_FLOOR)); // a soft max()
		float lit = pow(calm, 0.70) * (WALL_SHADE + WALL_SUN * sun);
		value = 0.40 + (thermal1.x - 0.42) + 1.05 * (lit - WALL_USUAL) * detail + (place.r - 0.5) * 0.04 - mix(WALL_SUN_COOLER, WALL_SUN_COOLER_TEL_AVIV, place.b) * (sun - WALL_SHADE_FLOOR);
		value = bendThermal(value, 0.09, 0.72);
	} else if (id == THERMAL_GLASS) {
		value = 0.20 + (thermal1.y - 0.26) + sunlight * 0.06;
	} else if (id == THERMAL_METAL) {
		value = 0.20 + sunlight * 0.10; // reflects the cold sky
	} else if (id == THERMAL_GREENHOUSE) {
		// place.g = 0 on the ridge, 1 in a valley, 0.5 on a wall
		value = GREENHOUSE_LEVEL + GREENHOUSE_ARCH * (1. - 2. * smoothstep(0., 1., place.g)) + (place.r - 0.5) * 0.03;
		value += (0.16 * (usual - GROUND_USUAL) + 0.25 * fine) * detail + (sunlight - 0.74) * GREENHOUSE_SUN * shade - shaded * 0.08;
		value = bendThermal(value, 0.13, 0.76);
	} else if (id == THERMAL_TREE) {
		value = TREE_LEVEL + (thermal1.z - 0.26) + (pow(calm, 0.47) * (TREE_SHADE + TREE_SUN * mix(0.6, sunlight, min(shade, 1.))) - 0.15) * 0.70 * detail;
	} else if (id < 0.5) {
		// A thing in the street without a class (a bus stop, a crane): lighter than the ground, by its own colour
		value = bendThermal(THING_LEVEL + 0.63 * calm * detail, 0.17, 0.76);
		value = mix(value, GROUND_SHADE + GROUND_SHADE_PHOTO * calm, clamp(shaded, 0., 1.));
	} else {
		float road = id == THERMAL_ROAD ? harsh : 0.;
		value = GROUND_LEVEL + (GROUND_BROAD * (usual - GROUND_USUAL) + GROUND_FINE * fine * mix(1., PHOTO_HARSH, harsh)) * detail * mix(1., ROAD_HARSH_PHOTO, road);

		if (id == THERMAL_ROAD) {
			value += thermal0.z - 0.63 + ROAD_HARSH * harsh;
		} else {
			value += thermal0.w - 0.5;
		}
		if (id == THERMAL_RUBBLE) {
			value += (sunlight - shadow * max(-CSMLightDirectionAndIntensity.y, 0.)) * 0.16;
		}

		value = bendThermal(value, mix(GROUND_LOW, GROUND_LOW_HARSH, harsh), id == THERMAL_ROAD ? ROAD_HIGH + ROAD_HIGH_HARSH * harsh : GROUND_HIGH);
		value = mix(value, GROUND_SHADE + GROUND_SHADE_PHOTO * calm + ROAD_HARSH_SHADE * road, clamp(shaded, 0., 1.));

		if (id == THERMAL_WATER) {
			// The map knows the water, not the shades of green in it. Its outline is rough: sand stays sand, and surf is seen a little
			float water = WATER_LEVEL + (thermal1.w - 0.14) + 0.10 * (calm - 0.25) * detail;
			value = mix(water, value, smoothstep(0.42, 0.56, calm));
		}
	}

	value *= mix(0.88, 1., occlusion);

	// Air between the camera and the ground washes the differences out
	value = mix(0.42, value, exp(-distanceToCamera / 22000.));

	// Far ground fades into the sky at the horizon, which also hides where the photo ends
	value = mix(value, thermal2.x * 1.1, smoothstep(12000., 36000., distanceToCamera));

	return clamp(value, 0.02, 0.98); // the camera turns it into a picture, see screen.frag
}
