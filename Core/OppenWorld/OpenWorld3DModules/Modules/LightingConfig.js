// Configuración central de iluminación para el motor 3D.
// Los colores se convierten a THREE.Color dentro del renderizador.

export const DEFAULT_LIGHTING_KEYS = [
    {
        hour: 0, ambient: 0.18, sun: 0,
        ambientColor: "#24304b", groundColor: "#10182b",
        sunColor: "#34466c", skyColor: "#07101f", skyMix: 1
    },
    {
        hour: 8, ambient: 0.28, sun: 1.5,
        ambientColor: "#cfe4ff", groundColor: "#8fa860",
        sunColor: "#ffe6bf", skyColor: "#8cc8f0", skyMix: 0
    },
    {
        hour: 12, ambient: 0.30, sun: 1.6,
        ambientColor: "#d6e8ff", groundColor: "#9bb668",
        sunColor: "#fff6e0", skyColor: "#6dbcf5", skyMix: 0
    },
    {
        hour: 15, ambient: 0.28, sun: 1.5,
        ambientColor: "#d6e4f5", groundColor: "#92a862",
        sunColor: "#ffeac2", skyColor: "#78b8e8", skyMix: 0.05
    },
    {
        hour: 17, ambient: 0.22, sun: 1.0,
        ambientColor: "#f2c9b0", groundColor: "#7d6a4a",
        sunColor: "#ffab6b", skyColor: "#e0a27a", skyMix: 0.45
    },
    {
        hour: 19, ambient: 0.22, sun: 0.05,
        ambientColor: "#596b91", groundColor: "#202c48",
        sunColor: "#7186c2", skyColor: "#17233e", skyMix: 1
    },
    {
        hour: 21, ambient: 0.22, sun: 0,
        ambientColor: "#34415e", groundColor: "#141e34",
        sunColor: "#465a86", skyColor: "#0b1428", skyMix: 1
    },
    {
        hour: 24, ambient: 0.18, sun: 0,
        ambientColor: "#24304b", groundColor: "#10182b",
        sunColor: "#34466c", skyColor: "#07101f", skyMix: 1
    }
];

const warmKeys = DEFAULT_LIGHTING_KEYS.map((key) => {
    const isNight = key.hour === 0 || key.hour >= 19;
    const isEvening = key.hour === 17;
    return {
        ...key,
        ambient: isNight ? key.ambient : (isEvening ? 0.20 : 0.24),
        sun: isNight ? key.sun : (isEvening ? 2.1 : 3.0),
        ambientColor: isNight ? key.ambientColor : "#fff0d6",
        groundColor: isNight ? key.groundColor : "#6f4632",
        sunColor: isNight ? key.sunColor : "#ffc48a"
    };
});

export const LIGHTING_PRESETS = {
    realistic: {
        exposure: 0.85,
        toneMapping: "aces",
        environmentIntensity: 0.20,
        ambientIntensity: 0.28,
        sunIntensity: 1.6,
        baseAmbientIntensity: 0.28,
        baseSunIntensity: 1.6,
        fillIntensity: 0.12,
        nightEnvironmentIntensity: 0.08,
        nightFillIntensity: 0.08,
        characterDayIntensity: 0.15,
        characterNightIntensity: 1.0,
        characterDayDistance: 7,
        characterNightDistance: 5,
        keys: DEFAULT_LIGHTING_KEYS
    },
    warm: {
        exposure: 0.95,
        // Neutral preserves warm saturation better than ACES, which can wash
        // bright skin and clothing into a flat pastel image.
        toneMapping: "neutral",
        environmentIntensity: 0.12,
        ambientIntensity: 0.24,
        sunIntensity: 3.0,
        baseAmbientIntensity: 0.24,
        baseSunIntensity: 3.0,
        fillIntensity: 0.05,
        nightEnvironmentIntensity: 0.06,
        nightFillIntensity: 0.06,
        characterDayIntensity: 0.40,
        characterNightIntensity: 1.0,
        characterDayDistance: 7,
        characterNightDistance: 5,
        characterColor: "#ffe2b8",
        ambientColor: "#fff0d6",
        groundColor: "#6f4632",
        sunColor: "#ffc48a",
        fillColor: "#ffe0c2",
        keys: warmKeys
    }
};

/**
 * Combina un preset con valores personalizados. Una lista de keys propia
 * permite definir el ciclo día/noche sin modificar el motor.
 * @param {object} [config]
 */
export function resolveLightingConfig(config = {}) {
    const source = config ?? {};
    const preset = LIGHTING_PRESETS[source.preset] ?? LIGHTING_PRESETS.realistic;
    const keys = Array.isArray(source.keys) && source.keys.length > 0
        ? source.keys
        : preset.keys;

    return {
        ...preset,
        ...source,
        keys
    };
}
