import { Component, MarkdownRenderer, TFile, getFrontMatterInfo } from 'obsidian';
import type { App } from 'obsidian';
import { closeWhiteTooltip, openWhiteTooltip } from './hover-tooltip';

const PREVIEW_DELAY = 320;
const PREVIEW_LENGTH = 2400;

export function bindNoteTimelinePreview(timeline: HTMLElement, app: App, themeHost: HTMLElement) {
  const document = timeline.ownerDocument;
  const window = document.defaultView!;
  const listeners = new AbortController();
  const options = { signal: listeners.signal };
  let timer: number | undefined;
  let active: { anchor: HTMLButtonElement; popup?: HTMLDivElement; renderer?: Component } | undefined;

  const hide = () => {
    window.clearTimeout(timer);
    const previous = active;
    active = undefined;
    previous?.renderer?.unload();
    closeWhiteTooltip(previous?.popup);
  };

  const render = async (preview: NonNullable<typeof active>) => {
    const { anchor } = preview;
    const file = app.vault.getAbstractFileByPath(anchor.dataset.notePath ?? '');
    if (!(file instanceof TFile)) return;
    let markdown: string | undefined;
    try { markdown = await app.vault.cachedRead(file); } catch { /* The file may have been moved or deleted. */ }
    if (active !== preview || !anchor.isConnected) return;

    const popup = preview.popup = openWhiteTooltip(anchor, 'inktrace-note-preview');
    popup.dataset.inktraceTheme = themeHost.dataset.inktraceTheme ?? 'system';
    popup.style.visibility = 'hidden';
    popup.createDiv({ cls: 'inktrace-note-preview-title', text: file.basename });
    if (file.parent?.path && file.parent.path !== '/') popup.createDiv({ cls: 'inktrace-note-preview-folder', text: file.parent.path });
    const time = anchor.querySelector('time')?.getAttribute('datetime');
    if (time) popup.createDiv({ cls: 'inktrace-note-preview-folder', text: new Date(time).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false }) });
    popup.createDiv({ cls: 'inktrace-note-preview-folder', text: '在新标签页打开笔记' });
    const body = popup.createDiv({ cls: 'inktrace-note-preview-body markdown-rendered', attr: { inert: '' } });
    const excerpt = markdown?.slice(getFrontMatterInfo(markdown).contentStart).trimStart();
    if (!excerpt?.trim()) {
      body.textContent = markdown === undefined ? '无法读取这篇笔记。' : '此笔记没有正文。';
    } else {
      const renderer = preview.renderer = new Component();
      renderer.load();
      try {
        const text = excerpt.length > PREVIEW_LENGTH ? `${excerpt.slice(0, PREVIEW_LENGTH).trimEnd()}…` : excerpt;
        await MarkdownRenderer.render(app, text, body, file.path, renderer);
      } catch {
        body.textContent = excerpt.slice(0, PREVIEW_LENGTH);
      }
    }
    if (active !== preview || !anchor.isConnected) return;
    const bounds = anchor.getBoundingClientRect();
    const { clientWidth, clientHeight } = document.documentElement;
    const margin = 8;
    const above = bounds.top - margin * 2;
    const below = clientHeight - bounds.bottom - margin * 2;
    const placeBelow = popup.offsetHeight <= below || below > above;
    popup.style.maxHeight = `${Math.max(0, placeBelow ? below : above)}px`;
    popup.style.left = `${Math.max(margin, Math.min(bounds.left, clientWidth - popup.offsetWidth - margin))}px`;
    popup.style.top = `${placeBelow ? bounds.bottom + margin : bounds.top - margin - popup.offsetHeight}px`;
    popup.style.visibility = '';
  };

  const show = (anchor: HTMLButtonElement) => {
    if (active?.anchor === anchor) return;
    hide();
    const preview = active = { anchor };
    timer = window.setTimeout(() => void render(preview), PREVIEW_DELAY);
  };
  const entry = (event: Event) => (event.target as Element | null)?.closest<HTMLButtonElement>('.inktrace-note-timeline-entry');
  timeline.addEventListener('pointerover', (event) => {
    const anchor = entry(event);
    if (anchor && event.pointerType !== 'touch' && !anchor.contains(event.relatedTarget as Node | null)) show(anchor);
  }, options);
  timeline.addEventListener('pointerout', (event) => {
    if (active && entry(event) === active.anchor && !active.anchor.contains(event.relatedTarget as Node | null)) hide();
  }, options);
  timeline.addEventListener('focusin', (event) => {
    const anchor = entry(event);
    if (anchor?.matches(':focus-visible')) show(anchor);
  }, options);
  timeline.addEventListener('focusout', (event) => {
    if (entry(event) === active?.anchor) hide();
  }, options);
  timeline.addEventListener('click', hide, options);
  document.addEventListener('scroll', hide, { ...options, capture: true, passive: true });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') hide();
  }, options);
  window.addEventListener('resize', hide, options);
  return () => { listeners.abort(); hide(); };
}
