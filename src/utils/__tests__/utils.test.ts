import {
  FileManager,
  TFile,
  Vault,
  normalizePath,
  parseLinktext,
  MetadataCache,
  HeadingCache,
  Notice,
} from 'obsidian';
import {
  BookmarksSuggestion,
  LinkType,
  RelationType,
  SuggestionType,
  SymbolType,
  TagSource,
} from 'src/types';
import {
  filenameFromPath,
  folderPathFromPath,
  stripMDExtensionFromPath,
  isSystemSuggestion,
  isTFolder,
  matcherFnForRegExList,
  getLinkType,
  generateMarkdownLink,
  leafHasLoadedViewOfType,
  getTFileFromLeaf,
  getHeadingBreadcrumbs,
  formatHeadingBreadcrumbs,
  getFileTags,
  formatTags,
  notifyError,
  notifyWarn,
  logError,
  logWarn,
  headingLevelClass,
  groupBy,
  modeTriggerDisplayStr,
} from 'src/utils';
import {
  getTags,
  makeAliasSuggestion,
  makeBookmarkedFileSuggestion,
  makeBookmarksPluginFileItem,
  makeBookmarksPluginFolderItem,
  makeFileSuggestion,
  makeHeading,
  makeHeadingSuggestion,
  makeLeaf,
  makeLeafDeferred,
  makeLink,
  makeRelatedItemsSuggestion,
  makeSymbolSuggestion,
  makeUnresolvedSuggestion,
  makeLoc,
} from '@fixtures';
import { MockProxy, mock, mockClear, mockReset } from 'jest-mock-extended';
import { Chance } from 'chance';

const chance = new Chance();

describe('utils', () => {
  describe('isSystemSuggestion', () => {
    it('should return true for FileSuggestion', () => {
      const sugg = makeFileSuggestion();

      const result = isSystemSuggestion(sugg);
      expect(result).toBe(true);
    });

    it('should return true for UnresolvedSuggestion', () => {
      const sugg = makeUnresolvedSuggestion();

      const result = isSystemSuggestion(sugg);
      expect(result).toBe(true);
    });

    it('should return true for AliasSuggestion', () => {
      const sugg = makeAliasSuggestion();

      const result = isSystemSuggestion(sugg);
      expect(result).toBe(true);
    });
  });

  describe('isTFolder', () => {
    it('should return true for an object with a children array', () => {
      const folderLike = { children: [] as unknown[], path: '/', name: '' };
      expect(isTFolder(folderLike)).toBe(true);
    });

    it('should return false for a file-like object (no children property)', () => {
      const fileLike = { extension: 'md', path: 'x.md', name: 'x.md' };
      expect(isTFolder(fileLike)).toBe(false);
    });

    it('should return false for null', () => {
      expect(isTFolder(null)).toBe(false);
    });

    it('should return false for undefined', () => {
      expect(isTFolder(undefined)).toBe(false);
    });

    it('should return false for an object without a children property', () => {
      expect(isTFolder({ path: '/x', name: 'x' })).toBe(false);
    });
  });

  describe('stripMDExtensionFromPath', () => {
    it('should return null on falsy input', () => {
      const result = stripMDExtensionFromPath(null);
      expect(result).toBe(null);
    });

    it('should return full path if input does not have md extension', () => {
      const file = new TFile();
      file.path = 'path/to/foo.bar';
      file.extension = 'bar';

      const result = stripMDExtensionFromPath(file);
      expect(result).toBe(file.path);
    });

    it('should strip the md extension', () => {
      const file = new TFile();
      file.path = 'path/to/foo.md';
      file.extension = 'md';

      const result = stripMDExtensionFromPath(file);
      expect(result).toBe('path/to/foo');
    });

    it('should not strip md if it is a dot file', () => {
      const file = new TFile();
      file.path = '.md';
      file.extension = 'md';

      const result = stripMDExtensionFromPath(file);
      expect(result).toBe(file.path);
    });
  });

  describe('filenameFromPath', () => {
    const mockNormalizePath = jest.mocked(normalizePath);

    beforeEach(() => {
      mockClear(mockNormalizePath);
    });

    it('should return null with falsy input', () => {
      const result = filenameFromPath(null);
      expect(result).toBe(null);
    });

    it('should return input when there is no path delimiter', () => {
      const input = 'foo.bar';
      const result = filenameFromPath(input);
      expect(result).toBe(input);
    });

    it('should return leaf segment when there is a path delimiter', () => {
      const leaf = 'foo';
      const result = filenameFromPath(`path/to/${leaf}`);
      expect(result).toBe(leaf);
    });

    it('should normalize paths', () => {
      const path = `path\\to\\filename.ext`;
      filenameFromPath(path);
      expect(mockNormalizePath).toHaveBeenCalledWith(path);
    });
  });

  describe('folderPathFromPath', () => {
    it('should return an empty string with falsy input', () => {
      const result = folderPathFromPath(null);
      expect(result).toBe('');
    });

    it('should return an empty string when there is no path delimiter', () => {
      const result = folderPathFromPath('note.md');
      expect(result).toBe('');
    });

    it('should return everything before the last path delimiter', () => {
      const result = folderPathFromPath('path/to/note.md');
      expect(result).toBe('path/to');
    });
  });

  describe('matcherFnForRegExList', () => {
    it('should not throw on falsy input', () => {
      expect(() => matcherFnForRegExList(null)).not.toThrow();
      expect(matcherFnForRegExList(null)).toBeInstanceOf(Function);
    });

    it('should log invalid regex strings to the console', () => {
      const consoleErrorSpy = jest.spyOn(console, 'error').mockReturnValueOnce();

      matcherFnForRegExList(['*']); // invalid regex

      expect(consoleErrorSpy).toHaveBeenCalledWith(
        expect.stringContaining('Error creating RegExp from string:'),
        expect.any(Error),
      );

      consoleErrorSpy.mockRestore();
    });

    test('that matcher function does not throw on falsy input', () => {
      const fn = matcherFnForRegExList(null);
      expect(() => fn(null)).not.toThrow();
      expect(fn(null)).toBe(false);
      expect(fn('')).toBe(false);
    });

    test('that matcher function returns true for any match', () => {
      const list = ['foo', 'bar', 'baz$'];
      const fn = matcherFnForRegExList(list);

      expect(fn('Lorem ipsum dolor baz')).toBe(true);
    });

    test('that matcher function returns false when there are no matches', () => {
      const list = ['foo', 'bar', 'baz$'];
      const fn = matcherFnForRegExList(list);

      expect(fn('Lorem ipsum dolor')).toBe(false);
    });
  });

  describe('getLinkType', () => {
    it('should not throw on falsy input', () => {
      expect(() => getLinkType(null)).not.toThrow();
      expect(getLinkType(null)).toBe(LinkType.None);
    });

    it('shoud parse as normal link', () => {
      const link = makeLink('foo', '[[foo]]');
      expect(getLinkType(link)).toBe(LinkType.Normal);

      const withDisplayText = makeLink('foo|bar', '[[foo|bar]]', 'bar');
      expect(getLinkType(withDisplayText)).toBe(LinkType.Normal);
    });

    it('should parse as block link', () => {
      const link = makeLink('foo#^bar', '[[foo#^bar]]');
      expect(getLinkType(link)).toBe(LinkType.Block);
    });

    it('should parse as header link', () => {
      const link = makeLink('foo#bar', '[[foo#bar]]');
      expect(getLinkType(link)).toBe(LinkType.Heading);
    });
  });

  describe('generateMarkdownLink', () => {
    const activeFile = new TFile();
    const activeFilePath = activeFile.path;
    const destFile = new TFile();
    const mockParseLinktext = jest.mocked<typeof parseLinktext>(parseLinktext);
    let mockFileManager: MockProxy<FileManager>;
    let mockVault: MockProxy<Vault>;

    beforeAll(() => {
      mockFileManager = mock<FileManager>();
      mockVault = mock<Vault>();
    });

    afterEach(() => {
      mockReset(mockFileManager);
      mockReset(mockVault);
      mockParseLinktext.mockClear();
    });

    it('should generate a link for Unresolved suggestions', () => {
      const dest = chance.word();
      const sugg = makeUnresolvedSuggestion(dest);

      const result = generateMarkdownLink(
        mockFileManager,
        mockVault,
        sugg,
        activeFilePath,
      );

      expect(mockFileManager.generateMarkdownLink).not.toHaveBeenCalled();
      expect(result).toBe(`[[${dest}]]`);
    });

    it('should generate a link for Alias suggestions', () => {
      const alias = chance.word();
      const sugg = makeAliasSuggestion(destFile, alias);

      generateMarkdownLink(mockFileManager, mockVault, sugg, activeFilePath);

      expect(mockFileManager.generateMarkdownLink).toHaveBeenCalledWith(
        destFile,
        activeFilePath,
        null,
        alias,
      );
    });

    it('should generate a link for File Bookmark suggestions', () => {
      const sugg = makeBookmarkedFileSuggestion({
        file: destFile,
        item: makeBookmarksPluginFileItem({ path: destFile.path }),
      });

      generateMarkdownLink(mockFileManager, mockVault, sugg, activeFilePath);

      expect(mockFileManager.generateMarkdownLink).toHaveBeenCalledWith(
        destFile,
        activeFilePath,
        null,
        destFile.basename,
      );
    });

    it('should generate a link for File Bookmark suggestions with the bookmark title as the link alias', () => {
      const title = chance.word();
      const sugg = makeBookmarkedFileSuggestion({
        file: destFile,
        item: makeBookmarksPluginFileItem({ path: destFile.path, title }),
      });

      generateMarkdownLink(mockFileManager, mockVault, sugg, activeFilePath);

      expect(mockFileManager.generateMarkdownLink).toHaveBeenCalledWith(
        destFile,
        activeFilePath,
        null,
        title,
      );
    });

    it('should not generate a link for non-file Bookmark suggestions', () => {
      const item = makeBookmarksPluginFolderItem();
      const sugg: BookmarksSuggestion = {
        type: SuggestionType.Bookmark,
        item,
        bookmarkPath: item.path,
        file: null,
        match: null,
      };

      const result = generateMarkdownLink(
        mockFileManager,
        mockVault,
        sugg,
        activeFilePath,
      );

      expect(result).toBeNull();
      expect(mockFileManager.generateMarkdownLink).not.toHaveBeenCalled();
    });

    it('should generate a link for Heading suggestions', () => {
      const heading = chance.sentence();
      const sugg = makeHeadingSuggestion(makeHeading(heading, 1), destFile);

      generateMarkdownLink(mockFileManager, mockVault, sugg, activeFilePath);

      expect(mockFileManager.generateMarkdownLink).toHaveBeenCalledWith(
        destFile,
        activeFilePath,
        `#${heading}`,
        heading,
      );
    });

    test('with useHeadingAsAlias disabled, it should generate a link for Heading suggestions with file basename as alias', () => {
      const heading = chance.sentence();
      const sugg = makeHeadingSuggestion(makeHeading(heading, 1), destFile);

      generateMarkdownLink(mockFileManager, mockVault, sugg, activeFilePath, {
        useHeadingAsAlias: false,
      });

      expect(mockFileManager.generateMarkdownLink).toHaveBeenCalledWith(
        destFile,
        activeFilePath,
        `#${heading}`,
        destFile.basename,
      );
    });

    test('with useBasenameAsAlias disabled, it should generate a link without an alias', () => {
      const sugg = makeFileSuggestion(destFile);

      generateMarkdownLink(mockFileManager, mockVault, sugg, activeFilePath, {
        useBasenameAsAlias: false,
      });

      expect(mockFileManager.generateMarkdownLink).toHaveBeenCalledWith(
        destFile,
        activeFilePath,
        null,
        null,
      );
    });

    it('should generate a link for heading Symbol suggestions that points directly to the heading in the destination file', () => {
      const heading = chance.sentence();
      const sugg = makeSymbolSuggestion(
        makeHeading(heading, 1),
        SymbolType.Heading,
        destFile,
      );

      generateMarkdownLink(mockFileManager, mockVault, sugg, activeFilePath);

      expect(mockFileManager.generateMarkdownLink).toHaveBeenCalledWith(
        destFile,
        activeFilePath,
        `#${heading}`,
        heading,
      );
    });

    it('should not generate a link for unsupported symbol types', () => {
      const sugg = makeSymbolSuggestion(getTags()[0], SymbolType.Tag, destFile);

      const result = generateMarkdownLink(
        mockFileManager,
        mockVault,
        sugg,
        activeFilePath,
      );

      expect(result).toBeNull();
      expect(mockFileManager.generateMarkdownLink).not.toHaveBeenCalled();
    });

    it('should generate a link for unresolved RelatedItems suggestions', () => {
      const dest = chance.word();
      const sugg = makeRelatedItemsSuggestion({
        relationType: RelationType.OutgoingLink,
        unresolvedText: dest,
        file: null,
      });

      const result = generateMarkdownLink(
        mockFileManager,
        mockVault,
        sugg,
        activeFilePath,
      );

      expect(result).toBe(`[[${dest}]]`);
    });

    it('should generate a link for block ReferenceCache that does not contain a file path', () => {
      const subpath = '#^8b7e5b';

      // link with no file path, in these cases, file path is assumed to be
      // the source file that contains/defines the ReferenceCache
      const refCache = makeLink(subpath, `[[${subpath}]]`);
      const sugg = makeSymbolSuggestion(refCache, SymbolType.Link, destFile);

      mockParseLinktext.mockReturnValueOnce({ path: '', subpath });

      generateMarkdownLink(mockFileManager, mockVault, sugg, activeFilePath);

      expect(mockFileManager.generateMarkdownLink).toHaveBeenCalledWith(
        destFile,
        activeFilePath,
        subpath,
        destFile.basename,
      );
    });

    it('should generate a link for heading ReferenceCache to another file', () => {
      const refCacheDestFile = new TFile();
      const { path: destFilePath } = refCacheDestFile;
      const displayText = chance.word();
      const subpath = `#${chance.word()}`;
      const link = `${destFilePath}${subpath}|${displayText}`;

      const refCache = makeLink(link, `[[${link}]]`, displayText);
      const sugg = makeSymbolSuggestion(refCache, SymbolType.Link, destFile);

      mockParseLinktext.mockReturnValueOnce({ path: destFilePath, subpath });

      mockVault.getFileByPath
        .calledWith(destFilePath)
        .mockReturnValueOnce(refCacheDestFile);

      generateMarkdownLink(mockFileManager, mockVault, sugg, activeFilePath);

      expect(mockFileManager.generateMarkdownLink).toHaveBeenCalledWith(
        refCacheDestFile,
        activeFilePath,
        subpath,
        displayText,
      );
    });

    it('should generate a link for ReferenceCache that is unresolved', () => {
      const displayText = chance.word();
      const path = 'NOEXIST';
      const link = `${path}|${displayText}`;

      const refCache = makeLink(link, `[[${link}]]`, displayText);
      const sugg = makeSymbolSuggestion(refCache, SymbolType.Link, destFile);

      mockParseLinktext.mockReturnValueOnce({ path, subpath: '' });

      mockVault.getFileByPath.calledWith(path).mockReturnValueOnce(null);

      const result = generateMarkdownLink(
        mockFileManager,
        mockVault,
        sugg,
        activeFilePath,
      );

      expect(mockFileManager.generateMarkdownLink).not.toHaveBeenCalled();
      expect(mockVault.getFileByPath).toHaveBeenCalledWith(path);
      expect(result).toBe(`[[${link}]]`);
    });

    it('should generate a link for ReferenceCache that is an external link (Markdown Link)', () => {
      const link = 'www.foo.com';
      const original = `[displaytext](${link})`;

      // link with no file path, in these cases, file path is assumed to be
      // the source file that contains/defines the ReferenceCache
      const refCache = makeLink(link, original);
      const sugg = makeSymbolSuggestion(refCache, SymbolType.Link, destFile);

      mockParseLinktext.mockReturnValueOnce({ path: link, subpath: '' });

      const result = generateMarkdownLink(
        mockFileManager,
        mockVault,
        sugg,
        activeFilePath,
      );

      expect(result).toBe(original);
      expect(mockFileManager.generateMarkdownLink).not.toHaveBeenCalled();
    });
  });

  describe('getTFileFromLeaf', () => {
    it('should not throw on falsy input', () => {
      expect(() => getTFileFromLeaf(null)).not.toThrow();
    });

    test('when the view is deferred, it should return the associated TFile', () => {
      const mockFile = new TFile();
      const mockLeaf = makeLeafDeferred({ file: mockFile });

      const result = getTFileFromLeaf(mockLeaf);

      expect(result).toBe(mockFile);
      expect((mockLeaf.app.vault as MockProxy<Vault>).getFileByPath).toHaveBeenCalledWith(
        mockFile.path,
      );
    });

    test('when the view is loaded, it should return the associated TFile', () => {
      const mockFile = new TFile();
      const mockLeaf = makeLeaf(mockFile);

      const result = getTFileFromLeaf(mockLeaf);

      expect(result).toEqual(mockFile);
    });
  });

  describe('leafHasLoadedViewOfType', () => {
    it('should return true if the view is not deferred and has the expected type', () => {
      const mockLeaf = makeLeaf();

      const result = leafHasLoadedViewOfType(mockLeaf, 'markdown');

      expect(result).toBe(true);
    });

    it('should return false if the view is deferred', () => {
      const mockLeaf = makeLeafDeferred();

      const result = leafHasLoadedViewOfType(mockLeaf, 'markdown');

      expect(result).toBe(false);
    });
  });

  describe('getHeadingBreadcrumbs', () => {
    let mockMetadataCache: MockProxy<MetadataCache>;
    let mockFile: TFile;

    beforeEach(() => {
      mockMetadataCache = mock<MetadataCache>();
      mockFile = new TFile();
    });

    afterEach(() => {
      mockReset(mockMetadataCache);
    });

    it('should return empty array for H1 heading (no breadcrumbs)', () => {
      // Arrange
      const h1 = makeHeading('Title', 1, makeLoc(0, 0, 0), makeLoc(0, 5, 5));
      mockMetadataCache.getFileCache.mockReturnValue({
        headings: [h1],
      });

      // Act
      const result = getHeadingBreadcrumbs(h1, mockFile, mockMetadataCache);

      // Assert
      expect(result).toEqual([]);
      expect(mockMetadataCache.getFileCache).toHaveBeenCalledWith(mockFile);
    });

    it('should return correct breadcrumbs for normal hierarchy (H1 → H2 → H3)', () => {
      // Arrange
      const h1 = makeHeading('Big Idea', 1, makeLoc(0, 0, 0), makeLoc(0, 8, 8));
      const h2 = makeHeading('Section', 2, makeLoc(5, 0, 50), makeLoc(5, 7, 57));
      const h3 = makeHeading('Subsection', 3, makeLoc(10, 0, 100), makeLoc(10, 10, 110));
      mockMetadataCache.getFileCache.mockReturnValue({
        headings: [h1, h2, h3],
      });

      // Act
      const result = getHeadingBreadcrumbs(h3, mockFile, mockMetadataCache);

      // Assert
      expect(result).toHaveLength(2);
      expect(result[0]).toBe(h1);
      expect(result[1]).toBe(h2);
      expect(result[0].level).toBe(1);
      expect(result[1].level).toBe(2);
    });

    it('should handle skipped levels (H1 → H3, no H2)', () => {
      // Arrange
      const h1 = makeHeading('Big Idea', 1, makeLoc(0, 0, 0), makeLoc(0, 8, 8));
      const h3 = makeHeading('Subsection', 3, makeLoc(10, 0, 100), makeLoc(10, 10, 110));
      mockMetadataCache.getFileCache.mockReturnValue({
        headings: [h1, h3],
      });

      // Act
      const result = getHeadingBreadcrumbs(h3, mockFile, mockMetadataCache);

      // Assert
      expect(result).toHaveLength(1);
      expect(result[0]).toBe(h1);
      expect(result[0].level).toBe(1);
    });

    it('should discard lower-level headings when a new higher-level heading starts', () => {
      const h2a = makeHeading('Section A', 2, makeLoc(0, 0, 0), makeLoc(0, 9, 9));
      const h1b = makeHeading('Section B', 1, makeLoc(5, 0, 50), makeLoc(5, 9, 59));
      const h3b = makeHeading(
        'Subsection B.A',
        3,
        makeLoc(10, 0, 100),
        makeLoc(10, 14, 114),
      );
      mockMetadataCache.getFileCache.mockReturnValue({
        headings: [h2a, h1b, h3b],
      });

      const result = getHeadingBreadcrumbs(h3b, mockFile, mockMetadataCache);

      expect(result).toEqual([h1b]);
    });

    it('should handle multiple H1s in file correctly', () => {
      // Arrange
      const h1a = makeHeading('First H1', 1, makeLoc(0, 0, 0), makeLoc(0, 8, 8));
      const h2a = makeHeading('Section A', 2, makeLoc(5, 0, 50), makeLoc(5, 9, 59));
      const h1b = makeHeading('Second H1', 1, makeLoc(20, 0, 200), makeLoc(20, 11, 211));
      const h2b = makeHeading('Section B', 2, makeLoc(25, 0, 250), makeLoc(25, 9, 259));
      mockMetadataCache.getFileCache.mockReturnValue({
        headings: [h1a, h2a, h1b, h2b],
      });

      // Act
      const result = getHeadingBreadcrumbs(h2b, mockFile, mockMetadataCache);

      // Assert
      expect(result).toHaveLength(1);
      expect(result[0]).toBe(h1b);
      expect(result[0].heading).toBe('Second H1');
    });

    it('should return empty array when file has no headings', () => {
      // Arrange
      const h1 = makeHeading('Title', 1, makeLoc(0, 0, 0), makeLoc(0, 5, 5));
      mockMetadataCache.getFileCache.mockReturnValue({
        headings: [],
      });

      // Act
      const result = getHeadingBreadcrumbs(h1, mockFile, mockMetadataCache);

      // Assert
      expect(result).toEqual([]);
    });

    it('should return empty array when file cache is null', () => {
      // Arrange
      const h1 = makeHeading('Title', 1, makeLoc(0, 0, 0), makeLoc(0, 5, 5));
      mockMetadataCache.getFileCache.mockReturnValue(null);

      // Act
      const result = getHeadingBreadcrumbs(h1, mockFile, mockMetadataCache);

      // Assert
      expect(result).toEqual([]);
    });

    it('should return empty array when file cache is undefined', () => {
      // Arrange
      const h1 = makeHeading('Title', 1, makeLoc(0, 0, 0), makeLoc(0, 5, 5));
      mockMetadataCache.getFileCache.mockReturnValue(undefined);

      // Act
      const result = getHeadingBreadcrumbs(h1, mockFile, mockMetadataCache);

      // Assert
      expect(result).toEqual([]);
    });

    it('should handle heading at line 0 (first line)', () => {
      // Arrange
      const h1 = makeHeading('First Heading', 1, makeLoc(0, 0, 0), makeLoc(0, 12, 12));
      const h2 = makeHeading('Second Heading', 2, makeLoc(1, 0, 13), makeLoc(1, 14, 27));
      mockMetadataCache.getFileCache.mockReturnValue({
        headings: [h1, h2],
      });

      // Act
      const result = getHeadingBreadcrumbs(h2, mockFile, mockMetadataCache);

      // Assert
      expect(result).toHaveLength(1);
      expect(result[0]).toBe(h1);
    });

    it('should handle very deep hierarchy (H1 → H2 → H3 → H4 → H5 → H6)', () => {
      // Arrange
      const h1 = makeHeading('Level 1', 1, makeLoc(0, 0, 0), makeLoc(0, 7, 7));
      const h2 = makeHeading('Level 2', 2, makeLoc(1, 0, 8), makeLoc(1, 7, 15));
      const h3 = makeHeading('Level 3', 3, makeLoc(2, 0, 16), makeLoc(2, 7, 23));
      const h4 = makeHeading('Level 4', 4, makeLoc(3, 0, 24), makeLoc(3, 7, 31));
      const h5 = makeHeading('Level 5', 5, makeLoc(4, 0, 32), makeLoc(4, 7, 39));
      const h6 = makeHeading('Level 6', 6, makeLoc(5, 0, 40), makeLoc(5, 7, 47));
      mockMetadataCache.getFileCache.mockReturnValue({
        headings: [h1, h2, h3, h4, h5, h6],
      });

      // Act
      const result = getHeadingBreadcrumbs(h6, mockFile, mockMetadataCache);

      // Assert
      expect(result).toHaveLength(5);
      expect(result[0].level).toBe(1);
      expect(result[1].level).toBe(2);
      expect(result[2].level).toBe(3);
      expect(result[3].level).toBe(4);
      expect(result[4].level).toBe(5);
    });

    it('should find closest preceding heading when multiple headings exist at same level', () => {
      // Arrange
      const h1a = makeHeading('First H1', 1, makeLoc(0, 0, 0), makeLoc(0, 8, 8));
      const h2a = makeHeading('First H2', 2, makeLoc(5, 0, 50), makeLoc(5, 8, 58));
      const h1b = makeHeading('Second H1', 1, makeLoc(10, 0, 100), makeLoc(10, 9, 109));
      const h2b = makeHeading('Second H2', 2, makeLoc(15, 0, 150), makeLoc(15, 9, 159));
      const h3 = makeHeading(
        'H3 under second H2',
        3,
        makeLoc(20, 0, 200),
        makeLoc(20, 18, 218),
      );

      mockMetadataCache.getFileCache.mockReturnValue({
        headings: [h1a, h2a, h1b, h2b, h3],
      });

      // Act
      const result = getHeadingBreadcrumbs(h3, mockFile, mockMetadataCache);

      // Assert
      expect(result).toHaveLength(2);
      expect(result[0]).toBe(h1b);
      expect(result[1]).toBe(h2b);
    });

    it('should exclude a lower-level heading from a previous section when levels are skipped', () => {
      // Arrange
      // # H1 A
      // ## H2 AB
      //
      // # H1 B
      // ### H3 BA  <- target
      const h1a = makeHeading('H1 A', 1, makeLoc(0, 0, 0), makeLoc(0, 6, 6));
      const h2ab = makeHeading('H2 AB', 2, makeLoc(1, 0, 7), makeLoc(1, 8, 15));
      const h1b = makeHeading('H1 B', 1, makeLoc(3, 0, 17), makeLoc(3, 6, 23));
      const h3ba = makeHeading('H3 BA', 3, makeLoc(4, 0, 24), makeLoc(4, 9, 33));
      mockMetadataCache.getFileCache.mockReturnValue({
        headings: [h1a, h2ab, h1b, h3ba],
      });

      // Act
      const result = getHeadingBreadcrumbs(h3ba, mockFile, mockMetadataCache);

      // Assert
      expect(result).toEqual([h1b]);
    });

    it('should ignore headings that come after the target heading', () => {
      // Arrange
      // # T
      // ## Target  <- target
      // # Later
      // ## Later child
      const h1 = makeHeading('T', 1, makeLoc(0, 0, 0), makeLoc(0, 3, 3));
      const target = makeHeading('Target', 2, makeLoc(1, 0, 4), makeLoc(1, 9, 13));
      const h1Later = makeHeading('Later', 1, makeLoc(2, 0, 14), makeLoc(2, 7, 21));
      const h2Later = makeHeading(
        'Later child',
        2,
        makeLoc(3, 0, 22),
        makeLoc(3, 14, 36),
      );
      mockMetadataCache.getFileCache.mockReturnValue({
        headings: [h1, target, h1Later, h2Later],
      });

      // Act
      const result = getHeadingBreadcrumbs(target, mockFile, mockMetadataCache);

      // Assert
      expect(result).toEqual([h1]);
    });

    it('should exclude a deeper heading from a section closed by a shallower heading', () => {
      // Arrange
      // ### X
      // ## Y
      // #### Z  <- target
      const h3x = makeHeading('X', 3, makeLoc(0, 0, 0), makeLoc(0, 5, 5));
      const h2y = makeHeading('Y', 2, makeLoc(1, 0, 6), makeLoc(1, 4, 10));
      const h4z = makeHeading('Z', 4, makeLoc(2, 0, 11), makeLoc(2, 6, 17));
      mockMetadataCache.getFileCache.mockReturnValue({
        headings: [h3x, h2y, h4z],
      });

      // Act
      const result = getHeadingBreadcrumbs(h4z, mockFile, mockMetadataCache);

      // Assert
      expect(result).toEqual([h2y]);
    });

    it('should exclude preceding sibling headings and their children', () => {
      // Arrange
      // # T
      // ## A
      // ### A1
      // ## B  <- target
      const h1 = makeHeading('T', 1, makeLoc(0, 0, 0), makeLoc(0, 3, 3));
      const h2a = makeHeading('A', 2, makeLoc(1, 0, 4), makeLoc(1, 4, 8));
      const h3a1 = makeHeading('A1', 3, makeLoc(2, 0, 9), makeLoc(2, 6, 15));
      const h2b = makeHeading('B', 2, makeLoc(3, 0, 16), makeLoc(3, 4, 20));
      mockMetadataCache.getFileCache.mockReturnValue({
        headings: [h1, h2a, h3a1, h2b],
      });

      // Act
      const result = getHeadingBreadcrumbs(h2b, mockFile, mockMetadataCache);

      // Assert
      expect(result).toEqual([h1]);
    });

    it('should return ancestors when the file has no H1', () => {
      // Arrange
      // ## A
      // ### B  <- target
      const h2 = makeHeading('A', 2, makeLoc(0, 0, 0), makeLoc(0, 4, 4));
      const h3 = makeHeading('B', 3, makeLoc(1, 0, 5), makeLoc(1, 5, 10));
      mockMetadataCache.getFileCache.mockReturnValue({
        headings: [h2, h3],
      });

      // Act
      const result = getHeadingBreadcrumbs(h3, mockFile, mockMetadataCache);

      // Assert
      expect(result).toEqual([h2]);
    });

    it('should return empty array when a non-H1 heading is the first heading', () => {
      // Arrange
      // (body text, no headings)
      // ## A  <- target
      const h2 = makeHeading('A', 2, makeLoc(3, 0, 30), makeLoc(3, 4, 34));
      mockMetadataCache.getFileCache.mockReturnValue({
        headings: [h2],
      });

      // Act
      const result = getHeadingBreadcrumbs(h2, mockFile, mockMetadataCache);

      // Assert
      expect(result).toEqual([]);
    });

    it('should locate the target by line when it is not the cached heading instance', () => {
      // Arrange
      // # T
      // ## A
      // ### B  <- target (passed as a copy of the cached heading)
      const h1 = makeHeading('T', 1, makeLoc(0, 0, 0), makeLoc(0, 3, 3));
      const h2 = makeHeading('A', 2, makeLoc(1, 0, 4), makeLoc(1, 4, 8));
      const h3 = makeHeading('B', 3, makeLoc(2, 0, 9), makeLoc(2, 5, 14));
      mockMetadataCache.getFileCache.mockReturnValue({
        headings: [h1, h2, h3],
      });
      const targetCopy = makeHeading('B', 3, makeLoc(2, 0, 9), makeLoc(2, 5, 14));

      // Act
      const result = getHeadingBreadcrumbs(targetCopy, mockFile, mockMetadataCache);

      // Assert
      expect(result).toEqual([h1, h2]);
    });
  });

  describe('formatHeadingBreadcrumbs', () => {
    it('should format breadcrumbs with default separator', () => {
      // Arrange
      const h1 = makeHeading('Big Idea', 1);
      const h2 = makeHeading('Section', 2);
      const breadcrumbs = [h1, h2];

      // Act
      const result = formatHeadingBreadcrumbs(breadcrumbs);

      // Assert
      expect(result).toBe('Big Idea > Section');
    });

    it('should format breadcrumbs with custom separator', () => {
      // Arrange
      const h1 = makeHeading('Big Idea', 1);
      const h2 = makeHeading('Section', 2);
      const breadcrumbs = [h1, h2];

      // Act
      const result = formatHeadingBreadcrumbs(breadcrumbs, ' / ');

      // Assert
      expect(result).toBe('Big Idea / Section');
    });

    it('should return empty string for empty breadcrumbs array', () => {
      // Arrange
      const breadcrumbs: HeadingCache[] = [];

      // Act
      const result = formatHeadingBreadcrumbs(breadcrumbs);

      // Assert
      expect(result).toBe('');
    });

    it('should handle single breadcrumb', () => {
      // Arrange
      const h1 = makeHeading('Single Heading', 1);
      const breadcrumbs = [h1];

      // Act
      const result = formatHeadingBreadcrumbs(breadcrumbs);

      // Assert
      expect(result).toBe('Single Heading');
    });

    it('should truncate to rightmost N breadcrumbs when maxDepth is set', () => {
      // Arrange
      const h1 = makeHeading('Level 1', 1);
      const h2 = makeHeading('Level 2', 2);
      const h3 = makeHeading('Level 3', 3);
      const h4 = makeHeading('Level 4', 4);
      const breadcrumbs = [h1, h2, h3, h4];

      // Act
      const result = formatHeadingBreadcrumbs(breadcrumbs, ' > ', 2);

      // Assert
      expect(result).toBe('Level 3 > Level 4');
    });

    it('should show all breadcrumbs when maxDepth is 0 (unlimited)', () => {
      // Arrange
      const h1 = makeHeading('Level 1', 1);
      const h2 = makeHeading('Level 2', 2);
      const h3 = makeHeading('Level 3', 3);
      const breadcrumbs = [h1, h2, h3];

      // Act
      const result = formatHeadingBreadcrumbs(breadcrumbs, ' > ', 0);

      // Assert
      expect(result).toBe('Level 1 > Level 2 > Level 3');
    });

    it('should show only most immediate parent when maxDepth is 1', () => {
      // Arrange
      const h1 = makeHeading('Level 1', 1);
      const h2 = makeHeading('Level 2', 2);
      const h3 = makeHeading('Level 3', 3);
      const breadcrumbs = [h1, h2, h3];

      // Act
      const result = formatHeadingBreadcrumbs(breadcrumbs, ' > ', 1);

      // Assert
      expect(result).toBe('Level 3');
    });

    it('should not truncate when breadcrumbs length equals maxDepth', () => {
      // Arrange
      const h1 = makeHeading('Level 1', 1);
      const h2 = makeHeading('Level 2', 2);
      const breadcrumbs = [h1, h2];

      // Act
      const result = formatHeadingBreadcrumbs(breadcrumbs, ' > ', 2);

      // Assert
      expect(result).toBe('Level 1 > Level 2');
    });

    it('should not truncate when breadcrumbs length is less than maxDepth', () => {
      // Arrange
      const h1 = makeHeading('Level 1', 1);
      const h2 = makeHeading('Level 2', 2);
      const breadcrumbs = [h1, h2];

      // Act
      const result = formatHeadingBreadcrumbs(breadcrumbs, ' > ', 5);

      // Assert
      expect(result).toBe('Level 1 > Level 2');
    });

    it('should handle very deep hierarchy with maxDepth truncation', () => {
      // Arrange
      const h1 = makeHeading('Level 1', 1);
      const h2 = makeHeading('Level 2', 2);
      const h3 = makeHeading('Level 3', 3);
      const h4 = makeHeading('Level 4', 4);
      const h5 = makeHeading('Level 5', 5);
      const h6 = makeHeading('Level 6', 6);
      const breadcrumbs = [h1, h2, h3, h4, h5, h6];

      // Act
      const result = formatHeadingBreadcrumbs(breadcrumbs, ' > ', 3);

      // Assert
      expect(result).toBe('Level 4 > Level 5 > Level 6');
    });
  });

  describe('getFileTags', () => {
    let mockMetadataCache: MockProxy<MetadataCache>;
    let mockFile: TFile;

    beforeEach(() => {
      mockMetadataCache = mock<MetadataCache>();
      mockFile = new TFile();
    });

    afterEach(() => {
      mockReset(mockMetadataCache);
    });

    it('should return empty array when file cache is null', () => {
      // Arrange
      mockMetadataCache.getFileCache.mockReturnValue(null);

      // Act
      const result = getFileTags(mockFile, mockMetadataCache);

      // Assert
      expect(result).toEqual([]);
      expect(mockMetadataCache.getFileCache).toHaveBeenCalledWith(mockFile);
    });

    it('should return empty array when file cache is undefined', () => {
      // Arrange
      mockMetadataCache.getFileCache.mockReturnValue(undefined);

      // Act
      const result = getFileTags(mockFile, mockMetadataCache);

      // Assert
      expect(result).toEqual([]);
    });

    it('should return empty array when file has no tags', () => {
      // Arrange
      mockMetadataCache.getFileCache.mockReturnValue({
        tags: [],
        frontmatter: null,
      });

      // Act
      const result = getFileTags(mockFile, mockMetadataCache);

      // Assert
      expect(result).toEqual([]);
    });

    describe('TagSource.Both', () => {
      it('should return both inline and frontmatter tags', () => {
        // Arrange
        mockMetadataCache.getFileCache.mockReturnValue({
          tags: [
            { tag: '#inline1', position: null },
            { tag: '#inline2', position: null },
          ],
          frontmatter: { tags: ['frontmatter1', 'frontmatter2'] },
        });

        // Act
        const result = getFileTags(mockFile, mockMetadataCache, TagSource.Both);

        // Assert
        expect(result).toContain('#inline1');
        expect(result).toContain('#inline2');
        expect(result).toContain('#frontmatter1');
        expect(result).toContain('#frontmatter2');
        expect(result).toHaveLength(4);
      });

      it('should deduplicate tags that appear in both sources', () => {
        // Arrange
        mockMetadataCache.getFileCache.mockReturnValue({
          tags: [{ tag: '#shared', position: null }],
          frontmatter: { tags: ['shared'] },
        });

        // Act
        const result = getFileTags(mockFile, mockMetadataCache, TagSource.Both);

        // Assert
        expect(result).toEqual(['#shared']);
        expect(result).toHaveLength(1);
      });
    });

    describe('TagSource.Inline', () => {
      it('should return only inline tags', () => {
        // Arrange
        mockMetadataCache.getFileCache.mockReturnValue({
          tags: [
            { tag: '#inline1', position: null },
            { tag: '#inline2', position: null },
          ],
          frontmatter: { tags: ['frontmatter1'] },
        });

        // Act
        const result = getFileTags(mockFile, mockMetadataCache, TagSource.Inline);

        // Assert
        expect(result).toContain('#inline1');
        expect(result).toContain('#inline2');
        expect(result).not.toContain('#frontmatter1');
        expect(result).toHaveLength(2);
      });

      it('should handle missing inline tags gracefully', () => {
        // Arrange
        mockMetadataCache.getFileCache.mockReturnValue({
          frontmatter: { tags: ['frontmatter1'] },
        });

        // Act
        const result = getFileTags(mockFile, mockMetadataCache, TagSource.Inline);

        // Assert
        expect(result).toEqual([]);
      });
    });

    describe('TagSource.Frontmatter', () => {
      it('should return only frontmatter tags', () => {
        // Arrange
        mockMetadataCache.getFileCache.mockReturnValue({
          tags: [{ tag: '#inline1', position: null }],
          frontmatter: { tags: ['frontmatter1', 'frontmatter2'] },
        });

        // Act
        const result = getFileTags(mockFile, mockMetadataCache, TagSource.Frontmatter);

        // Assert
        expect(result).toContain('#frontmatter1');
        expect(result).toContain('#frontmatter2');
        expect(result).not.toContain('#inline1');
        expect(result).toHaveLength(2);
      });

      it('should add # prefix to frontmatter tags that lack it', () => {
        // Arrange
        mockMetadataCache.getFileCache.mockReturnValue({
          frontmatter: { tags: ['noprefix', '#hasprefix'] },
        });

        // Act
        const result = getFileTags(mockFile, mockMetadataCache, TagSource.Frontmatter);

        // Assert
        expect(result).toContain('#noprefix');
        expect(result).toContain('#hasprefix');
        expect(result).not.toContain('noprefix');
      });

      it('should handle missing frontmatter gracefully', () => {
        // Arrange
        mockMetadataCache.getFileCache.mockReturnValue({
          tags: [{ tag: '#inline1', position: null }],
        });

        // Act
        const result = getFileTags(mockFile, mockMetadataCache, TagSource.Frontmatter);

        // Assert
        expect(result).toEqual([]);
      });
    });

    describe('tag exclusion', () => {
      it('should filter out excluded tags', () => {
        // Arrange
        mockMetadataCache.getFileCache.mockReturnValue({
          tags: [
            { tag: '#keep', position: null },
            { tag: '#exclude', position: null },
          ],
          frontmatter: { tags: ['alsokeep', 'alsoexclude'] },
        });
        const excludeTags = new Set(['exclude', 'alsoexclude']);

        // Act
        const result = getFileTags(
          mockFile,
          mockMetadataCache,
          TagSource.Both,
          excludeTags,
        );

        // Assert
        expect(result).toContain('#keep');
        expect(result).toContain('#alsokeep');
        expect(result).not.toContain('#exclude');
        expect(result).not.toContain('#alsoexclude');
        expect(result).toHaveLength(2);
      });

      it('should handle empty exclusion set', () => {
        // Arrange
        mockMetadataCache.getFileCache.mockReturnValue({
          tags: [{ tag: '#tag1', position: null }],
        });
        const excludeTags = new Set<string>();

        // Act
        const result = getFileTags(
          mockFile,
          mockMetadataCache,
          TagSource.Both,
          excludeTags,
        );

        // Assert
        expect(result).toContain('#tag1');
      });

      it('should handle undefined exclusion set', () => {
        // Arrange
        mockMetadataCache.getFileCache.mockReturnValue({
          tags: [{ tag: '#tag1', position: null }],
        });

        // Act
        const result = getFileTags(
          mockFile,
          mockMetadataCache,
          TagSource.Both,
          undefined,
        );

        // Assert
        expect(result).toContain('#tag1');
      });

      it('should filter tags without hash prefix in exclusion check', () => {
        // Arrange: inline tags can theoretically lack # prefix in edge cases
        mockMetadataCache.getFileCache.mockReturnValue({
          tags: [
            { tag: 'nohash', position: null },
            { tag: '#withhash', position: null },
          ],
        });
        const excludeTags = new Set(['nohash']);

        // Act
        const result = getFileTags(
          mockFile,
          mockMetadataCache,
          TagSource.Inline,
          excludeTags,
        );

        // Assert
        expect(result).not.toContain('nohash');
        expect(result).toContain('#withhash');
      });
    });

    it('should return tags sorted alphabetically', () => {
      // Arrange
      mockMetadataCache.getFileCache.mockReturnValue({
        tags: [
          { tag: '#zebra', position: null },
          { tag: '#alpha', position: null },
          { tag: '#beta', position: null },
        ],
      });

      // Act
      const result = getFileTags(mockFile, mockMetadataCache);

      // Assert
      expect(result).toEqual(['#alpha', '#beta', '#zebra']);
    });

    it('should use TagSource.Both as default', () => {
      // Arrange
      mockMetadataCache.getFileCache.mockReturnValue({
        tags: [{ tag: '#inline', position: null }],
        frontmatter: { tags: ['frontmatter'] },
      });

      // Act
      const result = getFileTags(mockFile, mockMetadataCache);

      // Assert
      expect(result).toContain('#inline');
      expect(result).toContain('#frontmatter');
    });
  });

  describe('formatTags', () => {
    it('should format tags with default separator', () => {
      // Arrange
      const tags = ['#tag1', '#tag2', '#tag3'];

      // Act
      const result = formatTags(tags);

      // Assert
      expect(result).toBe('#tag1 #tag2 #tag3');
    });

    it('should format tags with custom separator', () => {
      // Arrange
      const tags = ['#tag1', '#tag2', '#tag3'];

      // Act
      const result = formatTags(tags, ' | ');

      // Assert
      expect(result).toBe('#tag1 | #tag2 | #tag3');
    });

    it('should return empty string for empty array', () => {
      // Arrange
      const tags: string[] = [];

      // Act
      const result = formatTags(tags);

      // Assert
      expect(result).toBe('');
    });

    it('should return empty string for null input', () => {
      // Act
      const result = formatTags(null);

      // Assert
      expect(result).toBe('');
    });

    it('should return empty string for undefined input', () => {
      // Act
      const result = formatTags(undefined);

      // Assert
      expect(result).toBe('');
    });

    it('should handle single tag', () => {
      // Arrange
      const tags = ['#singletag'];

      // Act
      const result = formatTags(tags);

      // Assert
      expect(result).toBe('#singletag');
    });

    it('should remove hash prefix when removeHashPrefix is true', () => {
      // Arrange
      const tags = ['#tag1', '#tag2'];

      // Act
      const result = formatTags(tags, ', ', true);

      // Assert
      expect(result).toBe('tag1, tag2');
    });

    it('should keep hash prefix when removeHashPrefix is false', () => {
      // Arrange
      const tags = ['#tag1', '#tag2'];

      // Act
      const result = formatTags(tags, ', ', false);

      // Assert
      expect(result).toBe('#tag1, #tag2');
    });

    it('should handle tags without hash prefix when removeHashPrefix is true', () => {
      // Arrange
      const tags = ['tag1', '#tag2'];

      // Act
      const result = formatTags(tags, ', ', true);

      // Assert
      expect(result).toBe('tag1, tag2');
    });

    it('should handle mixed separator and removeHashPrefix options', () => {
      // Arrange
      const tags = ['#alpha', '#beta', '#gamma'];

      // Act
      const result = formatTags(tags, ' / ', true);

      // Assert
      expect(result).toBe('alpha / beta / gamma');
    });
  });

  describe('notifyWarn', () => {
    let consoleWarnSpy: jest.SpyInstance;

    beforeEach(() => {
      consoleWarnSpy = jest.spyOn(console, 'warn').mockReturnValue();
      (Notice as jest.Mock).mockClear();
    });

    afterEach(() => {
      consoleWarnSpy.mockRestore();
    });

    it('should construct a Notice prefixed with "Switcher++:" for the given duration', () => {
      const message = chance.sentence();
      const duration = chance.integer({ min: 1000, max: 20000 });

      notifyWarn(message, duration);

      expect(Notice).toHaveBeenCalledWith(`Switcher++: ${message}`, duration);
    });

    it('should log the prefixed message to console.warn', () => {
      const message = chance.sentence();

      notifyWarn(message);

      expect(consoleWarnSpy).toHaveBeenCalledWith(`Switcher++: ${message}`);
    });
  });

  describe('notifyError', () => {
    let consoleErrorSpy: jest.SpyInstance;

    beforeEach(() => {
      consoleErrorSpy = jest.spyOn(console, 'error').mockReturnValue();
      (Notice as jest.Mock).mockClear();
    });

    afterEach(() => {
      consoleErrorSpy.mockRestore();
    });

    it('should construct a Notice prefixed with "Switcher++:" containing the user message', () => {
      const message = chance.sentence();

      notifyError(message);

      expect(Notice).toHaveBeenCalledWith(`Switcher++: ${message}`);
    });

    it('should log the prefixed message and the error value to console.error', () => {
      const message = chance.sentence();
      const err = new Error(chance.sentence());

      notifyError(message, err);

      expect(consoleErrorSpy).toHaveBeenCalledWith(`Switcher++: ${message}`, err);
    });

    it('should still log when err is omitted', () => {
      const message = chance.sentence();

      notifyError(message);

      expect(consoleErrorSpy).toHaveBeenCalledWith(`Switcher++: ${message}`, undefined);
    });
  });

  describe('logError', () => {
    let consoleErrorSpy: jest.SpyInstance;

    beforeEach(() => {
      consoleErrorSpy = jest.spyOn(console, 'error').mockReturnValue();
    });

    afterEach(() => {
      consoleErrorSpy.mockRestore();
    });

    it('should forward the message and rest args to console.error', () => {
      const message = chance.sentence();
      const err = new Error(chance.sentence());
      const extra = chance.word();

      logError(message, err, extra);

      expect(consoleErrorSpy).toHaveBeenCalledWith(`Switcher++: ${message}`, err, extra);
    });

    it('should log when called with only a message', () => {
      const message = chance.sentence();

      logError(message);

      expect(consoleErrorSpy).toHaveBeenCalledWith(`Switcher++: ${message}`);
    });
  });

  describe('logWarn', () => {
    let consoleWarnSpy: jest.SpyInstance;

    beforeEach(() => {
      consoleWarnSpy = jest.spyOn(console, 'warn').mockReturnValue();
    });

    afterEach(() => {
      consoleWarnSpy.mockRestore();
    });

    it('should forward the message and rest args to console.warn', () => {
      const message = chance.sentence();
      const detail = chance.word();
      const extra = chance.word();

      logWarn(message, detail, extra);

      expect(consoleWarnSpy).toHaveBeenCalledWith(
        `Switcher++: ${message}`,
        detail,
        extra,
      );
    });

    it('should log when called with only a message', () => {
      const message = chance.sentence();

      logWarn(message);

      expect(consoleWarnSpy).toHaveBeenCalledWith(`Switcher++: ${message}`);
    });
  });

  describe('headingLevelClass', () => {
    it('should encode the heading level in the class name', () => {
      expect(headingLevelClass(2)).toBe('qsp-headings-l2');
    });
  });

  describe('groupBy', () => {
    it('should group items by key, keeping first-seen key order and item order', () => {
      const items = ['apple', 'bean', 'avocado', 'banana', 'cherry'];

      const result = groupBy(items, (item) => item[0]);

      expect([...result.entries()]).toEqual([
        ['a', ['apple', 'avocado']],
        ['b', ['bean', 'banana']],
        ['c', ['cherry']],
      ]);
    });

    it('should return an empty map when there are no items', () => {
      const result = groupBy([], (item: string) => item);

      expect(result.size).toBe(0);
    });
  });

  describe('modeTriggerDisplayStr', () => {
    it('should replace each space with a visible glyph', () => {
      expect(modeTriggerDisplayStr(' a b ')).toBe('␣a␣b␣');
    });

    it('should return the trigger unchanged when it has no spaces', () => {
      expect(modeTriggerDisplayStr('@')).toBe('@');
    });
  });
});
