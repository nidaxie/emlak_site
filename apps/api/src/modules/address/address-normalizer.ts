// Address text helpers. Two separate purposes:
//  - display values (cleanAddressText, normalizeBuildingNo, ...) are stored
//    and shown; Turkish characters and the user's wording are kept.
//  - search keys (addressSearchKey) feed the fingerprint and, later, geocoding
//    cache keys. They are lower-cased the Turkish way and expand common
//    abbreviations, but never fold ç/ğ/ı/ö/ş/ü: "Selçuklu" and "Selcuklu"
//    stay different, so two real addresses are not merged by accident.

// C0/C1 controls, zero-width and bidi marks, line/paragraph separators, BOM.
const INVISIBLE =
  // eslint-disable-next-line no-control-regex -- control characters are stripped on purpose
  /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2028\u2029\u2060\ufeff]/g;

export function cleanAddressText(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string') return null;
  const text = value
    .normalize('NFC')
    .replace(INVISIBLE, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return text === '' ? null : text;
}

// Addresses never need markup characters; rejecting them keeps stored text
// inert wherever it is rendered.
export const SAFE_ADDRESS_TEXT = /^[^<>]*$/;

const ABBREVIATIONS = new Map<string, string>([
  ['mah', 'mahallesi'],
  ['mh', 'mahallesi'],
  ['mahalle', 'mahallesi'],
  ['cad', 'caddesi'],
  ['cd', 'caddesi'],
  ['cadde', 'caddesi'],
  ['sok', 'sokak'],
  ['sk', 'sokak'],
  ['sokağı', 'sokak'],
  ['blv', 'bulvarı'],
  ['bulv', 'bulvarı'],
  ['bul', 'bulvarı'],
  ['bulvar', 'bulvarı'],
  ['apt', 'apartmanı'],
  ['ap', 'apartmanı'],
  ['sit', 'sitesi'],
  ['blk', 'blok'],
]);

export function addressSearchKey(value: unknown): string | null {
  const text = cleanAddressText(value);
  if (text === null) return null;
  const tokens = text
    .toLocaleLowerCase('tr-TR')
    .replace(/[,;:()"']/g, ' ')
    .split(' ')
    .map((token) => token.replace(/\.+$/, ''))
    .filter((token) => token !== '')
    .map((token) => ABBREVIATIONS.get(token) ?? token);
  return tokens.length ? tokens.join(' ') : null;
}

// "No: 24 / b" -> "24/B", "24 a" -> "24A", "18 - 20" -> "18-20".
export function normalizeBuildingNo(value: unknown): string | null {
  const text = cleanAddressText(value);
  if (text === null) return null;
  const withoutPrefix = text.replace(/^(?:no|numara)\s*[:.]?\s*/i, '');
  const compact = withoutPrefix.replace(/\s+/g, '').toLocaleUpperCase('tr-TR');
  return compact === '' ? null : compact;
}

// A building number must carry a real number. "0", "-", "yok", "bilinmiyor"
// and similar placeholders are rejected; unnumbered buildings use the
// UNNUMBERED address kind instead.
export const BUILDING_NO_PATTERN =
  /^(?=.*[1-9])[0-9A-ZÇĞİÖŞÜ]+(?:[/-][0-9A-ZÇĞİÖŞÜ]+)*$/u;

// Ada / parsel: digits, optionally "12/3". Leading zeros are dropped per part
// ("0125" -> "125") but a lone "0" stays: ada 0 is how the land registry
// shows a parcel without an ada.
export function normalizeCadastralNo(value: unknown): string | null {
  const text = cleanAddressText(value);
  if (text === null) return null;
  const compact = text.replace(/\s+/g, '');
  if (!/^[0-9]+(?:[/-][0-9]+)?$/.test(compact)) return compact;
  return compact
    .split(/([/-])/)
    .map((part) => (/^[0-9]+$/.test(part) ? String(Number(part)) : part))
    .join('');
}

export const CADASTRAL_PATTERN = /^[0-9]+(?:[/-][0-9]+)?$/;
export const NO_CADASTRAL_BLOCK = '0';

export function normalizePostalCode(value: unknown): string | null {
  const text = cleanAddressText(value);
  if (text === null) return null;
  return text.replace(/\s+/g, '');
}

// Turkish postal codes: five digits, first two = plate code 01-81.
export const POSTAL_CODE_PATTERN = /^(0[1-9]|[1-7][0-9]|8[01])[0-9]{3}$/;
