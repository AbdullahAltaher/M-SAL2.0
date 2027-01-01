/**
 * Text as the server compares it (EntrySearch.key, R-ENT-11): Latin digits, lower case, no tashkeel
 * or tatweel, and أ إ آ ٱ → ا, ى → ي, ة → ه. So "قهوه" is "قَهْوَة".
 */
export function searchKey(text: string | null | undefined): string {
  return (text ?? '')
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660))
    .toLowerCase()
    .replace(/[\u064B-\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه')
    .trim();
}
