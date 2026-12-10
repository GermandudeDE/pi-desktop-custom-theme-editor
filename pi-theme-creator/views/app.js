(() => {
  'use strict';

  const STORAGE_KEY = 'pi-theme-creator.library.v1';
  const ROOT_KEYS = ['id', 'name', 'description', 'mode', 'tokens', 'tokensAlpha', 'glass', 'seeThrough', 'appearance', 'images', 'frostImages', 'sources', 'bakeVersion', 'imageOptions', 'customCss'];
  // Tokens that paint a background; only these are scaled by the panel opacity.
  // Stand-in for "other applications" behind the window, used only while the preview shows
  // see-through panels.
  const DESKTOP_BEHIND_WINDOW = 'linear-gradient(135deg, #223047 0 18%, #35455f 18% 37%, #26334a 37% 58%, #3c4c66 58% 78%, #212e44 78% 100%)';
  const PANEL_TOKEN_KEYS = ['background', 'surface', 'surfaceAlt'];
  const TOKEN_KEYS = ['background', 'surface', 'surfaceAlt', 'text', 'textMuted', 'border', 'accent', 'accentText', 'success', 'warning', 'danger'];
  const APPEARANCE_KEYS = ['fontFamily', 'fontSize', 'radius', 'shadow'];
  const IMAGE_KEYS = ['background', 'sidebar'];
  const IMAGE_OPTION_KEYS = ['opacity', 'color', 'crop', 'blur', 'axisBlur', 'frost', 'frostStrength', 'frostMode', 'frostFollow', 'frostBand', 'frostOpacity', 'frostFeather', 'gradient', 'look', 'frostLook', 'edge'];
  const FROST_MODES = ['off', 'panels', 'sides', 'center'];
  const CROP_KEYS = ['x', 'y', 'w', 'h'];
  const GRADIENT_KEYS = ['from', 'to', 'angle', 'fromAlpha', 'toAlpha'];
  const LOOK_KEYS = ['brightness', 'contrast', 'saturate'];
  const EDGE_KEYS = ['width', 'color', 'alpha', 'offset'];
  const GLASS_KEYS = ['pane', 'topbar', 'sidebar'];
  const DEFAULT_LOOK = Object.freeze({ brightness: 100, contrast: 100, saturate: 100 });
  const DEFAULT_EDGE = Object.freeze({ width: 0, color: '', alpha: 100, offset: 8 });
  const DEFAULT_AXIS_BLUR = Object.freeze({ strength: 0, angle: 180 });
  const DEFAULT_IMAGE_OPTIONS = Object.freeze({ opacity: 0.65, color: '', crop: null, blur: 0, axisBlur: DEFAULT_AXIS_BLUR, frost: 0, frostStrength: 100, frostMode: 'panels', frostFollow: true, frostBand: 18, gradient: null, frostOpacity: 100, frostFeather: 0, look: DEFAULT_LOOK, frostLook: DEFAULT_LOOK, edge: DEFAULT_EDGE });
  const AXIS_BLUR_KEYS = ['strength', 'angle'];
  const MAX_BLUR = 60;
  // Bump when the image baking pipeline changes so stored images are re-processed.
  const BAKE_VERSION = 2;
  const MIN_CROP_SIZE = 0.02;
  const DEFAULT_CROP_RECT = Object.freeze({ x: 0.1, y: 0.1, w: 0.8, h: 0.8 });
  const IMAGE_MAX_LENGTH = 2500000;
  const IMAGE_DATA_URI = /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]*={0,2}$/;
  const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;

  const TOKEN_DEFS = [
    { key: 'background', label: 'Background' },
    { key: 'surface', label: 'Surface' },
    { key: 'surfaceAlt', label: 'Surface alt' },
    { key: 'text', label: 'Text' },
    { key: 'textMuted', label: 'Muted text' },
    { key: 'border', label: 'Border' },
    { key: 'accent', label: 'Accent' },
    { key: 'accentText', label: 'Accent text' },
    { key: 'success', label: 'Success' },
    { key: 'warning', label: 'Warning' },
    { key: 'danger', label: 'Danger' }
  ];

  const FONT_STACKS = Object.freeze({
    sans: 'ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    serif: 'Georgia, Cambria, "Times New Roman", Times, serif',
    mono: 'ui-monospace, "Cascadia Code", "SFMono-Regular", Consolas, monospace',
    custom: 'Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'
  });
  const DEFAULT_TOKEN_FALLBACKS = Object.freeze({
    background: '#0E1117', surface: '#171B24', surfaceAlt: '#1E2430', text: '#EDF2F7', textMuted: '#9AA6B2',
    border: '#303949', accent: '#8B7CF6', accentText: '#FFFFFF', success: '#4ADE80', warning: '#FBBF24', danger: '#FB7185'
  });


  const PRESETS = createPresets();
  const DEFAULT_THEME = normalizeTheme({
    id: 'theme-local',
    name: 'Untitled theme',
    description: 'A custom PI-Desktop theme.',
    mode: 'dark',
    tokens: PRESETS[0].tokens,
    appearance: PRESETS[0].appearance,
    customCss: ''
  });

  let draft = clone(DEFAULT_THEME);
  let baseline = clone(DEFAULT_THEME);
  let library = loadLibrary();
  // Last library array that was rendered; the list is rebuilt only when this changes.
  let renderedLibrary = null;
  let applying = false;
  let confirmResolver = null;
  let colorControls = new Map();
  const imageControls = new Map();
  let cropSession = null;
  let previewChatWidth = 760;
  let previewChatWidthTouched = false;
  // Pane measurement is throttled so it never forces a layout on every keystroke.
  let lastPaneMeasureAt = 0;
  // Last value written per element/property; identical writes are skipped. Without this, every
  // edit re-applied background layers carrying megabyte data URIs.
  const appliedStyles = new WeakMap();

  function setStyle(element, property, value) {
    if (!element) return;
    let cache = appliedStyles.get(element);
    if (!cache) {
      cache = new Map();
      appliedStyles.set(element, cache);
    }
    if (cache.get(property) === value) return;
    cache.set(property, value);
    if (property.startsWith('--')) element.style.setProperty(property, value);
    else element.style[property] = value;
  }
  const dom = {
    workspace: document.getElementById('workspace'),
    editorTab: document.getElementById('editorTab'),
    previewTab: document.getElementById('previewTab'),
    connectionStatus: document.getElementById('connectionStatus'),
    connectionLabel: document.getElementById('connectionLabel'),
    dirtyIndicator: document.getElementById('dirtyIndicator'),
    dirtyLabel: document.getElementById('dirtyLabel'),
    applyButton: document.getElementById('applyButton'),
    saveButton: document.getElementById('saveButton'),
    menuButton: document.getElementById('menuButton'),
    overflowMenu: document.getElementById('overflowMenu'),
    themeName: document.getElementById('themeName'),
    themeDescription: document.getElementById('themeDescription'),
    modeInputs: Array.from(document.querySelectorAll('input[name="themeMode"]')),
    colorFields: document.getElementById('colorFields'),
    contrastSummary: document.getElementById('contrastSummary'),
    panelSeeThrough: document.getElementById('panelSeeThrough'),
    panelSeeThroughOutput: document.getElementById('panelSeeThroughOutput'),
    glassControls: Object.fromEntries(GLASS_KEYS.map((key) => {
      const suffix = `${key.charAt(0).toUpperCase()}${key.slice(1)}`;
      return [key, {
        row: document.getElementById(`glass${suffix}Row`),
        range: document.getElementById(`glass${suffix}Range`),
        output: document.getElementById(`glass${suffix}Output`),
        auto: document.getElementById(`glass${suffix}Auto`)
      }];
    })),
    imageCards: Array.from(document.querySelectorAll('[data-image-key]')),
    contrastResults: document.getElementById('contrastResults'),
    fontChoice: document.getElementById('fontChoice'),
    customFontField: document.getElementById('customFontField'),
    customFontFamily: document.getElementById('customFontFamily'),
    fontSizeRange: document.getElementById('fontSizeRange'),
    fontSizeNumber: document.getElementById('fontSizeNumber'),
    fontSizeOutput: document.getElementById('fontSizeOutput'),
    radiusRange: document.getElementById('radiusRange'),
    radiusNumber: document.getElementById('radiusNumber'),
    radiusOutput: document.getElementById('radiusOutput'),
    shadowToggle: document.getElementById('shadowToggle'),
    customCss: document.getElementById('customCss'),
    copyCssButton: document.getElementById('copyCssButton'),
    presetGrid: document.getElementById('presetGrid'),
    libraryList: document.getElementById('libraryList'),
    libraryCount: document.getElementById('libraryCount'),
    previewFrame: document.getElementById('previewFrame'),
    modeBadge: document.getElementById('modeBadge'),
    copyJsonButton: document.getElementById('copyJsonButton'),
    miniSwatches: document.getElementById('miniSwatches'),
    miniName: document.getElementById('miniName'),
    miniMode: document.getElementById('miniMode'),
    miniDescription: document.getElementById('miniDescription'),
    miniFont: document.getElementById('miniFont'),
    miniRadius: document.getElementById('miniRadius'),
    miniShadow: document.getElementById('miniShadow'),
    miniCss: document.getElementById('miniCss'),
    renderStatus: document.getElementById('renderStatus'),
    previewChatWidth: document.getElementById('previewChatWidth'),
    previewChatWidthOutput: document.getElementById('previewChatWidthOutput'),
    importDialog: document.getElementById('importDialog'),
    importForm: document.getElementById('importForm'),
    importJson: document.getElementById('importJson'),
    importError: document.getElementById('importError'),
    confirmDialog: document.getElementById('confirmDialog'),
    confirmTitle: document.getElementById('confirmTitle'),
    cropDialog: document.getElementById('cropDialog'),
    cropTitle: document.getElementById('cropTitle'),
    cropImage: document.getElementById('cropImage'),
    cropBox: document.getElementById('cropBox'),
    cropSize: document.getElementById('cropSize'),
    cropUse: document.getElementById('cropUse'),
    cropReset: document.getElementById('cropReset'),
    cropAspectButtons: Array.from(document.querySelectorAll('[data-crop-aspect]')),
    confirmMessage: document.getElementById('confirmMessage'),
    confirmCancel: document.getElementById('confirmCancel'),
    confirmAccept: document.getElementById('confirmAccept'),
    toastRegion: document.getElementById('toastRegion')
  };

  window.ThemeCreator = {
    getTheme: () => clone(draft),
    setTheme,
    applyToPreview,
    validateTheme,
    exportTheme: () => JSON.stringify(getTheme(), null, 2),
    importTheme,
    getImageOptions: () => clone(draft.imageOptions),
    setImageOptions: (key, options) => {
      if (!IMAGE_KEYS.includes(key)) return false;
      draft.imageOptions[key] = normalizeImageOptions(options);
      syncImageControls();
      updateDerived();
      renderLibrary();
      const controls = imageControls.get(key);
      if (controls) scheduleRebuild(controls);
      return true;
    },
    getFrostImages: () => clone(draft.frostImages),
    onApply: null,
    onSave: null,
    onNotify: (message, type = 'info') => showToast(message, type)
  };

  function initialize() {
    renderColorFields();
    initializeImageControls();
    bindCropDialog();
    renderPresets();
    syncControls();
    updateDerived();
    updateConnectionStatus();
    bindEvents();
    document.documentElement.dataset.themeCreatorReady = 'true';
    reprocessStaleBakes();
  }

  // Stored images can come from an older baking pipeline (or another machine).
  // Re-derive them from the pristine sources so the theme uses the current blur.
  async function reprocessStaleBakes() {
    if (draft.bakeVersion >= BAKE_VERSION) return;
    let reprocessed = 0;
    for (const key of IMAGE_KEYS) {
      const source = safeImageCss(draft.sources[key]);
      const controls = imageControls.get(key);
      if (!source) {
        if (safeImageCss(draft.images[key]) && (imageOptionsFor(key).blur > 0 || imageOptionsFor(key).frost > 0)) {
          notify('Stored blur was baked by an older version. Re-choose the image to get the new Gaussian blur.', 'warning');
        }
        continue;
      }
      if (!controls) continue;
      controls.sourceData = source;
      controls.rebuildToken = (controls.rebuildToken || 0) + 1;
      await rebuildImages(controls, controls.rebuildToken);
      reprocessed += 1;
    }
    if (reprocessed > 0) {
      draft.bakeVersion = BAKE_VERSION;
      renderLibrary();
      notify('Theme images were re-processed with the new blur. Press Apply theme to update PI-Desktop.', 'success');
    }
  }

  function createPresets() {
    const make = ({ id, name, description, mode, tokens, font = 'sans', fontSize = 14, radius = 12, shadow = true, customCss = '' }) => ({
      id,
      name,
      description,
      mode,
      tokens: { ...tokens },
      appearance: { fontFamily: FONT_STACKS[font] || FONT_STACKS.custom, fontSize, radius, shadow },
      images: { background: '', sidebar: '' },
      customCss
    });
    return [
      make({
        id: 'preset-midnight',
        name: 'Midnight',
        description: 'A balanced charcoal workspace with a violet accent.',
        mode: 'dark',
        tokens: {
          background: '#0E1117', surface: '#171B24', surfaceAlt: '#1E2430', text: '#EDF2F7', textMuted: '#9AA6B2',
          border: '#303949', accent: '#8B7CF6', accentText: '#FFFFFF', success: '#4ADE80', warning: '#FBBF24', danger: '#FB7185'
        },
        font: 'sans', fontSize: 14, radius: 12, shadow: true
      }),
      make({
        id: 'preset-paper',
        name: 'Paper',
        description: 'Warm neutral surfaces and editorial serif typography.',
        mode: 'light',
        tokens: {
          background: '#F4F1EA', surface: '#FFFDF8', surfaceAlt: '#E9E4D9', text: '#26231F', textMuted: '#6F675C',
          border: '#D4CCBD', accent: '#2563EB', accentText: '#FFFFFF', success: '#15803D', warning: '#B45309', danger: '#B91C1C'
        },
        font: 'serif', fontSize: 15, radius: 8, shadow: false
      }),
      make({
        id: 'preset-forest',
        name: 'Forest',
        description: 'Deep evergreen tones with a fresh sage highlight.',
        mode: 'dark',
        tokens: {
          background: '#0D1714', surface: '#14221D', surfaceAlt: '#1B2E26', text: '#E8F2EC', textMuted: '#94ACA0',
          border: '#2C4439', accent: '#74C69D', accentText: '#082117', success: '#57CC99', warning: '#E9C46A', danger: '#F07C78'
        },
        font: 'sans', fontSize: 14, radius: 14, shadow: true
      }),
      make({
        id: 'preset-synthwave',
        name: 'Synthwave',
        description: 'Neon pink and cyan over a nocturnal purple canvas.',
        mode: 'dark',
        tokens: {
          background: '#120D21', surface: '#1B1330', surfaceAlt: '#271B42', text: '#F6EDFF', textMuted: '#B3A1CB',
          border: '#41305F', accent: '#F35BFF', accentText: '#21052A', success: '#42E8C4', warning: '#FFD166', danger: '#FF5D8F'
        },
        font: 'mono', fontSize: 13, radius: 6, shadow: true,
        customCss: '.chat-panel { border-color: color-mix(in srgb, var(--pi-accent) 38%, var(--pi-border)); }\n.metric-card:first-child { border-top-color: var(--pi-accent); }'
      })
    ];
  }

  function clone(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function isObject(value) {
    return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
  }

  function uid(prefix = 'theme') {
    const random = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    return `${prefix}-${random}`;
  }

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function normalizeTheme(input) {
    const source = isObject(input) ? input : {};
    const sourceTokens = isObject(source.tokens) ? source.tokens : {};
    const sourceAppearance = isObject(source.appearance) ? source.appearance : {};
    const sourceImages = isObject(source.images) ? source.images : {};
    const sourceImageOptions = isObject(source.imageOptions) ? source.imageOptions : {};
    const sourceFrostImages = isObject(source.frostImages) ? source.frostImages : {};
    const sourceSources = isObject(source.sources) ? source.sources : {};
    const sourceTokensAlpha = isObject(source.tokensAlpha) ? source.tokensAlpha : {};
    const sourceGlass = isObject(source.glass) ? source.glass : {};
    const fontSize = Number(sourceAppearance.fontSize);
    const radius = Number(sourceAppearance.radius);
    return {
      id: typeof source.id === 'string' && source.id.trim() ? source.id.trim().slice(0, 120) : uid(),
      name: typeof source.name === 'string' && source.name.trim() ? source.name.trim().slice(0, 80) : 'Untitled theme',
      description: typeof source.description === 'string' ? source.description.slice(0, 500) : '',
      mode: source.mode === 'light' ? 'light' : 'dark',
      tokens: Object.fromEntries(TOKEN_KEYS.map((key) => [
        key,
        typeof sourceTokens[key] === 'string' && HEX_COLOR.test(sourceTokens[key]) ? sourceTokens[key].toUpperCase() : DEFAULT_TOKEN_FALLBACKS[key]
      ])),
      tokensAlpha: Object.fromEntries(TOKEN_KEYS.map((key) => [key, normalizePercentValue(sourceTokensAlpha[key])])),
      glass: Object.fromEntries(GLASS_KEYS.map((key) => {
        const raw = sourceGlass[key];
        const numeric = Number(raw);
        const value = raw === null || raw === undefined || raw === '' || !Number.isFinite(numeric) ? null : clamp(Math.round(numeric), 0, 100);
        return [key, value];
      })),
      appearance: {
        fontFamily: typeof sourceAppearance.fontFamily === 'string' && sourceAppearance.fontFamily.trim()
          ? sourceAppearance.fontFamily.trim().slice(0, 300)
          : FONT_STACKS.sans,
        fontSize: Number.isFinite(fontSize) ? clamp(Math.round(fontSize), 10, 24) : 14,
        radius: Number.isFinite(radius) ? clamp(Math.round(radius), 0, 24) : 12,
        shadow: typeof sourceAppearance.shadow === 'boolean' ? sourceAppearance.shadow : true
      },
      images: Object.fromEntries(IMAGE_KEYS.map((key) => [
        key,
        typeof sourceImages[key] === 'string' ? sourceImages[key] : ''
      ])),
      frostImages: Object.fromEntries(IMAGE_KEYS.map((key) => [
        key,
        typeof sourceFrostImages[key] === 'string' ? sourceFrostImages[key] : ''
      ])),
      sources: Object.fromEntries(IMAGE_KEYS.map((key) => [
        key,
        typeof sourceSources[key] === 'string' ? sourceSources[key] : ''
      ])),
      bakeVersion: Number.isInteger(source.bakeVersion) && source.bakeVersion > 0 ? Math.min(source.bakeVersion, 100000) : 0,
      imageOptions: Object.fromEntries(IMAGE_KEYS.map((key) => [key, normalizeImageOptions(sourceImageOptions[key])])),
      seeThrough: normalizePanelOpacity(source.seeThrough),
    customCss: typeof source.customCss === 'string' ? source.customCss.slice(0, 50000) : ''
    };
  }

  function normalizeImageOptions(value) {
    const source = isObject(value) ? value : {};
    const opacityInput = Number(source.opacity);
    return {
      opacity: Number.isFinite(opacityInput) ? clamp(Math.round(opacityInput * 100) / 100, 0, 1) : DEFAULT_IMAGE_OPTIONS.opacity,
      color: typeof source.color === 'string' && HEX_COLOR.test(source.color) ? source.color.toUpperCase() : '',
      crop: normalizeCrop(source.crop),
      blur: normalizeBlurValue(source.blur),
      frost: normalizeBlurValue(source.frost),
      frostStrength: normalizePercentValue(source.frostStrength),
      frostMode: normalizeFrostModeValue(source.frostMode),
      frostFollow: source.frostFollow !== false,
      frostBand: normalizeBandValue(source.frostBand),
      gradient: normalizeGradientValue(source.gradient),
      frostOpacity: normalizePercentValue(source.frostOpacity),
      frostFeather: normalizeByte(source.frostFeather, 120, 0),
      look: normalizeLookValue(source.look),
      frostLook: normalizeLookValue(source.frostLook),
      edge: normalizeEdgeValue(source.edge),
      axisBlur: normalizeAxisBlur(source.axisBlur)
    };
  }

  function normalizeLookValue(value) {
    const source = isObject(value) ? value : {};
    const read = (key, min) => {
      const raw = source[key];
      const numeric = Number(raw);
      if (raw === null || raw === undefined || raw === '' || !Number.isFinite(numeric)) return DEFAULT_LOOK[key];
      return clamp(Math.round(numeric), min, 200);
    };
    return { brightness: read('brightness', 20), contrast: read('contrast', 20), saturate: read('saturate', 0) };
  }

  function normalizeEdgeValue(value) {
    const source = isObject(value) ? value : {};
    return {
      width: normalizeByte(source.width, 6, DEFAULT_EDGE.width),
      color: typeof source.color === 'string' && HEX_COLOR.test(source.color) ? source.color.toUpperCase() : '',
      alpha: normalizeByte(source.alpha, 100, DEFAULT_EDGE.alpha),
      offset: normalizeByte(source.offset, 40, DEFAULT_EDGE.offset)
    };
  }

  // A blur that ramps along an axis: 0 = off, strength is the blur at the far end.
  function normalizeAxisBlur(value) {
    const source = isObject(value) ? value : {};
    const strength = Number(source.strength);
    const angle = Number(source.angle);
    return {
      strength: Number.isFinite(strength) ? clamp(Math.round(strength), 0, MAX_BLUR) : DEFAULT_AXIS_BLUR.strength,
      angle: Number.isFinite(angle) ? ((Math.round(angle) % 360) + 360) % 360 : DEFAULT_AXIS_BLUR.angle
    };
  }

  function normalizeByte(value, max, fallback) {
    const numeric = Number(value);
    return Number.isFinite(numeric) ? clamp(Math.round(numeric), 0, max) : fallback;
  }

  function normalizeBlurValue(value) {
    const numeric = Number(value);
    return Number.isFinite(numeric) ? clamp(Math.round(numeric), 0, 60) : 0;
  }

  // Panel opacity: 0 = opaque app (the default), 100 = panels fully transparent.
  function normalizePanelOpacity(value) {
    const numeric = Number(value);
    return Number.isFinite(numeric) ? clamp(Math.round(numeric), 0, 100) : 0;
  }

  function normalizePercentValue(value) {
    const numeric = Number(value);
    return Number.isFinite(numeric) ? clamp(Math.round(numeric), 0, 100) : 100;
  }

  function normalizeFrostModeValue(value) {
    return FROST_MODES.includes(value) ? value : 'panels';
  }

  function normalizeBandValue(value) {
    const numeric = Number(value);
    return Number.isFinite(numeric) ? clamp(Math.round(numeric), 1, 45) : 18;
  }

  function normalizeGradientValue(value) {
    if (!isObject(value)) return null;
    const from = typeof value.from === 'string' && HEX_COLOR.test(value.from) ? value.from.toUpperCase() : '';
    const to = typeof value.to === 'string' && HEX_COLOR.test(value.to) ? value.to.toUpperCase() : '';
    if (!from || !to) return null;
    const angle = Number(value.angle);
    const alphaOf = (raw) => {
      const numeric = Number(raw);
      return raw === null || raw === undefined || raw === '' || !Number.isFinite(numeric) ? 100 : clamp(Math.round(numeric), 0, 100);
    };
    return {
      from,
      to,
      angle: Number.isFinite(angle) ? ((Math.round(angle) % 360) + 360) % 360 : 180,
      fromAlpha: alphaOf(value.fromAlpha),
      toAlpha: alphaOf(value.toAlpha)
    };
  }

  function normalizeCrop(value) {
    if (!isObject(value)) return null;
    const x = Number(value.x);
    const y = Number(value.y);
    const w = Number(value.w);
    const h = Number(value.h);
    if (![x, y, w, h].every(Number.isFinite)) return null;
    const left = clamp(x, 0, 1 - MIN_CROP_SIZE);
    const top = clamp(y, 0, 1 - MIN_CROP_SIZE);
    return {
      x: left,
      y: top,
      w: clamp(w, MIN_CROP_SIZE, 1 - left),
      h: clamp(h, MIN_CROP_SIZE, 1 - top)
    };
  }

  function imageOptionsFor(key) {
    return (draft.imageOptions && draft.imageOptions[key]) || DEFAULT_IMAGE_OPTIONS;
  }

  function imageBaseColor(key) {
    const options = imageOptionsFor(key);
    return options.gradient ? options.gradient.from : (options.color || draft.tokens.background);
  }

  function rgbaCss(hexColor, alpha) {
    const amount = Math.round(clamp(alpha, 0, 1) * 1000) / 1000;
    return `rgba(${parseInt(hexColor.slice(1, 3), 16)}, ${parseInt(hexColor.slice(3, 5), 16)}, ${parseInt(hexColor.slice(5, 7), 16)}, ${amount})`;
  }

  // `scaleGradient` keeps stop alphas verbatim for the backdrop paint, so a gradient can
  // run solid -> clear exactly as authored. The surface layers pass true because they sit
  // over the frosted backdrop and must stay translucent enough to show it.
  function tintLayerCss(key, alpha, scaleGradient = true) {
    const gradient = imageOptionsFor(key).gradient;
    if (gradient) {
      const scale = scaleGradient ? alpha : 1;
      const fromAlpha = scale * clamp(Number(gradient.fromAlpha ?? 100) / 100, 0, 1);
      const toAlpha = scale * clamp(Number(gradient.toAlpha ?? 100) / 100, 0, 1);
      return `linear-gradient(${gradient.angle}deg, ${rgbaCss(gradient.from, fromAlpha)}, ${rgbaCss(gradient.to, toAlpha)})`;
    }
    const tint = rgbaCss(imageBaseColor(key), alpha);
    return `linear-gradient(${tint}, ${tint})`;
  }

  // Swatch for the gradient row: stop alphas are honoured, and a checkerboard sits
  // underneath so a transparent stop is actually visible in the editor.
  function gradientSwatchCss(gradient) {
    if (!gradient) return 'none';
    const fromAlpha = clamp(Number(gradient.fromAlpha ?? 100) / 100, 0, 1);
    const toAlpha = clamp(Number(gradient.toAlpha ?? 100) / 100, 0, 1);
    const checker = 'repeating-conic-gradient(rgba(255, 255, 255, 0.16) 0% 25%, transparent 0% 50%) 0 0 / 8px 8px';
    return `linear-gradient(${gradient.angle}deg, ${rgbaCss(gradient.from, fromAlpha)}, ${rgbaCss(gradient.to, toAlpha)}), ${checker}`;
  }

  // A gradient with a transparent stop must show what is behind the backdrop, so the solid
  // backing colour drops out instead of refilling the "clear" end.
  function backdropSolidColor(key) {
    const gradient = imageOptionsFor(key).gradient;
    if (gradient) {
      const lowest = Math.min(
        clamp(Number(gradient.fromAlpha ?? 100), 0, 100),
        clamp(Number(gradient.toAlpha ?? 100), 0, 100)
      );
      if (lowest < 100) return 'transparent';
    }
    return imageBaseColor(key);
  }

  function imageBackdrop(key, dataUri) {
    return {
      color: backdropSolidColor(key),
      layers: `${tintLayerCss(key, 1 - imageOptionsFor(key).opacity, false)}, url("${dataUri}") center / cover no-repeat`
    };
  }

  function paneAlpha(glassKey) {
    const extra = glassKey === 'sidebar' ? 0.04 : glassKey === 'topbar' ? 0.06 : 0;
    const auto = Math.min(1, Math.max(0, 1 - 0.4 * imageOptionsFor('background').opacity + extra));
    const value = draft.glass ? draft.glass[glassKey] : null;
    const numeric = Number(value);
    const base = value === null || value === undefined || value === '' || !Number.isFinite(numeric)
      ? auto
      : clamp(Math.round(numeric), 0, 100) / 100;
    // Panel opacity opens the whole app up to the window, surfaces included.
    return base * panelScale();
  }

  // 1 = opaque (default), 0 = panels fully transparent.
  function panelScale() {
    return 1 - normalizePanelOpacity(draft.seeThrough) / 100;
  }

  // Token colour as the theme will emit it: plain hex until a transparency is set. The
  // background-bearing tokens also carry the panel-opacity scale, exactly like the backend.
  function tokenCssValue(key) {
    const numeric = Number(draft.tokensAlpha ? draft.tokensAlpha[key] : 100);
    const amount = Number.isFinite(numeric) ? clamp(Math.round(numeric), 0, 100) : 100;
    const scaled = PANEL_TOKEN_KEYS.includes(key) ? amount * panelScale() : amount;
    return scaled >= 100 ? draft.tokens[key] : rgbaCss(draft.tokens[key], scaled / 100);
  }

  function tokenAlphaOf(key) {
    const numeric = Number(draft.tokensAlpha ? draft.tokensAlpha[key] : 100);
    return Number.isFinite(numeric) ? clamp(Math.round(numeric), 0, 100) : 100;
  }

  // Mirrors the hairline the emitted CSS draws between the sharp column and the frost.
  function applyEdgeLayer(doc) {
    const layer = doc.querySelector('.edge-layer');
    if (!layer) return;
    const options = imageOptionsFor('background');
    const frost = safeImageCss(draft.frostImages.background);
    const edge = { ...DEFAULT_EDGE, ...(isObject(options.edge) ? options.edge : {}) };
    const banded = Boolean(frost) && (options.frostMode === 'sides' || options.frostMode === 'center');
    const width = clamp(Math.round(Number(edge.width) || 0), 0, 6);
    if (!banded || width === 0) {
      layer.hidden = true;
      layer.style.borderInline = 'none';
      return;
    }
    const inset = options.frostFollow
      ? 'max(0px, calc((100% - var(--preview-chat-width, 760px)) / 2))'
      : `${options.frostBand}%`;
    const color = edge.color || draft.tokens.border;
    const alpha = clamp(Math.round(Number(edge.alpha) || 0), 0, 100) / 100;
    const offset = clamp(Math.round(Number(edge.offset) || 0), 0, 40);
    const side = offset > 0 ? `max(0px, calc(${inset} - ${offset}px))` : inset;
    layer.hidden = false;
    layer.style.left = side;
    layer.style.right = side;
    layer.style.borderInline = `${width}px solid ${rgbaCss(color, alpha)}`;
  }

  function validateTheme(input) {
    const errors = [];
    if (!isObject(input)) return { valid: false, errors: ['Theme must be a JSON object.'], theme: null };

    checkKeys(input, ROOT_KEYS, 'Theme', errors, ['images', 'frostImages', 'sources', 'bakeVersion', 'imageOptions', 'tokensAlpha', 'glass', 'seeThrough']);
    if (typeof input.id !== 'string' || !input.id.trim() || input.id.length > 120) errors.push('id must be a non-empty string up to 120 characters.');
    if (typeof input.name !== 'string' || !input.name.trim() || input.name.length > 80) errors.push('name must be a non-empty string up to 80 characters.');
    if (typeof input.description !== 'string' || input.description.length > 500) errors.push('description must be a string up to 500 characters.');
    if (input.mode !== 'dark' && input.mode !== 'light') errors.push('mode must be "dark" or "light".');
    if (input.seeThrough !== undefined && input.seeThrough !== null && (!Number.isInteger(input.seeThrough) || input.seeThrough < 0 || input.seeThrough > 100)) {
      errors.push('seeThrough must be an integer from 0 to 100.');
    }

    if (!isObject(input.tokens)) {
      errors.push('tokens must be an object.');
    } else {
      checkKeys(input.tokens, TOKEN_KEYS, 'tokens', errors);
      for (const key of TOKEN_KEYS) {
        if (typeof input.tokens[key] !== 'string' || !HEX_COLOR.test(input.tokens[key])) {
          errors.push(`tokens.${key} must be a six-digit hex color such as #RRGGBB.`);
        }
      }
    }

    if (input.tokensAlpha !== undefined) {
      if (!isObject(input.tokensAlpha)) {
        errors.push('tokensAlpha must be an object.');
      } else {
        checkKeys(input.tokensAlpha, TOKEN_KEYS, 'tokensAlpha', errors, TOKEN_KEYS);
        for (const key of TOKEN_KEYS) {
          const value = input.tokensAlpha[key];
          if (value !== undefined && value !== null && (!Number.isInteger(value) || value < 0 || value > 100)) {
            errors.push(`tokensAlpha.${key} must be an integer from 0 to 100.`);
          }
        }
      }
    }

    if (input.glass !== undefined) {
      if (!isObject(input.glass)) {
        errors.push('glass must be an object.');
      } else {
        checkKeys(input.glass, GLASS_KEYS, 'glass', errors, GLASS_KEYS);
        for (const key of GLASS_KEYS) {
          const value = input.glass[key];
          if (value !== undefined && value !== null && (!Number.isInteger(value) || value < 0 || value > 100)) {
            errors.push(`glass.${key} must be null or an integer from 0 to 100.`);
          }
        }
      }
    }

    if (!isObject(input.appearance)) {
      errors.push('appearance must be an object.');
    } else {
      checkKeys(input.appearance, APPEARANCE_KEYS, 'appearance', errors);
      if (typeof input.appearance.fontFamily !== 'string' || !input.appearance.fontFamily.trim() || input.appearance.fontFamily.length > 300) {
        errors.push('appearance.fontFamily must be a non-empty string up to 300 characters.');
      }
      if (!Number.isInteger(input.appearance.fontSize) || input.appearance.fontSize < 10 || input.appearance.fontSize > 24) {
        errors.push('appearance.fontSize must be an integer from 10 to 24.');
      }
      if (!Number.isInteger(input.appearance.radius) || input.appearance.radius < 0 || input.appearance.radius > 24) {
        errors.push('appearance.radius must be an integer from 0 to 24.');
      }
      if (typeof input.appearance.shadow !== 'boolean') errors.push('appearance.shadow must be a boolean.');
    }

    validateImageMap(input.images, 'images', errors);
    validateImageMap(input.frostImages, 'frostImages', errors);
    validateImageMap(input.sources, 'sources', errors);
    if (input.bakeVersion !== undefined && (!Number.isInteger(input.bakeVersion) || input.bakeVersion < 0 || input.bakeVersion > 100000)) {
      errors.push('bakeVersion must be a non-negative integer.');
    }

    // Older themes have no imageOptions member; defaults keep them valid.
    if (input.imageOptions !== undefined) {
      if (!isObject(input.imageOptions)) {
        errors.push('imageOptions must be an object.');
      } else {
        checkKeys(input.imageOptions, IMAGE_KEYS, 'imageOptions', errors);
        for (const key of IMAGE_KEYS) {
          const options = input.imageOptions[key];
          if (!isObject(options)) {
            errors.push(`imageOptions.${key} must be an object.`);
            continue;
          }
    checkKeys(options, IMAGE_OPTION_KEYS, `imageOptions.${key}`, errors, ['blur', 'axisBlur', 'frost', 'frostStrength', 'frostMode', 'frostFollow', 'frostBand', 'frostOpacity', 'frostFeather', 'gradient', 'look', 'frostLook', 'edge']);
          if (typeof options.opacity !== 'number' || !Number.isFinite(options.opacity) || options.opacity < 0 || options.opacity > 1) {
            errors.push(`imageOptions.${key}.opacity must be a number from 0 to 1.`);
          }
          if (typeof options.color !== 'string' || (options.color !== '' && !HEX_COLOR.test(options.color))) {
            errors.push(`imageOptions.${key}.color must be empty or a six-digit hex color.`);
          }
          if (options.crop !== null) {
            if (!isObject(options.crop)) {
              errors.push(`imageOptions.${key}.crop must be null or an object.`);
            } else {
              checkKeys(options.crop, CROP_KEYS, `imageOptions.${key}.crop`, errors);
              const { x, y, w, h } = options.crop;
              const numbers = [x, y, w, h];
              if (!numbers.every((value) => typeof value === 'number' && Number.isFinite(value))) {
                errors.push(`imageOptions.${key}.crop must use numeric x, y, w and h.`);
              } else if (x < 0 || y < 0 || w < MIN_CROP_SIZE || h < MIN_CROP_SIZE || x + w > 1.0001 || y + h > 1.0001) {
                errors.push(`imageOptions.${key}.crop must stay inside the image with a minimum size of ${MIN_CROP_SIZE}.`);
              }
            }
          }
          if (options.blur !== undefined && (!Number.isInteger(options.blur) || options.blur < 0 || options.blur > MAX_BLUR)) {
            errors.push(`imageOptions.${key}.blur must be an integer from 0 to ${MAX_BLUR}.`);
          }
          if (options.frost !== undefined && (!Number.isInteger(options.frost) || options.frost < 0 || options.frost > MAX_BLUR)) {
            errors.push(`imageOptions.${key}.frost must be an integer from 0 to ${MAX_BLUR}.`);
          }
          if (options.frostStrength !== undefined && (!Number.isInteger(options.frostStrength) || options.frostStrength < 0 || options.frostStrength > 100)) {
            errors.push(`imageOptions.${key}.frostStrength must be an integer from 0 to 100.`);
          }
          if (options.frostMode !== undefined && !FROST_MODES.includes(options.frostMode)) {
            errors.push(`imageOptions.${key}.frostMode must be one of ${FROST_MODES.join(', ')}.`);
          }
          if (options.frostFollow !== undefined && typeof options.frostFollow !== 'boolean') {
            errors.push(`imageOptions.${key}.frostFollow must be a boolean.`);
          }
          if (options.frostBand !== undefined && (!Number.isInteger(options.frostBand) || options.frostBand < 1 || options.frostBand > 45)) {
            errors.push(`imageOptions.${key}.frostBand must be an integer from 1 to 45.`);
          }
          if (options.frostOpacity !== undefined && (!Number.isInteger(options.frostOpacity) || options.frostOpacity < 0 || options.frostOpacity > 100)) {
            errors.push(`imageOptions.${key}.frostOpacity must be an integer from 0 to 100.`);
          }
          if (options.frostFeather !== undefined && (!Number.isInteger(options.frostFeather) || options.frostFeather < 0 || options.frostFeather > 120)) {
            errors.push(`imageOptions.${key}.frostFeather must be an integer from 0 to 120.`);
          }
          if (options.gradient !== null && options.gradient !== undefined) {
            if (!isObject(options.gradient)) {
              errors.push(`imageOptions.${key}.gradient must be null or an object.`);
            } else {
              checkKeys(options.gradient, GRADIENT_KEYS, `imageOptions.${key}.gradient`, errors, ['fromAlpha', 'toAlpha']);
              if (typeof options.gradient.from !== 'string' || !HEX_COLOR.test(options.gradient.from)) errors.push(`imageOptions.${key}.gradient.from must be a six-digit hex color.`);
              if (typeof options.gradient.to !== 'string' || !HEX_COLOR.test(options.gradient.to)) errors.push(`imageOptions.${key}.gradient.to must be a six-digit hex color.`);
              if (!Number.isInteger(options.gradient.angle) || options.gradient.angle < 0 || options.gradient.angle > 360) errors.push(`imageOptions.${key}.gradient.angle must be an integer from 0 to 360.`);
              for (const stop of ['fromAlpha', 'toAlpha']) {
                const value = options.gradient[stop];
                if (value !== undefined && value !== null && (!Number.isInteger(value) || value < 0 || value > 100)) {
                  errors.push(`imageOptions.${key}.gradient.${stop} must be an integer from 0 to 100.`);
                }
              }
            }
          }
          for (const lookKey of ['look', 'frostLook']) {
            const look = options[lookKey];
            if (look === undefined || look === null) continue;
            if (!isObject(look)) {
              errors.push(`imageOptions.${key}.${lookKey} must be an object.`);
              continue;
            }
            checkKeys(look, LOOK_KEYS, `imageOptions.${key}.${lookKey}`, errors, LOOK_KEYS);
            for (const field of LOOK_KEYS) {
              const value = look[field];
              const min = field === 'saturate' ? 0 : 20;
              if (value !== undefined && value !== null && (!Number.isInteger(value) || value < min || value > 200)) {
                errors.push(`imageOptions.${key}.${lookKey}.${field} must be an integer from ${min} to 200.`);
              }
            }
          }
          if (options.axisBlur !== undefined && options.axisBlur !== null) {
            if (!isObject(options.axisBlur)) {
              errors.push(`imageOptions.${key}.axisBlur must be an object.`);
            } else {
              checkKeys(options.axisBlur, AXIS_BLUR_KEYS, `imageOptions.${key}.axisBlur`, errors, AXIS_BLUR_KEYS);
              if (options.axisBlur.strength !== undefined && options.axisBlur.strength !== null && (!Number.isInteger(options.axisBlur.strength) || options.axisBlur.strength < 0 || options.axisBlur.strength > MAX_BLUR)) {
                errors.push(`imageOptions.${key}.axisBlur.strength must be an integer from 0 to ${MAX_BLUR}.`);
              }
              if (options.axisBlur.angle !== undefined && options.axisBlur.angle !== null && (!Number.isInteger(options.axisBlur.angle) || options.axisBlur.angle < 0 || options.axisBlur.angle > 360)) {
                errors.push(`imageOptions.${key}.axisBlur.angle must be an integer from 0 to 360.`);
              }
            }
          }
          if (options.edge !== undefined && options.edge !== null) {
            if (!isObject(options.edge)) {
              errors.push(`imageOptions.${key}.edge must be an object.`);
            } else {
              checkKeys(options.edge, EDGE_KEYS, `imageOptions.${key}.edge`, errors, EDGE_KEYS);
              if (options.edge.width !== undefined && options.edge.width !== null && (!Number.isInteger(options.edge.width) || options.edge.width < 0 || options.edge.width > 6)) {
                errors.push(`imageOptions.${key}.edge.width must be an integer from 0 to 6.`);
              }
              if (options.edge.color !== undefined && options.edge.color !== null && (typeof options.edge.color !== 'string' || (options.edge.color !== '' && !HEX_COLOR.test(options.edge.color)))) {
                errors.push(`imageOptions.${key}.edge.color must be empty or a six-digit hex color.`);
              }
              if (options.edge.alpha !== undefined && options.edge.alpha !== null && (!Number.isInteger(options.edge.alpha) || options.edge.alpha < 0 || options.edge.alpha > 100)) {
                errors.push(`imageOptions.${key}.edge.alpha must be an integer from 0 to 100.`);
              }
              if (options.edge.offset !== undefined && options.edge.offset !== null && (!Number.isInteger(options.edge.offset) || options.edge.offset < 0 || options.edge.offset > 40)) {
                errors.push(`imageOptions.${key}.edge.offset must be an integer from 0 to 40.`);
              }
            }
          }
        }
      }
    }

    if (typeof input.customCss !== 'string' || input.customCss.length > 50000) errors.push('customCss must be a string up to 50,000 characters.');

    return {
      valid: errors.length === 0,
      errors,
      theme: errors.length === 0 ? clone({
        ...input,
        images: isObject(input.images) ? Object.fromEntries(IMAGE_KEYS.map((key) => [key, typeof input.images[key] === 'string' ? input.images[key] : ''])) : { background: '', sidebar: '' },
        frostImages: isObject(input.frostImages) ? Object.fromEntries(IMAGE_KEYS.map((key) => [key, typeof input.frostImages[key] === 'string' ? input.frostImages[key] : ''])) : { background: '', sidebar: '' },
        sources: isObject(input.sources) ? Object.fromEntries(IMAGE_KEYS.map((key) => [key, typeof input.sources[key] === 'string' ? input.sources[key] : ''])) : { background: '', sidebar: '' },
        bakeVersion: Number.isInteger(input.bakeVersion) ? input.bakeVersion : 0,
        imageOptions: Object.fromEntries(IMAGE_KEYS.map((key) => [key, normalizeImageOptions(isObject(input.imageOptions) ? input.imageOptions[key] : null)]))
      }) : null
    };
  }

  function validateImageMap(value, label, errors) {
    if (value === undefined) return;
    if (!isObject(value)) {
      errors.push(`${label} must be an object.`);
      return;
    }
    checkKeys(value, IMAGE_KEYS, label, errors);
    for (const key of IMAGE_KEYS) {
      const entry = value[key];
      if (typeof entry !== 'string' || entry.length > IMAGE_MAX_LENGTH || (entry !== '' && !IMAGE_DATA_URI.test(entry))) {
        errors.push(`${label}.${key} must be empty or a PNG, JPEG or WebP base64 data URI up to 2,500,000 characters.`);
      }
    }
  }

  function checkKeys(object, expected, path, errors, optional = []) {
    for (const key of expected) {
      if (!Object.prototype.hasOwnProperty.call(object, key) && !optional.includes(key)) errors.push(`${path}.${key} is required.`);
    }
    for (const key of Object.keys(object)) {
      if (!expected.includes(key)) errors.push(`${path}.${key} is not part of the theme model.`);
    }
  }

  function getTheme() {
    return clone(draft);
  }

  function setTheme(input, options = {}) {
    if (!isObject(input)) {
      notify('Theme must be an object.', 'error');
      return false;
    }
    const normalized = normalizeTheme(input);
    const report = validateTheme(normalized);
    if (!report.valid) {
      notify(report.errors[0] || 'The theme is invalid.', 'error');
      return false;
    }
    replaceDraft(report.theme, {
      baseline: options.baseline ? clone(options.baseline) : clone(DEFAULT_THEME)
    });
    if (!options.silent) notify('Theme loaded into the editor.', 'success');
    return true;
  }

  function importTheme(input, options = {}) {
    let parsed = input;
    if (typeof input === 'string') {
      try {
        parsed = JSON.parse(input);
      } catch (error) {
        const report = { valid: false, errors: [`Invalid JSON: ${error.message}`], theme: null };
        if (!options.silent) notify(report.errors[0], 'error');
        return report;
      }
    }
    const report = validateTheme(parsed);
    if (!report.valid) {
      if (!options.silent) notify('Import failed. Check the theme model and try again.', 'error');
      return report;
    }
    replaceDraft(normalizeTheme(report.theme), { baseline: clone(DEFAULT_THEME) });
    emit('theme-creator:import', clone(report.theme));
    if (!options.silent) notify(`Imported "${report.theme.name}".`, 'success');
    return report;
  }

  function replaceDraft(theme, options = {}) {
    draft = clone(theme);
    baseline = options.baseline ? clone(options.baseline) : clone(DEFAULT_THEME);
    baselineSignature = themeSignature(baseline);
    cancelPendingImages();
    syncControls();
    updateDerived();
    renderLibrary();
  }

  function applyToPreview() {
    const frame = dom.previewFrame;
    if (!frame || !frame.contentDocument) return;
    const doc = frame.contentDocument;
    // The shell is static markup. Rewriting it on every keystroke tore the preview document
    // down and re-parsed it each time, so build it once and only restyle it afterwards.
    if (!doc.head || !doc.head.querySelector('meta[name="tc-preview-shell"]')) {
      doc.open();
      doc.write(PREVIEW_SHELL);
      doc.close();
    }

    const root = doc.documentElement;
    const body = doc.body;
    const fontFamily = draft.appearance.fontFamily;
    root.style.colorScheme = draft.mode;
    body.style.setProperty('--preview-font-family', fontFamily);
    body.style.setProperty('--preview-font-size', `${draft.appearance.fontSize}px`);
    body.style.setProperty('--preview-radius', `${draft.appearance.radius}px`);
    body.style.setProperty('--preview-shadow', draft.appearance.shadow ? '0 12px 28px rgba(0, 0, 0, 0.2)' : 'none');

    for (const { key } of TOKEN_DEFS) {
      const cssKey = key.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
      const value = tokenCssValue(key);
      body.style.setProperty(`--${key}`, value);
      body.style.setProperty(`--pi-${key}`, value);
      body.style.setProperty(`--pi-${cssKey}`, value);
    }
    applyEdgeLayer(doc);
    body.style.setProperty('--pi-font-family', fontFamily);
    const backgroundImage = safeImageCss(draft.images.background);
    const sidebarImage = safeImageCss(draft.images.sidebar);
    const backgroundFrost = safeImageCss(draft.frostImages.background);
    const sidebarFrost = safeImageCss(draft.frostImages.sidebar);
    const backgroundGradient = imageOptionsFor('background').gradient;
    // The app paints its own background behind the scenery layer, so the preview must too;
    // otherwise a transparent gradient stop reveals the panel's colour instead of the theme
    // background it will really sit on.
    // When the panels are see-through, stand in for another application behind the window so
    // the editor shows the effect instead of a flat colour.
    const seeThroughNow = normalizePanelOpacity(draft.seeThrough);
    if (seeThroughNow > 0) {
      setStyle(root, 'backgroundColor', '#0b0d10');
      setStyle(root, 'backgroundImage', DESKTOP_BEHIND_WINDOW);
    } else {
      setStyle(root, 'backgroundColor', draft.tokens.background);
      setStyle(root, 'backgroundImage', 'none');
    }
    if (backgroundImage) {
      const backdrop = imageBackdrop('background', backgroundImage);
      setStyle(body, 'background', backdrop.layers);
      setStyle(body, 'backgroundColor', backdrop.color);
    } else if (backgroundGradient) {
      setStyle(body, 'background', tintLayerCss('background', 1, false));
      setStyle(body, 'backgroundColor', backdropSolidColor('background'));
    } else {
      setStyle(body, 'background', draft.tokens.background);
    }
    const sidebar = doc.querySelector('.sidebar');
    if (sidebar) {
      if (sidebarImage) {
        const backdrop = imageBackdrop('sidebar', sidebarImage);
        setStyle(sidebar, 'background', backdrop.layers);
        setStyle(sidebar, 'backgroundColor', backdrop.color);
      } else if (backgroundImage || backgroundGradient) {
        // The sidebar only receives the baked frost in "panels" placement, which is what
        // the emitted CSS does; banded placement leaves it with a plain tint.
        const frostSource = imageOptionsFor('background').frostMode === 'panels'
          ? (sidebarFrost || backgroundFrost)
          : '';
        const layer = frostSource
          ? `${tintLayerCss('background', paneAlpha('sidebar'))}, url("${frostSource}") center / cover no-repeat fixed`
          : tintLayerCss('background', paneAlpha('sidebar'));
        setStyle(sidebar, 'background', layer);
      } else {
        setStyle(sidebar, 'backgroundColor', draft.tokens.surface);
        setStyle(sidebar, 'backgroundImage', 'none');
      }
    }
    const mainPane = doc.querySelector('.main');
    const frostLayer = doc.querySelector('.frost-layer');
    const frostOptions = imageOptionsFor('background');
    const frostMode = backgroundFrost ? frostOptions.frostMode : 'off';
    if (mainPane) {
      if (backgroundImage || backgroundGradient) {
        const layer = frostMode === 'panels' && backgroundFrost
          ? `${tintLayerCss('background', paneAlpha('pane'))}, url("${backgroundFrost}") center / cover no-repeat fixed`
          : tintLayerCss('background', paneAlpha('pane'));
        setStyle(mainPane, 'background', layer);
      } else {
        setStyle(mainPane, 'background', 'none');
      }
    }
    if (frostLayer) {
      const banded = backgroundFrost && (frostMode === 'sides' || frostMode === 'center');
      if (banded) {
        // Same geometry the theme emits: the band edge is derived from the chat column
        // width, so dragging the preview chat-width control moves the frost with no re-bake.
        const band = frostOptions.frostFollow
          ? 'max(0px, calc((100% - var(--preview-chat-width, 760px)) / 2))'
          : `${frostOptions.frostBand}%`;
        const feather = Math.max(0, Math.min(120, Math.round(Number(frostOptions.frostFeather) || 0)));
        const innerStart = feather > 0 ? `max(0px, calc(${band} - ${feather}px))` : band;
        const innerEnd = feather > 0 ? `min(100%, calc(100% - ${band} + ${feather}px))` : `calc(100% - ${band})`;
        const mask = feather > 0
          ? (frostMode === 'sides'
            ? `linear-gradient(90deg, #000 0 ${innerStart}, transparent ${band}, transparent calc(100% - ${band}), #000 ${innerEnd} 100%)`
            : `linear-gradient(90deg, transparent 0 ${innerStart}, #000 ${band}, #000 calc(100% - ${band}), transparent ${innerEnd} 100%)`)
          : (frostMode === 'sides'
            ? `linear-gradient(90deg, #000 0 ${band}, transparent ${band} calc(100% - ${band}), #000 calc(100% - ${band}) 100%)`
            : `linear-gradient(90deg, transparent 0 ${band}, #000 ${band} calc(100% - ${band}), transparent calc(100% - ${band}) 100%)`);
        const frostOpacity = Math.max(0, Math.min(100, Math.round(Number(frostOptions.frostOpacity ?? 100))));
        frostLayer.style.display = 'block';
        frostLayer.style.opacity = frostOpacity < 100 ? String(frostOpacity / 100) : '';
        setStyle(frostLayer, 'backgroundImage', `${tintLayerCss('background', paneAlpha('pane'))}, url("${backgroundFrost}")`);
        frostLayer.style.backgroundAttachment = 'fixed';
        frostLayer.style.backgroundSize = 'cover';
        frostLayer.style.backgroundPosition = 'center';
        frostLayer.style.backgroundRepeat = 'no-repeat';
        frostLayer.style.setProperty('-webkit-mask-image', mask);
        frostLayer.style.setProperty('mask-image', mask);
      } else {
        frostLayer.style.display = 'none';
        frostLayer.style.setProperty('-webkit-mask-image', 'none');
        frostLayer.style.setProperty('mask-image', 'none');
      }
    }
    if (mainPane) {
      // Until the user touches the slider, size the demo column to the preview pane so the
      // band is actually visible in a narrow work panel (the expression itself is identical
      // to the one the theme emits).
      if (!previewChatWidthTouched && Date.now() - lastPaneMeasureAt > 250) {
        // Measuring inside the style-write path forced a layout on every keystroke.
        lastPaneMeasureAt = Date.now();
        const paneWidth = Math.round(mainPane.getBoundingClientRect?.().width || 0);
        if (paneWidth > 0) {
          previewChatWidth = clamp(Math.round(paneWidth * 0.62), 360, 1100);
          if (dom.previewChatWidth) dom.previewChatWidth.value = String(previewChatWidth);
          if (dom.previewChatWidthOutput) dom.previewChatWidthOutput.textContent = `${previewChatWidth} px`;
        }
      }
      setStyle(mainPane, '--preview-chat-width', `${previewChatWidth}px`);
    }
    body.style.setProperty('--pi-font-size', `${draft.appearance.fontSize}px`);
    body.style.setProperty('--pi-radius', `${draft.appearance.radius}px`);
    body.style.setProperty('--pi-shadow', draft.appearance.shadow ? '0 12px 28px rgba(0, 0, 0, 0.2)' : 'none');

    let customStyle = typeof doc.getElementById === 'function' ? doc.getElementById('theme-creator-custom-css') : null;
    if (!customStyle) {
      customStyle = doc.createElement('style');
      customStyle.id = 'theme-creator-custom-css';
      doc.head.appendChild(customStyle);
    }
    // Re-appending a style node per edit leaked one into the preview document each time.
    if (customStyle.textContent !== draft.customCss) customStyle.textContent = draft.customCss;
    dom.renderStatus.textContent = 'Preview ready';
  }

  function updateDerived() {
    applyToPreview();
    updateContrast();
    updateMiniCard();
    updateDirtyState();
    updatePresetState();
    dom.modeBadge.textContent = draft.mode === 'light' ? 'Light' : 'Dark';
  }

  function syncControls() {
    dom.themeName.value = draft.name;
    dom.themeDescription.value = draft.description;
    for (const input of dom.modeInputs) input.checked = input.value === draft.mode;

    for (const { key } of TOKEN_DEFS) {
      const controls = colorControls.get(key);
      if (!controls) continue;
      controls.picker.value = draft.tokens[key];
      controls.hex.value = draft.tokens[key];
      controls.hex.removeAttribute('aria-invalid');
      if (controls.alpha) controls.alpha.value = String(tokenAlphaOf(key));
    }

    const fontChoice = getFontChoice(draft.appearance.fontFamily);
    dom.fontChoice.value = fontChoice;
    dom.customFontField.hidden = fontChoice !== 'custom';
    dom.customFontFamily.value = fontChoice === 'custom' ? draft.appearance.fontFamily : '';

    dom.fontSizeRange.value = String(draft.appearance.fontSize);
    dom.fontSizeNumber.value = String(draft.appearance.fontSize);
    dom.fontSizeOutput.textContent = `${draft.appearance.fontSize} px`;
    dom.radiusRange.value = String(draft.appearance.radius);
    dom.radiusNumber.value = String(draft.appearance.radius);
    dom.radiusOutput.textContent = `${draft.appearance.radius} px`;
    dom.shadowToggle.checked = draft.appearance.shadow;
    dom.customCss.value = draft.customCss;
    syncImageControls();
    syncGlassControls();
  }

  // Surface glass: null means "derive from the image opacity" (see paneAlpha).
  function syncGlassControls() {
    const seeThroughValue = normalizePanelOpacity(draft.seeThrough);
    if (dom.panelSeeThrough) {
      dom.panelSeeThrough.value = String(seeThroughValue);
      if (dom.panelSeeThroughOutput) dom.panelSeeThroughOutput.textContent = `${seeThroughValue}%`;
    }
    for (const key of GLASS_KEYS) {
      const controls = dom.glassControls ? dom.glassControls[key] : null;
      if (!controls) continue;
      const stored = draft.glass ? draft.glass[key] : null;
      const isAuto = stored === null || stored === undefined;
      const value = isAuto ? Math.round(100 * paneAlpha(key)) : clamp(Math.round(Number(stored)), 0, 100);
      if (controls.range) {
        controls.range.value = String(value);
        controls.range.setAttribute('aria-disabled', String(isAuto));
      }
      if (controls.output) controls.output.textContent = `${value}%`;
      if (controls.auto) controls.auto.setAttribute('aria-pressed', String(isAuto));
      if (controls.row) controls.row.classList.toggle('is-auto', isAuto);
    }
  }

  function getFontChoice(fontFamily) {
    const match = Object.entries(FONT_STACKS).find(([key, value]) => key !== 'custom' && value === fontFamily);
    return match ? match[0] : 'custom';
  }

  function safeImageCss(value) {
    return typeof value === 'string' && value.length <= IMAGE_MAX_LENGTH && IMAGE_DATA_URI.test(value) ? value : '';
  }

  function syncImageControls() {
    for (const controls of imageControls.values()) syncImageControl(controls);
  }

  function syncImageControl(controls) {
    const { key, card, input, preview, placeholder, status, removeButton, filename } = controls;
    const value = safeImageCss(draft.images[key]);
    const options = imageOptionsFor(key);
    const gradient = options.gradient;
    const color = imageBaseColor(key);
    controls.busy = false;
    card.classList.remove('is-busy', 'is-dragover');
    card.setAttribute('aria-busy', 'false');
    input.disabled = false;
    preview.hidden = !value;
    placeholder.hidden = Boolean(value);
    if (value) {
      // Re-assigning a megabyte-sized data URI restarts the image load on every slider
      // event, so only touch the element when the picture actually changed.
      if (preview.getAttribute('src') !== value) preview.src = value;
    } else preview.removeAttribute('src');
    removeButton.disabled = !value;
    status.classList.remove('is-error');
    const tags = [];
    if (options.crop) tags.push('cutout');
    if (options.blur > 0) tags.push(`blur ${options.blur}px`);
    if (options.frost > 0) tags.push(`panels ${options.frost}px`);
    if (gradient) tags.push('gradient');
    if (!draft.sources[key] && draft.bakeVersion < BAKE_VERSION && (options.blur > 0 || options.frost > 0)) {
      tags.push('legacy blur — choose the image again');
    }
    status.textContent = value
      ? `${filename || 'Stored image'}${tags.length ? ` · ${tags.join(' · ')}` : ''} · Ready`
      : 'No image selected';
    const settings = controls.settings;
    if (!settings) return;
    const percent = Math.round(options.opacity * 100);
    settings.opacityRange.value = String(percent);
    settings.opacityNumber.value = String(percent);
    settings.opacityOutput.textContent = `${percent}%`;
    settings.blurRange.value = String(options.blur);
    settings.blurNumber.value = String(options.blur);
    settings.blurOutput.textContent = `${options.blur} px`;
    const axisBlur = { ...DEFAULT_AXIS_BLUR, ...(isObject(options.axisBlur) ? options.axisBlur : {}) };
    if (settings.axisBlurRange) {
      settings.axisBlurRange.value = String(axisBlur.strength);
      if (settings.axisBlurNumber) settings.axisBlurNumber.value = String(axisBlur.strength);
      if (settings.axisBlurOutput) settings.axisBlurOutput.textContent = `${axisBlur.strength} px`;
      if (settings.axisBlurAngle) settings.axisBlurAngle.value = String(axisBlur.angle);
      if (settings.axisBlurAngleOutput) settings.axisBlurAngleOutput.textContent = `${axisBlur.angle}°`;
    }
    settings.frostRange.value = String(options.frost);
    settings.frostNumber.value = String(options.frost);
    settings.frostOutput.textContent = `${options.frost} px`;
    settings.frostStrengthRange.value = String(options.frostStrength);
    settings.frostStrengthNumber.value = String(options.frostStrength);
    settings.frostStrengthOutput.textContent = `${options.frostStrength}%`;
    for (const button of settings.frostModeButtons) button.setAttribute('aria-pressed', String(button.dataset.frostMode === options.frostMode));
    const banded = options.frostMode === 'sides' || options.frostMode === 'center';
    settings.frostFollowRow.hidden = !banded;
    settings.frostFollow.checked = options.frostFollow;
    settings.frostBandRow.hidden = !banded || options.frostFollow;
    settings.frostBand.value = String(options.frostBand);
    settings.frostBandOutput.textContent = `${options.frostBand}%`;
    if (settings.frostHint) settings.frostHint.hidden = options.frost > 0;
    settings.colorPicker.value = gradient ? gradient.from : color;
    settings.colorHex.value = gradient ? gradient.from : color;
    settings.colorHex.removeAttribute('aria-invalid');
    settings.autoButton.setAttribute('aria-pressed', String(!options.color && !gradient));
    settings.autoButton.disabled = !value;
    settings.gradientToggle.setAttribute('aria-pressed', String(Boolean(gradient)));
    settings.gradientRow.hidden = !gradient;
    if (gradient) {
      settings.gradientFrom.value = gradient.from;
      settings.gradientTo.value = gradient.to;
      settings.gradientAngle.value = String(gradient.angle);
      settings.gradientAngleOutput.textContent = `${gradient.angle}°`;
      if (settings.gradientFromAlpha) settings.gradientFromAlpha.value = String(gradient.fromAlpha ?? 100);
      if (settings.gradientToAlpha) settings.gradientToAlpha.value = String(gradient.toAlpha ?? 100);
      if (settings.gradientPreview) settings.gradientPreview.style.background = gradientSwatchCss(gradient);
    }
    settings.cropButton.disabled = !value;
    settings.cropState.textContent = options.crop
      ? `Cutout ${Math.round(options.crop.w * 100)}% × ${Math.round(options.crop.h * 100)}%`
      : value ? 'Full image' : 'No image';
    for (const target of ['look', 'frostLook']) {
      const look = { ...DEFAULT_LOOK, ...(isObject(options[target]) ? options[target] : {}) };
      for (const field of LOOK_KEYS) {
        const entry = settings[target] && settings[target][field];
        if (!entry) continue;
        if (entry.range) entry.range.value = String(look[field]);
        if (entry.output) entry.output.textContent = `${look[field]}%`;
      }
    }
    const edge = { ...DEFAULT_EDGE, ...(isObject(options.edge) ? options.edge : {}) };
    if (settings.edgeWidth) {
      settings.edgeWidth.value = String(edge.width);
      if (settings.edgeWidthOutput) settings.edgeWidthOutput.textContent = `${edge.width} px`;
    }
    if (settings.edgeColorPicker) settings.edgeColorPicker.value = edge.color || draft.tokens.border;
    if (settings.edgeColorHex) {
      settings.edgeColorHex.value = edge.color;
      settings.edgeColorHex.placeholder = draft.tokens.border;
      settings.edgeColorHex.removeAttribute('aria-invalid');
    }
    if (settings.edgeAutoButton) settings.edgeAutoButton.setAttribute('aria-pressed', String(!edge.color));
    if (settings.edgeAlpha) {
      settings.edgeAlpha.value = String(edge.alpha);
      if (settings.edgeAlphaOutput) settings.edgeAlphaOutput.textContent = `${edge.alpha}%`;
    }
    if (settings.edgeOffset) {
      settings.edgeOffset.value = String(edge.offset);
      if (settings.edgeOffsetOutput) settings.edgeOffsetOutput.textContent = `${edge.offset} px`;
    }
    if (settings.edgeFeather) {
      settings.edgeFeather.value = String(options.frostFeather);
      if (settings.edgeFeatherOutput) settings.edgeFeatherOutput.textContent = `${options.frostFeather} px`;
    }
    if (settings.frostOpacity) {
      settings.frostOpacity.value = String(options.frostOpacity);
      if (settings.frostOpacityOutput) settings.frostOpacityOutput.textContent = `${options.frostOpacity}%`;
    }
  }

  function initializeImageControls() {
    for (const card of dom.imageCards) {
      const key = card.dataset.imageKey;
      if (!IMAGE_KEYS.includes(key)) continue;
      const input = card.querySelector('input[type="file"]');
      const preview = card.querySelector('.image-preview img');
      const placeholder = card.querySelector('.image-placeholder');
      const status = card.querySelector('.image-status');
      const chooseButton = card.querySelector('[data-image-action="choose"]');
      const removeButton = card.querySelector('[data-image-action="remove"]');
      const controls = { key, card, input, preview, placeholder, status, chooseButton, removeButton, filename: '', busy: false, request: 0, sourceData: null, settings: null, rebuildToken: 0, rebuildTimer: null };
      
      imageControls.set(key, controls);
      controls.settings = createImageSettings(controls);
      chooseButton.addEventListener('click', () => input.click());
      input.addEventListener('change', () => {
        const file = input.files && input.files[0];
        input.value = '';
        if (file) uploadImage(controls, file);
      });
      removeButton.addEventListener('click', () => removeImage(controls));
      card.addEventListener('dragover', (event) => {
        event.preventDefault();
        card.classList.add('is-dragover');
      });
      card.addEventListener('dragleave', (event) => {
        if (!card.contains(event.relatedTarget)) card.classList.remove('is-dragover');
      });
      card.addEventListener('drop', (event) => {
        event.preventDefault();
        card.classList.remove('is-dragover');
        const file = event.dataTransfer && event.dataTransfer.files[0];
        if (file) uploadImage(controls, file);
      });
      syncImageControl(controls);
    }
  }

  function createImageSettings(controls) {
    const { key, card } = controls;
    const host = card.querySelector('[data-image-settings]');
    if (!host) return null;
    const label = key === 'background' ? 'App background' : 'Sidebar background';
    const id = `${key}Image`;
    // A look property (brightness, contrast, saturation) is always baked into the bitmap.
    const lookSlider = (group, field, scope) => {
      const name = `${group}${field.charAt(0).toUpperCase()}${field.slice(1)}`;
      const title = field === 'saturate' ? 'Saturation' : field === 'contrast' ? 'Contrast' : 'Brightness';
      const min = field === 'saturate' ? 0 : 20;
      return `
        <div class="range-label">
          <label for="${id}${name}">${title}</label>
          <output id="${id}${name}Output" for="${id}${name}">100%</output>
        </div>
        <div class="range-controls look-controls">
          <input id="${id}${name}" type="range" min="${min}" max="200" step="5" aria-label="${label} ${scope} ${title.toLowerCase()}">
        </div>`;
    };
    const lookControls = (group) => Object.fromEntries(LOOK_KEYS.map((field) => {
      const name = `${id}${group}${field.charAt(0).toUpperCase()}${field.slice(1)}`;
      return [field, { range: host.querySelector(`#${name}`), output: host.querySelector(`#${name}Output`) }];
    }));
    host.innerHTML = `
      <div class="image-setting">
        <div class="range-label">
          <label for="${id}Opacity">Image opacity</label>
          <output id="${id}OpacityOutput" for="${id}Opacity ${id}OpacityNumber">65%</output>
        </div>
        <div class="range-controls">
          <input id="${id}Opacity" type="range" min="0" max="100" step="1" aria-describedby="imageHelp">
          <input id="${id}OpacityNumber" type="number" min="0" max="100" step="1" aria-label="${label} image opacity percent">
        </div>
      </div>
      <div class="image-setting">
        <div class="range-label">
          <label for="${id}Blur">Image blur</label>
          <output id="${id}BlurOutput" for="${id}Blur ${id}BlurNumber">0 px</output>
        </div>
        <div class="range-controls">
          <input id="${id}Blur" type="range" min="0" max="${MAX_BLUR}" step="1" aria-describedby="imageBlurHelp">
          <input id="${id}BlurNumber" type="number" min="0" max="${MAX_BLUR}" step="1" aria-label="${label} image blur in pixels">
        </div>
      </div>
      <div class="image-setting image-axis-blur">
        <div class="range-label">
          <label for="${id}AxisBlur">Directional blur</label>
          <output id="${id}AxisBlurOutput" for="${id}AxisBlur ${id}AxisBlurNumber">0 px</output>
        </div>
        <div class="range-controls">
          <input id="${id}AxisBlur" type="range" min="0" max="${MAX_BLUR}" step="1" aria-label="${label} directional blur in pixels">
          <input id="${id}AxisBlurNumber" type="number" min="0" max="${MAX_BLUR}" step="1" aria-label="${label} directional blur in pixels">
        </div>
        <div class="range-controls gradient-angle">
          <input id="${id}AxisBlurAngle" type="range" min="0" max="360" step="15" aria-label="${label} directional blur angle">
          <output id="${id}AxisBlurAngleOutput" for="${id}AxisBlurAngle">180°</output>
        </div>
        <p class="field-help">Sharp at one end, blurred at the other, along this angle. Baked into the image once.</p>
      </div>
      <div class="image-setting image-look-setting">
        <div class="range-label"><span>Image look</span></div>
        ${LOOK_KEYS.map((field) => lookSlider('Look', field, 'image')).join('')}
      </div>
      <div class="image-setting"${key === 'background' ? '' : ' hidden'}>
        <div class="range-label">
          <label for="${id}Frost">Blur under panels</label>
          <output id="${id}FrostOutput" for="${id}Frost ${id}FrostNumber">0 px</output>
        </div>
        <div class="range-controls">
          <input id="${id}Frost" type="range" min="0" max="${MAX_BLUR}" step="1" aria-describedby="imageBlurHelp">
          <input id="${id}FrostNumber" type="number" min="0" max="${MAX_BLUR}" step="1" aria-label="${label} blur under panels in pixels">
        </div>
        <div class="range-label">
          <label for="${id}FrostStrength">Frost strength</label>
          <output id="${id}FrostStrengthOutput" for="${id}FrostStrength ${id}FrostStrengthNumber">100%</output>
        </div>
        <div class="range-controls">
          <input id="${id}FrostStrength" type="range" min="0" max="100" step="5" aria-describedby="imageBlurHelp">
          <input id="${id}FrostStrengthNumber" type="number" min="0" max="100" step="5" aria-label="${label} frost strength percent">
        </div>
        <div class="range-label">
          <label for="${id}FrostOpacity">Frost opacity</label>
          <output id="${id}FrostOpacityOutput" for="${id}FrostOpacity">100%</output>
        </div>
        <div class="range-controls look-controls">
          <input id="${id}FrostOpacity" type="range" min="0" max="100" step="5" aria-label="${label} frost opacity percent">
        </div>
        <div class="range-label"><span>Blur placement</span></div>
        <div class="crop-presets frost-mode-row" role="group" aria-label="${label} blur placement">
          <button type="button" class="crop-chip" data-frost-mode="off" aria-pressed="false">Off</button>
          <button type="button" class="crop-chip" data-frost-mode="panels" aria-pressed="true">Panels</button>
          <button type="button" class="crop-chip" data-frost-mode="sides" aria-pressed="false">Sides of chat</button>
          <button type="button" class="crop-chip" data-frost-mode="center" aria-pressed="false">Chat column</button>
        </div>
        <label class="frost-follow" data-frost-follow-row>
          <input type="checkbox" data-frost-follow>
          <span>Follow chat width</span>
        </label>
        <div class="range-controls" data-frost-band-row>
          <input type="range" min="1" max="45" step="1" data-frost-band aria-label="${label} blur band width percent">
          <output data-frost-band-output>18%</output>
        </div>
        <div class="range-label"><span>Blurred area look</span></div>
        ${LOOK_KEYS.map((field) => lookSlider('FrostLook', field, 'blurred area')).join('')}
        <div class="range-label edge-heading" role="group" aria-label="${label} frost edge"><span>Frost edge</span></div>
        <div class="range-label">
          <label for="${id}EdgeWidth">Edge width</label>
          <output id="${id}EdgeWidthOutput" for="${id}EdgeWidth">0 px</output>
        </div>
        <div class="range-controls look-controls">
          <input id="${id}EdgeWidth" type="range" min="0" max="6" step="1" aria-label="${label} frost edge width in pixels">
        </div>
        <div class="range-label">
          <label for="${id}EdgeFeather">Edge blend</label>
          <output id="${id}EdgeFeatherOutput" for="${id}EdgeFeather">0 px</output>
        </div>
        <div class="range-controls look-controls">
          <input id="${id}EdgeFeather" type="range" min="0" max="120" step="4" aria-label="${label} frost edge blend in pixels">
        </div>
        <div class="range-label">
          <label for="${id}EdgeColor">Edge colour</label>
          <span class="image-color-actions">
            <button class="text-button image-auto-button" type="button" data-edge-color-auto aria-pressed="true" title="Follow the theme border color">Auto</button>
          </span>
        </div>
        <div class="color-control">
          <input id="${id}EdgeColor" type="color" aria-label="${label} frost edge color">
          <input id="${id}EdgeColorHex" class="hex-input" type="text" maxlength="7" spellcheck="false" aria-label="${label} frost edge color hex">
        </div>
        <div class="range-label">
          <label for="${id}EdgeAlpha">Edge opacity</label>
          <output id="${id}EdgeAlphaOutput" for="${id}EdgeAlpha">100%</output>
        </div>
        <div class="alpha-control">
          <input id="${id}EdgeAlpha" class="alpha-input" type="number" min="0" max="100" step="1" aria-label="${label} frost edge opacity percent">
          <span class="alpha-suffix" aria-hidden="true">%</span>
        </div>
        <div class="range-label">
          <label for="${id}EdgeOffset">Edge offset</label>
          <output id="${id}EdgeOffsetOutput" for="${id}EdgeOffset">8 px</output>
        </div>
        <div class="range-controls look-controls">
          <input id="${id}EdgeOffset" type="range" min="0" max="40" step="1" aria-label="${label} frost edge offset in pixels">
        </div>
        <p class="field-help frost-hint" data-frost-hint hidden>This placement needs a frosted copy: set “Blur under panels” above 0 px.</p>
      </div>
      <div class="image-setting">
        <div class="range-label">
          <label for="${id}Color">Backdrop color</label>
          <span class="image-color-actions">
            <button class="text-button image-auto-button" type="button" data-image-color-auto aria-pressed="true" title="Follow the theme background color">Auto</button>
            <button class="text-button image-gradient-button" type="button" data-image-gradient-toggle aria-pressed="false" title="Use a two-color gradient backdrop">Gradient</button>
          </span>
        </div>
        <div class="color-control">
          <input id="${id}Color" type="color" aria-label="${label} backdrop color">
          <input id="${id}ColorHex" class="hex-input" type="text" maxlength="7" spellcheck="false" aria-label="${label} backdrop color hex">
        </div>
      </div>
      <div class="image-setting image-gradient-row" data-image-gradient-row hidden>
        <div class="gradient-swatches">
          <span class="gradient-stop">
            <input id="${id}GradientFrom" type="color" aria-label="${label} gradient start color">
            <input id="${id}GradientFromAlpha" class="alpha-input" type="number" min="0" max="100" step="1" aria-label="${label} gradient start opacity percent">
            <span class="alpha-suffix" aria-hidden="true">%</span>
            <span class="gradient-stop-label">Start</span>
          </span>
          <span class="gradient-stop">
            <input id="${id}GradientTo" type="color" aria-label="${label} gradient end color">
            <input id="${id}GradientToAlpha" class="alpha-input" type="number" min="0" max="100" step="1" aria-label="${label} gradient end opacity percent">
            <span class="alpha-suffix" aria-hidden="true">%</span>
            <span class="gradient-stop-label">End</span>
          </span>
          <span class="gradient-preview" data-image-gradient-preview aria-hidden="true"></span>
        </div>
        <div class="range-controls gradient-angle">
          <input id="${id}GradientAngle" type="range" min="0" max="360" step="15" aria-label="${label} gradient angle">
          <output id="${id}GradientAngleOutput" for="${id}GradientAngle">180°</output>
        </div>
      </div>
      <div class="image-setting image-crop-setting">
        <button class="button button-secondary" type="button" data-image-action="crop" disabled>Choose cutout…</button>
        <span class="image-crop-state" data-image-crop-state>Full image</span>
      </div>`;
    const settings = {
      opacityRange: host.querySelector(`#${id}Opacity`),
      opacityNumber: host.querySelector(`#${id}OpacityNumber`),
      opacityOutput: host.querySelector(`#${id}OpacityOutput`),
      blurRange: host.querySelector(`#${id}Blur`),
      blurNumber: host.querySelector(`#${id}BlurNumber`),
      blurOutput: host.querySelector(`#${id}BlurOutput`),
      frostRange: host.querySelector(`#${id}Frost`),
      frostNumber: host.querySelector(`#${id}FrostNumber`),
      frostOutput: host.querySelector(`#${id}FrostOutput`),
      frostStrengthRange: host.querySelector(`#${id}FrostStrength`),
      frostStrengthNumber: host.querySelector(`#${id}FrostStrengthNumber`),
      frostStrengthOutput: host.querySelector(`#${id}FrostStrengthOutput`),
      frostModeButtons: Array.from(host.querySelectorAll('[data-frost-mode]')),
      frostFollow: host.querySelector('[data-frost-follow]'),
      frostFollowRow: host.querySelector('[data-frost-follow-row]'),
      frostBand: host.querySelector('[data-frost-band]'),
      frostBandRow: host.querySelector('[data-frost-band-row]'),
      frostBandOutput: host.querySelector('[data-frost-band-output]'),
      frostHint: host.querySelector('[data-frost-hint]'),
      colorPicker: host.querySelector(`#${id}Color`),
      colorHex: host.querySelector(`#${id}ColorHex`),
      autoButton: host.querySelector('[data-image-color-auto]'),
      gradientToggle: host.querySelector('[data-image-gradient-toggle]'),
      gradientRow: host.querySelector('[data-image-gradient-row]'),
      gradientFrom: host.querySelector(`#${id}GradientFrom`),
      gradientTo: host.querySelector(`#${id}GradientTo`),
      gradientAngle: host.querySelector(`#${id}GradientAngle`),
      frostOpacity: host.querySelector(`#${id}FrostOpacity`),
      frostOpacityOutput: host.querySelector(`#${id}FrostOpacityOutput`),
      edgeFeather: host.querySelector(`#${id}EdgeFeather`),
      edgeFeatherOutput: host.querySelector(`#${id}EdgeFeatherOutput`),
      edgeOffset: host.querySelector(`#${id}EdgeOffset`),
      edgeOffsetOutput: host.querySelector(`#${id}EdgeOffsetOutput`),
      gradientFromAlpha: host.querySelector(`#${id}GradientFromAlpha`),
      gradientToAlpha: host.querySelector(`#${id}GradientToAlpha`),
      gradientAngleOutput: host.querySelector(`#${id}GradientAngleOutput`),
      gradientPreview: host.querySelector('[data-image-gradient-preview]'),
      axisBlurRange: host.querySelector(`#${id}AxisBlur`),
      axisBlurNumber: host.querySelector(`#${id}AxisBlurNumber`),
      axisBlurOutput: host.querySelector(`#${id}AxisBlurOutput`),
      axisBlurAngle: host.querySelector(`#${id}AxisBlurAngle`),
      axisBlurAngleOutput: host.querySelector(`#${id}AxisBlurAngleOutput`),
      cropButton: host.querySelector('[data-image-action="crop"]'),
      cropState: host.querySelector('[data-image-crop-state]'),
      look: lookControls('Look'),
      frostLook: lookControls('FrostLook'),
      edgeWidth: host.querySelector(`#${id}EdgeWidth`),
      edgeWidthOutput: host.querySelector(`#${id}EdgeWidthOutput`),
      edgeColorPicker: host.querySelector(`#${id}EdgeColor`),
      edgeColorHex: host.querySelector(`#${id}EdgeColorHex`),
      edgeAutoButton: host.querySelector('[data-edge-color-auto]'),
      edgeAlpha: host.querySelector(`#${id}EdgeAlpha`),
      edgeAlphaOutput: host.querySelector(`#${id}EdgeAlphaOutput`)
    };
    const commitPercent = (raw, apply) => {
      const numeric = Number(raw);
      if (!Number.isFinite(numeric)) {
        syncImageControl(controls);
        return;
      }
      const value = clamp(Math.round(numeric), 0, 100);
      apply(value);
    };
    settings.opacityRange.addEventListener('input', () => commitPercent(settings.opacityRange.value, (value) => setImageOpacity(controls, value)));
    settings.opacityNumber.addEventListener('input', () => commitPercent(settings.opacityNumber.value, (value) => setImageOpacity(controls, value)));
    const commitBlur = (raw) => {
      const numeric = Number(raw);
      if (!Number.isFinite(numeric)) {
        syncImageControl(controls);
        return;
      }
      setImageBlur(controls, 'blur', clamp(Math.round(numeric), 0, MAX_BLUR));
    };
    settings.blurRange.addEventListener('input', () => commitBlur(settings.blurRange.value));
    settings.blurNumber.addEventListener('input', () => commitBlur(settings.blurNumber.value));
    const commitAxisBlur = (raw) => {
      const numeric = Number(raw);
      if (!Number.isFinite(numeric)) {
        syncImageControl(controls);
        return;
      }
      setAxisBlur(controls, 'strength', clamp(Math.round(numeric), 0, MAX_BLUR));
    };
    if (settings.axisBlurRange) settings.axisBlurRange.addEventListener('input', () => commitAxisBlur(settings.axisBlurRange.value));
    if (settings.axisBlurNumber) settings.axisBlurNumber.addEventListener('input', () => commitAxisBlur(settings.axisBlurNumber.value));
    if (settings.axisBlurAngle) settings.axisBlurAngle.addEventListener('input', () => setAxisBlur(controls, 'angle', clamp(Math.round(Number(settings.axisBlurAngle.value) || 0), 0, 360)));
    const commitFrost = (raw) => {
      const numeric = Number(raw);
      if (!Number.isFinite(numeric)) {
        syncImageControl(controls);
        return;
      }
      setImageBlur(controls, 'frost', clamp(Math.round(numeric), 0, MAX_BLUR));
    };
    settings.frostRange.addEventListener('input', () => commitFrost(settings.frostRange.value));
    settings.frostNumber.addEventListener('input', () => commitFrost(settings.frostNumber.value));
    const commitFrostStrength = (raw) => {
      const numeric = Number(raw);
      if (!Number.isFinite(numeric)) {
        syncImageControl(controls);
        return;
      }
      setImageBlur(controls, 'frostStrength', clamp(Math.round(numeric), 0, 100));
    };
    settings.frostStrengthRange.addEventListener('input', () => commitFrostStrength(settings.frostStrengthRange.value));
    settings.frostStrengthNumber.addEventListener('input', () => commitFrostStrength(settings.frostStrengthNumber.value));
    for (const button of settings.frostModeButtons) {
      button.addEventListener('click', () => {
        const mode = button.dataset.frostMode;
        const patch = { frostMode: mode };
        if (mode !== 'off' && imageOptionsFor(key).frost === 0) patch.frost = 24;
        patchImageOptions(controls, patch);
        if (patch.frost) scheduleRebuild(controls);
      });
    }
    settings.frostFollow.addEventListener('change', () => {
      patchImageOptions(controls, { frostFollow: settings.frostFollow.checked });
    });
    settings.frostBand.addEventListener('input', () => {
      const value = clamp(Math.round(Number(settings.frostBand.value) || 18), 1, 45);
      patchImageOptions(controls, { frostBand: value });
    });
    settings.colorPicker.addEventListener('input', () => setImageColor(controls, settings.colorPicker.value));
    settings.colorHex.addEventListener('change', () => {
      const value = settings.colorHex.value.trim();
      if (value === '') {
        setImageColor(controls, '');
        return;
      }
      const normalized = value.startsWith('#') ? value : `#${value}`;
      if (!HEX_COLOR.test(normalized)) {
        settings.colorHex.setAttribute('aria-invalid', 'true');
        notify('Backdrop color must be a six-digit hex color.', 'error');
        return;
      }
      setImageColor(controls, normalized.toUpperCase());
    });
    settings.autoButton.addEventListener('click', () => setImageColor(controls, ''));
    settings.gradientToggle.addEventListener('click', () => {
      const current = imageOptionsFor(key).gradient;
      if (current) {
        patchImageOptions(controls, { gradient: null });
        return;
      }
      const from = imageBaseColor(key);
      const to = draft.tokens.accent;
      patchImageOptions(controls, { gradient: { from, to, angle: 135 } });
    });
    const commitGradient = () => {
      const current = imageOptionsFor(key).gradient;
      if (!current) return;
      // Each stop keeps its own transparency, so a gradient can run dark -> transparent.
      const alphaOf = (el, fallback) => {
        const numeric = Number(el && el.value);
        return el && el.value !== '' && Number.isFinite(numeric) ? clamp(Math.round(numeric), 0, 100) : fallback;
      };
      patchImageOptions(controls, {
        gradient: {
          from: settings.gradientFrom.value.toUpperCase(),
          to: settings.gradientTo.value.toUpperCase(),
          angle: clamp(Math.round(Number(settings.gradientAngle.value) || 0), 0, 360),
          fromAlpha: alphaOf(settings.gradientFromAlpha, current.fromAlpha ?? 100),
          toAlpha: alphaOf(settings.gradientToAlpha, current.toAlpha ?? 100)
        }
      });
    };
    settings.gradientFrom.addEventListener('input', commitGradient);
    settings.gradientTo.addEventListener('input', commitGradient);
    settings.gradientAngle.addEventListener('input', commitGradient);
    if (settings.gradientFromAlpha) settings.gradientFromAlpha.addEventListener('input', commitGradient);
    if (settings.gradientToAlpha) settings.gradientToAlpha.addEventListener('input', commitGradient);
    settings.cropButton.addEventListener('click', () => openCropDialog(controls));
    const commitLook = (target, field, raw) => {
      const numeric = Number(raw);
      if (!Number.isFinite(numeric)) return;
      const look = isObject(imageOptionsFor(key)[target]) ? imageOptionsFor(key)[target] : {};
      const min = field === 'saturate' ? 0 : 20;
      patchImageOptions(controls, { [target]: { ...DEFAULT_LOOK, ...look, [field]: clamp(Math.round(numeric), min, 200) } });
      scheduleRebuild(controls);
    };
    for (const target of ['look', 'frostLook']) {
      for (const field of LOOK_KEYS) {
        const entry = settings[target][field];
        if (entry && entry.range) entry.range.addEventListener('input', () => commitLook(target, field, entry.range.value));
      }
    }
    // The frost edge is pure CSS: it never re-bakes the image.
    const commitEdge = (patch) => {
      const edge = isObject(imageOptionsFor(key).edge) ? imageOptionsFor(key).edge : {};
      patchImageOptions(controls, { edge: { ...DEFAULT_EDGE, ...edge, ...patch } });
    };
    if (settings.edgeWidth) {
      settings.edgeWidth.addEventListener('input', () => {
        const numeric = Number(settings.edgeWidth.value);
        if (Number.isFinite(numeric)) commitEdge({ width: clamp(Math.round(numeric), 0, 6) });
      });
    }
    if (settings.edgeColorPicker) {
      settings.edgeColorPicker.addEventListener('input', () => {
        const value = String(settings.edgeColorPicker.value || '');
        commitEdge({ color: HEX_COLOR.test(value) ? value.toUpperCase() : '' });
      });
    }
    if (settings.edgeColorHex) {
      settings.edgeColorHex.addEventListener('change', () => {
        const value = settings.edgeColorHex.value.trim();
        if (value === '') {
          commitEdge({ color: '' });
          return;
        }
        const normalized = value.startsWith('#') ? value : `#${value}`;
        if (!HEX_COLOR.test(normalized)) {
          settings.edgeColorHex.setAttribute('aria-invalid', 'true');
          notify('Edge color must be a six-digit hex color.', 'error');
          return;
        }
        commitEdge({ color: normalized.toUpperCase() });
      });
    }
    if (settings.edgeAutoButton) settings.edgeAutoButton.addEventListener('click', () => commitEdge({ color: '' }));
    if (settings.edgeAlpha) {
      settings.edgeAlpha.addEventListener('input', () => {
        const numeric = Number(settings.edgeAlpha.value);
        if (Number.isFinite(numeric)) commitEdge({ alpha: clamp(Math.round(numeric), 0, 100) });
      });
    }
    if (settings.frostOpacity) {
      settings.frostOpacity.addEventListener('input', () => {
        const numeric = Number(settings.frostOpacity.value);
        if (!Number.isFinite(numeric)) return;
        patchImageOptions(controls, { frostOpacity: clamp(Math.round(numeric), 0, 100) });
        updateDerived();
      });
    }
    if (settings.edgeFeather) {
      settings.edgeFeather.addEventListener('input', () => {
        const numeric = Number(settings.edgeFeather.value);
        if (!Number.isFinite(numeric)) return;
        patchImageOptions(controls, { frostFeather: clamp(Math.round(numeric), 0, 120) });
        updateDerived();
      });
    }
    if (settings.edgeOffset) {
      settings.edgeOffset.addEventListener('input', () => {
        const numeric = Number(settings.edgeOffset.value);
        if (Number.isFinite(numeric)) commitEdge({ offset: clamp(Math.round(numeric), 0, 40) });
      });
    }
    return settings;
  }

  function patchImageOptions(controls, patch) {
    draft.imageOptions[controls.key] = {
      ...DEFAULT_IMAGE_OPTIONS,
      ...imageOptionsFor(controls.key),
      ...patch
    };
    if (controls.settings && controls.settings.gradientPreview) {
      controls.settings.gradientPreview.style.background = gradientSwatchCss(draft.imageOptions[controls.key].gradient);
    }
    syncImageControl(controls);
    // The auto surface opacity derives from the image opacity, so refresh it with the card.
    syncGlassControls();
    updateDerived();
    renderLibrary();
  }

  function setImageOpacity(controls, rawPercent) {
    patchImageOptions(controls, { opacity: clamp(Math.round(Number(rawPercent)), 0, 100) / 100 });
  }

  function setImageColor(controls, color) {
    patchImageOptions(controls, { color: HEX_COLOR.test(color) ? color.toUpperCase() : '' });
  }

  function setImageBlur(controls, field, value) {
    const max = field === 'frostStrength' ? 100 : MAX_BLUR;
    patchImageOptions(controls, { [field]: clamp(Math.round(Number(value)), 0, max) });
    scheduleRebuild(controls);
  }

  function setAxisBlur(controls, field, value) {
    const current = imageOptionsFor(controls.key).axisBlur || DEFAULT_AXIS_BLUR;
    const numeric = Number(value);
    const next = field === 'angle'
      ? { angle: Number.isFinite(numeric) ? ((Math.round(numeric) % 360) + 360) % 360 : current.angle }
      : { strength: Number.isFinite(numeric) ? clamp(Math.round(numeric), 0, MAX_BLUR) : current.strength };
    patchImageOptions(controls, { axisBlur: { ...current, ...next } });
    // The ramp itself is baked, so a new angle needs a re-bake just like a new strength.
    scheduleRebuild(controls);
  }

  function scheduleRebuild(controls) {
    if (!safeImageCss(draft.images[controls.key]) && !controls.sourceData) return;
    controls.rebuildToken = (controls.rebuildToken || 0) + 1;
    const token = controls.rebuildToken;
    if (controls.rebuildTimer) clearTimeout(controls.rebuildTimer);
    controls.rebuildTimer = setTimeout(() => {
      controls.rebuildTimer = null;
      rebuildImages(controls, token);
    }, 160);
  }

  async function rebuildImages(controls, token) {
    const key = controls.key;
    const base = draft.sources[key] || controls.sourceData || safeImageCss(draft.images[key]);
    if (!base) return;
    const options = imageOptionsFor(key);
    controls.rebuilding = true;
    controls.card.classList.add('is-busy');
    try {
      const cropped = options.crop ? await cropDataUri(base, options.crop) : base;
      if (token !== controls.rebuildToken) return;
      const looked = hasLookValue(options.look) ? await filterDataUri(cropped, lookFilterCss(options.look)) : cropped;
      if (token !== controls.rebuildToken) return;
      const sharpSource = options.blur > 0 ? await blurDataUri(looked, options.blur) : looked;
      const axis = { ...DEFAULT_AXIS_BLUR, ...(isObject(options.axisBlur) ? options.axisBlur : {}) };
      const rampedSource = axis.strength > 0 ? await axisBlurDataUri(sharpSource, axis.strength, axis.angle) : sharpSource;
      if (token !== controls.rebuildToken) return;
      const baked = options.blur > 0 || axis.strength > 0 || looked !== cropped;
      const optimized = baked ? rampedSource : await optimizeImage(rampedSource);
      if (token !== controls.rebuildToken) return;
      const sharp = safeImageCss(optimized) ? optimized : sharpSource;
      if (!safeImageCss(sharp)) throw new Error('The blurred image is too large. Try a smaller image.');
      let frost = '';
      // The frosted copy only makes sense for the app backdrop: it is what shows
      // through where the UI sits on top of it. A sidebar image is its own surface.
      if (key === 'background' && options.frost > 0) {
        const strength = clamp(options.frostStrength, 0, 100) / 100;
        if (strength > 0) {
          const frostedRaw = await blurDataUri(cropped, options.blur + options.frost);
          const frosted = hasLookValue(options.frostLook) ? await filterDataUri(frostedRaw, lookFilterCss(options.frostLook)) : frostedRaw;
          frost = strength >= 1 || !safeImageCss(frosted)
            ? (safeImageCss(frosted) ? frosted : '')
            : await blendDataUri(sharp, frosted, strength);
          if (!safeImageCss(frost)) frost = '';
        }
      }
      if (token !== controls.rebuildToken) return;
      draft.images[key] = sharp;
      draft.frostImages[key] = frost;
      draft.bakeVersion = BAKE_VERSION;
      controls.sourceData = base;
      syncImageControl(controls);
      updateDerived();
      renderLibrary();
    } catch (error) {
      if (token === controls.rebuildToken) notify(error.message || 'The image could not be processed.', 'error');
    } finally {
      if (token === controls.rebuildToken) {
        controls.rebuilding = false;
        controls.card.classList.remove('is-busy');
      }
    }
  }

  function lookFilterCss(look) {
    const value = isObject(look) ? look : {};
    const read = (key) => {
      const numeric = Number(value[key]);
      return Number.isFinite(numeric) ? numeric : DEFAULT_LOOK[key];
    };
    return `brightness(${read('brightness')}%) contrast(${read('contrast')}%) saturate(${read('saturate')}%)`;
  }

  function hasLookValue(look) {
    if (!isObject(look)) return false;
    return LOOK_KEYS.some((key) => {
      const numeric = Number(look[key]);
      return Number.isFinite(numeric) && numeric !== DEFAULT_LOOK[key];
    });
  }

  // Bakes brightness/contrast/saturation into the stored bitmap, exactly like the blur,
  // so an applied theme pays no filter cost while it is active.
  function filterDataUri(dataUri, filter) {
    return new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => {
        try {
          const scale = Math.min(1, 1920 / Math.max(image.naturalWidth, image.naturalHeight));
          const width = Math.max(1, Math.round(image.naturalWidth * scale));
          const height = Math.max(1, Math.round(image.naturalHeight * scale));
          const out = document.createElement('canvas');
          out.width = width;
          out.height = height;
          const context = out.getContext('2d');
          if (!context) throw new Error('Canvas is unavailable.');
          context.imageSmoothingEnabled = true;
          context.imageSmoothingQuality = 'high';
          if (typeof context.filter === 'string') context.filter = filter;
          context.drawImage(image, 0, 0, width, height);
          resolve(out.toDataURL('image/webp', 0.88));
        } catch (error) {
          reject(error);
        }
      };
      image.onerror = () => reject(new Error('The image could not be decoded.'));
      image.src = dataUri;
    });
  }

  function blurDataUri(dataUri, radius) {
    const amount = clamp(Number(radius) || 0, 0, MAX_BLUR * 2);
    if (amount <= 0) return Promise.resolve(dataUri);
    return new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => {
        try {
          const scale = Math.min(1, 1920 / Math.max(image.naturalWidth, image.naturalHeight));
          const width = Math.max(1, Math.round(image.naturalWidth * scale));
          const height = Math.max(1, Math.round(image.naturalHeight * scale));
          const pad = Math.max(2, Math.ceil(amount * 1.5));

          // Source canvas padded with edge copies so the blur has real pixels past the
          // border (otherwise the frame fades to transparent) while keeping a 1:1 scale.
          const widened = document.createElement('canvas');
          widened.width = width + pad * 2;
          widened.height = height + pad * 2;
          const wideContext = widened.getContext('2d');
          if (!wideContext) throw new Error('Canvas is unavailable.');
          wideContext.imageSmoothingEnabled = true;
          wideContext.imageSmoothingQuality = 'high';
          for (let dx = -1; dx <= 1; dx += 1) {
            for (let dy = -1; dy <= 1; dy += 1) {
              wideContext.drawImage(image, pad + dx * width, pad + dy * height, width, height);
            }
          }

          // One Gaussian pass (Skia), baked into the stored asset. Nothing is blurred
          // while the theme is active, and the debounce keeps re-bakes off the hot path.
          const out = document.createElement('canvas');
          out.width = width;
          out.height = height;
          const context = out.getContext('2d');
          if (!context) throw new Error('Canvas is unavailable.');
          context.imageSmoothingEnabled = true;
          context.imageSmoothingQuality = 'high';
          const supportsFilter = typeof context.filter === 'string';
          if (supportsFilter) context.filter = `blur(${amount}px)`;
          context.drawImage(widened, -pad, -pad, widened.width, widened.height);
          resolve(out.toDataURL('image/webp', 0.86));
        } catch (error) {
          reject(error);
        }
      };
      image.onerror = () => reject(new Error('The image could not be decoded.'));
      image.src = dataUri;
    });
  }

  function blendDataUri(baseUri, topUri, alpha) {
    const load = (source) => new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('The image could not be decoded.'));
      image.src = source;
    });
    return Promise.all([load(baseUri), load(topUri)]).then(([base, top]) => {
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, base.naturalWidth);
      canvas.height = Math.max(1, base.naturalHeight);
      const context = canvas.getContext('2d');
      if (!context) throw new Error('Canvas is unavailable.');
      context.drawImage(base, 0, 0, canvas.width, canvas.height);
      context.globalAlpha = clamp(alpha, 0, 1);
      context.drawImage(top, 0, 0, canvas.width, canvas.height);
      context.globalAlpha = 1;
      return canvas.toDataURL('image/webp', 0.86);
    });
  }

  // Directional blur: a copy blurred by `strength`, revealed along `angle`, so one end of
  // the image stays sharp while the other softens. Uses the CSS angle convention (0deg
  // points up) so it agrees with the gradient angle control beside it. Baked once.
  function axisBlurDataUri(baseUri, strength, angle) {
    const amount = clamp(Number(strength) || 0, 0, MAX_BLUR);
    if (amount <= 0) return Promise.resolve(baseUri);
    const load = (source) => new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('The image could not be decoded.'));
      image.src = source;
    });
    return blurDataUri(baseUri, amount)
      .then((blurredUri) => Promise.all([load(baseUri), load(blurredUri)]))
      .then(([sharp, blurred]) => {
        const width = Math.max(1, sharp.naturalWidth);
        const height = Math.max(1, sharp.naturalHeight);
        const makeCanvas = () => {
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          return canvas;
        };
        const maskCanvas = makeCanvas();
        const maskContext = maskCanvas.getContext('2d');
        if (!maskContext) throw new Error('Canvas is unavailable.');
        maskContext.drawImage(blurred, 0, 0, width, height);
        // Keep only what the ramp covers: clear at the axis start, opaque at its end.
        maskContext.globalCompositeOperation = 'destination-in';
        const radians = ((Number(angle) || 0) % 360) * Math.PI / 180;
        const dirX = Math.sin(radians);
        const dirY = -Math.cos(radians);
        const half = Math.max(1, Math.abs(width * dirX) + Math.abs(height * dirY)) / 2;
        const gradient = maskContext.createLinearGradient(
          width / 2 - dirX * half, height / 2 - dirY * half,
          width / 2 + dirX * half, height / 2 + dirY * half
        );
        gradient.addColorStop(0, 'rgba(0, 0, 0, 0)');
        gradient.addColorStop(1, 'rgba(0, 0, 0, 1)');
        maskContext.fillStyle = gradient;
        maskContext.fillRect(0, 0, width, height);
        const out = makeCanvas();
        const context = out.getContext('2d');
        if (!context) throw new Error('Canvas is unavailable.');
        context.drawImage(sharp, 0, 0, width, height);
        context.drawImage(maskCanvas, 0, 0);
        return out.toDataURL('image/webp', 0.86);
      });
  }

  function cropDataUri(dataUri, rect) {
    return new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => {
        try {
          const sourceWidth = image.naturalWidth;
          const sourceHeight = image.naturalHeight;
          const sx = clamp(Math.round(rect.x * sourceWidth), 0, Math.max(0, sourceWidth - 1));
          const sy = clamp(Math.round(rect.y * sourceHeight), 0, Math.max(0, sourceHeight - 1));
          const sw = clamp(Math.round(rect.w * sourceWidth), 1, sourceWidth - sx);
          const sh = clamp(Math.round(rect.h * sourceHeight), 1, sourceHeight - sy);
          const scale = Math.min(1, 2560 / Math.max(sw, sh));
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(sw * scale));
          canvas.height = Math.max(1, Math.round(sh * scale));
          const context = canvas.getContext('2d');
          if (!context) {
            reject(new Error('Canvas is unavailable.'));
            return;
          }
          context.drawImage(image, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
          resolve(canvas.toDataURL('image/webp', 0.88));
        } catch (error) {
          reject(error);
        }
      };
      image.onerror = () => reject(new Error('The image could not be decoded.'));
      image.src = dataUri;
    });
  }

  function cropRectStyle(rect) {
    return {
      left: `${rect.x * 100}%`,
      top: `${rect.y * 100}%`,
      width: `${rect.w * 100}%`,
      height: `${rect.h * 100}%`
    };
  }

  function renderCropBox() {
    if (!cropSession) return;
    const box = dom.cropBox;
    const style = cropRectStyle(cropSession.rect);
    box.hidden = false;
    box.style.left = style.left;
    box.style.top = style.top;
    box.style.width = style.width;
    box.style.height = style.height;
    const image = dom.cropImage;
    const pixelWidth = Math.round(cropSession.rect.w * (image.naturalWidth || 0));
    const pixelHeight = Math.round(cropSession.rect.h * (image.naturalHeight || 0));
    dom.cropSize.textContent = `${pixelWidth} × ${pixelHeight}`;
  }

  function openCropDialog(controls) {
    const value = safeImageCss(draft.images[controls.key]);
    if (!value) return;
    cropSession = {
      controls,
      source: controls.sourceData || safeImageCss(draft.sources[controls.key]) || value,
      rect: normalizeCrop(imageOptionsFor(controls.key).crop) || DEFAULT_CROP_RECT,
      aspect: 'free',
      drag: null
    };
    dom.cropTitle.textContent = controls.key === 'background' ? 'App background cutout' : 'Sidebar background cutout';
    dom.cropImage.src = cropSession.source;
    dom.cropBox.hidden = true;
    for (const button of dom.cropAspectButtons) button.setAttribute('aria-pressed', String(button.dataset.cropAspect === 'free'));
    if (typeof dom.cropDialog.showModal === 'function') dom.cropDialog.showModal();
    else dom.cropDialog.setAttribute('open', '');
    if (dom.cropImage.complete) renderCropBox();
  }

  function closeCropDialog() {
    cropSession = null;
    if (dom.cropDialog.open) dom.cropDialog.close();
  }

  function cropPointFromEvent(event) {
    const image = dom.cropImage;
    const bounds = image.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return null;
    return {
      x: clamp((event.clientX - bounds.left) / bounds.width, 0, 1),
      y: clamp((event.clientY - bounds.top) / bounds.height, 0, 1)
    };
  }

  function fitCropAspect(rect) {
    if (!cropSession || cropSession.aspect === 'free') return rect;
    const image = dom.cropImage;
    const sourceWidth = image.naturalWidth || 1;
    const sourceHeight = image.naturalHeight || 1;
    const [rawWidth, rawHeight] = cropSession.aspect.split(':').map(Number);
    if (!rawWidth || !rawHeight) return rect;
    const ratio = rawWidth / rawHeight;
    let width = rect.w;
    let height = (width * sourceWidth) / (ratio * sourceHeight);
    if (rect.y + height > 1) {
      height = 1 - rect.y;
      width = (height * sourceHeight * ratio) / sourceWidth;
    }
    if (rect.x + width > 1) {
      width = 1 - rect.x;
      height = (width * sourceWidth) / (ratio * sourceHeight);
    }
    return {
      x: clamp(rect.x, 0, 1 - MIN_CROP_SIZE),
      y: clamp(rect.y, 0, 1 - MIN_CROP_SIZE),
      w: clamp(width, MIN_CROP_SIZE, 1 - rect.x),
      h: clamp(height, MIN_CROP_SIZE, 1 - rect.y)
    };
  }

  function updateCropDrag(event) {
    if (!cropSession || !cropSession.drag) return;
    const point = cropPointFromEvent(event);
    if (!point) return;
    const drag = cropSession.drag;
    let rect;
    if (drag.mode === 'move') {
      const x = clamp(point.x - drag.offsetX, 0, 1 - drag.startRect.w);
      const y = clamp(point.y - drag.offsetY, 0, 1 - drag.startRect.h);
      rect = { x, y, w: drag.startRect.w, h: drag.startRect.h };
    } else {
      const anchorX = drag.mode === 'resize' ? drag.startRect.x : drag.anchorX;
      const anchorY = drag.mode === 'resize' ? drag.startRect.y : drag.anchorY;
      const left = Math.min(anchorX, point.x);
      const top = Math.min(anchorY, point.y);
      rect = {
        x: left,
        y: top,
        w: Math.max(MIN_CROP_SIZE, Math.abs(point.x - anchorX)),
        h: Math.max(MIN_CROP_SIZE, Math.abs(point.y - anchorY))
      };
    }
    cropSession.rect = fitCropAspect(rect);
    renderCropBox();
  }

  async function applyCropSelection() {
    if (!cropSession) return;
    const { controls, rect, source } = cropSession;
    const full = rect.w >= 0.999 && rect.h >= 0.999;
    controls.sourceData = source;
    draft.imageOptions[controls.key] = {
      ...DEFAULT_IMAGE_OPTIONS,
      ...imageOptionsFor(controls.key),
      crop: full ? null : { ...rect }
    };
    closeCropDialog();
    controls.rebuildToken = (controls.rebuildToken || 0) + 1;
    await rebuildImages(controls, controls.rebuildToken);
    notify(full ? 'Using the full image.' : 'Cutout applied.', 'success');
  }

  function bindCropDialog() {
    const frame = dom.cropImage.parentElement;
    if (!frame || !dom.cropDialog) return;
    frame.addEventListener('pointerdown', (event) => {
      if (!cropSession) return;
      event.preventDefault();
      const point = cropPointFromEvent(event);
      if (!point) return;
      const rect = cropSession.rect;
      const inside = point.x >= rect.x && point.x <= rect.x + rect.w && point.y >= rect.y && point.y <= rect.y + rect.h;
      const fullSelection = rect.w >= 0.999 && rect.h >= 0.999;
      const isHandle = event.target instanceof Element && event.target.hasAttribute('data-crop-handle');
      if (isHandle) {
        cropSession.drag = { mode: 'resize', startRect: { ...rect } };
      } else if (inside && !fullSelection) {
        cropSession.drag = { mode: 'move', startRect: { ...rect }, offsetX: point.x - rect.x, offsetY: point.y - rect.y };
      } else {
        cropSession.drag = { mode: 'draw', anchorX: point.x, anchorY: point.y };
        cropSession.rect = { x: point.x, y: point.y, w: MIN_CROP_SIZE, h: MIN_CROP_SIZE };
        renderCropBox();
      }
      if (frame.setPointerCapture) {
        try { frame.setPointerCapture(event.pointerId); } catch { /* synthetic pointers */ }
      }
      frame.classList.add('is-dragging');
    });
    frame.addEventListener('pointermove', (event) => {
      if (!cropSession || !cropSession.drag) return;
      updateCropDrag(event);
    });
    const endDrag = (event) => {
      if (frame.hasPointerCapture && frame.hasPointerCapture(event.pointerId)) {
        try { frame.releasePointerCapture(event.pointerId); } catch { /* synthetic pointers */ }
      }
      frame.classList.remove('is-dragging');
      if (cropSession) cropSession.drag = null;
    };
    frame.addEventListener('pointerup', endDrag);
    frame.addEventListener('pointercancel', endDrag);
    dom.cropImage.addEventListener('load', () => {
      if (cropSession) renderCropBox();
    });
    for (const button of dom.cropAspectButtons) {
      button.addEventListener('click', () => {
        if (!cropSession) return;
        cropSession.aspect = button.dataset.cropAspect;
        for (const other of dom.cropAspectButtons) other.setAttribute('aria-pressed', String(other === button));
        cropSession.rect = fitCropAspect(cropSession.rect);
        renderCropBox();
      });
    }
    dom.cropReset.addEventListener('click', () => {
      if (!cropSession) return;
      cropSession.rect = { x: 0, y: 0, w: 1, h: 1 };
      renderCropBox();
    });
    dom.cropUse.addEventListener('click', () => applyCropSelection());
    dom.cropDialog.addEventListener('close', () => {
      cropSession = null;
    });
    dom.cropDialog.addEventListener('click', (event) => {
      if (event.target === dom.cropDialog) closeCropDialog();
    });
  }

  function cancelPendingImages() {
    closeCropDialog();
    for (const controls of imageControls.values()) {
      controls.request += 1;
      controls.filename = '';
      controls.sourceData = null;
      controls.rebuildToken = (controls.rebuildToken || 0) + 1;
      if (controls.rebuildTimer) {
        clearTimeout(controls.rebuildTimer);
        controls.rebuildTimer = null;
      }
    }
  }

  function removeImage(controls) {
    controls.request += 1;
    controls.rebuildToken = (controls.rebuildToken || 0) + 1;
    controls.filename = '';
    controls.sourceData = null;
    draft.images[controls.key] = '';
    draft.frostImages[controls.key] = '';
    draft.sources[controls.key] = '';
    draft.imageOptions[controls.key] = { ...DEFAULT_IMAGE_OPTIONS };
    controls.input.value = '';
    syncImageControls();
    updateDerived();
    renderLibrary();
  }

  async function uploadImage(controls, file) {
    const request = ++controls.request;
    controls.filename = file.name || 'Selected image';
    const fail = (message) => {
      if (request !== controls.request) return;
      controls.busy = false;
      controls.card.classList.remove('is-busy');
      controls.card.setAttribute('aria-busy', 'false');
      controls.input.disabled = false;
      controls.status.classList.add('is-error');
      controls.status.textContent = message;
      controls.removeButton.disabled = !safeImageCss(draft.images[controls.key]);
      notify(message, 'error');
    };
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      fail('Choose a PNG, JPEG or WebP image.');
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      fail('Image is larger than 8 MB. Choose a smaller file.');
      return;
    }
    controls.busy = true;
    controls.card.classList.add('is-busy');
    controls.card.setAttribute('aria-busy', 'true');
    controls.input.disabled = true;
    controls.status.classList.remove('is-error');
    controls.status.textContent = 'Optimizing image…';
    let original;
    try {
      original = await readImageFile(file);
    } catch (error) {
      fail('The image could not be read.');
      return;
    }
    if (request !== controls.request) return;
    const optimized = await optimizeImage(original);
    if (request !== controls.request) return;
    const data = safeImageCss(optimized) ? optimized : safeImageCss(original);
    if (!data) {
      fail('The optimized image is too large. Choose a smaller image.');
      return;
    }
    draft.sources[controls.key] = data;
    draft.images[controls.key] = data;
    draft.frostImages[controls.key] = '';
    draft.imageOptions[controls.key] = { ...DEFAULT_IMAGE_OPTIONS, ...imageOptionsFor(controls.key), crop: null };
    controls.sourceData = data;
    syncImageControl(controls);
    updateDerived();
    renderLibrary();
    notify(`${controls.key === 'background' ? 'App' : 'Sidebar'} background updated.`, 'success');
    if (imageOptionsFor(controls.key).blur > 0 || imageOptionsFor(controls.key).frost > 0) {
      controls.rebuildToken = (controls.rebuildToken || 0) + 1;
      await rebuildImages(controls, controls.rebuildToken);
    } else {
      draft.bakeVersion = BAKE_VERSION;
    }
  }

  function readImageFile(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(reader.error || new Error('Read failed'));
      reader.readAsDataURL(file);
    });
  }

  function optimizeImage(dataUri) {
    return new Promise((resolve) => {
      const image = new Image();
      const finish = (value) => {
        image.onload = null;
        image.onerror = null;
        resolve(value);
      };
      image.onload = () => {
        try {
          const scale = Math.min(1, 1920 / Math.max(image.naturalWidth, image.naturalHeight));
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
          canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
          const context = canvas.getContext('2d');
          if (!context) return finish(dataUri);
          context.drawImage(image, 0, 0, canvas.width, canvas.height);
          const converted = canvas.toDataURL('image/webp', 0.82);
          if (safeImageCss(converted)) finish(converted.length <= dataUri.length ? converted : dataUri);
          else finish(dataUri);
        } catch (error) {
          finish(dataUri);
        }
      };
      image.onerror = () => finish(dataUri);
      image.src = dataUri;
    });
  }

  function getFontLabel(fontFamily) {
    const choice = getFontChoice(fontFamily);
    if (choice === 'custom') return 'Custom font';
    return { sans: 'Sans', serif: 'Serif', mono: 'Mono' }[choice];
  }

  function renderColorFields() {
    const fragment = document.createDocumentFragment();
    for (const { key, label } of TOKEN_DEFS) {
      const field = document.createElement('div');
      field.className = 'color-field';

      const labelEl = document.createElement('label');
      labelEl.htmlFor = `color-${key}`;
      labelEl.textContent = label;

      const control = document.createElement('div');
      control.className = 'color-control';

      const picker = document.createElement('input');
      picker.type = 'color';
      picker.id = `color-${key}`;
      picker.value = draft.tokens[key];
      picker.setAttribute('aria-label', `${label} color picker`);

      const hex = document.createElement('input');
      hex.type = 'text';
      hex.id = `hex-${key}`;
      hex.className = 'hex-input';
      hex.value = draft.tokens[key];
      hex.maxLength = 7;
      hex.spellcheck = false;
      hex.autocomplete = 'off';
      hex.setAttribute('aria-label', `${label} hex value`);
      hex.setAttribute('aria-describedby', `hex-help-${key}`);

      const help = document.createElement('span');
      help.id = `hex-help-${key}`;
      help.className = 'sr-only';
      help.textContent = 'Enter a six-digit hex color, for example #8B7CF6.';
      const alpha = document.createElement('input');
      alpha.type = 'number';
      alpha.id = `alpha-${key}`;
      alpha.className = 'alpha-input';
      alpha.min = '0';
      alpha.max = '100';
      alpha.step = '1';
      alpha.value = String(tokenAlphaOf(key));
      alpha.setAttribute('aria-label', `${label} transparency percent`);

      const alphaSuffix = document.createElement('span');
      alphaSuffix.className = 'alpha-suffix';
      alphaSuffix.setAttribute('aria-hidden', 'true');
      alphaSuffix.textContent = '%';

      const alphaRow = document.createElement('div');
      alphaRow.className = 'alpha-control';
      alphaRow.append(alpha, alphaSuffix);

      picker.addEventListener('input', () => {
        draft.tokens[key] = picker.value.toUpperCase();
        hex.value = draft.tokens[key];
        hex.removeAttribute('aria-invalid');
        updateDerived();
      });

      hex.addEventListener('input', () => {
        const value = hex.value.trim();
        if (HEX_COLOR.test(value)) {
          draft.tokens[key] = value.toUpperCase();
          picker.value = draft.tokens[key];
          hex.removeAttribute('aria-invalid');
          updateDerived();
        } else {
          hex.setAttribute('aria-invalid', 'true');
        }
      });

      hex.addEventListener('blur', () => {
        if (!HEX_COLOR.test(hex.value.trim())) {
          hex.value = draft.tokens[key];
          hex.removeAttribute('aria-invalid');
        } else {
          hex.value = hex.value.trim().toUpperCase();
        }
      });

      hex.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') hex.blur();
      });

      const commitAlpha = (raw) => {
        if (raw === '') return;
        const numeric = Number(raw);
        if (!Number.isFinite(numeric)) {
          alpha.value = String(tokenAlphaOf(key));
          return;
        }
        const value = clamp(Math.round(numeric), 0, 100);
        draft.tokensAlpha[key] = value;
        alpha.value = String(value);
        updateDerived();
        renderLibrary();
      };

      alpha.addEventListener('input', () => commitAlpha(alpha.value));

      alpha.addEventListener('blur', () => {
        if (alpha.value === '') alpha.value = String(tokenAlphaOf(key));
        else commitAlpha(alpha.value);
      });

      alpha.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') alpha.blur();
      });

      control.append(picker, hex);
      field.append(labelEl, control, alphaRow, help);
      fragment.appendChild(field);
      colorControls.set(key, { picker, hex, alpha });
    }
    dom.colorFields.replaceChildren(fragment);
  }

  function luminance(hex) {
    const value = hex.replace('#', '');
    const channels = [0, 2, 4].map((offset) => parseInt(value.slice(offset, offset + 2), 16) / 255);
    const linear = channels.map((channel) => channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4);
    return linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722;
  }

  function contrastRatio(foreground, background) {
    const first = luminance(foreground);
    const second = luminance(background);
    const lighter = Math.max(first, second);
    const darker = Math.min(first, second);
    return (lighter + 0.05) / (darker + 0.05);
  }

  function updateContrast() {
    const checks = [
      { label: 'Text / background', ratio: contrastRatio(draft.tokens.text, draft.tokens.background), threshold: 4.5 },
      { label: 'Muted / background', ratio: contrastRatio(draft.tokens.textMuted, draft.tokens.background), threshold: 4.5 },
      { label: 'Accent text / accent', ratio: contrastRatio(draft.tokens.accentText, draft.tokens.accent), threshold: 4.5 },
      { label: 'Border / surface', ratio: contrastRatio(draft.tokens.border, draft.tokens.surface), threshold: 1.5, nonText: true }
    ];

    dom.contrastResults.replaceChildren();
    for (const check of checks) {
      const row = document.createElement('div');
      row.className = 'contrast-row';

      const label = document.createElement('span');
      label.textContent = check.label;

      const ratio = document.createElement('strong');
      ratio.textContent = `${check.ratio.toFixed(2)}:1`;

      const state = document.createElement('span');
      const passed = check.ratio >= check.threshold;
      const warning = !passed && check.ratio >= check.threshold * 0.8;
      state.className = `contrast-state ${passed ? 'pass' : warning ? 'warn' : 'fail'}`;
      state.textContent = passed ? (check.nonText ? 'Visible' : check.ratio >= 7 ? 'AAA' : 'AA') : warning ? 'Low' : 'Fail';
      state.setAttribute('aria-label', `${check.label}: ${check.ratio.toFixed(2)} to 1, ${passed ? 'passes' : 'below'} ${check.threshold} to 1`);

      row.append(label, ratio, state);
      dom.contrastResults.appendChild(row);
    }

    const textPasses = checks.slice(0, 3).every((check) => check.ratio >= check.threshold);
    dom.contrastSummary.textContent = textPasses ? 'AA ready' : 'Review warnings';
    dom.contrastSummary.className = `contrast-summary ${textPasses ? 'pass' : 'warn'}`;
  }

  function updateMiniCard() {
    dom.miniName.textContent = draft.name;
    dom.miniMode.textContent = draft.mode === 'light' ? 'Light' : 'Dark';
    dom.miniDescription.textContent = draft.description || 'No description added.';
    dom.miniFont.textContent = `${getFontLabel(draft.appearance.fontFamily)} · ${draft.appearance.fontSize} px`;
    dom.miniRadius.textContent = `${draft.appearance.radius} px radius`;
    dom.miniShadow.textContent = draft.appearance.shadow ? 'Shadows on' : 'Shadows off';
    dom.miniCss.textContent = draft.customCss.trim() ? 'Custom CSS active' : 'No custom CSS';

    const swatches = TOKEN_DEFS.map(({ key }) => {
      const swatch = document.createElement('i');
      swatch.style.background = draft.tokens[key];
      return swatch;
    });
    dom.miniSwatches.replaceChildren(...swatches);
  }

  // Comparing whole drafts meant copying every image (megabytes) on each keystroke. Image
  // payloads are reduced to a cheap identity signature; everything else is small.
  function imageSignature(value) {
    return value ? `${value.length}:${value.slice(0, 24)}:${value.slice(-24)}` : '';
  }

  function themeSignature(theme) {
    const images = theme.images || {};
    const frostImages = theme.frostImages || {};
    const sources = theme.sources || {};
    return JSON.stringify({
      ...theme,
      images: Object.fromEntries(IMAGE_KEYS.map((key) => [key, imageSignature(images[key])])),
      frostImages: Object.fromEntries(IMAGE_KEYS.map((key) => [key, imageSignature(frostImages[key])])),
      sources: Object.fromEntries(IMAGE_KEYS.map((key) => [key, imageSignature(sources[key])]))
    });
  }

  let baselineSignature = themeSignature(baseline);

  function isDirty() {
    return themeSignature(draft) !== baselineSignature;
  }

  function updateDirtyState() {
    const dirty = isDirty();
    dom.saveButton.disabled = !dirty;
    dom.dirtyIndicator.classList.toggle('is-dirty', dirty);
    dom.dirtyIndicator.classList.toggle('is-clean', !dirty);
    dom.dirtyLabel.textContent = dirty ? 'Unsaved changes' : 'All changes saved';
    dom.dirtyIndicator.setAttribute('aria-label', dom.dirtyLabel.textContent);
    dom.dirtyIndicator.title = dom.dirtyLabel.textContent;
  }

  function renderPresets() {
    const fragment = document.createDocumentFragment();
    for (const preset of PRESETS) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'preset-card';
      button.dataset.presetId = preset.id;
      button.setAttribute('aria-pressed', 'false');
      button.setAttribute('aria-label', `Load ${preset.name} preset`);

      const swatches = document.createElement('span');
      swatches.className = 'preset-swatches';
      swatches.setAttribute('aria-hidden', 'true');
      for (const key of ['background', 'surface', 'accent', 'text']) {
        const swatch = document.createElement('i');
        swatch.style.background = preset.tokens[key];
        swatches.appendChild(swatch);
      }

      const name = document.createElement('span');
      name.className = 'preset-name';
      const title = document.createElement('span');
      title.textContent = preset.name;
      const mode = document.createElement('small');
      mode.textContent = preset.mode;
      name.append(title, mode);
      button.append(swatches, name);
      button.addEventListener('click', () => loadPreset(preset));
      fragment.appendChild(button);
    }
    dom.presetGrid.replaceChildren(fragment);
    updatePresetState();
  }

  // Presets never carry images, so compare the fields a preset actually defines instead of
  // stringifying the whole draft once per preset button on every edit.
  function presetSignature(value) {
    return JSON.stringify({
      id: value.id, name: value.name, description: value.description, mode: value.mode,
      tokens: value.tokens, appearance: value.appearance, customCss: value.customCss
    });
  }

  function updatePresetState() {
    const draftPreset = presetSignature(draft);
    for (const button of dom.presetGrid.querySelectorAll('[data-preset-id]')) {
      const preset = PRESETS.find((item) => item.id === button.dataset.presetId);
      button.setAttribute('aria-pressed', String(Boolean(preset) && presetSignature(preset) === draftPreset));
    }
  }

  async function loadPreset(preset) {
    if (isDirty() && !await confirmDiscard('Load preset?', `Loading ${preset.name} will replace your unsaved draft.`)) return;
    replaceDraft(preset, { baseline: clone(DEFAULT_THEME) });
    notify(`${preset.name} preset loaded.`, 'success');
  }

  function loadLibrary() {
    try {
      const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
      if (!Array.isArray(stored)) return [];
      return stored.filter((item) => validateTheme(item).valid).map((item) => normalizeTheme(item));
    } catch (error) {
      return [];
    }
  }

  function persistLibrary() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(library));
      return true;
    } catch (error) {
      return false;
    }
  }

  function renderLibrary() {
    // The list only depends on `library`, which is replaced (never mutated) when it changes;
    // rebuilding it on every draft edit was one of the two hot paths in the editor.
    if (library === renderedLibrary) return;
    renderedLibrary = library;
    dom.libraryCount.textContent = String(library.length);
    dom.libraryList.replaceChildren();

    if (library.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'library-empty';
      const title = document.createElement('strong');
      title.textContent = 'No saved themes yet';
      const copy = document.createElement('span');
      copy.textContent = 'Make a change, then choose Save to start your library.';
      empty.append(title, copy);
      dom.libraryList.appendChild(empty);
      return;
    }

    const fragment = document.createDocumentFragment();
    for (const theme of library) {
      const item = document.createElement('article');
      item.className = 'library-item';
      item.classList.toggle('is-current', theme.id === draft.id && !isDirty());

      const top = document.createElement('div');
      top.className = 'library-item-top';
      const thumb = document.createElement('span');
      thumb.className = 'library-thumb';
      thumb.style.background = `linear-gradient(135deg, ${theme.tokens.background} 0 52%, ${theme.tokens.surface} 52% 74%, ${theme.tokens.accent} 74%)`;
      thumb.setAttribute('aria-hidden', 'true');

      const copy = document.createElement('div');
      copy.className = 'library-copy';
      const name = document.createElement('strong');
      name.textContent = theme.name;
      const description = document.createElement('span');
      description.textContent = theme.description || `${theme.mode === 'light' ? 'Light' : 'Dark'} theme`;
      copy.append(name, description);
      top.append(thumb, copy);

      const actions = document.createElement('div');
      actions.className = 'library-actions';
      const load = document.createElement('button');
      load.type = 'button';
      load.textContent = 'Load';
      load.setAttribute('aria-label', `Load ${theme.name}`);
      load.addEventListener('click', () => loadLibraryTheme(theme));

      const duplicate = document.createElement('button');
      duplicate.type = 'button';
      duplicate.textContent = 'Duplicate';
      duplicate.setAttribute('aria-label', `Duplicate ${theme.name}`);
      duplicate.addEventListener('click', () => duplicateLibraryTheme(theme));

      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'library-delete';
      remove.textContent = 'Delete';
      remove.setAttribute('aria-label', `Delete ${theme.name}`);
      remove.addEventListener('click', () => deleteLibraryTheme(theme));

      actions.append(load, duplicate, remove);
      item.append(top, actions);
      fragment.appendChild(item);
    }
    dom.libraryList.appendChild(fragment);
  }

  async function loadLibraryTheme(theme) {
    if (isDirty() && !await confirmDiscard('Load saved theme?', `Loading “${theme.name}” will replace your unsaved draft.`)) return;
    replaceDraft(theme, { baseline: clone(theme) });
    notify(`Loaded “${theme.name}”.`, 'success');
  }

  function duplicateLibraryTheme(theme) {
    const duplicate = clone(theme);
    duplicate.id = uid();
    duplicate.name = `${theme.name} copy`.slice(0, 80);
    library = [duplicate, ...library];
    const persisted = persistLibrary();
    renderLibrary();
    notify(persisted ? `Duplicated “${theme.name}”.` : 'Duplicate created for this session; browser storage is unavailable.', persisted ? 'success' : 'warning');
  }

  async function deleteLibraryTheme(theme) {
    const confirmed = await askConfirm({
      title: 'Delete saved theme?',
      message: `“${theme.name}” will be removed from this browser. Your current draft will not be changed.`,
      acceptLabel: 'Delete theme',
      danger: true
    });
    if (!confirmed) return;
    library = library.filter((item) => item.id !== theme.id);
    const persisted = persistLibrary();
    renderLibrary();
    // A local delete alone leaves the theme registered with PI-Desktop, where it keeps
    // showing up in the theme picker (and is re-registered the next time the plugin loads).
    const removal = await removeFromHost(theme.id);
    const warning = (removal && removal.hostError) || (removal && removal.ok === false ? removal.message : '');
    if (warning) notify(`Removed “${theme.name}” here, but PI-Desktop still lists it: ${warning}`, 'warning');
    else if (removal && removal.wasApplied) notify(`Deleted “${theme.name}”. PI-Desktop is back on the system theme.`, 'success');
    else notify(persisted ? `Deleted “${theme.name}”.` : 'Removed for this session; browser storage is unavailable.', persisted ? 'success' : 'warning');
  }

  function saveTheme() {
    if (!isDirty()) return false;
    const theme = getTheme();
    library = [theme, ...library.filter((item) => item.id !== theme.id)];
    const persisted = persistLibrary();
    baseline = clone(theme);
    baselineSignature = themeSignature(baseline);
    updateDirtyState();
    renderLibrary();
    emit('theme-creator:save', { theme: clone(theme), library: clone(library) });
    try {
      window.ThemeCreator.onSave?.(clone(theme), clone(library));
    } catch (error) {
      console.error('Theme Creator onSave callback failed:', error);
    }
    notify(persisted ? `Saved “${theme.name}” to your library.` : 'Saved for this session; browser storage is unavailable.', persisted ? 'success' : 'warning');
    return true;
  }

  async function applyTheme() {
    if (applying) return false;
    applying = true;
    setApplyBusy(true);
    const theme = getTheme();
    applyToPreview();
    try {
      emit('theme-creator:apply', clone(theme));
      const bridge = getHostBridge();
      const bridgeResult = bridge ? bridge.applyTheme(clone(theme)) : undefined;
      const callbackResult = window.ThemeCreator.onApply?.(clone(theme));
      await Promise.all([bridgeResult, callbackResult]);
      notify(getHostBridge() ? 'Theme applied to PI-Desktop.' : 'Theme applied to the preview.', 'success');
      return true;
    } catch (error) {
      console.error('Theme Creator apply failed:', error);
      notify('The theme could not be applied. Your draft is unchanged.', 'error');
      return false;
    } finally {
      applying = false;
      setApplyBusy(false);
    }
  }

  function setApplyBusy(busy) {
    dom.applyButton.disabled = busy;
    dom.applyButton.setAttribute('aria-busy', String(busy));
    dom.applyButton.querySelector('span').textContent = busy ? 'Applying…' : 'Apply theme';
  }

  function getHostBridge() {
    const bridge = window.PI_PLUGIN;
    return isObject(bridge) && typeof bridge.applyTheme === 'function' ? bridge : null;
  }

  // Mirrors a delete to the plugin backend so the host theme list and the settings
  // library stay in step with the editor's own library.
  async function removeFromHost(id) {
    const bridge = window.PI_PLUGIN;
    if (!isObject(bridge) || typeof bridge.removeTheme !== 'function') return { ok: true, skipped: true };
    try {
      return (await bridge.removeTheme(id)) || { ok: true };
    } catch (error) {
      return { ok: false, message: (error && error.message) || 'The theme could not be unregistered.' };
    }
  }

  function updateConnectionStatus() {
    const connected = Boolean(getHostBridge());
    dom.connectionLabel.textContent = connected ? 'Connected' : 'Local editor';
    dom.connectionStatus.title = connected
      ? 'Connected to the optional PI_PLUGIN.applyTheme host bridge.'
      : 'The editor works locally. An optional PI_PLUGIN.applyTheme bridge can connect it to the host.';
  }

  function exportThemeFile() {
    const json = JSON.stringify(getTheme(), null, 2);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `${safeFileName(draft.name)}.json`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    emit('theme-creator:export', clone(getTheme()));
    notify('Theme JSON exported.', 'success');
  }

  function safeFileName(name) {
    return (name || 'theme').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'theme';
  }

  async function copyCurrentCss() {
    const copied = await copyText(buildThemeCss(getTheme()));
    notify(copied ? 'Theme CSS copied to the clipboard.' : 'Clipboard access is unavailable.', copied ? 'success' : 'error');
  }

  async function copyCurrentJson() {
    const copied = await copyText(JSON.stringify(getTheme(), null, 2));
    notify(copied ? 'Theme JSON copied to the clipboard.' : 'Clipboard access is unavailable.', copied ? 'success' : 'error');
  }

  function buildThemeCss(theme) {
    const tokenLines = TOKEN_KEYS.map((key) => `  --pi-${key.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}: ${theme.tokens[key]};`);
    const backgroundImage = safeImageCss(theme.images && theme.images.background);
    const sidebarImage = safeImageCss(theme.images && theme.images.sidebar);
    const overlay = theme.mode === 'light' ? 'rgba(255, 255, 255, 0.78)' : 'rgba(0, 0, 0, 0.72)';
    const imageLines = [
      backgroundImage ? `  body { background: linear-gradient(${overlay}, ${overlay}), url("${backgroundImage}") center / cover no-repeat, ${theme.tokens.background}; }` : '',
      sidebarImage ? `  .sidebar { background: linear-gradient(${overlay}, ${overlay}), url("${sidebarImage}") center / cover no-repeat, ${theme.tokens.surface}; }` : ''
    ];
    return [
      ':root {',
      ...tokenLines,
      `  --pi-font-family: ${theme.appearance.fontFamily};`,
      `  --pi-font-size: ${theme.appearance.fontSize}px;`,
      `  --pi-radius: ${theme.appearance.radius}px;`,
      `  --pi-shadow: ${theme.appearance.shadow ? '0 12px 28px rgba(0, 0, 0, 0.2)' : 'none'};`,
      '}',
      ...imageLines,
      theme.customCss.trim() ? `\n${theme.customCss.trim()}` : ''
    ].filter(Boolean).join('\n');
  }

  async function copyText(text) {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch (error) {
      // Fall through to the local selection-based clipboard path.
    }
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    textarea.style.pointerEvents = 'none';
    document.body.appendChild(textarea);
    textarea.select();
    let copied = false;
    try { copied = document.execCommand('copy'); } catch (error) { copied = false; }
    textarea.remove();
    return copied;
  }

  function openImportDialog() {
    dom.importJson.value = '';
    dom.importError.hidden = true;
    dom.importError.textContent = '';
    dom.importJson.removeAttribute('aria-invalid');
    dom.importDialog.showModal();
    window.setTimeout(() => dom.importJson.focus(), 0);
  }

  async function handleImportSubmit(event) {
    event.preventDefault();
    dom.importError.hidden = true;
    const text = dom.importJson.value;
    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch (error) {
      showImportError([`Invalid JSON: ${error.message}`]);
      return;
    }
    const report = validateTheme(parsed);
    if (!report.valid) {
      showImportError(report.errors);
      return;
    }
    dom.importDialog.close();
    if (isDirty() && !await confirmDiscard('Import theme?', 'Importing will replace your unsaved draft.')) return;
    const result = importTheme(text);
    if (!result.valid) showImportError(result.errors);
  }

  function showImportError(errors) {
    dom.importError.textContent = errors.slice(0, 8).join('\n');
    dom.importError.hidden = false;
    dom.importJson.setAttribute('aria-invalid', 'true');
    dom.importJson.focus();
  }

  async function resetEditor() {
    const confirmed = await askConfirm({
      title: 'Reset the editor?',
      message: isDirty() ? 'Your unsaved draft will be replaced with the default theme. Saved themes stay in your library.' : 'The draft will return to the default theme. Saved themes stay in your library.',
      acceptLabel: 'Reset editor',
      danger: true
    });
    if (!confirmed) return;
    replaceDraft(DEFAULT_THEME, { baseline: clone(DEFAULT_THEME) });
    notify('Editor reset to the default theme.', 'success');
  }

  function confirmDiscard(title, message) {
    return askConfirm({ title, message, acceptLabel: 'Discard changes', danger: true });
  }

  function askConfirm({ title, message, acceptLabel = 'Confirm', danger = false }) {
    if (confirmResolver) closeConfirm(false);
    return new Promise((resolve) => {
      confirmResolver = resolve;
      dom.confirmTitle.textContent = title;
      dom.confirmMessage.textContent = message;
      dom.confirmAccept.textContent = acceptLabel;
      dom.confirmAccept.className = `button ${danger ? 'button-danger' : 'button-primary'}`;
      dom.confirmDialog.showModal();
      window.setTimeout(() => dom.confirmCancel.focus(), 0);
    });
  }

  function closeConfirm(result) {
    const resolver = confirmResolver;
    confirmResolver = null;
    if (dom.confirmDialog.open) dom.confirmDialog.close();
    resolver?.(result);
  }

  function openMenu() {
    dom.overflowMenu.hidden = false;
    dom.menuButton.setAttribute('aria-expanded', 'true');
    dom.overflowMenu.querySelector('[role="menuitem"]')?.focus();
  }

  function closeMenu(returnFocus = false) {
    if (dom.overflowMenu.hidden) return;
    dom.overflowMenu.hidden = true;
    dom.menuButton.setAttribute('aria-expanded', 'false');
    if (returnFocus) dom.menuButton.focus();
  }

  function setMobileView(view) {
    const editorSelected = view === 'editor';
    dom.editorTab.setAttribute('aria-current', String(editorSelected));
    dom.previewTab.setAttribute('aria-current', String(!editorSelected));
    const panel = document.getElementById(editorSelected ? 'editorPanel' : 'previewPanel');
    const reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    panel?.scrollIntoView?.({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
    if (!editorSelected) applyToPreview();
  }

  function notify(message, type = 'info') {
    const callback = window.ThemeCreator && window.ThemeCreator.onNotify;
    if (typeof callback === 'function') {
      try {
        callback(message, type);
        return;
      } catch (error) {
        console.error('Theme Creator onNotify callback failed:', error);
      }
    }
    showToast(message, type);
  }

  function showToast(message, type) {
    const safeType = ['success', 'error', 'warning', 'info'].includes(type) ? type : 'info';
    const toast = document.createElement('div');
    toast.className = `toast ${safeType}`;
    const icon = document.createElement('span');
    icon.className = 'toast-icon';
    icon.setAttribute('aria-hidden', 'true');
    icon.textContent = safeType === 'success' ? '✓' : safeType === 'error' ? '!' : safeType === 'warning' ? '!' : 'i';
    const text = document.createElement('span');
    text.textContent = message;
    toast.append(icon, text);
    dom.toastRegion.appendChild(toast);
    while (dom.toastRegion.children.length > 3) dom.toastRegion.firstElementChild.remove();

    window.setTimeout(() => {
      toast.classList.add('is-leaving');
      window.setTimeout(() => toast.remove(), 180);
    }, 4200);
  }

  function emit(name, detail) {
    window.dispatchEvent(new CustomEvent(name, { detail }));
  }

  function bindEvents() {
    dom.themeName.addEventListener('input', () => {
      draft.name = dom.themeName.value.slice(0, 80);
      updateDerived();
      renderLibrary();
    });
    dom.themeDescription.addEventListener('input', () => {
      draft.description = dom.themeDescription.value.slice(0, 500);
      updateDerived();
      renderLibrary();
    });
    if (dom.previewChatWidth) {
      dom.previewChatWidth.value = String(previewChatWidth);
      if (dom.previewChatWidthOutput) dom.previewChatWidthOutput.textContent = `${previewChatWidth} px`;
      dom.previewChatWidth.addEventListener('input', () => {
        previewChatWidthTouched = true;
        previewChatWidth = clamp(Math.round(Number(dom.previewChatWidth.value) || 760), 360, 1100);
        if (dom.previewChatWidthOutput) dom.previewChatWidthOutput.textContent = `${previewChatWidth} px`;
        // Live mask update only: the baked blur is never regenerated while dragging. The
        // preview column and the frost mask read the same custom property, which is the
        // same expression the applied theme uses, so preview and product cannot disagree.
        const mainPane = dom.previewFrame?.contentDocument?.querySelector('.main');
        if (mainPane) mainPane.style.setProperty('--preview-chat-width', `${previewChatWidth}px`);
      });
    }
    for (const input of dom.modeInputs) {
      input.addEventListener('change', () => {
        if (!input.checked) return;
        draft.mode = input.value;
        updateDerived();
        renderLibrary();
      });
    }

    if (dom.panelSeeThrough) {
      dom.panelSeeThrough.addEventListener('input', () => {
        draft.seeThrough = normalizePanelOpacity(dom.panelSeeThrough.value);
        syncGlassControls();
        updateDerived();
      });
    }

    for (const key of GLASS_KEYS) {
      const controls = dom.glassControls ? dom.glassControls[key] : null;
      if (!controls) continue;
      if (controls.range) {
        controls.range.addEventListener('input', () => {
          const numeric = Number(controls.range.value);
          draft.glass[key] = Number.isFinite(numeric) ? clamp(Math.round(numeric), 0, 100) : null;
          syncGlassControls();
          updateDerived();
          renderLibrary();
        });
      }
      if (controls.auto) {
        controls.auto.addEventListener('click', () => {
          draft.glass[key] = null;
          syncGlassControls();
          updateDerived();
          renderLibrary();
        });
      }
    }

    dom.fontChoice.addEventListener('change', () => {
      const choice = dom.fontChoice.value;
      draft.appearance.fontFamily = FONT_STACKS[choice] || FONT_STACKS.custom;
      dom.customFontField.hidden = choice !== 'custom';
      dom.customFontFamily.value = choice === 'custom' ? draft.appearance.fontFamily : '';
      updateDerived();
      renderLibrary();
      if (choice === 'custom') dom.customFontFamily.focus();
    });
    dom.customFontFamily.addEventListener('input', () => {
      draft.appearance.fontFamily = dom.customFontFamily.value.slice(0, 300) || FONT_STACKS.custom;
      updateDerived();
      renderLibrary();
    });
    dom.customFontFamily.addEventListener('blur', () => {
      if (!dom.customFontFamily.value.trim()) {
        draft.appearance.fontFamily = FONT_STACKS.custom;
        dom.customFontFamily.value = FONT_STACKS.custom;
        updateDerived();
      }
    });

    bindRangePair(dom.fontSizeRange, dom.fontSizeNumber, dom.fontSizeOutput, 'fontSize', 10, 24);
    bindRangePair(dom.radiusRange, dom.radiusNumber, dom.radiusOutput, 'radius', 0, 24);
    dom.shadowToggle.addEventListener('change', () => {
      draft.appearance.shadow = dom.shadowToggle.checked;
      updateDerived();
      renderLibrary();
    });
    dom.customCss.addEventListener('input', () => {
      draft.customCss = dom.customCss.value.slice(0, 50000);
      updateDerived();
      renderLibrary();
    });

    dom.applyButton.addEventListener('click', applyTheme);
    dom.saveButton.addEventListener('click', saveTheme);
    dom.copyCssButton.addEventListener('click', copyCurrentCss);
    dom.copyJsonButton.addEventListener('click', copyCurrentJson);

    dom.menuButton.addEventListener('click', () => {
      if (dom.overflowMenu.hidden) openMenu();
      else closeMenu();
    });
    dom.menuButton.addEventListener('keydown', (event) => {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        openMenu();
      }
    });
    dom.overflowMenu.addEventListener('keydown', (event) => {
      const items = Array.from(dom.overflowMenu.querySelectorAll('[role="menuitem"]'));
      const index = items.indexOf(document.activeElement);
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        const direction = event.key === 'ArrowDown' ? 1 : -1;
        items[(index + direction + items.length) % items.length].focus();
      } else if (event.key === 'Home' || event.key === 'End') {
        event.preventDefault();
        items[event.key === 'Home' ? 0 : items.length - 1].focus();
      } else if (event.key === 'Escape') {
        event.preventDefault();
        closeMenu(true);
      } else if (event.key === 'Tab') {
        closeMenu();
      }
    });
    dom.overflowMenu.addEventListener('click', (event) => {
      const button = event.target.closest('[data-action]');
      if (!button) return;
      if (button.dataset.action === 'export') exportThemeFile();
      if (button.dataset.action === 'import') openImportDialog();
      if (button.dataset.action === 'reset') resetEditor();
    });
    document.addEventListener('click', (event) => {
      if (!event.target.closest('.menu-anchor')) closeMenu();
    });

    dom.importForm.addEventListener('submit', handleImportSubmit);
    for (const button of document.querySelectorAll('[data-close-dialog]')) {
      button.addEventListener('click', () => document.getElementById(button.dataset.closeDialog)?.close());
    }
    dom.importDialog.addEventListener('close', () => {
      if (confirmResolver && dom.confirmDialog.open) closeConfirm(false);
    });
    dom.confirmCancel.addEventListener('click', () => closeConfirm(false));
    dom.confirmAccept.addEventListener('click', () => closeConfirm(true));
    dom.confirmDialog.addEventListener('cancel', (event) => {
      event.preventDefault();
      closeConfirm(false);
    });
    dom.confirmDialog.addEventListener('close', () => {
      if (confirmResolver) closeConfirm(false);
    });

    dom.editorTab.addEventListener('click', () => setMobileView('editor'));
    dom.previewTab.addEventListener('click', () => setMobileView('preview'));

    document.addEventListener('keydown', (event) => {
      const modifier = event.ctrlKey || event.metaKey;
      if (modifier && event.key.toLowerCase() === 's') {
        event.preventDefault();
        saveTheme();
      } else if (modifier && event.key === 'Enter') {
        event.preventDefault();
        applyTheme();
      } else if (event.key === 'Escape' && !dom.overflowMenu.hidden) {
        closeMenu(true);
      }
    });
  }

  function bindRangePair(range, number, output, property, min, max) {
    const commit = (rawValue) => {
      if (rawValue === '') return;
      const parsed = Number(rawValue);
      if (!Number.isFinite(parsed)) return;
      const next = clamp(Math.round(parsed), min, max);
      draft.appearance[property] = next;
      range.value = String(next);
      number.value = String(next);
      output.textContent = `${next} px`;
      updateDerived();
      renderLibrary();
    };
    range.addEventListener('input', () => commit(range.value));
    number.addEventListener('input', () => commit(number.value));
    number.addEventListener('blur', () => {
      if (number.value === '') commit(String(draft.appearance[property]));
      else commit(number.value);
    });
  }

  const PREVIEW_SHELL = `<!doctype html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="tc-preview-shell" content="1">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<style>
  * { box-sizing: border-box; }
  [hidden] { display: none !important; }
  html, body { width: 100%; height: 100%; margin: 0; }
  body {
    overflow: hidden;
    background: var(--background);
    color: var(--text);
    font-family: var(--preview-font-family);
    font-size: var(--preview-font-size);
    line-height: 1.5;
    -webkit-font-smoothing: antialiased;
  }
  button, input { font: inherit; }
  button { cursor: pointer; }
  button:focus-visible, a:focus-visible { outline: 2px solid var(--accent); outline-offset: 3px; }
  .desktop { height: 100%; display: grid; grid-template-columns: 148px minmax(0, 1fr); }
  .sidebar { min-width: 0; display: flex; flex-direction: column; gap: 22px; padding: 18px 12px 14px; overflow-y: auto; border-right: 1px solid var(--border); background: var(--surface); }
  .logo { display: flex; align-items: center; gap: 9px; padding: 0 5px; font-size: .86em; font-weight: 750; letter-spacing: -.02em; }
  .logo-mark { width: 27px; height: 27px; display: grid; place-items: center; flex: 0 0 auto; border-radius: calc(var(--preview-radius) * .55); background: var(--accent); color: var(--accentText); font-size: .78em; font-weight: 850; }
  .nav { display: grid; gap: 4px; }
  .nav a { display: flex; align-items: center; gap: 9px; min-height: 34px; padding: 7px 9px; border-radius: calc(var(--preview-radius) * .55); color: var(--textMuted); text-decoration: none; font-size: .76em; font-weight: 620; }
  .nav a:hover { background: var(--surfaceAlt); color: var(--text); }
  .main { position: relative; isolation: isolate; min-width: 0; overflow: hidden auto; padding: clamp(16px, 3vw, 28px) 0; scrollbar-width: none; }
  .main::-webkit-scrollbar { width: 0; height: 0; }
  .main > header, .main > .metrics, .main > .content-grid, .main > .main-footer { width: min(100%, var(--preview-chat-width, 760px)); margin-inline: auto; }
  .nav a.active { background: var(--surfaceAlt); color: var(--text); box-shadow: inset 2px 0 0 var(--accent); }
  .nav-icon { width: 15px; height: 15px; display: grid; place-items: center; flex: 0 0 auto; color: var(--accent); font-size: .9em; }
  .sidebar-footer { display: flex; align-items: center; gap: 8px; margin-top: auto; padding: 10px 5px 0; border-top: 1px solid var(--border); }
  .avatar { width: 27px; height: 27px; display: grid; place-items: center; flex: 0 0 auto; border-radius: 50%; background: var(--surfaceAlt); color: var(--text); font-size: .65em; font-weight: 750; }
  .user-copy { min-width: 0; display: grid; line-height: 1.35; }
  .user-copy strong { overflow: hidden; font-size: .68em; text-overflow: ellipsis; white-space: nowrap; }
  .user-copy small { color: var(--textMuted); font-size: .59em; }
  .frost-layer { position: absolute; inset: 0; z-index: -1; pointer-events: none; background-size: cover; background-position: center; background-repeat: no-repeat; }
  .edge-layer { position: absolute; top: 0; bottom: 0; z-index: 0; pointer-events: none; }
  .main-header { display: flex; align-items: center; justify-content: space-between; gap: 16px; margin-bottom: 20px; }
  .eyebrow { margin: 0 0 4px; color: var(--textMuted); font-size: .58em; font-weight: 750; letter-spacing: .13em; text-transform: uppercase; }
  h1 { margin: 0; font-size: 1.45em; line-height: 1.2; letter-spacing: -.035em; }
  .button-row { display: flex; flex-wrap: wrap; gap: 8px; }
  .btn { min-height: 34px; padding: 7px 12px; border: 1px solid var(--border); border-radius: calc(var(--preview-radius) * .62); background: var(--surface); color: var(--text); font-size: .7em; font-weight: 700; transition: transform 100ms cubic-bezier(.2,.8,.2,1), filter 120ms cubic-bezier(.2,.8,.2,1); }
  .btn:hover:not(:disabled) { filter: brightness(1.08); }
  .btn:active:not(:disabled) { transform: translateY(1px); }
  .btn-accent { border-color: var(--accent); background: var(--accent); color: var(--accentText); }
  .btn-success { border-color: var(--success); background: var(--success); color: var(--background); }
  .btn-danger { border-color: var(--danger); background: transparent; color: var(--danger); }
  .btn:disabled { opacity: .45; cursor: not-allowed; }
  .metrics { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; margin-bottom: 14px; }
  .metric-card { min-width: 0; padding: 13px; border: 1px solid var(--border); border-radius: var(--preview-radius); background: var(--surface); box-shadow: var(--preview-shadow); }
  .metric-label { display: flex; align-items: center; justify-content: space-between; gap: 6px; color: var(--textMuted); font-size: .62em; font-weight: 650; }
  .metric-value { margin-top: 5px; font-size: 1.25em; font-weight: 760; letter-spacing: -.03em; }
  .metric-note { margin-top: 2px; color: var(--textMuted); font-size: .56em; }
  .status-dot { width: 6px; height: 6px; border-radius: 50%; background: var(--success); box-shadow: 0 0 0 3px color-mix(in srgb, var(--success) 14%, transparent); }
  .warning-dot { background: var(--warning); box-shadow: 0 0 0 3px color-mix(in srgb, var(--warning) 14%, transparent); }
  .content-grid { display: grid; grid-template-columns: minmax(0, 1.08fr) minmax(0, .92fr); gap: 12px; }
  .panel { min-width: 0; overflow: hidden; border: 1px solid var(--border); border-radius: var(--preview-radius); background: var(--surface); box-shadow: var(--preview-shadow); }
  .panel-header { min-height: 42px; display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 10px 12px; border-bottom: 1px solid var(--border); }
  .panel-header h2 { margin: 0; font-size: .73em; font-weight: 720; }
  .pill { padding: 2px 7px; border: 1px solid var(--border); border-radius: 999px; color: var(--textMuted); background: var(--surfaceAlt); font-size: .54em; font-weight: 700; }
  .pill.live { color: var(--success); border-color: color-mix(in srgb, var(--success) 30%, var(--border)); }
  .chat-body { display: grid; gap: 9px; padding: 12px; }
  .message { max-width: 92%; padding: 8px 10px; border-radius: calc(var(--preview-radius) * .7); font-size: .66em; line-height: 1.5; }
  .message.user { justify-self: end; border-bottom-right-radius: 3px; background: var(--accent); color: var(--accentText); }
  .message.assistant { border: 1px solid var(--border); border-bottom-left-radius: 3px; background: var(--surfaceAlt); color: var(--text); }
  .composer { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin: 0 12px 12px; padding: 6px 7px 6px 10px; border: 1px solid var(--border); border-radius: calc(var(--preview-radius) * .65); color: var(--textMuted); font-size: .62em; }
  .send { width: 25px; height: 25px; display: grid; place-items: center; border: 0; border-radius: calc(var(--preview-radius) * .45); background: var(--accent); color: var(--accentText); font-weight: 800; }
  .code-panel pre { margin: 0; padding: 13px; overflow: auto; color: var(--textMuted); font-family: ui-monospace, "Cascadia Code", Consolas, monospace; font-size: .59em; line-height: 1.75; tab-size: 2; }
  .code-selector { color: var(--accent); }
  .code-property { color: var(--text); }
  .code-value { color: var(--success); }
  .code-comment { color: var(--textMuted); opacity: .72; }
  .main-footer { margin-top: 14px; }
  @media (max-width: 650px) {
    .desktop { grid-template-columns: 124px minmax(0, 1fr); }
    .main { padding: 15px; }
    .metrics { grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 7px; }
    .metric-card { padding: 10px; }
  }
  @media (max-width: 540px) {
    .desktop { grid-template-columns: 54px minmax(0, 1fr); }
    .sidebar { align-items: center; gap: 16px; padding: 14px 7px 10px; }
    .logo { padding: 0; }
    .logo-text, .nav-label, .user-copy { display: none; }
    .nav { width: 100%; }
    .nav a { justify-content: center; padding: 7px; }
    .sidebar-footer { width: 100%; justify-content: center; padding: 9px 0 0; }
    .main-header { align-items: flex-start; }
    h1 { font-size: 1.22em; }
    .metrics { grid-template-columns: 1fr; }
    .metric-card { display: grid; grid-template-columns: 1fr auto; align-items: center; gap: 2px 8px; }
    .metric-value { grid-row: 1 / 3; grid-column: 2; margin: 0; }
    .content-grid { grid-template-columns: 1fr; }
  }
  @media (max-width: 390px) {
    .main { padding: 11px; }
    .main-header { display: grid; gap: 10px; }
    .main-header .btn { justify-self: start; }
  }
  @media (prefers-reduced-motion: reduce) {
    *, *::before, *::after { animation-duration: .01ms !important; transition-duration: .01ms !important; }
  }
</style>
</head>
<body>
  <div class="desktop">
    <aside class="sidebar" aria-label="Preview sidebar">
      <div class="logo"><span class="logo-mark">P</span><span class="logo-text">PI Desktop</span></div>
      <nav class="nav" aria-label="Preview navigation">
        <a class="active" href="#preview-overview"><span class="nav-icon" aria-hidden="true">◫</span><span class="nav-label">Overview</span></a>
        <a href="#preview-projects"><span class="nav-icon" aria-hidden="true">▤</span><span class="nav-label">Projects</span></a>
        <a href="#preview-activity"><span class="nav-icon" aria-hidden="true">↗</span><span class="nav-label">Activity</span></a>
        <a href="#preview-settings"><span class="nav-icon" aria-hidden="true">⚙</span><span class="nav-label">Settings</span></a>
      </nav>
      <div class="sidebar-footer"><span class="avatar">JD</span><span class="user-copy"><strong>Jamie Davis</strong><small>Local workspace</small></span></div>
    </aside>
    <main class="main" id="preview-overview">
    <div class="frost-layer" aria-hidden="true"></div>
    <div class="edge-layer" aria-hidden="true" hidden></div>
      <header class="main-header">
        <div><p class="eyebrow">Workspace</p><h1>Good afternoon, Jamie</h1></div>
        <button class="btn btn-accent" type="button">+ New project</button>
      </header>
      <section class="metrics" aria-label="Workspace summary">
        <article class="metric-card"><div class="metric-label"><span>Projects</span><span class="status-dot" aria-hidden="true"></span></div><div class="metric-value">12</div><div class="metric-note">3 updated today</div></article>
        <article class="metric-card"><div class="metric-label"><span>Storage</span><span class="status-dot warning-dot" aria-hidden="true"></span></div><div class="metric-value">68%</div><div class="metric-note">6.8 GB of 10 GB</div></article>
        <article class="metric-card"><div class="metric-label"><span>Status</span><span class="status-dot" aria-hidden="true"></span></div><div class="metric-value">Live</div><div class="metric-note">All systems normal</div></article>
      </section>
      <div class="content-grid">
        <section class="panel chat-panel" aria-label="Preview chat">
          <header class="panel-header"><h2>Assistant</h2><span class="pill live">Online</span></header>
          <div class="chat-body">
            <div class="message user">Can you summarize the theme changes?</div>
            <div class="message assistant">Your palette, typography, and corner radius are ready. The preview updates as you edit.</div>
          </div>
          <div class="composer"><span>Ask anything…</span><button class="send" type="button" aria-label="Send preview message">↑</button></div>
        </section>
        <section class="panel code-panel" aria-label="Preview code">
          <header class="panel-header"><h2>theme.css</h2><span class="pill">CSS</span></header>
          <pre><code><span class="code-comment">/* Live theme tokens */</span>
<span class="code-selector">:root</span> {
  <span class="code-property">--background</span>: <span class="code-value">var(--background)</span>;
  <span class="code-property">--surface</span>: <span class="code-value">var(--surface)</span>;
  <span class="code-property">--accent</span>: <span class="code-value">var(--accent)</span>;
  <span class="code-property">--radius</span>: <span class="code-value">var(--preview-radius)</span>;
}</code></pre>
        </section>
      </div>
      <div class="button-row main-footer" aria-label="Preview buttons">
        <button class="btn btn-accent" type="button">Primary</button>
        <button class="btn" type="button">Secondary</button>
        <button class="btn btn-success" type="button">Success</button>
        <button class="btn btn-danger" type="button">Delete</button>
        <button class="btn" type="button" disabled>Disabled</button>
      </div>
    </main>
  </div>
</body>
</html>`;

  initialize();
})();





