#define GLASS_SHADE 0.480
#define GLASS_SUN 0.680
// How warm a surface looks around noon to a cooled thermal camera (white hot), 0 = cold and dark, 1 = hot and bright.
// What is bright in the sun is bright here, shade is cooler. A material has its own level, and the photo gives the
// differences inside it: in full how a dot differs from the place around it, and weaker how the place differs from others.
// place: r = a random number per building, g = window (walls), red tiles (roofs) or plants (ground), b = usual brightness, and on
// walls how warm this part of the wall is (0.5 = as the whole wall, 0 = not known)
float getPhotoBrightness(float value) {
	return value * (1. + 0.65 * smoothstep(0.25, 0.56, value)); // undoes the toning down in sampleAerialPhoto
}

#define ROOF_LEVEL .313
#define ROOF_TILES .02
#define ROOF_BROAD .56
#define ROOF_USUAL .50
#define ROOF_FINE 1.30
#define ROOF_DARK .90 // shade of things on the roof: cooler, but it does not swallow what lies in it
#define ROOF_LOW .175
#define ROOF_LOW_HARSH .27
#define PHOTO_HARSH .80 // see harsh: this share of the differences inside a roof and in the ground
#define WALL_SHADE .30
#define WALL_SUN .69
#define WALL_SHADE_FLOOR .20 // a wall in the shade still gets heat from the sky and the ground: apart from the shaded ground at its foot
#define WALL_USUAL .52
#define TREE_LEVEL .12
#define TREE_SHADE .505
#define TREE_SUN .32
#define GROUND_LEVEL .397
#define GROUND_BROAD .41
#define GROUND_USUAL .47
#define GROUND_FINE .63
#define GROUND_LOW .17
#define GROUND_LOW_HARSH .20
#define GROUND_SHADE .225 // in the shade the ground is even: what was bright in the sun is hardly brighter there
#define GROUND_SHADE_PHOTO .074
#define ROAD_HARSH .13 // see harsh: a road is warmer than the ground, more even, and is followed through the shade
#define ROAD_HARSH_PHOTO .45
#define ROAD_HARSH_SHADE .04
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
		value = ROOF_LEVEL + (thermal0.x - 0.6) + place.g * (thermal0.y - 0.76 + ROOF_TILES);
		value += (ROOF_BROAD * (usual - ROOF_USUAL) + (fine > 0. ? ROOF_FINE : ROOF_DARK) * fine * mix(1., PHOTO_HARSH, harsh)) * detail;
		value += (sunlight - 0.74) * (up < 0.98 ? 0.30 : 0.10) * shade - shaded * 0.08;
		value = bendThermal(value, mix(ROOF_LOW, ROOF_LOW_HARSH, harsh), 0.92);
	} else if (id == THERMAL_WALL) {
		// The colour of the wall as the sun lights it, with its windows and balconies
		float sun = pow(mix(0.5, max(sunlight, 0.0001), min(shade, 1.)), 1.1); // the square of the power .55
		sun = sqrt(sqrt(sun * sun + WALL_SHADE_FLOOR * WALL_SHADE_FLOOR * WALL_SHADE_FLOOR * WALL_SHADE_FLOOR)); // a soft max()
		float lit = pow(calm, 0.70) * (WALL_SHADE + WALL_SUN * sun);
		value = 0.40 + (thermal1.x - 0.42) + 1.05 * (lit - WALL_USUAL) * detail + (place.r - 0.5) * 0.04;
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

		value = bendThermal(value, mix(GROUND_LOW, GROUND_LOW_HARSH, harsh), 0.76);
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
