import { Modal, Setting } from 'obsidian';
import type { App } from 'obsidian';

export type PropertyMapping = ReadonlyMap<string, string>;

export type InitializationField = {
  name: string;
  label: string;
  rule: string;
  describeSource: (source: string) => string;
};

export class PropertyInitializationModal extends Modal {
  private mappingToApply: PropertyMapping | null = null;

  constructor(
    app: App,
    private target: string,
    private fields: InitializationField[],
    private sources: string[],
    private moveTags: boolean,
    private resolve: (selection: PropertyMapping | null) => void
  ) {
    super(app);
    this.modalEl.addClass('inktrace-modal');
  }

  onOpen() {
    this.setTitle('初始化笔记属性');
    this.contentEl.createDiv({ cls: 'inktrace-initialization-target', text: this.target });
    this.contentEl.createDiv({
      cls: 'setting-item-description',
      text: this.sources.length
        ? '为每个 InkTrace 属性选择源字段。已有目标值优先保留，标签和别名会合并去重。自定义源字段会保留。'
        : '没有可选的 YAML 属性。确认后将按下列默认规则初始化。'
    });
    if (this.moveTags) {
      this.contentEl.createDiv({ cls: 'setting-item-description', text: '正文中的 #标签会合并到 tags。' });
    }

    const rows = this.contentEl.createDiv({ cls: 'inktrace-initialization-fields' });
    const mapping = new Map<string, string>();
    for (const { name, label, rule, describeSource } of this.fields) {
      const sources = this.sources.filter((source) => source !== name);
      const row = new Setting(rows).setName(label === name ? name : `${label} · ${name}`);
      const updateDescription = (source = '') => {
        row.setDesc(`${describeSource(source)}默认规则：${rule}`);
      };
      updateDescription();
      if (!sources.length) continue;
      row.addDropdown((dropdown) => {
        dropdown.selectEl.setAttribute('aria-label', `${name} 的源字段`);
        dropdown.addOption('', '按默认规则');
        for (const source of sources) dropdown.addOption(source, source);
        dropdown.onChange((source) => {
          if (source) mapping.set(name, source);
          else mapping.delete(name);
          updateDescription(source);
        });
      });
    }
    new Setting(this.contentEl)
      .addButton((button) => button.setButtonText('取消').onClick(() => this.close()))
      .addButton((button) => button.setButtonText('确认初始化').setCta().onClick(() => {
        this.mappingToApply = mapping;
        this.close();
      }));
  }

  onClose() {
    this.contentEl.empty();
    this.resolve(this.mappingToApply);
  }
}
