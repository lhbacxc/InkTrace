const activePopups = new WeakMap<Document, { anchor: Element; popup: HTMLDivElement }>();

export function openWhiteTooltip(anchor: Element, className = '') {
  const document = anchor.ownerDocument;
  activePopups.get(document)?.popup.remove();
  const popup = document.body.createDiv({ cls: `inktrace-white-tooltip ${className}`.trim(), attr: { role: 'tooltip' } });
  activePopups.set(document, { anchor, popup });
  return popup;
}

export function dismissWhiteTooltip(root: Element) {
  const current = activePopups.get(root.ownerDocument);
  if (current && root.contains(current.anchor)) closeWhiteTooltip(current.popup);
}

export function closeWhiteTooltip(popup: HTMLDivElement | null | undefined) {
  if (!popup) return;
  popup.remove();
  const document = popup.ownerDocument;
  if (activePopups.get(document)?.popup === popup) activePopups.delete(document);
}

function positionTextTooltip(anchor: Element, popup: HTMLDivElement) {
  const { clientWidth, clientHeight } = anchor.ownerDocument.documentElement;
  const bounds = anchor.getBoundingClientRect();
  const left = (bounds.left + bounds.right - popup.offsetWidth) / 2;
  const below = bounds.bottom + 8;
  const top = below + popup.offsetHeight <= clientHeight - 8 ? below : bounds.top - popup.offsetHeight - 8;
  popup.style.left = `${Math.max(8, Math.min(left, clientWidth - popup.offsetWidth - 8))}px`;
  popup.style.top = `${Math.max(8, top)}px`;
}

export function setTooltipText(anchor: Element, text: string) {
  if (anchor.getAttribute('data-inktrace-tooltip') === text) return;
  anchor.setAttribute('data-inktrace-tooltip', text);
  const current = activePopups.get(anchor.ownerDocument);
  if (current?.anchor === anchor && current.popup.matches('.inktrace-text-tooltip')) {
    current.popup.textContent = text;
    positionTextTooltip(anchor, current.popup);
  }
}

export function bindTextTooltips(root: HTMLElement) {
  const document = root.ownerDocument;
  const window = document.defaultView!;
  const listeners = new AbortController();
  const options = { signal: listeners.signal };
  let anchor: Element | undefined;
  let timer: number | undefined;
  const find = (event: Event) => {
    const item = (event.target as Element | null)?.closest?.('[data-inktrace-tooltip]');
    return item && root.contains(item) ? item : undefined;
  };
  const hide = () => {
    window.clearTimeout(timer);
    if (anchor) dismissWhiteTooltip(anchor);
    anchor = undefined;
  };
  const show = (item: Element) => {
    if (anchor === item) return;
    hide();
    anchor = item;
    timer = window.setTimeout(() => {
      const text = item.getAttribute('data-inktrace-tooltip');
      if (!text || !item.isConnected || !item.getClientRects().length) return;
      const popup = openWhiteTooltip(item, 'inktrace-text-tooltip');
      popup.textContent = text;
      positionTextTooltip(item, popup);
    }, 350);
  };
  root.addEventListener('pointerover', (event) => {
    const item = find(event);
    if (item && event.pointerType !== 'touch' && !item.contains(event.relatedTarget as Node | null)) show(item);
  }, options);
  root.addEventListener('pointerout', (event) => {
    if (anchor === find(event) && !anchor?.contains(event.relatedTarget as Node | null)) hide();
  }, options);
  root.addEventListener('focusin', (event) => {
    const item = find(event);
    if (item?.matches(':focus-visible')) show(item);
  }, options);
  root.addEventListener('focusout', (event) => { if (anchor === find(event)) hide(); }, options);
  root.addEventListener('pointerdown', hide, options);
  document.addEventListener('scroll', hide, { ...options, capture: true, passive: true });
  document.addEventListener('keydown', (event) => { if (event.key === 'Escape') hide(); }, options);
  window.addEventListener('resize', hide, options);
  return { hide, dispose: () => { listeners.abort(); hide(); } };
}
