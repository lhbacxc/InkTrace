// Project the weekly grid obliquely and paint the rows from back to front.
const WEEK_WIDTH = 13;
const WEEK_SLOPE = 1;
const DAY_SKEW = 11;
const DAY_DEPTH = 8;
const MAX_HEIGHT = 64;
const PADDING = 8;
let patternSequence = 0;

export function createHeatmapBars(scroll: HTMLElement, weeks: number, label: string, hatched: boolean, compact = false) {
  const baseWidth = 2 * PADDING + weeks * WEEK_WIDTH + 7 * DAY_SKEW;
  const compression = compact ? 0.7 : 1;
  let width = 0;
  let scale = 1;
  let heightScale = 1;
  let step = WEEK_WIDTH;
  let topOffset = MAX_HEIGHT + 6;
  const layoutCells: (() => void)[] = [];
  const svg = scroll.createSvg('svg', {
    cls: hatched ? ['inktrace-heatmap-bars', 'inktrace-heatmap-bars-hatched'] : 'inktrace-heatmap-bars',
    attr: { role: 'group', 'aria-label': label }
  });
  let pattern: SVGPatternElement | undefined;
  let hatchFill: string | undefined;
  if (hatched) {
    const patternId = `inktrace-bar-hatch-${++patternSequence}`;
    pattern = svg.createSvg('defs').createSvg('pattern', {
      attr: { id: patternId, width: 4, height: 4, patternUnits: 'userSpaceOnUse' }
    });
    pattern.createSvg('path', { cls: 'inktrace-bar-hatch-line', attr: { d: 'M-1,3 L3,-1 M0,6 L6,0 M3,7 L7,3' } });
    hatchFill = `url(#${patternId})`;
  }
  const ground = svg.createSvg('g');
  const rows = Array.from({ length: 7 }, () => svg.createSvg('g'));
  const labels = new Map<number, SVGTextElement>();
  const labelLayer = svg.createSvg('g', { attr: { 'aria-hidden': 'true' } });
  const positionLabel = (week: number, text: SVGTextElement) => {
    text.setAttribute('x', String(PADDING + week * step));
    text.setAttribute('y', String(topOffset + (week * WEEK_SLOPE + 7 * DAY_DEPTH) * scale * compression + 15));
  };
  const layoutLabels = () => {
    let nextWeek = Infinity;
    for (const [week, text] of [...labels].reverse()) {
      const visible = (nextWeek - week) * step >= 26;
      text.toggleAttribute('hidden', !visible);
      if (visible) nextWeek = week;
      positionLabel(week, text);
    }
  };
  const resize = (availableWidth: number) => {
    const nextWidth = Math.max(baseWidth, Math.floor(availableWidth));
    if (width === nextWidth) return;
    width = nextWidth;
    scale = Math.min(2, Math.sqrt(width / baseWidth));
    heightScale = (1 + (scale - 1) * 0.75) * compression;
    step = (width - 2 * PADDING - 7 * DAY_SKEW * scale) / weeks;
    topOffset = MAX_HEIGHT * heightScale + 6;
    const height = Math.ceil(topOffset + (weeks * WEEK_SLOPE + 7 * DAY_DEPTH) * scale * compression + 25);
    svg.setAttribute('width', String(width));
    svg.setAttribute('height', String(height));
    svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
    pattern?.setAttribute('patternTransform', `scale(${Math.min(1.5, scale)})`);
    layoutCells.forEach((layout) => layout());
    layoutLabels();
  };
  resize(baseWidth);

  return {
    root: svg,
    resize,
    createCell(week: number, weekday: number, date: string) {
      const tile = ground.createSvg('path', { cls: 'inktrace-bar-ground', attr: { 'aria-hidden': 'true' } });
      const cell = rows[weekday].createSvg('g', {
        cls: ['inktrace-heatmap-cell', 'inktrace-heatmap-bar'],
        attr: { role: 'button', 'data-date': date }
      });
      const face = (cls: string) => {
        const surface = cell.createSvg('path', { cls });
        const overlay = hatchFill && cell.createSvg('path', { cls: 'inktrace-bar-hatch', attr: { fill: hatchFill } });
        return (shape: string) => {
          surface.setAttribute('d', shape);
          if (overlay) overlay.setAttribute('d', shape);
        };
      };
      const front = face('inktrace-bar-front');
      const side = face('inktrace-bar-side');
      const top = face('inktrace-bar-top');
      const title = cell.createSvg('title');
      const back = 0.16;
      const near = 0.84;
      let ratio = 0;
      let footprint = '';
      const project = (u: number, v: number, z = 0) =>
        `${(PADDING + (7 - weekday - v) * DAY_SKEW * scale + (week + u) * step).toFixed(2)},${(topOffset + ((week + u) * WEEK_SLOPE + (weekday + v) * DAY_DEPTH) * scale * compression - z).toFixed(2)}`;
      const drawColumn = () => {
        const height = ratio > 0 ? Math.max(2, Math.round(ratio * MAX_HEIGHT * heightScale)) : 0;
        cell.classList.toggle('is-empty', height === 0);
        if (!height) {
          top(footprint);
          front('');
          side('');
          return;
        }
        // Spread week columns across the plot while leaving space around each pillar.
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
        // Use a fixed-size seam between floor tiles even when week columns get wide.
        const gap = 0.45 / step;
        footprint = `M${project(gap, 0.03)} L${project(1 - gap, 0.03)} L${project(1 - gap, 0.97)} L${project(gap, 0.97)} Z`;
        tile.setAttribute('d', footprint);
        drawColumn();
      };
      layoutCells.push(layout);
      layout();

      return {
        cell,
        setValue(value: number) {
          if (ratio === value) return;
          ratio = value;
          drawColumn();
        },
        title
      };
    },
    labelMonth(week: number, label: string) {
      const text = labelLayer.createSvg('text');
      text.textContent = label;
      labels.set(week, text);
      layoutLabels();
    }
  };
}
