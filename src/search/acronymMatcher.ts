import { SearchMatchPart } from 'obsidian';

// Matches up to and including the first letter or digit of each word. Punctuation before
// that character is skipped, so the initial of "(Legacy)" is "L".
const WORD_INITIAL_REGEX = /(?:^|[\s\-_:])[^\p{L}\p{N}\s\-_:]*([\p{L}\p{N}])/gu;

// \p{M} would be too broad, because it  also covers the vowel signs that
// scripts such as Thai and Nepali spell words with.
const ACCENT_REGEX = /[\u0300-\u036f]/g;

/**
 * Removes case and accents from text, so that values can be compared without them.
 *
 * @param {string} text
 * @returns {string}
 */
export function removeCaseAndAccents(text: string): string {
  return text.normalize('NFD').replace(ACCENT_REGEX, '').toLowerCase();
}

/**
 * Checks whether query is made up of the initials of the words in text. The initials must
 * be in order, but any of them can be missing from query, including the first.
 *
 * @param {string} query the text to look for. Must already have been passed through
 * removeCaseAndAccents, so that callers can do that once and then check many items.
 * @param {string} text the text whose initials are checked.
 * @returns {(SearchMatchPart[] | null)} The position in text of each matching initial, or
 * null if some part of query is not matched.
 */
export function findAcronymMatch(query: string, text: string): SearchMatchPart[] | null {
  if (!query) {
    return null;
  }

  const matches: SearchMatchPart[] = [];
  let queryIndex = 0;

  for (const wordMatch of text.matchAll(WORD_INITIAL_REGEX)) {
    const initial = wordMatch[1];
    const plainInitial = removeCaseAndAccents(initial);

    if (query.startsWith(plainInitial, queryIndex)) {
      const end = wordMatch.index + wordMatch[0].length;
      matches.push([end - initial.length, end]);
      queryIndex += plainInitial.length;

      if (queryIndex === query.length) {
        return matches;
      }
    }
  }

  return null;
}
