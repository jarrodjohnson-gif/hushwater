// Table chat: cleaning a line, slowing down a flood, and remembering the last lines.
// These three helpers come from Ember Isle by Jarrod Johnson (server/chat.mjs), https://github.com/jarrodjohnson-gif/emberisle
const CONTROL = /(?!\u200D)[\p{Cc}\p{Cf}]/gu; // keep U+200D: it joins emoji such as families

/** A line fit to show, at most 200 characters, or null if nothing is left of it. */
export function cleanText(raw) {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.replace(CONTROL, '').replace(/ {2,}/g, ' ').trim();
  if (!cleaned || !cleaned.replace(/\u200D/g, '').trim()) return null;
  return Array.from(cleaned).slice(0, 200).join('');
}
/** Five lines at once, then one a second. */
export function allow(bucket, now, cap = 5, rate = 1) {
  bucket.tokens = Math.min(cap, bucket.tokens + Math.max(0, now - bucket.at) / 1000 * rate); bucket.at = now;
  if (bucket.tokens < 1) return false;
  bucket.tokens--; return true;
}
export function remember(list, line, limit = 50) {
  list.push(line); if (list.length > limit) list.splice(0, list.length - limit); return list;
}
