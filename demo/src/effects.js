// אפקטים של המצלמה: שלב "פוסט־פרוססינג" של Cesium – שיידר שרץ על כל פיקסל בתמונה הסופית.
// mode: 0 רגיל, 2 תרמי לבן־חם, 3 תרמי שחור־חם (1 – שחור־לבן רגיל – הוסר, לא שימושי)

const FRAG = /* glsl */ `
uniform sampler2D colorTexture;
uniform float mode;
uniform float contrast;
uniform float noiseAmt;
uniform float blurPx;
in vec2 v_textureCoordinates;

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

// Sensor resolution: low-pass the rendered picture down to about resPx pixels across (a real sensor has far
// fewer pixels than the screen), plus the extra "blur" setting. 5x5 Gaussian taps.
uniform float resPx;
vec3 sampleBlur(vec2 uv) {
  float cell = resPx > 0.0 ? czm_viewport.z / resPx : 0.0; // screen pixels per sensor pixel
  float r = max(cell * 0.55, blurPx);
  if (r <= 0.3) return texture(colorTexture, uv).rgb;
  vec2 px = r / czm_viewport.zw;
  vec3 c = vec3(0.0);
  float wsum = 0.0;
  for (int i = -2; i <= 2; i++) {
    for (int j = -2; j <= 2; j++) {
      float w = exp(-float(i * i + j * j) / 4.0);
      c += texture(colorTexture, uv + vec2(float(i), float(j)) * px * 0.5).rgb * w;
      wsum += w;
    }
  }
  return c / wsum;
}

void main() {
  vec2 uv = v_textureCoordinates;
  vec3 c = sampleBlur(uv);
  float lum = dot(c, vec3(0.299, 0.587, 0.114));
  vec3 outc;

  if (mode < 0.5) {
    outc = (c - 0.5) * (0.6 + 0.4 * contrast) + 0.5;
  } else {
    // "חום" מזויף: משטחים בהירים (גגות, אספלט חשוף לשמש) חמים,
    // צמחייה (הרבה ירוק) ומים (הרבה כחול) קרים יותר.
    float veg = clamp((c.g - max(c.r, c.b)) * 4.0, 0.0, 1.0);
    float water = clamp((c.b - c.r) * 3.0 + (c.b - c.g) * 2.0, 0.0, 1.0); // ים/מים: כחול יותר מאדום
    float warmth = clamp((c.r - c.b) * 1.5, 0.0, 1.0); // אדמה/גגות אדומים
    float heat = lum * 0.75 + warmth * 0.25 - veg * 0.35 - water * 0.6;
    heat = (heat - 0.45) * contrast + 0.5;
    if (mode > 2.5) heat = 1.0 - heat; // שחור־חם
    outc = vec3(clamp(heat, 0.0, 1.0));
    // הצללה כהה בפינות (vignette) כמו בעדשה תרמית
    vec2 d = uv - 0.5;
    outc *= 1.0 - dot(d, d) * 0.6;
  }

  // רעש וידאו שמשתנה בכל פריים
  float n = hash(uv * czm_viewport.zw + vec2(czm_frameNumber * 1.7, czm_frameNumber * 0.3)) - 0.5;
  outc += n * noiseAmt * 2.0;

  out_FragColor = vec4(clamp(outc, 0.0, 1.0), 1.0);
}
`;

export function createEffectStage(Cesium, settings) {
  return new Cesium.PostProcessStage({
    fragmentShader: FRAG,
    uniforms: {
      mode: () => settings.mode,
      contrast: () => settings.contrast,
      noiseAmt: () => settings.noise,
      blurPx: () => settings.blur,
      resPx: () => settings.resPx || 0,
    },
  });
}
