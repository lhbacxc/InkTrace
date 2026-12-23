"use strict";
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __defNormalProp = (obj, key, value) => key in obj ? __defProp(obj, key, { enumerable: true, configurable: true, writable: true, value }) : obj[key] = value;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);
var __publicField = (obj, key, value) => __defNormalProp(obj, typeof key !== "symbol" ? key + "" : key, value);

// src/main.ts
var main_exports = {};
__export(main_exports, {
  default: () => InkTracePlugin
});
module.exports = __toCommonJS(main_exports);
var import_obsidian3 = require("obsidian");

// src/dates.ts
var import_obsidian = require("obsidian");
var DEFAULT_DATE_FORMAT = "YYYY-MM-DD dddd HH:mm:ss";
function beijingDateTime(value) {
  const date = value instanceof Date ? value : new Date(value);
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23"
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day} ${values.hour}:${values.minute}:${values.second}`;
}
function formatPropertyDate(value, settings) {
  return (0, import_obsidian.moment)(value).utcOffset(480).locale(settings.dateWeekdayLanguage).format(settings.dateFormat);
}
function parsePropertyDate(value, format, locale) {
  const hasOffset = /Z/.test(format.replace(/\[[^\]]*\]/g, ""));
  return hasOffset ? import_obsidian.moment.parseZone(value, format, locale, true).utcOffset(480) : import_obsidian.moment.utc(value, format, locale, true).utcOffset(480, true);
}
function parseWithDecorativeWeekday(value, format, locale) {
  const localeData = import_obsidian.moment.localeData(locale);
  const names = {
    dd: localeData.weekdaysMin(),
    ddd: localeData.weekdaysShort(),
    dddd: localeData.weekdays()
  };
  const lowerValue = value.toLowerCase();
  for (let day = 0; day < 7; day++) {
    const literalFormat = format.replace(/\[[^\]]*\]|\\.|d{2,4}/g, (token) => {
      const name = names[token]?.[day];
      if (!name) return token;
      const index = lowerValue.indexOf(name.toLowerCase());
      return index < 0 ? token : `[${value.slice(index, index + name.length)}]`;
    });
    if (literalFormat === format) continue;
    const date = parsePropertyDate(value, literalFormat, locale);
    if (date.isValid()) return date;
  }
  return null;
}
function parseStoredDate(value, settings, { previousFormat, allowWeekdayMismatch } = {}) {
  if (value == null || value === "") return null;
  if (value instanceof Date || typeof value === "number") {
    const date = (0, import_obsidian.moment)(value).utcOffset(480);
    return date.isValid() ? date : null;
  }
  if (typeof value !== "string") return null;
  const zoned = /(?:Z|[+-]\d{2}:?\d{2})$/.test(value) && import_obsidian.moment.parseZone(value, import_obsidian.moment.ISO_8601, true);
  if (zoned && zoned.isValid()) return zoned.utcOffset(480);
  const formats = [...new Set([
    previousFormat,
    settings.dateFormat,
    DEFAULT_DATE_FORMAT,
    "YYYY \u5E74 MM \u6708 DD \u65E5 dddd\uFF0CHH:mm:ss",
    "YYYY-MM-DD HH:mm:ss",
    "YYYY-MM-DD dddd HH:mm",
    "YYYY-MM-DD HH:mm",
    "YYYY-MM-DD dddd",
    "YYYY-MM-DD",
    ...settings.previousDateFormats
  ].filter((format) => Boolean(format)))];
  const locales = /* @__PURE__ */ new Set([settings.dateWeekdayLanguage, "en", "zh-cn"]);
  for (const format of formats) {
    for (const locale of locales) {
      const date = parsePropertyDate(value, format, locale);
      if (date.isValid()) return date;
      if (!allowWeekdayMismatch) continue;
      const flags = date.parsingFlags();
      const [year, month, day] = flags.parsedDateParts;
      if (flags.weekdayMismatch && year != null && month != null && day != null) {
        const calendarDate = parseWithDecorativeWeekday(value, format, locale);
        if (calendarDate) return calendarDate;
      }
    }
  }
  const iso = import_obsidian.moment.utc(value, import_obsidian.moment.ISO_8601, true);
  return iso.isValid() ? iso.utcOffset(480, true) : null;
}
function normalizePropertyDate(value, settings, previousFormat) {
  const date = parseStoredDate(value, settings, { previousFormat, allowWeekdayMismatch: true });
  return date ? formatPropertyDate(date, settings) : value;
}
function isValidDateFormat(format, locale) {
  return ["2023-04-05T01:02:03Z", "2026-12-20T13:26:58Z"].every((value) => {
    const sample = import_obsidian.moment.utc(value).utcOffset(480, true).locale(locale);
    const parsed = parsePropertyDate(sample.format(format), format, locale);
    return parsed.isValid() && parsed.valueOf() === sample.valueOf();
  });
}
function formatDateTime(iso) {
  if (!iso) return "\u2014";
  return beijingDateTime(iso);
}

// src/heatmap-bars.ts
var WEEK_WIDTH = 13;
var WEEK_SLOPE = 1;
var DAY_SKEW = 11;
var DAY_DEPTH = 8;
var MAX_HEIGHT = 64;
var PADDING = 8;
var patternSequence = 0;
function createHeatmapBars(scroll, weeks, label, hatched, compact = false) {
  const baseWidth = 2 * PADDING + weeks * WEEK_WIDTH + 7 * DAY_SKEW;
  const compression = compact ? 0.7 : 1;
  let width = 0;
  let scale = 1;
  let heightScale = 1;
  let step = WEEK_WIDTH;
  let topOffset = MAX_HEIGHT + 6;
  const layoutCells = [];
  const svg = scroll.createSvg("svg", {
    cls: hatched ? ["inktrace-heatmap-bars", "inktrace-heatmap-bars-hatched"] : "inktrace-heatmap-bars",
    attr: { role: "group", "aria-label": label }
  });
  let pattern;
  let hatchFill;
  if (hatched) {
    const patternId = `inktrace-bar-hatch-${++patternSequence}`;
    pattern = svg.createSvg("defs").createSvg("pattern", {
      attr: { id: patternId, width: 4, height: 4, patternUnits: "userSpaceOnUse" }
    });
    pattern.createSvg("path", { cls: "inktrace-bar-hatch-line", attr: { d: "M-1,3 L3,-1 M0,6 L6,0 M3,7 L7,3" } });
    hatchFill = `url(#${patternId})`;
  }
  const ground = svg.createSvg("g");
  const rows = Array.from({ length: 7 }, () => svg.createSvg("g"));
  const labels = /* @__PURE__ */ new Map();
  const labelLayer = svg.createSvg("g", { attr: { "aria-hidden": "true" } });
  const positionLabel = (week, text) => {
    text.setAttribute("x", String(PADDING + week * step));
    text.setAttribute("y", String(topOffset + (week * WEEK_SLOPE + 7 * DAY_DEPTH) * scale * compression + 15));
  };
  const layoutLabels = () => {
    let nextWeek = Infinity;
    for (const [week, text] of [...labels].reverse()) {
      const visible = (nextWeek - week) * step >= 26;
      text.toggleAttribute("hidden", !visible);
      if (visible) nextWeek = week;
      positionLabel(week, text);
    }
  };
  const resize = (availableWidth) => {
    const nextWidth = Math.max(baseWidth, Math.floor(availableWidth));
    if (width === nextWidth) return;
    width = nextWidth;
    scale = Math.min(2, Math.sqrt(width / baseWidth));
    heightScale = (1 + (scale - 1) * 0.75) * compression;
    step = (width - 2 * PADDING - 7 * DAY_SKEW * scale) / weeks;
    topOffset = MAX_HEIGHT * heightScale + 6;
    const height = Math.ceil(topOffset + (weeks * WEEK_SLOPE + 7 * DAY_DEPTH) * scale * compression + 25);
    svg.setAttribute("width", String(width));
    svg.setAttribute("height", String(height));
    svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
    pattern?.setAttribute("patternTransform", `scale(${Math.min(1.5, scale)})`);
    layoutCells.forEach((layout) => layout());
    layoutLabels();
  };
  resize(baseWidth);
  return {
    root: svg,
    resize,
    createCell(week, weekday, date) {
      const tile = ground.createSvg("path", { cls: "inktrace-bar-ground", attr: { "aria-hidden": "true" } });
      const cell = rows[weekday].createSvg("g", {
        cls: ["inktrace-heatmap-cell", "inktrace-heatmap-bar"],
        attr: { role: "button", "data-date": date }
      });
      const face = (cls) => {
        const surface = cell.createSvg("path", { cls });
        const overlay = hatchFill && cell.createSvg("path", { cls: "inktrace-bar-hatch", attr: { fill: hatchFill } });
        return (shape) => {
          surface.setAttribute("d", shape);
          if (overlay) overlay.setAttribute("d", shape);
        };
      };
      const front = face("inktrace-bar-front");
      const side = face("inktrace-bar-side");
      const top = face("inktrace-bar-top");
      const title = cell.createSvg("title");
      const back = 0.16;
      const near = 0.84;
      let ratio = 0;
      let footprint = "";
      const project = (u, v, z = 0) => `${(PADDING + (7 - weekday - v) * DAY_SKEW * scale + (week + u) * step).toFixed(2)},${(topOffset + ((week + u) * WEEK_SLOPE + (weekday + v) * DAY_DEPTH) * scale * compression - z).toFixed(2)}`;
      const drawColumn = () => {
        const height = ratio > 0 ? Math.max(2, Math.round(ratio * MAX_HEIGHT * heightScale)) : 0;
        cell.classList.toggle("is-empty", height === 0);
        if (!height) {
          top(footprint);
          front("");
          side("");
          return;
        }
        const span = Math.min(step * 0.72, DAY_SKEW * scale * 1.35);
        const left = (1 - span / step) / 2;
        const right = 1 - left;
        const a = project(left, near, height);
        const b = project(right, near, height);
        const c = project(right, back, height);
        const d = project(left, back, height);
        top(`M${a} L${b} L${c} L${d} Z`);
        front(`M${a} L${b} L${project(right, near)} L${project(left, near)} Z`);
        side(`M${b} L${c} L${project(right, back)} L${project(right, near)} Z`);
      };
      const layout = () => {
        const gap = 0.45 / step;
        footprint = `M${project(gap, 0.03)} L${project(1 - gap, 0.03)} L${project(1 - gap, 0.97)} L${project(gap, 0.97)} Z`;
        tile.setAttribute("d", footprint);
        drawColumn();
      };
      layoutCells.push(layout);
      layout();
      return {
        cell,
        setValue(value) {
          if (ratio === value) return;
          ratio = value;
          drawColumn();
        },
        title
      };
    },
    labelMonth(week, label2) {
      const text = labelLayer.createSvg("text");
      text.textContent = label2;
      labels.set(week, text);
      layoutLabels();
    }
  };
}

// src/property-initialization.ts
var import_obsidian2 = require("obsidian");
var PropertyInitializationModal = class extends import_obsidian2.Modal {
  constructor(app, target, fields, sources, moveTags, resolve) {
    super(app);
    this.target = target;
    this.fields = fields;
    this.sources = sources;
    this.moveTags = moveTags;
    this.resolve = resolve;
    __publicField(this, "mappingToApply", null);
    this.modalEl.addClass("inktrace-modal");
  }
  onOpen() {
    this.setTitle("\u521D\u59CB\u5316\u7B14\u8BB0\u5C5E\u6027");
    this.contentEl.createDiv({ cls: "inktrace-initialization-target", text: this.target });
    this.contentEl.createDiv({
      cls: "setting-item-description",
      text: this.sources.length ? "\u4E3A\u6BCF\u4E2A InkTrace \u5C5E\u6027\u9009\u62E9\u6E90\u5B57\u6BB5\u3002\u5DF2\u6709\u76EE\u6807\u503C\u4F18\u5148\u4FDD\u7559\uFF0C\u6807\u7B7E\u548C\u522B\u540D\u4F1A\u5408\u5E76\u53BB\u91CD\u3002\u81EA\u5B9A\u4E49\u6E90\u5B57\u6BB5\u4F1A\u4FDD\u7559\u3002" : "\u6CA1\u6709\u53EF\u9009\u7684 YAML \u5C5E\u6027\u3002\u786E\u8BA4\u540E\u5C06\u6309\u4E0B\u5217\u9ED8\u8BA4\u89C4\u5219\u521D\u59CB\u5316\u3002"
    });
    if (this.moveTags) {
      this.contentEl.createDiv({ cls: "setting-item-description", text: "\u6B63\u6587\u4E2D\u7684 #\u6807\u7B7E\u4F1A\u5408\u5E76\u5230 tags\u3002" });
    }
    const rows = this.contentEl.createDiv({ cls: "inktrace-initialization-fields" });
    const mapping = /* @__PURE__ */ new Map();
    for (const { name, label, rule, describeSource } of this.fields) {
      const sources = this.sources.filter((source) => source !== name);
      const row = new import_obsidian2.Setting(rows).setName(label === name ? name : `${label} \xB7 ${name}`);
      const updateDescription = (source = "") => {
        row.setDesc(`${describeSource(source)}\u9ED8\u8BA4\u89C4\u5219\uFF1A${rule}`);
      };
      updateDescription();
      if (!sources.length) continue;
      row.addDropdown((dropdown) => {
        dropdown.selectEl.setAttribute("aria-label", `${name} \u7684\u6E90\u5B57\u6BB5`);
        dropdown.addOption("", "\u6309\u9ED8\u8BA4\u89C4\u5219");
        for (const source of sources) dropdown.addOption(source, source);
        dropdown.onChange((source) => {
          if (source) mapping.set(name, source);
          else mapping.delete(name);
          updateDescription(source);
        });
      });
    }
    new import_obsidian2.Setting(this.contentEl).addButton((button) => button.setButtonText("\u53D6\u6D88").onClick(() => this.close())).addButton((button) => button.setButtonText("\u786E\u8BA4\u521D\u59CB\u5316").setCta().onClick(() => {
      this.mappingToApply = mapping;
      this.close();
    }));
  }
  onClose() {
    this.contentEl.empty();
    this.resolve(this.mappingToApply);
  }
};

// src/main.ts
var VIEW_TYPE_INKTRACE = "inktrace-timeline-view";
var LEGACY_PROPERTIES = {
  writing_started_at: "date created",
  writing_last_active_at: "date modified",
  writing_completed_at: "date completed",
  writing_total_seconds: "writing time",
  writing_session_count: "writing sessions",
  writing_status: "writing status"
};
var WRITING_PROPERTIES = Object.values(LEGACY_PROPERTIES);
var DEFAULT_EXTRA_PROPERTIES = [{ name: "tags", value: [] }, { name: "aliases", value: [] }];
var DEFAULT_PROPERTY_ORDER = ["date created", "date modified", "tags", "aliases", "date completed", "writing time", "writing sessions", "writing status"];
var DATE_PROPERTIES = ["date created", "date modified", "date completed"];
var INITIALIZATION_RULES = /* @__PURE__ */ new Map([
  ["date created", ["\u521B\u5EFA\u65F6\u95F4", "\u8BFB\u53D6\u521D\u59CB\u5316\u524D\u7684\u6587\u4EF6\u7CFB\u7EDF\u521B\u5EFA\u65F6\u95F4\u3002"]],
  ["date modified", ["\u4FEE\u6539\u65F6\u95F4", "\u8BFB\u53D6\u521D\u59CB\u5316\u524D\u7684\u6587\u4EF6\u7CFB\u7EDF\u4FEE\u6539\u65F6\u95F4\u3002"]],
  ["date completed", ["\u5B8C\u6210\u65F6\u95F4", "\u7559\u7A7A\u3002"]],
  ["tags", ["\u6807\u7B7E", "\u4F7F\u7528\u5DF2\u914D\u7F6E\u7684\u9ED8\u8BA4\u6807\u7B7E\uFF0C\u901A\u5E38\u4E3A\u7A7A\u5217\u8868\u3002"]],
  ["aliases", ["\u522B\u540D", "\u4F7F\u7528\u5DF2\u914D\u7F6E\u7684\u9ED8\u8BA4\u522B\u540D\uFF0C\u901A\u5E38\u4E3A\u7A7A\u5217\u8868\u3002"]],
  ["writing time", ["\u5199\u4F5C\u65F6\u957F", "\u4F7F\u7528 InkTrace \u8BB0\u5F55\u7684\u7D2F\u8BA1\u65F6\u957F\u3002"]],
  ["writing sessions", ["\u5199\u4F5C\u533A\u6BB5\u6570", "\u4F7F\u7528 InkTrace \u8BB0\u5F55\u7684\u533A\u6BB5\u6570\u3002"]],
  ["writing status", ["\u5199\u4F5C\u72B6\u6001", "\u7559\u7A7A\u3002"]]
]);
var DAY_MS = 864e5;
var BEIJING_OFFSET_MS = 8 * 36e5;
var TIMELINE_TODAY = 0;
var TIMELINE_RANGES = [TIMELINE_TODAY, 1, 3, 7, 30, 90, 365];
var ganttLabelSequence = 0;
var TIMELINE_THEMES = {
  system: "\u8DDF\u968F Obsidian",
  "native-purple": "\u539F\u751F\u7D2B",
  linear: "\u7EBF\u6027\u6781\u7B80",
  forest: "\u6797\u95F4\u7EFF",
  paper: "\u7EB8\u672C\u65E5\u8BB0",
  sea: "\u6D77\u76D0\u84DD",
  amber: "\u7425\u73C0\u591C",
  deepsea: "\u6DF1\u6D77\u4EEA\u8868",
  contrast: "\u9ED1\u767D\u9AD8\u5BF9\u6BD4",
  twilight: "\u66AE\u7D2B\u661F\u591C"
};
var HEATMAP_STYLES = {
  grid: { label: "\u5E73\u9762\u70ED\u529B\u56FE", icon: "layout-grid" },
  bars: { label: "\u5B9E\u8272\u7ACB\u4F53\u67F1\u72B6\u56FE", icon: "box" },
  hatched: { label: "\u659C\u7EB9\u7ACB\u4F53\u67F1\u72B6\u56FE", icon: "layers" }
};
var HEATMAP_TRANSPARENCY = [
  { key: "heatmapHatchedTransparency", label: "\u659C\u7EB9\u67F1\u9762\u900F\u660E\u5EA6", property: "--inktrace-hatched-transparency" },
  { key: "heatmapSolidTransparency", label: "\u5B9E\u8272\u67F1\u9762\u900F\u660E\u5EA6", property: "--inktrace-solid-transparency" }
];
var DEFAULT_SETTINGS = {
  idleTimeoutMinutes: 5,
  trackingEnabled: true,
  writeFrontmatter: true,
  timelineDays: 90,
  excludedFolders: "",
  excludedFiles: "",
  heatmapExcludedFiles: "",
  heatmapExcludedFolders: "",
  heatmapDateSources: [],
  includeExcludedInVaultSummary: true,
  includeExcludedInHeatmap: true,
  showIdleProgress: true,
  showStatusCountdown: true,
  statusCountdownStyle: "progress",
  timelinePlacement: "sidebar",
  timelineTheme: "system",
  heatmapStyle: "bars",
  heatmapFitWidth: true,
  heatmapHatchedTransparency: 60,
  heatmapSolidTransparency: 15,
  extraProperties: DEFAULT_EXTRA_PROPERTIES,
  propertyOrder: DEFAULT_PROPERTY_ORDER,
  dateFormat: DEFAULT_DATE_FORMAT,
  dateWeekdayLanguage: "en",
  previousDateFormats: [],
  moveInlineTags: true
};
var TIMELINE_PANELS = [".inktrace-heatmap", ".inktrace-vault-summary", ".inktrace-live-panel", ".inktrace-pending-panel", ".inktrace-timeline-panel"];
function beijingDayStart(time) {
  return Math.floor((time + BEIJING_OFFSET_MS) / DAY_MS) * DAY_MS - BEIJING_OFFSET_MS;
}
function stripFrontmatter(content) {
  return String(content || "").replace(/\r\n/g, "\n").replace(/^\uFEFF?---[ \t]*\n(?:[\s\S]*?\n)?---[ \t]*(?:\n|$)/, "").replace(/^\n+|\n+$/g, "");
}
function formatDuration(seconds) {
  const totalSeconds = Math.round(seconds);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor(totalSeconds / 60) % 60;
  const remainder = totalSeconds % 60;
  return [
    hours && `${hours} \u5C0F\u65F6`,
    minutes && `${minutes} \u5206\u949F`,
    (remainder || !totalSeconds) && `${remainder} \u79D2`
  ].filter(Boolean).join(" ");
}
function formatSessionDuration(session) {
  if (session.activeSeconds === 0 && session.editCount === 1) return "\u77AC\u65F6\u7F16\u8F91";
  if (session.activeSeconds < 1) return "< 1 \u79D2";
  return formatDuration(session.activeSeconds);
}
function formatTotalTime(seconds) {
  const total = Math.max(0, Math.round(seconds));
  return [Math.floor(total / 3600), Math.floor(total / 60) % 60, total % 60].map((part) => String(part).padStart(2, "0")).join(":");
}
function hasProperty(properties, name) {
  return Object.prototype.hasOwnProperty.call(properties, name);
}
function isEmptyProperty(value) {
  return value == null || typeof value === "string" && !value.trim() || Array.isArray(value) && !value.length;
}
function readPropertyList(value, tags) {
  if (isEmptyProperty(value)) return [];
  const values = typeof value === "string" ? tags ? value.split(/[,\s]+/) : [value] : value;
  if (!Array.isArray(values) || !values.every((entry) => typeof entry === "string")) return null;
  return values.map((entry) => tags ? entry.trim().replace(/^#/, "") : entry.trim()).filter(Boolean);
}
function parsePropertyDefault(text) {
  if (!text.trim()) return null;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}
function migratePropertyNames(properties) {
  for (const [oldName, newName] of Object.entries(LEGACY_PROPERTIES)) {
    if (!hasProperty(properties, oldName)) continue;
    if (!hasProperty(properties, newName) || properties[newName] === null || properties[newName] === "") {
      let value = properties[oldName];
      if (newName === "writing time" && typeof value === "number") value = formatTotalTime(value);
      properties[newName] = value;
    }
    delete properties[oldName];
  }
}
function formatCountdown(milliseconds) {
  const totalSeconds = Math.max(0, Math.ceil(milliseconds / 1e3));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}
function isMarkdownFile(file) {
  return file instanceof import_obsidian3.TFile && file.extension.toLowerCase() === "md";
}
function noteName(path) {
  return (path.split("/").pop() ?? "").replace(/\.md$/i, "");
}
function isNoteCompleted(properties) {
  return properties?.["writing status"] === "done" || properties?.writing_status === "done" || properties?.status === "done";
}
function normalizeExcludedPath(path) {
  const normalized = String(path).trim().replace(/\\/g, "/").replace(/^\.\//, "").replace(/^\/+|\/+$/g, "");
  return import_obsidian3.Platform.isWin ? normalized.toLowerCase() : normalized;
}
function excludedPathList(value) {
  return String(value || "").split(/\r?\n/).map((path) => path.trim()).filter(Boolean);
}
var InkTracePathPicker = class extends import_obsidian3.FuzzySuggestModal {
  constructor(app, items, onSelect) {
    super(app);
    this.items = items;
    this.onSelect = onSelect;
    this.setPlaceholder("\u641C\u7D22\u4ED3\u5E93\u4E2D\u7684\u8DEF\u5F84");
  }
  getItems() {
    return this.items;
  }
  getItemText(item) {
    return item.path;
  }
  onChooseItem(item) {
    this.onSelect(item.path);
  }
};
function renderSnapshotDiff(parent, previous, current) {
  const before = previous.replace(/\r\n/g, "\n").split("\n");
  const after = current.replace(/\r\n/g, "\n").split("\n");
  const append = (line, change = "") => parent.createDiv({
    cls: change ? `inktrace-diff-${change}` : "",
    text: `${change === "added" ? "+" : change === "removed" ? "\u2212" : " "} ${line}`
  });
  let start = 0;
  while (start < before.length && before[start] === after[start]) start++;
  if (start === before.length && start === after.length) {
    parent.createDiv({ text: "\u4E0E\u4E0A\u4E00\u4EFD\u5FEB\u7167\u76F8\u6BD4\uFF0C\u5185\u5BB9\u65E0\u53D8\u5316\u3002" });
    return;
  }
  let oldEnd = before.length;
  let newEnd = after.length;
  while (oldEnd > start && newEnd > start && before[oldEnd - 1] === after[newEnd - 1]) {
    oldEnd--;
    newEnd--;
  }
  const oldLines = before.slice(start, oldEnd);
  const newLines = after.slice(start, newEnd);
  for (const line of before.slice(0, start)) append(line);
  if ((oldLines.length + 1) * (newLines.length + 1) <= 5e5) {
    const columns = newLines.length + 1;
    const lengths = new Uint32Array((oldLines.length + 1) * columns);
    for (let i2 = oldLines.length - 1; i2 >= 0; i2--) {
      for (let j2 = newLines.length - 1; j2 >= 0; j2--) {
        const index = i2 * columns + j2;
        lengths[index] = oldLines[i2] === newLines[j2] ? 1 + lengths[index + columns + 1] : Math.max(lengths[index + columns], lengths[index + 1]);
      }
    }
    let i = 0;
    let j = 0;
    while (i < oldLines.length || j < newLines.length) {
      const index = i * columns + j;
      if (i < oldLines.length && j < newLines.length && oldLines[i] === newLines[j]) {
        append(oldLines[i++]);
        j++;
      } else if (i < oldLines.length && (j === newLines.length || lengths[index + columns] >= lengths[index + 1])) {
        append(oldLines[i++], "removed");
      } else {
        append(newLines[j++], "added");
      }
    }
  } else {
    for (const line of oldLines) append(line, "removed");
    for (const line of newLines) append(line, "added");
  }
  for (const line of before.slice(oldEnd)) append(line);
}
var InkTraceSnapshotModal = class extends import_obsidian3.Modal {
  constructor(plugin, session, showNote) {
    super(plugin.app);
    this.plugin = plugin;
    this.session = session;
    this.showNote = showNote;
    this.modalEl.addClass("inktrace-modal");
    this.modalEl.dataset.inktraceTheme = plugin.settings.timelineTheme;
    this.setTitle(noteName(session.filePath));
  }
  async onOpen() {
    const { session, contentEl } = this;
    contentEl.createEl("p", { text: `${formatDateTime(session.start)} \u81F3 ${formatDateTime(session.lastActivityAt || session.start)} \xB7 ${formatSessionDuration(session)} \xB7 ${session.editCount} \u6B21\u7F16\u8F91` });
    if (this.showNote) {
      const button = contentEl.createEl("button", { text: "\u67E5\u770B\u6B64\u7B14\u8BB0\u7684\u5168\u90E8\u5199\u4F5C\u533A\u6BB5" });
      button.addEventListener("click", () => {
        this.close();
        this.showNote?.();
      });
    }
    const status = contentEl.createEl("p", { text: "\u6B63\u5728\u8BFB\u53D6\u6587\u4EF6\u6062\u590D\u5FEB\u7167\u2026" });
    try {
      const history = (await this.plugin.readSnapshots(session.filePath)).sort((a, b) => a.ts - b.ts);
      if (this.plugin.snapshotModal !== this) return;
      const snapshots = this.plugin.matchSnapshots(session, history);
      if (!snapshots.length) {
        status.textContent = "\u8BE5\u533A\u6BB5\u6CA1\u6709\u53EF\u7528\u5FEB\u7167\u3002";
        return;
      }
      const controls = contentEl.createDiv({ cls: "inktrace-snapshot-controls" });
      const select = controls.createEl("select", { attr: { "aria-label": "\u5FEB\u7167\u65F6\u95F4" } });
      const label = controls.createEl("label");
      const showDiff = label.createEl("input", { type: "checkbox" });
      showDiff.checked = true;
      label.createSpan({ text: "\u663E\u793A\u5DEE\u5F02" });
      const lastEdit = Date.parse(session.lastActivityAt || session.start);
      for (const [index, snapshot] of snapshots.entries()) {
        select.createEl("option", {
          value: String(index),
          text: formatDateTime(snapshot.ts) + (snapshot.ts > lastEdit ? " \xB7 \u533A\u6BB5\u540E\u4FDD\u5B58" : "")
        });
      }
      const preview = contentEl.createDiv({ cls: "inktrace-snapshot" });
      const renderPreview = () => {
        const snapshot = snapshots[Number(select.value)];
        const previous = history[history.indexOf(snapshot) - 1];
        preview.empty();
        if (showDiff.checked && previous) {
          status.textContent = `\u5BF9\u6BD4\u4E0A\u4E00\u4EFD\u5FEB\u7167 \xB7 ${formatDateTime(previous.ts)}`;
          renderSnapshotDiff(preview, previous.data, snapshot.data);
        } else {
          status.textContent = showDiff.checked ? "\u8FD9\u662F\u6700\u65E9\u4FDD\u7559\u7684\u5FEB\u7167\uFF0C\u4EE5\u4E0B\u4E3A\u539F\u6587\u3002" : "Obsidian \u6587\u4EF6\u6062\u590D \xB7 \u5FEB\u7167\u539F\u6587";
          preview.textContent = snapshot.data;
        }
      };
      select.addEventListener("change", renderPreview);
      showDiff.addEventListener("change", renderPreview);
      renderPreview();
    } catch {
      status.textContent = "\u6587\u4EF6\u6062\u590D\u5FEB\u7167\u5F53\u524D\u4E0D\u53EF\u8BFB\u53D6\u3002\u8BF7\u68C0\u67E5\u6838\u5FC3\u63D2\u4EF6\u300C\u6587\u4EF6\u6062\u590D\u300D\u662F\u5426\u5DF2\u542F\u7528\u3002";
    }
  }
  onClose() {
    this.contentEl.empty();
    this.plugin.snapshotModal = null;
  }
};
var InkTraceView = class extends import_obsidian3.ItemView {
  constructor(leaf, plugin) {
    super(leaf);
    this.plugin = plugin;
  }
  getViewType() {
    return VIEW_TYPE_INKTRACE;
  }
  getDisplayText() {
    return "InkTrace \u65F6\u95F4\u7EBF";
  }
  getIcon() {
    return "clock-3";
  }
  async onOpen() {
    this.timeline = new InkTraceTimeline(this.contentEl, this.plugin, (path, newTab) => this.plugin.openFile(path, newTab));
    this.timeline.mount();
  }
  async onClose() {
    this.timeline?.unmount();
  }
};
var InkTraceModal = class extends import_obsidian3.Modal {
  constructor(plugin) {
    super(plugin.app);
    this.plugin = plugin;
    this.containerEl.addClass("inktrace-modal-container");
    this.modalEl.addClass("inktrace-modal");
    this.modalEl.dataset.inktraceTheme = plugin.settings.timelineTheme;
    this.setTitle("InkTrace \u65F6\u95F4\u7EBF");
  }
  onOpen() {
    this.timeline = new InkTraceTimeline(this.contentEl, this.plugin, (path, newTab) => {
      this.close();
      return this.plugin.openFile(path, newTab);
    }, false);
    this.timeline.mount();
  }
  onClose() {
    this.timeline?.unmount();
    if (this.plugin.timelineModal === this) this.plugin.timelineModal = null;
  }
};
var InkTraceTimeline = class {
  constructor(host, plugin, openFile, showTitle = true) {
    this.host = host;
    this.plugin = plugin;
    this.openFile = openFile;
    this.showTitle = showTitle;
    this.ganttViewports = /* @__PURE__ */ new Map();
    this.heatmapScrolls = /* @__PURE__ */ new Map();
    this.overviewScroll = 0;
  }
  mount() {
    this.plugin.timelineViews.add(this);
    this.applyTheme();
    this.render();
  }
  captureView() {
    const heatmapScrolls = new Map(this.heatmapScrolls);
    const heatmap = this.heatmapPanel?.calendar.scroll;
    if (heatmap?.clientWidth && this.renderedHeatmapScrollKey) {
      const max = heatmap.scrollWidth - heatmap.clientWidth;
      heatmapScrolls.set(this.renderedHeatmapScrollKey, max > 1 && heatmap.scrollLeft >= max - 2 ? "end" : heatmap.scrollLeft);
    }
    const ganttViewports = new Map(this.ganttViewports);
    const gantt = this.readGanttViewport?.();
    if (gantt && this.renderedTimelineRange !== void 0) ganttViewports.set(this.renderedTimelineRange, gantt);
    const top = this.host.getBoundingClientRect().top;
    const panel = TIMELINE_PANELS.find((selector) => (this.host.querySelector(selector)?.getBoundingClientRect().bottom ?? 0) > top);
    const panelTop = panel ? this.host.querySelector(panel)?.getBoundingClientRect().top : void 0;
    return {
      heatmapPeriod: this.heatmapPeriod,
      heatmapMetric: this.heatmapMetric,
      heatmapSelectedDay: this.heatmapSelectedDay,
      heatmapScrolls,
      ganttViewports,
      panel,
      panelOffset: this.host.scrollTop > 0 && panelTop !== void 0 ? panelTop - top : void 0
    };
  }
  restoreView(view) {
    this.heatmapPeriod = view.heatmapPeriod;
    this.heatmapMetric = view.heatmapMetric;
    this.heatmapSelectedDay = view.heatmapSelectedDay;
    this.heatmapScrolls = view.heatmapScrolls;
    this.ganttViewports = view.ganttViewports;
    this.overviewScroll = 0;
    this.render(true);
    const destination = view.panel && this.host.querySelector(view.panel);
    if (destination && view.panelOffset !== void 0) {
      this.host.scrollTop += destination.getBoundingClientRect().top - this.host.getBoundingClientRect().top - view.panelOffset;
    }
    this.overviewScroll = this.host.scrollTop;
  }
  applyTheme() {
    const theme = this.plugin.settings.timelineTheme;
    this.host.dataset.inktraceTheme = theme;
    if (this.ganttHover) this.ganttHover.dataset.inktraceTheme = theme;
  }
  unmount() {
    this.ganttCleanup?.();
    this.ganttResize?.disconnect();
    this.heatmapResize?.disconnect();
    this.hideGanttHover();
    this.heatmapPanel?.calendar.hideDetailTooltip();
    this.heatmapPanel = null;
    this.plugin.timelineViews.delete(this);
    delete this.host.dataset.inktraceTheme;
    this.host.empty();
  }
  render(copyingView = false) {
    const ganttViewport = this.readGanttViewport?.();
    if (!copyingView && ganttViewport && this.renderedTimelineRange !== void 0) {
      this.ganttViewports.set(this.renderedTimelineRange, ganttViewport);
    }
    this.readGanttViewport = void 0;
    this.ganttCleanup?.();
    this.ganttCleanup = void 0;
    this.ganttResize?.disconnect();
    this.heatmapResize?.disconnect();
    this.hideGanttHover();
    this.heatmapPanel?.calendar.hideDetailTooltip();
    if (this.notePath && (this.plugin.isExcluded(this.notePath) || !isMarkdownFile(this.plugin.app.vault.getAbstractFileByPath(this.notePath)))) this.notePath = null;
    const range = this.plugin.settings.timelineDays;
    const previousScroll = this.host.scrollTop;
    const samePage = this.renderedNotePath === this.notePath;
    if (!copyingView && !this.renderedNotePath && this.host.firstElementChild) {
      this.overviewScroll = previousScroll;
      const heatmap = this.host.querySelector(".inktrace-heatmap-scroll");
      const rememberScroll = (scroll, positions, key) => {
        if (!scroll?.clientWidth || key === void 0) return;
        const max = scroll.scrollWidth - scroll.clientWidth;
        if (scroll === heatmap && Math.abs(max - (this.heatmapMeasuredMax ?? max)) > 1) return;
        if (max <= 1) positions.delete(key);
        else positions.set(key, scroll.scrollLeft >= max - 2 ? "end" : scroll.scrollLeft);
      };
      rememberScroll(heatmap, this.heatmapScrolls, this.renderedHeatmapScrollKey);
    }
    this.renderedTimelineRange = range;
    this.renderedNotePath = this.notePath;
    const revision = this.revision = (this.revision || 0) + 1;
    this.liveRows = [];
    this.sessionColors = this.buildSessionColors();
    this.host.empty();
    this.host.addClass("inktrace-layout");
    const container = this.host.createDiv({ cls: `inktrace-view${this.notePath ? "" : " inktrace-overview"}` });
    const header = container.createDiv({ cls: "inktrace-header" });
    if (this.showTitle) header.createEl("h2", { text: this.notePath ? "InkTrace" : "\u5199\u4F5C\u603B\u89C8" });
    const actions = header.createDiv({ cls: "inktrace-actions" });
    const refreshButton = actions.createEl("button", { text: "\u5237\u65B0" });
    refreshButton.addEventListener("click", () => {
      this.plugin.snapshotTimes.clear();
      void this.plugin.refreshTimelineData();
    });
    const exportButton = actions.createEl("button", { text: "\u5BFC\u51FA JSON" });
    exportButton.addEventListener("click", () => this.plugin.exportData());
    if (this.notePath) {
      const back = container.createEl("button", { text: "\u2190 \u8FD4\u56DE\u65F6\u95F4\u603B\u89C8" });
      back.addEventListener("click", () => {
        this.notePath = null;
        this.render();
      });
      const noteHeading = container.createDiv({ cls: "inktrace-detail-heading" });
      noteHeading.createEl("h3", { text: noteName(this.notePath) });
      const open = noteHeading.createEl("button", { text: "\u6253\u5F00\u539F\u7B14\u8BB0" });
      open.addEventListener("click", () => {
        if (this.notePath) void this.openFile(this.notePath);
      });
      this.renderChronology(container, this.plugin.data.sessions.filter((session) => session.filePath === this.notePath), revision);
      this.host.scrollTop = samePage ? previousScroll : 0;
      return;
    }
    const tabButton = actions.createEl("button", { attr: { "aria-label": "\u5728\u65B0\u6807\u7B7E\u9875\u6253\u5F00", title: "\u5728\u65B0\u6807\u7B7E\u9875\u6253\u5F00" } });
    (0, import_obsidian3.setIcon)(tabButton, "external-link");
    tabButton.addEventListener("click", () => this.plugin.openTimelineTab(this));
    this.renderHeatmap(container);
    this.renderVaultSummary(container);
    this.renderLivePanel(container);
    this.renderPendingNotes(container);
    const timeline = container.createDiv({ cls: "inktrace-timeline-panel" });
    const timelineHeader = timeline.createDiv({ cls: "inktrace-timeline-heading" });
    timelineHeader.createEl("h3", { text: "\u5199\u4F5C\u65F6\u95F4\u7EBF" });
    const toolbar = timelineHeader.createDiv({ cls: "inktrace-toolbar" });
    toolbar.createSpan({ text: range === TIMELINE_TODAY ? "\u663E\u793A" : "\u663E\u793A\u6700\u8FD1" });
    const control = toolbar.createSpan({ cls: "inktrace-range-control" });
    const select = control.createEl("select", { attr: { "aria-label": "\u5199\u4F5C\u65F6\u95F4\u7EBF\u8303\u56F4" } });
    (0, import_obsidian3.setIcon)(control.createSpan({ cls: "inktrace-range-chevron", attr: { "aria-hidden": "true" } }), "chevron-down");
    TIMELINE_RANGES.forEach((value) => {
      const text = value === TIMELINE_TODAY ? "\u5F53\u5929" : `${value} \u5929`;
      select.createEl("option", { text, value: String(value) }).selected = range === value;
    });
    select.addEventListener("change", async () => {
      this.plugin.settings.timelineDays = Number(select.value);
      await this.plugin.saveSettings();
      this.plugin.refreshViews();
    });
    const now = Date.now();
    this.timelineDayStart = beijingDayStart(now);
    const rangeStart = range === TIMELINE_TODAY ? this.timelineDayStart : now - range * DAY_MS;
    const sessions = this.plugin.getVisibleSessions(rangeStart, now);
    const stats = this.plugin.getStats(sessions);
    const statGrid = timeline.createDiv({ cls: "inktrace-stat-grid" });
    this.addStat(statGrid, "\u7D2F\u8BA1\u5199\u4F5C", formatDuration(stats.totalSeconds));
    this.addStat(statGrid, "\u6D3B\u8DC3\u7B14\u8BB0", `${stats.noteCount} \u7BC7`);
    this.addStat(statGrid, "\u5199\u4F5C\u533A\u6BB5", `${stats.sessionCount} \u6BB5`);
    this.addStat(statGrid, "\u6D3B\u8DC3\u65E5\u671F", `${stats.activeDays} \u5929`);
    if (!sessions.length) {
      timeline.createDiv({
        cls: "inktrace-empty",
        text: "\u6240\u9009\u65E5\u671F\u5185\u6CA1\u6709\u5199\u4F5C\u8BB0\u5F55\u3002"
      });
      this.host.scrollTop = this.overviewScroll;
      return;
    }
    this.renderGantt(timeline, sessions, revision, rangeStart, range);
    this.host.scrollTop = this.overviewScroll;
  }
  renderVaultSummary(container) {
    const today = (0, import_obsidian3.moment)().utcOffset(480);
    const { firstDate, noteCount, tagCount } = this.plugin.getVaultSummary();
    const summary = container.createDiv({ cls: "inktrace-vault-summary" });
    summary.createEl("h3", { text: "\u4ED3\u5E93\u6982\u51B5" });
    const weekday = ["\u65E5", "\u4E00", "\u4E8C", "\u4E09", "\u56DB", "\u4E94", "\u516D"][today.day()];
    const date = summary.createDiv();
    date.createSpan({ text: "\u4ECA\u5929\u662F " });
    date.createEl("strong", { text: `${today.format("YYYY \u5E74 M \u6708 D \u65E5")}\uFF0C\u661F\u671F${weekday}` });
    date.createSpan({ cls: "inktrace-vault-year-day", text: `\uFF0C\u4ECA\u5E74\u7B2C ${today.dayOfYear()} \u5929\u3002` });
    const days = firstDate ? 1 + (Date.parse(`${today.format("YYYY-MM-DD")}T00:00:00Z`) - Date.parse(`${firstDate}T00:00:00Z`)) / DAY_MS : 0;
    const vault = summary.createDiv();
    vault.createSpan({ text: "\u4F60\u5DF2\u4F7F\u7528 Obsidian " });
    vault.createEl("strong", { text: `${Math.max(0, days)} \u5929` });
    vault.createSpan({ text: "\uFF0C\u5171\u6709 " });
    vault.createEl("strong", { text: `${noteCount} \u7BC7\u7B14\u8BB0` });
    vault.createSpan({ text: "\u3001" });
    vault.createEl("strong", { text: `${tagCount} \u4E2A\u4E0D\u540C\u6807\u7B7E` });
    vault.createSpan({ text: "\u3002" });
  }
  renderHeatmap(container) {
    const activity = this.plugin.getHeatmapActivity();
    const today = beijingDayStart(Date.now()) + BEIJING_OFFSET_MS;
    const todayDate = new Date(today);
    const currentYear = todayDate.getUTCFullYear();
    const firstActivity = [...activity.keys()].reduce((first, date) => {
      const timestamp = Date.parse(`${date}T00:00:00Z`);
      return Number.isFinite(timestamp) ? Math.min(first, timestamp) : first;
    }, today);
    const firstYear = new Date(firstActivity).getUTCFullYear();
    const years = Array.from({ length: currentYear - firstYear + 1 }, (_, index) => currentYear - index);
    const metrics = [
      { name: "active", label: "\u6D3B\u8DC3\u7B14\u8BB0", value: (day) => (/* @__PURE__ */ new Set([...day.created, ...day.edited])).size },
      { name: "created", label: "\u65B0\u589E\u7B14\u8BB0", value: (day) => day.created.size },
      { name: "edited", label: "\u7F16\u8F91\u7B14\u8BB0", value: (day) => day.edited.size },
      { name: "time", label: "\u5199\u4F5C\u65F6\u957F", value: (day) => day.seconds },
      { name: "sessions", label: "\u5199\u4F5C\u533A\u6BB5", value: (day) => day.sessions }
    ];
    const period = this.plugin.heatmapPeriod || this.heatmapPeriod || "recent";
    const recentPeriods = { recent: 365, recent180: 180, recent90: 90, recent30: 30 };
    const currentMonth = period === "month";
    this.heatmapPeriod = currentMonth || period === "all" || recentPeriods[period] || years.includes(Number(period)) ? period : "recent";
    this.plugin.heatmapPeriod = this.heatmapPeriod;
    const metric = metrics.find((entry) => entry.name === (this.plugin.heatmapMetric || this.heatmapMetric)) || metrics[0];
    this.heatmapMetric = metric.name;
    this.plugin.heatmapMetric = metric.name;
    this.heatmapSelectedDay = this.plugin.heatmapSelectedDay;
    const allTime = this.heatmapPeriod === "all";
    const recentDays = recentPeriods[this.heatmapPeriod];
    const start = currentMonth ? Date.UTC(currentYear, todayDate.getUTCMonth(), 1) : allTime ? firstActivity : recentDays ? today - (recentDays - 1) * DAY_MS : Date.UTC(Number(this.heatmapPeriod), 0, 1);
    const end = currentMonth || allTime || recentDays ? today : Math.min(today, Date.UTC(Number(this.heatmapPeriod), 11, 31));
    const style = this.plugin.settings.heatmapStyle;
    const fitWidth = this.plugin.settings.heatmapFitWidth;
    const scrollKey = `${style}:${fitWidth}:${this.heatmapPeriod}`;
    const scrollPosition = this.heatmapScrolls.get(scrollKey);
    const cacheKey = `${scrollKey}:${metric.name}:${start}:${end}:${years.join(",")}`;
    this.renderedHeatmapScrollKey = scrollKey;
    if (this.heatmapPanel?.key === cacheKey) {
      container.appendChild(this.heatmapPanel.section);
      this.heatmapPanel.calendar.updateActivity(activity);
      this.restoreHeatmapScroll(this.heatmapPanel.calendar, allTime ? scrollPosition ?? 0 : scrollPosition);
      return;
    }
    const section = container.createDiv({ cls: "inktrace-heatmap" });
    section.classList.toggle("inktrace-heatmap-fit", fitWidth);
    for (const { key, property } of HEATMAP_TRANSPARENCY) {
      section.style.setProperty(property, String(this.plugin.settings[key] / 100));
    }
    const heading = section.createDiv({ cls: "inktrace-heatmap-heading" });
    heading.createEl("h3", { text: "\u5199\u4F5C\u70ED\u529B\u56FE" });
    const controls = heading.createDiv({ cls: "inktrace-heatmap-controls" });
    const metricControl = controls.createSpan({ cls: "inktrace-range-control" });
    const metricSelect = metricControl.createEl("select", { attr: { "aria-label": "\u70ED\u529B\u56FE\u7EDF\u8BA1\u6307\u6807" } });
    (0, import_obsidian3.setIcon)(metricControl.createSpan({ cls: "inktrace-range-chevron", attr: { "aria-hidden": "true" } }), "chevron-down");
    for (const entry of metrics) metricSelect.createEl("option", { value: entry.name, text: entry.label }).selected = entry.name === metric.name;
    metricSelect.addEventListener("change", () => this.plugin.setSharedHeatmapState({ metric: metricSelect.value }));
    const periodControl = controls.createSpan({ cls: "inktrace-range-control" });
    const periodSelect = periodControl.createEl("select", { attr: { "aria-label": "\u70ED\u529B\u56FE\u65E5\u671F\u8303\u56F4" } });
    (0, import_obsidian3.setIcon)(periodControl.createSpan({ cls: "inktrace-range-chevron", attr: { "aria-hidden": "true" } }), "chevron-down");
    periodSelect.createEl("option", { value: "month", text: "\u5F53\u6708" });
    for (const [value, days] of Object.entries(recentPeriods)) periodSelect.createEl("option", { value, text: `\u6700\u8FD1 ${days} \u5929` });
    periodSelect.createEl("option", { value: "all", text: "\u5168\u90E8\u65F6\u95F4" });
    for (const year of years) periodSelect.createEl("option", { value: String(year), text: `${year} \u5E74` });
    periodSelect.value = this.heatmapPeriod;
    periodSelect.addEventListener("change", () => this.plugin.setSharedHeatmapState({ period: periodSelect.value }));
    const styles = controls.createDiv({ cls: "inktrace-heatmap-styles", attr: { role: "group", "aria-label": "\u70ED\u529B\u56FE\u6837\u5F0F" } });
    for (const value of Object.keys(HEATMAP_STYLES)) {
      const { label, icon } = HEATMAP_STYLES[value];
      const button = styles.createEl("button", {
        attr: { type: "button", "aria-label": label, title: label, "aria-pressed": String(value === style), "data-style": value }
      });
      (0, import_obsidian3.setIcon)(button, icon);
      button.addEventListener("click", async () => {
        if (this.plugin.settings.heatmapStyle === value) return;
        this.plugin.settings.heatmapStyle = value;
        this.plugin.refreshOverviewViews();
        this.heatmapPanel?.section.querySelector(`.inktrace-heatmap-styles [data-style="${value}"]`)?.focus({ preventScroll: true });
        await this.plugin.saveSettings();
      });
    }
    const calendar = allTime ? this.renderHeatmapYears(section, activity, metric, years, firstActivity, today, scrollPosition) : this.renderHeatmapCalendar(section, activity, metric, start, end, scrollPosition);
    this.heatmapPanel = { key: cacheKey, section, calendar };
  }
  renderHeatmapYears(section, activity, metric, years, firstActivity, today, position) {
    const scroll = section.createDiv({ cls: ["inktrace-heatmap-scroll", "inktrace-heatmap-years"] });
    const calendars = years.map((year) => {
      const row = scroll.createDiv({ cls: "inktrace-heatmap-year", attr: { "data-year": String(year) } });
      const openYear = (date) => {
        this.plugin.setSharedHeatmapState({ day: date, period: String(year) });
      };
      const heading = row.createEl("button", { cls: "inktrace-heatmap-year-heading", attr: { type: "button", "aria-label": `\u67E5\u770B ${year} \u5E74\u8BE6\u60C5` } });
      heading.createSpan({ text: `${year} \u5E74` });
      (0, import_obsidian3.setIcon)(heading.createSpan(), "chevron-right");
      row.addEventListener("click", (event) => openYear(event.target?.closest(".inktrace-heatmap-cell")?.dataset.date));
      return this.renderHeatmapCalendar(row, activity, metric, Math.max(firstActivity, Date.UTC(year, 0, 1)), Math.min(today, Date.UTC(year, 11, 31)), void 0, year);
    });
    const first = new Date(firstActivity).toISOString().slice(0, 10);
    this.renderHeatmapLegend(section, `${first} \u81F3 ${new Date(today).toISOString().slice(0, 10)}`);
    const updateActivity = (next) => {
      const maximum = [...next.entries()].reduce((max, [date, day]) => Date.parse(`${date}T00:00:00Z`) <= today ? Math.max(max, metric.value(day)) : max, 0);
      for (const calendar of calendars) calendar.updateActivity(next, maximum);
    };
    const layout = {
      scroll,
      updateActivity,
      hideDetailTooltip: () => calendars.forEach((calendar) => calendar.hideDetailTooltip()),
      resize: this.plugin.settings.heatmapFitWidth ? (width) => calendars.forEach((calendar) => calendar.resize?.(width - 4)) : void 0
    };
    updateActivity(activity);
    this.restoreHeatmapScroll(layout, position ?? 0);
    return layout;
  }
  renderHeatmapLegend(section, rangeLabel) {
    const footer = section.createDiv({ cls: "inktrace-heatmap-footer" });
    footer.createSpan({ cls: "inktrace-heatmap-range", text: rangeLabel });
    const legend = footer.createDiv({ cls: "inktrace-heatmap-legend", attr: { "aria-label": "\u989C\u8272\u4ECE\u6D45\u5230\u6DF1\u8868\u793A\u6D3B\u52A8\u91CF\u589E\u52A0" } });
    legend.createSpan({ text: "\u5C11" });
    for (let level = 0; level <= 4; level++) legend.createSpan({ cls: "inktrace-heatmap-swatch", attr: { "data-level": String(level) } });
    legend.createSpan({ text: "\u591A" });
  }
  restoreHeatmapScroll({ scroll, resize }, position) {
    const fit = () => {
      if (!resize || !scroll.clientWidth) return;
      const style = getComputedStyle(scroll);
      resize(scroll.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight));
    };
    const place = () => {
      scroll.scrollLeft = typeof position === "number" ? position : scroll.scrollWidth;
    };
    fit();
    place();
    let previousWidth = scroll.clientWidth;
    let previousMax = scroll.scrollWidth - previousWidth;
    this.heatmapMeasuredMax = previousWidth ? previousMax : Infinity;
    const observer = new ResizeObserver(() => {
      scroll.ownerDocument.defaultView?.requestAnimationFrame(() => {
        if (this.heatmapResize !== observer || !scroll.isConnected || !scroll.clientWidth) return;
        const atEnd = scroll.scrollLeft >= previousMax - 2;
        if (scroll.clientWidth !== previousWidth) fit();
        if (!previousWidth) place();
        else if (atEnd) scroll.scrollLeft = scroll.scrollWidth;
        previousWidth = scroll.clientWidth;
        previousMax = scroll.scrollWidth - previousWidth;
        this.heatmapMeasuredMax = previousMax;
      });
    });
    this.heatmapResize = observer;
    observer.observe(scroll);
  }
  renderHeatmapCalendar(section, activity, metric, start, end, scrollPosition, annualYear) {
    const empty = { created: /* @__PURE__ */ new Set(), edited: /* @__PURE__ */ new Set(), seconds: 0, sessions: 0 };
    let currentActivity = activity;
    const dayAt = (date) => currentActivity.get(date) || empty;
    const calendarStart = annualYear === void 0 ? start : Date.UTC(annualYear, 0, 1);
    const initialWeekday = (new Date(calendarStart).getUTCDay() + 6) % 7;
    const offset = initialWeekday + Math.round((start - calendarStart) / DAY_MS);
    const days = Math.round((end - start) / DAY_MS) + 1;
    const annual = annualYear !== void 0;
    const layoutDays = annualYear === void 0 ? days : Math.round((Date.UTC(annualYear + 1, 0, 1) - calendarStart) / DAY_MS);
    const weeks = Math.ceil((initialWeekday + layoutDays) / 7);
    const dates = Array.from({ length: days }, (_, index) => new Date(start + index * DAY_MS).toISOString().slice(0, 10));
    let maximumValue = 0;
    const rangeLabel = `${dates[0]} \u81F3 ${dates.at(-1)}`;
    const calendar = section.createDiv({ cls: "inktrace-heatmap-calendar" });
    const style = this.plugin.settings.heatmapStyle;
    const isBars = style !== "grid";
    section.style.setProperty("--inktrace-heatmap-weeks", String(weeks));
    if (!isBars) {
      const weekdays = calendar.createDiv({ cls: "inktrace-heatmap-weekdays", attr: { "aria-hidden": "true" } });
      weekdays.createSpan();
      for (const label2 of ["\u4E00", "", "\u4E09", "", "\u4E94", "", "\u65E5"]) weekdays.createSpan({ text: label2 });
    }
    const scroll = calendar.createDiv({ cls: "inktrace-heatmap-scroll" });
    const label = `${rangeLabel} \xB7 ${metric.label}`;
    const bars = isBars ? createHeatmapBars(scroll, weeks, label, style === "hatched", Boolean(annual)) : null;
    const grid = bars?.root ?? scroll.createDiv({ cls: "inktrace-heatmap-grid", attr: { role: "group", "aria-label": label } });
    if (!annual && (!this.heatmapSelectedDay || !dates.includes(this.heatmapSelectedDay))) {
      this.heatmapSelectedDay = this.plugin.heatmapSelectedDay || [...dates].reverse().find((date) => activity.has(date)) || dates.at(-1);
      this.plugin.heatmapSelectedDay = this.heatmapSelectedDay;
    }
    let selectedCell;
    const cells = /* @__PURE__ */ new Map();
    const columns = /* @__PURE__ */ new Map();
    const months = /* @__PURE__ */ new Map();
    for (const [index, date] of dates.entries()) {
      const weekday = (offset + index) % 7;
      const week = Math.floor((offset + index) / 7) + 1;
      if (index === 0 || date.endsWith("-01")) months.set(week, `${Number(date.slice(5, 7))}\u6708`);
      const column = bars?.createCell(week - 1, weekday, date);
      const cell = column?.cell ?? grid.createEl("button", { cls: "inktrace-heatmap-cell", attr: { type: "button", "data-date": date } });
      if (column) columns.set(date, column);
      else {
        cell.style.gridColumn = String(week);
        cell.style.gridRow = String(weekday + 2);
      }
      cell.setAttribute("aria-pressed", String(!annual && date === this.heatmapSelectedDay));
      cell.tabIndex = !annual && date === this.heatmapSelectedDay ? 0 : -1;
      cells.set(date, cell);
      if (date === this.heatmapSelectedDay) selectedCell = cell;
    }
    for (const [week, label2] of months) {
      if (bars) {
        bars.labelMonth(week - 1, label2);
        continue;
      }
      const month = grid.createSpan({ cls: "inktrace-heatmap-month", text: label2 });
      month.style.gridColumn = `${week} / span ${Math.min(3, weeks - week + 1)}`;
      month.style.gridRow = "1";
    }
    const paintCells = (nextActivity, sharedMaximum) => {
      currentActivity = nextActivity;
      maximumValue = sharedMaximum ?? dates.reduce((max, date) => Math.max(max, metric.value(dayAt(date))), 0);
      for (const [date, cell] of cells) {
        const day = dayAt(date);
        const value = metric.value(day);
        const ratio = maximumValue > 0 ? value / maximumValue : 0;
        const level = Math.ceil(ratio * 4);
        const activeCount = (/* @__PURE__ */ new Set([...day.created, ...day.edited])).size;
        const label2 = `${date} \xB7 \u6D3B\u8DC3 ${activeCount} \u7BC7 \xB7 \u65B0\u589E ${day.created.size} \u7BC7 \xB7 \u7F16\u8F91 ${day.edited.size} \u7BC7 \xB7 ${day.sessions} \u4E2A\u5199\u4F5C\u533A\u6BB5 \xB7 ${formatDuration(day.seconds)}`;
        if (cell.dataset.level !== String(level)) cell.dataset.level = String(level);
        const column = columns.get(date);
        column?.setValue(ratio);
        if (cell.getAttribute("aria-label") !== label2) {
          if (column) column.title.textContent = label2;
          else cell.setAttribute("title", label2);
          cell.setAttribute("aria-label", label2);
        }
      }
    };
    const eventCell = (event) => event.target?.closest(".inktrace-heatmap-cell");
    if (annual) {
      return { scroll, updateActivity: paintCells, hideDetailTooltip: () => {
      }, resize: bars?.resize };
    }
    this.renderHeatmapLegend(section, rangeLabel);
    const detail = section.createDiv({ cls: "inktrace-heatmap-detail", attr: { "aria-live": "polite" } });
    let detailTooltip = null;
    let detailTooltipTimer = 0;
    const hideDetailTooltip = () => {
      window.clearTimeout(detailTooltipTimer);
      detailTooltip?.remove();
      detailTooltip = null;
    };
    const showDetailTooltip = (target) => {
      const paths = target.dataset.notePaths || target.dataset.notePath;
      if (!paths) return;
      const heading = target.dataset.metricSummary ?? (target instanceof HTMLButtonElement ? "\u5728\u65B0\u6807\u7B7E\u9875\u6253\u5F00" : "\u7B14\u8BB0\u8DEF\u5F84");
      window.clearTimeout(detailTooltipTimer);
      detailTooltipTimer = window.setTimeout(() => {
        hideDetailTooltip();
        if (!target.isConnected) return;
        const tooltip = detailTooltip = document.body.createDiv({
          cls: "inktrace-heatmap-tooltip",
          attr: { role: "tooltip" }
        });
        tooltip.createEl("strong", { text: heading, cls: "inktrace-heatmap-tooltip-heading" });
        tooltip.createEl("div", { text: paths, cls: "inktrace-heatmap-tooltip-paths" });
        const bounds = target.getBoundingClientRect();
        tooltip.style.left = `${Math.max(8, Math.min(window.innerWidth - tooltip.offsetWidth - 8, bounds.left))}px`;
        tooltip.style.top = `${Math.max(8, Math.min(window.innerHeight - tooltip.offsetHeight - 8, bounds.bottom + 6))}px`;
      }, 500);
    };
    detail.addEventListener("pointerover", (event) => {
      const target = event.target?.closest("[data-note-paths], [data-note-path]");
      if (target && !target.contains(event.relatedTarget)) showDetailTooltip(target);
    });
    detail.addEventListener("pointerout", (event) => {
      const target = event.target?.closest("[data-note-paths], [data-note-path]");
      if (target && !target.contains(event.relatedTarget)) hideDetailTooltip();
    });
    detail.addEventListener("focusin", (event) => {
      const target = event.target?.closest("[data-note-paths], [data-note-path]");
      if (target) showDetailTooltip(target);
    });
    detail.addEventListener("focusout", () => hideDetailTooltip());
    const metricNotes = (date, day, name) => {
      if (name === "created") return [...day.created];
      if (name === "edited") return [...day.edited];
      if (name === "active") return [.../* @__PURE__ */ new Set([...day.created, ...day.edited])];
      const start2 = Date.parse(`${date}T00:00:00+08:00`);
      const end2 = start2 + DAY_MS;
      return [...new Set(this.plugin.data.sessions.filter((session) => !this.plugin.isExcluded(session.filePath) && !this.plugin.isHeatmapPathExcluded(session.filePath)).filter((session) => Date.parse(session.start) < end2 && Date.parse(session.lastActivityAt || session.start) >= start2).map((session) => session.filePath))];
    };
    const showDay = (date) => {
      if (!date) return;
      hideDetailTooltip();
      const day = dayAt(date);
      const notes = metricNotes(date, day, metric.name);
      detail.empty();
      detail.createEl("strong", { cls: "inktrace-heatmap-day", text: date });
      const metrics = detail.createDiv({ cls: "inktrace-heatmap-day-metrics" });
      const activeCount = (/* @__PURE__ */ new Set([...day.created, ...day.edited])).size;
      const allMetrics = [
        { name: "active", label: "\u6D3B\u8DC3", value: `${activeCount} \u7BC7` },
        { name: "created", label: "\u65B0\u589E", value: `${day.created.size} \u7BC7` },
        { name: "edited", label: "\u7F16\u8F91", value: `${day.edited.size} \u7BC7` },
        { name: "sessions", label: "\u533A\u6BB5", value: String(day.sessions) },
        { name: "time", label: "\u5199\u4F5C", value: formatDuration(day.seconds) }
      ];
      const visibleMetrics = metric.name === "active" ? allMetrics : allMetrics.filter((entry) => entry.name === metric.name);
      for (const { name, label: label2, value } of visibleMetrics) {
        const item = metrics.createSpan({ cls: label2 === "\u5199\u4F5C" ? "inktrace-heatmap-duration" : "inktrace-heatmap-metric" });
        item.createSpan({ text: label2 });
        item.createEl("strong", { text: value });
        const paths = metricNotes(date, day, name);
        if (!paths.length) continue;
        item.tabIndex = 0;
        item.dataset.metricSummary = `${label2} ${value}`;
        item.dataset.notePaths = paths.join("\n");
      }
      if (!notes.length) return;
      const list = detail.createDiv({ cls: "inktrace-heatmap-note-list" });
      list.createSpan({ text: "\u7B14\u8BB0" });
      for (const path of notes) {
        if (!isMarkdownFile(this.plugin.app.vault.getAbstractFileByPath(path))) {
          const note = list.createSpan({ text: noteName(path) });
          note.dataset.notePath = path;
          continue;
        }
        const button = list.createEl("button", {
          cls: "inktrace-heatmap-note",
          text: noteName(path),
          attr: { type: "button" }
        });
        button.createSpan({ cls: "inktrace-visually-hidden", text: `\uFF0C\u5728\u65B0\u6807\u7B7E\u9875\u6253\u5F00 ${path}` });
        button.dataset.notePath = path;
        button.addEventListener("click", () => this.openFile(path, true));
      }
    };
    const updateActivity = (nextActivity) => {
      paintCells(nextActivity);
      showDay(this.heatmapSelectedDay);
    };
    grid.addEventListener("mouseover", (event) => {
      const cell = eventCell(event);
      if (cell && !cell.contains(event.relatedTarget)) showDay(cell.dataset.date);
    });
    grid.addEventListener("mouseleave", () => showDay(this.heatmapSelectedDay));
    grid.addEventListener("focusin", (event) => {
      const date = event.target?.dataset?.date;
      if (date) showDay(date);
    });
    const selectDay = (cell) => {
      const date = cell.dataset.date;
      if (!date) return;
      selectedCell?.setAttribute("aria-pressed", "false");
      if (selectedCell) selectedCell.tabIndex = -1;
      this.plugin.setSharedHeatmapState({ day: date });
      selectedCell = cells.get(date);
      selectedCell?.setAttribute("aria-pressed", "true");
      if (selectedCell) selectedCell.tabIndex = 0;
      showDay(this.heatmapSelectedDay);
    };
    grid.addEventListener("click", (event) => {
      const cell = eventCell(event);
      if (cell) selectDay(cell);
    });
    grid.addEventListener("keydown", (event) => {
      const movements = { ArrowLeft: -7, ArrowRight: 7, ArrowUp: -1, ArrowDown: 1 };
      const { key } = event;
      const movement = movements[key];
      const focusedCell = eventCell(event);
      const date = focusedCell?.dataset.date;
      if (!focusedCell || !date) return;
      if (bars && (key === "Enter" || key === " ")) {
        event.preventDefault();
        selectDay(focusedCell);
        return;
      }
      if (movement === void 0) return;
      event.preventDefault();
      const index = Math.max(0, Math.min(dates.length - 1, dates.indexOf(date) + movement));
      const cell = cells.get(dates[index]);
      if (cell) {
        selectDay(cell);
        cell.focus();
        if (bars) cell.scrollIntoView({ block: "nearest", inline: "nearest" });
      }
    });
    updateActivity(activity);
    const layout = { scroll, updateActivity, hideDetailTooltip, resize: this.plugin.settings.heatmapFitWidth ? bars?.resize : void 0 };
    this.restoreHeatmapScroll(layout, scrollPosition);
    return layout;
  }
  renderGantt(container, sessions, revision, rangeStart, range) {
    const singleDate = range === TIMELINE_TODAY;
    const days = singleDate ? 1 : range;
    const span = days * DAY_MS;
    const rangeEnd = rangeStart + span;
    const heading = container.createDiv({ cls: "inktrace-gantt-meta" });
    const firstDate = formatDateTime(rangeStart).slice(5, 10);
    const lastDate = formatDateTime(rangeEnd).slice(5, 10);
    heading.createSpan({ cls: "inktrace-gantt-date-range", text: singleDate ? firstDate : `${firstDate} \u81F3 ${lastDate}` });
    const legendLabel = heading.createSpan({
      cls: "inktrace-visually-hidden",
      text: "\u7B14\u8BB0\u989C\u8272\u56FE\u4F8B",
      attr: { id: `inktrace-gantt-legend-label-${++ganttLabelSequence}` }
    });
    const legend = container.createDiv({ cls: "inktrace-gantt-legend", attr: { role: "group", "aria-labelledby": legendLabel.id } });
    const label = heading.createSpan({
      cls: "inktrace-visually-hidden",
      text: "\u5199\u4F5C\u533A\u6BB5\u7518\u7279\u56FE",
      attr: { id: `inktrace-gantt-label-${++ganttLabelSequence}` }
    });
    const scroll = container.createDiv({
      cls: "inktrace-gantt-scroll",
      attr: { tabindex: "0", role: "region", "aria-labelledby": label.id }
    });
    const chart = scroll.createDiv({ cls: "inktrace-gantt" });
    const axis = chart.createDiv({ cls: "inktrace-gantt-axis" });
    const plot = chart.createDiv({ cls: "inktrace-gantt-plot" });
    const grid = plot.createDiv({ cls: "inktrace-gantt-grid" });
    scroll.style.position = "relative";
    const emptyViewport = scroll.createDiv({ cls: "inktrace-gantt-empty-viewport", text: "\u5F53\u524D\u89C6\u53E3\u6682\u65E0\u5199\u4F5C\u533A\u6BB5" });
    emptyViewport.hidden = true;
    const offset = BEIJING_OFFSET_MS;
    const markers = /* @__PURE__ */ new Map();
    const entries = [];
    const laneHeight = 54;
    plot.style.setProperty("--inktrace-gantt-lane-height", `${laneHeight}px`);
    const hideHover = () => this.hideGanttHover();
    const ordered = [...sessions].sort((a, b) => a.start - b.start);
    for (const { session, start, end, activeSeconds } of ordered) {
      const day = beijingDayStart(start);
      const firstMidnight = day + DAY_MS;
      const crossesMidnight = end > firstMidnight;
      const lastMidnight = Math.ceil((end + offset) / DAY_MS) * DAY_MS - offset;
      const endDayBoundary = Math.max(firstMidnight, lastMidnight);
      const left = (start - rangeStart) / span * 100;
      const width = (end - start) / span * 100;
      const dayRight = (endDayBoundary - rangeStart) / span * 100;
      const entry = plot.createDiv({ cls: "inktrace-gantt-entry" });
      entry.toggleClass("is-cross-day", crossesMidnight);
      const name = noteName(session.filePath);
      const startDate = formatDateTime(start);
      const endDate = formatDateTime(end);
      const endTime = end === firstMidnight ? "24:00" : endDate.slice(11, 16);
      const time = startDate.slice(0, 16) === endDate.slice(0, 16) ? startDate.slice(11, 16) : `${startDate.slice(11, 16)} \u2013 ${endTime}`;
      entries.push({ entry, left, width, dayRight, visualEnd: 0, minimumLabelWidth: 0, fullLabelWidth: 0, preferredLabelWidth: 0, name, time });
      this.setSessionColor(entry, session.filePath);
      entry.createSpan({ cls: "inktrace-gantt-duration", attr: { "aria-hidden": "true" } });
      const note = entry.createEl("button", { cls: "inktrace-gantt-note" });
      note.createSpan({ cls: "inktrace-gantt-note-name", text: name });
      note.createSpan({ cls: "inktrace-gantt-note-time", text: time });
      const showNote = () => {
        this.notePath = session.filePath;
        this.render();
      };
      note.addEventListener("click", showNote);
      const marker = entry.createEl("button", { cls: "inktrace-gantt-snapshot" });
      (0, import_obsidian3.setIcon)(marker, "history");
      marker.querySelector("svg")?.setAttribute("aria-hidden", "true");
      marker.createSpan({
        cls: "inktrace-visually-hidden",
        text: `\u67E5\u770B\u5199\u4F5C\u533A\u6BB5\u4E0E\u6587\u4EF6\u5FEB\u7167 \xB7 ${noteName(session.filePath)}`
      });
      let restoringMarkerFocus = false;
      marker.addEventListener("click", () => {
        restoringMarkerFocus = marker.ownerDocument.activeElement === marker;
        hideHover();
        this.plugin.openSnapshot(session, showNote);
      });
      const showHover = () => this.showGanttHover(entry, scroll, (tooltip) => {
        tooltip.createDiv({ cls: "inktrace-gantt-hover-note", text: noteName(session.filePath) });
        for (const [label2, value] of [
          ["\u5F00\u59CB", formatDateTime(start)],
          ["\u5199\u4F5C\u65F6\u957F", formatSessionDuration({ activeSeconds, editCount: session.editCount })],
          ["\u505C\u6B62", formatDateTime(end)]
        ]) {
          const cell = tooltip.createDiv();
          cell.createSpan({ cls: "inktrace-gantt-hover-label", text: label2 });
          cell.createSpan({ text: value });
        }
      }, 340);
      entry.addEventListener("mouseenter", showHover);
      entry.addEventListener("mouseleave", hideHover);
      entry.addEventListener("focusin", (event) => {
        const restored = restoringMarkerFocus && event.target === marker;
        restoringMarkerFocus = false;
        if (!restored && event.target.matches(":focus-visible")) showHover();
      });
      entry.addEventListener("focusout", (event) => {
        if (!entry.contains(event.relatedTarget)) hideHover();
      });
      const noteMarkers = markers.get(session.filePath) ?? [];
      noteMarkers.push({ session, button: entry });
      markers.set(session.filePath, noteMarkers);
    }
    if (entries.length) {
      const canvas = plot.ownerDocument.createElement("canvas");
      const context = canvas.getContext("2d");
      const nameStyle = getComputedStyle(entries[0].entry.querySelector(".inktrace-gantt-note-name"));
      const timeStyle = getComputedStyle(entries[0].entry.querySelector(".inktrace-gantt-note-time"));
      const measure = (value, style) => {
        if (!context) return 70;
        context.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
        return context.measureText(value).width;
      };
      for (const item of entries) {
        const timeWidth = Math.ceil(measure(item.time, timeStyle));
        const controlsWidth = 42;
        item.minimumLabelWidth = timeWidth + 28;
        item.fullLabelWidth = timeWidth + controlsWidth;
        item.preferredLabelWidth = Math.max(item.fullLabelWidth, Math.min(156, Math.ceil(measure(item.name, nameStyle) + controlsWidth)));
      }
    }
    this.renderGanttLegend(legend, plot, markers);
    const viewport = this.ganttViewports.get(range);
    const stored = viewport ?? this.plugin.settings.ganttZoom?.[range];
    const defaultDays = { 1: 0.25, 3: 0.375, 7: 0.5, 30: 1, 90: 3, 365: 7 }[days] || 1;
    const recentEnds = sessions.map(({ end }) => end).sort((a, b) => b - a);
    const recentSpread = recentEnds.length >= 3 ? (recentEnds[0] - recentEnds[2]) / DAY_MS / 0.7 : 0;
    const recentZoom = days / Math.min(days, Math.max(defaultDays, recentSpread));
    const latest = entries.reduce(
      (latest2, item) => !latest2 || item.left + item.width >= latest2.left + latest2.width ? item : latest2,
      void 0
    );
    const baseWidth = () => {
      const style = getComputedStyle(chart);
      return Math.max(120, scroll.clientWidth - parseFloat(style.marginLeft) - parseFloat(style.marginRight));
    };
    const clampZoom = (scale) => Math.max(1, Math.min(1024, scale));
    const defaultZoom = () => latest ? clampZoom(Math.max(recentZoom, 420 * days / baseWidth())) : 1;
    let automatic = viewport?.automatic ?? !stored;
    let zoom = automatic ? defaultZoom() : clampZoom(Number(stored?.scale) || defaultZoom());
    const plotOffset = () => plot.getBoundingClientRect().left - scroll.getBoundingClientRect().left + scroll.scrollLeft;
    const defaultPosition = () => {
      if (!latest) return scroll.scrollWidth;
      const end = (latest.left + latest.width) / 100 * plot.clientWidth;
      const rightPadding = Math.min(scroll.clientWidth - 20, Math.max(scroll.clientWidth / 4, latest.visualEnd - end + 12));
      return plotOffset() + end - scroll.clientWidth + rightPadding;
    };
    const revealLatestLane = () => {
      if (latest) scroll.scrollTop = Math.max(0, plot.offsetTop + latest.entry.offsetTop + latest.entry.offsetHeight + 8 - scroll.clientHeight);
    };
    let lastScrollLeft = 0;
    const setScrollLeft = (left) => {
      scroll.scrollLeft = left;
      lastScrollLeft = scroll.scrollLeft;
    };
    const ticks = /* @__PURE__ */ new Map();
    let tickDisplay = "";
    const renderTicks = () => {
      const width = plot.clientWidth;
      if (!width) return;
      const compact = scroll.clientWidth < 480;
      const minStep = span * (compact ? 72 : 105) / width / 1e3;
      const stepSeconds = [
        1,
        2,
        5,
        10,
        15,
        30,
        60,
        120,
        300,
        600,
        900,
        1800,
        3600,
        7200,
        14400,
        21600,
        43200,
        86400,
        172800,
        432e3,
        864e3,
        1296e3,
        2592e3,
        5184e3,
        10368e3
      ].find((seconds) => seconds >= minStep) || 10368e3;
      const step = stepSeconds * 1e3;
      const leftEdge = scroll.scrollLeft - plotOffset();
      const buffer = Math.max(200, scroll.clientWidth);
      const visibleStart = rangeStart + Math.max(0, leftEdge - buffer) / width * span;
      const lastTick = singleDate ? rangeEnd - 1 : rangeEnd;
      const visibleEnd = Math.min(lastTick, rangeStart + (leftEdge + scroll.clientWidth + buffer) / width * span);
      const first = Math.ceil((visibleStart + offset) / step) * step - offset;
      const last = Math.floor((visibleEnd + offset) / step) * step - offset;
      const display = `${compact}:${step}:${first}:${last}`;
      if (display !== tickDisplay) {
        tickDisplay = display;
        for (const [tick, elements] of ticks) {
          if (tick >= first && tick <= last && (tick + offset) % step === 0) continue;
          elements.label.remove();
          elements.line.remove();
          ticks.delete(tick);
        }
        for (let tick = first; tick <= last; tick += step) {
          const left = `${(tick - rangeStart) / span * 100}%`;
          const date = formatDateTime(tick);
          const text = compact && stepSeconds < 86400 ? date.slice(11, stepSeconds < 60 ? 19 : 16) : date.slice(5, stepSeconds < 60 ? 19 : stepSeconds < 86400 ? 16 : 10);
          const major = (tick + offset) % DAY_MS === 0;
          let elements = ticks.get(tick);
          if (!elements) {
            const label2 = axis.createSpan({ cls: major ? "is-major" : "", attr: { title: date } });
            label2.style.left = left;
            const line = grid.createDiv({ cls: `inktrace-gantt-gridline${major ? " is-major" : ""}` });
            line.style.left = left;
            elements = { label: label2, line, width: 0 };
            ticks.set(tick, elements);
          }
          const caption = major ? `${date.slice(5, 10)}${step < DAY_MS ? " \xB7 00:00" : ""}` : text;
          if (elements.label.textContent !== caption) {
            elements.label.textContent = caption;
            elements.width = elements.label.offsetWidth;
          }
        }
      }
      const dayWidth = DAY_MS / span * width;
      const firstMidnight = Math.ceil((rangeStart + offset) / DAY_MS) * DAY_MS - offset;
      grid.toggleClass("has-daily-lines", step > DAY_MS && dayWidth >= 8);
      grid.style.setProperty("--inktrace-gantt-day-width", `${dayWidth}px`);
      grid.style.backgroundPositionX = `${(firstMidnight - rangeStart) / span * width}px`;
      for (const [tick, elements] of ticks) {
        const center = (tick - rangeStart) / span * width - leftEdge;
        const visible = center - elements.width / 2 >= 2 && center + elements.width / 2 <= scroll.clientWidth - 2;
        elements.label.style.visibility = visible ? "visible" : "hidden";
      }
    };
    const layout = () => {
      chart.style.width = `${Math.floor(baseWidth() * zoom)}px`;
      layoutLanes();
    };
    const layoutLanes = () => {
      const laneEnds = [];
      const plotWidth = plot.clientWidth;
      let labelOverflow = 0;
      for (const item of entries) {
        const { entry, left, width, dayRight, minimumLabelWidth, fullLabelWidth, preferredLabelWidth } = item;
        const start = left / 100 * plotWidth;
        const available = Math.max(0, dayRight / 100 * plotWidth - start);
        const remainingPlotWidth = Math.max(0, plotWidth - start);
        const durationWidth = Math.min(width / 100 * plotWidth, remainingPlotWidth);
        const labelSpace = zoom > 1 ? available : Math.min(available, remainingPlotWidth);
        const showLabel = labelSpace >= minimumLabelWidth && (zoom > 1 || durationWidth >= minimumLabelWidth);
        const cardWidth = showLabel ? Math.min(labelSpace, Math.max(durationWidth, preferredLabelWidth)) : Math.min(available, remainingPlotWidth, Math.max(5, durationWidth));
        item.visualEnd = start + cardWidth;
        labelOverflow = Math.max(labelOverflow, item.visualEnd - plotWidth);
        entry.style.left = `${start}px`;
        entry.style.width = `${cardWidth}px`;
        const showStartMarker = durationWidth < 1;
        const strokeWidth = showStartMarker ? Math.min(1, cardWidth) : durationWidth;
        entry.style.setProperty("--inktrace-gantt-duration-width", `${strokeWidth}px`);
        entry.toggleClass("has-start-marker", showStartMarker);
        entry.toggleClass("is-compact", !showLabel);
        entry.toggleClass("is-condensed", showLabel && cardWidth < fullLabelWidth);
        let lane = laneEnds.findIndex((right) => right <= start);
        if (lane < 0) lane = laneEnds.length;
        laneEnds[lane] = item.visualEnd + 5;
        entry.style.top = `${lane * laneHeight + 5}px`;
      }
      chart.style.setProperty("--inktrace-gantt-label-overflow", `${Math.ceil(labelOverflow)}px`);
      plot.style.height = `${Math.max(4, laneEnds.length) * laneHeight + 4}px`;
    };
    const updateViewportEmpty = () => {
      const plotWidth = plot.clientWidth;
      if (!plotWidth || !scroll.clientWidth) return;
      const leftEdge = scroll.scrollLeft - plotOffset();
      const rightEdge = leftEdge + scroll.clientWidth;
      const visible = entries.some(({ left, visualEnd }) => {
        const start = left / 100 * plotWidth;
        return visualEnd >= leftEdge && start <= rightEdge;
      });
      emptyViewport.hidden = visible || !entries.length;
      if (!emptyViewport.hidden) {
        emptyViewport.style.left = `${scroll.scrollLeft + scroll.clientWidth / 2}px`;
        emptyViewport.style.top = `${scroll.scrollTop + scroll.clientHeight / 2}px`;
      }
    };
    if (!entries.length) plot.createDiv({ cls: "inktrace-live-empty", text: "\u8BE5\u65F6\u6BB5\u6CA1\u6709\u6B63\u6587\u7F16\u8F91\u8BB0\u5F55\u3002" });
    const controls = heading.createDiv({ cls: "inktrace-gantt-controls" });
    const zoomLabel = controls.createSpan({ cls: "inktrace-zoom-label", attr: { title: "\u5728\u56FE\u4E0A\u6309 Ctrl + \u6EDA\u8F6E\u7F29\u653E" } });
    const updateZoomLabel = () => {
      zoomLabel.textContent = `${Number(zoom.toFixed(2))}\xD7`;
    };
    layout();
    updateViewportEmpty();
    updateZoomLabel();
    const place = () => {
      const center = stored?.center;
      setScrollLeft(automatic ? defaultPosition() : zoom === 1 || center === void 0 || !Number.isFinite(center) ? scroll.scrollWidth : plotOffset() + center * plot.clientWidth - scroll.clientWidth / 2);
      if (viewport) scroll.scrollTop = viewport.top;
      else if (automatic) revealLatestLane();
    };
    place();
    this.readGanttViewport = () => plot.clientWidth && scroll.clientWidth ? {
      scale: zoom,
      center: Math.max(0, Math.min(1, (scroll.scrollLeft + scroll.clientWidth / 2 - plotOffset()) / plot.clientWidth)),
      top: scroll.scrollTop,
      automatic
    } : void 0;
    let previousWidth = scroll.clientWidth;
    let previousMax = scroll.scrollWidth - previousWidth;
    const frameWindow = scroll.ownerDocument.defaultView ?? window;
    let animationFrame = 0;
    let scrollFrame = 0;
    let savePositionTimer = 0;
    let targetZoom = zoom;
    const persistPosition = () => {
      if (!plot.clientWidth) return;
      if (automatic) {
        if (!this.plugin.settings.ganttZoom?.[range]) return;
        const zooms = { ...this.plugin.settings.ganttZoom };
        delete zooms[range];
        this.plugin.settings.ganttZoom = zooms;
        this.plugin.scheduleSave();
        return;
      }
      const center = Math.max(0, Math.min(1, (scroll.scrollLeft + scroll.clientWidth / 2 - plotOffset()) / plot.clientWidth));
      this.plugin.settings.ganttZoom = { ...this.plugin.settings.ganttZoom, [range]: { scale: zoom, center } };
      this.plugin.scheduleSave();
    };
    const queuePositionSave = () => {
      frameWindow.clearTimeout(savePositionTimer);
      savePositionTimer = frameWindow.setTimeout(() => {
        savePositionTimer = 0;
        persistPosition();
      }, 200);
    };
    const cancelZoom = () => {
      if (!animationFrame) return;
      frameWindow.cancelAnimationFrame(animationFrame);
      animationFrame = 0;
      targetZoom = zoom;
      chart.removeClass("is-zooming");
    };
    this.ganttCleanup = () => {
      const moving = animationFrame || savePositionTimer;
      cancelZoom();
      frameWindow.cancelAnimationFrame(scrollFrame);
      frameWindow.clearTimeout(savePositionTimer);
      if (moving) persistPosition();
    };
    renderTicks();
    scroll.addEventListener("scroll", () => {
      hideHover();
      if (!animationFrame && !scrollFrame) {
        scrollFrame = frameWindow.requestAnimationFrame(() => {
          scrollFrame = 0;
          renderTicks();
          updateViewportEmpty();
        });
      }
      if (!animationFrame && scroll.clientWidth === previousWidth && scroll.scrollLeft !== lastScrollLeft) {
        lastScrollLeft = scroll.scrollLeft;
        automatic = false;
        queuePositionSave();
      }
    }, { passive: true });
    this.ganttResize = new ResizeObserver(() => {
      const width = scroll.clientWidth;
      if (!width || width === previousWidth) return;
      cancelZoom();
      hideHover();
      const atEnd = scroll.scrollLeft >= previousMax - 2;
      const center = (scroll.scrollLeft + previousWidth / 2 - plotOffset()) / plot.clientWidth;
      if (automatic) targetZoom = zoom = defaultZoom();
      layout();
      if (automatic) {
        setScrollLeft(defaultPosition());
        revealLatestLane();
      } else if (!previousWidth) place();
      else if (atEnd) setScrollLeft(scroll.scrollWidth);
      else if (Number.isFinite(center)) setScrollLeft(plotOffset() + center * plot.clientWidth - width / 2);
      previousWidth = width;
      previousMax = scroll.scrollWidth - previousWidth;
      renderTicks();
      updateViewportEmpty();
      updateZoomLabel();
    });
    this.ganttResize.observe(scroll);
    const setZoom = (nextZoom, pointer, mode = "manual") => {
      if (!plot.clientWidth) return;
      frameWindow.cancelAnimationFrame(animationFrame);
      frameWindow.clearTimeout(savePositionTimer);
      savePositionTimer = 0;
      hideHover();
      automatic = mode === "default";
      targetZoom = clampZoom(nextZoom);
      const startZoom = zoom;
      const anchor = Math.max(0, Math.min(1, (scroll.scrollLeft + pointer - plotOffset()) / plot.clientWidth));
      const duration = frameWindow.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 220;
      const started = frameWindow.performance.now();
      chart.addClass("is-zooming");
      const animate = (now) => {
        const progress = duration ? Math.min(1, (now - started) / duration) : 1;
        const eased = 1 - Math.pow(1 - progress, 3);
        zoom = startZoom * Math.pow(targetZoom / startZoom, eased);
        layout();
        const anchored = plotOffset() + anchor * plot.clientWidth - pointer;
        const destination = mode === "default" ? defaultPosition() : mode === "fit" ? scroll.scrollWidth - scroll.clientWidth : anchored;
        setScrollLeft(anchored + (destination - anchored) * eased);
        previousMax = scroll.scrollWidth - scroll.clientWidth;
        renderTicks();
        updateViewportEmpty();
        updateZoomLabel();
        if (progress < 1) {
          animationFrame = frameWindow.requestAnimationFrame(animate);
          return;
        }
        animationFrame = 0;
        chart.removeClass("is-zooming");
        if (automatic) revealLatestLane();
        persistPosition();
      };
      animationFrame = frameWindow.requestAnimationFrame(animate);
    };
    for (const [text, title, factor] of [["\u2212", "\u7F29\u5C0F", 0.5], ["+", "\u653E\u5927", 2]]) {
      const button = controls.createEl("button", { text, attr: { "aria-label": title, title } });
      button.addEventListener("click", () => setZoom(targetZoom * factor, scroll.clientWidth / 2));
    }
    controls.createEl("button", { text: "\u9002\u5E94\u8303\u56F4" }).addEventListener("click", () => setZoom(1, scroll.clientWidth / 2, "fit"));
    controls.createEl("button", { text: "\u9ED8\u8BA4\u89C6\u56FE" }).addEventListener("click", () => setZoom(defaultZoom(), scroll.clientWidth / 2, "default"));
    scroll.addEventListener("wheel", (event) => {
      if (!event.ctrlKey || !event.deltaY) {
        cancelZoom();
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      const delta = event.deltaMode === 1 ? event.deltaY * 16 : event.deltaMode === 2 ? event.deltaY * 100 : event.deltaY;
      const nextZoom = Math.max(1, Math.min(1024, targetZoom * Math.exp(-Math.max(-120, Math.min(120, delta)) / 240)));
      if (nextZoom === targetZoom || !plot.clientWidth) return;
      const pointer = event.clientX - scroll.getBoundingClientRect().left;
      setZoom(nextZoom, pointer);
    }, { passive: false });
    scroll.addEventListener("pointerdown", cancelZoom, { passive: true });
    void this.updateSnapshotMarkers(markers, revision);
  }
  buildSessionColors() {
    const colors = /* @__PURE__ */ new Map();
    const available = /* @__PURE__ */ new Set([0, 1, 2, 3, 4, 5]);
    for (const path of new Set(this.plugin.data.sessions.map((session) => session.filePath))) {
      if (available.size) {
        let index = 0;
        for (const character of path) index = (index * 31 + (character.codePointAt(0) ?? 0)) % 6;
        while (!available.has(index)) index = (index + 1) % 6;
        available.delete(index);
        colors.set(path, `var(--inktrace-color-${index})`);
      } else {
        const hue = ((colors.size - 6) * 137.508 + 17) % 360;
        colors.set(path, `hsl(${hue.toFixed(3)} 67% var(--inktrace-generated-lightness))`);
      }
    }
    return colors;
  }
  setSessionColor(element, path) {
    element.style.setProperty("--inktrace-session-color", this.sessionColors.get(path) || "var(--interactive-accent)");
  }
  hideGanttHover() {
    this.ganttHover?.remove();
    this.ganttHover = null;
  }
  showGanttHover(anchor, boundary, render, width) {
    if (this.plugin.snapshotModal) return;
    this.hideGanttHover();
    const document2 = anchor.ownerDocument;
    const tooltip = this.ganttHover = document2.body.createDiv({
      cls: "inktrace-gantt-hover",
      attr: { role: "tooltip", "data-inktrace-theme": this.plugin.settings.timelineTheme }
    });
    const bounds = boundary.getBoundingClientRect();
    const target = anchor.getBoundingClientRect();
    const left = Math.max(8, bounds.left);
    const right = Math.min(document2.documentElement.clientWidth - 8, bounds.right);
    const available = Math.max(0, right - left);
    tooltip.style.maxWidth = `${available}px`;
    if (width) {
      tooltip.style.width = `${width}px`;
      tooltip.toggleClass("is-compact", available < 310);
    }
    render(tooltip);
    const anchorCenter = (Math.max(left, target.left) + Math.min(right, target.right)) / 2;
    tooltip.style.left = `${Math.max(left, Math.min(right - tooltip.offsetWidth, anchorCenter - tooltip.offsetWidth / 2))}px`;
    const above = target.top - tooltip.offsetHeight - 8;
    const below = Math.min(target.bottom + 8, document2.documentElement.clientHeight - tooltip.offsetHeight - 8);
    tooltip.style.top = `${above >= 8 ? above : Math.max(8, below)}px`;
  }
  renderGanttLegend(legend, plot, markers) {
    if (!markers.size) {
      legend.remove();
      return;
    }
    const paths = [...markers.keys()];
    const nameCounts = /* @__PURE__ */ new Map();
    for (const path of paths) nameCounts.set(noteName(path), (nameCounts.get(noteName(path)) || 0) + 1);
    const highlight = (path) => {
      plot.toggleClass("has-legend-highlight", path !== null);
      for (const [filePath, entries] of markers) {
        for (const { button } of entries) button.toggleClass("is-legend-highlighted", filePath === path);
      }
    };
    const list = legend.createDiv({ cls: "inktrace-gantt-legend-list" });
    for (const path of paths) {
      const name = noteName(path);
      const item = list.createEl("button", { cls: "inktrace-gantt-legend-item" });
      this.setSessionColor(item, path);
      item.createSpan({ cls: "inktrace-gantt-legend-swatch", attr: { "aria-hidden": "true" } });
      item.createSpan({
        cls: "inktrace-gantt-legend-name",
        text: (nameCounts.get(name) ?? 0) > 1 ? path.replace(/\.md$/i, "") : name,
        attr: { "aria-hidden": "true" }
      });
      item.createSpan({ cls: "inktrace-visually-hidden", text: `\u67E5\u770B\u7B14\u8BB0\u5199\u4F5C\u533A\u6BB5 \xB7 ${path}` });
      const show = () => {
        highlight(path);
        this.showGanttHover(item, legend, (tooltip) => {
          tooltip.classList.add("inktrace-gantt-legend-hover");
          tooltip.createDiv({ cls: "inktrace-gantt-hover-note", text: path });
          tooltip.createDiv({ cls: "inktrace-gantt-hover-label", text: "\u70B9\u51FB\u67E5\u770B\u5199\u4F5C\u533A\u6BB5" });
        });
      };
      const hide = () => {
        highlight(null);
        this.hideGanttHover();
      };
      item.addEventListener("mouseenter", show);
      item.addEventListener("mouseleave", hide);
      item.addEventListener("focus", show);
      item.addEventListener("blur", hide);
      item.addEventListener("click", () => {
        this.notePath = path;
        this.render();
      });
    }
    legend.createDiv({ cls: "inktrace-gantt-legend-hint", text: "\u6DE1\u8272 \u65E0\u5FEB\u7167 \xB7 \u9C9C\u8272 \u6709\u5FEB\u7167" });
  }
  renderChronology(container, sessions, revision) {
    const timeline = container.createDiv({ cls: "inktrace-chronology" });
    const summary = timeline.createDiv({ cls: "inktrace-detail-summary" });
    const totals = [
      [formatDuration(sessions.reduce((total, session) => total + session.activeSeconds, 0)), "\u7D2F\u8BA1\u5199\u4F5C"],
      [String(sessions.length), "\u533A\u6BB5"],
      [String(new Set(sessions.map((session) => formatDateTime(session.start).slice(0, 10))).size), "\u6D3B\u8DC3\u65E5\u671F"],
      [String(sessions.filter((session) => session.activeSeconds === 0 && session.editCount === 1).length), "\u77AC\u65F6\u7F16\u8F91"]
    ];
    for (const [value, label] of totals) {
      const item = summary.createSpan();
      item.createEl("strong", { text: value });
      item.createSpan({ text: label });
    }
    const heading = timeline.createDiv({ cls: "inktrace-chronology-heading" });
    heading.createEl("h3", { text: "\u5168\u90E8\u5199\u4F5C\u533A\u6BB5" });
    heading.createSpan({ text: "\u5317\u4EAC\u65F6\u95F4 \xB7 \u6700\u65B0\u5728\u4E0A" });
    const maximum = sessions.reduce((max, session) => Math.max(max, session.activeSeconds), 0);
    const markers = /* @__PURE__ */ new Map();
    const groups = /* @__PURE__ */ new Map();
    const ordered = [...sessions].sort((a, b) => Date.parse(b.start) - Date.parse(a.start));
    for (const session of ordered) {
      const day = formatDateTime(session.start).slice(0, 10);
      const daySessions = groups.get(day) ?? [];
      daySessions.push(session);
      groups.set(day, daySessions);
    }
    if (!groups.size) timeline.createDiv({ cls: "inktrace-live-empty", text: "\u8FD9\u7BC7\u7B14\u8BB0\u6682\u65E0\u5199\u4F5C\u533A\u6BB5\u3002" });
    for (const [day, daySessions] of groups) {
      const group = timeline.createEl("section", { cls: "inktrace-day" });
      const dayHeading = group.createDiv({ cls: "inktrace-detail-day-heading" });
      const dateLabel = dayHeading.createEl("h4", { text: day });
      dateLabel.createSpan({ cls: "inktrace-detail-weekday", text: (0, import_obsidian3.moment)(daySessions[0].start).utcOffset(480).locale("zh-cn").format("dddd") });
      const dayTotal = dayHeading.createDiv({ cls: "inktrace-detail-day-total", text: `${daySessions.length} \u6BB5` });
      dayTotal.createEl("strong", { text: formatDuration(daySessions.reduce((total, session) => total + session.activeSeconds, 0)) });
      const labels = group.createDiv({ cls: "inktrace-duration-columns inktrace-duration-columns-heading" });
      for (const label of ["\u5F00\u59CB", "\u7ED3\u675F", "\u65F6\u957F\u6BD4\u4F8B", "\u6709\u6548\u65F6\u957F", ""]) labels.createSpan({ text: label });
      for (const session of daySessions) {
        const start = formatDateTime(session.start);
        const end = formatDateTime(session.lastActivityAt || session.start);
        const instant = session.activeSeconds === 0 && session.editCount === 1;
        const ratio = maximum ? Math.min(1, Math.max(0, session.activeSeconds / maximum)) : 0;
        const button = group.createEl("button", {
          cls: "inktrace-duration-columns inktrace-duration-row",
          attr: { "aria-label": `${start} \u81F3 ${end} \xB7 ${formatSessionDuration(session)} \xB7 \u67E5\u770B\u5199\u4F5C\u533A\u6BB5\u4E0E\u6587\u4EF6\u5FEB\u7167` }
        });
        this.setSessionColor(button, session.filePath);
        button.style.setProperty("--inktrace-duration-strength", `${24 + ratio * 76}%`);
        button.createEl("time", { text: start.slice(11), attr: { datetime: session.start } });
        const endTime = button.createEl("time", { cls: "inktrace-duration-end", attr: { datetime: session.lastActivityAt || session.start } });
        if (instant) endTime.textContent = "\u2014";
        else {
          if (start.slice(0, 10) !== end.slice(0, 10)) endTime.createSpan({ cls: "inktrace-duration-end-date", text: end.slice(5, 10) });
          endTime.createSpan({ text: end.slice(11) });
        }
        const track = button.createSpan({ cls: "inktrace-duration-track" });
        if (!session.activeSeconds) track.createSpan({ cls: "inktrace-duration-dot" });
        else track.createSpan({ cls: "inktrace-duration-fill" }).style.width = `${ratio * 100}%`;
        const duration = button.createSpan({ cls: "inktrace-duration-value", text: formatSessionDuration(session) });
        duration.toggleClass("is-instant", instant);
        (0, import_obsidian3.setIcon)(button.createSpan({ cls: "inktrace-duration-history", attr: { "aria-hidden": "true" } }), "history");
        button.addEventListener("click", () => this.plugin.openSnapshot(session));
        const noteMarkers = markers.get(session.filePath) ?? [];
        noteMarkers.push({ session, button });
        markers.set(session.filePath, noteMarkers);
      }
    }
    if (groups.size) timeline.createDiv({ cls: "inktrace-detail-caption", text: "\u65F6\u957F\u6761\u4EE5\u672C\u7BC7\u6700\u957F\u533A\u6BB5\u4E3A\u57FA\u51C6\uFF0C\u989C\u8272\u968F\u65F6\u957F\u52A0\u6DF1\u3002\u7070\u8272\u5386\u53F2\u56FE\u6807\u8868\u793A\u6682\u65E0\u5FEB\u7167\u3002" });
    void this.updateSnapshotMarkers(markers, revision);
  }
  async updateSnapshotMarkers(markers, revision) {
    for (const [path, entries] of markers) {
      if (this.revision !== revision || !this.plugin.timelineViews.has(this)) return;
      const snapshots = await this.plugin.getSnapshotTimes(path);
      if (this.revision !== revision || !this.plugin.timelineViews.has(this)) return;
      for (const { session, button } of entries) {
        const hasSnapshot = snapshots && this.plugin.matchSnapshots(session, snapshots).length > 0;
        button.toggleClass("has-snapshot", !!hasSnapshot);
        if (button.matches("button")) {
          button.title = hasSnapshot ? "\u67E5\u770B\u5199\u4F5C\u533A\u6BB5\u4E0E\u6587\u4EF6\u5FEB\u7167" : "\u67E5\u770B\u5199\u4F5C\u533A\u6BB5 \xB7 \u6682\u65E0\u53EF\u5339\u914D\u7684\u5FEB\u7167";
        }
      }
    }
  }
  addStat(parent, label, value) {
    const card = parent.createDiv({ cls: "inktrace-stat-card" });
    card.createDiv({ cls: "inktrace-stat-label", text: label });
    card.createDiv({ cls: "inktrace-stat-value", text: value });
  }
  renderLivePanel(container) {
    if (!this.plugin.settings.showIdleProgress || !this.plugin.openSessions.size) return;
    const panel = container.createDiv({ cls: "inktrace-live-panel" });
    panel.createDiv({ cls: "inktrace-section-title", text: "\u5F53\u524D\u5199\u4F5C\u533A\u6BB5" });
    for (const session of this.plugin.openSessions.values()) {
      const fileRow = panel.createDiv({ cls: "inktrace-live-row" });
      const title = fileRow.createDiv({ cls: "inktrace-live-title" });
      title.createSpan({ text: noteName(session.filePath) });
      const state = title.createSpan({ cls: "inktrace-live-state" });
      title.createEl("button", { cls: "inktrace-live-finish", text: "\u7ED3\u675F\u672C\u6B21\u5199\u4F5C" }).addEventListener("click", () => void this.plugin.finishWriting(session.filePath));
      const track = fileRow.createDiv({ cls: "inktrace-progress-track" });
      const fill = track.createDiv({ cls: "inktrace-progress-fill" });
      this.liveRows.push({ session, state, fill });
      fileRow.createDiv({
        cls: "inktrace-live-meta",
        text: `\u6700\u8FD1\u7F16\u8F91 ${formatDateTime(session.lastActivityAt)} \xB7 \u5DF2\u8BB0\u5F55 ${formatDuration(session.activeSeconds)}`
      });
    }
    this.updateCountdowns();
  }
  updateCountdowns() {
    for (const { session, state, fill } of this.liveRows) {
      const timeout = this.plugin.getIdleTimeoutMs(session);
      const remaining = this.plugin.getRemainingTime(session);
      state.textContent = `\u8DDD\u79BB\u6682\u505C ${formatCountdown(remaining)}`;
      fill.style.width = `${(1 - remaining / timeout) * 100}%`;
    }
  }
  renderPendingNotes(container) {
    const pending = this.plugin.getPendingNotes();
    if (!pending.length) return;
    const section = container.createDiv({ cls: "inktrace-pending-panel" });
    const heading = section.createDiv({ cls: "inktrace-section-heading" });
    heading.createDiv({ cls: "inktrace-section-title", text: "\u5F85\u6807\u8BB0\u5B8C\u6210\u7684\u7B14\u8BB0" });
    heading.createDiv({ cls: "inktrace-section-count", text: `${pending.length} \u7BC7` });
    for (const item of pending) {
      const row = section.createDiv({ cls: "inktrace-pending-row" });
      const info = row.createDiv({ cls: "inktrace-pending-info" });
      const link = info.createEl("a", { text: item.file.basename });
      link.addEventListener("click", (event) => {
        event.preventDefault();
        this.openFile(item.file.path);
      });
      info.createDiv({
        cls: "inktrace-pending-meta",
        text: `\u6700\u8FD1\u5199\u4F5C ${formatDateTime(item.lastActivityAt)} \xB7 \u7D2F\u8BA1 ${formatDuration(item.totalSeconds)}`
      });
      const actions = row.createDiv({ cls: "inktrace-pending-actions" });
      const openButton = actions.createEl("button", { text: "\u6253\u5F00" });
      openButton.addEventListener("click", () => this.openFile(item.file.path));
      const completeButton = actions.createEl("button", { text: "\u6807\u8BB0\u5B8C\u6210" });
      if (this.plugin.completionWrites.has(item.file)) {
        completeButton.disabled = true;
        completeButton.textContent = "\u6807\u8BB0\u4E2D\u2026";
      }
      completeButton.addEventListener("click", async () => {
        completeButton.disabled = true;
        completeButton.textContent = "\u6807\u8BB0\u4E2D\u2026";
        await this.plugin.markComplete(item.file);
      });
    }
  }
};
var InkTraceSettingTab = class extends import_obsidian3.PluginSettingTab {
  constructor(app, plugin) {
    super(app, plugin);
    this.plugin = plugin;
  }
  display() {
    const { containerEl } = this;
    containerEl.empty();
    containerEl.addClass("inktrace-settings");
    containerEl.createEl("h2", { text: "InkTrace \u8BBE\u7F6E" });
    const tracking = containerEl.createEl("section", { cls: "inktrace-settings-group" });
    tracking.createEl("h3", { text: "\u5199\u4F5C\u8FFD\u8E2A" });
    this.renderTrackingSettings(tracking.createDiv({ cls: "inktrace-settings-card" }));
    const display = containerEl.createEl("section", { cls: "inktrace-settings-group" });
    display.createEl("h3", { text: "\u65F6\u95F4\u7EBF\u4E0E\u663E\u793A" });
    this.renderDisplaySettings(display.createDiv({ cls: "inktrace-settings-card" }));
    const exclusions = containerEl.createEl("section", { cls: "inktrace-settings-group" });
    exclusions.createEl("h3", { text: "\u6392\u9664\u8DEF\u5F84" });
    this.renderExclusionSettings(exclusions);
    const properties = containerEl.createEl("details", { cls: "inktrace-settings-group inktrace-property-panel" });
    const summary = properties.createEl("summary");
    const summaryCopy = summary.createSpan({ cls: "inktrace-settings-summary-copy" });
    summaryCopy.createSpan({ cls: "inktrace-settings-summary-title", text: "\u7B14\u8BB0\u5C5E\u6027" });
    summaryCopy.createSpan({ cls: "setting-item-description", text: "\u65E5\u671F\u683C\u5F0F\u3001\u6807\u7B7E\u8FC1\u79FB\u3001YAML \u5C5E\u6027\u4E0E\u6392\u5E8F" });
    this.renderPropertySettings(properties.createDiv({ cls: "inktrace-property-settings inktrace-settings-card" }));
  }
  renderTrackingSettings(containerEl) {
    new import_obsidian3.Setting(containerEl).setName("\u542F\u7528\u5199\u4F5C\u8FFD\u8E2A").setDesc("\u76D1\u542C Markdown \u7B14\u8BB0\u7684\u5B9E\u9645\u7F16\u8F91\u4E8B\u4EF6\u3002").addToggle((toggle) => toggle.setValue(this.plugin.settings.trackingEnabled).onChange(async (value) => {
      this.plugin.settings.trackingEnabled = value;
      if (!value) {
        for (const [path, session] of this.plugin.openSessions) {
          this.plugin.finalizeSession(path, new Date(session.lastActivityAt));
        }
      }
      this.plugin.refreshViews();
      await this.plugin.saveSettings();
    }));
    new import_obsidian3.Setting(containerEl).setName("\u7A7A\u95F2\u9608\u503C\uFF08\u5206\u949F\uFF09").setDesc("\u6309 Enter \u6216\u79BB\u5F00\u8F93\u5165\u6846\u65F6\u4FDD\u5B58\u3002\u65B0\u9608\u503C\u4ECE\u4E0B\u4E00\u4E2A\u5199\u4F5C\u533A\u6BB5\u5F00\u59CB\u751F\u6548\u3002").addText((text) => {
      const input = text.inputEl;
      input.addClass("inktrace-setting-minutes");
      input.inputMode = "numeric";
      text.setPlaceholder("5").setValue(String(this.plugin.settings.idleTimeoutMinutes));
      input.addEventListener("blur", async () => {
        const minutes = Math.max(1, Math.min(120, Number(input.value) || 5));
        text.setValue(String(minutes));
        if (minutes === this.plugin.settings.idleTimeoutMinutes) return;
        this.plugin.settings.idleTimeoutMinutes = minutes;
        await this.plugin.saveSettings();
      });
      input.addEventListener("keydown", (event) => {
        if (event.key !== "Enter" || event.isComposing) return;
        event.preventDefault();
        input.blur();
      });
    });
  }
  renderDisplaySettings(containerEl) {
    new import_obsidian3.Setting(containerEl).setName("\u663E\u793A\u7A7A\u95F2\u6682\u505C\u8FDB\u5EA6").setDesc("\u5728 InkTrace \u65F6\u95F4\u7EBF\u9876\u90E8\u663E\u793A\u5F53\u524D\u5199\u4F5C\u533A\u6BB5\u8DDD\u79BB\u81EA\u52A8\u6682\u505C\u7684\u5269\u4F59\u65F6\u95F4\u3002").addToggle((toggle) => toggle.setValue(this.plugin.settings.showIdleProgress).onChange(async (value) => {
      this.plugin.settings.showIdleProgress = value;
      await this.plugin.saveSettings();
      this.plugin.refreshViews();
    }));
    new import_obsidian3.Setting(containerEl).setName("\u72B6\u6001\u680F\u5199\u4F5C\u5012\u8BA1\u65F6").setDesc("\u5728\u684C\u9762\u7AEF\u53F3\u4E0B\u89D2\u663E\u793A\u5F53\u524D\u7B14\u8BB0\u8DDD\u79BB\u81EA\u52A8\u6682\u505C\u7684\u65F6\u95F4\u3002").addToggle((toggle) => toggle.setValue(this.plugin.settings.showStatusCountdown).onChange(async (value) => {
      this.plugin.settings.showStatusCountdown = value;
      this.plugin.updateStatusCountdown();
      await this.plugin.saveSettings();
    }));
    new import_obsidian3.Setting(containerEl).setName("\u72B6\u6001\u680F\u5012\u8BA1\u65F6\u6837\u5F0F").addDropdown((dropdown) => dropdown.addOption("progress", "\u8FF7\u4F60\u8FDB\u5EA6\u6761\u4E0E\u5012\u8BA1\u65F6").addOption("text", "\u6587\u5B57\u4E0E\u5012\u8BA1\u65F6").setValue(this.plugin.settings.statusCountdownStyle).onChange(async (value) => {
      this.plugin.settings.statusCountdownStyle = value;
      this.plugin.updateStatusCountdown();
      await this.plugin.saveSettings();
    }));
    new import_obsidian3.Setting(containerEl).setName("\u65F6\u95F4\u7EBF\u6253\u5F00\u4F4D\u7F6E").addDropdown((dropdown) => dropdown.addOption("sidebar", "\u53F3\u4FA7\u8FB9\u680F").addOption("modal", "\u4E2D\u592E\u5F39\u7A97").setValue(this.plugin.settings.timelinePlacement).onChange(async (value) => {
      this.plugin.settings.timelinePlacement = value;
      await this.plugin.saveSettings();
    }));
    new import_obsidian3.Setting(containerEl).setName("\u70ED\u529B\u56FE\u968F\u65E5\u671F\u8303\u56F4\u7F29\u653E").setDesc("\u8BA9\u5E73\u9762\u70ED\u529B\u56FE\u548C\u7ACB\u4F53\u67F1\u72B6\u56FE\u968F\u6240\u9009\u65E5\u671F\u8303\u56F4\u94FA\u5F00\u3002\u5173\u95ED\u540E\u6309\u5E38\u89C4\u5C3A\u5BF8\u663E\u793A\uFF0C\u7A84\u680F\u53EF\u6A2A\u5411\u6EDA\u52A8\u3002").addToggle((toggle) => toggle.setValue(this.plugin.settings.heatmapFitWidth).onChange(async (value) => {
      this.plugin.settings.heatmapFitWidth = value;
      this.plugin.refreshOverviewViews();
      await this.plugin.saveSettings();
    }));
    for (const { key, label, property } of HEATMAP_TRANSPARENCY) {
      const settings = this.plugin.settings;
      const row = new import_obsidian3.Setting(containerEl).setClass("inktrace-transparency-setting").setName(label).setDesc("0% \u4E3A\u4E0D\u900F\u660E\uFF0C100% \u4E3A\u67F1\u9762\u5B8C\u5168\u900F\u660E\u3002\u67F1\u4F53\u8F6E\u5ED3\u4ECD\u7136\u53EF\u89C1\u3002");
      row.addSlider((slider) => {
        slider.setLimits(0, 100, 1).setValue(settings[key]);
        const input = slider.sliderEl;
        input.setAttribute("aria-label", label);
        const readout = row.controlEl.createSpan({ cls: "inktrace-transparency-value" });
        const updateReadout = (value) => {
          readout.textContent = `${value}%`;
          input.setAttribute("aria-valuetext", readout.textContent);
        };
        const preview = () => {
          const value = slider.getValue();
          settings[key] = value;
          updateReadout(value);
          for (const view of this.plugin.timelineViews) {
            view.heatmapPanel?.section.style.setProperty(property, String(value / 100));
          }
        };
        updateReadout(settings[key]);
        input.addEventListener("input", preview);
        input.addEventListener("change", async () => {
          preview();
          await this.plugin.saveSettings();
        });
      });
    }
    new import_obsidian3.Setting(containerEl).setName("\u65F6\u95F4\u7EBF\u4E3B\u9898").setDesc("\u5E94\u7528\u4E8E\u5199\u4F5C\u603B\u89C8\u3001\u5355\u7BC7\u7B14\u8BB0\u8BE6\u60C5\u548C\u6587\u4EF6\u5FEB\u7167\u3002").addDropdown((dropdown) => dropdown.addOptions(TIMELINE_THEMES).setValue(this.plugin.settings.timelineTheme).onChange(async (value) => {
      this.plugin.settings.timelineTheme = value;
      for (const view of this.plugin.timelineViews) view.applyTheme();
      for (const modal of [this.plugin.timelineModal, this.plugin.snapshotModal]) {
        if (modal) modal.modalEl.dataset.inktraceTheme = value;
      }
      await this.plugin.saveSettings();
    }));
  }
  renderExclusionSettings(containerEl) {
    containerEl.createDiv({
      cls: "setting-item-description",
      text: "\u6392\u9664\u7684\u7B14\u8BB0\u4F1A\u8DF3\u8FC7\u5C5E\u6027\u521D\u59CB\u5316\uFF08\u5305\u62EC\u6279\u91CF\u521D\u59CB\u5316\uFF09\u3001\u81EA\u52A8\u5C5E\u6027\u5199\u56DE\u548C\u5199\u4F5C\u8FFD\u8E2A\uFF0C\u5E76\u4ECE\u5F85\u5B8C\u6210\u5217\u8868\u548C\u5199\u4F5C\u65F6\u95F4\u7EBF\u4E2D\u9690\u85CF\u3002\u5DF2\u6709\u5199\u4F5C\u8BB0\u5F55\u4F1A\u4FDD\u7559\u3002"
    });
    const card = containerEl.createDiv({ cls: "inktrace-settings-card" });
    this.renderExclusionSetting(
      card,
      "excludedFiles",
      "\u6392\u9664\u6587\u4EF6",
      "\u9009\u62E9\u6587\u4EF6\u6216\u6279\u91CF\u8F93\u5165\u4ED3\u5E93\u76F8\u5BF9\u8DEF\u5F84\u3002",
      () => this.app.vault.getMarkdownFiles(),
      "heatmapExcludedFiles"
    );
    this.renderExclusionSetting(
      card,
      "excludedFolders",
      "\u6392\u9664\u6587\u4EF6\u5939",
      "\u89C4\u5219\u9002\u7528\u4E8E\u6587\u4EF6\u5939\u91CC\u7684\u7B14\u8BB0\u548C\u6240\u6709\u5B50\u6587\u4EF6\u5939\u3002",
      () => this.app.vault.getAllLoadedFiles().filter((file) => file instanceof import_obsidian3.TFolder && file.path && file.path !== "/"),
      "heatmapExcludedFolders"
    );
    for (const [key, name, description] of [
      ["includeExcludedInVaultSummary", "\u4ED3\u5E93\u6982\u51B5\u7EDF\u8BA1\u6392\u9664\u8DEF\u5F84", "\u5F00\u542F\u540E\uFF0C\u6392\u9664\u7684\u7B14\u8BB0\u4E5F\u53C2\u4E0E\u4F7F\u7528\u5929\u6570\u3001\u7B14\u8BB0\u6570\u91CF\u548C\u6807\u7B7E\u6570\u91CF\u7EDF\u8BA1\u3002"],
      ["includeExcludedInHeatmap", "\u70ED\u529B\u56FE\u7EDF\u8BA1\u6392\u9664\u8DEF\u5F84", "\u5F00\u542F\u540E\uFF0C\u52FE\u9009\u663E\u793A\u7684\u6392\u9664\u7B14\u8BB0\u6309\u914D\u7F6E\u7684\u65E5\u671F\u6765\u6E90\u8BA1\u5165\u70ED\u529B\u56FE\u3002\u9ED8\u8BA4\u4F7F\u7528\u6587\u4EF6\u7CFB\u7EDF\u65F6\u95F4\u3002\u5173\u95ED\u540E\u9690\u85CF\u6240\u6709\u6392\u9664\u8DEF\u5F84\u3002"]
    ]) {
      new import_obsidian3.Setting(card).setName(name).setDesc(description).addToggle((toggle) => toggle.setValue(this.plugin.settings[key]).onChange(async (value) => {
        this.plugin.settings[key] = value;
        if (key === "includeExcludedInHeatmap") this.plugin.refreshHeatmap();
        else this.plugin.refreshOverviewViews();
        await this.plugin.saveSettings();
      }));
    }
  }
  renderExclusionSetting(container, key, name, description, getItems, heatmapKey) {
    const settings = this.plugin.settings;
    const card = container.createDiv({ cls: "inktrace-exclusion-card" });
    const setting = new import_obsidian3.Setting(card).setName(name).setDesc(description);
    const rows = card.createDiv({ cls: "inktrace-exclusion-rows", attr: { role: "group", "aria-label": name } });
    const details = card.createEl("details", { cls: "inktrace-exclusion-details" });
    details.createEl("summary", { text: `\u6279\u91CF\u7F16\u8F91${name}` });
    let input;
    let chooseButton;
    const renderRows = () => {
      rows.empty();
      const hidden = new Map(excludedPathList(settings[heatmapKey]).map((path) => [normalizeExcludedPath(path), path]));
      const paths = new Map(excludedPathList(settings[key]).map((path) => [normalizeExcludedPath(path), path]));
      const shown = new Map(paths);
      if (key === "excludedFiles") {
        for (const [normalized, path] of hidden) {
          if (!shown.has(normalized)) shown.set(normalized, path);
        }
      }
      for (const [normalized, path] of shown) {
        const heatmapOnly = !paths.has(normalized);
        const row = rows.createDiv({ cls: "inktrace-exclusion-row" });
        const pathLabel = row.createDiv({ cls: "inktrace-exclusion-path" });
        pathLabel.createSpan({ text: path });
        if (heatmapOnly) pathLabel.createDiv({ cls: "setting-item-description", text: "\u4EC5\u9690\u85CF\u70ED\u529B\u56FE" });
        const label = row.createEl("label", { cls: "inktrace-exclusion-visibility" });
        const checkbox = label.createEl("input", { attr: { type: "checkbox", "aria-label": `${path} \u5728\u70ED\u529B\u56FE\u4E2D\u663E\u793A` } });
        label.createSpan({ text: "\u5728\u70ED\u529B\u56FE\u4E2D\u663E\u793A" });
        checkbox.checked = !hidden.has(normalized);
        checkbox.addEventListener("change", async () => {
          const hiddenPaths = excludedPathList(settings[heatmapKey]).filter((value) => normalizeExcludedPath(value) !== normalized);
          if (!checkbox.checked) hiddenPaths.push(path);
          settings[heatmapKey] = hiddenPaths.join("\n");
          this.plugin.refreshHeatmap();
          if (heatmapOnly) {
            row.remove();
            chooseButton.focus();
          }
          await this.plugin.saveSettings();
        });
        if (!heatmapOnly) {
          const source = settings.heatmapDateSources.find((entry) => normalizeExcludedPath(entry.path) === normalized);
          const dateDetails = row.createEl("details", { cls: "inktrace-exclusion-date-source" });
          const summary = dateDetails.createEl("summary");
          const updateSummary = (created2, modified2, configured) => {
            summary.textContent = configured ? `\u65E5\u671F\u6765\u6E90\uFF1A${created2 || "\u7CFB\u7EDF\u521B\u5EFA\u65F6\u95F4"} / ${modified2 || "\u7CFB\u7EDF\u4FEE\u6539\u65F6\u95F4"}` : "\u65E5\u671F\u6765\u6E90\u8BBE\u7F6E";
          };
          let created = source?.created ?? "";
          let modified = source?.modified ?? "";
          updateSummary(created, modified, Boolean(source));
          dateDetails.createDiv({ cls: "setting-item-description", text: "\u8F93\u5165 YAML \u5C5E\u6027\u540D\uFF0C\u7559\u7A7A\u6216\u65E0\u6CD5\u89E3\u6790\u65F6\u4F7F\u7528\u6587\u4EF6\u7CFB\u7EDF\u65F6\u95F4\u3002\u5B50\u8DEF\u5F84\u7684\u914D\u7F6E\u4F18\u5148\u3002" });
          new import_obsidian3.Setting(dateDetails).setName("\u521B\u5EFA\u65E5\u671F\u5C5E\u6027").addText((text) => text.setPlaceholder("readingDate").setValue(created).onChange((value) => {
            created = value.trim();
          }));
          new import_obsidian3.Setting(dateDetails).setName("\u4FEE\u6539\u65E5\u671F\u5C5E\u6027").addText((text) => text.setPlaceholder("lastReadDate").setValue(modified).onChange((value) => {
            modified = value.trim();
          }));
          new import_obsidian3.Setting(dateDetails).addButton((button) => button.setButtonText("\u5E94\u7528").onClick(async () => {
            settings.heatmapDateSources = settings.heatmapDateSources.filter((entry) => normalizeExcludedPath(entry.path) !== normalized);
            const applied = { path, created, modified };
            settings.heatmapDateSources.push(applied);
            updateSummary(created, modified, true);
            this.plugin.refreshHeatmap();
            await this.plugin.saveSettings();
            this.plugin.notifyHeatmapDateFallbacks(applied);
          }));
        }
      }
    };
    const save = async (value) => {
      settings[key] = value;
      const exclusions = new Set([...excludedPathList(settings.excludedFiles), ...excludedPathList(settings.excludedFolders)].map(normalizeExcludedPath));
      settings.heatmapDateSources = settings.heatmapDateSources.filter((entry) => exclusions.has(normalizeExcludedPath(entry.path)));
      this.plugin.applyExclusions();
      renderRows();
      await this.plugin.saveSettings();
    };
    setting.addButton((button) => {
      chooseButton = button.buttonEl;
      button.setButtonText("\u9009\u62E9").onClick(() => {
        new InkTracePathPicker(this.app, getItems(), async (path) => {
          const paths = excludedPathList(settings[key]);
          if (paths.some((value2) => normalizeExcludedPath(value2) === normalizeExcludedPath(path))) return;
          const value = [...paths, path].join("\n");
          input.setValue(value);
          await save(value);
        }).open();
      });
    });
    new import_obsidian3.Setting(details).setDesc("\u6BCF\u884C\u4E00\u4E2A\u4ED3\u5E93\u76F8\u5BF9\u8DEF\u5F84\u3002").addTextArea((text) => {
      input = text;
      text.inputEl.rows = 4;
      text.inputEl.addClass("inktrace-exclusion-input");
      text.inputEl.setAttribute("aria-label", name);
      text.setValue(settings[key]).onChange(save);
    });
    renderRows();
  }
  renderPropertySettings(section) {
    section.empty();
    const settings = this.plugin.settings;
    new import_obsidian3.Setting(section).setName("\u5199\u5165 frontmatter \u6C47\u603B").setDesc("\u5199\u4F5C\u533A\u6BB5\u7ED3\u675F\u65F6\uFF0C\u5C06\u7D2F\u8BA1\u5199\u4F5C\u65F6\u95F4\u548C\u6700\u8FD1\u5199\u4F5C\u65F6\u95F4\u5199\u56DE\u5F53\u524D\u7B14\u8BB0\u3002").addToggle((toggle) => toggle.setValue(settings.writeFrontmatter).onChange(async (value) => {
      settings.writeFrontmatter = value;
      await this.plugin.saveSettings();
    }));
    let dateFormat = settings.dateFormat;
    let dateLanguage = settings.dateWeekdayLanguage;
    const preview = section.createDiv({ cls: "setting-item-description" });
    const updatePreview = () => {
      preview.textContent = `\u65E5\u671F\u9884\u89C8\uFF1A${(0, import_obsidian3.moment)().utcOffset(480).locale(dateLanguage).format(dateFormat)}`;
    };
    new import_obsidian3.Setting(section).setName("\u65E5\u671F\u4E0E\u65F6\u95F4\u683C\u5F0F").setDesc("Moment.js \u683C\u5F0F\uFF0C\u4F8B\u5982 YYYY-MM-DD dddd HH:mm:ss\u3002\u4E09\u4E2A\u65E5\u671F\u5C5E\u6027\u4F7F\u7528\u76F8\u540C\u683C\u5F0F\u3002").addText((text) => {
      text.inputEl.addClass("inktrace-date-format-input");
      text.setValue(dateFormat).onChange((value) => {
        dateFormat = value.trim();
        updatePreview();
      });
    });
    new import_obsidian3.Setting(section).setName("\u661F\u671F\u8BED\u8A00").addDropdown((dropdown) => dropdown.addOption("en", "\u82F1\u6587").addOption("zh-cn", "\u4E2D\u6587").setValue(dateLanguage).onChange((value) => {
      dateLanguage = value;
      updatePreview();
    }));
    updatePreview();
    new import_obsidian3.Setting(section).setName("\u5E94\u7528\u65E5\u671F\u683C\u5F0F").setDesc("\u4FDD\u5B58\u683C\u5F0F\uFF0C\u5E76\u8F6C\u6362\u5DF2\u6709 InkTrace \u65E5\u671F\u5C5E\u6027\u7684\u663E\u793A\u683C\u5F0F\u3002").addButton((button) => button.setButtonText("\u5E94\u7528").onClick(async () => {
      if (!isValidDateFormat(dateFormat, dateLanguage)) {
        new import_obsidian3.Notice("\u4E3A\u4FDD\u7559\u539F\u59CB\u65F6\u95F4\u7CBE\u5EA6\uFF0C\u8BF7\u4F7F\u7528\u80FD\u5B8C\u6574\u89E3\u6790\u5E74\u6708\u65E5\u53CA\u5C0F\u65F6\u3001\u5206\u949F\u3001\u79D2\u7684\u683C\u5F0F\u3002");
        return;
      }
      button.setDisabled(true);
      try {
        await this.plugin.applyDateFormat(dateFormat, dateLanguage);
      } catch {
        new import_obsidian3.Notice("\u65E5\u671F\u683C\u5F0F\u5E94\u7528\u5931\u8D25\uFF0C\u8BF7\u91CD\u8BD5\u3002");
      } finally {
        button.setDisabled(false);
      }
    }));
    new import_obsidian3.Setting(section).setName("\u521D\u59CB\u5316\u65F6\u8FC1\u79FB\u6B63\u6587\u6807\u7B7E").setDesc("\u6267\u884C\u521D\u59CB\u5316\u547D\u4EE4\u65F6\uFF0C\u5C06\u6B63\u6587\u4E2D\u7684 Obsidian \u6807\u7B7E\u5408\u5E76\u81F3 tags\uFF0C\u5E76\u5220\u9664\u6B63\u6587\u4E2D\u7684\u539F\u6807\u7B7E\u3002").addToggle((toggle) => toggle.setValue(settings.moveInlineTags).onChange(async (value) => {
      settings.moveInlineTags = value;
      await this.plugin.saveSettings();
    }));
    section.createEl("h4", { text: "YAML \u5C5E\u6027\u4E0E\u6392\u5E8F" });
    section.createEl("p", { cls: "setting-item-description", text: "\u4E0A\u4E0B\u79FB\u52A8\u8C03\u6574\u5C5E\u6027\u987A\u5E8F\u3002\u989D\u5916\u5C5E\u6027\u4EC5\u5728\u7F3A\u5931\u65F6\u6DFB\u52A0\uFF0C\u9ED8\u8BA4\u503C\u652F\u6301\u6587\u672C\u3001\u6570\u5B57\u3001\u5E03\u5C14\u503C\u3001\u5217\u8868\u53CA JSON\u3002" });
    const order = this.plugin.getPropertyOrder();
    const saveAndRender = async () => {
      await this.plugin.saveSettings();
      this.renderPropertySettings(section);
    };
    for (const [index, name] of order.entries()) {
      const extra = settings.extraProperties.find((property) => property.name === name);
      const row = new import_obsidian3.Setting(section).setName(name).setClass("inktrace-property-order-row");
      if (extra) {
        row.addText((text) => text.setPlaceholder("\u9ED8\u8BA4\u503C").setValue(extra.value === null ? "" : typeof extra.value === "string" ? extra.value : JSON.stringify(extra.value)).onChange(async (value) => {
          extra.value = parsePropertyDefault(value);
          await this.plugin.saveSettings();
        }));
      }
      const move = async (direction) => {
        const next = [...order];
        [next[index], next[index + direction]] = [next[index + direction], next[index]];
        settings.propertyOrder = next;
        await saveAndRender();
      };
      row.addButton((button) => button.setIcon("arrow-up").setTooltip("\u4E0A\u79FB").setDisabled(index === 0).onClick(() => move(-1)));
      row.addButton((button) => button.setIcon("arrow-down").setTooltip("\u4E0B\u79FB").setDisabled(index === order.length - 1).onClick(() => move(1)));
      if (extra) row.addButton((button) => button.setIcon("trash-2").setTooltip("\u505C\u6B62\u81EA\u52A8\u6DFB\u52A0").onClick(async () => {
        settings.extraProperties = settings.extraProperties.filter((property) => property.name !== name);
        settings.propertyOrder = order.filter((key) => key !== name);
        await saveAndRender();
      }));
    }
    let newName = "";
    let newValue = "";
    new import_obsidian3.Setting(section).setName("\u6DFB\u52A0\u989D\u5916\u5C5E\u6027").setClass("inktrace-property-add-row").addText((text) => text.setPlaceholder("\u5C5E\u6027\u540D\u79F0").onChange((value) => {
      newName = value.trim();
    })).addText((text) => text.setPlaceholder("\u9ED8\u8BA4\u503C\uFF08\u53EF\u7559\u7A7A\uFF09").onChange((value) => {
      newValue = value;
    })).addButton((button) => button.setButtonText("\u6DFB\u52A0").onClick(async () => {
      const reserved = [...order, ...Object.keys(LEGACY_PROPERTIES), "__proto__", "constructor", "prototype"];
      if (!newName || /[\r\n]/.test(newName) || reserved.some((name) => name.toLowerCase() === newName.toLowerCase())) {
        new import_obsidian3.Notice("\u8BF7\u8F93\u5165\u672A\u4F7F\u7528\u7684\u6709\u6548\u5C5E\u6027\u540D\u79F0\u3002");
        return;
      }
      settings.extraProperties = [...settings.extraProperties, { name: newName, value: parsePropertyDefault(newValue) }];
      settings.propertyOrder = [...order, newName];
      await saveAndRender();
    }));
  }
};
var InkTracePlugin = class extends import_obsidian3.Plugin {
  async onload() {
    const stored = await this.loadData() || {};
    this.settings = Object.assign({}, DEFAULT_SETTINGS, stored.settings || {});
    if (this.settings.ganttZoomLayoutVersion !== 1) {
      this.settings.ganttZoom = Object.fromEntries(Object.entries(this.settings.ganttZoom || {}).filter(([, value]) => value.scale !== 1));
      this.settings.ganttZoomLayoutVersion = 1;
    }
    if (!Object.hasOwn(TIMELINE_THEMES, this.settings.timelineTheme)) this.settings.timelineTheme = DEFAULT_SETTINGS.timelineTheme;
    if (!Object.hasOwn(HEATMAP_STYLES, this.settings.heatmapStyle)) this.settings.heatmapStyle = DEFAULT_SETTINGS.heatmapStyle;
    this.settings.heatmapFitWidth = this.settings.heatmapFitWidth !== false;
    for (const { key } of HEATMAP_TRANSPARENCY) {
      const value = this.settings[key];
      this.settings[key] = Number.isFinite(value) ? Math.max(0, Math.min(100, Math.round(value))) : DEFAULT_SETTINGS[key];
    }
    if (stored.settings?.excludedFiles === void 0) {
      this.settings.excludedFolders = String(this.settings.excludedFolders || "").split(/[,\r\n]+/).map((path) => path.trim()).filter(Boolean).join("\n");
    }
    this.settings.previousDateFormats = Array.isArray(this.settings.previousDateFormats) ? this.settings.previousDateFormats : [];
    this.settings.heatmapDateSources = Array.isArray(this.settings.heatmapDateSources) ? this.settings.heatmapDateSources.filter((entry) => entry && typeof entry.path === "string" && typeof entry.created === "string" && typeof entry.modified === "string") : [];
    if (!isValidDateFormat(this.settings.dateFormat, this.settings.dateWeekdayLanguage)) this.settings.dateFormat = DEFAULT_DATE_FORMAT;
    this.settings.extraProperties = (Array.isArray(this.settings.extraProperties) ? this.settings.extraProperties : DEFAULT_EXTRA_PROPERTIES).map((property) => ({ ...property }));
    this.settings.propertyOrder = this.getPropertyOrder();
    this.data = { version: 1, sessions: Array.isArray(stored.sessions) ? stored.sessions : [] };
    this.data.sessions = this.data.sessions.map((session) => {
      if (session.end) return session;
      const end = new Date(Date.parse(session.lastActivityAt || session.start) + this.getIdleTimeoutMs(session));
      return { ...session, end: end.toISOString() };
    });
    if (!Array.isArray(this.data.sessions)) this.data.sessions = [];
    this.openSessions = /* @__PURE__ */ new Map();
    this.timers = /* @__PURE__ */ new Map();
    this.timelineViews = /* @__PURE__ */ new Set();
    this.heatmapPeriod = "recent";
    this.heatmapMetric = "active";
    this.snapshotTimes = /* @__PURE__ */ new Map();
    this.suppressedPaths = /* @__PURE__ */ new Set();
    this.lastBodyByPath = /* @__PURE__ */ new Map();
    this.noteDates = /* @__PURE__ */ new WeakMap();
    this.heatmapFileDates = /* @__PURE__ */ new WeakMap();
    this.summaryFileTags = /* @__PURE__ */ new WeakMap();
    this.heatmapMetadataActivity = null;
    this.completedBeforeCache = /* @__PURE__ */ new WeakSet();
    this.lastCompletionState = /* @__PURE__ */ new WeakMap();
    this.completionWrites = /* @__PURE__ */ new WeakSet();
    this.saveTimer = null;
    this.viewRefreshTimer = null;
    this.dataWriteQueue = Promise.resolve();
    this.frontmatterWriteQueue = Promise.resolve();
    if (import_obsidian3.Platform.isDesktop) {
      this.statusItem = this.addStatusBarItem();
      this.statusItem.addClass("inktrace-status");
      this.statusIcon = this.statusItem.createSpan({ cls: "inktrace-status-icon" });
      (0, import_obsidian3.setIcon)(this.statusIcon, "clock-3");
      this.statusProgress = this.statusItem.createSpan({
        cls: "inktrace-status-progress",
        attr: { role: "progressbar", "aria-valuemin": "0", "aria-valuemax": "100", "aria-label": "\u5269\u4F59\u7A7A\u95F2\u65F6\u95F4" }
      });
      this.statusProgressFill = this.statusProgress.createSpan({ cls: "inktrace-status-progress-fill" });
      this.statusText = this.statusItem.createSpan();
      const finishActive = () => {
        const file = this.app.workspace.getActiveFile();
        if (isMarkdownFile(file) && this.openSessions.has(file.path)) void this.finishWriting(file.path);
      };
      this.statusItem.addEventListener("click", finishActive);
      this.statusItem.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          finishActive();
        }
      });
    }
    this.registerInterval(window.setInterval(() => this.updateCountdowns(), 1e3));
    this.registerView(VIEW_TYPE_INKTRACE, (leaf) => new InkTraceView(leaf, this));
    this.addRibbonIcon("clock-3", "\u6253\u5F00 InkTrace \u65F6\u95F4\u7EBF", () => this.activateView());
    this.addCommand({
      id: "finish-writing",
      name: "\u7ED3\u675F\u6240\u6709\u5F53\u524D\u5199\u4F5C\u533A\u6BB5",
      checkCallback: (checking) => {
        if (!this.openSessions.size) return false;
        if (!checking) void this.finishWriting();
        return true;
      }
    });
    this.addCommand({
      id: "open-timeline",
      name: "\u6253\u5F00 InkTrace \u65F6\u95F4\u7EBF",
      callback: () => this.activateView()
    });
    this.addCommand({
      id: "mark-current-note-complete",
      name: "\u6807\u8BB0\u5F53\u524D\u7B14\u8BB0\u5DF2\u5B8C\u6210",
      checkCallback: (checking) => {
        const file = this.getActiveMarkdownFile();
        if (!file || this.isExcluded(file.path)) return false;
        if (!checking) this.markComplete(file);
        return true;
      }
    });
    this.addCommand({
      id: "export-data",
      name: "\u5BFC\u51FA InkTrace \u5199\u4F5C\u6570\u636E",
      callback: () => this.exportData()
    });
    this.addCommand({
      id: "initialize-note-properties",
      name: "\u521D\u59CB\u5316\u5F53\u524D\u7B14\u8BB0\u5C5E\u6027",
      checkCallback: (checking) => {
        const file = this.getActiveMarkdownFile();
        if (!file || this.isExcluded(file.path)) return false;
        if (!checking) void this.initializeNoteProperties(file);
        return true;
      }
    });
    this.addCommand({
      id: "initialize-all-note-properties",
      name: "\u521D\u59CB\u5316\u6240\u6709\u7B14\u8BB0\u5C5E\u6027",
      callback: () => this.initializeAllNoteProperties()
    });
    this.addSettingTab(new InkTraceSettingTab(this.app, this));
    this.registerEvent(this.app.workspace.on("editor-change", (editor, info) => {
      const file = info?.file || this.getActiveMarkdownFile();
      if (!isMarkdownFile(file)) return;
      const content = editor?.getValue?.();
      if (typeof content === "string") {
        const body = stripFrontmatter(content);
        const previousBody = this.lastBodyByPath.get(file.path);
        this.lastBodyByPath.set(file.path, body);
        if (previousBody !== void 0 && previousBody === body) return;
      }
      if (!this.settings.trackingEnabled || this.isExcluded(file.path) || this.suppressedPaths.has(file.path)) return;
      this.recordEdit(file);
    }));
    this.registerEvent(this.app.workspace.on("layout-change", () => this.refreshViews()));
    this.registerEvent(this.app.workspace.on("active-leaf-change", (leaf) => {
      const view = leaf?.view;
      if (view instanceof import_obsidian3.MarkdownView && view.file && view.editor) {
        this.lastBodyByPath.set(view.file.path, stripFrontmatter(view.editor.getValue()));
      }
      this.updateStatusCountdown();
    }));
    this.registerEvent(this.app.workspace.on("file-open", (file) => {
      const view = this.app.workspace.getActiveViewOfType(import_obsidian3.MarkdownView);
      if (view?.file && view.file === file && view.editor) this.lastBodyByPath.set(file.path, stripFrontmatter(view.editor.getValue()));
      this.updateStatusCountdown();
    }));
    this.registerEvent(this.app.metadataCache.on("changed", (file, _data, cache) => {
      let overviewChanged = false;
      if (isMarkdownFile(file)) {
        const tracksHeatmap = this.heatmapMetadataActivity && this.includesInHeatmap(file.path);
        const tracksSummary = this.summaryFileTags.has(file) && this.includesInVaultSummary(file.path);
        if (tracksHeatmap || tracksSummary) {
          const previousSummaryDate = this.noteDates.get(file)?.created;
          const newDates = this.getNoteDates(file, cache?.frontmatter);
          const heatmapChanged = Boolean(tracksHeatmap && this.updateHeatmapMetadataForFile(file));
          overviewChanged = heatmapChanged || tracksSummary && (previousSummaryDate !== newDates.created || this.summaryFileTags.get(file) !== this.getSummaryTags(cache).join("\n"));
        }
      }
      const completed = isNoteCompleted(cache?.frontmatter);
      if (this.completedBeforeCache.has(file)) {
        if (!completed) {
          if (overviewChanged) this.scheduleViewRefresh();
          return;
        }
        this.completedBeforeCache.delete(file);
      }
      if (this.lastCompletionState.has(file) && this.lastCompletionState.get(file) !== completed) {
        this.lastCompletionState.set(file, completed);
        if (!this.isExcluded(file.path)) {
          this.scheduleViewRefresh();
          return;
        }
      }
      if (overviewChanged) this.scheduleViewRefresh();
    }));
    this.registerEvent(this.app.vault.on("modify", (file) => {
      if (!this.heatmapMetadataActivity || !this.settings.includeExcludedInHeatmap || !isMarkdownFile(file) || !this.isExcluded(file.path) || this.isHeatmapPathExcluded(file.path)) return;
      if (this.updateHeatmapMetadataForFile(file)) this.scheduleViewRefresh();
    }));
    const onVaultCollectionChange = (file) => {
      if (!isMarkdownFile(file) && !(file instanceof import_obsidian3.TFolder)) return;
      if (this.includesInHeatmap(file.path)) this.heatmapMetadataActivity = null;
      this.scheduleViewRefresh();
    };
    this.registerEvent(this.app.vault.on("create", onVaultCollectionChange));
    this.registerEvent(this.app.vault.on("delete", (file) => {
      if (isMarkdownFile(file) || file instanceof import_obsidian3.TFolder) {
        const deleted = (path) => path === file.path || file instanceof import_obsidian3.TFolder && path.startsWith(`${file.path}/`);
        if (this.removeSessions(deleted)) this.scheduleSave();
        this.heatmapMetadataActivity = null;
      }
      onVaultCollectionChange(file);
    }));
    this.registerEvent(this.app.vault.on("rename", (file, oldPath) => {
      const renamedPath = (path) => path === oldPath || file instanceof import_obsidian3.TFolder && path.startsWith(`${oldPath}/`) ? `${file.path}${path.slice(oldPath.length)}` : path;
      for (const session of this.data.sessions) session.filePath = renamedPath(session.filePath);
      for (const [path, openSession] of [...this.openSessions]) {
        const nextPath = renamedPath(path);
        if (nextPath === path) continue;
        this.openSessions.delete(path);
        openSession.filePath = nextPath;
        this.openSessions.set(nextPath, openSession);
        window.clearTimeout(this.timers.get(path));
        this.timers.delete(path);
        this.scheduleFinalize(nextPath);
      }
      this.scheduleSave();
      this.applyExclusions();
    }));
    this.app.workspace.iterateAllLeaves((leaf) => {
      const view = leaf.view;
      if (view instanceof import_obsidian3.MarkdownView && view.file && view.editor) {
        this.lastBodyByPath.set(view.file.path, stripFrontmatter(view.editor.getValue()));
      }
    });
    this.app.workspace.onLayoutReady(() => {
      if (this.settings.writeFrontmatter) void this.migrateLegacyProperties();
    });
    this.updateStatusCountdown();
  }
  async onunload() {
    this.unloading = true;
    this.initializationModal?.close();
    this.snapshotModal?.close();
    this.timelineModal?.close();
    this.app.workspace.detachLeavesOfType(VIEW_TYPE_INKTRACE);
    for (const filePath of Array.from(this.openSessions.keys())) this.finalizeSession(filePath, /* @__PURE__ */ new Date());
    if (this.bulkInitialization) await this.bulkInitialization;
    await this.frontmatterWriteQueue;
    if (this.saveTimer) window.clearTimeout(this.saveTimer);
    if (this.viewRefreshTimer) window.clearTimeout(this.viewRefreshTimer);
    await this.persistData();
    this.timelineViews.clear();
  }
  async persistData() {
    const write = this.dataWriteQueue.then(() => this.saveData({
      version: 1,
      settings: this.settings,
      sessions: this.data.sessions
    }));
    this.dataWriteQueue = write.catch(() => {
    });
    await write;
  }
  async saveSettings() {
    await this.persistData();
  }
  getPropertyOrder() {
    const names = [...WRITING_PROPERTIES, ...this.settings.extraProperties.map((property) => property.name)];
    const order = Array.isArray(this.settings.propertyOrder) ? this.settings.propertyOrder : DEFAULT_PROPERTY_ORDER;
    return [.../* @__PURE__ */ new Set([...order.filter((name) => names.includes(name)), ...names])];
  }
  async migrateLegacyProperties() {
    for (const file of this.app.vault.getMarkdownFiles()) {
      if (this.isExcluded(file.path)) continue;
      const properties = this.app.metadataCache.getFileCache(file)?.frontmatter;
      if (!properties) continue;
      if (Object.keys(LEGACY_PROPERTIES).some((name) => hasProperty(properties, name))) {
        await this.initializeNoteProperties(file, false);
      } else if (this.isTrackedPropertySet(properties) && this.needsDateNormalization(properties)) {
        const operation = this.frontmatterWriteQueue.then(() => this.normalizeNoteDates(file));
        this.frontmatterWriteQueue = operation.catch((error) => console.error("InkTrace date normalization failed", error));
        await this.frontmatterWriteQueue;
      }
    }
  }
  isTrackedPropertySet(properties) {
    return ["writing time", "writing sessions", "writing status", "date completed"].some((name) => hasProperty(properties, name));
  }
  needsDateNormalization(properties, previousFormat) {
    return DATE_PROPERTIES.some((name) => hasProperty(properties, name) && normalizePropertyDate(properties[name], this.settings, previousFormat) !== properties[name]);
  }
  normalizeDates(properties, previousFormat) {
    for (const name of DATE_PROPERTIES) {
      if (hasProperty(properties, name)) properties[name] = normalizePropertyDate(properties[name], this.settings, previousFormat);
    }
  }
  async normalizeNoteDates(file, previousFormat) {
    const path = file.path;
    if (this.isExcluded(path)) return;
    this.suppressedPaths.add(path);
    try {
      await this.app.fileManager.processFrontMatter(file, (properties) => this.normalizeDates(properties, previousFormat));
    } finally {
      this.suppressedPaths.delete(path);
    }
  }
  async applyDateFormat(format, locale) {
    const operation = this.frontmatterWriteQueue.then(async () => {
      const previousFormat = this.settings.dateFormat;
      this.settings.previousDateFormats = [.../* @__PURE__ */ new Set([previousFormat, ...this.settings.previousDateFormats])];
      this.settings.dateFormat = format;
      this.settings.dateWeekdayLanguage = locale;
      this.heatmapMetadataActivity = null;
      await this.saveSettings();
      let changed = 0;
      let failed = 0;
      for (const file of this.app.vault.getMarkdownFiles()) {
        if (this.isExcluded(file.path)) continue;
        const properties = this.app.metadataCache.getFileCache(file)?.frontmatter;
        if (!properties || !this.isTrackedPropertySet(properties) || !this.needsDateNormalization(properties, previousFormat)) continue;
        try {
          await this.normalizeNoteDates(file, previousFormat);
          changed++;
        } catch (error) {
          failed++;
          console.error("InkTrace date normalization failed", file.path, error);
        }
      }
      new import_obsidian3.Notice(`\u65E5\u671F\u683C\u5F0F\u5DF2\u5E94\u7528\uFF1A${changed} \u7BC7${failed ? `\uFF0C${failed} \u7BC7\u5931\u8D25` : ""}`);
      this.refreshOverviewViews();
    });
    this.frontmatterWriteQueue = operation.catch((error) => console.error("InkTrace date format update failed", error));
    await operation;
  }
  queuePropertyWrite(file, options = {}) {
    const operation = this.frontmatterWriteQueue.then(() => this.updateNoteProperties(file, options));
    this.frontmatterWriteQueue = operation.catch((error) => console.error("InkTrace frontmatter update failed", error));
    return operation;
  }
  getMappedProperty(name, source, target) {
    if (isEmptyProperty(source)) return void 0;
    if (name === "tags" || name === "aliases") {
      const tags = name === "tags";
      const incoming = readPropertyList(source, tags);
      const existing = readPropertyList(target, tags);
      if (!incoming?.length || !existing) return void 0;
      const unique = /* @__PURE__ */ new Map();
      for (const entry of [...existing, ...incoming]) {
        const key = tags ? entry.toLowerCase() : entry;
        if (!unique.has(key)) unique.set(key, entry);
      }
      return [...unique.values()];
    }
    if (!isEmptyProperty(target)) return void 0;
    if (DATE_PROPERTIES.includes(name)) {
      const date = parseStoredDate(source, this.settings);
      return date ? formatPropertyDate(date, this.settings) : void 0;
    }
    if (name === "writing sessions") {
      const count = typeof source === "string" ? Number(source) : source;
      return typeof count === "number" && Number.isSafeInteger(count) && count >= 0 ? count : void 0;
    }
    if (name === "writing time") {
      if (typeof source === "number") return Number.isFinite(source) && source >= 0 ? formatTotalTime(source) : void 0;
      return typeof source === "string" && /^\d+:[0-5]\d:[0-5]\d$/.test(source.trim()) ? source.trim() : void 0;
    }
    if (name === "writing status") return typeof source === "string" ? source.trim() : void 0;
    return source;
  }
  confirmPropertyInitialization(files, file) {
    if (this.initializationModal || this.unloading || !files.length) return Promise.resolve(null);
    const notes = files.map((item) => this.app.metadataCache.getFileCache(item)?.frontmatter ?? {});
    if (file) {
      const view = this.app.workspace.getActiveViewOfType(import_obsidian3.MarkdownView);
      if (view?.file === file && view.editor) {
        const info = (0, import_obsidian3.getFrontMatterInfo)(view.editor.getValue());
        const properties = info.exists ? (0, import_obsidian3.parseYaml)(info.frontmatter) : {};
        if (properties != null && (typeof properties !== "object" || Array.isArray(properties))) {
          throw new Error("\u7B14\u8BB0 YAML \u4E0D\u662F\u5C5E\u6027\u6620\u5C04\u3002");
        }
        notes[0] = properties ?? {};
      }
    }
    const sourceNames = /* @__PURE__ */ new Set();
    for (const properties of notes) {
      for (const name of Object.keys(properties)) if (name.trim()) sourceNames.add(name);
    }
    const sources = [...sourceNames].sort((a, b) => a.localeCompare(b));
    const names = [.../* @__PURE__ */ new Set([...this.getPropertyOrder(), "tags", "aliases"])];
    const fields = names.map((name) => {
      const [label, defaultRule] = INITIALIZATION_RULES.get(name) ?? [name, "\u4F7F\u7528 InkTrace \u8BBE\u7F6E\u4E2D\u7684\u9ED8\u8BA4\u503C\u3002"];
      const usesList = name === "tags" || name === "aliases";
      const rule = usesList && !this.settings.extraProperties.some((property) => property.name === name) ? "\u672A\u914D\u7F6E\u9ED8\u8BA4\u503C\uFF0C\u4FDD\u7559\u539F\u6709\u72B6\u6001\u3002" : defaultRule;
      return {
        name,
        label,
        rule,
        describeSource: (source) => {
          if (file) {
            const properties = notes[0];
            const target = hasProperty(properties, name) ? properties[name] : void 0;
            if (!isEmptyProperty(target) && (!source || !usesList)) return "\u5C06\u4FDD\u7559\u73B0\u6709\u76EE\u6807\u503C\u3002";
            if (!source) return "\u5F53\u524D\u76EE\u6807\u5B57\u6BB5\u7F3A\u5931\u6216\u4E3A\u7A7A\u3002";
            if (!hasProperty(properties, source) || isEmptyProperty(properties[source])) return "\u6240\u9009\u6E90\u5B57\u6BB5\u4E3A\u7A7A\u3002";
            if (this.getMappedProperty(name, properties[source], target) === void 0) return "\u6240\u9009\u5B57\u6BB5\u7684\u503C\u65E0\u6CD5\u7528\u4E8E\u6B64\u5C5E\u6027\u3002";
            return usesList ? "\u5C06\u5408\u5E76\u6240\u9009\u6E90\u5B57\u6BB5\u3002" : "\u5C06\u8BFB\u53D6\u6240\u9009\u6E90\u5B57\u6BB5\u3002";
          }
          if (!source) {
            return "";
          }
          const available = notes.filter((properties) => hasProperty(properties, source) && this.getMappedProperty(name, properties[source], hasProperty(properties, name) ? properties[name] : void 0) !== void 0).length;
          return `\u6240\u9009\u6E90\u5B57\u6BB5\u53EF\u7528\u4E8E ${available} / ${notes.length} \u7BC7\u7B14\u8BB0\u3002`;
        }
      };
    });
    return new Promise((resolve) => {
      this.initializationModal = new PropertyInitializationModal(
        this.app,
        file ? file.path : `\u5BF9 ${files.length} \u7BC7\u672A\u6392\u9664\u7684\u7B14\u8BB0\u5E94\u7528\u540C\u4E00\u5957\u5BF9\u5E94\u5173\u7CFB`,
        fields,
        sources,
        this.settings.moveInlineTags,
        (selection) => {
          this.initializationModal = null;
          resolve(selection);
        }
      );
      this.initializationModal.open();
    });
  }
  async initializeNoteProperties(file, notify = true) {
    if (this.isExcluded(file.path)) {
      if (notify) new import_obsidian3.Notice(`\u5DF2\u8DF3\u8FC7\u6392\u9664\u7684\u7B14\u8BB0\uFF1A${file.basename}`);
      return;
    }
    try {
      const mapping = notify ? await this.confirmPropertyInitialization([file], file) : void 0;
      if (mapping === null || this.unloading) return;
      const moved = await this.queuePropertyWrite(file, { moveTags: notify && this.settings.moveInlineTags, mapping });
      if (notify) new import_obsidian3.Notice(`\u5DF2\u521D\u59CB\u5316\u5C5E\u6027\uFF1A${file.basename}${moved ? `\uFF0C\u8FC1\u79FB ${moved} \u4E2A\u6B63\u6587\u6807\u7B7E` : ""}`);
    } catch (error) {
      if (notify) new import_obsidian3.Notice(`\u5C5E\u6027\u521D\u59CB\u5316\u5931\u8D25\uFF1A${file.basename}\u3002${error instanceof Error ? error.message : String(error)}`);
    }
  }
  async initializeAllNoteProperties() {
    if (this.bulkInitialization) {
      new import_obsidian3.Notice("\u6B63\u5728\u521D\u59CB\u5316\u7B14\u8BB0\uFF0C\u8BF7\u7B49\u5F85\u5F53\u524D\u64CD\u4F5C\u7ED3\u675F\u3002");
      return this.bulkInitialization;
    }
    const files = this.app.vault.getMarkdownFiles();
    const eligible = files.filter((file) => !this.isExcluded(file.path));
    if (!eligible.length) {
      new import_obsidian3.Notice("\u6CA1\u6709\u53EF\u521D\u59CB\u5316\u7684\u7B14\u8BB0\u3002");
      return;
    }
    const mapping = await this.confirmPropertyInitialization(eligible);
    if (mapping === null || this.unloading) return;
    const approved = new Set(eligible);
    const report = { initialized: 0, skipped: 0, movedTags: 0, failed: [], remaining: 0 };
    const progress = new import_obsidian3.Notice(`\u6B63\u5728\u521D\u59CB\u5316\u7B14\u8BB0 0/${files.length}`, 0);
    const operation = (async () => {
      for (const [index, file] of files.entries()) {
        if (this.unloading) {
          report.remaining = files.length - index;
          break;
        }
        if (!approved.has(file) || this.isExcluded(file.path)) {
          report.skipped++;
        } else {
          try {
            report.movedTags += await this.queuePropertyWrite(file, { moveTags: this.settings.moveInlineTags, mapping });
            report.initialized++;
          } catch (error) {
            if (this.isExcluded(file.path)) report.skipped++;
            else report.failed.push({ path: file.path, error: error instanceof Error ? error.message : String(error) });
          }
        }
        progress.setMessage(`\u6B63\u5728\u521D\u59CB\u5316\u7B14\u8BB0 ${index + 1}/${files.length} \xB7 \u5DF2\u8DF3\u8FC7 ${report.skipped} \u7BC7`);
      }
      return report;
    })();
    this.bulkInitialization = operation;
    try {
      await operation;
      const failures = report.failed.slice(0, 3).map(({ path }) => path).join("\u3001");
      new import_obsidian3.Notice(`\u521D\u59CB\u5316\u5B8C\u6210\uFF1A${report.initialized} \u7BC7\uFF0C\u8DF3\u8FC7 ${report.skipped} \u7BC7\uFF0C\u8FC1\u79FB ${report.movedTags} \u4E2A\u6B63\u6587\u6807\u7B7E\uFF0C\u5931\u8D25 ${report.failed.length} \u7BC7${failures ? `\uFF08${failures}\uFF09` : ""}${report.remaining ? `\uFF0C\u5269\u4F59 ${report.remaining} \u7BC7` : ""}`, 1e4);
      if (report.failed.length) console.error("InkTrace \u6279\u91CF\u521D\u59CB\u5316\u5931\u8D25\u7684\u7B14\u8BB0", report.failed);
      return report;
    } finally {
      progress.hide();
      this.bulkInitialization = null;
    }
  }
  async updateNoteProperties(file, { updateSummary = false, markComplete = false, moveTags = false, mapping } = {}) {
    const path = file.path;
    if (this.isExcluded(path)) throw new Error("\u6B64\u7B14\u8BB0\u5DF2\u88AB\u6392\u9664\u3002");
    if (updateSummary) await this.saveOpenNotes(/* @__PURE__ */ new Set([path]));
    const stat = await this.app.vault.adapter.stat(path);
    if (!stat || stat.type !== "file") throw new Error("\u65E0\u6CD5\u8BFB\u53D6\u6587\u4EF6\u7684\u521B\u5EFA\u4E0E\u4FEE\u6539\u65F6\u95F4\u3002");
    const sessions = this.data.sessions.filter((session) => session.filePath === path);
    const last = sessions.reduce((latest, session) => !latest || Date.parse(session.lastActivityAt) > Date.parse(latest.lastActivityAt) ? session : latest, null);
    const totalSeconds = sessions.reduce((total, session) => total + session.activeSeconds, 0);
    const defaults = {
      "date created": formatPropertyDate(stat.ctime, this.settings),
      "date modified": formatPropertyDate(stat.mtime, this.settings),
      "date completed": null,
      "writing time": formatTotalTime(totalSeconds),
      "writing sessions": sessions.length,
      "writing status": null
    };
    const update = (properties, original) => {
      if (this.isExcluded(file.path)) throw new Error("\u6B64\u7B14\u8BB0\u5DF2\u88AB\u6392\u9664\u3002");
      if (mapping?.size) {
        const sources = original ?? { ...properties };
        for (const [target, source] of mapping) {
          if (!hasProperty(sources, source)) continue;
          const value = this.getMappedProperty(target, sources[source], hasProperty(properties, target) ? properties[target] : void 0);
          if (value !== void 0) Object.defineProperty(properties, target, { value, enumerable: true, configurable: true, writable: true });
        }
      }
      migratePropertyNames(properties);
      this.normalizeDates(properties);
      for (const [name, value] of Object.entries(defaults)) {
        if (!hasProperty(properties, name) || value !== null && (mapping ? isEmptyProperty(properties[name]) : properties[name] === null || properties[name] === "")) {
          properties[name] = value;
        }
      }
      for (const { name, value } of this.settings.extraProperties) {
        if (!hasProperty(properties, name) || mapping && isEmptyProperty(properties[name])) {
          Object.defineProperty(properties, name, { value: JSON.parse(JSON.stringify(value)), enumerable: true, configurable: true, writable: true });
        }
      }
      if (updateSummary && last) {
        properties["date modified"] = formatPropertyDate(last.lastActivityAt, this.settings);
        properties["writing time"] = defaults["writing time"];
        properties["writing sessions"] = sessions.length;
      }
      if (markComplete) {
        properties["writing status"] = "done";
        properties["date completed"] = formatPropertyDate(/* @__PURE__ */ new Date(), this.settings);
      }
      const keys = [.../* @__PURE__ */ new Set([...this.getPropertyOrder(), ...Object.keys(properties)])];
      const ordered = keys.filter((name) => hasProperty(properties, name)).map((name) => [name, properties[name]]);
      for (const name of Object.keys(properties)) delete properties[name];
      for (const [name, value] of ordered) Object.defineProperty(properties, name, { value, enumerable: true, writable: true, configurable: true });
    };
    this.suppressedPaths.add(path);
    try {
      if (moveTags) return await this.moveInlineTagsToProperties(file, update);
      await this.app.fileManager.processFrontMatter(file, update);
      return 0;
    } finally {
      this.suppressedPaths.delete(path);
    }
  }
  async getCurrentTagMetadata(file, source) {
    const cache = this.app.metadataCache;
    const bytes = new TextEncoder().encode(source);
    const parsed = await cache.computeMetadataAsync?.(bytes.buffer);
    if (parsed) return parsed;
    const hash = await crypto.subtle.digest("SHA-256", bytes);
    const hex = Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, "0")).join("");
    const metadata = cache.getFileCache(file);
    if (metadata && cache.fileCache?.[file.path]?.hash === hex) return metadata;
    throw new Error("\u65E0\u6CD5\u786E\u8BA4\u5F53\u524D\u6B63\u6587\u7684\u6807\u7B7E\u4F4D\u7F6E\uFF0C\u8BF7\u4FDD\u5B58\u7B14\u8BB0\u540E\u91CD\u8BD5\u3002");
  }
  async moveInlineTagsToProperties(file, updateProperties) {
    const views = this.app.workspace.getLeavesOfType("markdown").map((leaf) => leaf.view).filter((view) => view instanceof import_obsidian3.MarkdownView && view.file === file && Boolean(view.editor));
    for (const view of views) await view.save?.();
    const source = await this.app.vault.read(file);
    const metadata = await this.getCurrentTagMetadata(file, source);
    const tags = metadata.tags || [];
    if (!tags.length) {
      await this.app.fileManager.processFrontMatter(file, updateProperties);
      return 0;
    }
    const frontmatterEnd = metadata.frontmatterPosition?.end.offset || 0;
    let properties = {};
    if (frontmatterEnd) {
      const header = source.slice(0, frontmatterEnd).match(/^\uFEFF?---[ \t]*\r?\n([\s\S]*?)^---[ \t]*$/m);
      if (!header) throw new Error("\u65E0\u6CD5\u786E\u8BA4 YAML \u8FB9\u754C\uFF0C\u5DF2\u4FDD\u7559\u6B63\u6587\u6807\u7B7E\u3002");
      properties = (0, import_obsidian3.parseYaml)(header[1]) ?? {};
      if (typeof properties !== "object" || Array.isArray(properties)) throw new Error("\u7B14\u8BB0 YAML \u4E0D\u662F\u5C5E\u6027\u6620\u5C04\u3002");
    }
    const existing = properties.tags;
    let combined;
    if (existing == null) combined = [];
    else if (typeof existing === "string") combined = existing.split(/[,\s]+/).filter(Boolean);
    else if (Array.isArray(existing)) combined = [...existing];
    else throw new Error("\u73B0\u6709 tags \u5C5E\u6027\u65E0\u6CD5\u5B89\u5168\u5408\u5E76\u3002");
    const seen = new Set(combined.map((tag) => String(tag).replace(/^#/, "").toLowerCase()));
    let body = source.slice(frontmatterEnd);
    for (const tag of [...tags].sort((a, b) => b.position.start.offset - a.position.start.offset)) {
      const start = tag.position.start.offset;
      const end = tag.position.end.offset;
      if (start < frontmatterEnd || source.slice(start, end) !== tag.tag) throw new Error("\u6807\u7B7E\u4F4D\u7F6E\u4E0E\u6B63\u6587\u4E0D\u4E00\u81F4\uFF0C\u5DF2\u4FDD\u7559\u539F\u6587\u3002");
      body = body.slice(0, start - frontmatterEnd) + body.slice(end - frontmatterEnd);
    }
    for (const { tag } of tags) {
      const name = tag.slice(1);
      if (!seen.has(name.toLowerCase())) {
        combined.push(name);
        seen.add(name.toLowerCase());
      }
    }
    const original = { ...properties };
    properties.tags = combined;
    updateProperties(properties, original);
    const eol = source.includes("\r\n") ? "\r\n" : "\n";
    const yaml = (0, import_obsidian3.stringifyYaml)(properties).trimEnd().replace(/\r?\n/g, eol);
    const bom = source.startsWith("\uFEFF") ? "\uFEFF" : "";
    if (!frontmatterEnd && bom) body = body.slice(1);
    const result = `${bom}---${eol}${yaml}${eol}---${frontmatterEnd ? "" : eol}${body}`;
    const baseline = stripFrontmatter(result);
    try {
      await this.app.vault.process(file, (current) => {
        if (this.isExcluded(file.path)) throw new Error("\u6B64\u7B14\u8BB0\u5DF2\u88AB\u6392\u9664\u3002");
        if (current !== source || views.some((view) => view.editor.getValue().replace(/\r\n/g, "\n") !== source.replace(/\r\n/g, "\n"))) {
          throw new Error("\u626B\u63CF\u671F\u95F4\u7B14\u8BB0\u53D1\u751F\u53D8\u5316\uFF0C\u8BF7\u91CD\u65B0\u521D\u59CB\u5316\u3002");
        }
        this.lastBodyByPath.set(file.path, baseline);
        return result;
      });
    } catch (error) {
      if (this.lastBodyByPath.get(file.path) === baseline) this.lastBodyByPath.set(file.path, stripFrontmatter(source));
      throw error;
    }
    return tags.length;
  }
  async activateView() {
    if (this.settings.timelinePlacement === "modal") {
      if (!this.timelineModal) {
        this.timelineModal = new InkTraceModal(this);
        this.timelineModal.open();
      }
      return;
    }
    const leaves = this.app.workspace.getLeavesOfType(VIEW_TYPE_INKTRACE);
    let leaf = leaves.find((entry) => entry.getRoot() !== this.app.workspace.rootSplit);
    if (!leaf) {
      leaf = this.app.workspace.getRightLeaf(false);
      if (!leaf) return;
      await leaf.setViewState({ type: VIEW_TYPE_INKTRACE, active: true });
    }
    this.app.workspace.revealLeaf(leaf);
  }
  async openTimelineTab(source) {
    const view = source.captureView();
    const workspace = this.app.workspace;
    const leaf = workspace.getLeaf("tab");
    await leaf.setViewState({ type: VIEW_TYPE_INKTRACE, active: true });
    await workspace.revealLeaf(leaf);
    if (leaf.view instanceof InkTraceView) leaf.view.timeline?.restoreView(view);
    if (this.timelineModal?.timeline === source) this.timelineModal?.close();
  }
  getActiveMarkdownFile() {
    const view = this.app.workspace.getActiveViewOfType(import_obsidian3.MarkdownView);
    return view?.file || null;
  }
  getIdleTimeoutMs(session) {
    return (session.idleTimeoutMinutes ?? this.settings.idleTimeoutMinutes) * 6e4;
  }
  getRemainingTime(session) {
    const timeout = this.getIdleTimeoutMs(session);
    return Math.min(timeout, Math.max(0, Date.parse(session.lastActivityAt) + timeout - Date.now()));
  }
  getFileRecovery() {
    const app = this.app;
    const core = app.internalPlugins?.getPluginById?.("file-recovery");
    return core?.enabled ? core.instance : null;
  }
  async readSnapshots(path) {
    const recovery = this.getFileRecovery();
    if (!recovery?.db) throw new Error("File Recovery is unavailable");
    const store = recovery.db.transaction("backups", "readonly").store;
    const rows = await store.index("path").getAll(path);
    return rows.filter((row) => Number.isFinite(row.ts) && typeof row.data === "string");
  }
  getSnapshotTimes(path) {
    if (!this.getFileRecovery()?.db) return Promise.resolve(null);
    const now = Date.now();
    const cached = this.snapshotTimes.get(path);
    if (cached && cached.expires > now) return cached.result;
    const result = this.readSnapshots(path).then((rows) => rows.map(({ ts }) => ({ ts }))).catch(() => null);
    this.snapshotTimes.set(path, { expires: now + 3e4, result });
    return result;
  }
  matchSnapshots(session, snapshots) {
    const start = Date.parse(session.start);
    const lastEdit = Date.parse(session.lastActivityAt || session.start);
    const interval = Number(this.getFileRecovery()?.options?.intervalMinutes);
    let end = lastEdit + (Number.isFinite(interval) && interval > 0 ? interval : 5) * 6e4;
    for (const next of this.data.sessions) {
      if (next.filePath !== session.filePath) continue;
      const nextStart = Date.parse(next.start);
      if (nextStart > lastEdit) end = Math.min(end, nextStart - 1);
    }
    return snapshots.filter(({ ts }) => ts >= start && ts <= end).sort((a, b) => b.ts - a.ts);
  }
  openSnapshot(session, showNote) {
    this.snapshotModal?.close();
    this.snapshotModal = new InkTraceSnapshotModal(this, session, showNote);
    this.snapshotModal.open();
  }
  updateStatusCountdown() {
    const { statusItem, statusProgress, statusIcon, statusProgressFill, statusText } = this;
    if (!statusItem || !statusProgress || !statusIcon || !statusProgressFill || !statusText) return;
    const file = this.app.workspace.getActiveFile();
    const visible = this.settings.showStatusCountdown && this.settings.trackingEnabled && isMarkdownFile(file) && !this.isExcluded(file.path);
    statusItem.hidden = !visible;
    if (!visible) return;
    const session = this.openSessions.get(file.path);
    const remaining = session ? this.getRemainingTime(session) : 0;
    statusItem.toggleClass("is-writing", remaining > 0);
    statusItem.tabIndex = remaining > 0 ? 0 : -1;
    if (remaining > 0) statusItem.setAttribute("role", "button");
    else statusItem.removeAttribute("role");
    const progress = this.settings.statusCountdownStyle === "progress";
    statusProgress.hidden = !progress;
    statusIcon.hidden = progress;
    const remainingPercent = session ? 100 * remaining / this.getIdleTimeoutMs(session) : 0;
    statusProgressFill.style.width = `${remainingPercent}%`;
    statusProgress.setAttribute("aria-valuenow", String(Math.round(remainingPercent)));
    statusProgress.setAttribute("aria-valuetext", formatCountdown(remaining));
    const description = remaining > 0 ? `\u5199\u4F5C \xB7 ${formatCountdown(remaining)} \u540E\u6682\u505C` : "\u5199\u4F5C\u5DF2\u6682\u505C";
    statusText.textContent = progress ? formatCountdown(remaining) : description;
    statusItem.title = `${file.basename} \xB7 ${description}${remaining > 0 ? " \xB7 \u70B9\u51FB\u7ED3\u675F\u672C\u6B21\u5199\u4F5C" : ""}`;
  }
  updateCountdowns() {
    this.updateStatusCountdown();
    const today = beijingDayStart(Date.now());
    for (const view of this.timelineViews) {
      if (!view.notePath && view.timelineDayStart !== today) view.render();
      else view.updateCountdowns();
    }
  }
  isExcluded(path) {
    const normalized = normalizeExcludedPath(path);
    const files = excludedPathList(this.settings.excludedFiles).map(normalizeExcludedPath);
    const folders = excludedPathList(this.settings.excludedFolders).map(normalizeExcludedPath).filter(Boolean);
    return files.includes(normalized) || folders.some((folder) => normalized === folder || normalized.startsWith(`${folder}/`));
  }
  applyExclusions() {
    this.heatmapMetadataActivity = null;
    for (const [path, session] of this.openSessions) {
      if (this.isExcluded(path)) this.finalizeSession(path, new Date(session.lastActivityAt));
    }
    this.refreshViews();
  }
  removeSessions(matches) {
    const previousCount = this.data.sessions.length;
    this.data.sessions = this.data.sessions.filter((session) => !matches(session.filePath));
    for (const path of this.openSessions.keys()) {
      if (!matches(path)) continue;
      this.openSessions.delete(path);
      window.clearTimeout(this.timers.get(path));
      this.timers.delete(path);
    }
    for (const cache of [this.snapshotTimes, this.lastBodyByPath]) {
      for (const path of cache.keys()) if (matches(path)) cache.delete(path);
    }
    return previousCount !== this.data.sessions.length;
  }
  recordEdit(file) {
    const now = /* @__PURE__ */ new Date();
    const filePath = file.path;
    const current = this.openSessions.get(filePath);
    if (current) {
      const timeoutMs = this.getIdleTimeoutMs(current);
      const previous = new Date(current.lastActivityAt).getTime();
      const delta = now.getTime() - previous;
      if (delta <= timeoutMs) {
        current.activeSeconds += Math.max(0, delta / 1e3);
        current.lastActivityAt = now.toISOString();
        current.editCount += 1;
      } else {
        this.finalizeSession(filePath, new Date(previous + timeoutMs));
        this.startSession(filePath, now);
      }
    } else {
      this.startSession(filePath, now);
    }
    this.scheduleFinalize(filePath);
    this.scheduleSave();
    this.updateStatusCountdown();
    this.scheduleViewRefresh();
  }
  startSession(filePath, start) {
    const session = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      filePath,
      start: start.toISOString(),
      end: null,
      lastActivityAt: start.toISOString(),
      activeSeconds: 0,
      editCount: 1,
      idleTimeoutMinutes: this.settings.idleTimeoutMinutes
    };
    this.data.sessions.push(session);
    this.openSessions.set(filePath, session);
  }
  scheduleFinalize(filePath) {
    if (this.timers.has(filePath)) window.clearTimeout(this.timers.get(filePath));
    const session = this.openSessions.get(filePath);
    if (!session) return;
    const timeout = this.getRemainingTime(session);
    this.timers.set(filePath, window.setTimeout(() => {
      const current = this.openSessions.get(filePath);
      if (!current || current.id !== session.id) return;
      const end = new Date(Date.parse(current.lastActivityAt) + this.getIdleTimeoutMs(current));
      this.finalizeSession(filePath, end);
      this.scheduleSave();
      this.refreshViews();
    }, timeout));
  }
  finalizeSession(filePath, end = /* @__PURE__ */ new Date(), skipSummary = false) {
    const session = this.openSessions.get(filePath);
    if (!session) return;
    session.end = end.toISOString();
    this.openSessions.delete(filePath);
    if (this.timers.has(filePath)) {
      window.clearTimeout(this.timers.get(filePath));
      this.timers.delete(filePath);
    }
    if (!skipSummary && this.settings.writeFrontmatter && !this.isExcluded(filePath)) {
      this.queueFrontmatterSummary(filePath);
    }
  }
  async finishWriting(filePath) {
    const sessions = [...this.openSessions.values()].filter((session) => filePath === void 0 || session.filePath === filePath);
    if (!sessions.length) return;
    const paths = new Set(sessions.map((session) => session.filePath));
    for (const session of sessions) this.finalizeSession(session.filePath, new Date(session.lastActivityAt), true);
    this.refreshViews();
    try {
      await this.persistData();
    } catch (error) {
      this.scheduleSave();
      console.error("InkTrace: \u5199\u4F5C\u533A\u6BB5\u4FDD\u5B58\u5931\u8D25", error);
      new import_obsidian3.Notice("InkTrace \u5199\u4F5C\u8BB0\u5F55\u4FDD\u5B58\u5931\u8D25\uFF0C\u5C06\u91CD\u65B0\u5C1D\u8BD5");
      return;
    }
    try {
      await this.saveOpenNotes(paths);
      if (this.settings.writeFrontmatter) {
        for (const path of paths) await this.writeFrontmatterSummary(path);
      }
      new import_obsidian3.Notice(`\u5DF2\u7ED3\u675F ${sessions.length} \u4E2A\u5199\u4F5C\u533A\u6BB5`);
    } catch (error) {
      console.error("InkTrace: \u7ED3\u675F\u5199\u4F5C\u540E\u4FDD\u5B58\u7B14\u8BB0\u5931\u8D25", error);
      new import_obsidian3.Notice("InkTrace \u5199\u4F5C\u8BB0\u5F55\u5DF2\u4FDD\u5B58\uFF0C\u4F46\u7B14\u8BB0\u6216\u5C5E\u6027\u5199\u5165\u5931\u8D25");
    }
  }
  async saveOpenNotes(paths) {
    for (const leaf of this.app.workspace.getLeavesOfType("markdown")) {
      const view = leaf.view;
      if (view instanceof import_obsidian3.MarkdownView && view.file && paths.has(view.file.path)) await view.save();
    }
  }
  queueFrontmatterSummary(filePath) {
    void this.writeFrontmatterSummary(filePath).catch(() => {
    });
  }
  async writeFrontmatterSummary(filePath) {
    const file = this.app.vault.getAbstractFileByPath(filePath);
    if (!isMarkdownFile(file) || this.isExcluded(filePath)) return;
    await this.queuePropertyWrite(file, { updateSummary: true });
  }
  async markComplete(file) {
    if (this.completionWrites.has(file)) return;
    this.completionWrites.add(file);
    try {
      await this.queuePropertyWrite(file, { markComplete: true });
      if (!isNoteCompleted(this.app.metadataCache.getFileCache(file)?.frontmatter)) this.completedBeforeCache.add(file);
      new import_obsidian3.Notice(`\u5DF2\u6807\u8BB0\u5B8C\u6210\uFF1A${file.basename}`);
    } catch (error) {
      new import_obsidian3.Notice(`\u6807\u8BB0\u5B8C\u6210\u5931\u8D25\uFF1A${file.basename}`);
    } finally {
      this.completionWrites.delete(file);
      this.refreshViews();
    }
  }
  scheduleSave() {
    if (this.saveTimer) return;
    this.saveTimer = window.setTimeout(async () => {
      this.saveTimer = null;
      await this.persistData();
    }, 1e3);
  }
  getVisibleSessions(rangeStart, rangeEnd) {
    const visible = [];
    for (const session of this.data.sessions) {
      const firstEdit = Date.parse(session.start);
      const lastEdit = Date.parse(session.lastActivityAt || session.start);
      const start = Math.max(firstEdit, rangeStart);
      const end = Math.min(lastEdit, rangeEnd);
      if (!(start <= end) || this.isExcluded(session.filePath)) continue;
      const activeSeconds = firstEdit === lastEdit ? session.activeSeconds : session.activeSeconds * (end - start) / (lastEdit - firstEdit);
      visible.push({ session, start, end, activeSeconds });
    }
    return visible;
  }
  getFileSystemDates(file) {
    return {
      created: parseStoredDate(file.stat.ctime, this.settings)?.format("YYYY-MM-DD") ?? null,
      modified: parseStoredDate(file.stat.mtime, this.settings)?.format("YYYY-MM-DD") ?? null
    };
  }
  getHeatmapDateSource(file) {
    const path = normalizeExcludedPath(file.path);
    const folders = excludedPathList(this.settings.excludedFolders).map(normalizeExcludedPath);
    return this.settings.heatmapDateSources.filter((entry) => {
      const rule = normalizeExcludedPath(entry.path);
      return rule === path || folders.includes(rule) && path.startsWith(`${rule}/`);
    }).sort((a, b) => normalizeExcludedPath(b.path).length - normalizeExcludedPath(a.path).length)[0];
  }
  getHeatmapDates(file, onFallback) {
    if (!this.isExcluded(file.path)) return this.getNoteDates(file);
    const dates = this.getFileSystemDates(file);
    const source = this.getHeatmapDateSource(file);
    if (!source) return dates;
    const properties = this.app.metadataCache.getFileCache(file)?.frontmatter;
    for (const kind of ["created", "modified"]) {
      const field = source[kind];
      if (!field) continue;
      const value = properties?.[field];
      const date = typeof value === "string" || value instanceof Date ? parseStoredDate(value, this.settings) : null;
      if (date) dates[kind] = date.format("YYYY-MM-DD");
      else onFallback?.(field, value, dates[kind]);
    }
    return dates;
  }
  notifyHeatmapDateFallbacks(source) {
    const failures = [];
    for (const file of this.app.vault.getMarkdownFiles()) {
      if (!this.isExcluded(file.path) || this.getHeatmapDateSource(file) !== source) continue;
      this.getHeatmapDates(file, (field, value, fallback) => failures.push({ path: file.path, field, value, fallback }));
    }
    if (!failures.length) {
      new import_obsidian3.Notice(`\u5DF2\u5E94\u7528\u300C${source.path}\u300D\u7684\u65E5\u671F\u6765\u6E90\u3002`);
      return;
    }
    const message = document.createDocumentFragment();
    message.createEl("strong", { text: `\u5DF2\u5E94\u7528\u65E5\u671F\u6765\u6E90\uFF0C${failures.length} \u9879\u65E5\u671F\u56DE\u9000\u4E3A\u6587\u4EF6\u7CFB\u7EDF\u65F6\u95F4` });
    const list = message.createDiv({ cls: "inktrace-date-fallback-list" });
    for (const { path, field, value, fallback } of failures) {
      const detail = list.createDiv({ cls: "inktrace-date-fallback-item" });
      detail.createEl("strong", { text: path });
      const raw = value == null || value === "" ? "\u7F3A\u5931\u6216\u4E3A\u7A7A" : String(value);
      detail.createDiv({ text: `${field}\uFF1A${raw} \u2192 ${fallback ?? "\u65E0\u6709\u6548\u7CFB\u7EDF\u65E5\u671F"}` });
    }
    new import_obsidian3.Notice(message, 15e3);
  }
  getNoteDates(file, frontmatter = this.app.metadataCache.getFileCache(file)?.frontmatter) {
    const properties = frontmatter || {};
    const createdValues = [properties["date created"], properties.writing_started_at, properties.date_created, file.stat.ctime];
    const modifiedValues = [properties["date modified"], properties.writing_last_active_at, properties.date_modified, file.stat.mtime];
    const signature = JSON.stringify([createdValues, modifiedValues, this.settings.dateFormat, this.settings.dateWeekdayLanguage, this.settings.previousDateFormats]);
    const cached = this.noteDates.get(file);
    if (cached?.signature === signature) return cached;
    const firstValidDate = (values) => {
      for (const value of values) {
        const date = parseStoredDate(value, this.settings, { allowWeekdayMismatch: true });
        if (date) return date.format("YYYY-MM-DD");
      }
      return null;
    };
    const result = { signature, created: firstValidDate(createdValues), modified: firstValidDate(modifiedValues) };
    this.noteDates.set(file, result);
    return result;
  }
  getSummaryTags(cache) {
    return [...new Set((cache ? (0, import_obsidian3.getAllTags)(cache) || [] : []).map((tag) => tag.toLowerCase()))].sort();
  }
  includesInVaultSummary(path) {
    return this.settings.includeExcludedInVaultSummary || !this.isExcluded(path);
  }
  includesInHeatmap(path) {
    return !this.isHeatmapPathExcluded(path) && (this.settings.includeExcludedInHeatmap || !this.isExcluded(path));
  }
  isHeatmapPathExcluded(path) {
    const normalized = normalizeExcludedPath(path);
    if (excludedPathList(this.settings.heatmapExcludedFiles).some((value) => normalizeExcludedPath(value) === normalized)) return true;
    const hiddenFolders = excludedPathList(this.settings.heatmapExcludedFolders).map(normalizeExcludedPath).filter(Boolean);
    if (!hiddenFolders.length) return false;
    const excludedFolders = excludedPathList(this.settings.excludedFolders).map(normalizeExcludedPath);
    return hiddenFolders.some((folder) => excludedFolders.includes(folder) && (normalized === folder || normalized.startsWith(`${folder}/`)));
  }
  getVaultSummary() {
    let firstDate = null;
    const tags = /* @__PURE__ */ new Set();
    const files = this.app.vault.getMarkdownFiles().filter((file) => this.includesInVaultSummary(file.path));
    for (const file of files) {
      const { created } = this.getNoteDates(file);
      if (created && (!firstDate || created < firstDate)) firstDate = created;
      const fileTags = this.getSummaryTags(this.app.metadataCache.getFileCache(file));
      this.summaryFileTags.set(file, fileTags.join("\n"));
      for (const tag of fileTags) tags.add(tag);
    }
    return { firstDate, noteCount: files.length, tagCount: tags.size };
  }
  getHeatmapActivity() {
    const createDay = () => ({ created: /* @__PURE__ */ new Set(), edited: /* @__PURE__ */ new Set(), seconds: 0, sessions: 0 });
    if (!this.heatmapMetadataActivity) {
      this.heatmapMetadataActivity = /* @__PURE__ */ new Map();
      this.heatmapFileDates = /* @__PURE__ */ new WeakMap();
      for (const file of this.app.vault.getMarkdownFiles()) {
        const excluded = this.isExcluded(file.path);
        if (this.isHeatmapPathExcluded(file.path) || excluded && !this.settings.includeExcludedInHeatmap) continue;
        const dates = this.getHeatmapDates(file);
        this.heatmapFileDates.set(file, dates);
        const { created, modified } = dates;
        for (const [date, type] of [[created, "created"], [modified, "edited"]]) {
          if (!date) continue;
          const day = this.heatmapMetadataActivity.get(date) ?? createDay();
          day[type].add(file.path);
          this.heatmapMetadataActivity.set(date, day);
        }
      }
    }
    const activity = new Map(this.heatmapMetadataActivity);
    const sessionDays = /* @__PURE__ */ new Set();
    const getSessionDay = (date) => {
      const existing = activity.get(date);
      if (existing && sessionDays.has(date)) return existing;
      const day = existing ? { created: new Set(existing.created), edited: new Set(existing.edited), seconds: 0, sessions: 0 } : createDay();
      activity.set(date, day);
      sessionDays.add(date);
      return day;
    };
    for (const session of this.data.sessions) {
      if (this.isExcluded(session.filePath) || this.isHeatmapPathExcluded(session.filePath)) continue;
      const start = Date.parse(session.start);
      if (!Number.isFinite(start)) continue;
      const lastEdit = Date.parse(session.lastActivityAt || session.start);
      const end = Number.isFinite(lastEdit) ? Math.max(start, lastEdit) : start;
      const activeSeconds = Math.max(0, Number(session.activeSeconds) || 0);
      const firstDay = beijingDayStart(start);
      for (let dayStart = firstDay; dayStart <= end; dayStart += DAY_MS) {
        const date = new Date(dayStart + BEIJING_OFFSET_MS).toISOString().slice(0, 10);
        const day = getSessionDay(date);
        day.edited.add(session.filePath);
        day.sessions++;
        const overlap = Math.max(0, Math.min(end, dayStart + DAY_MS) - Math.max(start, dayStart));
        day.seconds += end === start ? activeSeconds : activeSeconds * overlap / (end - start);
      }
    }
    return activity;
  }
  updateHeatmapMetadataForFile(file) {
    if (!this.heatmapMetadataActivity || !this.includesInHeatmap(file.path)) return false;
    const previous = this.heatmapFileDates.get(file);
    const current = this.getHeatmapDates(file);
    if (previous?.created === current.created && previous.modified === current.modified) return false;
    const removePath = (date, type) => {
      if (!date) return;
      const day = this.heatmapMetadataActivity?.get(date);
      if (!day) return;
      day[type].delete(file.path);
      if (!day.created.size && !day.edited.size && !day.sessions && !day.seconds) this.heatmapMetadataActivity?.delete(date);
    };
    const addPath = (date, type) => {
      if (!date) return;
      const day = this.heatmapMetadataActivity?.get(date) ?? { created: /* @__PURE__ */ new Set(), edited: /* @__PURE__ */ new Set(), seconds: 0, sessions: 0 };
      day[type].add(file.path);
      this.heatmapMetadataActivity?.set(date, day);
    };
    removePath(previous?.created ?? null, "created");
    removePath(previous?.modified ?? null, "edited");
    addPath(current.created, "created");
    addPath(current.modified, "edited");
    this.heatmapFileDates.set(file, current);
    return true;
  }
  async refreshTimelineData() {
    const operation = this.frontmatterWriteQueue.then(async () => {
      const existingPaths = new Set(this.app.vault.getMarkdownFiles().map((file) => file.path));
      if (this.removeSessions((path) => !existingPaths.has(path)) || this.saveTimer !== null) await this.persistData();
      this.heatmapMetadataActivity = null;
      if (this.settings.writeFrontmatter) {
        for (const file of this.app.vault.getMarkdownFiles()) {
          if (this.isExcluded(file.path)) continue;
          const properties = this.app.metadataCache.getFileCache(file)?.frontmatter;
          if (!properties || !this.needsDateNormalization(properties)) continue;
          try {
            await this.normalizeNoteDates(file);
          } catch (error) {
            console.error("InkTrace date refresh failed", file.path, error);
          }
        }
      }
    });
    this.frontmatterWriteQueue = operation.catch((error) => console.error("InkTrace refresh failed", error));
    await operation;
    this.refreshViews();
  }
  getStats(sessions) {
    const notes = new Set(sessions.map(({ session }) => session.filePath));
    const activeDays = /* @__PURE__ */ new Set();
    for (const { start, end } of sessions) {
      for (let day = beijingDayStart(start); day <= end; day += DAY_MS) activeDays.add(day);
    }
    return {
      totalSeconds: sessions.reduce((total, session) => total + session.activeSeconds, 0),
      noteCount: notes.size,
      sessionCount: sessions.length,
      activeDays: activeDays.size
    };
  }
  getPendingNotes() {
    const paths = new Set(this.data.sessions.map((session) => session.filePath));
    const pending = [];
    for (const path of paths) {
      const file = this.app.vault.getAbstractFileByPath(path);
      if (!isMarkdownFile(file) || this.isExcluded(path)) continue;
      const frontmatter = this.app.metadataCache.getFileCache(file)?.frontmatter || {};
      const cachedCompletion = isNoteCompleted(frontmatter);
      if (cachedCompletion) this.completedBeforeCache.delete(file);
      const completed = this.completedBeforeCache.has(file) || cachedCompletion;
      this.lastCompletionState.set(file, completed);
      if (completed) continue;
      const sessions = this.data.sessions.filter((session) => session.filePath === path);
      pending.push({
        file,
        lastActivityAt: sessions.reduce((latest, session) => new Date(session.lastActivityAt) > new Date(latest) ? session.lastActivityAt : latest, sessions[0].lastActivityAt),
        totalSeconds: sessions.reduce((total, session) => total + session.activeSeconds, 0)
      });
    }
    return pending.sort((a, b) => Date.parse(b.lastActivityAt) - Date.parse(a.lastActivityAt));
  }
  refreshViews() {
    if (this.viewRefreshTimer) {
      window.clearTimeout(this.viewRefreshTimer);
      this.viewRefreshTimer = null;
    }
    this.updateStatusCountdown();
    for (const view of this.timelineViews) view.render();
  }
  scheduleViewRefresh() {
    if (this.viewRefreshTimer || !this.timelineViews.size) return;
    this.viewRefreshTimer = window.setTimeout(() => {
      this.viewRefreshTimer = null;
      this.refreshViews();
    }, 250);
  }
  refreshOverviewViews() {
    for (const view of this.timelineViews) if (!view.notePath) view.render();
  }
  setSharedHeatmapState(state) {
    if (state.period !== void 0) {
      this.heatmapPeriod = state.period;
    }
    if (state.metric !== void 0) this.heatmapMetric = state.metric;
    if (state.day !== void 0) this.heatmapSelectedDay = state.day;
    this.refreshOverviewViews();
    void this.saveSettings();
  }
  refreshHeatmap() {
    this.heatmapMetadataActivity = null;
    this.refreshOverviewViews();
  }
  async openFile(path, newTab = false) {
    const file = this.app.vault.getAbstractFileByPath(path);
    if (isMarkdownFile(file)) {
      const workspace = this.app.workspace;
      const leaf = workspace.getLeaf(newTab ? "tab" : false);
      await (leaf.view.getViewType() === VIEW_TYPE_INKTRACE ? workspace.getLeaf("tab") : leaf).openFile(file);
    }
  }
  async exportData() {
    const json = JSON.stringify(this.data, null, 2);
    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `inktrace-${(/* @__PURE__ */ new Date()).toISOString().slice(0, 10)}.json`;
    anchor.click();
    URL.revokeObjectURL(url);
    new import_obsidian3.Notice("InkTrace \u6570\u636E\u5DF2\u5BFC\u51FA");
  }
};
