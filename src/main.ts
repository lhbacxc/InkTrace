import { Plugin, PluginSettingTab, Setting, ItemView, Modal, FuzzySuggestModal, Platform, Notice, MarkdownView, TFile, TFolder, setIcon, moment, parseYaml, stringifyYaml, getAllTags, getFrontMatterInfo } from 'obsidian';
import type { App, CachedMetadata, TextAreaComponent, TAbstractFile, WorkspaceLeaf } from 'obsidian';
import type {
  ExtraProperty, Frontmatter, HeatmapActivity, HeatmapDay, InternalMetadataCache, InternalPluginRegistry,
  NoteDates, SnapshotTime, WritingSession
} from './types';
import {
  DEFAULT_DATE_FORMAT, formatDateTime, formatPropertyDate, isValidDateFormat,
  normalizePropertyDate, parseStoredDate
} from './dates';
import { createHeatmapBars } from './heatmap-bars';
import { bindTextTooltips, closeWhiteTooltip, dismissWhiteTooltip, openWhiteTooltip, setTooltipText } from './hover-tooltip';
import { bindNoteTimelinePreview } from './note-timeline-preview';
import { PropertyInitializationModal } from './property-initialization';
import type { PropertyMapping } from './property-initialization';

const VIEW_TYPE_INKTRACE = 'inktrace-timeline-view';
const LEGACY_PROPERTIES = {
  writing_started_at: 'date created',
  writing_last_active_at: 'date modified',
  writing_completed_at: 'date completed',
  writing_total_seconds: 'writing time',
  writing_session_count: 'writing sessions',
  writing_status: 'writing status'
};
const WRITING_PROPERTIES = Object.values(LEGACY_PROPERTIES);
const DEFAULT_EXTRA_PROPERTIES: ExtraProperty[] = [{ name: 'tags', value: [] }, { name: 'aliases', value: [] }];
const DEFAULT_PROPERTY_ORDER = ['date created', 'date modified', 'tags', 'aliases', 'date completed', 'writing time', 'writing sessions', 'writing status'];
const DATE_PROPERTIES = ['date created', 'date modified', 'date completed'];
const INITIALIZATION_RULES = new Map<string, readonly [string, string]>([
  ['date created', ['创建时间', '读取初始化前的文件系统创建时间。']],
  ['date modified', ['修改时间', '读取初始化前的文件系统修改时间。']],
  ['date completed', ['完成时间', '留空。']],
  ['tags', ['标签', '使用已配置的默认标签，通常为空列表。']],
  ['aliases', ['别名', '使用已配置的默认别名，通常为空列表。']],
  ['writing time', ['写作时长', '使用 InkTrace 记录的累计时长。']],
  ['writing sessions', ['写作区段数', '使用 InkTrace 记录的区段数。']],
  ['writing status', ['写作状态', '留空。']]
] as const);
const DAY_MS = 86400000;
const BEIJING_OFFSET_MS = 8 * 3600000;
const TIMELINE_TODAY = 0;
const TIMELINE_RANGES = [TIMELINE_TODAY, 1, 3, 7, 30, 90, 365];
let ganttLabelSequence = 0;
const TIMELINE_THEMES = {
  system: '跟随 Obsidian',
  'native-purple': '原生紫',
  linear: '线性极简',
  forest: '林间绿',
  paper: '纸本日记',
  sea: '海盐蓝',
  amber: '琥珀夜',
  deepsea: '深海仪表',
  contrast: '黑白高对比',
  twilight: '暮紫星夜'
};
const HEATMAP_STYLES = {
  grid: { label: '平面热力图', icon: 'layout-grid' },
  bars: { label: '实色立体柱状图', icon: 'box' },
  hatched: { label: '斜纹立体柱状图', icon: 'layers' }
};
const TIMELINE_STYLES = { gantt: '甘特图', notes: '时间轴' };
const NOTE_TIMELINE_DATES = { modified: '最后修改时间', created: '创建时间' };
type TimelineStyle = keyof typeof TIMELINE_STYLES;
type NoteTimelineDate = keyof typeof NOTE_TIMELINE_DATES;
type OverviewChange = 'heatmap-style' | 'heatmap-filter' | 'heatmap-day' | 'timeline-style' | 'timeline-filter';
const SELECTION_SLIDE = { duration: 260, easing: 'cubic-bezier(.24,.75,.34,1.12)' };

function prefersReducedMotion(element: Element) {
  return Boolean(element.closest('[data-inktrace-reduced-motion]')
    || element.ownerDocument.defaultView?.matchMedia('(prefers-reduced-motion: reduce)').matches);
}

function applyReducedMotion(element: HTMLElement | undefined, reduce: boolean) {
  if (!element) return;
  element.toggleAttribute('data-inktrace-reduced-motion', reduce);
  if (reduce) {
    for (const animation of element.getAnimations({ subtree: true })) {
      if (animation.id.startsWith('inktrace-')) animation.cancel();
    }
  }
}

function createTimelineSelect(container: HTMLElement, label: string, cls = '') {
  const control = container.createSpan({ cls: ['inktrace-select-control', ...(cls ? [cls] : [])] });
  const select = control.createEl('select', { attr: { 'aria-label': label } });
  setIcon(control.createSpan({ cls: 'inktrace-select-chevron', attr: { 'aria-hidden': 'true' } }), 'chevron-down');
  return select;
}

function addDropdownIndicator(select: HTMLSelectElement) {
  if (!CSS.supports('appearance', 'base-select') || !CSS.supports('selector(::picker(select))')) return;
  const value = select.value;
  const options = Array.from(select.options);
  const list = select.createDiv({ cls: 'inktrace-picker-list' });
  list.append(...options);
  select.value = value;
  const indicator = list.createDiv({ cls: 'inktrace-picker-indicator', attr: { 'aria-hidden': 'true' } });
  let active: HTMLOptionElement | null = null;
  let movement: Animation | undefined;
  // The browser keeps ownership of focus, menu placement and option selection.
  const moveToOption = (event: Event) => {
    const option = (event.target as Element).closest<HTMLOptionElement>('option:not(:disabled)');
    if (!option || option === active || !select.matches(':open')) return;
    const previous = indicator.getBoundingClientRect();
    const row = option.getBoundingClientRect();
    movement?.cancel();
    indicator.style.top = `${row.top - list.getBoundingClientRect().top}px`;
    indicator.style.height = `${row.height}px`;
    list.classList.add('is-highlighted');
    const target = indicator.getBoundingClientRect();
    if (active && !prefersReducedMotion(select)) {
      movement = indicator.animate([
        { translate: `0 ${previous.top - target.top}px`, height: `${previous.height}px` },
        { translate: '0 0', height: `${target.height}px` }
      ], SELECTION_SLIDE);
      movement.id = 'inktrace-picker-slide';
    }
    active = option;
  };
  list.addEventListener('focusin', moveToOption);
  list.addEventListener('pointermove', moveToOption);
  list.addEventListener('focusout', (event) => {
    if (list.contains(event.relatedTarget as Node | null)) return;
    movement?.cancel();
    active = null;
    list.classList.remove('is-highlighted');
  });
}

function animateSwitch(element: HTMLElement | null | undefined) {
  if (!element || prefersReducedMotion(element)) return;
  for (const animation of element.getAnimations()) {
    if (animation.id === 'inktrace-switch') animation.cancel();
  }
  const animation = element.animate([
    { opacity: .62, translate: '0 4px', easing: 'cubic-bezier(.2,.7,.3,1)' },
    { opacity: 1, translate: '0 -.7px', offset: .78, easing: 'ease-out' },
    { opacity: 1, translate: '0 0' }
  ], 230);
  animation.id = 'inktrace-switch';
}

function revealTimeline(stage: HTMLElement, content: HTMLElement, previous: HTMLElement, fromRight: boolean) {
  previous.inert = true;
  previous.setAttribute('aria-hidden', 'true');
  for (const node of previous.querySelectorAll('[id]')) node.removeAttribute('id');
  previous.classList.add('inktrace-timeline-outgoing');
  stage.prepend(previous);
  const cover = fromRight ? 'inset(0 0 0 100%)' : 'inset(0 100% 0 0)';
  const timing = { duration: 390, easing: 'cubic-bezier(.22,.75,.32,1)' };
  const reveal = content.animate([{ clipPath: cover }, { clipPath: 'inset(0)' }], timing);
  reveal.id = 'inktrace-timeline-reveal';
  // Mask both layers at the same edge, even where the incoming chart is transparent.
  const conceal = previous.animate([{ clipPath: 'inset(0)' }, { clipPath: fromRight ? 'inset(0 100% 0 0)' : 'inset(0 0 0 100%)' }], timing);
  conceal.id = 'inktrace-timeline-conceal';
  void reveal.finished.then(() => previous.remove(), () => previous.remove());
}

function animateHeatmapSequence(content: HTMLElement, host: HTMLElement) {
  const viewport = host.getBoundingClientRect();
  const visible = (rect: DOMRect) => rect.bottom > viewport.top && rect.top < viewport.bottom;
  const plots = content.querySelectorAll<HTMLElement>('.inktrace-heatmap-calendar');
  const marks: { cell: Element; column: boolean; band: number }[] = [];
  for (const plot of plots) {
    if (!visible(plot.getBoundingClientRect())) continue;
    const scroll = plot.querySelector('.inktrace-heatmap-scroll')!.getBoundingClientRect();
    for (const cell of plot.querySelectorAll('.inktrace-heatmap-cell:not(.is-empty)')) {
      const bounds = cell.getBoundingClientRect();
      if (bounds.right <= scroll.left || bounds.left >= scroll.right || !visible(bounds)) continue;
      const band = Math.max(0, Math.min(7, Math.floor((bounds.left - scroll.left) / scroll.width * 8)));
      marks.push({ cell, column: cell.classList.contains('inktrace-heatmap-bar'), band });
    }
  }
  if (!marks.length) return;
  content.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 220, easing: 'ease-out' }).id = 'inktrace-heatmap-frame';
  for (const { cell, column, band } of marks) {
    const frames = column ? [
      { opacity: 0, scale: '1 .25' },
      { opacity: 1, scale: '1 1.035', offset: .84 },
      { opacity: 1, scale: '1 1' }
    ] : [
      { opacity: 0, translate: '0 7px', scale: '.96' },
      { opacity: 1, translate: '0 -.7px', scale: '1', offset: .84 },
      { opacity: 1, translate: '0 0', scale: '1' }
    ];
    cell.animate(frames, { duration: 285, delay: 35 + band * 26, easing: 'cubic-bezier(.22,.75,.32,1)', fill: 'backwards' }).id = 'inktrace-heatmap-mark';
  }
}

function addSegmentIndicator(group: HTMLElement) {
  const index = Array.from(group.querySelectorAll('button')).findIndex((button) => button.getAttribute('aria-pressed') === 'true');
  if (index < 0) return;
  const indicator = group.createSpan({ cls: 'inktrace-segment-indicator', attr: { 'aria-hidden': 'true' } });
  indicator.style.gridColumn = `${index + 1} / span 1`;
  group.prepend(indicator);
}

function readSegmentIndicators(host: HTMLElement) {
  return Array.from(host.querySelectorAll<HTMLElement>('.inktrace-segment-indicator'), (indicator) => {
    const group = indicator.parentElement!;
    const bounds = indicator.getBoundingClientRect();
    return {
      indicator,
      label: group.getAttribute('aria-label'),
      column: indicator.style.gridColumn,
      left: bounds.left - group.getBoundingClientRect().left,
      width: bounds.width,
      sliding: indicator.getAnimations().some((animation) => animation.playState === 'running')
    };
  });
}

function slideSegmentIndicators(host: HTMLElement, previous: ReturnType<typeof readSegmentIndicators>) {
  for (const next of readSegmentIndicators(host)) {
    const before = previous.find(({ label }) => label === next.label);
    if (!before?.width || !next.width || before.indicator === next.indicator) continue;
    if (before.column === next.column && !before.sliding) continue;
    next.indicator.animate([
      { translate: `${before.left - next.left}px 0`, width: `${before.width}px` },
      { translate: '0 0', width: `${next.width}px` }
    ], SELECTION_SLIDE).id = 'inktrace-segment-slide';
  }
}

function restoreControlFocus(host: HTMLElement, control: HTMLSelectElement | HTMLButtonElement, trustedChange = false) {
  if (!trustedChange && control.ownerDocument.activeElement !== control) return () => {};
  const label = control.getAttribute('aria-label');
  if (!label) return () => {};
  return () => host.querySelector<HTMLElement>(`[aria-label="${CSS.escape(label)}"]`)?.focus({ preventScroll: true });
}

type CachedNoteDates = NoteDates & { signature: string; timestamps: Record<NoteTimelineDate, number | null> };
const HEATMAP_TRANSPARENCY = [
  { key: 'heatmapHatchedTransparency', label: '斜纹柱面透明度', property: '--inktrace-hatched-transparency' },
  { key: 'heatmapSolidTransparency', label: '实色柱面透明度', property: '--inktrace-solid-transparency' }
] as const;
type HeatmapDateSource = { path: string; created: string; modified: string };
const DEFAULT_SETTINGS = {
  idleTimeoutMinutes: 5,
  trackingEnabled: true,
  writeFrontmatter: true,
  timelineDays: 90,
  timelineStyle: 'gantt' as TimelineStyle,
  noteTimelineDate: 'modified' as NoteTimelineDate,
  excludedFolders: '',
  excludedFiles: '',
  heatmapExcludedFiles: '',
  heatmapExcludedFolders: '',
  heatmapDateSources: [] as HeatmapDateSource[],
  includeExcludedInVaultSummary: true,
  includeExcludedInHeatmap: true,
  showIdleProgress: true,
  showStatusCountdown: true,
  statusCountdownStyle: 'progress',
  timelinePlacement: 'sidebar',
  timelineTheme: 'system',
  reduceMotion: false,
  heatmapPeriod: 'recent',
  heatmapStyle: 'bars' as keyof typeof HEATMAP_STYLES,
  heatmapFitWidth: true,
  heatmapHatchedTransparency: 60,
  heatmapSolidTransparency: 15,
  extraProperties: DEFAULT_EXTRA_PROPERTIES,
  propertyOrder: DEFAULT_PROPERTY_ORDER,
  dateFormat: DEFAULT_DATE_FORMAT,
  dateWeekdayLanguage: 'en',
  previousDateFormats: [] as string[],
  moveInlineTags: true
};

type InkTraceSettings = typeof DEFAULT_SETTINGS & { ganttZoom?: Record<number, { scale: number; center: number }>; ganttZoomLayoutVersion?: number };
type StoredData = { version?: number; settings?: Partial<InkTraceSettings>; sessions?: WritingSession[] };
type ScrollPosition = number | 'end';
type GanttViewport = { scale: number; center: number; top: number; automatic: boolean };
type TimelineSession = { session: WritingSession; start: number; end: number; activeSeconds: number };
const TIMELINE_PANELS = ['.inktrace-heatmap', '.inktrace-vault-summary', '.inktrace-live-panel', '.inktrace-pending-panel', '.inktrace-timeline-panel'];
type OpenNote = (path: string, newTab?: boolean) => Promise<void>;
type SnapshotMarkers = Map<string, { session: WritingSession; button: HTMLElement }[]>;
type HeatmapMetric = { name: string; label: string; value: (day: HeatmapDay) => number };
type HeatmapCalendar = {
  scroll: HTMLDivElement;
  resize?: (width: number) => void;
  updateActivity: (activity: HeatmapActivity, sharedMaximum?: number) => void;
};
type HeatmapCell = HTMLButtonElement | SVGGElement;
type BulkInitializationReport = { initialized: number; skipped: number; movedTags: number; failed: { path: string; error: string }[]; remaining: number };
type PropertyWriteOptions = { updateSummary?: boolean; markComplete?: boolean; moveTags?: boolean; mapping?: PropertyMapping };

function beijingDayStart(time: number) {
  return Math.floor((time + BEIJING_OFFSET_MS) / DAY_MS) * DAY_MS - BEIJING_OFFSET_MS;
}

function stripFrontmatter(content: string) {
  return String(content || '').replace(/\r\n/g, '\n')
    .replace(/^\uFEFF?---[ \t]*\n(?:[\s\S]*?\n)?---[ \t]*(?:\n|$)/, '')
    .replace(/^\n+|\n+$/g, '');
}

function formatDuration(seconds: number) {
  const totalSeconds = Math.round(seconds);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor(totalSeconds / 60) % 60;
  const remainder = totalSeconds % 60;
  return [hours && `${hours} 小时`, minutes && `${minutes} 分钟`,
    (remainder || !totalSeconds) && `${remainder} 秒`].filter(Boolean).join(' ');
}

function formatSessionDuration(session: Pick<WritingSession, 'activeSeconds' | 'editCount'>) {
  if (session.activeSeconds === 0 && session.editCount === 1) return '瞬时编辑';
  if (session.activeSeconds < 1) return '< 1 秒';
  return formatDuration(session.activeSeconds);
}

function formatTotalTime(seconds: number) {
  const total = Math.max(0, Math.round(seconds));
  return [Math.floor(total / 3600), Math.floor(total / 60) % 60, total % 60]
    .map((part) => String(part).padStart(2, '0')).join(':');
}

function hasProperty(properties: object, name: string) {
  return Object.prototype.hasOwnProperty.call(properties, name);
}

function isEmptyProperty(value: unknown) {
  return value == null || (typeof value === 'string' && !value.trim()) || (Array.isArray(value) && !value.length);
}

function readPropertyList(value: unknown, tags: boolean) {
  if (isEmptyProperty(value)) return [];
  const values = typeof value === 'string' ? (tags ? value.split(/[,\s]+/) : [value]) : value;
  if (!Array.isArray(values) || !values.every((entry): entry is string => typeof entry === 'string')) return null;
  return values.map((entry) => tags ? entry.trim().replace(/^#/, '') : entry.trim()).filter(Boolean);
}

function parsePropertyDefault(text: string): unknown {
  if (!text.trim()) return null;
  try { return JSON.parse(text); } catch { return text; }
}

function migratePropertyNames(properties: Frontmatter) {
  for (const [oldName, newName] of Object.entries(LEGACY_PROPERTIES)) {
    if (!hasProperty(properties, oldName)) continue;
    if (!hasProperty(properties, newName) || properties[newName] === null || properties[newName] === '') {
      let value = properties[oldName];
      if (newName === 'writing time' && typeof value === 'number') value = formatTotalTime(value);
      properties[newName] = value;
    }
    delete properties[oldName];
  }
}

function formatCountdown(milliseconds: number) {
  const totalSeconds = Math.max(0, Math.ceil(milliseconds / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

function isMarkdownFile(file: unknown): file is TFile {
  return file instanceof TFile && file.extension.toLowerCase() === 'md';
}

function noteName(path: string) {
  return (path.split('/').pop() ?? '').replace(/\.md$/i, '');
}

function isNoteCompleted(properties?: Frontmatter) {
  return properties?.['writing status'] === 'done' || properties?.writing_status === 'done' || properties?.status === 'done';
}

function normalizeExcludedPath(path: string) {
  const normalized = String(path).trim().replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\/+|\/+$/g, '');
  return Platform.isWin ? normalized.toLowerCase() : normalized;
}

function excludedPathList(value: string) {
  return String(value || '').split(/\r?\n/).map((path) => path.trim()).filter(Boolean);
}

class InkTracePathPicker extends FuzzySuggestModal<TAbstractFile> {
  declare items: TAbstractFile[];
  declare onSelect: (path: string) => void;

  constructor(app: App, items: TAbstractFile[], onSelect: (path: string) => void) {
    super(app);
    this.modalEl.addClass('inktrace-path-picker');
    this.items = items;
    this.onSelect = onSelect;
    this.setPlaceholder('搜索仓库中的路径');
  }

  getItems() { return this.items; }
  getItemText(item: TAbstractFile) { return item.path; }
  onChooseItem(item: TAbstractFile) { this.onSelect(item.path); }
}

function renderSnapshotDiff(parent: HTMLElement, previous: string, current: string) {
  const before = previous.replace(/\r\n/g, '\n').split('\n');
  const after = current.replace(/\r\n/g, '\n').split('\n');
  const append = (line: string, change = '') => parent.createDiv({
    cls: change ? `inktrace-diff-${change}` : '',
    text: `${change === 'added' ? '+' : change === 'removed' ? '−' : ' '} ${line}`
  });
  let start = 0;
  while (start < before.length && before[start] === after[start]) start++;
  if (start === before.length && start === after.length) {
    parent.createDiv({ text: '与上一份快照相比，内容无变化。' });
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
  // Bound the line comparison cost for large notes.
  if ((oldLines.length + 1) * (newLines.length + 1) <= 500000) {
    const columns = newLines.length + 1;
    const lengths = new Uint32Array((oldLines.length + 1) * columns);
    for (let i = oldLines.length - 1; i >= 0; i--) {
      for (let j = newLines.length - 1; j >= 0; j--) {
        const index = i * columns + j;
        lengths[index] = oldLines[i] === newLines[j] ? 1 + lengths[index + columns + 1]
          : Math.max(lengths[index + columns], lengths[index + 1]);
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
        append(oldLines[i++], 'removed');
      } else {
        append(newLines[j++], 'added');
      }
    }
  } else {
    for (const line of oldLines) append(line, 'removed');
    for (const line of newLines) append(line, 'added');
  }
  for (const line of before.slice(oldEnd)) append(line);
}

class InkTraceSnapshotModal extends Modal {
  declare plugin: InkTracePlugin;
  declare session: WritingSession;
  declare showNote?: () => void;

  constructor(plugin: InkTracePlugin, session: WritingSession, showNote?: () => void) {
    super(plugin.app);
    this.plugin = plugin;
    this.session = session;
    this.showNote = showNote;
    this.modalEl.addClass('inktrace-modal');
    this.modalEl.dataset.inktraceTheme = plugin.settings.timelineTheme;
    applyReducedMotion(this.modalEl, plugin.settings.reduceMotion);
    this.setTitle(noteName(session.filePath));
  }

  async onOpen() {
    const { session, contentEl } = this;
    contentEl.createEl('p', { text: `${formatDateTime(session.start)} 至 ${formatDateTime(session.lastActivityAt || session.start)} · ${formatSessionDuration(session)} · ${session.editCount} 次编辑` });
    if (this.showNote) {
      const button = contentEl.createEl('button', { text: '查看此笔记的全部写作区段' });
      button.addEventListener('click', () => { this.close(); this.showNote?.(); });
    }
    const status = contentEl.createEl('p', { text: '正在读取文件恢复快照…' });
    try {
      const history = (await this.plugin.readSnapshots(session.filePath)).sort((a, b) => a.ts - b.ts);
      if (this.plugin.snapshotModal !== this) return;
      const snapshots = this.plugin.matchSnapshots(session, history);
      if (!snapshots.length) {
        status.textContent = '该区段没有可用快照。';
        return;
      }
      const controls = contentEl.createDiv({ cls: 'inktrace-snapshot-controls' });
      const select = createTimelineSelect(controls, '快照时间');
      const label = controls.createEl('label');
      const showDiff = label.createEl('input', { type: 'checkbox' });
      showDiff.checked = true;
      label.createSpan({ text: '显示差异' });
      const lastEdit = Date.parse(session.lastActivityAt || session.start);
      for (const [index, snapshot] of snapshots.entries()) {
        select.createEl('option', {
          value: String(index), text: formatDateTime(snapshot.ts) + (snapshot.ts > lastEdit ? ' · 区段后保存' : '')
        });
      }
      addDropdownIndicator(select);
      const preview = contentEl.createDiv({ cls: 'inktrace-snapshot' });
      const renderPreview = () => {
        const snapshot = snapshots[Number(select.value)];
        const previous = history[history.indexOf(snapshot) - 1];
        preview.empty();
        if (showDiff.checked && previous) {
          status.textContent = `对比上一份快照 · ${formatDateTime(previous.ts)}`;
          renderSnapshotDiff(preview, previous.data, snapshot.data);
        } else {
          status.textContent = showDiff.checked ? '这是最早保留的快照，以下为原文。' : 'Obsidian 文件恢复 · 快照原文';
          preview.textContent = snapshot.data;
        }
      };
      const switchPreview = () => {
        renderPreview();
        animateSwitch(preview);
      };
      select.addEventListener('change', switchPreview);
      showDiff.addEventListener('change', switchPreview);
      renderPreview();
    } catch {
      status.textContent = '文件恢复快照当前不可读取。请检查核心插件「文件恢复」是否已启用。';
    }
  }

  onClose() {
    this.contentEl.empty();
    this.plugin.snapshotModal = null;
  }
}

class InkTraceView extends ItemView {
  declare plugin: InkTracePlugin;
  declare timeline?: InkTraceTimeline;

  constructor(leaf: WorkspaceLeaf, plugin: InkTracePlugin) {
    super(leaf);
    this.plugin = plugin;
  }

  getViewType() {
    return VIEW_TYPE_INKTRACE;
  }

  getDisplayText() {
    return 'InkTrace 时间线';
  }

  getIcon() {
    return 'clock-3';
  }

  async onOpen() {
    this.timeline = new InkTraceTimeline(this.contentEl, this.plugin, (path, newTab) => this.plugin.openFile(path, newTab));
    this.timeline.mount();
  }

  async onClose() {
    this.timeline?.unmount();
  }
}

class InkTraceModal extends Modal {
  declare plugin: InkTracePlugin;
  declare timeline?: InkTraceTimeline;

  constructor(plugin: InkTracePlugin) {
    super(plugin.app);
    this.plugin = plugin;
    this.containerEl.addClass('inktrace-modal-container');
    this.modalEl.addClass('inktrace-modal');
    this.modalEl.dataset.inktraceTheme = plugin.settings.timelineTheme;
    applyReducedMotion(this.modalEl, plugin.settings.reduceMotion);
    this.setTitle('InkTrace 时间线');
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
}

class InkTraceTimeline {
  declare textTooltips?: ReturnType<typeof bindTextTooltips>;
  declare host: HTMLElement;
  declare plugin: InkTracePlugin;
  declare openFile: OpenNote;
  declare showTitle: boolean;
  declare ganttViewports: Map<number, GanttViewport>;
  declare readGanttViewport?: () => GanttViewport | undefined;
  declare heatmapScrolls: Map<string, ScrollPosition>;
  declare overviewScroll: number;
  declare ganttResize?: ResizeObserver;
  declare ganttCleanup?: () => void;
  declare noteTimelineCleanup?: () => void;
  declare heatmapResize?: ResizeObserver;
  declare ganttHover?: HTMLDivElement | null;
  declare heatmapPanel?: { key: string; section: HTMLDivElement; calendar: HeatmapCalendar } | null;
  declare heatmapMeasuredMax?: number;
  declare heatmapPeriod?: string;
  declare heatmapMetric?: string;
  declare heatmapSelectedDay?: string;
  declare notePath?: string | null;
  declare renderedNotePath?: string | null;
  declare renderedTimelineRange?: number;
  declare timelineDayStart?: number;
  declare renderedHeatmapScrollKey?: string;
  declare revision?: number;
  declare liveRows: { session: WritingSession; state: HTMLSpanElement; fill: HTMLSpanElement }[];
  declare sessionColors: Map<string, string>;

  constructor(host: HTMLElement, plugin: InkTracePlugin, openFile: OpenNote, showTitle = true) {
    this.host = host;
    this.plugin = plugin;
    this.openFile = openFile;
    this.showTitle = showTitle;
    this.ganttViewports = new Map();
    this.heatmapScrolls = new Map();
    this.overviewScroll = 0;
  }

  mount() {
    this.plugin.timelineViews.add(this);
    this.applyTheme();
    applyReducedMotion(this.host, this.plugin.settings.reduceMotion);
    this.textTooltips = bindTextTooltips(this.host);
    this.render();
  }

  captureView() {
    const heatmapScrolls = new Map(this.heatmapScrolls);
    const heatmap = this.heatmapPanel?.calendar.scroll;
    if (heatmap?.clientWidth && this.renderedHeatmapScrollKey) {
      const max = heatmap.scrollWidth - heatmap.clientWidth;
      heatmapScrolls.set(this.renderedHeatmapScrollKey, max > 1 && heatmap.scrollLeft >= max - 2 ? 'end' : heatmap.scrollLeft);
    }
    const ganttViewports = new Map(this.ganttViewports);
    const gantt = this.readGanttViewport?.();
    if (gantt && this.renderedTimelineRange !== undefined) ganttViewports.set(this.renderedTimelineRange, gantt);
    const top = this.host.getBoundingClientRect().top;
    const panel = TIMELINE_PANELS.find((selector) => (this.host.querySelector(selector)?.getBoundingClientRect().bottom ?? 0) > top);
    const panelTop = panel ? this.host.querySelector(panel)?.getBoundingClientRect().top : undefined;
    return {
      heatmapPeriod: this.heatmapPeriod, heatmapMetric: this.heatmapMetric, heatmapSelectedDay: this.heatmapSelectedDay,
      heatmapScrolls, ganttViewports, panel, panelOffset: this.host.scrollTop > 0 && panelTop !== undefined ? panelTop - top : undefined
    };
  }

  restoreView(view: ReturnType<InkTraceTimeline['captureView']>) {
    this.heatmapPeriod = view.heatmapPeriod;
    this.heatmapMetric = view.heatmapMetric;
    this.heatmapSelectedDay = view.heatmapSelectedDay;
    this.heatmapScrolls = view.heatmapScrolls;
    this.ganttViewports = view.ganttViewports;
    this.overviewScroll = 0;
    this.render(true);
    const destination = view.panel && this.host.querySelector(view.panel);
    if (destination && view.panelOffset !== undefined) {
      this.host.scrollTop += destination.getBoundingClientRect().top - this.host.getBoundingClientRect().top - view.panelOffset;
    }
    this.overviewScroll = this.host.scrollTop;
  }

  applyTheme() {
    const theme = this.plugin.settings.timelineTheme;
    this.host.dataset.inktraceTheme = theme;
    if (this.ganttHover) this.ganttHover.dataset.inktraceTheme = theme;
    this.host.querySelectorAll<HTMLElement>('.inktrace-note-preview').forEach((preview) => { preview.dataset.inktraceTheme = theme; });
  }

  unmount() {
    this.ganttCleanup?.();
    this.noteTimelineCleanup?.();
    this.ganttResize?.disconnect();
    this.heatmapResize?.disconnect();
    this.hideGanttHover();
    this.textTooltips?.dispose();
    dismissWhiteTooltip(this.host);
    this.heatmapPanel = null;
    this.plugin.timelineViews.delete(this);
    delete this.host.dataset.inktraceTheme;
    this.host.removeAttribute('data-inktrace-reduced-motion');
    this.host.empty();
  }

  render(copyingView = false, change?: OverviewChange) {
    const motion = !copyingView && !prefersReducedMotion(this.host);
    const previousSegments = motion ? readSegmentIndicators(this.host) : [];
    const previousTimeline = motion && change === 'timeline-style'
      ? this.host.querySelector<HTMLElement>('.inktrace-timeline-stage > .inktrace-timeline-content:not(.inktrace-timeline-outgoing)')
      : null;
    const previousScroller = previousTimeline?.querySelector('.inktrace-gantt-scroll, .inktrace-note-timeline');
    const previousLeft = previousScroller?.scrollLeft ?? 0;
    const previousTop = previousScroller?.scrollTop ?? 0;
    const ganttViewport = this.readGanttViewport?.();
    if (!copyingView && ganttViewport && this.renderedTimelineRange !== undefined) {
      this.ganttViewports.set(this.renderedTimelineRange, ganttViewport);
    }
    this.readGanttViewport = undefined;
    this.ganttCleanup?.();
    this.ganttCleanup = undefined;
    this.noteTimelineCleanup?.();
    this.noteTimelineCleanup = undefined;
    this.ganttResize?.disconnect();
    this.heatmapResize?.disconnect();
    this.hideGanttHover();
    this.textTooltips?.hide();
    dismissWhiteTooltip(this.host);
    if (this.notePath && (this.plugin.isExcluded(this.notePath) || !isMarkdownFile(this.plugin.app.vault.getAbstractFileByPath(this.notePath)))) this.notePath = null;
    const range = this.plugin.settings.timelineDays;
    const rangeChanged = this.renderedTimelineRange !== range;
    const previousScroll = this.host.scrollTop;
    const samePage = this.renderedNotePath === this.notePath;
    const switchedPage = !copyingView && Boolean(this.host.firstElementChild) && !samePage;
    if (!copyingView && !this.renderedNotePath && this.host.firstElementChild) {
      this.overviewScroll = previousScroll;
      const heatmap = this.host.querySelector('.inktrace-heatmap-scroll');
      const rememberScroll = <Key extends string | number>(scroll: Element | null, positions: Map<Key, ScrollPosition>, key?: Key) => {
        if (!scroll?.clientWidth || key === undefined) return;
        const max = scroll.scrollWidth - scroll.clientWidth;
        if (scroll === heatmap && Math.abs(max - (this.heatmapMeasuredMax ?? max)) > 1) return;
        if (max <= 1) positions.delete(key);
        else positions.set(key, scroll.scrollLeft >= max - 2 ? 'end' : scroll.scrollLeft);
      };
      rememberScroll(heatmap, this.heatmapScrolls, this.renderedHeatmapScrollKey);
    }
    this.renderedTimelineRange = range;
    this.renderedNotePath = this.notePath;
    const revision = this.revision = (this.revision || 0) + 1;
    this.liveRows = [];
    this.sessionColors = this.buildSessionColors();
    this.host.empty();
    this.host.addClass('inktrace-layout');
    const container = this.host.createDiv({ cls: `inktrace-view${this.notePath ? '' : ' inktrace-overview'}` });
    if (switchedPage) animateSwitch(container);

    const header = container.createDiv({ cls: 'inktrace-header' });
    if (this.showTitle) header.createEl('h2', { text: this.notePath ? 'InkTrace' : '写作总览' });

    const actions = header.createDiv({ cls: 'inktrace-actions' });
    const refreshButton = actions.createEl('button', { text: '刷新' });
    refreshButton.addEventListener('click', () => {
      this.plugin.snapshotTimes.clear();
      void this.plugin.refreshTimelineData();
    });
    const exportButton = actions.createEl('button', { text: '导出 JSON' });
    exportButton.addEventListener('click', () => this.plugin.exportData());

    if (this.notePath) {
      const back = container.createEl('button', { text: '← 返回时间总览' });
      back.addEventListener('click', () => { this.notePath = null; this.render(); });
      const noteHeading = container.createDiv({ cls: 'inktrace-detail-heading' });
      noteHeading.createEl('h3', { text: noteName(this.notePath) });
      const open = noteHeading.createEl('button', { text: '打开原笔记' });
      open.addEventListener('click', () => { if (this.notePath) void this.openFile(this.notePath); });
      this.renderChronology(container, this.plugin.data.sessions.filter((session) => session.filePath === this.notePath), revision);
      this.host.scrollTop = samePage ? previousScroll : 0;
      return;
    }

    const tabButton = actions.createEl('button', { attr: { 'aria-label': '在新标签页打开', 'data-inktrace-tooltip': '在新标签页打开' } });
    setIcon(tabButton, 'external-link');
    tabButton.addEventListener('click', () => this.plugin.openTimelineTab(this));
    this.renderHeatmap(container, change);
    this.renderVaultSummary(container);
    this.renderLivePanel(container);
    this.renderPendingNotes(container);

    const timeline = container.createDiv({ cls: 'inktrace-timeline-panel' });
    const timelineHeader = timeline.createDiv({ cls: 'inktrace-timeline-heading' });
    timelineHeader.createEl('h3', { text: '写作时间线' });
    const { timelineStyle, noteTimelineDate } = this.plugin.settings;
    const styles = timelineHeader.createDiv({ cls: 'inktrace-segmented-control', attr: { role: 'group', 'aria-label': '写作时间线视图' } });
    for (const style of Object.keys(TIMELINE_STYLES) as TimelineStyle[]) {
      const button = styles.createEl('button', {
        text: TIMELINE_STYLES[style],
        attr: { type: 'button', 'aria-pressed': String(style === timelineStyle) }
      });
      button.addEventListener('click', () => {
        if (style === this.plugin.settings.timelineStyle) return;
        this.plugin.settings.timelineStyle = style;
        const restoreFocus = button.ownerDocument.activeElement === button;
        this.plugin.refreshOverviewViews('timeline-style');
        if (restoreFocus) this.host.querySelector<HTMLButtonElement>('.inktrace-timeline-heading [aria-pressed="true"]')?.focus({ preventScroll: true });
        void this.plugin.saveSettings();
      });
    }
    addSegmentIndicator(styles);
    const toolbar = timelineHeader.createDiv({ cls: 'inktrace-toolbar' });
    const rangeGroup = toolbar.createDiv({ cls: 'inktrace-range-group' });
    rangeGroup.createSpan({ text: range === TIMELINE_TODAY ? '显示' : '显示最近' });
    const select = createTimelineSelect(rangeGroup, '写作时间线范围', 'inktrace-range-control');
    TIMELINE_RANGES.forEach((value) => {
      const text = value === TIMELINE_TODAY ? '当天' : `${value} 天`;
      select.createEl('option', { text, value: String(value) }).selected = range === value;
    });
    addDropdownIndicator(select);
    select.addEventListener('change', (event) => {
      const restoreFocus = restoreControlFocus(this.host, select, event.isTrusted);
      this.plugin.settings.timelineDays = Number(select.value);
      this.plugin.refreshOverviewViews('timeline-filter');
      restoreFocus();
      void this.plugin.saveSettings();
    });
    if (timelineStyle === 'notes') {
      const dateSelect = createTimelineSelect(toolbar, '时间轴日期依据');
      for (const key of Object.keys(NOTE_TIMELINE_DATES) as NoteTimelineDate[]) {
        dateSelect.createEl('option', { text: NOTE_TIMELINE_DATES[key], value: key }).selected = noteTimelineDate === key;
      }
      addDropdownIndicator(dateSelect);
      dateSelect.addEventListener('change', (event) => {
        this.plugin.settings.noteTimelineDate = dateSelect.value as NoteTimelineDate;
        const restoreFocus = restoreControlFocus(this.host, dateSelect, event.isTrusted);
        this.plugin.refreshOverviewViews('timeline-filter');
        restoreFocus();
        void this.plugin.saveSettings();
      });
    }

    const now = Date.now();
    this.timelineDayStart = beijingDayStart(now);
    const rangeStart = range === TIMELINE_TODAY ? this.timelineDayStart : now - range * DAY_MS;
    const sessions = this.plugin.getVisibleSessions(rangeStart, now);
    const stats = this.plugin.getStats(sessions);
    const statGrid = timeline.createDiv({ cls: 'inktrace-stat-grid' });
    this.addStat(statGrid, '累计写作', formatDuration(stats.totalSeconds));
    this.addStat(statGrid, '活跃笔记', `${stats.noteCount} 篇`);
    this.addStat(statGrid, '写作区段', `${stats.sessionCount} 段`);
    this.addStat(statGrid, '活跃日期', `${stats.activeDays} 天`);

    const stage = timeline.createDiv({ cls: 'inktrace-timeline-stage' });
    const content = stage.createDiv({ cls: 'inktrace-timeline-content' });
    if (timelineStyle === 'notes') {
      this.renderNoteTimeline(content, noteTimelineDate, rangeStart, now);
    } else if (sessions.length) {
      this.renderGantt(content, sessions, revision, rangeStart, range);
    } else {
      content.createDiv({
        cls: 'inktrace-empty',
        text: '所选日期内没有写作记录。'
      });
    }
    if (previousTimeline) {
      for (const animation of previousTimeline.getAnimations()) animation.cancel();
      revealTimeline(stage, content, previousTimeline, timelineStyle === 'notes');
      if (previousScroller) {
        previousScroller.scrollLeft = previousLeft;
        previousScroller.scrollTop = previousTop;
      }
    }
    if (change === 'timeline-filter') animateSwitch(content);
    if (change === 'timeline-filter' && rangeChanged) animateSwitch(statGrid);
    this.host.scrollTop = this.overviewScroll;
    if (motion && change === 'heatmap-style') {
      const heatmap = this.heatmapPanel?.section.querySelector<HTMLElement>('.inktrace-heatmap-content');
      if (heatmap) animateHeatmapSequence(heatmap, this.host);
    }
    if (previousSegments.length) slideSegmentIndicators(this.host, previousSegments);
  }

  renderNoteTimeline(container: HTMLElement, kind: NoteTimelineDate, rangeStart: number, rangeEnd: number) {
    const notes: { file: TFile; timestamp: number }[] = [];
    for (const file of this.plugin.app.vault.getMarkdownFiles()) {
      if (this.plugin.isExcluded(file.path)) continue;
      const timestamp = this.plugin.getNoteDates(file).timestamps[kind];
      if (timestamp !== null && timestamp >= rangeStart && timestamp <= rangeEnd) notes.push({ file, timestamp });
    }
    notes.sort((a, b) => b.timestamp - a.timestamp || a.file.path.localeCompare(b.file.path));
    if (!notes.length) {
      container.createDiv({ cls: 'inktrace-empty', text: `所选范围内没有${kind === 'created' ? '创建' : '修改'}的笔记。` });
      return;
    }

    container.createDiv({ cls: 'inktrace-note-timeline-summary', text: `${notes.length} 篇笔记 · 北京时间` });
    const timeline = container.createDiv({ cls: 'inktrace-note-timeline', attr: { role: 'region', 'aria-label': '笔记时间轴' } });
    let currentDay = '';
    let list: HTMLOListElement | undefined;
    for (const { file, timestamp } of notes) {
      const date = formatDateTime(timestamp);
      const day = date.slice(0, 10);
      if (!list || day !== currentDay) {
        currentDay = day;
        const group = timeline.createEl('section', { cls: 'inktrace-note-timeline-day' });
        group.createEl('h4').createEl('time', { text: day, attr: { datetime: day } });
        list = group.createEl('ol', { attr: { role: 'list' } });
      }
      const item = list.createEl('li');
      const button = item.createEl('button', {
        cls: 'inktrace-note-timeline-entry',
        attr: { type: 'button', 'data-note-path': file.path }
      });
      button.createSpan({ cls: 'inktrace-visually-hidden', text: `在新标签页打开 ${file.path} · ${date}` });
      button.createEl('time', { text: date.slice(11, 19), attr: { datetime: new Date(timestamp).toISOString() } });
      button.createSpan({ cls: 'inktrace-note-timeline-name', text: file.basename });
      button.addEventListener('click', () => void this.openFile(file.path, true));
    }
    this.noteTimelineCleanup = bindNoteTimelinePreview(timeline, this.plugin.app, this.host);
  }

  renderVaultSummary(container: HTMLElement) {
    const today = moment().utcOffset(480);
    const { firstDate, noteCount, tagCount } = this.plugin.getVaultSummary();
    const summary = container.createDiv({ cls: 'inktrace-vault-summary' });
    summary.createEl('h3', { text: '仓库概况' });
    const weekday = ['日', '一', '二', '三', '四', '五', '六'][today.day()];
    const date = summary.createDiv();
    date.createSpan({ text: '今天是 ' });
    date.createEl('strong', { text: `${today.format('YYYY 年 M 月 D 日')}，星期${weekday}` });
    date.createSpan({ cls: 'inktrace-vault-year-day', text: `，今年第 ${today.dayOfYear()} 天。` });
    const days = firstDate ? 1 + (Date.parse(`${today.format('YYYY-MM-DD')}T00:00:00Z`) - Date.parse(`${firstDate}T00:00:00Z`)) / DAY_MS : 0;
    const vault = summary.createDiv();
    vault.createSpan({ text: '你已使用 Obsidian ' });
    vault.createEl('strong', { text: `${Math.max(0, days)} 天` });
    vault.createSpan({ text: '，共有 ' });
    vault.createEl('strong', { text: `${noteCount} 篇笔记` });
    vault.createSpan({ text: '、' });
    vault.createEl('strong', { text: `${tagCount} 个不同标签` });
    vault.createSpan({ text: '。' });
  }

  renderHeatmap(container: HTMLElement, change?: OverviewChange) {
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
    const metrics: HeatmapMetric[] = [
      { name: 'active', label: '活跃笔记', value: (day) => new Set([...day.created, ...day.edited]).size },
      { name: 'created', label: '新增笔记', value: (day) => day.created.size },
      { name: 'edited', label: '编辑笔记', value: (day) => day.edited.size },
      { name: 'time', label: '写作时长', value: (day) => day.seconds },
      { name: 'sessions', label: '写作区段', value: (day) => day.sessions }
    ];
    const period = this.plugin.settings.heatmapPeriod || 'recent';
    const recentPeriods: Partial<Record<string, number>> = { recent: 365, recent180: 180, recent90: 90, recent30: 30 };
    const currentMonth = period === 'month';
    this.heatmapPeriod = currentMonth || period === 'all' || recentPeriods[period] || years.includes(Number(period)) ? period : 'recent';
    this.plugin.settings.heatmapPeriod = this.heatmapPeriod;
    const metric = metrics.find((entry) => entry.name === (this.plugin.heatmapMetric || this.heatmapMetric)) || metrics[0];
    this.heatmapMetric = metric.name;
    this.plugin.heatmapMetric = metric.name;
    this.heatmapSelectedDay = this.plugin.heatmapSelectedDay;
    const allTime = this.heatmapPeriod === 'all';
    const recentDays = recentPeriods[this.heatmapPeriod];
    const start = currentMonth ? Date.UTC(currentYear, todayDate.getUTCMonth(), 1)
      : allTime ? firstActivity : recentDays ? today - (recentDays - 1) * DAY_MS : Date.UTC(Number(this.heatmapPeriod), 0, 1);
    const end = currentMonth || allTime || recentDays ? today : Math.min(today, Date.UTC(Number(this.heatmapPeriod), 11, 31));
    const style = this.plugin.settings.heatmapStyle;
    const fitWidth = this.plugin.settings.heatmapFitWidth;
    const scrollKey = `${style}:${fitWidth}:${this.heatmapPeriod}`;
    const scrollPosition = this.heatmapScrolls.get(scrollKey);
    const cacheKey = `${scrollKey}:${metric.name}:${start}:${end}:${years.join(',')}`;
    this.renderedHeatmapScrollKey = scrollKey;
    if (this.heatmapPanel?.key === cacheKey) {
      const { section, calendar } = this.heatmapPanel;
      container.appendChild(section);
      calendar.updateActivity(activity);
      this.restoreHeatmapScroll(calendar, allTime ? scrollPosition ?? 0 : scrollPosition);
      if (change === 'heatmap-day') animateSwitch(section.querySelector<HTMLElement>('.inktrace-heatmap-detail'));
      return;
    }
    const section = container.createDiv({ cls: 'inktrace-heatmap' });
    section.classList.toggle('inktrace-heatmap-fit', fitWidth);
    for (const { key, property } of HEATMAP_TRANSPARENCY) {
      section.style.setProperty(property, String(this.plugin.settings[key] / 100));
    }
    const heading = section.createDiv({ cls: 'inktrace-heatmap-heading' });
    heading.createEl('h3', { text: '写作热力图' });
    const controls = heading.createDiv({ cls: 'inktrace-heatmap-controls' });
    const metricSelect = createTimelineSelect(controls, '热力图统计指标');
    for (const entry of metrics) metricSelect.createEl('option', { value: entry.name, text: entry.label }).selected = entry.name === metric.name;
    addDropdownIndicator(metricSelect);
    metricSelect.addEventListener('change', (event) => {
      const restoreFocus = restoreControlFocus(this.host, metricSelect, event.isTrusted);
      this.plugin.setSharedHeatmapState({ metric: metricSelect.value });
      restoreFocus();
    });
    const periodSelect = createTimelineSelect(controls, '热力图日期范围');
    periodSelect.createEl('option', { value: 'month', text: '当月' });
    for (const [value, days] of Object.entries(recentPeriods)) periodSelect.createEl('option', { value, text: `最近 ${days} 天` });
    periodSelect.createEl('option', { value: 'all', text: '全部时间' });
    for (const year of years) periodSelect.createEl('option', { value: String(year), text: `${year} 年` });
    periodSelect.value = this.heatmapPeriod;
    addDropdownIndicator(periodSelect);
    periodSelect.addEventListener('change', (event) => {
      const restoreFocus = restoreControlFocus(this.host, periodSelect, event.isTrusted);
      this.plugin.setSharedHeatmapState({ period: periodSelect.value });
      restoreFocus();
    });
    const styles = controls.createDiv({ cls: 'inktrace-segmented-control inktrace-icon-segments', attr: { role: 'group', 'aria-label': '热力图样式' } });
    for (const value of Object.keys(HEATMAP_STYLES) as (keyof typeof HEATMAP_STYLES)[]) {
      const { label, icon } = HEATMAP_STYLES[value];
      const button = styles.createEl('button', {
        attr: { type: 'button', 'aria-label': label, 'data-inktrace-tooltip': label, 'aria-pressed': String(value === style) }
      });
      setIcon(button, icon);
      button.addEventListener('click', () => {
        if (this.plugin.settings.heatmapStyle === value) return;
        const restoreFocus = restoreControlFocus(this.host, button);
        this.plugin.settings.heatmapStyle = value;
        this.plugin.refreshOverviewViews('heatmap-style');
        restoreFocus();
        void this.plugin.saveSettings();
      });
    }
    addSegmentIndicator(styles);
    const content = section.createDiv({ cls: 'inktrace-heatmap-content' });
    const calendar = allTime
      ? this.renderHeatmapYears(content, activity, metric, years, firstActivity, today, scrollPosition)
      : this.renderHeatmapCalendar(content, activity, metric, start, end, scrollPosition);
    this.heatmapPanel = { key: cacheKey, section, calendar };
    if (change === 'heatmap-filter') animateSwitch(content);
  }

  renderHeatmapYears(section: HTMLElement, activity: HeatmapActivity, metric: HeatmapMetric, years: number[], firstActivity: number, today: number, position?: ScrollPosition): HeatmapCalendar {
    const scroll = section.createDiv({ cls: ['inktrace-heatmap-scroll', 'inktrace-heatmap-years'] });
    const calendars = years.map((year) => {
      const row = scroll.createDiv({ cls: 'inktrace-heatmap-year', attr: { 'data-year': String(year) } });
      const openYear = (date?: string) => {
        this.plugin.setSharedHeatmapState({ day: date, period: String(year) });
      };
      const label = `查看 ${year} 年详情`;
      const heading = row.createEl('button', { cls: 'inktrace-heatmap-year-heading', attr: { type: 'button', 'aria-label': label, 'data-inktrace-tooltip': label } });
      heading.createSpan({ text: `${year} 年` });
      setIcon(heading.createSpan(), 'chevron-right');
      row.addEventListener('click', (event) => openYear((event.target as Element | null)?.closest<HeatmapCell>('.inktrace-heatmap-cell')?.dataset.date));
      return this.renderHeatmapCalendar(row, activity, metric, Math.max(firstActivity, Date.UTC(year, 0, 1)), Math.min(today, Date.UTC(year, 11, 31)), undefined, year);
    });
    const first = new Date(firstActivity).toISOString().slice(0, 10);
    this.renderHeatmapLegend(section, `${first} 至 ${new Date(today).toISOString().slice(0, 10)}`);
    const updateActivity = (next: HeatmapActivity) => {
      const maximum = [...next.entries()].reduce((max, [date, day]) => Date.parse(`${date}T00:00:00Z`) <= today ? Math.max(max, metric.value(day)) : max, 0);
      for (const calendar of calendars) calendar.updateActivity(next, maximum);
    };
    const layout: HeatmapCalendar = {
      scroll, updateActivity,
      resize: this.plugin.settings.heatmapFitWidth ? (width) => calendars.forEach((calendar) => calendar.resize?.(width - 4)) : undefined
    };
    updateActivity(activity);
    this.restoreHeatmapScroll(layout, position ?? 0);
    return layout;
  }

  renderHeatmapLegend(section: HTMLElement, rangeLabel: string) {
    const footer = section.createDiv({ cls: 'inktrace-heatmap-footer' });
    footer.createSpan({ cls: 'inktrace-heatmap-range', text: rangeLabel });
    const label = '颜色从浅到深表示活动量增加';
    const legend = footer.createDiv({ cls: 'inktrace-heatmap-legend', attr: { 'aria-label': label, 'data-inktrace-tooltip': label } });
    legend.createSpan({ text: '少' });
    for (let level = 0; level <= 4; level++) legend.createSpan({ cls: 'inktrace-heatmap-swatch', attr: { 'data-level': String(level) } });
    legend.createSpan({ text: '多' });
  }

  restoreHeatmapScroll({ scroll, resize }: HeatmapCalendar, position?: ScrollPosition) {
    const fit = () => {
      if (!resize || !scroll.clientWidth) return;
      const style = getComputedStyle(scroll);
      resize(scroll.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight));
    };
    const place = () => { scroll.scrollLeft = typeof position === 'number' ? position : scroll.scrollWidth; };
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

  renderHeatmapCalendar(section: HTMLElement, activity: HeatmapActivity, metric: HeatmapMetric, start: number, end: number, scrollPosition?: ScrollPosition, annualYear?: number): HeatmapCalendar {
    const empty: HeatmapDay = { created: new Set(), edited: new Set(), seconds: 0, sessions: 0 };
    let currentActivity = activity;
    const dayAt = (date: string) => currentActivity.get(date) || empty;
    const calendarStart = annualYear === undefined ? start : Date.UTC(annualYear, 0, 1);
    const initialWeekday = (new Date(calendarStart).getUTCDay() + 6) % 7;
    const offset = initialWeekday + Math.round((start - calendarStart) / DAY_MS);
    const days = Math.round((end - start) / DAY_MS) + 1;
    const annual = annualYear !== undefined;
    const layoutDays = annualYear === undefined ? days : Math.round((Date.UTC(annualYear + 1, 0, 1) - calendarStart) / DAY_MS);
    const weeks = Math.ceil((initialWeekday + layoutDays) / 7);
    const dates = Array.from({ length: days }, (_, index) => new Date(start + index * DAY_MS).toISOString().slice(0, 10));
    let maximumValue = 0;
    const rangeLabel = `${dates[0]} 至 ${dates.at(-1)}`;
    const calendar = section.createDiv({ cls: 'inktrace-heatmap-calendar' });
    const style = this.plugin.settings.heatmapStyle;
    const isBars = style !== 'grid';
    section.style.setProperty('--inktrace-heatmap-weeks', String(weeks));
    if (!isBars) {
      const weekdays = calendar.createDiv({ cls: 'inktrace-heatmap-weekdays', attr: { 'aria-hidden': 'true' } });
      weekdays.createSpan();
      for (const label of ['一', '', '三', '', '五', '', '日']) weekdays.createSpan({ text: label });
    }
    const scroll = calendar.createDiv({ cls: 'inktrace-heatmap-scroll' });
    const label = `${rangeLabel} · ${metric.label}`;
    const bars = isBars ? createHeatmapBars(scroll, weeks, label, style === 'hatched', Boolean(annual)) : null;
    const grid = bars?.root ?? scroll.createDiv({ cls: 'inktrace-heatmap-grid', attr: { role: 'group', 'aria-label': label } });
    if (!annual && (!this.heatmapSelectedDay || !dates.includes(this.heatmapSelectedDay))) {
      this.heatmapSelectedDay = this.plugin.heatmapSelectedDay || [...dates].reverse().find((date) => activity.has(date)) || dates.at(-1);
      this.plugin.heatmapSelectedDay = this.heatmapSelectedDay;
    }
    let selectedCell: HeatmapCell | undefined;
    const cells = new Map<string, HeatmapCell>();
    const columns = new Map<string, ReturnType<NonNullable<typeof bars>['createCell']>>();
    const months = new Map<number, string>();
    for (const [index, date] of dates.entries()) {
      const weekday = (offset + index) % 7;
      const week = Math.floor((offset + index) / 7) + 1;
      if (index === 0 || date.endsWith('-01')) months.set(week, `${Number(date.slice(5, 7))}月`);
      const column = bars?.createCell(week - 1, weekday, date);
      const cell = column?.cell ?? grid.createEl('button', { cls: 'inktrace-heatmap-cell', attr: { type: 'button', 'data-date': date } });
      if (column) columns.set(date, column);
      else {
        cell.style.gridColumn = String(week);
        cell.style.gridRow = String(weekday + 2);
      }
      cell.setAttribute('aria-pressed', String(!annual && date === this.heatmapSelectedDay));
      cell.tabIndex = !annual && date === this.heatmapSelectedDay ? 0 : -1;
      cells.set(date, cell);
      if (date === this.heatmapSelectedDay) selectedCell = cell;
    }
    for (const [week, label] of months) {
      if (bars) {
        bars.labelMonth(week - 1, label);
        continue;
      }
      const month = grid.createSpan({ cls: 'inktrace-heatmap-month', text: label });
      month.style.gridColumn = `${week} / span ${Math.min(3, weeks - week + 1)}`;
      month.style.gridRow = '1';
    }
    const paintCells = (nextActivity: HeatmapActivity, sharedMaximum?: number) => {
      currentActivity = nextActivity;
      maximumValue = sharedMaximum ?? dates.reduce((max, date) => Math.max(max, metric.value(dayAt(date))), 0);
      for (const [date, cell] of cells) {
        const day = dayAt(date);
        const value = metric.value(day);
        const ratio = maximumValue > 0 ? value / maximumValue : 0;
        const level = Math.ceil(ratio * 4);
        const activeCount = new Set([...day.created, ...day.edited]).size;
        const label = `${date} · 活跃 ${activeCount} 篇 · 新增 ${day.created.size} 篇 · 编辑 ${day.edited.size} 篇 · ${day.sessions} 个写作区段 · ${formatDuration(day.seconds)}`;
        if (cell.dataset.level !== String(level)) cell.dataset.level = String(level);
        const column = columns.get(date);
        column?.setValue(ratio);
        if (cell.getAttribute('aria-label') !== label) {
          cell.setAttribute('aria-label', label);
          setTooltipText(cell, label);
        }
      }
    };
    const eventCell = (event: Event) => (event.target as Element | null)?.closest<HeatmapCell>('.inktrace-heatmap-cell');
    if (annual) {
      return { scroll, updateActivity: paintCells, resize: bars?.resize };
    }
    this.renderHeatmapLegend(section, rangeLabel);
    const detail = section.createDiv({ cls: 'inktrace-heatmap-detail', attr: { 'aria-live': 'polite' } });
    const metricNotes = (date: string, day: HeatmapDay, name: string) => {
      if (name === 'created') return [...day.created];
      if (name === 'edited') return [...day.edited];
      if (name === 'active') return [...new Set([...day.created, ...day.edited])];
      const start = Date.parse(`${date}T00:00:00+08:00`);
      const end = start + DAY_MS;
      return [...new Set(this.plugin.data.sessions
        .filter((session) => !this.plugin.isExcluded(session.filePath) && !this.plugin.isHeatmapPathExcluded(session.filePath))
        .filter((session) => Date.parse(session.start) < end && Date.parse(session.lastActivityAt || session.start) >= start)
        .map((session) => session.filePath))];
    };
    const showDay = (date?: string) => {
      if (!date) return;
      dismissWhiteTooltip(detail);
      const day = dayAt(date);
      const notes = metricNotes(date, day, metric.name);
      detail.empty();
      detail.createEl('strong', { cls: 'inktrace-heatmap-day', text: date });
      const metrics = detail.createDiv({ cls: 'inktrace-heatmap-day-metrics' });
      const activeCount = new Set([...day.created, ...day.edited]).size;
      const allMetrics = [
        { name: 'active', label: '活跃', value: `${activeCount} 篇` },
        { name: 'created', label: '新增', value: `${day.created.size} 篇` },
        { name: 'edited', label: '编辑', value: `${day.edited.size} 篇` },
        { name: 'sessions', label: '区段', value: String(day.sessions) },
        { name: 'time', label: '写作', value: formatDuration(day.seconds) }
      ];
      const visibleMetrics = metric.name === 'active' ? allMetrics : allMetrics.filter((entry) => entry.name === metric.name);
      for (const { name, label, value } of visibleMetrics) {
        const item = metrics.createSpan({ cls: label === '写作' ? 'inktrace-heatmap-duration' : 'inktrace-heatmap-metric' });
        item.createSpan({ text: label });
        item.createEl('strong', { text: value });
        const paths = metricNotes(date, day, name);
        if (!paths.length) continue;
        item.tabIndex = 0;
        item.dataset.notePaths = paths.join('\n');
        setTooltipText(item, `${label} ${value}\n${item.dataset.notePaths}`);
      }
      if (!notes.length) return;
      const list = detail.createDiv({ cls: 'inktrace-heatmap-note-list' });
      list.createSpan({ text: '笔记' });
      for (const path of notes) {
        if (!isMarkdownFile(this.plugin.app.vault.getAbstractFileByPath(path))) {
          const note = list.createSpan({ text: noteName(path) });
          setTooltipText(note, `笔记路径\n${path}`);
          continue;
        }
        const button = list.createEl('button', {
          cls: 'inktrace-heatmap-note',
          text: noteName(path),
          attr: { type: 'button' }
        });
        button.createSpan({ cls: 'inktrace-visually-hidden', text: `，在新标签页打开 ${path}` });
        setTooltipText(button, `在新标签页打开\n${path}`);
        button.addEventListener('click', () => this.openFile(path, true));
      }
    };
    const updateActivity = (nextActivity: HeatmapActivity) => {
      paintCells(nextActivity);
      const nextCell = this.heatmapSelectedDay ? cells.get(this.heatmapSelectedDay) : undefined;
      if (nextCell !== selectedCell) {
        selectedCell?.setAttribute('aria-pressed', 'false');
        if (selectedCell) selectedCell.tabIndex = -1;
        selectedCell = nextCell;
        selectedCell?.setAttribute('aria-pressed', 'true');
        if (selectedCell) selectedCell.tabIndex = 0;
      }
      showDay(this.heatmapSelectedDay);
    };
    grid.addEventListener('mouseover', (event) => {
      const cell = eventCell(event);
      if (cell && !cell.contains((event as MouseEvent).relatedTarget as Node | null)) showDay(cell.dataset.date);
    });
    grid.addEventListener('mouseleave', () => showDay(this.heatmapSelectedDay));
    grid.addEventListener('focusin', (event) => {
      const date = (event.target as HTMLElement | null)?.dataset?.date;
      if (date) showDay(date);
    });
    const selectDay = (cell: HeatmapCell) => {
      const date = cell.dataset.date;
      if (!date) return;
      const hadFocus = cell.ownerDocument.activeElement === cell;
      this.plugin.setSharedHeatmapState({ day: date });
      if (hadFocus) cell.focus({ preventScroll: true });
    };
    grid.addEventListener('click', (event) => {
      const cell = eventCell(event);
      if (cell) selectDay(cell);
    });
    grid.addEventListener('keydown', (event) => {
      const movements: Partial<Record<string, number>> = { ArrowLeft: -7, ArrowRight: 7, ArrowUp: -1, ArrowDown: 1 };
      const { key } = event as KeyboardEvent;
      const movement = movements[key];
      const focusedCell = eventCell(event);
      const date = focusedCell?.dataset.date;
      if (!focusedCell || !date) return;
      if (bars && (key === 'Enter' || key === ' ')) {
        event.preventDefault();
        selectDay(focusedCell);
        return;
      }
      if (movement === undefined) return;
      event.preventDefault();
      const index = Math.max(0, Math.min(dates.length - 1, dates.indexOf(date) + movement));
      const cell = cells.get(dates[index]);
      if (cell) {
        selectDay(cell);
        cell.focus();
        if (bars) cell.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      }
    });
    updateActivity(activity);
    const layout = { scroll, updateActivity, resize: this.plugin.settings.heatmapFitWidth ? bars?.resize : undefined };
    this.restoreHeatmapScroll(layout, scrollPosition);
    return layout;
  }

  renderGantt(container: HTMLElement, sessions: TimelineSession[], revision: number, rangeStart: number, range: number) {
    const singleDate = range === TIMELINE_TODAY;
    const days = singleDate ? 1 : range;
    const span = days * DAY_MS;
    const rangeEnd = rangeStart + span;
    const heading = container.createDiv({ cls: 'inktrace-gantt-meta' });
    const firstDate = formatDateTime(rangeStart).slice(5, 10);
    const lastDate = formatDateTime(rangeEnd).slice(5, 10);
    heading.createSpan({ cls: 'inktrace-gantt-date-range', text: singleDate ? firstDate : `${firstDate} 至 ${lastDate}` });
    const legendLabel = heading.createSpan({
      cls: 'inktrace-visually-hidden',
      text: '笔记颜色图例',
      attr: { id: `inktrace-gantt-legend-label-${++ganttLabelSequence}` }
    });
    const legend = container.createDiv({ cls: 'inktrace-gantt-legend', attr: { role: 'group', 'aria-labelledby': legendLabel.id } });
    const label = heading.createSpan({
      cls: 'inktrace-visually-hidden',
      text: '写作区段甘特图',
      attr: { id: `inktrace-gantt-label-${++ganttLabelSequence}` }
    });
    const scroll = container.createDiv({
      cls: 'inktrace-gantt-scroll', attr: { tabindex: '0', role: 'region', 'aria-labelledby': label.id }
    });
    const chart = scroll.createDiv({ cls: 'inktrace-gantt' });
    const axis = chart.createDiv({ cls: 'inktrace-gantt-axis' });
    const plot = chart.createDiv({ cls: 'inktrace-gantt-plot' });
    const grid = plot.createDiv({ cls: 'inktrace-gantt-grid' });
    scroll.style.position = 'relative';
    const emptyViewport = scroll.createDiv({ cls: 'inktrace-gantt-empty-viewport' });
    emptyViewport.createSpan({ text: '当前视口暂无写作区段' });
    const emptyFitButton = emptyViewport.createEl('button', { text: '适应范围', attr: { type: 'button' } });
    emptyViewport.hidden = true;
    const offset = BEIJING_OFFSET_MS;
    const markers: SnapshotMarkers = new Map();
    const entries: {
      entry: HTMLDivElement; left: number; width: number; dayRight: number; visualEnd: number;
      minimumLabelWidth: number; fullLabelWidth: number; preferredLabelWidth: number; name: string; time: string;
    }[] = [];
    const laneHeight = 54;
    plot.style.setProperty('--inktrace-gantt-lane-height', `${laneHeight}px`);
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
      const entry = plot.createDiv({ cls: 'inktrace-gantt-entry' });
      entry.toggleClass('is-cross-day', crossesMidnight);
      const name = noteName(session.filePath);
      const startDate = formatDateTime(start);
      const endDate = formatDateTime(end);
      const endTime = end === firstMidnight ? '24:00' : endDate.slice(11, 16);
      const time = startDate.slice(0, 16) === endDate.slice(0, 16)
        ? startDate.slice(11, 16) : `${startDate.slice(11, 16)} – ${endTime}`;
      entries.push({ entry, left, width, dayRight, visualEnd: 0, minimumLabelWidth: 0, fullLabelWidth: 0, preferredLabelWidth: 0, name, time });
      this.setSessionColor(entry, session.filePath);
      entry.createSpan({ cls: 'inktrace-gantt-duration', attr: { 'aria-hidden': 'true' } });
      const note = entry.createEl('button', { cls: 'inktrace-gantt-note' });
      note.createSpan({ cls: 'inktrace-gantt-note-name', text: name });
      note.createSpan({ cls: 'inktrace-gantt-note-time', text: time });
      const showNote = () => { this.notePath = session.filePath; this.render(); };
      note.addEventListener('click', showNote);
      const marker = entry.createEl('button', { cls: 'inktrace-gantt-snapshot' });
      setIcon(marker, 'history');
      marker.querySelector('svg')?.setAttribute('aria-hidden', 'true');
      marker.createSpan({
        cls: 'inktrace-visually-hidden', text: `查看写作区段与文件快照 · ${noteName(session.filePath)}`
      });
      let restoringMarkerFocus = false;
      marker.addEventListener('click', () => {
        restoringMarkerFocus = marker.ownerDocument.activeElement === marker;
        hideHover();
        this.plugin.openSnapshot(session, showNote);
      });
      const showHover = () => this.showGanttHover(entry, scroll, (tooltip) => {
        tooltip.createDiv({ cls: 'inktrace-gantt-hover-note', text: noteName(session.filePath) });
        for (const [label, value] of [
          ['开始', formatDateTime(start)],
          ['写作时长', formatSessionDuration({ activeSeconds, editCount: session.editCount })],
          ['停止', formatDateTime(end)]
        ]) {
          const cell = tooltip.createDiv();
          cell.createSpan({ cls: 'inktrace-gantt-hover-label', text: label });
          cell.createSpan({ text: value });
        }
        tooltip.createDiv({
          cls: 'inktrace-gantt-hover-note inktrace-gantt-hover-action',
          text: entry.classList.contains('has-snapshot') ? '查看写作区段与文件快照' : '查看写作区段 · 暂无可匹配的快照'
        });
      }, 340);
      entry.addEventListener('mouseenter', showHover);
      entry.addEventListener('mouseleave', hideHover);
      entry.addEventListener('focusin', (event) => {
        // Obsidian restores the history button's focus when the dialog closes.
        const restored = restoringMarkerFocus && event.target === marker;
        restoringMarkerFocus = false;
        if (!restored && (event.target as HTMLElement).matches(':focus-visible')) showHover();
      });
      entry.addEventListener('focusout', (event) => {
        if (!entry.contains(event.relatedTarget as Node | null)) hideHover();
      });
      const noteMarkers = markers.get(session.filePath) ?? [];
      noteMarkers.push({ session, button: entry });
      markers.set(session.filePath, noteMarkers);
    }
    if (entries.length) {
      const canvas = plot.ownerDocument.createElement('canvas');
      const context = canvas.getContext('2d');
      const nameStyle = getComputedStyle(entries[0].entry.querySelector('.inktrace-gantt-note-name')!);
      const timeStyle = getComputedStyle(entries[0].entry.querySelector('.inktrace-gantt-note-time')!);
      const measure = (value: string, style: CSSStyleDeclaration) => {
        if (!context) return 70;
        context.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
        return context.measureText(value).width;
      };
      for (const item of entries) {
        const timeWidth = Math.ceil(measure(item.time, timeStyle));
        const controlsWidth = 42;
        // Allow a smaller history button and tighter padding near the day boundary.
        item.minimumLabelWidth = timeWidth + 28;
        item.fullLabelWidth = timeWidth + controlsWidth;
        item.preferredLabelWidth = Math.max(item.fullLabelWidth, Math.min(156, Math.ceil(measure(item.name, nameStyle) + controlsWidth)));
      }
    }
    this.renderGanttLegend(legend, plot, markers);
    const viewport = this.ganttViewports.get(range);
    const stored = viewport ?? this.plugin.settings.ganttZoom?.[range];
    const defaultDays = ({ 1: 0.25, 3: 0.375, 7: 0.5, 30: 1, 90: 3, 365: 7 }[days] || 1);
    const recentEnds = sessions.map(({ end }) => end).sort((a, b) => b - a);
    const recentSpread = recentEnds.length >= 3 ? (recentEnds[0] - recentEnds[2]) / DAY_MS / 0.7 : 0;
    const recentZoom = days / Math.min(days, Math.max(defaultDays, recentSpread));
    const latest = entries.reduce<(typeof entries)[number] | undefined>(
      (latest, item) => !latest || item.left + item.width >= latest.left + latest.width ? item : latest, undefined
    );
    const baseWidth = () => {
      const style = getComputedStyle(chart);
      return Math.max(120, scroll.clientWidth - parseFloat(style.marginLeft) - parseFloat(style.marginRight));
    };
    const clampZoom = (scale: number) => Math.max(1, Math.min(1024, scale));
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
    const setScrollLeft = (left: number) => {
      scroll.scrollLeft = left;
      lastScrollLeft = scroll.scrollLeft;
    };
    const ticks = new Map<number, { label: HTMLSpanElement; line: HTMLDivElement; width: number }>();
    let tickDisplay = '';
    const renderTicks = () => {
      const width = plot.clientWidth;
      if (!width) return;
      const compact = scroll.clientWidth < 480;
      const minStep = span * (compact ? 72 : 105) / width / 1000;
      const stepSeconds = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200, 14400, 21600,
        43200, 86400, 172800, 432000, 864000, 1296000, 2592000, 5184000, 10368000]
        .find((seconds) => seconds >= minStep) || 10368000;
      const step = stepSeconds * 1000;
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
          const text = compact && stepSeconds < 86400
            ? date.slice(11, stepSeconds < 60 ? 19 : 16)
            : date.slice(5, stepSeconds < 60 ? 19 : stepSeconds < 86400 ? 16 : 10);
          const major = (tick + offset) % DAY_MS === 0;
          let elements = ticks.get(tick);
          if (!elements) {
            const label = axis.createSpan({ cls: major ? 'is-major' : '', attr: { 'data-inktrace-tooltip': date } });
            label.style.left = left;
            const line = grid.createDiv({ cls: `inktrace-gantt-gridline${major ? ' is-major' : ''}` });
            line.style.left = left;
            elements = { label, line, width: 0 };
            ticks.set(tick, elements);
          }
          const caption = major ? `${date.slice(5, 10)}${step < DAY_MS ? ' · 00:00' : ''}` : text;
          if (elements.label.textContent !== caption) {
            elements.label.textContent = caption;
            elements.width = elements.label.offsetWidth;
          }
        }
      }
      const dayWidth = DAY_MS / span * width;
      const firstMidnight = Math.ceil((rangeStart + offset) / DAY_MS) * DAY_MS - offset;
      grid.toggleClass('has-daily-lines', step > DAY_MS && dayWidth >= 8);
      grid.style.setProperty('--inktrace-gantt-day-width', `${dayWidth}px`);
      grid.style.backgroundPositionX = `${(firstMidnight - rangeStart) / span * width}px`;
      for (const [tick, elements] of ticks) {
        const center = (tick - rangeStart) / span * width - leftEdge;
        const visible = center - elements.width / 2 >= 2 && center + elements.width / 2 <= scroll.clientWidth - 2;
        elements.label.style.visibility = visible ? 'visible' : 'hidden';
      }
    };
    const layout = () => {
      chart.style.width = `${Math.floor(baseWidth() * zoom)}px`;
      layoutLanes();
    };
    const layoutLanes = () => {
      const laneEnds: number[] = [];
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
        const cardWidth = showLabel
          ? Math.min(labelSpace, Math.max(durationWidth, preferredLabelWidth))
          : Math.min(available, remainingPlotWidth, Math.max(5, durationWidth));
        item.visualEnd = start + cardWidth;
        labelOverflow = Math.max(labelOverflow, item.visualEnd - plotWidth);
        entry.style.left = `${start}px`;
        entry.style.width = `${cardWidth}px`;
        const showStartMarker = durationWidth < 1;
        const strokeWidth = showStartMarker ? Math.min(1, cardWidth) : durationWidth;
        entry.style.setProperty('--inktrace-gantt-duration-width', `${strokeWidth}px`);
        entry.toggleClass('has-start-marker', showStartMarker);
        entry.toggleClass('is-compact', !showLabel);
        entry.toggleClass('is-condensed', showLabel && cardWidth < fullLabelWidth);
        let lane = laneEnds.findIndex((right) => right <= start);
        if (lane < 0) lane = laneEnds.length;
        laneEnds[lane] = item.visualEnd + 5;
        entry.style.top = `${lane * laneHeight + 5}px`;
      }
      // Extend the chart surface for labels while keeping the time scale fixed.
      chart.style.setProperty('--inktrace-gantt-label-overflow', `${Math.ceil(labelOverflow)}px`);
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
        emptyViewport.style.top = `${scroll.scrollTop + 36}px`;
      }
    };
    if (!entries.length) plot.createDiv({ cls: 'inktrace-live-empty', text: '该时段没有正文编辑记录。' });
    const controls = heading.createDiv({ cls: 'inktrace-gantt-controls' });
    const zoomLabel = controls.createSpan({ cls: 'inktrace-zoom-label', attr: { 'data-inktrace-tooltip': '在图上按 Ctrl + 滚轮缩放' } });
    const updateZoomLabel = () => { zoomLabel.textContent = `${Number(zoom.toFixed(2))}×`; };
    layout();
    updateViewportEmpty();
    updateZoomLabel();
    const place = () => {
      const center = stored?.center;
      setScrollLeft(automatic ? defaultPosition() : zoom === 1 || center === undefined || !Number.isFinite(center)
        ? scroll.scrollWidth : plotOffset() + center * plot.clientWidth - scroll.clientWidth / 2);
      if (viewport) scroll.scrollTop = viewport.top;
      else if (automatic) revealLatestLane();
    };
    place();
    this.readGanttViewport = () => plot.clientWidth && scroll.clientWidth ? {
      scale: zoom, center: Math.max(0, Math.min(1, (scroll.scrollLeft + scroll.clientWidth / 2 - plotOffset()) / plot.clientWidth)),
      top: scroll.scrollTop,
      automatic
    } : undefined;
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
      chart.removeClass('is-zooming');
    };
    this.ganttCleanup = () => {
      const moving = animationFrame || savePositionTimer;
      cancelZoom();
      frameWindow.cancelAnimationFrame(scrollFrame);
      frameWindow.clearTimeout(savePositionTimer);
      if (moving) persistPosition();
    };
    renderTicks();
    scroll.addEventListener('scroll', () => {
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
    const setZoom = (nextZoom: number, pointer: number, mode: 'manual' | 'fit' | 'default' = 'manual') => {
      if (!plot.clientWidth) return;
      frameWindow.cancelAnimationFrame(animationFrame);
      frameWindow.clearTimeout(savePositionTimer);
      savePositionTimer = 0;
      hideHover();
      automatic = mode === 'default';
      targetZoom = clampZoom(nextZoom);
      const startZoom = zoom;
      const anchor = Math.max(0, Math.min(1, (scroll.scrollLeft + pointer - plotOffset()) / plot.clientWidth));
      const duration = 220;
      const started = frameWindow.performance.now();
      chart.addClass('is-zooming');
      const animate = (now: number) => {
        const progress = prefersReducedMotion(scroll) ? 1 : Math.min(1, (now - started) / duration);
        const eased = 1 - Math.pow(1 - progress, 3);
        zoom = startZoom * Math.pow(targetZoom / startZoom, eased);
        layout();
        const anchored = plotOffset() + anchor * plot.clientWidth - pointer;
        const destination = mode === 'default' ? defaultPosition() : mode === 'fit' ? scroll.scrollWidth - scroll.clientWidth : anchored;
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
        chart.removeClass('is-zooming');
        if (automatic) revealLatestLane();
        persistPosition();
      };
      animationFrame = frameWindow.requestAnimationFrame(animate);
    };
    for (const [text, title, factor] of [['−', '缩小', 0.5], ['+', '放大', 2]] as const) {
      const button = controls.createEl('button', { text, attr: { 'aria-label': title, 'data-inktrace-tooltip': title } });
      button.addEventListener('click', () => setZoom(targetZoom * factor, scroll.clientWidth / 2));
    }
    const fitRange = () => setZoom(1, scroll.clientWidth / 2, 'fit');
    const fitButton = controls.createEl('button', { text: '适应范围' });
    fitButton.addEventListener('click', fitRange);
    emptyFitButton.addEventListener('click', () => {
      fitButton.focus({ preventScroll: true });
      fitRange();
    });
    controls.createEl('button', { text: '默认视图' }).addEventListener('click', () => setZoom(defaultZoom(), scroll.clientWidth / 2, 'default'));
    scroll.addEventListener('wheel', (event) => {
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
    scroll.addEventListener('pointerdown', cancelZoom, { passive: true });
    void this.updateSnapshotMarkers(markers, revision);
  }

  buildSessionColors() {
    const colors = new Map<string, string>();
    const available = new Set([0, 1, 2, 3, 4, 5]);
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

  setSessionColor(element: HTMLElement, path: string) {
    element.style.setProperty('--inktrace-session-color', this.sessionColors.get(path) || 'var(--interactive-accent)');
  }

  hideGanttHover() {
    closeWhiteTooltip(this.ganttHover);
    this.ganttHover = null;
  }

  showGanttHover(anchor: HTMLElement, boundary: HTMLElement, render: (tooltip: HTMLDivElement) => void, width?: number) {
    if (this.plugin.snapshotModal) return;
    this.hideGanttHover();
    const document = anchor.ownerDocument;
    const tooltip = this.ganttHover = openWhiteTooltip(anchor, 'inktrace-gantt-hover');
    tooltip.dataset.inktraceTheme = this.plugin.settings.timelineTheme;
    const bounds = boundary.getBoundingClientRect();
    const target = anchor.getBoundingClientRect();
    const left = Math.max(8, bounds.left);
    const right = Math.min(document.documentElement.clientWidth - 8, bounds.right);
    const available = Math.max(0, right - left);
    tooltip.style.maxWidth = `${available}px`;
    if (width) {
      tooltip.style.width = `${width}px`;
      tooltip.toggleClass('is-compact', available < 310);
    }
    render(tooltip);
    const anchorCenter = (Math.max(left, target.left) + Math.min(right, target.right)) / 2;
    tooltip.style.left = `${Math.max(left, Math.min(right - tooltip.offsetWidth, anchorCenter - tooltip.offsetWidth / 2))}px`;
    const above = target.top - tooltip.offsetHeight - 8;
    const below = Math.min(target.bottom + 8, document.documentElement.clientHeight - tooltip.offsetHeight - 8);
    tooltip.style.top = `${above >= 8 ? above : Math.max(8, below)}px`;
  }

  renderGanttLegend(legend: HTMLElement, plot: HTMLElement, markers: SnapshotMarkers) {
    if (!markers.size) { legend.remove(); return; }
    const paths = [...markers.keys()];
    const nameCounts = new Map<string, number>();
    for (const path of paths) nameCounts.set(noteName(path), (nameCounts.get(noteName(path)) || 0) + 1);
    const highlight = (path: string | null) => {
      plot.toggleClass('has-legend-highlight', path !== null);
      for (const [filePath, entries] of markers) {
        for (const { button } of entries) button.toggleClass('is-legend-highlighted', filePath === path);
      }
    };
    const list = legend.createDiv({ cls: 'inktrace-gantt-legend-list' });
    for (const path of paths) {
      const name = noteName(path);
      const item = list.createEl('button', { cls: 'inktrace-gantt-legend-item' });
      this.setSessionColor(item, path);
      item.createSpan({ cls: 'inktrace-gantt-legend-swatch', attr: { 'aria-hidden': 'true' } });
      item.createSpan({
        cls: 'inktrace-gantt-legend-name',
        text: (nameCounts.get(name) ?? 0) > 1 ? path.replace(/\.md$/i, '') : name,
        attr: { 'aria-hidden': 'true' }
      });
      item.createSpan({ cls: 'inktrace-visually-hidden', text: `查看笔记写作区段 · ${path}` });
      const show = () => {
        highlight(path);
        this.showGanttHover(item, legend, (tooltip) => {
          tooltip.classList.add('inktrace-gantt-legend-hover');
          tooltip.createDiv({ cls: 'inktrace-gantt-hover-note', text: path });
          tooltip.createDiv({ cls: 'inktrace-gantt-hover-label', text: '点击查看写作区段' });
        });
      };
      const hide = () => {
        highlight(null);
        this.hideGanttHover();
      };
      item.addEventListener('mouseenter', show);
      item.addEventListener('mouseleave', hide);
      item.addEventListener('focus', show);
      item.addEventListener('blur', hide);
      item.addEventListener('click', () => { this.notePath = path; this.render(); });
    }
    list.createSpan({ cls: 'inktrace-gantt-legend-hint', text: '淡色 无快照 · 鲜色 有快照' });
  }

  renderChronology(container: HTMLElement, sessions: WritingSession[], revision: number) {
    const timeline = container.createDiv({ cls: 'inktrace-chronology' });
    const summary = timeline.createDiv({ cls: 'inktrace-detail-summary' });
    const totals = [
      [formatDuration(sessions.reduce((total, session) => total + session.activeSeconds, 0)), '累计写作'],
      [String(sessions.length), '区段'],
      [String(new Set(sessions.map((session) => formatDateTime(session.start).slice(0, 10))).size), '活跃日期'],
      [String(sessions.filter((session) => session.activeSeconds === 0 && session.editCount === 1).length), '瞬时编辑']
    ];
    for (const [value, label] of totals) {
      const item = summary.createSpan();
      item.createEl('strong', { text: value });
      item.createSpan({ text: label });
    }
    const heading = timeline.createDiv({ cls: 'inktrace-chronology-heading' });
    heading.createEl('h3', { text: '全部写作区段' });
    heading.createSpan({ text: '北京时间 · 最新在上' });
    const maximum = sessions.reduce((max, session) => Math.max(max, session.activeSeconds), 0);
    const markers: SnapshotMarkers = new Map();
    const groups = new Map<string, WritingSession[]>();
    const ordered = [...sessions].sort((a, b) => Date.parse(b.start) - Date.parse(a.start));
    for (const session of ordered) {
      const day = formatDateTime(session.start).slice(0, 10);
      const daySessions = groups.get(day) ?? [];
      daySessions.push(session);
      groups.set(day, daySessions);
    }
    if (!groups.size) timeline.createDiv({ cls: 'inktrace-live-empty', text: '这篇笔记暂无写作区段。' });
    for (const [day, daySessions] of groups) {
      const group = timeline.createEl('section', { cls: 'inktrace-day' });
      const dayHeading = group.createDiv({ cls: 'inktrace-detail-day-heading' });
      const dateLabel = dayHeading.createEl('h4', { text: day });
      dateLabel.createSpan({ cls: 'inktrace-detail-weekday', text: moment(daySessions[0].start).utcOffset(480).locale('zh-cn').format('dddd') });
      const dayTotal = dayHeading.createDiv({ cls: 'inktrace-detail-day-total', text: `${daySessions.length} 段` });
      dayTotal.createEl('strong', { text: formatDuration(daySessions.reduce((total, session) => total + session.activeSeconds, 0)) });
      const labels = group.createDiv({ cls: 'inktrace-duration-columns inktrace-duration-columns-heading' });
      for (const label of ['开始', '结束', '时长比例', '有效时长', '']) labels.createSpan({ text: label });
      for (const session of daySessions) {
        const start = formatDateTime(session.start);
        const end = formatDateTime(session.lastActivityAt || session.start);
        const instant = session.activeSeconds === 0 && session.editCount === 1;
        const ratio = maximum ? Math.min(1, Math.max(0, session.activeSeconds / maximum)) : 0;
        const summary = `${start} 至 ${end} · ${formatSessionDuration(session)}`;
        const button = group.createEl('button', {
          cls: 'inktrace-duration-columns inktrace-duration-row',
          attr: { 'aria-label': `${summary} · 查看写作区段与文件快照`, 'data-inktrace-session-summary': summary }
        });
        setTooltipText(button, `${summary}\n查看写作区段`);
        this.setSessionColor(button, session.filePath);
        button.style.setProperty('--inktrace-duration-strength', `${24 + ratio * 76}%`);
        button.createEl('time', { text: start.slice(11), attr: { datetime: session.start } });
        const endTime = button.createEl('time', { cls: 'inktrace-duration-end', attr: { datetime: session.lastActivityAt || session.start } });
        if (instant) endTime.textContent = '—';
        else {
          if (start.slice(0, 10) !== end.slice(0, 10)) endTime.createSpan({ cls: 'inktrace-duration-end-date', text: end.slice(5, 10) });
          endTime.createSpan({ text: end.slice(11) });
        }
        const track = button.createSpan({ cls: 'inktrace-duration-track' });
        if (!session.activeSeconds) track.createSpan({ cls: 'inktrace-duration-dot' });
        else track.createSpan({ cls: 'inktrace-duration-fill' }).style.width = `${ratio * 100}%`;
        const duration = button.createSpan({ cls: 'inktrace-duration-value', text: formatSessionDuration(session) });
        duration.toggleClass('is-instant', instant);
        setIcon(button.createSpan({ cls: 'inktrace-duration-history', attr: { 'aria-hidden': 'true' } }), 'history');
        button.addEventListener('click', () => this.plugin.openSnapshot(session));
        const noteMarkers = markers.get(session.filePath) ?? [];
        noteMarkers.push({ session, button });
        markers.set(session.filePath, noteMarkers);
      }
    }
    if (groups.size) timeline.createDiv({ cls: 'inktrace-detail-caption', text: '时长条以本篇最长区段为基准，颜色随时长加深。灰色历史图标表示暂无快照。' });
    void this.updateSnapshotMarkers(markers, revision);
  }

  async updateSnapshotMarkers(markers: SnapshotMarkers, revision: number) {
    for (const [path, entries] of markers) {
      if (this.revision !== revision || !this.plugin.timelineViews.has(this)) return;
      const snapshots = await this.plugin.getSnapshotTimes(path);
      if (this.revision !== revision || !this.plugin.timelineViews.has(this)) return;
      for (const { session, button } of entries) {
        const hasSnapshot = snapshots && this.plugin.matchSnapshots(session, snapshots).length > 0;
        button.toggleClass('has-snapshot', !!hasSnapshot);
        if (button.matches('button')) {
          const action = hasSnapshot ? '查看写作区段与文件快照' : '查看写作区段 · 暂无可匹配的快照';
          const summary = button.dataset.inktraceSessionSummary;
          setTooltipText(button, `${summary}\n${action}`);
          button.setAttribute('aria-label', `${summary} · ${action}`);
        }
      }
    }
  }

  addStat(parent: HTMLElement, label: string, value: string) {
    const card = parent.createDiv({ cls: 'inktrace-stat-card' });
    card.createDiv({ cls: 'inktrace-stat-label', text: label });
    card.createDiv({ cls: 'inktrace-stat-value', text: value });
  }

  renderLivePanel(container: HTMLElement) {
    if (!this.plugin.settings.showIdleProgress || !this.plugin.openSessions.size) return;
    const panel = container.createDiv({ cls: 'inktrace-live-panel' });
    panel.createDiv({ cls: 'inktrace-section-title', text: '当前写作区段' });

    for (const session of this.plugin.openSessions.values()) {
      const fileRow = panel.createDiv({ cls: 'inktrace-live-row' });
      const title = fileRow.createDiv({ cls: 'inktrace-live-title' });
      title.createSpan({ text: noteName(session.filePath) });
      const state = title.createSpan({ cls: 'inktrace-live-state' });
      title.createEl('button', { cls: 'inktrace-live-finish', text: '结束本次写作' })
        .addEventListener('click', () => void this.plugin.finishWriting(session.filePath));
      const track = fileRow.createDiv({ cls: 'inktrace-progress-track' });
      const fill = track.createDiv({ cls: 'inktrace-progress-fill' });
      this.liveRows.push({ session, state, fill });
      fileRow.createDiv({
        cls: 'inktrace-live-meta',
        text: `最近编辑 ${formatDateTime(session.lastActivityAt)} · 已记录 ${formatDuration(session.activeSeconds)}`
      });
    }
    this.updateCountdowns();
  }

  updateCountdowns() {
    for (const { session, state, fill } of this.liveRows) {
      const timeout = this.plugin.getIdleTimeoutMs(session);
      const remaining = this.plugin.getRemainingTime(session);
      state.textContent = `距离暂停 ${formatCountdown(remaining)}`;
      fill.style.width = `${(1 - remaining / timeout) * 100}%`;
    }
  }

  renderPendingNotes(container: HTMLElement) {
    const pending = this.plugin.getPendingNotes();
    if (!pending.length) return;
    const section = container.createDiv({ cls: 'inktrace-pending-panel' });
    const heading = section.createDiv({ cls: 'inktrace-section-heading' });
    heading.createDiv({ cls: 'inktrace-section-title', text: '待标记完成的笔记' });
    heading.createDiv({ cls: 'inktrace-section-count', text: `${pending.length} 篇` });

    for (const item of pending) {
      const row = section.createDiv({ cls: 'inktrace-pending-row' });
      const info = row.createDiv({ cls: 'inktrace-pending-info' });
      const link = info.createEl('a', { text: item.file.basename });
      link.addEventListener('click', (event) => {
        event.preventDefault();
        this.openFile(item.file.path);
      });
      info.createDiv({
        cls: 'inktrace-pending-meta',
        text: `最近写作 ${formatDateTime(item.lastActivityAt)} · 累计 ${formatDuration(item.totalSeconds)}`
      });
      const actions = row.createDiv({ cls: 'inktrace-pending-actions' });
      const openButton = actions.createEl('button', { text: '打开' });
      openButton.addEventListener('click', () => this.openFile(item.file.path));
      const completeButton = actions.createEl('button', { text: '标记完成' });
      if (this.plugin.completionWrites.has(item.file)) {
        completeButton.disabled = true;
        completeButton.textContent = '标记中…';
      }
      completeButton.addEventListener('click', async () => {
        completeButton.disabled = true;
        completeButton.textContent = '标记中…';
        await this.plugin.markComplete(item.file);
      });
    }
  }
}

class InkTraceSettingTab extends PluginSettingTab {
  declare plugin: InkTracePlugin;
  declare textTooltips?: ReturnType<typeof bindTextTooltips>;

  constructor(app: App, plugin: InkTracePlugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display() {
    const { containerEl } = this;
    this.textTooltips?.dispose();
    containerEl.empty();
    containerEl.addClass('inktrace-settings');
    this.textTooltips = bindTextTooltips(containerEl);
    applyReducedMotion(containerEl, this.plugin.settings.reduceMotion);
    containerEl.createEl('h2', { text: 'InkTrace 设置' });
    const tracking = containerEl.createEl('section', { cls: 'inktrace-settings-group' });
    tracking.createEl('h3', { text: '写作追踪' });
    this.renderTrackingSettings(tracking.createDiv({ cls: 'inktrace-settings-card' }));
    const display = containerEl.createEl('section', { cls: 'inktrace-settings-group' });
    display.createEl('h3', { text: '时间线与显示' });
    this.renderDisplaySettings(display.createDiv({ cls: 'inktrace-settings-card' }));
    const exclusions = containerEl.createEl('section', { cls: 'inktrace-settings-group' });
    exclusions.createEl('h3', { text: '排除路径' });
    this.renderExclusionSettings(exclusions);

    const properties = containerEl.createEl('details', { cls: 'inktrace-settings-group inktrace-property-panel' });
    const summary = properties.createEl('summary');
    const summaryCopy = summary.createSpan({ cls: 'inktrace-settings-summary-copy' });
    summaryCopy.createSpan({ cls: 'inktrace-settings-summary-title', text: '笔记属性' });
    summaryCopy.createSpan({ cls: 'setting-item-description', text: '日期格式、标签迁移、YAML 属性与排序' });
    this.renderPropertySettings(properties.createDiv({ cls: 'inktrace-property-settings inktrace-settings-card' }));
  }

  hide() {
    this.textTooltips?.dispose();
    this.textTooltips = undefined;
    super.hide();
  }

  renderTrackingSettings(containerEl: HTMLElement) {
    new Setting(containerEl)
      .setName('启用写作追踪')
      .setDesc('监听 Markdown 笔记的实际编辑事件。')
      .addToggle((toggle) => toggle
        .setValue(this.plugin.settings.trackingEnabled)
        .onChange(async (value) => {
          this.plugin.settings.trackingEnabled = value;
          if (!value) {
            for (const [path, session] of this.plugin.openSessions) {
              this.plugin.finalizeSession(path, new Date(session.lastActivityAt));
            }
          }
          this.plugin.refreshViews();
          await this.plugin.saveSettings();
        }));

    new Setting(containerEl)
      .setName('空闲阈值（分钟）')
      .setDesc('按 Enter 或离开输入框时保存。新阈值从下一个写作区段开始生效。')
      .addText((text) => {
        const input = text.inputEl;
        input.addClass('inktrace-setting-minutes');
        input.inputMode = 'numeric';
        text.setPlaceholder('5').setValue(String(this.plugin.settings.idleTimeoutMinutes));
        input.addEventListener('blur', async () => {
          const minutes = Math.max(1, Math.min(120, Number(input.value) || 5));
          text.setValue(String(minutes));
          if (minutes === this.plugin.settings.idleTimeoutMinutes) return;
          this.plugin.settings.idleTimeoutMinutes = minutes;
          await this.plugin.saveSettings();
        });
        input.addEventListener('keydown', (event) => {
          if (event.key !== 'Enter' || event.isComposing) return;
          event.preventDefault();
          input.blur();
        });
      });
  }

  renderDisplaySettings(containerEl: HTMLElement) {
    new Setting(containerEl)
      .setName('减少动效')
      .setDesc('让 InkTrace 的图表、按钮和下拉菜单直接切换，并跳过甘特图的平滑缩放。系统的减少动态效果偏好也会生效。')
      .addToggle((toggle) => toggle
        .setValue(this.plugin.settings.reduceMotion)
        .onChange(async (value) => {
          this.plugin.settings.reduceMotion = value;
          applyReducedMotion(this.containerEl, value);
          for (const view of this.plugin.timelineViews) applyReducedMotion(view.host, value);
          applyReducedMotion(this.plugin.timelineModal?.modalEl, value);
          applyReducedMotion(this.plugin.snapshotModal?.modalEl, value);
          applyReducedMotion(this.plugin.statusItem, value);
          await this.plugin.saveSettings();
        }));

    new Setting(containerEl)
      .setName('显示空闲暂停进度')
      .setDesc('在 InkTrace 时间线顶部显示当前写作区段距离自动暂停的剩余时间。')
      .addToggle((toggle) => toggle
        .setValue(this.plugin.settings.showIdleProgress)
        .onChange(async (value) => {
          this.plugin.settings.showIdleProgress = value;
          await this.plugin.saveSettings();
          this.plugin.refreshViews();
        }));

    new Setting(containerEl)
      .setName('状态栏写作倒计时')
      .setDesc('在桌面端右下角显示当前笔记距离自动暂停的时间。')
      .addToggle((toggle) => toggle
        .setValue(this.plugin.settings.showStatusCountdown)
        .onChange(async (value) => {
          this.plugin.settings.showStatusCountdown = value;
          this.plugin.updateStatusCountdown();
          await this.plugin.saveSettings();
        }));

    new Setting(containerEl)
      .setName('状态栏倒计时样式')
      .addDropdown((dropdown) => dropdown
        .addOption('progress', '迷你进度条与倒计时')
        .addOption('text', '文字与倒计时')
        .setValue(this.plugin.settings.statusCountdownStyle)
        .onChange(async (value) => {
          this.plugin.settings.statusCountdownStyle = value;
          this.plugin.updateStatusCountdown();
          await this.plugin.saveSettings();
        }));

    new Setting(containerEl)
      .setName('时间线打开位置')
      .addDropdown((dropdown) => dropdown
        .addOption('sidebar', '右侧边栏')
        .addOption('modal', '中央弹窗')
        .setValue(this.plugin.settings.timelinePlacement)
        .onChange(async (value) => {
          this.plugin.settings.timelinePlacement = value;
          await this.plugin.saveSettings();
        }));

    new Setting(containerEl)
      .setName('热力图随日期范围缩放')
      .setDesc('让平面热力图和立体柱状图随所选日期范围铺开。关闭后按常规尺寸显示，窄栏可横向滚动。')
      .addToggle((toggle) => toggle
        .setValue(this.plugin.settings.heatmapFitWidth)
        .onChange(async (value) => {
          this.plugin.settings.heatmapFitWidth = value;
          this.plugin.refreshOverviewViews();
          await this.plugin.saveSettings();
        }));

    for (const { key, label, property } of HEATMAP_TRANSPARENCY) {
      const settings = this.plugin.settings;
      const row = new Setting(containerEl)
        .setClass('inktrace-transparency-setting')
        .setName(label)
        .setDesc('0% 为不透明，100% 为柱面完全透明。柱体轮廓仍然可见。');
      row.addSlider((slider) => {
        slider.setLimits(0, 100, 1).setValue(settings[key]);
        const input = slider.sliderEl;
        input.setAttribute('aria-label', label);
        const readout = row.controlEl.createSpan({ cls: 'inktrace-transparency-value' });
        const updateReadout = (value: number) => {
          readout.textContent = `${value}%`;
          input.setAttribute('aria-valuetext', readout.textContent);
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
        input.addEventListener('input', preview);
        input.addEventListener('change', async () => {
          preview();
          await this.plugin.saveSettings();
        });
      });
    }

    new Setting(containerEl)
      .setName('时间线主题')
      .setDesc('应用于写作总览、单篇笔记详情和文件快照。')
      .addDropdown((dropdown) => dropdown
        .addOptions(TIMELINE_THEMES)
        .setValue(this.plugin.settings.timelineTheme)
        .onChange(async (value) => {
          this.plugin.settings.timelineTheme = value;
          for (const view of this.plugin.timelineViews) view.applyTheme();
          for (const modal of [this.plugin.timelineModal, this.plugin.snapshotModal]) {
            if (modal) modal.modalEl.dataset.inktraceTheme = value;
          }
          await this.plugin.saveSettings();
        }));
  }

  renderExclusionSettings(containerEl: HTMLElement) {
    containerEl.createDiv({
      cls: 'setting-item-description',
      text: '排除的笔记会跳过属性初始化（包括批量初始化）、自动属性写回和写作追踪，并从待完成列表和写作时间线中隐藏。已有写作记录会保留。'
    });
    const card = containerEl.createDiv({ cls: 'inktrace-settings-card' });
    this.renderExclusionSetting(card, 'excludedFiles', '排除文件', '选择文件或批量输入仓库相对路径。',
      () => this.app.vault.getMarkdownFiles(), 'heatmapExcludedFiles');
    this.renderExclusionSetting(card, 'excludedFolders', '排除文件夹', '规则适用于文件夹里的笔记和所有子文件夹。',
      () => this.app.vault.getAllLoadedFiles().filter((file) => file instanceof TFolder && file.path && file.path !== '/'),
      'heatmapExcludedFolders');
    for (const [key, name, description] of [
      ['includeExcludedInVaultSummary', '仓库概况统计排除路径', '开启后，排除的笔记也参与使用天数、笔记数量和标签数量统计。'],
      ['includeExcludedInHeatmap', '热力图统计排除路径', '开启后，勾选显示的排除笔记按配置的日期来源计入热力图。默认使用文件系统时间。关闭后隐藏所有排除路径。']
    ] as const) {
      new Setting(card).setName(name).setDesc(description)
        .addToggle((toggle) => toggle.setValue(this.plugin.settings[key]).onChange(async (value) => {
          this.plugin.settings[key] = value;
          if (key === 'includeExcludedInHeatmap') this.plugin.refreshHeatmap();
          else this.plugin.refreshOverviewViews();
          await this.plugin.saveSettings();
        }));
    }
  }

  renderExclusionSetting(container: HTMLElement, key: 'excludedFiles' | 'excludedFolders', name: string, description: string, getItems: () => TAbstractFile[], heatmapKey: 'heatmapExcludedFiles' | 'heatmapExcludedFolders') {
    const settings = this.plugin.settings;
    const card = container.createDiv({ cls: 'inktrace-exclusion-card' });
    const setting = new Setting(card).setName(name).setDesc(description);
    const rows = card.createDiv({ cls: 'inktrace-exclusion-rows', attr: { role: 'group', 'aria-label': name } });
    const details = card.createEl('details', { cls: 'inktrace-exclusion-details' });
    details.createEl('summary', { text: `批量编辑${name}` });
    let input: TextAreaComponent;
    let chooseButton: HTMLButtonElement;
    const renderRows = () => {
      rows.empty();
      const hidden = new Map(excludedPathList(settings[heatmapKey]).map((path) => [normalizeExcludedPath(path), path]));
      const paths = new Map(excludedPathList(settings[key]).map((path) => [normalizeExcludedPath(path), path]));
      const shown = new Map(paths);
      if (key === 'excludedFiles') {
        for (const [normalized, path] of hidden) {
          if (!shown.has(normalized)) shown.set(normalized, path);
        }
      }
      for (const [normalized, path] of shown) {
        const heatmapOnly = !paths.has(normalized);
        const row = rows.createDiv({ cls: 'inktrace-exclusion-row' });
        const pathLabel = row.createDiv({ cls: 'inktrace-exclusion-path' });
        pathLabel.createSpan({ text: path });
        if (heatmapOnly) pathLabel.createDiv({ cls: 'setting-item-description', text: '仅隐藏热力图' });
        const label = row.createEl('label', { cls: 'inktrace-exclusion-visibility' });
        const checkbox = label.createEl('input', { attr: { type: 'checkbox', 'aria-label': `${path} 在热力图中显示` } });
        label.createSpan({ text: '在热力图中显示' });
        checkbox.checked = !hidden.has(normalized);
        checkbox.addEventListener('change', async () => {
          const hiddenPaths = excludedPathList(settings[heatmapKey]).filter((value) => normalizeExcludedPath(value) !== normalized);
          if (!checkbox.checked) hiddenPaths.push(path);
          settings[heatmapKey] = hiddenPaths.join('\n');
          this.plugin.refreshHeatmap();
          if (heatmapOnly) {
            row.remove();
            chooseButton.focus();
          }
          await this.plugin.saveSettings();
        });
        if (!heatmapOnly) {
          const source = settings.heatmapDateSources.find((entry) => normalizeExcludedPath(entry.path) === normalized);
          const dateDetails = row.createEl('details', { cls: 'inktrace-exclusion-date-source' });
          const summary = dateDetails.createEl('summary');
          const updateSummary = (created: string, modified: string, configured: boolean) => {
            summary.textContent = configured ? `日期来源：${created || '系统创建时间'} / ${modified || '系统修改时间'}` : '日期来源设置';
          };
          let created = source?.created ?? '';
          let modified = source?.modified ?? '';
          updateSummary(created, modified, Boolean(source));
          dateDetails.createDiv({ cls: 'setting-item-description', text: '输入 YAML 属性名，留空或无法解析时使用文件系统时间。子路径的配置优先。' });
          new Setting(dateDetails).setName('创建日期属性').addText((text) => text.setPlaceholder('readingDate')
            .setValue(created).onChange((value) => { created = value.trim(); }));
          new Setting(dateDetails).setName('修改日期属性').addText((text) => text.setPlaceholder('lastReadDate')
            .setValue(modified).onChange((value) => { modified = value.trim(); }));
          new Setting(dateDetails).addButton((button) => button.setButtonText('应用').onClick(async () => {
            settings.heatmapDateSources = settings.heatmapDateSources.filter((entry) => normalizeExcludedPath(entry.path) !== normalized);
            // An explicitly empty rule also overrides a configured parent folder.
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
    const save = async (value: string) => {
      settings[key] = value;
      const exclusions = new Set([...excludedPathList(settings.excludedFiles), ...excludedPathList(settings.excludedFolders)].map(normalizeExcludedPath));
      settings.heatmapDateSources = settings.heatmapDateSources.filter((entry) => exclusions.has(normalizeExcludedPath(entry.path)));
      this.plugin.applyExclusions();
      renderRows();
      await this.plugin.saveSettings();
    };
    setting.addButton((button) => {
      chooseButton = button.buttonEl;
      button.setButtonText('选择').onClick(() => {
        new InkTracePathPicker(this.app, getItems(), async (path) => {
          const paths = excludedPathList(settings[key]);
          if (paths.some((value) => normalizeExcludedPath(value) === normalizeExcludedPath(path))) return;
          const value = [...paths, path].join('\n');
          input.setValue(value);
          await save(value);
        }).open();
      });
    });
    new Setting(details).setDesc('每行一个仓库相对路径。').addTextArea((text) => {
      input = text;
      text.inputEl.rows = 4;
      text.inputEl.addClass('inktrace-exclusion-input');
      text.inputEl.setAttribute('aria-label', name);
      text.setValue(settings[key]).onChange(save);
    });
    renderRows();
  }

  renderPropertySettings(section: HTMLElement) {
    section.empty();
    const settings = this.plugin.settings;
    new Setting(section)
      .setName('写入 frontmatter 汇总')
      .setDesc('写作区段结束时，将累计写作时间和最近写作时间写回当前笔记。')
      .addToggle((toggle) => toggle.setValue(settings.writeFrontmatter).onChange(async (value) => {
        settings.writeFrontmatter = value;
        await this.plugin.saveSettings();
      }));
    let dateFormat = settings.dateFormat;
    let dateLanguage = settings.dateWeekdayLanguage;
    const preview = section.createDiv({ cls: 'setting-item-description' });
    const updatePreview = () => {
      preview.textContent = `日期预览：${moment().utcOffset(480).locale(dateLanguage).format(dateFormat)}`;
    };
    new Setting(section).setName('日期与时间格式')
      .setDesc('Moment.js 格式，例如 YYYY-MM-DD dddd HH:mm:ss。三个日期属性使用相同格式。')
      .addText((text) => {
        text.inputEl.addClass('inktrace-date-format-input');
        text.setValue(dateFormat).onChange((value) => { dateFormat = value.trim(); updatePreview(); });
      });
    new Setting(section).setName('星期语言')
      .addDropdown((dropdown) => dropdown.addOption('en', '英文').addOption('zh-cn', '中文')
        .setValue(dateLanguage).onChange((value) => { dateLanguage = value; updatePreview(); }));
    updatePreview();
    new Setting(section).setName('应用日期格式').setDesc('保存格式，并转换已有 InkTrace 日期属性的显示格式。')
      .addButton((button) => button.setButtonText('应用').onClick(async () => {
        if (!isValidDateFormat(dateFormat, dateLanguage)) {
          new Notice('为保留原始时间精度，请使用能完整解析年月日及小时、分钟、秒的格式。');
          return;
        }
        button.setDisabled(true);
        try { await this.plugin.applyDateFormat(dateFormat, dateLanguage); }
        catch { new Notice('日期格式应用失败，请重试。'); }
        finally { button.setDisabled(false); }
      }));
    new Setting(section).setName('初始化时迁移正文标签')
      .setDesc('执行初始化命令时，将正文中的 Obsidian 标签合并至 tags，并删除正文中的原标签。')
      .addToggle((toggle) => toggle.setValue(settings.moveInlineTags).onChange(async (value) => {
        settings.moveInlineTags = value;
        await this.plugin.saveSettings();
      }));
    section.createEl('h4', { text: 'YAML 属性与排序' });
    section.createEl('p', { cls: 'setting-item-description', text: '上下移动调整属性顺序。额外属性仅在缺失时添加，默认值支持文本、数字、布尔值、列表及 JSON。' });
    const order = this.plugin.getPropertyOrder();
    const saveAndRender = async () => {
      await this.plugin.saveSettings();
      this.renderPropertySettings(section);
    };
    for (const [index, name] of order.entries()) {
      const extra = settings.extraProperties.find((property) => property.name === name);
      const row = new Setting(section).setName(name).setClass('inktrace-property-order-row');
      if (extra) {
        row.addText((text) => text
          .setPlaceholder('默认值')
          .setValue(extra.value === null ? '' : typeof extra.value === 'string' ? extra.value : JSON.stringify(extra.value))
          .onChange(async (value) => {
            extra.value = parsePropertyDefault(value);
            await this.plugin.saveSettings();
          }));
      }
      const move = async (direction: -1 | 1) => {
        const next = [...order];
        [next[index], next[index + direction]] = [next[index + direction], next[index]];
        settings.propertyOrder = next;
        await saveAndRender();
      };
      row.addButton((button) => {
        button.setIcon('arrow-up').setDisabled(index === 0).onClick(() => move(-1));
        button.buttonEl.setAttribute('aria-label', '上移');
        setTooltipText(button.buttonEl, '上移');
      });
      row.addButton((button) => {
        button.setIcon('arrow-down').setDisabled(index === order.length - 1).onClick(() => move(1));
        button.buttonEl.setAttribute('aria-label', '下移');
        setTooltipText(button.buttonEl, '下移');
      });
      if (extra) row.addButton((button) => {
        button.buttonEl.setAttribute('aria-label', '停止自动添加');
        setTooltipText(button.buttonEl, '停止自动添加');
        button.setIcon('trash-2').onClick(async () => {
          settings.extraProperties = settings.extraProperties.filter((property) => property.name !== name);
          settings.propertyOrder = order.filter((key) => key !== name);
          await saveAndRender();
        });
      });
    }
    let newName = '';
    let newValue = '';
    new Setting(section).setName('添加额外属性')
      .setClass('inktrace-property-add-row')
      .addText((text) => text.setPlaceholder('属性名称').onChange((value) => { newName = value.trim(); }))
      .addText((text) => text.setPlaceholder('默认值（可留空）').onChange((value) => { newValue = value; }))
      .addButton((button) => button.setButtonText('添加').onClick(async () => {
        const reserved = [...order, ...Object.keys(LEGACY_PROPERTIES), '__proto__', 'constructor', 'prototype'];
        if (!newName || /[\r\n]/.test(newName) || reserved.some((name) => name.toLowerCase() === newName.toLowerCase())) {
          new Notice('请输入未使用的有效属性名称。');
          return;
        }
        settings.extraProperties = [...settings.extraProperties, { name: newName, value: parsePropertyDefault(newValue) }];
        settings.propertyOrder = [...order, newName];
        await saveAndRender();
      }));
  }
}

export default class InkTracePlugin extends Plugin {
  declare settings: InkTraceSettings;
  declare data: { version: number; sessions: WritingSession[] };
  declare openSessions: Map<string, WritingSession>;
  declare timers: Map<string, number>;
  declare timelineViews: Set<InkTraceTimeline>;
  declare heatmapMetric?: string;
  declare heatmapSelectedDay?: string;
  declare snapshotTimes: Map<string, { expires: number; result: Promise<SnapshotTime[] | null> }>;
  declare suppressedPaths: Set<string>;
  declare lastBodyByPath: Map<string, string>;
  declare noteDates: WeakMap<TFile, CachedNoteDates>;
  declare heatmapFileDates: WeakMap<TFile, NoteDates>;
  declare summaryFileTags: WeakMap<TFile, string>;
  declare heatmapMetadataActivity: HeatmapActivity | null;
  declare completedBeforeCache: WeakSet<TFile>;
  declare lastCompletionState: WeakMap<TFile, boolean>;
  declare completionWrites: WeakSet<TFile>;
  declare saveTimer: number | null;
  declare viewRefreshTimer: number | null;
  declare dataWriteQueue: Promise<unknown>;
  declare frontmatterWriteQueue: Promise<unknown>;
  declare bulkInitialization: Promise<BulkInitializationReport> | null;
  declare unloading?: boolean;
  declare statusItem?: HTMLElement;
  declare statusIcon?: HTMLSpanElement;
  declare statusProgress?: HTMLSpanElement;
  declare statusProgressFill?: HTMLSpanElement;
  declare statusText?: HTMLSpanElement;
  declare snapshotModal?: InkTraceSnapshotModal | null;
  declare timelineModal?: InkTraceModal | null;
  declare initializationModal?: PropertyInitializationModal | null;

  async onload() {
    const stored: StoredData = await this.loadData() || {};
    this.settings = Object.assign({}, DEFAULT_SETTINGS, stored.settings || {});
    if (this.settings.ganttZoomLayoutVersion !== 1) {
      this.settings.ganttZoom = Object.fromEntries(Object.entries(this.settings.ganttZoom || {}).filter(([, value]) => value.scale !== 1));
      this.settings.ganttZoomLayoutVersion = 1;
    }
    if (!Object.hasOwn(TIMELINE_THEMES, this.settings.timelineTheme)) this.settings.timelineTheme = DEFAULT_SETTINGS.timelineTheme;
    if (!Object.hasOwn(HEATMAP_STYLES, this.settings.heatmapStyle)) this.settings.heatmapStyle = DEFAULT_SETTINGS.heatmapStyle;
    if (!Object.hasOwn(TIMELINE_STYLES, this.settings.timelineStyle)) this.settings.timelineStyle = DEFAULT_SETTINGS.timelineStyle;
    if (!Object.hasOwn(NOTE_TIMELINE_DATES, this.settings.noteTimelineDate)) this.settings.noteTimelineDate = DEFAULT_SETTINGS.noteTimelineDate;
    this.settings.heatmapFitWidth = this.settings.heatmapFitWidth !== false;
    for (const { key } of HEATMAP_TRANSPARENCY) {
      const value = this.settings[key];
      this.settings[key] = Number.isFinite(value) ? Math.max(0, Math.min(100, Math.round(value))) : DEFAULT_SETTINGS[key];
    }
    if (stored.settings?.excludedFiles === undefined) {
      this.settings.excludedFolders = String(this.settings.excludedFolders || '').split(/[,\r\n]+/).map((path) => path.trim()).filter(Boolean).join('\n');
    }
    this.settings.previousDateFormats = Array.isArray(this.settings.previousDateFormats) ? this.settings.previousDateFormats : [];
    this.settings.heatmapDateSources = Array.isArray(this.settings.heatmapDateSources)
      ? this.settings.heatmapDateSources.filter((entry) => entry && typeof entry.path === 'string' && typeof entry.created === 'string' && typeof entry.modified === 'string') : [];
    if (!isValidDateFormat(this.settings.dateFormat, this.settings.dateWeekdayLanguage)) this.settings.dateFormat = DEFAULT_DATE_FORMAT;
    this.settings.extraProperties = (Array.isArray(this.settings.extraProperties) ? this.settings.extraProperties : DEFAULT_EXTRA_PROPERTIES)
      .map((property) => ({ ...property }));
    this.settings.propertyOrder = this.getPropertyOrder();
    this.data = { version: 1, sessions: Array.isArray(stored.sessions) ? stored.sessions : [] };
    this.data.sessions = this.data.sessions.map((session) => {
      if (session.end) return session;
      const end = new Date(Date.parse(session.lastActivityAt || session.start) + this.getIdleTimeoutMs(session));
      return { ...session, end: end.toISOString() };
    });
    if (!Array.isArray(this.data.sessions)) this.data.sessions = [];
    this.openSessions = new Map();
    this.timers = new Map();
    this.timelineViews = new Set();
    this.heatmapMetric = 'active';
    this.snapshotTimes = new Map();
    this.suppressedPaths = new Set();
    this.lastBodyByPath = new Map();
    this.noteDates = new WeakMap();
    this.heatmapFileDates = new WeakMap();
    this.summaryFileTags = new WeakMap();
    this.heatmapMetadataActivity = null;
    this.completedBeforeCache = new WeakSet();
    this.lastCompletionState = new WeakMap();
    this.completionWrites = new WeakSet();
    this.saveTimer = null;
    this.viewRefreshTimer = null;
    this.dataWriteQueue = Promise.resolve();
    this.frontmatterWriteQueue = Promise.resolve();
    if (Platform.isDesktop) {
      this.statusItem = this.addStatusBarItem();
      this.statusItem.addClass('inktrace-status');
      this.register(bindTextTooltips(this.statusItem).dispose);
      applyReducedMotion(this.statusItem, this.settings.reduceMotion);
      this.statusIcon = this.statusItem.createSpan({ cls: 'inktrace-status-icon' });
      setIcon(this.statusIcon, 'clock-3');
      this.statusProgress = this.statusItem.createSpan({
        cls: 'inktrace-status-progress',
        attr: { role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-label': '剩余空闲时间' }
      });
      this.statusProgressFill = this.statusProgress.createSpan({ cls: 'inktrace-status-progress-fill' });
      this.statusText = this.statusItem.createSpan();
      const finishActive = () => {
        const file = this.app.workspace.getActiveFile();
        if (isMarkdownFile(file) && this.openSessions.has(file.path)) void this.finishWriting(file.path);
      };
      this.statusItem.addEventListener('click', finishActive);
      this.statusItem.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          finishActive();
        }
      });
    }
    this.registerInterval(window.setInterval(() => this.updateCountdowns(), 1000));

    this.registerView(VIEW_TYPE_INKTRACE, (leaf) => new InkTraceView(leaf, this));
    const ribbon = this.addRibbonIcon('clock-3', '打开 InkTrace 时间线', () => this.activateView());
    ribbon.addClass('inktrace-ribbon');
    setTooltipText(ribbon, '打开 InkTrace 时间线');
    this.register(bindTextTooltips(ribbon).dispose);
    this.addCommand({
      id: 'finish-writing',
      name: '结束所有当前写作区段',
      checkCallback: (checking) => {
        if (!this.openSessions.size) return false;
        if (!checking) void this.finishWriting();
        return true;
      }
    });
    this.addCommand({
      id: 'open-timeline',
      name: '打开 InkTrace 时间线',
      callback: () => this.activateView()
    });
    this.addCommand({
      id: 'mark-current-note-complete',
      name: '标记当前笔记已完成',
      checkCallback: (checking) => {
        const file = this.getActiveMarkdownFile();
        if (!file || this.isExcluded(file.path)) return false;
        if (!checking) this.markComplete(file);
        return true;
      }
    });
    this.addCommand({
      id: 'export-data',
      name: '导出 InkTrace 写作数据',
      callback: () => this.exportData()
    });
    this.addCommand({
      id: 'initialize-note-properties',
      name: '初始化当前笔记属性',
      checkCallback: (checking) => {
        const file = this.getActiveMarkdownFile();
        if (!file || this.isExcluded(file.path)) return false;
        if (!checking) void this.initializeNoteProperties(file);
        return true;
      }
    });
    this.addCommand({
      id: 'initialize-all-note-properties',
      name: '初始化所有笔记属性',
      callback: () => this.initializeAllNoteProperties()
    });
    this.addSettingTab(new InkTraceSettingTab(this.app, this));

    this.registerEvent(this.app.workspace.on('editor-change', (editor, info) => {
      const file = info?.file || this.getActiveMarkdownFile();
      if (!isMarkdownFile(file)) return;
      const content = editor?.getValue?.();
      if (typeof content === 'string') {
        const body = stripFrontmatter(content);
        const previousBody = this.lastBodyByPath.get(file.path);
        this.lastBodyByPath.set(file.path, body);
        if (previousBody !== undefined && previousBody === body) return;
      }
      if (!this.settings.trackingEnabled || this.isExcluded(file.path) || this.suppressedPaths.has(file.path)) return;
      this.recordEdit(file);
    }));

    this.registerEvent(this.app.workspace.on('layout-change', () => this.refreshViews()));
    this.registerEvent(this.app.workspace.on('active-leaf-change', (leaf) => {
      const view = leaf?.view;
      if (view instanceof MarkdownView && view.file && view.editor) {
        this.lastBodyByPath.set(view.file.path, stripFrontmatter(view.editor.getValue()));
      }
      this.updateStatusCountdown();
    }));
    this.registerEvent(this.app.workspace.on('file-open', (file) => {
      const view = this.app.workspace.getActiveViewOfType(MarkdownView);
      if (view?.file && view.file === file && view.editor) this.lastBodyByPath.set(file.path, stripFrontmatter(view.editor.getValue()));
      this.updateStatusCountdown();
    }));
    this.registerEvent(this.app.metadataCache.on('changed', (file, _data, cache) => {
      let overviewChanged = false;
      if (isMarkdownFile(file)) {
        const tracksHeatmap = this.heatmapMetadataActivity && this.includesInHeatmap(file.path);
        const tracksSummary = this.summaryFileTags.has(file) && this.includesInVaultSummary(file.path);
        const tracksNoteTimeline = this.settings.timelineStyle === 'notes' && this.timelineViews.size > 0 && !this.isExcluded(file.path);
        if (tracksHeatmap || tracksSummary || tracksNoteTimeline) {
          const previousDates = this.noteDates.get(file);
          const newDates = this.getNoteDates(file, cache?.frontmatter);
          const heatmapChanged = Boolean(tracksHeatmap && this.updateHeatmapMetadataForFile(file));
          const kind = this.settings.noteTimelineDate;
          const timelineChanged = tracksNoteTimeline && previousDates?.timestamps[kind] !== newDates.timestamps[kind];
          overviewChanged = heatmapChanged || timelineChanged || (tracksSummary &&
            (previousDates?.created !== newDates.created || this.summaryFileTags.get(file) !== this.getSummaryTags(cache).join('\n')));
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
    this.registerEvent(this.app.vault.on('modify', (file) => {
      if (!this.heatmapMetadataActivity || !this.settings.includeExcludedInHeatmap ||
        !isMarkdownFile(file) || !this.isExcluded(file.path) || this.isHeatmapPathExcluded(file.path)) return;
      if (this.updateHeatmapMetadataForFile(file)) this.scheduleViewRefresh();
    }));
    const onVaultCollectionChange = (file: TAbstractFile) => {
      if (!isMarkdownFile(file) && !(file instanceof TFolder)) return;
      if (this.includesInHeatmap(file.path)) this.heatmapMetadataActivity = null;
      this.scheduleViewRefresh();
    };
    this.registerEvent(this.app.vault.on('create', onVaultCollectionChange));
    this.registerEvent(this.app.vault.on('delete', (file) => {
      if (isMarkdownFile(file) || file instanceof TFolder) {
        const deleted = (path: string) => path === file.path || (file instanceof TFolder && path.startsWith(`${file.path}/`));
        if (this.removeSessions(deleted)) this.scheduleSave();
        this.heatmapMetadataActivity = null;
      }
      onVaultCollectionChange(file);
    }));
    this.registerEvent(this.app.vault.on('rename', (file, oldPath) => {
      const renamedPath = (path: string) => path === oldPath || (file instanceof TFolder && path.startsWith(`${oldPath}/`))
        ? `${file.path}${path.slice(oldPath.length)}` : path;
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
      if (view instanceof MarkdownView && view.file && view.editor) {
        this.lastBodyByPath.set(view.file.path, stripFrontmatter(view.editor.getValue()));
      }
    });
    this.app.workspace.onLayoutReady(() => { if (this.settings.writeFrontmatter) void this.migrateLegacyProperties(); });
    this.updateStatusCountdown();
  }

  async onunload() {
    this.unloading = true;
    this.initializationModal?.close();
    this.snapshotModal?.close();
    this.timelineModal?.close();
    this.app.workspace.detachLeavesOfType(VIEW_TYPE_INKTRACE);
    for (const filePath of Array.from(this.openSessions.keys())) this.finalizeSession(filePath, new Date());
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
    this.dataWriteQueue = write.catch(() => {});
    await write;
  }

  async saveSettings() {
    await this.persistData();
  }

  getPropertyOrder() {
    const names = [...WRITING_PROPERTIES, ...this.settings.extraProperties.map((property) => property.name)];
    const order = Array.isArray(this.settings.propertyOrder) ? this.settings.propertyOrder : DEFAULT_PROPERTY_ORDER;
    return [...new Set([...order.filter((name) => names.includes(name)), ...names])];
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
        this.frontmatterWriteQueue = operation.catch((error) => console.error('InkTrace date normalization failed', error));
        await this.frontmatterWriteQueue;
      }
    }
  }

  isTrackedPropertySet(properties: Frontmatter) {
    return ['writing time', 'writing sessions', 'writing status', 'date completed'].some((name) => hasProperty(properties, name));
  }

  needsDateNormalization(properties: Frontmatter, previousFormat?: string) {
    return DATE_PROPERTIES.some((name) => hasProperty(properties, name)
      && normalizePropertyDate(properties[name], this.settings, previousFormat) !== properties[name]);
  }

  normalizeDates(properties: Frontmatter, previousFormat?: string) {
    for (const name of DATE_PROPERTIES) {
      if (hasProperty(properties, name)) properties[name] = normalizePropertyDate(properties[name], this.settings, previousFormat);
    }
  }

  async normalizeNoteDates(file: TFile, previousFormat?: string) {
    const path = file.path;
    if (this.isExcluded(path)) return;
    this.suppressedPaths.add(path);
    try {
      await this.app.fileManager.processFrontMatter(file, (properties) => this.normalizeDates(properties, previousFormat));
    } finally {
      this.suppressedPaths.delete(path);
    }
  }

  async applyDateFormat(format: string, locale: string) {
    const operation = this.frontmatterWriteQueue.then(async () => {
      const previousFormat = this.settings.dateFormat;
      this.settings.previousDateFormats = [...new Set([previousFormat, ...this.settings.previousDateFormats])];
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
        try { await this.normalizeNoteDates(file, previousFormat); changed++; }
        catch (error) { failed++; console.error('InkTrace date normalization failed', file.path, error); }
      }
      new Notice(`日期格式已应用：${changed} 篇${failed ? `，${failed} 篇失败` : ''}`);
      this.refreshOverviewViews();
    });
    this.frontmatterWriteQueue = operation.catch((error) => console.error('InkTrace date format update failed', error));
    await operation;
  }

  queuePropertyWrite(file: TFile, options: PropertyWriteOptions = {}) {
    const operation = this.frontmatterWriteQueue.then(() => this.updateNoteProperties(file, options));
    this.frontmatterWriteQueue = operation.catch((error) => console.error('InkTrace frontmatter update failed', error));
    return operation;
  }

  getMappedProperty(name: string, source: unknown, target: unknown): unknown {
    if (isEmptyProperty(source)) return undefined;
    if (name === 'tags' || name === 'aliases') {
      const tags = name === 'tags';
      const incoming = readPropertyList(source, tags);
      const existing = readPropertyList(target, tags);
      if (!incoming?.length || !existing) return undefined;
      const unique = new Map<string, string>();
      for (const entry of [...existing, ...incoming]) {
        const key = tags ? entry.toLowerCase() : entry;
        if (!unique.has(key)) unique.set(key, entry);
      }
      return [...unique.values()];
    }
    if (!isEmptyProperty(target)) return undefined;
    if (DATE_PROPERTIES.includes(name)) {
      const date = parseStoredDate(source, this.settings);
      return date ? formatPropertyDate(date, this.settings) : undefined;
    }
    if (name === 'writing sessions') {
      const count = typeof source === 'string' ? Number(source) : source;
      return typeof count === 'number' && Number.isSafeInteger(count) && count >= 0 ? count : undefined;
    }
    if (name === 'writing time') {
      if (typeof source === 'number') return Number.isFinite(source) && source >= 0 ? formatTotalTime(source) : undefined;
      return typeof source === 'string' && /^\d+:[0-5]\d:[0-5]\d$/.test(source.trim()) ? source.trim() : undefined;
    }
    if (name === 'writing status') return typeof source === 'string' ? source.trim() : undefined;
    return source;
  }

  confirmPropertyInitialization(files: TFile[], file?: TFile): Promise<PropertyMapping | null> {
    if (this.initializationModal || this.unloading || !files.length) return Promise.resolve(null);
    const notes: Frontmatter[] = files.map((item) => this.app.metadataCache.getFileCache(item)?.frontmatter ?? {});
    if (file) {
      const view = this.app.workspace.getActiveViewOfType(MarkdownView);
      if (view?.file === file && view.editor) {
        const info = getFrontMatterInfo(view.editor.getValue());
        const properties: unknown = info.exists ? parseYaml(info.frontmatter) : {};
        if (properties != null && (typeof properties !== 'object' || Array.isArray(properties))) {
          throw new Error('笔记 YAML 不是属性映射。');
        }
        notes[0] = (properties ?? {}) as Frontmatter;
      }
    }
    const sourceNames = new Set<string>();
    for (const properties of notes) {
      for (const name of Object.keys(properties)) if (name.trim()) sourceNames.add(name);
    }
    const sources = [...sourceNames].sort((a, b) => a.localeCompare(b));
    const names = [...new Set([...this.getPropertyOrder(), 'tags', 'aliases'])];
    const fields = names.map((name) => {
      const [label, defaultRule] = INITIALIZATION_RULES.get(name) ??
        [name, '使用 InkTrace 设置中的默认值。'];
      const usesList = name === 'tags' || name === 'aliases';
      const rule = usesList && !this.settings.extraProperties.some((property) => property.name === name)
        ? '未配置默认值，保留原有状态。' : defaultRule;
      return {
        name,
        label,
        rule,
        describeSource: (source: string) => {
          if (file) {
            const properties = notes[0];
            const target = hasProperty(properties, name) ? properties[name] : undefined;
            if (!isEmptyProperty(target) && (!source || !usesList)) return '将保留现有目标值。';
            if (!source) return '当前目标字段缺失或为空。';
            if (!hasProperty(properties, source) || isEmptyProperty(properties[source])) return '所选源字段为空。';
            if (this.getMappedProperty(name, properties[source], target) === undefined) return '所选字段的值无法用于此属性。';
            return usesList ? '将合并所选源字段。' : '将读取所选源字段。';
          }
          if (!source) {
            return '';
          }
          const available = notes.filter((properties) => hasProperty(properties, source) &&
            this.getMappedProperty(name, properties[source], hasProperty(properties, name) ? properties[name] : undefined) !== undefined).length;
          return `所选源字段可用于 ${available} / ${notes.length} 篇笔记。`;
        }
      };
    });
    return new Promise((resolve) => {
      this.initializationModal = new PropertyInitializationModal(
        this.app, file ? file.path : `对 ${files.length} 篇未排除的笔记应用同一套对应关系`,
        fields, sources, this.settings.moveInlineTags, (selection) => {
          this.initializationModal = null;
          resolve(selection);
        }
      );
      this.initializationModal.open();
    });
  }

  async initializeNoteProperties(file: TFile, notify = true) {
    if (this.isExcluded(file.path)) {
      if (notify) new Notice(`已跳过排除的笔记：${file.basename}`);
      return;
    }
    try {
      const mapping = notify ? await this.confirmPropertyInitialization([file], file) : undefined;
      if (mapping === null || this.unloading) return;
      const moved = await this.queuePropertyWrite(file, { moveTags: notify && this.settings.moveInlineTags, mapping });
      if (notify) new Notice(`已初始化属性：${file.basename}${moved ? `，迁移 ${moved} 个正文标签` : ''}`);
    } catch (error) {
      if (notify) new Notice(`属性初始化失败：${file.basename}。${error instanceof Error ? error.message : String(error)}`);
    }
  }

  async initializeAllNoteProperties() {
    if (this.bulkInitialization) {
      new Notice('正在初始化笔记，请等待当前操作结束。');
      return this.bulkInitialization;
    }
    const files = this.app.vault.getMarkdownFiles();
    const eligible = files.filter((file) => !this.isExcluded(file.path));
    if (!eligible.length) {
      new Notice('没有可初始化的笔记。');
      return;
    }
    const mapping = await this.confirmPropertyInitialization(eligible);
    if (mapping === null || this.unloading) return;
    const approved = new Set(eligible);
    const report: BulkInitializationReport = { initialized: 0, skipped: 0, movedTags: 0, failed: [], remaining: 0 };
    const progress = new Notice(`正在初始化笔记 0/${files.length}`, 0);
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
        progress.setMessage(`正在初始化笔记 ${index + 1}/${files.length} · 已跳过 ${report.skipped} 篇`);
      }
      return report;
    })();
    this.bulkInitialization = operation;
    try {
      await operation;
      const failures = report.failed.slice(0, 3).map(({ path }) => path).join('、');
      new Notice(`初始化完成：${report.initialized} 篇，跳过 ${report.skipped} 篇，迁移 ${report.movedTags} 个正文标签，失败 ${report.failed.length} 篇${failures ? `（${failures}）` : ''}${report.remaining ? `，剩余 ${report.remaining} 篇` : ''}`, 10000);
      if (report.failed.length) console.error('InkTrace 批量初始化失败的笔记', report.failed);
      return report;
    } finally {
      progress.hide();
      this.bulkInitialization = null;
    }
  }

  async updateNoteProperties(file: TFile, { updateSummary = false, markComplete = false, moveTags = false, mapping }: PropertyWriteOptions = {}) {
    const path = file.path;
    if (this.isExcluded(path)) throw new Error('此笔记已被排除。');
    if (updateSummary) await this.saveOpenNotes(new Set([path]));
    const stat = await this.app.vault.adapter.stat(path);
    if (!stat || stat.type !== 'file') throw new Error('无法读取文件的创建与修改时间。');
    const sessions = this.data.sessions.filter((session) => session.filePath === path);
    const last = sessions.reduce<WritingSession | null>((latest, session) =>
      !latest || Date.parse(session.lastActivityAt) > Date.parse(latest.lastActivityAt) ? session : latest, null);
    const totalSeconds = sessions.reduce((total, session) => total + session.activeSeconds, 0);
    const defaults: Frontmatter = {
      'date created': formatPropertyDate(stat.ctime, this.settings),
      'date modified': formatPropertyDate(stat.mtime, this.settings),
      'date completed': null,
      'writing time': formatTotalTime(totalSeconds),
      'writing sessions': sessions.length,
      'writing status': null
    };
    const update = (properties: Frontmatter, original?: Frontmatter) => {
      if (this.isExcluded(file.path)) throw new Error('此笔记已被排除。');
      if (mapping?.size) {
        const sources = original ?? { ...properties };
        for (const [target, source] of mapping) {
          if (!hasProperty(sources, source)) continue;
          const value = this.getMappedProperty(target, sources[source], hasProperty(properties, target) ? properties[target] : undefined);
          if (value !== undefined) Object.defineProperty(properties, target, { value, enumerable: true, configurable: true, writable: true });
        }
      }
      migratePropertyNames(properties);
      this.normalizeDates(properties);
      for (const [name, value] of Object.entries(defaults)) {
        if (!hasProperty(properties, name) || (value !== null &&
          (mapping ? isEmptyProperty(properties[name]) : properties[name] === null || properties[name] === ''))) {
          properties[name] = value;
        }
      }
      for (const { name, value } of this.settings.extraProperties) {
        if (!hasProperty(properties, name) || (mapping && isEmptyProperty(properties[name]))) {
          Object.defineProperty(properties, name, { value: JSON.parse(JSON.stringify(value)), enumerable: true, configurable: true, writable: true });
        }
      }
      if (updateSummary && last) {
        properties['date modified'] = formatPropertyDate(last.lastActivityAt, this.settings);
        properties['writing time'] = defaults['writing time'];
        properties['writing sessions'] = sessions.length;
      }
      if (markComplete) {
        properties['writing status'] = 'done';
        properties['date completed'] = formatPropertyDate(new Date(), this.settings);
      }
      const keys = [...new Set([...this.getPropertyOrder(), ...Object.keys(properties)])];
      const ordered = keys.filter((name) => hasProperty(properties, name)).map((name) => [name, properties[name]] as const);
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

  async getCurrentTagMetadata(file: TFile, source: string) {
    const cache = this.app.metadataCache as InternalMetadataCache;
    const bytes = new TextEncoder().encode(source);
    const parsed = await cache.computeMetadataAsync?.(bytes.buffer);
    if (parsed) return parsed;
    // A cached parse is safe only when it describes these exact bytes.
    const hash = await crypto.subtle.digest('SHA-256', bytes);
    const hex = Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, '0')).join('');
    const metadata = cache.getFileCache(file);
    if (metadata && cache.fileCache?.[file.path]?.hash === hex) return metadata;
    throw new Error('无法确认当前正文的标签位置，请保存笔记后重试。');
  }

  async moveInlineTagsToProperties(file: TFile, updateProperties: (properties: Frontmatter, original?: Frontmatter) => void) {
    const views = this.app.workspace.getLeavesOfType('markdown').map((leaf) => leaf.view)
      .filter((view): view is MarkdownView => view instanceof MarkdownView && view.file === file && Boolean(view.editor));
    for (const view of views) await view.save?.();
    const source = await this.app.vault.read(file);
    const metadata = await this.getCurrentTagMetadata(file, source);
    const tags = metadata.tags || [];
    if (!tags.length) {
      await this.app.fileManager.processFrontMatter(file, updateProperties);
      return 0;
    }
    const frontmatterEnd = metadata.frontmatterPosition?.end.offset || 0;
    let properties: Frontmatter = {};
    if (frontmatterEnd) {
      const header = source.slice(0, frontmatterEnd).match(/^\uFEFF?---[ \t]*\r?\n([\s\S]*?)^---[ \t]*$/m);
      if (!header) throw new Error('无法确认 YAML 边界，已保留正文标签。');
      properties = parseYaml(header[1]) ?? {};
      if (typeof properties !== 'object' || Array.isArray(properties)) throw new Error('笔记 YAML 不是属性映射。');
    }
    const existing = properties.tags;
    let combined: unknown[];
    if (existing == null) combined = [];
    else if (typeof existing === 'string') combined = existing.split(/[,\s]+/).filter(Boolean);
    else if (Array.isArray(existing)) combined = [...existing];
    else throw new Error('现有 tags 属性无法安全合并。');
    const seen = new Set(combined.map((tag) => String(tag).replace(/^#/, '').toLowerCase()));
    let body = source.slice(frontmatterEnd);
    for (const tag of [...tags].sort((a, b) => b.position.start.offset - a.position.start.offset)) {
      const start = tag.position.start.offset;
      const end = tag.position.end.offset;
      if (start < frontmatterEnd || source.slice(start, end) !== tag.tag) throw new Error('标签位置与正文不一致，已保留原文。');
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
    const eol = source.includes('\r\n') ? '\r\n' : '\n';
    const yaml = stringifyYaml(properties).trimEnd().replace(/\r?\n/g, eol);
    const bom = source.startsWith('\uFEFF') ? '\uFEFF' : '';
    if (!frontmatterEnd && bom) body = body.slice(1);
    const result = `${bom}---${eol}${yaml}${eol}---${frontmatterEnd ? '' : eol}${body}`;
    const baseline = stripFrontmatter(result);
    try {
      await this.app.vault.process(file, (current) => {
        if (this.isExcluded(file.path)) throw new Error('此笔记已被排除。');
        if (current !== source || views.some((view) => view.editor.getValue().replace(/\r\n/g, '\n') !== source.replace(/\r\n/g, '\n'))) {
          throw new Error('扫描期间笔记发生变化，请重新初始化。');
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
    if (this.settings.timelinePlacement === 'modal') {
      if (!this.timelineModal) {
        this.timelineModal = new InkTraceModal(this);
        this.timelineModal.open();
      }
      return;
    }
    const leaves = this.app.workspace.getLeavesOfType(VIEW_TYPE_INKTRACE);
    let leaf: WorkspaceLeaf | null | undefined = leaves.find((entry) => entry.getRoot() !== this.app.workspace.rootSplit);
    if (!leaf) {
      leaf = this.app.workspace.getRightLeaf(false);
      if (!leaf) return;
      await leaf.setViewState({ type: VIEW_TYPE_INKTRACE, active: true });
    }
    this.app.workspace.revealLeaf(leaf);
  }

  async openTimelineTab(source: InkTraceTimeline) {
    const view = source.captureView();
    const workspace = this.app.workspace;
    const leaf = workspace.getLeaf('tab');
    await leaf.setViewState({ type: VIEW_TYPE_INKTRACE, active: true });
    await workspace.revealLeaf(leaf);
    if (leaf.view instanceof InkTraceView) leaf.view.timeline?.restoreView(view);
    if (this.timelineModal?.timeline === source) this.timelineModal?.close();
  }

  getActiveMarkdownFile() {
    const view = this.app.workspace.getActiveViewOfType(MarkdownView);
    return view?.file || null;
  }

  getIdleTimeoutMs(session: WritingSession) {
    return (session.idleTimeoutMinutes ?? this.settings.idleTimeoutMinutes) * 60000;
  }

  getRemainingTime(session: WritingSession) {
    const timeout = this.getIdleTimeoutMs(session);
    return Math.min(timeout, Math.max(0, Date.parse(session.lastActivityAt) + timeout - Date.now()));
  }

  getFileRecovery() {
    const app = this.app as App & { internalPlugins?: InternalPluginRegistry };
    const core = app.internalPlugins?.getPluginById?.('file-recovery');
    return core?.enabled ? core.instance : null;
  }

  async readSnapshots(path: string) {
    const recovery = this.getFileRecovery();
    if (!recovery?.db) throw new Error('File Recovery is unavailable');
    // Obsidian's internal IndexedDB schema, verified on desktop 1.15.1.
    const store = recovery.db.transaction('backups', 'readonly').store;
    const rows = await store.index('path').getAll(path);
    return rows.filter((row) => Number.isFinite(row.ts) && typeof row.data === 'string');
  }

  getSnapshotTimes(path: string) {
    if (!this.getFileRecovery()?.db) return Promise.resolve(null);
    const now = Date.now();
    const cached = this.snapshotTimes.get(path);
    if (cached && cached.expires > now) return cached.result;
    const result = this.readSnapshots(path)
      .then((rows) => rows.map(({ ts }) => ({ ts })))
      .catch(() => null);
    this.snapshotTimes.set(path, { expires: now + 30000, result });
    return result;
  }

  matchSnapshots<T extends SnapshotTime>(session: WritingSession, snapshots: T[]) {
    const start = Date.parse(session.start);
    const lastEdit = Date.parse(session.lastActivityAt || session.start);
    const interval = Number(this.getFileRecovery()?.options?.intervalMinutes);
    let end = lastEdit + (Number.isFinite(interval) && interval > 0 ? interval : 5) * 60000;
    for (const next of this.data.sessions) {
      if (next.filePath !== session.filePath) continue;
      const nextStart = Date.parse(next.start);
      if (nextStart > lastEdit) end = Math.min(end, nextStart - 1);
    }
    return snapshots.filter(({ ts }) => ts >= start && ts <= end).sort((a, b) => b.ts - a.ts);
  }

  openSnapshot(session: WritingSession, showNote?: () => void) {
    this.snapshotModal?.close();
    this.snapshotModal = new InkTraceSnapshotModal(this, session, showNote);
    this.snapshotModal.open();
  }

  updateStatusCountdown() {
    const { statusItem, statusProgress, statusIcon, statusProgressFill, statusText } = this;
    if (!statusItem || !statusProgress || !statusIcon || !statusProgressFill || !statusText) return;
    const file = this.app.workspace.getActiveFile();
    const visible = this.settings.showStatusCountdown && this.settings.trackingEnabled &&
      isMarkdownFile(file) && !this.isExcluded(file.path);
    statusItem.hidden = !visible;
    if (!visible) {
      dismissWhiteTooltip(statusItem);
      return;
    }
    const session = this.openSessions.get(file.path);
    const remaining = session ? this.getRemainingTime(session) : 0;
    statusItem.toggleClass('is-writing', remaining > 0);
    statusItem.tabIndex = remaining > 0 ? 0 : -1;
    if (remaining > 0) statusItem.setAttribute('role', 'button');
    else statusItem.removeAttribute('role');
    const progress = this.settings.statusCountdownStyle === 'progress';
    statusProgress.hidden = !progress;
    statusIcon.hidden = progress;
    const remainingPercent = session ? 100 * remaining / this.getIdleTimeoutMs(session) : 0;
    statusProgressFill.style.width = `${remainingPercent}%`;
    statusProgress.setAttribute('aria-valuenow', String(Math.round(remainingPercent)));
    statusProgress.setAttribute('aria-valuetext', formatCountdown(remaining));
    const description = remaining > 0 ? `写作 · ${formatCountdown(remaining)} 后暂停` : '写作已暂停';
    statusText.textContent = progress ? formatCountdown(remaining) : description;
    const tooltip = `${file.basename} · ${description}${remaining > 0 ? ' · 点击结束本次写作' : ''}`;
    setTooltipText(statusItem, tooltip);
    if (remaining > 0) statusItem.setAttribute('aria-label', tooltip);
    else statusItem.removeAttribute('aria-label');
  }

  updateCountdowns() {
    this.updateStatusCountdown();
    const today = beijingDayStart(Date.now());
    for (const view of this.timelineViews) {
      if (!view.notePath && view.timelineDayStart !== today) view.render();
      else view.updateCountdowns();
    }
  }

  isExcluded(path: string) {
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

  removeSessions(matches: (path: string) => boolean) {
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

  recordEdit(file: TFile) {
    const now = new Date();
    const filePath = file.path;
    const current = this.openSessions.get(filePath);
    if (current) {
      const timeoutMs = this.getIdleTimeoutMs(current);
      const previous = new Date(current.lastActivityAt).getTime();
      const delta = now.getTime() - previous;
      if (delta <= timeoutMs) {
        current.activeSeconds += Math.max(0, delta / 1000);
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

  startSession(filePath: string, start: Date) {
    const session: WritingSession = {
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

  scheduleFinalize(filePath: string) {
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

  finalizeSession(filePath: string, end = new Date(), skipSummary = false) {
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

  async finishWriting(filePath?: string) {
    const sessions = [...this.openSessions.values()].filter((session) => filePath === undefined || session.filePath === filePath);
    if (!sessions.length) return;
    const paths = new Set(sessions.map((session) => session.filePath));
    for (const session of sessions) this.finalizeSession(session.filePath, new Date(session.lastActivityAt), true);
    this.refreshViews();
    try {
      await this.persistData();
    } catch (error) {
      this.scheduleSave();
      console.error('InkTrace: 写作区段保存失败', error);
      new Notice('InkTrace 写作记录保存失败，将重新尝试');
      return;
    }
    try {
      // Flush pending editor changes before writing YAML into the note.
      await this.saveOpenNotes(paths);
      if (this.settings.writeFrontmatter) {
        for (const path of paths) await this.writeFrontmatterSummary(path);
      }
      new Notice(`已结束 ${sessions.length} 个写作区段`);
    } catch (error) {
      console.error('InkTrace: 结束写作后保存笔记失败', error);
      new Notice('InkTrace 写作记录已保存，但笔记或属性写入失败');
    }
  }

  async saveOpenNotes(paths: Set<string>) {
    for (const leaf of this.app.workspace.getLeavesOfType('markdown')) {
      const view = leaf.view;
      if (view instanceof MarkdownView && view.file && paths.has(view.file.path)) await view.save();
    }
  }

  queueFrontmatterSummary(filePath: string) {
    void this.writeFrontmatterSummary(filePath).catch(() => {});
  }

  async writeFrontmatterSummary(filePath: string) {
    const file = this.app.vault.getAbstractFileByPath(filePath);
    if (!isMarkdownFile(file) || this.isExcluded(filePath)) return;
    await this.queuePropertyWrite(file, { updateSummary: true });
  }

  async markComplete(file: TFile) {
    if (this.completionWrites.has(file)) return;
    this.completionWrites.add(file);
    try {
      await this.queuePropertyWrite(file, { markComplete: true });
      if (!isNoteCompleted(this.app.metadataCache.getFileCache(file)?.frontmatter)) this.completedBeforeCache.add(file);
      new Notice(`已标记完成：${file.basename}`);
    } catch (error) {
      new Notice(`标记完成失败：${file.basename}`);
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
    }, 1000);
  }

  getVisibleSessions(rangeStart: number, rangeEnd: number) {
    const visible: TimelineSession[] = [];
    for (const session of this.data.sessions) {
      const firstEdit = Date.parse(session.start);
      const lastEdit = Date.parse(session.lastActivityAt || session.start);
      const start = Math.max(firstEdit, rangeStart);
      const end = Math.min(lastEdit, rangeEnd);
      if (!(start <= end) || this.isExcluded(session.filePath)) continue;
      const activeSeconds = firstEdit === lastEdit ? session.activeSeconds
        : session.activeSeconds * (end - start) / (lastEdit - firstEdit);
      visible.push({ session, start, end, activeSeconds });
    }
    return visible;
  }

  getFileSystemDates(file: TFile): NoteDates {
    return {
      created: parseStoredDate(file.stat.ctime, this.settings)?.format('YYYY-MM-DD') ?? null,
      modified: parseStoredDate(file.stat.mtime, this.settings)?.format('YYYY-MM-DD') ?? null
    };
  }

  getHeatmapDateSource(file: TFile) {
    const path = normalizeExcludedPath(file.path);
    const folders = excludedPathList(this.settings.excludedFolders).map(normalizeExcludedPath);
    return this.settings.heatmapDateSources.filter((entry) => {
      const rule = normalizeExcludedPath(entry.path);
      return rule === path || (folders.includes(rule) && path.startsWith(`${rule}/`));
    }).sort((a, b) => normalizeExcludedPath(b.path).length - normalizeExcludedPath(a.path).length)[0];
  }

  getHeatmapDates(file: TFile, onFallback?: (field: string, value: unknown, fallback: string | null) => void): NoteDates {
    if (!this.isExcluded(file.path)) return this.getNoteDates(file);
    const dates = this.getFileSystemDates(file);
    const source = this.getHeatmapDateSource(file);
    if (!source) return dates;
    const properties = this.app.metadataCache.getFileCache(file)?.frontmatter;
    for (const kind of ['created', 'modified'] as const) {
      const field = source[kind];
      if (!field) continue;
      const value = properties?.[field];
      const date = typeof value === 'string' || value instanceof Date ? parseStoredDate(value, this.settings) : null;
      if (date) dates[kind] = date.format('YYYY-MM-DD');
      else onFallback?.(field, value, dates[kind]);
    }
    return dates;
  }

  notifyHeatmapDateFallbacks(source: HeatmapDateSource) {
    const failures: { path: string; field: string; value: unknown; fallback: string | null }[] = [];
    for (const file of this.app.vault.getMarkdownFiles()) {
      if (!this.isExcluded(file.path) || this.getHeatmapDateSource(file) !== source) continue;
      this.getHeatmapDates(file, (field, value, fallback) => failures.push({ path: file.path, field, value, fallback }));
    }
    if (!failures.length) {
      new Notice(`已应用「${source.path}」的日期来源。`);
      return;
    }
    const message = document.createDocumentFragment();
    message.createEl('strong', { text: `已应用日期来源，${failures.length} 项日期回退为文件系统时间` });
    const list = message.createDiv({ cls: 'inktrace-date-fallback-list' });
    for (const { path, field, value, fallback } of failures) {
      const detail = list.createDiv({ cls: 'inktrace-date-fallback-item' });
      detail.createEl('strong', { text: path });
      const raw = value == null || value === '' ? '缺失或为空' : String(value);
      detail.createDiv({ text: `${field}：${raw} → ${fallback ?? '无有效系统日期'}` });
    }
    new Notice(message, 15000);
  }

  getNoteDates(file: TFile, frontmatter: Frontmatter | undefined = this.app.metadataCache.getFileCache(file)?.frontmatter) {
    const properties = frontmatter || {};
    const createdValues = [properties['date created'], properties.writing_started_at, properties.date_created, file.stat.ctime];
    const modifiedValues = [properties['date modified'], properties.writing_last_active_at, properties.date_modified, file.stat.mtime];
    const signature = JSON.stringify([createdValues, modifiedValues, this.settings.dateFormat, this.settings.dateWeekdayLanguage, this.settings.previousDateFormats]);
    const cached = this.noteDates.get(file);
    if (cached?.signature === signature) return cached;
    const firstValidDate = (values: unknown[]) => {
      for (const value of values) {
        const date = parseStoredDate(value, this.settings, { allowWeekdayMismatch: true });
        if (date) return date;
      }
      return null;
    };
    const created = firstValidDate(createdValues);
    const modified = firstValidDate(modifiedValues);
    const result: CachedNoteDates = {
      signature,
      created: created?.format('YYYY-MM-DD') ?? null,
      modified: modified?.format('YYYY-MM-DD') ?? null,
      timestamps: { created: created?.valueOf() ?? null, modified: modified?.valueOf() ?? null }
    };
    this.noteDates.set(file, result);
    return result;
  }

  getSummaryTags(cache?: CachedMetadata | null) {
    return [...new Set((cache ? getAllTags(cache) || [] : []).map((tag) => tag.toLowerCase()))].sort();
  }

  includesInVaultSummary(path: string) {
    return this.settings.includeExcludedInVaultSummary || !this.isExcluded(path);
  }

  includesInHeatmap(path: string) {
    return !this.isHeatmapPathExcluded(path) && (this.settings.includeExcludedInHeatmap || !this.isExcluded(path));
  }

  isHeatmapPathExcluded(path: string) {
    const normalized = normalizeExcludedPath(path);
    if (excludedPathList(this.settings.heatmapExcludedFiles).some((value) => normalizeExcludedPath(value) === normalized)) return true;
    const hiddenFolders = excludedPathList(this.settings.heatmapExcludedFolders).map(normalizeExcludedPath).filter(Boolean);
    if (!hiddenFolders.length) return false;
    const excludedFolders = excludedPathList(this.settings.excludedFolders).map(normalizeExcludedPath);
    return hiddenFolders.some((folder) => excludedFolders.includes(folder) &&
      (normalized === folder || normalized.startsWith(`${folder}/`)));
  }

  getVaultSummary() {
    let firstDate = null;
    const tags = new Set();
    const files = this.app.vault.getMarkdownFiles().filter((file) => this.includesInVaultSummary(file.path));
    for (const file of files) {
      const { created } = this.getNoteDates(file);
      if (created && (!firstDate || created < firstDate)) firstDate = created;
      const fileTags = this.getSummaryTags(this.app.metadataCache.getFileCache(file));
      this.summaryFileTags.set(file, fileTags.join('\n'));
      for (const tag of fileTags) tags.add(tag);
    }
    return { firstDate, noteCount: files.length, tagCount: tags.size };
  }

  getHeatmapActivity() {
    const createDay = (): HeatmapDay => ({ created: new Set(), edited: new Set(), seconds: 0, sessions: 0 });
    if (!this.heatmapMetadataActivity) {
      this.heatmapMetadataActivity = new Map();
      this.heatmapFileDates = new WeakMap();
      for (const file of this.app.vault.getMarkdownFiles()) {
        const excluded = this.isExcluded(file.path);
        if (this.isHeatmapPathExcluded(file.path) || (excluded && !this.settings.includeExcludedInHeatmap)) continue;
        const dates = this.getHeatmapDates(file);
        this.heatmapFileDates.set(file, dates);
        const { created, modified } = dates;
        for (const [date, type] of [[created, 'created'], [modified, 'edited']] as const) {
          if (!date) continue;
          const day = this.heatmapMetadataActivity.get(date) ?? createDay();
          day[type].add(file.path);
          this.heatmapMetadataActivity.set(date, day);
        }
      }
    }
    const activity = new Map(this.heatmapMetadataActivity);
    const sessionDays = new Set<string>();
    const getSessionDay = (date: string) => {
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

  updateHeatmapMetadataForFile(file: TFile) {
    if (!this.heatmapMetadataActivity || !this.includesInHeatmap(file.path)) return false;
    const previous = this.heatmapFileDates.get(file);
    const current = this.getHeatmapDates(file);
    if (previous?.created === current.created && previous.modified === current.modified) return false;
    const removePath = (date: string | null, type: 'created' | 'edited') => {
      if (!date) return;
      const day = this.heatmapMetadataActivity?.get(date);
      if (!day) return;
      day[type].delete(file.path);
      if (!day.created.size && !day.edited.size && !day.sessions && !day.seconds) this.heatmapMetadataActivity?.delete(date);
    };
    const addPath = (date: string | null, type: 'created' | 'edited') => {
      if (!date) return;
      const day = this.heatmapMetadataActivity?.get(date) ?? { created: new Set<string>(), edited: new Set<string>(), seconds: 0, sessions: 0 };
      day[type].add(file.path);
      this.heatmapMetadataActivity?.set(date, day);
    };
    removePath(previous?.created ?? null, 'created');
    removePath(previous?.modified ?? null, 'edited');
    addPath(current.created, 'created');
    addPath(current.modified, 'edited');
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
            console.error('InkTrace date refresh failed', file.path, error);
          }
        }
      }
    });
    this.frontmatterWriteQueue = operation.catch((error) => console.error('InkTrace refresh failed', error));
    await operation;
    this.refreshViews();
  }

  getStats(sessions: TimelineSession[]) {
    const notes = new Set(sessions.map(({ session }) => session.filePath));
    const activeDays = new Set<number>();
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

  refreshOverviewViews(change?: OverviewChange) {
    for (const view of this.timelineViews) if (!view.notePath) view.render(false, change);
  }

  setSharedHeatmapState(state: { period?: string; metric?: string; day?: string }) {
    if (state.period !== undefined) {
      this.settings.heatmapPeriod = state.period;
    }
    if (state.metric !== undefined) this.heatmapMetric = state.metric;
    if (state.day !== undefined) this.heatmapSelectedDay = state.day;
    this.refreshOverviewViews(state.period !== undefined || state.metric !== undefined ? 'heatmap-filter' : 'heatmap-day');
    void this.saveSettings();
  }

  refreshHeatmap() {
    this.heatmapMetadataActivity = null;
    this.refreshOverviewViews();
  }

  async openFile(path: string, newTab = false) {
    const file = this.app.vault.getAbstractFileByPath(path);
    if (isMarkdownFile(file)) {
      const workspace = this.app.workspace;
      const leaf = workspace.getLeaf(newTab ? 'tab' : false);
      await (leaf.view.getViewType() === VIEW_TYPE_INKTRACE ? workspace.getLeaf('tab') : leaf).openFile(file);
    }
  }

  async exportData() {
    const json = JSON.stringify(this.data, null, 2);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `inktrace-${new Date().toISOString().slice(0, 10)}.json`;
    anchor.click();
    URL.revokeObjectURL(url);
    new Notice('InkTrace 数据已导出');
  }
}
