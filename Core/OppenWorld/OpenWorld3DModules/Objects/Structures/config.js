export function mergeConfig(base, over) {
    const out = { ...base };
    for (const [k, v] of Object.entries(over ?? {})) {
        if (v === undefined) continue;
        const b = base?.[k];
        const isObj = (o) => o && typeof o === "object" && !Array.isArray(o);
        out[k] = isObj(v) && isObj(b) ? mergeConfig(b, v) : v;   // arrays y primitivos reemplazan
    }
    return out;
}