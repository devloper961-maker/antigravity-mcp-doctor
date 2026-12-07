/**
 * Secret handling for terminal output.
 *
 * `check`/`convert` are read-only, but printing a config to stdout copies any
 * literal token into the terminal, shell history and scrollback. Values are
 * masked by default; `--show-secrets` opts out.
 */

const TOKEN_PATTERNS = [
  [/\b(Bearer)\s+[A-Za-z0-9._~+/=-]{8,}/gi, "$1 <redacted>"],
  [/\bgh[pousr]_[A-Za-z0-9]{16,}\b/g, "gh*_<redacted>"],
  [/\bsk-[A-Za-z0-9_-]{12,}\b/g, "sk-<redacted>"],
  [/\bsk_(?:live|test)_[A-Za-z0-9]{8,}\b/g, "sk_*_<redacted>"],
  [/\bAIza[0-9A-Za-z_-]{20,}\b/g, "AIza<redacted>"],
  [/\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g, "xox*-<redacted>"],
  [/\beyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\b/g, "<jwt redacted>"],
  [/\b[A-Fa-f0-9]{40,}\b/g, "<hex redacted>"],
];

const SECRET_KEY = /authorization|api[-_]?key|(?:^|[-_])key$|token|secret|password|passwd|credential|cookie|session[-_]?id/i;

export function redact(text) {
  let output = String(text ?? "");
  for (const [pattern, replacement] of TOKEN_PATTERNS) output = output.replace(pattern, replacement);
  return output;
}

export function isSecretKey(key) {
  return SECRET_KEY.test(key);
}

/**
 * Deep-copy a config with secret-looking values replaced. Keys are kept so the
 * shape stays readable; only the values disappear.
 */
export function maskConfig(value, { maskAllValues = false } = {}) {
  if (Array.isArray(value)) return value.map((item) => maskConfig(item, { maskAllValues }));
  if (value === null || typeof value !== "object") return value;

  const entries = Object.entries(value).map(([key, item]) => {
    const masked =
      typeof item === "string" &&
      (isSecretKey(key) || maskAllValues) &&
      item.length > 0
        ? "<redacted>"
        : maskConfig(item, { maskAllValues });
    return [key, masked];
  });
  return Object.fromEntries(entries);
}

/** Mask env/header values only - structure and non-secret settings stay visible. */
export function maskSecretsInConfig(config) {
  if (config === null || typeof config !== "object") return config;
  const entries = Object.entries(config).map(([name, server]) => {
    if (server === null || typeof server !== "object") return [name, server];
    const fields = Object.entries(server).map(([field, value]) => {
      if ((field === "env" || field === "headers") && value && typeof value === "object") {
        return [field, maskConfig(value)];
      }
      if (field === "serverUrl" && typeof value === "string" && value.includes("@")) {
        const safe = value.replace(/\/\/[^/@]+@/, "//<redacted>@");
        return [field, safe];
      }
      return [field, value];
    });
    return [name, Object.fromEntries(fields)];
  });
  return Object.fromEntries(entries);
}
