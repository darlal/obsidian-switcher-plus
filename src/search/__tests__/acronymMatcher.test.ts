import { findAcronymMatch, removeCaseAndAccents } from 'src/search/acronymMatcher';

describe('acronymMatcher', () => {
  describe('removeCaseAndAccents', () => {
    it('should remove case and accents', () => {
      expect(removeCaseAndAccents('ÉcOLE')).toBe('ecole');
    });
  });

  describe('findAcronymMatch', () => {
    it('should return the position of every initial when the query is a full acronym', () => {
      const result = findAcronymMatch('sise', 'Show in system explorer');

      expect(result).toEqual([
        [0, 1],
        [5, 6],
        [8, 9],
        [15, 16],
      ]);
    });

    it('should match a partial acronym when a word in the middle is skipped', () => {
      const result = findAcronymMatch('sse', 'Show in system explorer');

      expect(result).toEqual([
        [0, 1],
        [8, 9],
        [15, 16],
      ]);
    });

    it('should match when the leading words are skipped', () => {
      const result = findAcronymMatch('osm', 'Quick Switcher++: Open in Standard Mode');

      expect(result).toEqual([
        [18, 19],
        [26, 27],
        [35, 36],
      ]);
    });

    it.each([
      { name: 'space', text: 'ab cd' },
      { name: 'tab', text: 'ab\tcd' },
      { name: 'hyphen', text: 'ab-cd' },
      { name: 'underscore', text: 'ab_cd' },
      { name: 'colon', text: 'ab:cd' },
    ])('should separate words on a $name', ({ text }) => {
      expect(findAcronymMatch('ac', text)).toEqual([
        [0, 1],
        [3, 4],
      ]);
    });

    it.each(['ab/cd', 'ab.cd', 'abCd'])(
      'should not treat "%s" as more than one word',
      (text) => {
        expect(findAcronymMatch('ac', text)).toBeNull();
      },
    );

    it('should separate words on consecutive separators', () => {
      expect(findAcronymMatch('ac', 'ab - cd')).toEqual([
        [0, 1],
        [5, 6],
      ]);
    });

    it('should use the first letter as the initial when a word has leading punctuation', () => {
      expect(findAcronymMatch('lc', '(Legacy) command')).toEqual([
        [1, 2],
        [9, 10],
      ]);
    });

    it('should ignore accents in the text', () => {
      expect(findAcronymMatch('ec', 'École centrale')).toEqual([
        [0, 1],
        [6, 7],
      ]);
    });

    it('should use a digit as an initial', () => {
      expect(findAcronymMatch('t2p', 'Top 25 players')).toEqual([
        [0, 1],
        [4, 5],
        [7, 8],
      ]);
    });

    it('should cover the whole initial when it is a surrogate pair', () => {
      expect(findAcronymMatch(removeCaseAndAccents('𝒜b'), '𝒜x bx')).toEqual([
        [0, 2],
        [4, 5],
      ]);
    });

    it.each([
      {
        name: 'a letter is not an initial',
        query: 'sho',
        text: 'Show in system explorer',
      },
      { name: 'the initials are out of order', query: 'es', text: 'Show explorer' },
      {
        name: 'the query has more letters than the text has words',
        query: 'see',
        text: 'Show explorer',
      },
      { name: 'the query contains a space', query: 's e', text: 'Show explorer' },
      {
        name: 'the query is one letter with a vowel sign',
        query: removeCaseAndAccents('नि'),
        text: 'नोट थप्नुहोस् विवरण',
      },
      { name: 'the query is empty', query: '', text: 'Show explorer' },
      { name: 'the text is empty', query: 'se', text: '' },
    ])('should return null when $name', ({ query, text }) => {
      expect(findAcronymMatch(query, text)).toBeNull();
    });
  });
});
