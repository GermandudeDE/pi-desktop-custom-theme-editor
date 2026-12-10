"use strict";

/**
 * PI-Desktop Theme Creator backend.
 * View channel: window.pluginBridge.invoke("tc.*", payload) -> onPanelInvoke.
 * Host theme API: pi.themes.upsert({ id, label, base, css }) + pi.app.setTheme(id).
 */
const fs = require("node:fs/promises");
const path = require("node:path");
const crypto = require("node:crypto");
const SETTINGS_KEY = "themeCreator";
const MAX_LIBRARY = 50;
const MAX_CSS_BYTES = 48 * 1024;
const MAX_BLUR = 60;
const AXIS_BLUR_DEFAULTS = Object.freeze({ strength: 0, angle: 180 });
const IMAGE_OPTION_DEFAULTS = Object.freeze({ opacity: 0.65, color: "", crop: null, blur: 0, axisBlur: AXIS_BLUR_DEFAULTS, frost: 0, frostStrength: 100, frostMode: "panels", frostFollow: true, frostBand: 18, gradient: null, frostOpacity: 100, frostFeather: 0 });
const COLOR = /^#[0-9a-fA-F]{6}$/;
const TOKEN_NAMES = [
  "background", "surface", "surfaceAlt", "text", "textMuted", "border",
  "accent", "accentText", "success", "warning", "danger",
];
const IMAGE_NAMES = ["background", "sidebar"];
// Tokens that paint a background; only these lose alpha when "panel opacity" is used.
const PANEL_TOKENS = ["background", "surface", "surfaceAlt"];
const IMAGE_LOOK_DEFAULTS = Object.freeze({ brightness: 100, contrast: 100, saturate: 100 });
const IMAGE_EDGE_DEFAULTS = Object.freeze({ width: 0, color: "", alpha: 100, offset: 8 });
const TOKEN_ALPHA_DEFAULTS = Object.freeze(
  Object.fromEntries(["background", "surface", "surfaceAlt", "text", "textMuted", "border",
    "accent", "accentText", "success", "warning", "danger"].map((name) => [name, 100])),
);
const GLASS_KEYS = ["pane", "topbar", "sidebar"];
const IMAGE_DATA_URI = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=\r\n]+)$/;
function fail(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}

function asObject(value) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}

function cleanText(value, max, fallback = "") {
  const text = String(value ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").trim();
  return (text || fallback).slice(0, max);
}

function themeId(value) {
  const slug = cleanText(value, 64)
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .replace(/^[^a-z]+/, (prefix) => `t-${prefix}`)
    .slice(0, 64);
  return slug || "custom-theme";
}

function parseImageMap(input, label) {
  const source = asObject(input);
  const result = {};
  for (const name of IMAGE_NAMES) {
    const value = String(source[name] ?? "");
    if (!value) { result[name] = ""; continue; }
    const match = IMAGE_DATA_URI.exec(value);
    if (!match || value.length > 2_500_000) {
      throw fail("INVALID_IMAGE", `${name} ${label} must be an inline PNG, JPEG, or WebP data URI under 2.5 MB.`);
    }
    result[name] = value;
  }
  return result;
}

function validateTheme(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw fail("INVALID_THEME", "Theme must be an object.");
  }
  const source = asObject(input);
  const tokenInput = asObject(source.tokens);
  const appearance = asObject(source.appearance);
  const images = parseImageMap(source.images, "image");
  const frostImages = parseImageMap(source.frostImages, "blurred image");
  const sources = parseImageMap(source.sources, "source image");
  const bakeVersionInput = Number(source.bakeVersion);
  const bakeVersion = Number.isInteger(bakeVersionInput) && bakeVersionInput > 0 ? Math.min(bakeVersionInput, 100000) : 0;
  const optionInput = asObject(source.imageOptions);
  const imageOptions = {};
  for (const name of IMAGE_NAMES) imageOptions[name] = normalizeImageOptions(optionInput[name], name);
  const tokenAlphaInput = asObject(source.tokensAlpha);
  const tokensAlpha = {};
  for (const name of TOKEN_NAMES) tokensAlpha[name] = clampInt(tokenAlphaInput[name], 0, 100, 100);
  const glassInput = asObject(source.glass);
  const glass = {};
  for (const key of GLASS_KEYS) {
    const value = glassInput[key];
    glass[key] = value === null || value === undefined || value === "" ? null : clampInt(value, 0, 100, null);
  }
  const tokens = {};
  for (const name of TOKEN_NAMES) {
    const color = String(tokenInput[name] ?? "").trim();
    if (!COLOR.test(color)) throw fail("INVALID_COLOR", `${name} must be a #rrggbb color.`);
    tokens[name] = color.toLowerCase();
  }
  const fontSize = Number(appearance.fontSize);
  const radius = Number(appearance.radius);
  // The editor's font-size control spans 10..24, so the backend must accept the whole
  // range; a narrower bound here rejects a theme the UI just called valid.
  if (!Number.isFinite(fontSize) || fontSize < 10 || fontSize > 24) {
    throw fail("INVALID_APPEARANCE", "Font size must be between 10 and 24 px.");
  }
  if (!Number.isFinite(radius) || radius < 0 || radius > 28) {
    throw fail("INVALID_APPEARANCE", "Corner radius must be between 0 and 28 px.");
  }
  const fontFamily = cleanText(appearance.fontFamily, 240, "-apple-system, BlinkMacSystemFont, Segoe UI, system-ui, sans-serif")
    .replace(/[;{}<>\\]/g, "");
  const seeThrough = clampInt(source.seeThrough, 0, 100, 0);
  const customCss = String(source.customCss ?? "").replace(/\r\n/g, "\n").trim();
  if (Buffer.byteLength(customCss, "utf8") > MAX_CSS_BYTES) {
    throw fail("CSS_TOO_LARGE", `Custom CSS must be at most ${MAX_CSS_BYTES} bytes.`);
  }
  validateCustomCss(customCss);
  return {
    id: themeId(source.id),
    name: cleanText(source.name, 80, "Custom Theme"),
    description: cleanText(source.description, 500),
    mode: source.mode === "light" ? "light" : "dark",
    tokens,
    tokensAlpha,
    glass,
    appearance: {
      fontFamily,
      fontSize,
      radius,
      shadow: appearance.shadow !== false,
    },
    images,
    frostImages,
    sources,
    bakeVersion,
    imageOptions,
    seeThrough,
    customCss,
  };
}

function normalizeImageOptions(input, name) {
  const value = asObject(input);
  const opacityInput = Number(value.opacity);
  const opacity = Number.isFinite(opacityInput) ? Math.min(1, Math.max(0, opacityInput)) : IMAGE_OPTION_DEFAULTS.opacity;
  const colorInput = String(value.color ?? "").trim();
  let color = "";
  if (colorInput) {
    if (!COLOR.test(colorInput)) {
      throw fail("INVALID_IMAGE_OPTIONS", `${name} backdrop color must be a #rrggbb color.`);
    }
    color = colorInput.toLowerCase();
  }
  const cropInput = value.crop;
  let crop = null;
  if (cropInput && typeof cropInput === "object" && !Array.isArray(cropInput)) {
    const x = Number(cropInput.x);
    const y = Number(cropInput.y);
    const w = Number(cropInput.w);
    const h = Number(cropInput.h);
    if (![x, y, w, h].every(Number.isFinite) || x < 0 || y < 0 || w <= 0.01 || h <= 0.01 || x + w > 1.0001 || y + h > 1.0001) {
      throw fail("INVALID_IMAGE_OPTIONS", `${name} cutout must stay inside the image.`);
    }
    crop = { x: round4(x), y: round4(y), w: round4(w), h: round4(h) };
  }
  return {
    opacity: Math.round(opacity * 100) / 100,
    color,
    crop,
    blur: normalizeBlur(value.blur),
    frost: normalizeBlur(value.frost),
    frostStrength: normalizePercent(value.frostStrength),
    frostMode: normalizeFrostMode(value.frostMode),
    frostFollow: value.frostFollow !== false,
    frostBand: normalizeBand(value.frostBand),
    gradient: normalizeGradient(value.gradient, name),
    frostOpacity: normalizePercent(value.frostOpacity),
    frostFeather: clampInt(value.frostFeather, 0, 120, 0),
    axisBlur: normalizeAxisBlur(value.axisBlur),
    look: normalizeLook(value.look),
    frostLook: normalizeLook(value.frostLook),
    edge: normalizeEdge(value.edge, name),
  };
}

function normalizeBlur(input) {
  const value = Number(input);
  if (!Number.isFinite(value)) return 0;
  return Math.round(Math.min(MAX_BLUR, Math.max(0, value)));
}

function normalizePercent(input) {
  const value = Number(input);
  if (!Number.isFinite(value)) return 100;
  return Math.round(Math.min(100, Math.max(0, value)));
}

function clampInt(input, min, max, fallback) {
  if (input === null || input === undefined || input === "") return fallback;
  const value = Number(input);
  if (!Number.isFinite(value)) return fallback;
  return Math.round(Math.min(max, Math.max(min, value)));
}

// Token colours keep their plain hex form unless a transparency was requested, so
// existing themes emit byte-identical CSS.
function tokenColor(hexColor, alpha) {
  const amount = clampInt(alpha, 0, 100, 100);
  return amount >= 100 ? hexColor : rgba(hexColor, amount / 100);
}

function normalizeLook(input) {
  const value = asObject(input);
  const read = (key, min) => {
    const raw = value[key];
    if (raw === null || raw === undefined || raw === "") return IMAGE_LOOK_DEFAULTS[key];
    const numeric = Number(raw);
    if (!Number.isFinite(numeric)) return IMAGE_LOOK_DEFAULTS[key];
    return Math.round(Math.min(200, Math.max(min, numeric)));
  };
  return { brightness: read("brightness", 20), contrast: read("contrast", 20), saturate: read("saturate", 0) };
}

function normalizeEdge(input, name) {
  const value = asObject(input);
  const colorInput = String(value.color ?? "").trim();
  if (colorInput && !COLOR.test(colorInput)) {
    throw fail("INVALID_IMAGE_OPTIONS", `${name} edge colour must be a #rrggbb color.`);
  }
  return {
    width: clampInt(value.width, 0, 6, IMAGE_EDGE_DEFAULTS.width),
    color: colorInput ? colorInput.toLowerCase() : "",
    alpha: clampInt(value.alpha, 0, 100, IMAGE_EDGE_DEFAULTS.alpha),
    offset: clampInt(value.offset, 0, 40, IMAGE_EDGE_DEFAULTS.offset),
  };
}

const FROST_MODES = ["off", "panels", "sides", "center"];

function normalizeFrostMode(input) {
  return FROST_MODES.includes(input) ? input : "panels";
}

function normalizeBand(input) {
  const value = Number(input);
  if (!Number.isFinite(value)) return 18;
  return Math.round(Math.min(45, Math.max(1, value)));
}

function normalizeAxisBlur(input) {
  const value = asObject(input);
  const strength = Number(value.strength);
  const angle = Number(value.angle);
  return {
    strength: Number.isFinite(strength) ? Math.round(Math.min(MAX_BLUR, Math.max(0, strength))) : AXIS_BLUR_DEFAULTS.strength,
    angle: Number.isFinite(angle) ? Math.round(((angle % 360) + 360) % 360) : AXIS_BLUR_DEFAULTS.angle,
  };
}

function normalizeGradient(input, name) {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const from = String(input.from ?? "").trim();
  const to = String(input.to ?? "").trim();
  if (!COLOR.test(from) || !COLOR.test(to)) {
    throw fail("INVALID_IMAGE_OPTIONS", `${name} gradient colors must be #rrggbb.`);
  }
  const angleInput = Number(input.angle);
  const angle = Number.isFinite(angleInput) ? Math.round(((angleInput % 360) + 360) % 360) : 180;
  return {
    from: from.toLowerCase(),
    to: to.toLowerCase(),
    angle,
    fromAlpha: clampInt(input.fromAlpha, 0, 100, 100),
    toAlpha: clampInt(input.toAlpha, 0, 100, 100),
  };
}

function round4(value) {
  return Math.round(value * 10000) / 10000;
}

function hexOf(value) {
  const rgbaMatch = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i.exec(String(value));
  if (!rgbaMatch) return String(value);
  return `#${[1, 2, 3].map((i) => Number(rgbaMatch[i]).toString(16).padStart(2, "0")).join("")}`;
}

function rgba(hexColor, alpha) {
  const hexValue = hexOf(hexColor);
  const amount = Math.round(Math.min(1, Math.max(0, alpha)) * 1000) / 1000;
  return `rgba(${parseInt(hexValue.slice(1, 3), 16)}, ${parseInt(hexValue.slice(3, 5), 16)}, ${parseInt(hexValue.slice(5, 7), 16)}, ${amount})`;
}

function escapeUrl(value) {
  return String(value).replace(/"/g, "%22");
}

function themeBaseColor(options, fallbackColor) {
  if (options.gradient) return options.gradient.from;
  return options.color || fallbackColor;
}

// The solid colour behind the backdrop layers. A gradient with a transparent stop has to
// let whatever is behind the backdrop show through: an opaque colour here refills the
// "clear" end, which turns "black -> clear" into "black -> purple".
function themeBackdropColor(options, fallbackColor) {
  const gradient = options.gradient;
  if (gradient) {
    const lowest = Math.min(
      clampInt(gradient.fromAlpha, 0, 100, 100),
      clampInt(gradient.toAlpha, 0, 100, 100),
    );
    if (lowest < 100) return "transparent";
  }
  return themeBaseColor(options, fallbackColor);
}

// `scaleGradient` keeps the stop alphas verbatim for the backdrop paint, so a gradient can
// run solid -> clear exactly as authored. The surface layers pass true: they sit over the
// frosted backdrop and must stay translucent enough to show it.
function themeTintLayer(options, fallbackColor, alpha, scaleGradient = true) {
  const gradient = options.gradient;
  if (gradient) {
    // Each stop carries its own transparency, so a gradient can run dark -> transparent.
    const scale = scaleGradient ? alpha : 1;
    const fromAlpha = scale * (clampInt(gradient.fromAlpha, 0, 100, 100) / 100);
    const toAlpha = scale * (clampInt(gradient.toAlpha, 0, 100, 100) / 100);
    return `linear-gradient(${gradient.angle}deg, ${rgba(gradient.from, fromAlpha)}, ${rgba(gradient.to, toAlpha)})`;
  }
  const tint = rgba(options.color || fallbackColor, alpha);
  return `linear-gradient(${tint}, ${tint})`;
}

function validateCustomCss(css) {
  if (!css) return;
  if (/@import\b/i.test(css)) throw fail("INVALID_CSS", "Custom CSS cannot use @import.");
  if (/<\/?\s*style|<!--/i.test(css)) throw fail("INVALID_CSS", "Custom CSS cannot contain markup.");
  if (/javascript\s*:|expression\s*\(/i.test(css)) throw fail("INVALID_CSS", "Custom CSS cannot contain script expressions.");
  const urls = css.match(/url\(/gi) || [];
  const safeUrls = css.match(/url\(\s*(['"]?)data:/gi) || [];
  if (urls.length !== safeUrls.length) {
    throw fail("INVALID_CSS", "Custom CSS may only use inline data: URLs.");
  }
}

function buildThemeCss(theme, imagePaths = {}) {
  const rawTokens = theme.tokens;
  // Panel opacity: above 0 the background-bearing tokens lose alpha, so every surface built
  // from them lets the window through. The window surface itself is transparent (see
  // contributes.windowAppearance), so what shows through is whatever sits behind the app.
  const seeThrough = clampInt(theme.seeThrough, 0, 100, 0);
  const panelScale = seeThrough > 0 ? 1 - seeThrough / 100 : 1;
  const tokenAlphaSource = { ...TOKEN_ALPHA_DEFAULTS, ...asObject(theme.tokensAlpha) };
  const t = Object.fromEntries(TOKEN_NAMES.map((name) => {
    const alpha = PANEL_TOKENS.includes(name)
      ? clampInt(tokenAlphaSource[name], 0, 100, 100) * panelScale
      : tokenAlphaSource[name];
    return [name, tokenColor(rawTokens[name], alpha)];
  }));
  const a = theme.appearance;
  const radius = a.radius;
  const px = (value) => `${Math.round(value * 100) / 100}px`;
  const shadow = a.shadow
    ? "0 16px 48px color-mix(in oklab, #000 42%, transparent)"
    : "none";
  const smallShadow = a.shadow
    ? "0 3px 12px color-mix(in oklab, #000 20%, transparent)"
    : "none";
  const lines = [
    "/* Generated by PI-Desktop Theme Creator. */",
    ':root, :root[data-theme="dark"], :root[data-theme="light"] {',
    `  color-scheme: ${theme.mode};`,
    `  --ds-bg-primary: ${t.background};`,
    `  --ds-bg-secondary: ${t.surface};`,
    `  --ds-bg-tertiary: ${t.surfaceAlt};`,
    `  --ds-bg-sidebar: ${t.background};`,
    `  --ds-bg-sidebar-image: ${imagePaths.sidebar ? `url("${imagePaths.sidebar.replace(/"/g, "%22")}")` : "none"};`,
    `  --ds-bg-under: ${t.background};`,
    `  --ds-bg-dock: ${t.surface};`,
    `  --ds-bg-dock-raised: ${t.surfaceAlt};`,
    `  --ds-bg-composer: ${t.surface};`,
    `  --ds-bg-elevated: ${t.surface};`,
    `  --ds-bg-elevated-opaque: ${t.surfaceAlt};`,
    `  --ds-bg-inset: ${t.background};`,
    `  --ds-raised: ${t.surfaceAlt};`,
    `  --ds-tile: ${t.surfaceAlt};`,
    `  --ds-tile-hover: color-mix(in oklab, ${t.text} 7%, ${t.surfaceAlt});`,
    `  --ds-tile-deep: color-mix(in oklab, ${t.text} 11%, ${t.surfaceAlt});`,
    `  --ds-text-primary: ${t.text};`,
    `  --ds-text-secondary: ${t.textMuted};`,
    `  --ds-text-muted: ${t.textMuted};`,
    `  --ds-text-faint: ${t.textMuted};`,
    `  --ds-border-default: ${t.border};`,
    `  --ds-border-subtle: ${t.border};`,
    `  --ds-border-strong: ${t.border};`,
    `  --ds-accent: ${t.accent};`,
    `  --ds-accent-hover: color-mix(in oklab, ${t.accent} 86%, ${t.text});`,
    `  --ds-accent-soft: color-mix(in oklab, ${t.accent} 24%, transparent);`,
    `  --ds-focus: ${t.accent};`,
    `  --ds-on-accent: ${t.accentText};`,
    `  --ds-success: ${t.success};`,
    `  --ds-warning: ${t.warning};`,
    `  --ds-error: ${t.danger};`,
    `  --ds-info: ${t.textMuted};`,
    `  --ds-settings-field-bg: ${t.surfaceAlt};`,
    `  --ds-settings-nav-active: ${t.accent};`,
    `  --ds-field-inset-bg: ${t.background};`,
    `  --ds-code-head-bg: ${t.surfaceAlt};`,
    `  --ds-scrim: color-mix(in oklab, #000 42%, transparent);`,
    `  --ds-modal-veil: color-mix(in oklab, #000 48%, transparent);`,
    `  --ds-shadow-dialog: ${shadow};`,
    `  --ds-shadow-composer: ${smallShadow};`,
    `  --ds-shadow-model-menu: ${shadow};`,
    `  --ds-raised-shadow: ${smallShadow};`,
    `  --font-sans: ${a.fontFamily};`,
    `  --default-font-family: ${a.fontFamily};`,
    `  --font-scale: ${Math.round((a.fontSize / 14) * 1000) / 1000};`,
    `  --radius-3xs: ${px(radius * 0.33)};`,
    `  --radius-2xs: ${px(radius * 0.5)};`,
    `  --radius-xs: ${px(radius * 0.67)};`,
    `  --radius-sm: ${px(radius * 0.83)};`,
    `  --radius-md: ${px(radius)};`,
    `  --radius-lg: ${px(radius * 1.33)};`,
    `  --radius-xl: ${px(radius * 1.67)};`,
    `  --radius-2xl: ${px(radius * 2)};`,
    '}',
    `body { font-family: ${a.fontFamily}; background: ${t.background}; color: ${t.text}; }`,
    `.btn-primary, button[data-variant="primary"], .send-button { background: ${t.accent}; color: ${t.accentText}; }`,
  ];
  const optionSource = asObject(theme.imageOptions);
  const backgroundOptions = { ...IMAGE_OPTION_DEFAULTS, ...asObject(optionSource.background) };
  const sidebarOptions = { ...IMAGE_OPTION_DEFAULTS, ...asObject(optionSource.sidebar) };
  const backgroundImage = imagePaths.background ? `url("${escapeUrl(imagePaths.background)}")` : "";
  const sidebarImage = imagePaths.sidebar ? `url("${escapeUrl(imagePaths.sidebar)}")` : "";
  const backgroundFrost = imagePaths.frostBackground ? `url("${escapeUrl(imagePaths.frostBackground)}")` : "";
  const sidebarFrost = imagePaths.frostSidebar ? `url("${escapeUrl(imagePaths.frostSidebar)}")` : "";

  // Backdrop: gradient and/or image, tinted by the opacity slider.
  const hasBackdropPaint = Boolean(backgroundImage || backgroundOptions.gradient);
  if (hasBackdropPaint) {
    const backdropColor = themeBackdropColor(backgroundOptions, t.background);
    const backdropLayer = backgroundImage
      ? `${themeTintLayer(backgroundOptions, t.background, 1 - backgroundOptions.opacity, false)}, ${backgroundImage}`
      : themeTintLayer(backgroundOptions, t.background, 1, false);
    lines.push(
      `.app-scenic-backdrop { background-color: ${backdropColor}; background-image: ${backdropLayer}; background-size: cover; background-position: center; background-repeat: no-repeat; }`
    );

    // UI chrome sits on top of the backdrop; it stays translucent so the image shows,
    // and (in "panels" mode) paints a pre-blurred copy where it intersects the image.
    const autoPaneAlpha = Math.min(1, Math.max(0, 1 - 0.4 * backgroundOptions.opacity));
    // Explicit glass values win over the value derived from image opacity.
    const glassValues = asObject(theme.glass);
    const glassOpaque = (key, fallback) => {
      const value = glassValues[key];
      if (value === null || value === undefined) return fallback;
      const numeric = Number(value);
      if (!Number.isFinite(numeric)) return fallback;
      return Math.min(1, Math.max(0, numeric / 100));
    };
    const paneAlpha = glassOpaque("pane", autoPaneAlpha);
    const topbarAlpha = glassOpaque("topbar", Math.min(1, autoPaneAlpha + 0.06));
    const sidebarAlpha = glassOpaque("sidebar", Math.min(1, autoPaneAlpha + 0.04));
    const frostMode = backgroundFrost ? backgroundOptions.frostMode : "off";
    const usePanels = frostMode === "panels";
    const paneLayer = (alpha, frost) => (frost ? `${themeTintLayer(backgroundOptions, t.background, alpha)}, ${frost}` : themeTintLayer(backgroundOptions, t.background, alpha));
    const frostGeometry = usePanels && backgroundFrost ? " background-attachment: fixed; background-size: cover; background-position: center;" : "";
    lines.push(
      `.main-pane { background-color: transparent; background-image: ${paneLayer(paneAlpha, usePanels ? backgroundFrost : "")};${frostGeometry} }`,
      `.conversation-topbar, .main-titlebar { background-color: transparent; background-image: ${paneLayer(topbarAlpha, usePanels ? backgroundFrost : "")};${frostGeometry} }`
    );
    if (!sidebarImage) {
      lines.push(
        `.sidebar-surface, .sidebar-rail { background-color: transparent; background-image: ${paneLayer(sidebarAlpha, usePanels ? backgroundFrost : "")};${frostGeometry} }`
      );
    }

    // Banded frost: one blurred copy of the backdrop, masked to the columns beside (or
    // inside) the chat column. The mask is pure CSS reading the app's own custom
    // properties, so it follows a sidebar collapse and a live chat-width drag without a
    // single re-bake. Two details make the geometry exact:
    //  - the layer is absolutely positioned in the chat surface, so its 100% is the pane
    //    width (never the viewport, which drifts when the pane is wider than the window);
    //  - the background is viewport-fixed, so the baked blur still lines up pixel-for-pixel
    //    with .app-scenic-backdrop even though the layer is offset upward to also cover
    //    the conversation topbar.
    if ((frostMode === "sides" || frostMode === "center") && backgroundFrost) {
      const chat = "var(--chat-content-max-width, 760px)";
      const band = backgroundOptions.frostFollow
        ? `max(0px, calc((100% - ${chat}) / 2))`
        : `${backgroundOptions.frostBand}%`;
      const feather = Math.max(0, Math.min(120, Math.round(Number(backgroundOptions.frostFeather) || 0)));
      const innerStart = feather > 0 ? `max(0px, calc(${band} - ${feather}px))` : band;
      const innerEnd = feather > 0 ? `min(100%, calc(100% - ${band} + ${feather}px))` : `calc(100% - ${band})`;
      // With a feather the frost fades out before the sharp column instead of being cut.
      const mask = feather > 0
        ? (frostMode === "sides"
          ? `linear-gradient(90deg, #000 0 ${innerStart}, transparent ${band}, transparent calc(100% - ${band}), #000 ${innerEnd} 100%)`
          : `linear-gradient(90deg, transparent 0 ${innerStart}, #000 ${band}, #000 calc(100% - ${band}), transparent ${innerEnd} 100%)`)
        : (frostMode === "sides"
          ? `linear-gradient(90deg, #000 0 ${band}, transparent ${band} calc(100% - ${band}), #000 calc(100% - ${band}) 100%)`
          : `linear-gradient(90deg, transparent 0 ${band}, #000 ${band} calc(100% - ${band}), transparent calc(100% - ${band}) 100%)`);
      const frostOpacity = Math.max(0, Math.min(100, Math.round(Number(backgroundOptions.frostOpacity ?? 100))));
      const layerOpacity = frostOpacity < 100 ? ` opacity: ${frostOpacity / 100};` : "";
      lines.push(
        `.main-pane { isolation: isolate; }`,
        `.chat-surface::after, .route-page::after { content: ""; position: absolute; top: -120px; right: 0; bottom: 0; left: 0; z-index: -1; pointer-events: none;${layerOpacity} background-image: ${paneLayer(paneAlpha, backgroundFrost)}; background-attachment: fixed; background-size: cover; background-position: center; background-repeat: no-repeat; -webkit-mask-image: ${mask}; mask-image: ${mask}; }`
      );
    }

    // Optional hairline exactly on the frost boundary, so the sharp column reads as its
    // own panel. Same geometry source as the mask, so it follows the chat width too.
    const edge = { ...IMAGE_EDGE_DEFAULTS, ...asObject(backgroundOptions.edge) };
    if ((frostMode === "sides" || frostMode === "center") && backgroundFrost && edge.width > 0) {
      const chat = "var(--chat-content-max-width, 760px)";
      const edgeInset = backgroundOptions.frostFollow
        ? `max(0px, calc((100% - ${chat}) / 2))`
        : `${backgroundOptions.frostBand}%`;
      const edgeColor = rgba(edge.color || rawTokens.border, edge.alpha / 100);
      const edgeOffset = Math.max(0, Math.min(40, Math.round(Number(edge.offset) || 0)));
      // Nudge the hairline outward, into the frost, so it never touches the text column.
      const edgeSide = edgeOffset > 0 ? `max(0px, calc(${edgeInset} - ${edgeOffset}px))` : edgeInset;
      lines.push(
        `.chat-surface::before, .route-page::before { content: ""; position: absolute; top: -120px; right: ${edgeSide}; bottom: 0; left: ${edgeSide}; z-index: 0; pointer-events: none; border-inline: ${edge.width}px solid ${edgeColor}; }`
      );
    }
  }

  // Sidebar surface with its own image/gradient.
  const hasSidebarPaint = Boolean(sidebarImage || sidebarOptions.gradient);
  if (hasSidebarPaint) {
    const sidebarColor = themeBackdropColor(sidebarOptions, t.background);
    const sidebarLayer = sidebarImage
      ? `${themeTintLayer(sidebarOptions, t.background, 1 - sidebarOptions.opacity, false)}, ${sidebarImage}`
      : themeTintLayer(sidebarOptions, t.background, 1, false);
    lines.push(
      `.sidebar-surface, .sidebar-rail { background-color: ${sidebarColor}; background-image: ${sidebarLayer}; background-size: cover; background-position: center; background-repeat: no-repeat; }`
    );
  }


  if (theme.customCss) lines.push("", theme.customCss);
  return lines.join("\n");
}


let dataPath = null;
let settings = { library: [], draft: null, lastApplied: null };

async function readSettings() {
  try {
    const stored = asObject(await pi.plugin.getSettings());
    settings = {
      library: Array.isArray(stored[SETTINGS_KEY]?.library) ? stored[SETTINGS_KEY].library : [],
      draft: stored[SETTINGS_KEY]?.draft ?? null,
      lastApplied: stored[SETTINGS_KEY]?.lastApplied ?? null,
    };
  } catch {
    settings = { library: [], draft: null, lastApplied: null };
  }
}

async function saveSettings(patch) {
  settings = { ...settings, ...patch };
  await pi.plugin.setSettings({ [SETTINGS_KEY]: settings });
}

// Asset files are content-addressed and rewritten on every apply, so an edited crop, a
// changed blur or a removed image leaves the previous file behind. Only files carrying
// this theme's own id may be pruned, so one theme can never delete another's assets.
function themeAssetName(id) {
  const escaped = String(id).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`^${escaped}-(background|sidebar)(-frost)?-[0-9a-f]{16}\\.(png|jpg|webp)$`);
}

async function pruneThemeAssets(themeIdValue, keep = new Set()) {
  if (!dataPath) return 0;
  const assetDir = path.join(dataPath, "assets");
  let entries;
  try {
    entries = await fs.readdir(assetDir);
  } catch {
    return 0;
  }
  const pattern = themeAssetName(themeIdValue);
  let removed = 0;
  for (const name of entries) {
    if (!pattern.test(name) || keep.has(name)) continue;
    try {
      await fs.unlink(path.join(assetDir, name));
      removed += 1;
    } catch {
      /* a locked file is retried on the next apply */
    }
  }
  return removed;
}

async function persistThemeImages(theme) {
  const result = { background: "", sidebar: "", frostBackground: "", frostSidebar: "" };
  const jobs = [];
  for (const name of IMAGE_NAMES) {
    const frostField = `frost${name[0].toUpperCase()}${name.slice(1)}`;
    jobs.push({ key: name, field: name, suffix: "", uri: theme.images[name] });
    jobs.push({ key: name, field: frostField, suffix: "-frost", uri: theme.frostImages[name] });
  }
  if (!dataPath) {
    try {
      dataPath = await pi.plugin.getDataPath();
    } catch {
      dataPath = null;
    }
  }
  if (!dataPath) return result;
  const keep = new Set();
  if (jobs.some((job) => job.uri)) {
    const assetDir = path.join(dataPath, "assets");
    await fs.mkdir(assetDir, { recursive: true });
    for (const job of jobs) {
      if (!job.uri) continue;
      const match = IMAGE_DATA_URI.exec(job.uri);
      const bytes = Buffer.from(match[2].replace(/\s/g, ""), "base64");
      if (!bytes.length || bytes.length > 3 * 1024 * 1024) throw fail("INVALID_IMAGE", `${job.key} is empty or too large.`);
      const extension = match[1] === "jpeg" ? "jpg" : match[1];
      const hash = crypto.createHash("sha256").update(bytes).digest("hex").slice(0, 16);
      const filename = `${theme.id}-${job.key}${job.suffix}-${hash}.${extension}`;
      const absolute = path.join(assetDir, filename);
      await fs.writeFile(absolute, bytes);
      keep.add(filename);
      result[job.field] = absolute.replace(/\\/g, "/");
    }
  }
  // Drops the previous revision of this theme's images (and everything, when the user
  // cleared the images altogether).
  await pruneThemeAssets(theme.id, keep);
  return result;
}

async function registerTheme(theme, apply) {
  const valid = validateTheme(theme);
  const css = buildThemeCss(valid, await persistThemeImages(valid));
  await pi.themes.upsert({
    id: valid.id,
    label: valid.name,
    base: valid.mode,
    css,
  });
  const namespacedId = `plugin:pi.theme-creator:${valid.id}`;
  if (apply) await pi.app.setTheme(namespacedId);
  return { theme: valid, themeId: namespacedId };
}

async function onPanelInvoke(channel, payload) {
  try {
    switch (channel) {
      case "tc.hello": {
        let hostThemes = [];
        try { hostThemes = await pi.themes.list(); } catch { /* older host */ }
        return {
          ok: true,
          library: settings.library,
          draft: settings.draft,
          lastApplied: settings.lastApplied,
          hostThemes,
        };
      }
      case "tc.apply": {
        const result = await registerTheme(payload?.theme, true);
        await saveSettings({ draft: result.theme, lastApplied: result.theme });
        return { ok: true, ...result };
      }
      case "tc.save": {
        const valid = validateTheme(payload?.theme);
        const library = [valid, ...settings.library.filter((item) => item?.id !== valid.id)].slice(0, MAX_LIBRARY);
        await saveSettings({ draft: valid, library });
        return { ok: true, theme: valid, library };
      }
      case "tc.list":
        return { ok: true, library: settings.library, hostThemes: await pi.themes.list() };
      case "tc.remove": {
        // Deleting a library entry has to reach both stores: the plugin settings keep a
        // copy, and the host keeps the registered theme. Dropping only the editor copy
        // left the theme in PI-Desktop's picker and re-registered it on the next load.
        const requested = String(payload?.id ?? payload?.theme?.id ?? "").trim();
        if (!requested) return { ok: false, code: "INVALID_ARGUMENT", message: "A theme id is required to remove a theme." };
        const target = themeId(requested);
        const wasApplied = Boolean(settings.lastApplied && themeId(settings.lastApplied.id) === target);
        const library = settings.library.filter((item) => themeId(item?.id) !== target);
        await saveSettings(wasApplied ? { library, lastApplied: null } : { library });
        if (wasApplied) {
          // Never leave the app pointing at a theme that is about to disappear.
          try { await pi.app.setTheme("system"); } catch { /* older hosts */ }
        }
        let hostRemoved = false;
        let hostError = "";
        if (typeof pi.themes.remove === "function") {
          try {
            await pi.themes.remove(target);
            hostRemoved = true;
          } catch (error) {
            // Already absent is the state we wanted; anything else is reported.
            if (error?.code === "NOT_FOUND") hostRemoved = true;
            else hostError = String(error?.message || error);
          }
        }
        const prunedAssets = await pruneThemeAssets(target);
        return { ok: true, id: target, library, wasApplied, hostRemoved, hostError, prunedAssets };
      }
      default:
        return { ok: false, code: "UNSUPPORTED", message: `Unknown channel: ${channel}` };
    }
  } catch (error) {
    return { ok: false, code: error?.code || "ERROR", message: String(error?.message || error) };
  }
}

async function onLoad() {
  await readSettings();
  try { dataPath = await pi.plugin.getDataPath(); } catch { dataPath = null; }
  const candidates = [];
  if (settings.lastApplied) candidates.push(settings.lastApplied);
  for (const theme of settings.library) {
    if (candidates.length >= 20) break;
    if (theme && !candidates.some((item) => item?.id === theme.id)) candidates.push(theme);
  }
  for (const theme of candidates) {
    try { await registerTheme(theme, false); } catch { /* preserve a usable panel */ }
  }
}

async function onUnload() {
  // Themes remain registered for the host session; settings retain the library.
}

module.exports = {
  onLoad,
  onUnload,
  onPanelInvoke,
  internals: { validateTheme, validateCustomCss, buildThemeCss, themeId, persistThemeImages, normalizeImageOptions, normalizeGradient, normalizeBlur, rgba, TOKEN_NAMES, IMAGE_NAMES, IMAGE_OPTION_DEFAULTS },
};

