import { Searcher, SearchDelegate, StringSearcher } from 'src/search';
import { makeFuzzyMatch } from '@fixtures';
import { mockFn, mockReset } from 'jest-mock-extended';
import { prepareFuzzySearch, prepareSimpleSearch, TFile } from 'obsidian';
import { Chance } from 'chance';
import { MatchType } from 'src/types';

const chance = new Chance();

describe('searcher', () => {
  const query = 'query';
  let sut: StringSearcher;

  const mockSearchDelegate = mockFn<SearchDelegate>();

  const mockPrepareFuzzySearch = jest
    .mocked<typeof prepareFuzzySearch>(prepareFuzzySearch)
    .mockReturnValue(mockSearchDelegate);

  const mockPrepareSimpleSearch = jest
    .mocked<typeof prepareSimpleSearch>(prepareSimpleSearch)
    .mockReturnValue(mockSearchDelegate);

  afterAll(() => {
    mockPrepareFuzzySearch.mockReset();
    mockPrepareSimpleSearch.mockReset();
  });

  it('should return results using the Fuzzy matcher by default', () => {
    const text = chance.word();

    const match = makeFuzzyMatch();
    mockSearchDelegate.calledWith(text).mockReturnValueOnce(match);

    const result = Searcher.create(query).executeSearch(text);

    expect(result).toBe(match);
    expect(mockSearchDelegate).toHaveBeenCalledWith(text);
    expect(mockPrepareFuzzySearch).toHaveBeenCalledWith(query);

    mockReset(mockSearchDelegate);
    mockPrepareFuzzySearch.mockClear();
  });

  it('should return results using the simple search matcher when requested', () => {
    const text = chance.word();
    const useSimpleSearch = true;

    const match = makeFuzzyMatch();
    mockSearchDelegate.calledWith(text).mockReturnValueOnce(match);

    const result = Searcher.create(query, useSimpleSearch).executeSearch(text);

    expect(result).toBe(match);
    expect(mockSearchDelegate).toHaveBeenCalledWith(text);
    expect(mockPrepareSimpleSearch).toHaveBeenCalledWith(query);

    mockReset(mockSearchDelegate);
    mockPrepareSimpleSearch.mockClear();
  });

  it('should return null when the SearchDelegate is null', () => {
    mockPrepareFuzzySearch.mockReturnValueOnce(null);

    const result = Searcher.create(query).executeSearch(null);

    expect(result).toBe(null);
    expect(mockPrepareFuzzySearch).toHaveBeenCalledWith(query);

    mockReset(mockSearchDelegate);
    mockPrepareFuzzySearch.mockClear();
  });

  it('should not throw on null query', () => {
    expect(() => Searcher.create(null)).not.toThrow();
  });

  describe('searchWithFallback', () => {
    const text = chance.word();
    const filepath = `path/to/${text}/${text} name.md`;
    const match = makeFuzzyMatch();

    beforeAll(() => {
      sut = Searcher.create(query);
      mockSearchDelegate.calledWith(text).mockReturnValue(match);
      mockSearchDelegate.calledWith(filepath).mockReturnValue(match);
    });

    afterAll(() => {
      sut = null;
      mockReset(mockSearchDelegate);
    });

    it('should match for primary string', () => {
      const mockFile = new TFile();
      mockFile.path = text;

      const result = sut.searchWithFallback(text, mockFile);

      expect(result).toEqual(
        expect.objectContaining({
          matchType: MatchType.Primary,
          matchText: text,
          match,
        }),
      );
    });

    it('should match file basename', () => {
      const mockFile = new TFile();
      mockFile.basename = text;

      const result = sut.searchWithFallback(null, mockFile);

      expect(result).toEqual(
        expect.objectContaining({
          matchType: MatchType.Basename,
          matchText: text,
          match,
        }),
      );
    });

    it('should match file path', () => {
      const mockFile = new TFile();
      mockFile.path = text;

      const result = sut.searchWithFallback(null, mockFile);

      expect(result).toEqual(
        expect.objectContaining({
          matchType: MatchType.Path,
          matchText: mockFile.path,
          match,
        }),
      );
    });

    it("should partially match filepath and basename segments when there isn't a full basename match", () => {
      const mockFile = new TFile();
      mockFile.path = filepath;

      const result = sut.searchWithFallback(null, mockFile);

      expect(result).toEqual(
        expect.objectContaining({
          matchType: MatchType.Path,
          matchText: mockFile.path,
          match,
        }),
      );
    });

    it('should return result for secondary string with a downranked score', () => {
      const mockFile = new TFile();
      mockFile.path = text;

      const initialScore = match.score;
      mockSearchDelegate.calledWith(text).mockReturnValueOnce(match);

      const result = sut.searchWithFallback(null, mockFile);

      expect(result.matchType).toBe(MatchType.Path);
      expect(result.match).toBe(match);
      expect(result.match.score).toBe(initialScore - 1);
      expect(mockSearchDelegate).toHaveBeenCalledWith(text);

      mockReset(mockSearchDelegate);
    });
  });

  describe('acronym detection', () => {
    const acronymQuery = 'sse';
    const text = 'Show in system explorer';
    const initials = [
      [0, 1],
      [8, 9],
      [15, 16],
    ];

    // The letters fuzzy search finds first are not necessarily the initials
    const makeScatteredMatch = () =>
      makeFuzzyMatch(
        [
          [0, 1],
          [8, 9],
          [12, 13],
        ],
        -2,
      );

    afterEach(() => {
      mockReset(mockSearchDelegate);
    });

    it('should not detect acronyms by default', () => {
      const expected = makeScatteredMatch();
      mockSearchDelegate.calledWith(text).mockReturnValueOnce(makeScatteredMatch());

      const { match } = Searcher.create(acronymQuery).searchWithFallback(text);

      expect(match).toEqual(expected);
    });

    it('should flag the match and highlight the initials without changing the score', () => {
      mockSearchDelegate.calledWith(text).mockReturnValueOnce(makeScatteredMatch());

      const { match } = Searcher.create(acronymQuery, false, true).searchWithFallback(
        text,
      );

      expect(match).toEqual({ isAcronymMatch: true, matches: initials, score: -2 });
    });

    it('should ignore case and accents in the query', () => {
      mockSearchDelegate.calledWith(text).mockReturnValueOnce(makeScatteredMatch());

      const { match } = Searcher.create('ŚSE', false, true).searchWithFallback(text);

      expect(match.isAcronymMatch).toBe(true);
    });

    it('should leave the match unchanged when the query is not an acronym of the text', () => {
      const expected = makeScatteredMatch();
      mockSearchDelegate.calledWith(text).mockReturnValueOnce(makeScatteredMatch());

      const { match } = Searcher.create('syx', false, true).searchWithFallback(text);

      expect(match).toEqual(expected);
    });

    it('should not flag a match that is one continuous run', () => {
      const continuousText = 'Token end out';
      const expected = makeFuzzyMatch([[0, 2]]);
      mockSearchDelegate
        .calledWith(continuousText)
        .mockReturnValueOnce(makeFuzzyMatch([[0, 2]]));

      const { match } = Searcher.create('to', false, true).searchWithFallback(
        continuousText,
      );

      expect(match).toEqual(expected);
    });

    it('should return a null match when fuzzy search finds nothing', () => {
      mockSearchDelegate.calledWith(text).mockReturnValueOnce(null);

      const { match } = Searcher.create(acronymQuery, false, true).searchWithFallback(
        text,
      );

      expect(match).toBeNull();
    });

    it('should detect an acronym in the basename', () => {
      const mockFile = new TFile();
      mockFile.basename = text;
      mockSearchDelegate.calledWith(text).mockReturnValueOnce(makeScatteredMatch());

      const { match, matchType } = Searcher.create(
        acronymQuery,
        false,
        true,
      ).searchWithFallback(null, mockFile);

      expect(matchType).toBe(MatchType.Basename);
      expect(match.isAcronymMatch).toBe(true);
    });

    it('should not detect an acronym in the path', () => {
      const mockFile = new TFile();
      mockFile.basename = 'explorer';
      mockFile.path = text;
      mockSearchDelegate.calledWith(text).mockReturnValueOnce(makeScatteredMatch());

      const { match, matchType } = Searcher.create(
        acronymQuery,
        false,
        true,
      ).searchWithFallback(null, mockFile);

      expect(matchType).toBe(MatchType.Path);
      expect(match).not.toHaveProperty('isAcronymMatch');
    });
  });
});
