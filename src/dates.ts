import { moment } from 'obsidian';

export const DEFAULT_DATE_FORMAT = 'YYYY-MM-DD dddd HH:mm:ss';

type DateSettings = { dateFormat: string; dateWeekdayLanguage: string; previousDateFormats: string[] };

export function beijingDateTime(value: string | number | Date) {
  const date = value instanceof Date ? value : new Date(value);
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day} ${values.hour}:${values.minute}:${values.second}`;
}

export function formatPropertyDate(value: string | number | Date | ReturnType<typeof moment>, settings: DateSettings) {
  return moment(value).utcOffset(480).locale(settings.dateWeekdayLanguage).format(settings.dateFormat);
}

function parsePropertyDate(value: string, format: string, locale: string) {
  const hasOffset = /Z/.test(format.replace(/\[[^\]]*\]/g, ''));
  return hasOffset ? moment.parseZone(value, format, locale, true).utcOffset(480)
    : moment.utc(value, format, locale, true).utcOffset(480, true);
}

export function parseStoredDate(value: unknown, settings: DateSettings, previousFormat?: string) {
  if (value == null || value === '') return null;
  if (value instanceof Date || typeof value === 'number') {
    const date = moment(value).utcOffset(480);
    return date.isValid() ? date : null;
  }
  if (typeof value !== 'string') return null;
  const zoned = /(?:Z|[+-]\d{2}:?\d{2})$/.test(value) && moment.parseZone(value, moment.ISO_8601, true);
  if (zoned && zoned.isValid()) return zoned.utcOffset(480);
  const formats = [...new Set([previousFormat, settings.dateFormat, DEFAULT_DATE_FORMAT,
    'YYYY 年 MM 月 DD 日 dddd，HH:mm:ss',
    'YYYY-MM-DD HH:mm:ss', 'YYYY-MM-DD dddd HH:mm', 'YYYY-MM-DD HH:mm', 'YYYY-MM-DD dddd',
    'YYYY-MM-DD', ...settings.previousDateFormats].filter((format): format is string => Boolean(format)))];
  for (const format of formats) {
    for (const locale of [settings.dateWeekdayLanguage, 'en', 'zh-cn']) {
      const date = parsePropertyDate(value, format, locale);
      if (date.isValid()) return date;
    }
  }
  const iso = moment.utc(value, moment.ISO_8601, true);
  return iso.isValid() ? iso.utcOffset(480, true) : null;
}

export function normalizePropertyDate(value: unknown, settings: DateSettings, previousFormat?: string) {
  const date = parseStoredDate(value, settings, previousFormat);
  return date ? formatPropertyDate(date, settings) : value;
}

export function isValidDateFormat(format: string, locale: string) {
  return ['2023-04-05T01:02:03Z', '2026-12-20T13:26:58Z'].every((value) => {
    const sample = moment.utc(value).utcOffset(480, true).locale(locale);
    const parsed = parsePropertyDate(sample.format(format), format, locale);
    return parsed.isValid() && parsed.valueOf() === sample.valueOf();
  });
}

export function formatDateTime(iso: string | number | Date) {
  if (!iso) return '—';
  return beijingDateTime(iso);
}
