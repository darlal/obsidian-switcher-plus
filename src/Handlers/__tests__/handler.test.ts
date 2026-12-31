import {
  App,
  Editor,
  MarkdownPreviewView,
  MarkdownView,
  TFile,
  WorkspaceLeaf,
  EditorPosition,
  Workspace,
  MetadataCache,
  HeadingCache,
  Loc,
  Pos,
  Platform,
  WorkspaceSplit,
  View,
  TFolder,
  setIcon,
  normalizePath,
  Vault,
  Keymap,
  renderResults,
  FileView,
  SearchMatchPart,
  MarkdownRenderer,
  FrontMatterCache,
  ViewRegistry,
} from 'obsidian';
import {
  defaultOpenViewState,
  makeLeaf,
  makeCommandSuggestion,
  makeEditorSuggestion,
  makeFuzzyMatch,
  makeFileSuggestion,
  makeHeadingSuggestion,
  makeLeafDeferred,
  makeHeading,
} from '@fixtures';
import {
  AnySuggestion,
  MatchType,
  Mode,
  PathDisplayFormat,
  EditorSuggestion,
  Facet,
  FacetSettingsData,
  SessionOpts,
  BookmarksItemInfo,
  MatchPriorityData,
  SettingsData,
  TagSource,
} from 'src/types';
import {
  stripMDExtensionFromPath,
  getHeadingBreadcrumbs,
  formatHeadingBreadcrumbs,
  getFileTags,
  formatTags,
} from 'src/utils';
import * as Utils from 'src/utils';
import { mock, mockClear, mockFn, MockProxy, mockReset } from 'jest-mock-extended';
import { Handler } from '../handler';
import { SwitcherPlusSettings } from 'src/settings';
import { Chance } from 'chance';
import { InputInfo, ParsedCommand, WorkspaceEnvList } from 'src/switcherPlus';

// Factory mock used here because this file has 19 call sites across 4 utility
// functions — establishing them once at module load is meaningfully more concise
// than per-test `jest.spyOn` setup. For files that mock only one or two utils
// used in a handful of tests, prefer `import * as Utils from 'src/utils/utils'`
// with `jest.spyOn(Utils, 'fn')` (see switcherPlus.test.ts for that pattern).
jest.mock('src/utils', () => {
  return {
    __esModule: true,
    ...jest.requireActual<typeof import('src/utils')>('src/utils'),
    getHeadingBreadcrumbs: jest.fn(),
    formatHeadingBreadcrumbs: jest.fn(),
    getFileTags: jest.fn(),
    formatTags: jest.fn(),
  };
});

const chance = new Chance();

class SUT extends Handler<AnySuggestion> {
  getCommandString(_sessionOpts?: SessionOpts): string {
    throw new Error('Method not implemented.');
  }
  validateCommand(
    _inputInfo: InputInfo,
    _index: number,
    _filterText: string,
    _activeSuggestion: AnySuggestion,
    _activeLeaf: WorkspaceLeaf,
  ): ParsedCommand {
    throw new Error('Method not implemented.');
  }
  getSuggestions(_inputInfo: InputInfo): AnySuggestion[] {
    throw new Error('Method not implemented.');
  }
  renderSuggestion(_sugg: AnySuggestion, _parentEl: HTMLElement): boolean {
    throw new Error('Method not implemented.');
  }
  onChooseSuggestion(_sugg: AnySuggestion, _evt: MouseEvent | KeyboardEvent): boolean {
    throw new Error('Method not implemented.');
  }
}

describe('Handler', () => {
  let mockApp: MockProxy<App>;
  let mockWorkspace: MockProxy<Workspace>;
  let mockMetadataCache: MockProxy<MetadataCache>;
  let mockVault: MockProxy<Vault>;
  let mockSettings: MockProxy<SwitcherPlusSettings>;
  let sut: SUT;

  beforeAll(() => {
    mockWorkspace = mock<Workspace>({
      rootSplit: mock<WorkspaceSplit>(),
      leftSplit: mock<WorkspaceSplit>(),
      rightSplit: mock<WorkspaceSplit>(),
    });

    mockMetadataCache = mock<MetadataCache>();
    mockVault = mock<Vault>();
    mockApp = mock<App>({
      workspace: mockWorkspace,
      metadataCache: mockMetadataCache,
      vault: mockVault,
    });

    mockSettings = mock<SwitcherPlusSettings>({
      excludeFileExtensionIndicators: [],
      excludeViewTypes: [],
      referenceViews: [],
      includeSidePanelViewTypes: [],
      matchPriorityAdjustments: mock<SettingsData['matchPriorityAdjustments']>(),
    });

    sut = new SUT(mockApp, mockSettings);
  });

  test('.reset should not throw', () => {
    expect(() => sut.reset()).not.toThrow();
  });

  test('.onNoResultsCreateAction should return false', () => {
    const result = sut.onNoResultsCreateAction(null, null);
    expect(result).toBeFalsy();
  });

  describe('getEditorInfo', () => {
    it('should return an object with falsy values for falsy input', () => {
      const result = sut.getEditorInfo(null);

      expect(result).toEqual(
        expect.objectContaining({
          isValidSource: false,
          leaf: null,
          file: null,
          suggestion: null,
          cursor: null,
        }),
      );
    });

    it('should return TargetInfo for a markdown WorkspaceLeaf', () => {
      const mockFile = new TFile();
      const mockCursorPos = mock<EditorPosition>();
      const mockLeaf = makeLeaf(mockFile);

      const getCursorPosSpy = jest
        .spyOn(sut, 'getCursorPosition')
        .mockReturnValueOnce(mockCursorPos);

      const result = sut.getEditorInfo(mockLeaf);

      expect((mockLeaf.view as MockProxy<MarkdownView>).getViewType).toHaveBeenCalled();
      expect(getCursorPosSpy).toHaveBeenCalledWith(mockLeaf);
      expect(result).toEqual(
        expect.objectContaining({
          isValidSource: true,
          leaf: mockLeaf,
          file: mockFile,
          suggestion: null,
          cursor: mockCursorPos,
        }),
      );

      getCursorPosSpy.mockRestore();
    });

    test('.isValidSource should be true for for a markdown WorkspaceLeaf that is deferred', () => {
      const mockFile = new TFile();
      const mockLeaf = makeLeafDeferred({ file: mockFile });

      const result = sut.getEditorInfo(mockLeaf);

      expect(jest.mocked(mockLeaf.app.vault).getFileByPath).toHaveBeenCalledWith(
        mockFile.path,
      );

      expect(result).toMatchObject({
        isValidSource: true,
        leaf: mockLeaf,
        file: mockFile,
      });
    });
  });

  describe('getSuggestionInfo', () => {
    it('should return an object with falsy values for falsy input', () => {
      const result = sut.getSuggestionInfo(null);

      expect(result).toEqual(
        expect.objectContaining({
          isValidSource: false,
          leaf: null,
          file: null,
          suggestion: null,
          cursor: null,
        }),
      );
    });

    it('should return TargetInfo for EditorSuggestion using active workspace leaf', () => {
      const mockFile = new TFile();
      const mockCursorPos = mock<EditorPosition>();

      const getCursorPosSpy = jest
        .spyOn(sut, 'getCursorPosition')
        .mockReturnValueOnce(mockCursorPos);

      const mockLeaf = makeLeaf(mockFile);
      const sugg = makeEditorSuggestion(mockLeaf, mockFile);

      // set as active leaf
      const getActiveLeafSpy = jest
        .spyOn(sut, 'getActiveLeaf')
        .mockReturnValueOnce(mockLeaf);

      const result = sut.getSuggestionInfo(sugg);

      expect(getActiveLeafSpy).toHaveBeenCalled();
      expect(getCursorPosSpy).toHaveBeenCalledWith(mockLeaf);
      expect(result).toEqual(
        expect.objectContaining({
          isValidSource: true,
          leaf: mockLeaf,
          file: mockFile,
          suggestion: sugg,
          cursor: mockCursorPos,
        }),
      );

      getCursorPosSpy.mockRestore();
      getActiveLeafSpy.mockRestore();
    });
  });

  describe('getCursorPosition', () => {
    let mockView: MockProxy<MarkdownView>;
    let mockEditor: MockProxy<Editor>;
    let mockPreviewMode: MockProxy<MarkdownPreviewView>;
    let mockLeaf: MockProxy<WorkspaceLeaf>;

    beforeAll(() => {
      mockLeaf = makeLeaf();
      mockView = mockLeaf.view as MockProxy<MarkdownView>;
      mockEditor = mockView.editor as MockProxy<Editor>;
      mockPreviewMode = mockView.previewMode as MockProxy<MarkdownPreviewView>;
    });

    it('should not throw on falsy input', () => {
      let result;

      expect(() => {
        result = sut.getCursorPosition(null);
      }).not.toThrow();

      expect(result).toBe(null);
    });

    it('should return null for view type that is not markdown', () => {
      mockView.getViewType.mockReturnValueOnce('not markdown');
      const result = sut.getCursorPosition(mockLeaf);

      expect(result).toBe(null);
      expect(mockView.getViewType).toHaveBeenCalled();
    });

    it('should return the line the reader is scrolled to for view that is in preview mode', () => {
      // getScroll() returns a fractional line, the portion of the line scrolled past the
      // top edge of the viewport
      mockView.getViewType.mockReturnValueOnce('markdown');
      mockView.getMode.mockReturnValueOnce('preview');
      mockPreviewMode.getScroll.mockReturnValueOnce(42.6);

      const result = sut.getCursorPosition(mockLeaf);

      expect(result).toEqual({ line: 42, ch: 0 });
      expect(mockView.getMode).toHaveBeenCalled();
      expect(mockPreviewMode.getScroll).toHaveBeenCalled();
    });

    it('should return the first line for view that is in preview mode when the scroll position has not been computed', () => {
      mockView.getViewType.mockReturnValueOnce('markdown');
      mockView.getMode.mockReturnValueOnce('preview');
      mockPreviewMode.getScroll.mockReturnValueOnce(null);

      const result = sut.getCursorPosition(mockLeaf);

      expect(result).toEqual({ line: 0, ch: 0 });
      expect(mockPreviewMode.getScroll).toHaveBeenCalled();
    });

    it('should not read the editor for view that is in preview mode', () => {
      mockView.getViewType.mockReturnValueOnce('markdown');
      mockView.getMode.mockReturnValueOnce('preview');
      mockPreviewMode.getScroll.mockReturnValueOnce(42);
      mockEditor.getCursor.mockClear();

      sut.getCursorPosition(mockLeaf);

      expect(mockEditor.getCursor).not.toHaveBeenCalled();
    });

    it('should return cursor position for markdown view that is not in preview mode', () => {
      const mockCursorPos = mock<EditorPosition>();

      mockView.getViewType.mockReturnValueOnce('markdown');
      mockView.getMode.mockReturnValueOnce('source');
      mockEditor.getCursor.mockReturnValueOnce(mockCursorPos);

      const result = sut.getCursorPosition(mockLeaf);

      expect(result).toBe(mockCursorPos);
      expect(mockView.getViewType).toHaveBeenCalled();
      expect(mockView.getMode).toHaveBeenCalled();
      expect(mockEditor.getCursor).toHaveBeenCalledWith('head');
    });
  });

  describe('getTitleText', () => {
    it('should return file path for file without H1', () => {
      const mockFile = new TFile();

      const result = sut.getTitleText(mockFile);

      expect(result).toBe(stripMDExtensionFromPath(mockFile));
    });

    it('should return H1 text for file with H1', () => {
      const mockFile = new TFile();
      const headingText = 'h1 heading text';
      const mockHeading = mock<HeadingCache>({ heading: headingText, level: 1 });

      mockMetadataCache.getFileCache
        .calledWith(mockFile)
        .mockReturnValueOnce({ headings: [mockHeading] });

      const result = sut.getTitleText(mockFile);

      expect(mockMetadataCache.getFileCache).toHaveBeenCalledWith(mockFile);
      expect(result).toBe(headingText);
    });
  });

  describe('getFirstH1', () => {
    let mockH1: MockProxy<HeadingCache>;
    let mockH2: MockProxy<HeadingCache>;

    beforeAll(() => {
      mockH1 = mock<HeadingCache>({
        level: 1,
        position: mock<Pos>({
          start: mock<Loc>({ line: 5 }),
        }),
      });

      mockH2 = mock<HeadingCache>({
        level: 2,
        position: mock<Pos>({
          start: mock<Loc>({ line: 10 }),
        }),
      });
    });

    it('should return null if there is no fileCache available', () => {
      const mockFile = new TFile();
      mockMetadataCache.getFileCache.calledWith(mockFile).mockReturnValueOnce(null);

      const result = sut.getFirstH1(mockFile);

      expect(result).toBe(null);
      expect(mockMetadataCache.getFileCache).toHaveBeenCalledWith(mockFile);
    });

    it('should return null if there are no headings', () => {
      const mockFile = new TFile();
      mockMetadataCache.getFileCache
        .calledWith(mockFile)
        .mockReturnValueOnce({ headings: [] });

      const result = sut.getFirstH1(mockFile);

      expect(result).toBe(null);
      expect(mockMetadataCache.getFileCache).toHaveBeenCalledWith(mockFile);
    });

    it('should return the H1 when there is only one', () => {
      const mockFile = new TFile();
      mockMetadataCache.getFileCache
        .calledWith(mockFile)
        .mockReturnValueOnce({ headings: [mockH1, mockH2] });

      const result = sut.getFirstH1(mockFile);

      expect(mockMetadataCache.getFileCache).toHaveBeenCalledWith(mockFile);
      expect(result).toBe(mockH1);
    });

    it('should return the first H1 when there is more than one regardless of position in headings list', () => {
      const mockFile = new TFile();
      const mockH1Mid = mock<HeadingCache>({
        level: 1,
        position: mock<Pos>({
          start: mock<Loc>({ line: 7 }),
        }),
      });

      const mockH1Last = mock<HeadingCache>({
        level: 1,
        position: mock<Pos>({
          start: mock<Loc>({ line: 15 }),
        }),
      });

      mockMetadataCache.getFileCache
        .calledWith(mockFile)
        .mockReturnValueOnce({ headings: [mockH2, mockH1Mid, mockH1, mockH1Last] });

      const result = sut.getFirstH1(mockFile);

      expect(mockMetadataCache.getFileCache).toHaveBeenCalledWith(mockFile);
      expect(result).toBe(mockH1);
    });

    it('should return the first H1 even when it appears after other lower level headings', () => {
      const mockFile = new TFile();
      const mockH3First = mock<HeadingCache>({
        level: 3,
        position: mock<Pos>({
          start: mock<Loc>({ line: 1 }),
        }),
      });

      mockMetadataCache.getFileCache
        .calledWith(mockFile)
        .mockReturnValueOnce({ headings: [mockH1, mockH2, mockH3First] });

      const result = sut.getFirstH1(mockFile);

      expect(mockMetadataCache.getFileCache).toHaveBeenCalledWith(mockFile);
      expect(result).toBe(mockH1);
    });
  });

  describe('getFrontmatterProperty', () => {
    it('should return null when frontmatter is null', () => {
      const result = Handler.getFrontmatterProperty(null, 'title');

      expect(result).toBe(null);
    });

    it('should return null when frontmatter is undefined', () => {
      const result = Handler.getFrontmatterProperty(undefined, 'title');

      expect(result).toBe(null);
    });

    it('should return null when property path is empty', () => {
      const frontmatter = mock<FrontMatterCache>({ title: 'Test Title' });

      const result = Handler.getFrontmatterProperty(frontmatter, '');

      expect(result).toBe(null);
    });

    it('should return null when property path is null', () => {
      const frontmatter = mock<FrontMatterCache>({ title: 'Test Title' });

      const result = Handler.getFrontmatterProperty(frontmatter, null);

      expect(result).toBe(null);
    });

    it('should extract a simple string property', () => {
      const frontmatter = mock<FrontMatterCache>({ title: 'My Document Title' });

      const result = Handler.getFrontmatterProperty(frontmatter, 'title');

      expect(result).toBe('My Document Title');
    });

    it('should extract a nested property using dot notation', () => {
      const frontmatter = mock<FrontMatterCache>({
        meta: {
          display_name: 'Custom Display Name',
        },
      });

      const result = Handler.getFrontmatterProperty(frontmatter, 'meta.display_name');

      expect(result).toBe('Custom Display Name');
    });

    it('should extract a deeply nested property', () => {
      const frontmatter = mock<FrontMatterCache>({
        level1: {
          level2: {
            level3: 'Deep Value',
          },
        },
      });

      const result = Handler.getFrontmatterProperty(frontmatter, 'level1.level2.level3');

      expect(result).toBe('Deep Value');
    });

    it('should return null when property does not exist', () => {
      const frontmatter = mock<FrontMatterCache>({ title: 'Test' });

      const result = Handler.getFrontmatterProperty(frontmatter, 'nonexistent');

      expect(result).toBe(null);
    });

    it('should return null when nested property path does not exist', () => {
      const frontmatter = mock<FrontMatterCache>({
        meta: {
          author: 'John Doe',
        },
      });

      const result = Handler.getFrontmatterProperty(frontmatter, 'meta.nonexistent');

      expect(result).toBe(null);
    });

    it('should trim whitespace from string values', () => {
      const frontmatter = mock<FrontMatterCache>({ title: '  Padded Title  ' });

      const result = Handler.getFrontmatterProperty(frontmatter, 'title');

      expect(result).toBe('Padded Title');
    });

    it('should return null for empty string after trimming', () => {
      const frontmatter = mock<FrontMatterCache>({ title: '   ' });

      const result = Handler.getFrontmatterProperty(frontmatter, 'title');

      expect(result).toBe(null);
    });

    it('should coerce number values to strings', () => {
      const frontmatter = mock<FrontMatterCache>({ version: 42 });

      const result = Handler.getFrontmatterProperty(frontmatter, 'version');

      expect(result).toBe('42');
    });

    it('should coerce boolean true to string', () => {
      const frontmatter = mock<FrontMatterCache>({ published: true });

      const result = Handler.getFrontmatterProperty(frontmatter, 'published');

      expect(result).toBe('true');
    });

    it('should coerce boolean false to string', () => {
      const frontmatter = mock<FrontMatterCache>({ draft: false });

      const result = Handler.getFrontmatterProperty(frontmatter, 'draft');

      expect(result).toBe('false');
    });

    it('should return null for array values', () => {
      const frontmatter = mock<FrontMatterCache>({ tags: ['tag1', 'tag2'] });

      const result = Handler.getFrontmatterProperty(frontmatter, 'tags');

      expect(result).toBe(null);
    });

    it('should return null for object values', () => {
      const frontmatter = mock<FrontMatterCache>({
        metadata: { author: 'John', date: '2023-01-01' },
      });

      const result = Handler.getFrontmatterProperty(frontmatter, 'metadata');

      expect(result).toBe(null);
    });

    it('should return null for null property values', () => {
      const frontmatter = mock<FrontMatterCache>({ title: null });

      const result = Handler.getFrontmatterProperty(frontmatter, 'title');

      expect(result).toBe(null);
    });

    it('should return null for undefined property values', () => {
      const frontmatter = mock<FrontMatterCache>({ title: undefined });

      const result = Handler.getFrontmatterProperty(frontmatter, 'title');

      expect(result).toBe(null);
    });
  });

  describe('applyResultLimit', () => {
    it('should return the input array unchanged when limit is zero', () => {
      const results = ['a', 'b', 'c'];

      const capped = Handler.applyResultLimit(results, 0);

      expect(capped).toBe(results);
    });

    it('should return the input array unchanged when its length is within the limit', () => {
      const results = ['a', 'b', 'c'];

      const capped = Handler.applyResultLimit(results, 3);

      expect(capped).toBe(results);
    });

    it('should cap the results to the limit when the length exceeds it', () => {
      const results = ['a', 'b', 'c', 'd'];

      const capped = Handler.applyResultLimit(results, 2);

      expect(capped).toEqual(['a', 'b']);
    });
  });

  describe('applyTabCreationPreferences', () => {
    let mockPlatform: MockProxy<typeof Platform>;

    beforeAll(() => {
      mockPlatform = jest.mocked<typeof Platform>(Platform);
    });

    test('with onOpenPreferNewTab enabled it should return true', () => {
      const navType = false;
      mockSettings.onOpenPreferNewTab = true;

      const result = sut.applyTabCreationPreferences(navType);

      expect(result).toBe(true);

      mockReset(mockSettings);
    });

    test('with isAlreadyOpen enabled it should return false', () => {
      const navType = false;
      const isAlreadyOpen = true;
      mockSettings.onOpenPreferNewTab = true;

      const result = sut.applyTabCreationPreferences(navType, isAlreadyOpen);

      expect(result).toBe(false);

      mockReset(mockSettings);
    });

    test('with navType enabled it should return true', () => {
      const navType = true;
      mockSettings.onOpenPreferNewTab = false;

      const result = sut.applyTabCreationPreferences(navType);

      expect(result).toBe(true);

      mockReset(mockSettings);
    });

    test('with navType, and isAlreadyOpen enabled it should return true', () => {
      const navType = true;
      const isAlreadyOpen = true;
      mockSettings.onOpenPreferNewTab = false;

      const result = sut.applyTabCreationPreferences(navType, isAlreadyOpen);

      expect(result).toBe(true);

      mockReset(mockSettings);
    });

    test('with onOpenPreferNewTab and navType enabled it should return true', () => {
      const navType = true;
      mockSettings.onOpenPreferNewTab = true;

      const result = sut.applyTabCreationPreferences(navType);

      expect(result).toBe(true);

      mockReset(mockSettings);
    });

    test('with onOpenPreferNewTab, navType, isAlreadyOpen enabled it should return true', () => {
      const navType = true;
      const isAlreadyOpen = true;
      mockSettings.onOpenPreferNewTab = true;

      const result = sut.applyTabCreationPreferences(navType, isAlreadyOpen);

      expect(result).toBe(true);

      mockReset(mockSettings);
    });

    test('with onOpenPreferNewTab enabled, and in Symbol mode, it should return true. This overrides all symbol mode new pane settings', () => {
      const navType = false;
      const isAlreadyOpen = false;
      mockSettings.onOpenPreferNewTab = true;

      const result = sut.applyTabCreationPreferences(
        navType,
        isAlreadyOpen,
        Mode.SymbolList,
      );

      expect(result).toBe(true);

      mockReset(mockSettings);
    });

    test('with onOpenPreferNewTab enabled and navType true, and in Symbol mode, it should return true. This overrides all symbol mode new pane settings', () => {
      const navType = true;
      const isAlreadyOpen = false;
      mockSettings.onOpenPreferNewTab = true;

      const result = sut.applyTabCreationPreferences(
        navType,
        isAlreadyOpen,
        Mode.SymbolList,
      );

      expect(result).toBe(true);

      mockReset(mockSettings);
    });

    test('with onOpenPreferNewTab, navType, isAlreadyOpen enabled, and in Symbol mode, it should return true. This overrides all symbol mode new pane settings', () => {
      const navType = true;
      const isAlreadyOpen = true;
      mockSettings.onOpenPreferNewTab = true;

      const result = sut.applyTabCreationPreferences(
        navType,
        isAlreadyOpen,
        Mode.SymbolList,
      );

      expect(result).toBe(true);

      mockReset(mockSettings);
    });

    test('with alwaysNewTabForSymbols enabled, and in Symbol mode, it should return true.', () => {
      const navType = false;
      const isAlreadyOpen = false;
      mockSettings.onOpenPreferNewTab = false;
      mockSettings.alwaysNewTabForSymbols = true;

      const result = sut.applyTabCreationPreferences(
        navType,
        isAlreadyOpen,
        Mode.SymbolList,
      );

      expect(result).toBe(true);

      mockReset(mockSettings);
    });

    test('with navType enabled, and in Symbol mode, it should return true.', () => {
      const navType = true;
      const isAlreadyOpen = true;
      mockSettings.onOpenPreferNewTab = false;
      mockSettings.alwaysNewTabForSymbols = false;

      const result = sut.applyTabCreationPreferences(
        navType,
        isAlreadyOpen,
        Mode.SymbolList,
      );

      expect(result).toBe(true);

      mockReset(mockSettings);
    });

    test('with useActiveTabForSymbolsOnMobile enabled, and in Symbol mode, it should return false.', () => {
      const navType = false;
      const isAlreadyOpen = true;
      mockSettings.onOpenPreferNewTab = false;
      mockSettings.alwaysNewTabForSymbols = true;
      mockSettings.useActiveTabForSymbolsOnMobile = true;
      mockPlatform.isMobile = true;

      const result = sut.applyTabCreationPreferences(
        navType,
        isAlreadyOpen,
        Mode.SymbolList,
      );

      expect(result).toBe(false);

      mockReset(mockSettings);
    });

    test('with useActiveTabForSymbolsOnMobile disabled, and in Symbol mode, it should return true.', () => {
      const navType = false;
      const isAlreadyOpen = false;
      mockSettings.onOpenPreferNewTab = false;
      mockSettings.alwaysNewTabForSymbols = true;
      mockSettings.useActiveTabForSymbolsOnMobile = false;
      mockPlatform.isMobile = true;

      const result = sut.applyTabCreationPreferences(
        navType,
        isAlreadyOpen,
        Mode.SymbolList,
      );

      expect(result).toBe(true);

      mockReset(mockSettings);
    });
  });

  describe('isMainPanelLeaf', () => {
    const mockLeaf = makeLeaf();

    it('should return true for main panel leaf', () => {
      mockLeaf.getRoot.mockReturnValueOnce(mockWorkspace.rootSplit);

      const result = sut.isMainPanelLeaf(mockLeaf);

      expect(result).toBe(true);
      expect(mockLeaf.getRoot).toHaveBeenCalled();
    });

    it('should return false for side panel leaf', () => {
      mockLeaf.getRoot.mockReturnValueOnce(mockWorkspace.leftSplit);

      const result = sut.isMainPanelLeaf(mockLeaf);

      expect(result).toBe(false);
      expect(mockLeaf.getRoot).toHaveBeenCalled();
    });
  });

  describe('activateLeaf', () => {
    const mockLeaf = makeLeaf();
    const mockView = mockLeaf.view as MockProxy<View>;

    it('should activate a WorkspaceLeaf', async () => {
      await sut.activateLeaf(mockLeaf);

      expect(mockWorkspace.revealLeaf).toHaveBeenCalledWith(mockLeaf);
      // Reference through a non-deprecated typed view, the default jest-mock-extended
      // surfaces setActiveLeaf's deprecated overload at property access
      const setActiveLeafMock = (mockWorkspace as unknown as { setActiveLeaf: jest.Mock })
        .setActiveLeaf;
      expect(setActiveLeafMock).toHaveBeenCalledWith(mockLeaf, { focus: true });
      expect(mockView.setEphemeralState).toHaveBeenCalled();
    });

    it('should route revealLeaf failures through notifyError', async () => {
      const notifyErrorSpy = jest.spyOn(Utils, 'notifyError').mockReturnValueOnce();
      const errorMsg = 'RevealLeaf unit test error';
      mockWorkspace.revealLeaf.mockRejectedValueOnce(errorMsg);

      await sut.activateLeaf(mockLeaf);

      expect(notifyErrorSpy).toHaveBeenCalledWith(expect.any(String), errorMsg);

      notifyErrorSpy.mockRestore();
    });
  });

  describe('getOpenLeaves', () => {
    let mockLeaf1: MockProxy<WorkspaceLeaf>;
    let mockLeaf2: MockProxy<WorkspaceLeaf>;
    let mockLeaf3: MockProxy<WorkspaceLeaf>;

    beforeAll(() => {
      mockLeaf1 = makeLeaf();
      mockLeaf2 = makeLeaf();
      mockLeaf3 = makeLeaf();
    });

    it('should return all leaves', () => {
      const excludeMainViewTypes = ['exclude'];
      const includeSideViewTypes = ['include'];

      mockLeaf1.getRoot.mockReturnValueOnce(mockWorkspace.rootSplit);

      mockLeaf2.getRoot.mockReturnValueOnce(mockWorkspace.rootSplit);
      (mockLeaf2.view as MockProxy<View>).getViewType.mockReturnValueOnce(
        excludeMainViewTypes[0],
      );

      mockLeaf3.getRoot.mockReturnValueOnce(mockWorkspace.rightSplit);
      (mockLeaf3.view as MockProxy<View>).getViewType.mockReturnValueOnce(
        includeSideViewTypes[0],
      );

      mockWorkspace.iterateAllLeaves.mockImplementationOnce((callback) => {
        const leaves = [mockLeaf1, mockLeaf2, mockLeaf3];
        leaves.forEach((l) => callback(l));
      });

      const results = sut.getOpenLeaves(excludeMainViewTypes, includeSideViewTypes);

      expect(results).toHaveLength(2);
      expect(results).toContain(mockLeaf1);
      expect(results).not.toContain(mockLeaf2);
      expect(results).toContain(mockLeaf3);
      expect(mockWorkspace.iterateAllLeaves).toHaveBeenCalled();
    });

    test('with orderByAccessTime enabled, it should return leaves in reverse activeTime order', () => {
      mockLeaf1.activeTime = 1;
      mockLeaf2.activeTime = 2;
      mockLeaf3.activeTime = 3;

      mockLeaf1.getRoot.mockReturnValueOnce(mockWorkspace.rootSplit);
      mockLeaf2.getRoot.mockReturnValueOnce(mockWorkspace.rootSplit);
      mockLeaf3.getRoot.mockReturnValueOnce(mockWorkspace.rootSplit);

      mockWorkspace.iterateAllLeaves.mockImplementationOnce((callback) => {
        const leaves = [mockLeaf2, mockLeaf3, mockLeaf1];
        leaves.forEach((leaf) => callback(leaf));
      });

      const results = sut.getOpenLeaves([], [], { orderByAccessTime: true });

      expect(results).toHaveLength(3);
      expect(results[0]).toBe(mockLeaf3);
      expect(results[1]).toBe(mockLeaf2);
      expect(results[2]).toBe(mockLeaf1);
    });

    test('with orderByAccessTime enabled, it should rank null or undefined times lowest', () => {
      mockLeaf1.activeTime = 1;
      mockLeaf2.activeTime = 2;
      mockLeaf3.activeTime = undefined;

      mockLeaf1.getRoot.mockReturnValueOnce(mockWorkspace.rootSplit);
      mockLeaf2.getRoot.mockReturnValueOnce(mockWorkspace.rootSplit);
      mockLeaf3.getRoot.mockReturnValueOnce(mockWorkspace.rootSplit);

      mockWorkspace.iterateAllLeaves.mockImplementationOnce((callback) => {
        const leaves = [mockLeaf1, mockLeaf3, mockLeaf2];
        leaves.forEach((leaf) => callback(leaf));
      });

      const results = sut.getOpenLeaves([], [], { orderByAccessTime: true });

      expect(results).toHaveLength(3);
      expect(results[0]).toBe(mockLeaf2);
      expect(results[1]).toBe(mockLeaf1);
      expect(results[2]).toBe(mockLeaf3);
    });
  });

  describe('navigateToLeafOrOpenFile', () => {
    it('should route async failures through notifyError', async () => {
      const errorMsg = 'navigateToLeafOrOpenFile unit test error';
      const rejectedPromise = Promise.reject(new Error(errorMsg));
      const notifyErrorSpy = jest.spyOn(Utils, 'notifyError').mockReturnValueOnce();

      const navigateToLeafOrOpenFileAsyncSpy = jest
        .spyOn(Handler.prototype, 'navigateToLeafOrOpenFileAsync')
        .mockReturnValueOnce(rejectedPromise);

      sut.navigateToLeafOrOpenFile(null, null, errorMsg);

      await expect(rejectedPromise).rejects.toBeTruthy();
      expect(notifyErrorSpy).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({ message: errorMsg }),
      );

      navigateToLeafOrOpenFileAsyncSpy.mockRestore();
      notifyErrorSpy.mockRestore();
    });
  });

  describe('openFileInLeaf', () => {
    mockWorkspace = mock<Workspace>();

    it('should load a file in an existing leaf', async () => {
      const navType = false;
      const mockLeaf = makeLeaf();
      const mockFile = new TFile();
      const openState = { active: true };

      mockLeaf.openFile.mockResolvedValueOnce();
      mockWorkspace.getLeaf.mockReturnValueOnce(mockLeaf);

      await Handler.openFileInLeaf(mockFile, navType, mockWorkspace, openState);

      expect(mockWorkspace.getLeaf).toHaveBeenCalledWith(navType);
      expect(mockLeaf.openFile).toHaveBeenCalledWith(mockFile, openState);
    });

    it('should load a file in a new leaf using navType "tab"', async () => {
      const navType = 'tab';
      const mockLeaf = makeLeaf();
      const mockFile = new TFile();
      const openState = { active: true };

      mockLeaf.openFile.mockResolvedValueOnce();
      mockWorkspace.getLeaf.mockReturnValueOnce(mockLeaf);

      await Handler.openFileInLeaf(mockFile, navType, mockWorkspace, openState);

      expect(mockWorkspace.getLeaf).toHaveBeenCalledWith(navType);
      expect(mockLeaf.openFile).toHaveBeenCalledWith(mockFile, openState);
    });

    it('should load a file in a new leaf using navType "true"', async () => {
      const navType = true;
      const mockLeaf = makeLeaf();
      const mockFile = new TFile();
      const openState = { active: true };

      mockLeaf.openFile.mockResolvedValueOnce();
      mockWorkspace.getLeaf.mockReturnValueOnce(mockLeaf);

      await Handler.openFileInLeaf(mockFile, navType, mockWorkspace, openState);

      expect(mockWorkspace.getLeaf).toHaveBeenCalledWith(navType);
      expect(mockLeaf.openFile).toHaveBeenCalledWith(mockFile, openState);
    });

    it('should load a file in a new split using navType "split"', async () => {
      const navType = 'split';
      const mockLeaf = makeLeaf();
      const mockFile = new TFile();
      const openState = { active: true };

      mockLeaf.openFile.mockResolvedValueOnce();
      mockWorkspace.getLeaf.mockReturnValueOnce(mockLeaf);

      await Handler.openFileInLeaf(
        mockFile,
        navType,
        mockWorkspace,
        openState,
        'horizontal',
      );

      expect(mockWorkspace.getLeaf).toHaveBeenCalledWith(navType, 'horizontal');
      expect(mockLeaf.openFile).toHaveBeenCalledWith(mockFile, openState);
    });

    it('should load a file in a popout window', async () => {
      const navType = 'window';
      const mockLeaf = makeLeaf();
      const mockFile = new TFile();
      const openState = { active: true };

      mockLeaf.openFile.mockResolvedValueOnce();
      mockWorkspace.getLeaf.mockReturnValueOnce(mockLeaf);

      await Handler.openFileInLeaf(mockFile, navType, mockWorkspace, openState);

      expect(mockWorkspace.getLeaf).toHaveBeenCalledWith(navType);
      expect(mockLeaf.openFile).toHaveBeenCalledWith(mockFile, openState);
    });
  });

  describe('extractTabNavigationType', () => {
    const mockKeymap = jest.mocked<typeof Keymap>(Keymap);
    it('should navigate to a new vertical split', () => {
      const mockEvt = mock<KeyboardEvent>({
        key: '\\',
        shiftKey: false,
      });

      mockKeymap.isModEvent.mockReturnValueOnce('tab');

      const { navType, splitDirection } = sut.extractTabNavigationType(mockEvt);

      expect(navType).toBe('split');
      expect(splitDirection).toBe('vertical');
    });

    it('should navigate to a new horizontal split', () => {
      const mockEvt = mock<KeyboardEvent>({
        key: '\\',
        shiftKey: true,
      });

      mockKeymap.isModEvent.mockReturnValueOnce('tab');

      const { navType, splitDirection } = sut.extractTabNavigationType(mockEvt, true);

      expect(navType).toBe('split');
      expect(splitDirection).toBe('horizontal');
    });

    it('should navigate to a new Popout window with isModEvent true', () => {
      const mockEvt = mock<KeyboardEvent>({
        key: 'o',
        shiftKey: false,
      });

      mockKeymap.isModEvent.mockReturnValueOnce(true);

      const { navType, splitDirection } = sut.extractTabNavigationType(mockEvt, false);

      expect(navType).toBe('window');
      expect(splitDirection).toBe('vertical');
    });

    it('should navigate to a new Popout window with isModEvent "tab"', () => {
      const mockEvt = mock<KeyboardEvent>({
        key: 'o',
        shiftKey: false,
      });

      mockKeymap.isModEvent.mockReturnValueOnce('tab');

      const { navType, splitDirection } = sut.extractTabNavigationType(mockEvt, true);

      expect(navType).toBe('window');
      expect(splitDirection).toBe('vertical');
    });

    it('should navigate to a new leaf "tab"', () => {
      const navTypeTab = 'tab';
      const mockEvt = mock<KeyboardEvent>({ shiftKey: false });
      mockKeymap.isModEvent.mockReturnValueOnce(navTypeTab);

      const { navType, splitDirection } = sut.extractTabNavigationType(mockEvt, false);

      expect(navType).toBe(navTypeTab);
      expect(splitDirection).toBe('vertical');
    });

    it('should navigate to an existing leaf "tab"', () => {
      const mockEvt = mock<KeyboardEvent>({ shiftKey: false });
      mockKeymap.isModEvent.mockReturnValueOnce(false);

      const { navType, splitDirection } = sut.extractTabNavigationType(mockEvt, false);

      expect(navType).toBe(false);
      expect(splitDirection).toBe('vertical');
    });
  });

  describe('activateLeafOrOpenFile', () => {
    let openFileInLeafSpy: jest.SpyInstance;
    let activateLeafSpy: jest.SpyInstance;

    beforeAll(() => {
      activateLeafSpy = jest.spyOn(Handler.prototype, 'activateLeaf');
      openFileInLeafSpy = jest.spyOn(Handler, 'openFileInLeaf').mockResolvedValue();
    });

    beforeEach(() => {
      openFileInLeafSpy.mockClear();
      activateLeafSpy.mockReset();
    });

    afterAll(() => {
      openFileInLeafSpy.mockRestore();
      activateLeafSpy.mockRestore();
    });

    it('should open the file', async () => {
      const file = new TFile();
      const navType = false;

      await sut.activateLeafOrOpenFile(navType, file);

      expect(openFileInLeafSpy).toHaveBeenCalledWith(
        file,
        navType,
        mockWorkspace,
        defaultOpenViewState,
        undefined,
      );
    });

    it('should open the file in a new leaf "tab"', async () => {
      const file = new TFile();
      const navType = true;

      await sut.activateLeafOrOpenFile(navType, file);

      expect(openFileInLeafSpy).toHaveBeenCalledWith(
        file,
        navType,
        mockWorkspace,
        defaultOpenViewState,
        undefined,
      );
    });

    test('with existing leaf and navType false, it should activate the existing leaf', async () => {
      const file = new TFile();
      const navType = false;
      const leaf = makeLeaf();

      await sut.activateLeafOrOpenFile(navType, file, leaf);

      expect(openFileInLeafSpy).not.toHaveBeenCalled();
      expect(activateLeafSpy).toHaveBeenCalledWith(leaf, defaultOpenViewState.eState);
    });

    test('with existing leaf and navType true (new tab), it should create a new leaf "tab"', async () => {
      const file = new TFile();
      const navType = true;
      const leaf = makeLeaf();

      await sut.activateLeafOrOpenFile(navType, file, leaf);

      expect(activateLeafSpy).not.toHaveBeenCalled();
      expect(openFileInLeafSpy).toHaveBeenCalledWith(
        file,
        navType,
        mockWorkspace,
        defaultOpenViewState,
        undefined,
      );
    });

    it('should use the default OpenViewState when a falsy value is passed in for opening files', async () => {
      const file = new TFile();
      const navType = false;

      await sut.activateLeafOrOpenFile(navType, file);

      expect(openFileInLeafSpy).toHaveBeenCalledWith(
        file,
        navType,
        mockWorkspace,
        defaultOpenViewState,
        undefined,
      );
    });
  });

  describe('findMatchingLeaf', () => {
    const refViewType = 'backlink';
    let mockLeaf: MockProxy<WorkspaceLeaf>;
    let mockView: jest.MockedObject<View>;
    let getActiveLeafSpy: jest.SpyInstance;

    beforeAll(() => {
      mockSettings.referenceViews.push(refViewType);
      mockLeaf = makeLeaf();
      mockView = jest.mocked<View>(mockLeaf.view);

      getActiveLeafSpy = jest.spyOn(sut, 'getActiveLeaf').mockReturnValue(mockLeaf);
    });

    afterAll(() => {
      getActiveLeafSpy.mockRestore();
      mockSettings.referenceViews.splice(
        mockSettings.referenceViews.indexOf(refViewType),
        1,
      );
    });

    it('should match a file in the active editor', () => {
      const mockFile = mockView.file;
      const getOpenLeavesSpy = jest.spyOn(sut, 'getOpenLeaves');

      const result = sut.findMatchingLeaf(mockFile);

      // not expected to be called because activeLeaf is prioritized first
      expect(getOpenLeavesSpy).not.toHaveBeenCalled();
      expect(mockView.getViewType).toHaveBeenCalled();
      expect(result.leaf).toEqual(mockLeaf);

      getOpenLeavesSpy.mockRestore();
    });

    it('should match a leaf that is deferred', () => {
      const file = new TFile();
      const mockDeferredLeaf = makeLeafDeferred({ file });

      const getOpenLeavesSpy = jest
        .spyOn(sut, 'getOpenLeaves')
        .mockReturnValueOnce([mockLeaf, mockDeferredLeaf]);

      const result = sut.findMatchingLeaf(file);

      expect(result.leaf).toEqual(mockDeferredLeaf);
      expect(
        jest.mocked<Vault>(mockDeferredLeaf.app.vault).getFileByPath,
      ).toHaveBeenCalledWith(file.path);

      getOpenLeavesSpy.mockRestore();
    });

    it('should match using a reference WorkspaceLeaf as a source', () => {
      const mockFile = mockView.file;
      const mockRefLeaf = makeLeaf(mockFile);
      const mockRefView = jest.mocked<View>(mockRefLeaf.view);
      const getOpenLeavesSpy = jest
        .spyOn(sut, 'getOpenLeaves')
        .mockReturnValueOnce([mockLeaf, mockRefLeaf]);

      mockRefView.getViewType.mockReturnValue(refViewType);

      const result = sut.findMatchingLeaf(mockFile, mockRefLeaf, false);

      expect(mockRefView.getViewType).toHaveBeenCalled();
      expect(mockView.getViewType).toHaveBeenCalled();
      expect(result.leaf).toEqual(mockLeaf);

      getOpenLeavesSpy.mockRestore();
    });

    it('should not match any reference view types as target', () => {
      mockView.getViewType.mockReturnValueOnce(refViewType);

      const result = sut.findMatchingLeaf(mockView.file, null, false);

      expect(mockView.getViewType).toHaveBeenCalled();
      expect(result.leaf).toBeNull();
    });

    test('with includeReferenceViews enabled, it should match reference view types as a target', () => {
      mockView.getViewType.mockReturnValueOnce(refViewType);

      const result = sut.findMatchingLeaf(mockView.file, null, true);

      expect(mockView.getViewType).toHaveBeenCalled();
      expect(result.leaf).toBe(mockLeaf);
    });
  });

  describe('renderContent', () => {
    it('should render the primary content UI elements', () => {
      const content = chance.sentence();
      const results = makeFuzzyMatch();
      const offset = 10;
      const mockRenderResults = jest.mocked(renderResults);
      const mockTitleEl = mock<HTMLDivElement>();
      const mockContentEl = mock<HTMLDivElement>();
      mockContentEl.createDiv.mockReturnValue(mockTitleEl);

      const mockParentEl = mock<HTMLDivElement>();
      mockParentEl.createDiv.mockReturnValue(mockContentEl);

      sut.renderContent(mockParentEl, content, results, offset);

      expect(mockRenderResults).toHaveBeenCalledWith(
        mockTitleEl,
        content,
        results,
        offset,
      );
      expect(mockParentEl.createDiv).toHaveBeenCalledWith(
        expect.objectContaining({
          cls: ['suggestion-content', 'qsp-content'],
        }),
      );
      expect(mockContentEl.createDiv).toHaveBeenCalledWith(
        expect.objectContaining({
          cls: ['suggestion-title', 'qsp-title'],
        }),
      );
    });
  });

  describe('renderMarkdownContent', () => {
    test('renderMarkdownContent should render into an inline span wrapper', async () => {
      const content = chance.word();
      const mockWrapperSpan = mock<HTMLSpanElement>();
      const mockMarkdownRenderer = jest.mocked<typeof MarkdownRenderer>(MarkdownRenderer);

      const mockContainerEl = mock<HTMLElement>({
        createSpan: mockFn().mockReturnValueOnce(mockWrapperSpan),
      });

      await Handler.renderMarkdownContent(mockApp, mockContainerEl, content, null, null);

      expect(mockContainerEl.createSpan).toHaveBeenCalledWith(
        expect.objectContaining({ cls: ['qsp-rendered-container'] }),
      );
      expect(mockContainerEl.createDiv).not.toHaveBeenCalled();

      expect(mockMarkdownRenderer.render).toHaveBeenCalledWith(
        mockApp,
        content,
        mockWrapperSpan,
        null,
        null,
      );

      mockMarkdownRenderer.render.mockClear();
    });

    test('renderMarkdownContent should not restructure the rendered <p>', async () => {
      const paraEl = mock<HTMLParagraphElement>({ nodeName: 'P' });

      const mockWrapperSpan = mock<HTMLSpanElement>({
        firstChild: paraEl,
        childNodes: mock<NodeListOf<ChildNode>>({ length: 1 }),
      });

      const mockContainerEl = mock<HTMLElement>({
        createSpan: mockFn().mockReturnValueOnce(mockWrapperSpan),
      });

      await Handler.renderMarkdownContent(mockApp, mockContainerEl, null, null, null);

      expect(paraEl.replaceWith).not.toHaveBeenCalled();
    });

    test('renderMarkdownContentAsync should resolve (not reject) after logging a failure', async () => {
      const errorMsg = 'renderMarkdownContentAsync unit test error';
      const content = chance.word();
      const logErrorSpy = jest.spyOn(Utils, 'logError').mockReturnValueOnce();

      const renderMarkdownContentSpy = jest
        .spyOn(Handler, 'renderMarkdownContent')
        .mockRejectedValueOnce(new Error(errorMsg));

      await expect(
        Handler.renderMarkdownContentAsync(null, null, content, null),
      ).resolves.toBeUndefined();

      expect(logErrorSpy).toHaveBeenCalledTimes(1);
      expect(logErrorSpy).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({ message: errorMsg }),
        `content: ${content}`,
      );

      renderMarkdownContentSpy.mockRestore();
      logErrorSpy.mockRestore();
    });

    test('renderMarkdownContentAsync should route failures through logError', async () => {
      const errorMsg = 'renderMarkdownContent unit test error';
      const rejectedPromise = Promise.reject(new Error(errorMsg));
      const content = chance.word();
      const logErrorSpy = jest.spyOn(Utils, 'logError').mockReturnValueOnce();

      const renderMarkdownContentSpy = jest
        .spyOn(Handler, 'renderMarkdownContent')
        .mockReturnValueOnce(rejectedPromise);

      void Handler.renderMarkdownContentAsync(null, null, content, null);

      await expect(rejectedPromise).rejects.toBeTruthy();
      expect(logErrorSpy).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({ message: errorMsg }),
        `content: ${content}`,
      );

      renderMarkdownContentSpy.mockRestore();
      logErrorSpy.mockRestore();
    });
  });

  describe('renderPath', () => {
    const mockSetIcon = jest.mocked(setIcon);
    let mockParentEl: MockProxy<HTMLElement>;
    let mockRootFile: TFile;
    let mockVaultRoot: MockProxy<TFolder>;

    beforeAll(() => {
      mockParentEl = mock<HTMLElement>();
      mockParentEl.createDiv.mockReturnValue(mock<HTMLDivElement>());
      mockVaultRoot = mock<TFolder>({
        isRoot: () => true,
        path: '/',
        name: '',
      });

      mockRootFile = new TFile();
      mockRootFile.path = mockRootFile.name;
      mockRootFile.parent = mockVaultRoot;
    });

    afterEach(() => {
      mockClear(mockParentEl);
      mockReset(mockSettings);
    });

    it('should not throw on falsy input', () => {
      expect(() => sut.renderPath(null, null)).not.toThrow();
    });

    test('with PathDisplayFormat.None, it should not render anything', () => {
      mockSettings.pathDisplayFormat = PathDisplayFormat.None;

      sut.renderPath(mockParentEl, mockRootFile);

      expect(mockParentEl.createDiv).not.toHaveBeenCalled();
      expect(mockParentEl.createSpan).not.toHaveBeenCalled();
      expect(mockSetIcon).not.toHaveBeenCalled();
    });

    test('with hidePathIfRoot enabled, it should not render anything', () => {
      mockSettings.pathDisplayFormat = PathDisplayFormat.Full;
      mockSettings.hidePathIfRoot = true;

      sut.renderPath(mockParentEl, mockRootFile);

      expect(mockParentEl.createDiv).not.toHaveBeenCalled();
      expect(mockParentEl.createSpan).not.toHaveBeenCalled();
      expect(mockSetIcon).not.toHaveBeenCalled();
    });

    it('should render path information', () => {
      const getDisplayTextSpy = jest.spyOn(Handler.prototype, 'getPathDisplayText');
      mockSettings.pathDisplayFormat = PathDisplayFormat.Full;
      mockSettings.hidePathIfRoot = false;
      mockVault.getRoot.mockReturnValueOnce(mockVaultRoot);

      sut.renderPath(mockParentEl, mockRootFile);

      expect(mockParentEl.createDiv).toHaveBeenCalled();
      expect(mockSetIcon).toHaveBeenCalled();
      expect(getDisplayTextSpy).toHaveBeenCalledWith(
        mockRootFile,
        mockSettings.pathDisplayFormat,
        undefined,
      );

      getDisplayTextSpy.mockRestore();
    });

    it('should override path display setting', () => {
      const getDisplayTextSpy = jest.spyOn(Handler.prototype, 'getPathDisplayText');
      mockSettings.pathDisplayFormat = PathDisplayFormat.Full;
      mockSettings.hidePathIfRoot = true;
      mockVault.getRoot.mockReturnValueOnce(mockVaultRoot);

      sut.renderPath(mockParentEl, mockRootFile, true, null, true);

      expect(mockParentEl.createDiv).toHaveBeenCalled();
      expect(mockSetIcon).toHaveBeenCalled();
      expect(getDisplayTextSpy).toHaveBeenCalledWith(
        mockRootFile,
        PathDisplayFormat.FolderPathFilenameOptional,
        true,
      );

      getDisplayTextSpy.mockRestore();
    });

    // Obsidian can leave a TFile in the vault with a null parent folder #266
    it('should render path information for a file with no parent folder', () => {
      mockSettings.pathDisplayFormat = PathDisplayFormat.Full;
      mockSettings.hidePathIfRoot = true;
      mockVault.getRoot.mockReturnValueOnce(mockVaultRoot);
      const orphanFile = new TFile();
      orphanFile.parent = null;

      expect(() => sut.renderPath(mockParentEl, orphanFile)).not.toThrow();
      expect(mockParentEl.createDiv).toHaveBeenCalled();
    });

    test('with hidePathIfRoot enabled, it should not render anything for a file at the vault root with no parent folder', () => {
      mockSettings.pathDisplayFormat = PathDisplayFormat.Full;
      mockSettings.hidePathIfRoot = true;
      const orphanFile = new TFile();
      orphanFile.path = orphanFile.name;
      orphanFile.parent = null;

      sut.renderPath(mockParentEl, orphanFile);

      expect(mockParentEl.createDiv).not.toHaveBeenCalled();
    });

    test('with hidePathIfRoot enabled, it should render path information for a file outside the vault (#263)', () => {
      mockSettings.pathDisplayFormat = PathDisplayFormat.Full;
      mockSettings.hidePathIfRoot = true;
      mockVault.getRoot.mockReturnValueOnce(mockVaultRoot);
      const externalFile = new TFile();
      externalFile.path = 'file:/abs/dir/note.md';
      externalFile.parent = null;

      sut.renderPath(mockParentEl, externalFile);

      expect(mockParentEl.createDiv).toHaveBeenCalled();
    });
  });

  describe('renderBreadcrumb', () => {
    const mockSetIcon = jest.mocked(setIcon);
    const mockRenderResults = jest.mocked(renderResults);
    let mockParentEl: MockProxy<HTMLElement>;
    let mockWrapperEl: MockProxy<HTMLDivElement>;
    let mockIconEl: MockProxy<HTMLSpanElement>;
    let mockContentEl: MockProxy<HTMLSpanElement>;

    beforeAll(() => {
      mockParentEl = mock<HTMLElement>();
      mockWrapperEl = mock<HTMLDivElement>();
      mockIconEl = mock<HTMLSpanElement>();
      mockContentEl = mock<HTMLSpanElement>();

      mockParentEl.createDiv.mockReturnValue(mockWrapperEl);
      mockWrapperEl.createSpan.mockImplementation(
        (options?: { cls: string | string[] }) => {
          const classes = Array.isArray(options?.cls) ? options.cls : [options?.cls];
          if (classes.includes('qsp-breadcrumb-indicator')) {
            return mockIconEl;
          }
          if (classes.includes('qsp-breadcrumb')) {
            return mockContentEl;
          }
          return mock<HTMLSpanElement>();
        },
      );
    });

    afterEach(() => {
      mockClear(mockParentEl);
      mockClear(mockWrapperEl);
      mockClear(mockIconEl);
      mockClear(mockContentEl);
      mockSetIcon.mockClear();
      mockRenderResults.mockClear();
    });

    it('should not throw on falsy parentEl', () => {
      expect(() => sut.renderBreadcrumb(null, 'content', 'icon')).not.toThrow();
    });

    it('should not throw on falsy content', () => {
      expect(() => sut.renderBreadcrumb(mockParentEl, null, 'icon')).not.toThrow();
    });

    it('should not render anything when parentEl is null', () => {
      sut.renderBreadcrumb(null, 'content', 'icon');

      expect(mockParentEl.createDiv).not.toHaveBeenCalled();
      expect(mockSetIcon).not.toHaveBeenCalled();
      expect(mockRenderResults).not.toHaveBeenCalled();
    });

    it('should not render anything when content is empty', () => {
      sut.renderBreadcrumb(mockParentEl, '', 'icon');

      expect(mockParentEl.createDiv).not.toHaveBeenCalled();
      expect(mockSetIcon).not.toHaveBeenCalled();
      expect(mockRenderResults).not.toHaveBeenCalled();
    });

    it('should render breadcrumb with base classes', () => {
      const content = 'Test Content';
      const iconName = 'lucide-folder-open';

      sut.renderBreadcrumb(mockParentEl, content, iconName);

      expect(mockParentEl.createDiv).toHaveBeenCalledWith({
        cls: ['suggestion-note', 'qsp-note'],
      });
      expect(mockWrapperEl.createSpan).toHaveBeenCalledWith({
        cls: ['qsp-breadcrumb-indicator'],
      });
      expect(mockSetIcon).toHaveBeenCalledWith(mockIconEl, iconName);
      expect(mockWrapperEl.createSpan).toHaveBeenCalledWith({
        cls: 'qsp-breadcrumb',
      });
      expect(mockRenderResults).toHaveBeenCalledWith(mockContentEl, content, undefined);
    });

    it('should render breadcrumb with custom CSS classes', () => {
      const content = 'Test Content';
      const iconName = 'lucide-heading';
      const cssClasses = ['custom-class-1', 'custom-class-2'];

      sut.renderBreadcrumb(mockParentEl, content, iconName, undefined, cssClasses);

      expect(mockParentEl.createDiv).toHaveBeenCalledWith({
        cls: ['suggestion-note', 'qsp-note', ...cssClasses],
      });
    });

    it('should render breadcrumb with search result match', () => {
      const content = 'Test Content';
      const iconName = 'lucide-tags';
      const match = makeFuzzyMatch([[0, 4]], -0.5);

      sut.renderBreadcrumb(mockParentEl, content, iconName, match);

      expect(mockRenderResults).toHaveBeenCalledWith(mockContentEl, content, match);
    });

    it('should render breadcrumb with different icon names', () => {
      const content = 'Test Content';
      const iconNames = ['lucide-folder-open', 'lucide-heading', 'lucide-tags'];

      iconNames.forEach((iconName) => {
        mockSetIcon.mockClear();
        sut.renderBreadcrumb(mockParentEl, content, iconName);
        expect(mockSetIcon).toHaveBeenCalledWith(mockIconEl, iconName);
      });
    });

    it('should match DOM structure of renderPath', () => {
      const content = 'Test Content';
      const iconName = 'lucide-folder-open';

      sut.renderBreadcrumb(mockParentEl, content, iconName);

      // Verify structure matches renderPath pattern:
      // 1. Wrapper div with base classes
      expect(mockParentEl.createDiv).toHaveBeenCalledWith({
        cls: expect.arrayContaining(['suggestion-note', 'qsp-note']) as string[],
      });

      // 2. Icon span with indicator class
      expect(mockWrapperEl.createSpan).toHaveBeenCalledWith({
        cls: ['qsp-breadcrumb-indicator'],
      });

      // 3. Content span with breadcrumb class
      expect(mockWrapperEl.createSpan).toHaveBeenCalledWith({
        cls: 'qsp-breadcrumb',
      });

      // 4. Icon is set
      expect(mockSetIcon).toHaveBeenCalled();

      // 5. Content is rendered with renderResults
      expect(mockRenderResults).toHaveBeenCalled();
    });
  });

  describe('renderHeadingBreadcrumbs', () => {
    const mockGetHeadingBreadcrumbs =
      jest.mocked<typeof getHeadingBreadcrumbs>(getHeadingBreadcrumbs);
    const mockFormatHeadingBreadcrumbs = jest.mocked<typeof formatHeadingBreadcrumbs>(
      formatHeadingBreadcrumbs,
    );
    let mockRenderBreadcrumb: jest.SpyInstance;
    let mockParentEl: MockProxy<HTMLElement>;
    let mockWrapperEl: MockProxy<HTMLDivElement>;
    let mockFile: TFile;
    let mockHeading: HeadingCache;

    beforeAll(() => {
      mockParentEl = mock<HTMLElement>();
      mockWrapperEl = mock<HTMLDivElement>();
      mockParentEl.createDiv.mockReturnValue(mockWrapperEl);
      mockFile = new TFile();
      mockHeading = makeHeading('Test Heading', 2);
      mockRenderBreadcrumb = jest.spyOn(Handler.prototype, 'renderBreadcrumb');
    });

    beforeEach(() => {
      mockReset(mockSettings);
      mockSettings.showHeadingBreadcrumbs = true;
      mockSettings.headingBreadcrumbSeparator = ' > ';
      mockSettings.maxBreadcrumbDepth = 0;
      jest.clearAllMocks();
    });

    afterAll(() => {
      mockRenderBreadcrumb.mockRestore();
    });

    it('should render breadcrumbs when data exists', () => {
      // Arrange
      const h1 = makeHeading('Parent Heading', 1);
      const breadcrumbs = [h1];
      const formattedBreadcrumbs = 'Parent Heading';

      mockGetHeadingBreadcrumbs.mockReturnValueOnce(breadcrumbs);
      mockFormatHeadingBreadcrumbs.mockReturnValueOnce(formattedBreadcrumbs);

      // Act
      sut.renderHeadingBreadcrumbs(mockParentEl, mockHeading, mockFile);

      // Assert
      expect(mockGetHeadingBreadcrumbs).toHaveBeenCalledWith(
        mockHeading,
        mockFile,
        mockMetadataCache,
      );
      expect(mockFormatHeadingBreadcrumbs).toHaveBeenCalledWith(
        breadcrumbs,
        mockSettings.headingBreadcrumbSeparator,
        mockSettings.maxBreadcrumbDepth,
      );
      expect(mockRenderBreadcrumb).toHaveBeenCalledWith(
        mockParentEl,
        formattedBreadcrumbs,
        'lucide-heading',
        undefined,
        ['qsp-heading-breadcrumbs'],
      );
    });

    it('should not render anything for H1 heading (no breadcrumbs)', () => {
      // Arrange
      const h1Heading = makeHeading('H1 Heading', 1);

      // Act
      sut.renderHeadingBreadcrumbs(mockParentEl, h1Heading, mockFile);

      // Assert
      expect(mockGetHeadingBreadcrumbs).not.toHaveBeenCalled();
      expect(mockFormatHeadingBreadcrumbs).not.toHaveBeenCalled();
      expect(mockRenderBreadcrumb).not.toHaveBeenCalled();
    });

    it('should not render when showHeadingBreadcrumbs setting is disabled', () => {
      // Arrange
      mockSettings.showHeadingBreadcrumbs = false;

      // Act
      sut.renderHeadingBreadcrumbs(mockParentEl, mockHeading, mockFile);

      // Assert
      expect(mockGetHeadingBreadcrumbs).not.toHaveBeenCalled();
      expect(mockFormatHeadingBreadcrumbs).not.toHaveBeenCalled();
      expect(mockRenderBreadcrumb).not.toHaveBeenCalled();
    });

    it('should not render when parentEl is null', () => {
      // Act
      sut.renderHeadingBreadcrumbs(null, mockHeading, mockFile);

      // Assert
      expect(mockGetHeadingBreadcrumbs).not.toHaveBeenCalled();
      expect(mockFormatHeadingBreadcrumbs).not.toHaveBeenCalled();
      expect(mockRenderBreadcrumb).not.toHaveBeenCalled();
    });

    it('should not render when item is null', () => {
      // Act
      sut.renderHeadingBreadcrumbs(mockParentEl, null, mockFile);

      // Assert
      expect(mockGetHeadingBreadcrumbs).not.toHaveBeenCalled();
      expect(mockFormatHeadingBreadcrumbs).not.toHaveBeenCalled();
      expect(mockRenderBreadcrumb).not.toHaveBeenCalled();
    });

    it('should not render when file is null', () => {
      // Act
      sut.renderHeadingBreadcrumbs(mockParentEl, mockHeading, null);

      // Assert
      expect(mockGetHeadingBreadcrumbs).not.toHaveBeenCalled();
      expect(mockFormatHeadingBreadcrumbs).not.toHaveBeenCalled();
      expect(mockRenderBreadcrumb).not.toHaveBeenCalled();
    });

    it('should not render when breadcrumbs array is empty', () => {
      // Arrange
      mockGetHeadingBreadcrumbs.mockReturnValueOnce([]);

      // Act
      sut.renderHeadingBreadcrumbs(mockParentEl, mockHeading, mockFile);

      // Assert
      expect(mockGetHeadingBreadcrumbs).toHaveBeenCalled();
      expect(mockFormatHeadingBreadcrumbs).not.toHaveBeenCalled();
      expect(mockRenderBreadcrumb).not.toHaveBeenCalled();
    });

    it('should not render when formatted breadcrumbs is empty string', () => {
      // Arrange
      const breadcrumbs = [makeHeading('Parent', 1)];
      mockGetHeadingBreadcrumbs.mockReturnValueOnce(breadcrumbs);
      mockFormatHeadingBreadcrumbs.mockReturnValueOnce('');

      // Act
      sut.renderHeadingBreadcrumbs(mockParentEl, mockHeading, mockFile);

      // Assert
      expect(mockGetHeadingBreadcrumbs).toHaveBeenCalled();
      expect(mockFormatHeadingBreadcrumbs).toHaveBeenCalled();
      expect(mockRenderBreadcrumb).not.toHaveBeenCalled();
    });

    it('should pass maxBreadcrumbDepth setting to formatHeadingBreadcrumbs', () => {
      // Arrange
      const breadcrumbs = [makeHeading('Parent', 1)];
      const formattedBreadcrumbs = 'Parent';
      mockSettings.maxBreadcrumbDepth = 2;

      mockGetHeadingBreadcrumbs.mockReturnValueOnce(breadcrumbs);
      mockFormatHeadingBreadcrumbs.mockReturnValueOnce(formattedBreadcrumbs);

      // Act
      sut.renderHeadingBreadcrumbs(mockParentEl, mockHeading, mockFile);

      // Assert
      expect(mockFormatHeadingBreadcrumbs).toHaveBeenCalledWith(
        breadcrumbs,
        mockSettings.headingBreadcrumbSeparator,
        2,
      );
    });

    it('should pass headingBreadcrumbSeparator setting to formatHeadingBreadcrumbs', () => {
      // Arrange
      const breadcrumbs = [makeHeading('Parent', 1)];
      const formattedBreadcrumbs = 'Parent';
      mockSettings.headingBreadcrumbSeparator = ' / ';

      mockGetHeadingBreadcrumbs.mockReturnValueOnce(breadcrumbs);
      mockFormatHeadingBreadcrumbs.mockReturnValueOnce(formattedBreadcrumbs);

      // Act
      sut.renderHeadingBreadcrumbs(mockParentEl, mockHeading, mockFile);

      // Assert
      expect(mockFormatHeadingBreadcrumbs).toHaveBeenCalledWith(
        breadcrumbs,
        ' / ',
        mockSettings.maxBreadcrumbDepth,
      );
    });

    it('should add qsp-truncated class when breadcrumbs exceed maxBreadcrumbDepth', () => {
      // Arrange
      const breadcrumbs = [
        makeHeading('H1', 1),
        makeHeading('H2', 2),
        makeHeading('H3', 3),
      ];
      const formattedBreadcrumbs = 'H2 > H3';
      mockSettings.maxBreadcrumbDepth = 2;

      mockGetHeadingBreadcrumbs.mockReturnValueOnce(breadcrumbs);
      mockFormatHeadingBreadcrumbs.mockReturnValueOnce(formattedBreadcrumbs);

      // Act
      sut.renderHeadingBreadcrumbs(mockParentEl, mockHeading, mockFile);

      // Assert
      expect(mockRenderBreadcrumb).toHaveBeenCalledWith(
        mockParentEl,
        formattedBreadcrumbs,
        'lucide-heading',
        undefined,
        ['qsp-heading-breadcrumbs', 'qsp-truncated'],
      );
    });

    it('should not add qsp-truncated class when breadcrumbs equal maxBreadcrumbDepth', () => {
      // Arrange
      const breadcrumbs = [makeHeading('H1', 1), makeHeading('H2', 2)];
      const formattedBreadcrumbs = 'H1 > H2';
      mockSettings.maxBreadcrumbDepth = 2;

      mockGetHeadingBreadcrumbs.mockReturnValueOnce(breadcrumbs);
      mockFormatHeadingBreadcrumbs.mockReturnValueOnce(formattedBreadcrumbs);

      // Act
      sut.renderHeadingBreadcrumbs(mockParentEl, mockHeading, mockFile);

      // Assert
      expect(mockRenderBreadcrumb).toHaveBeenCalledWith(
        mockParentEl,
        formattedBreadcrumbs,
        'lucide-heading',
        undefined,
        ['qsp-heading-breadcrumbs'],
      );
    });

    it('should not add qsp-truncated class when maxBreadcrumbDepth is 0 (unlimited)', () => {
      // Arrange
      const breadcrumbs = [
        makeHeading('H1', 1),
        makeHeading('H2', 2),
        makeHeading('H3', 3),
      ];
      const formattedBreadcrumbs = 'H1 > H2 > H3';
      mockSettings.maxBreadcrumbDepth = 0;

      mockGetHeadingBreadcrumbs.mockReturnValueOnce(breadcrumbs);
      mockFormatHeadingBreadcrumbs.mockReturnValueOnce(formattedBreadcrumbs);

      // Act
      sut.renderHeadingBreadcrumbs(mockParentEl, mockHeading, mockFile);

      // Assert
      expect(mockRenderBreadcrumb).toHaveBeenCalledWith(
        mockParentEl,
        formattedBreadcrumbs,
        'lucide-heading',
        undefined,
        ['qsp-heading-breadcrumbs'],
      );
    });
  });

  describe('renderTags', () => {
    const mockGetFileTags = jest.mocked<typeof getFileTags>(getFileTags);
    const mockFormatTags = jest.mocked<typeof formatTags>(formatTags);
    let mockRenderBreadcrumb: jest.SpyInstance;
    let mockParentEl: MockProxy<HTMLElement>;
    let mockWrapperEl: MockProxy<HTMLDivElement>;
    let mockFile: TFile;

    beforeAll(() => {
      mockParentEl = mock<HTMLElement>();
      mockWrapperEl = mock<HTMLDivElement>();
      mockParentEl.createDiv.mockReturnValue(mockWrapperEl);
      mockFile = new TFile();
      mockRenderBreadcrumb = jest.spyOn(Handler.prototype, 'renderBreadcrumb');
    });

    beforeEach(() => {
      mockReset(mockSettings);
      mockSettings.showTagsInSuggestions = true;
      mockSettings.tagSource = TagSource.Both;
      mockSettings.excludeTagsFromDisplay = [];
      mockSettings.tagDisplaySeparator = ' ';
      mockSettings.removeHashPrefixFromTags = false;
      mockSettings.maxTagsToDisplay = 0;
      jest.clearAllMocks();
    });

    afterAll(() => {
      mockRenderBreadcrumb.mockRestore();
    });

    it('should render tags when file has tags', () => {
      // Arrange
      const tags = ['#project', '#todo'];
      const formattedTags = '#project #todo';

      mockGetFileTags.mockReturnValueOnce(tags);
      mockFormatTags.mockReturnValueOnce(formattedTags);

      // Act
      sut.renderTags(mockParentEl, mockFile);

      // Assert
      expect(mockGetFileTags).toHaveBeenCalledWith(
        mockFile,
        mockMetadataCache,
        TagSource.Both,
        new Set([]),
      );
      expect(mockFormatTags).toHaveBeenCalledWith(tags, ' ', false);
      expect(mockRenderBreadcrumb).toHaveBeenCalledWith(
        mockParentEl,
        formattedTags,
        'lucide-tags',
        undefined,
        ['qsp-tags-breadcrumbs'],
      );
    });

    it('should not render anything when file has no tags', () => {
      // Arrange
      mockGetFileTags.mockReturnValueOnce([]);

      // Act
      sut.renderTags(mockParentEl, mockFile);

      // Assert
      expect(mockGetFileTags).toHaveBeenCalled();
      expect(mockFormatTags).not.toHaveBeenCalled();
      expect(mockRenderBreadcrumb).not.toHaveBeenCalled();
    });

    it('should not render when showTagsInSuggestions setting is disabled', () => {
      // Arrange
      mockSettings.showTagsInSuggestions = false;

      // Act
      sut.renderTags(mockParentEl, mockFile);

      // Assert
      expect(mockGetFileTags).not.toHaveBeenCalled();
      expect(mockFormatTags).not.toHaveBeenCalled();
      expect(mockRenderBreadcrumb).not.toHaveBeenCalled();
    });

    it('should not render when parentEl is null', () => {
      // Act
      sut.renderTags(null, mockFile);

      // Assert
      expect(mockGetFileTags).not.toHaveBeenCalled();
      expect(mockFormatTags).not.toHaveBeenCalled();
      expect(mockRenderBreadcrumb).not.toHaveBeenCalled();
    });

    it('should not render when file is null', () => {
      // Act
      sut.renderTags(mockParentEl, null);

      // Assert
      expect(mockGetFileTags).not.toHaveBeenCalled();
      expect(mockFormatTags).not.toHaveBeenCalled();
      expect(mockRenderBreadcrumb).not.toHaveBeenCalled();
    });

    it('should add qsp-truncated class when tags exceed maxTagsToDisplay', () => {
      // Arrange
      const allTags = ['#a', '#b', '#c', '#d', '#e'];
      const truncatedTags = ['#a', '#b', '#c'];
      const formattedTags = '#a #b #c';
      mockSettings.maxTagsToDisplay = 3;

      mockGetFileTags.mockReturnValueOnce(allTags);
      mockFormatTags.mockReturnValueOnce(formattedTags);

      // Act
      sut.renderTags(mockParentEl, mockFile);

      // Assert
      expect(mockFormatTags).toHaveBeenCalledWith(truncatedTags, ' ', false);
      expect(mockRenderBreadcrumb).toHaveBeenCalledWith(
        mockParentEl,
        formattedTags,
        'lucide-tags',
        undefined,
        ['qsp-tags-breadcrumbs', 'qsp-truncated'],
      );
    });

    it('should not add qsp-truncated class when tags equal maxTagsToDisplay', () => {
      // Arrange
      const tags = ['#a', '#b', '#c'];
      const formattedTags = '#a #b #c';
      mockSettings.maxTagsToDisplay = 3;

      mockGetFileTags.mockReturnValueOnce(tags);
      mockFormatTags.mockReturnValueOnce(formattedTags);

      // Act
      sut.renderTags(mockParentEl, mockFile);

      // Assert
      expect(mockFormatTags).toHaveBeenCalledWith(tags, ' ', false);
      expect(mockRenderBreadcrumb).toHaveBeenCalledWith(
        mockParentEl,
        formattedTags,
        'lucide-tags',
        undefined,
        ['qsp-tags-breadcrumbs'],
      );
    });

    it('should not truncate when maxTagsToDisplay is 0 (unlimited)', () => {
      // Arrange
      const tags = ['#a', '#b', '#c', '#d', '#e'];
      const formattedTags = '#a #b #c #d #e';
      mockSettings.maxTagsToDisplay = 0;

      mockGetFileTags.mockReturnValueOnce(tags);
      mockFormatTags.mockReturnValueOnce(formattedTags);

      // Act
      sut.renderTags(mockParentEl, mockFile);

      // Assert
      expect(mockFormatTags).toHaveBeenCalledWith(tags, ' ', false);
      expect(mockRenderBreadcrumb).toHaveBeenCalledWith(
        mockParentEl,
        formattedTags,
        'lucide-tags',
        undefined,
        ['qsp-tags-breadcrumbs'],
      );
    });

    it('should pass correct tagSource to getFileTags', () => {
      // Arrange
      mockSettings.tagSource = TagSource.Inline;
      mockGetFileTags.mockReturnValueOnce(['#test']);
      mockFormatTags.mockReturnValueOnce('#test');

      // Act
      sut.renderTags(mockParentEl, mockFile);

      // Assert
      expect(mockGetFileTags).toHaveBeenCalledWith(
        mockFile,
        mockMetadataCache,
        TagSource.Inline,
        new Set([]),
      );
    });

    it('should pass excludeTagsFromDisplay as Set to getFileTags', () => {
      // Arrange
      mockSettings.excludeTagsFromDisplay = ['internal', 'draft'];
      mockGetFileTags.mockReturnValueOnce(['#public']);
      mockFormatTags.mockReturnValueOnce('#public');

      // Act
      sut.renderTags(mockParentEl, mockFile);

      // Assert
      expect(mockGetFileTags).toHaveBeenCalledWith(
        mockFile,
        mockMetadataCache,
        TagSource.Both,
        new Set(['internal', 'draft']),
      );
    });

    it('should pass separator and removeHashPrefix settings to formatTags', () => {
      // Arrange
      mockSettings.tagDisplaySeparator = ', ';
      mockSettings.removeHashPrefixFromTags = true;
      mockGetFileTags.mockReturnValueOnce(['#a', '#b']);
      mockFormatTags.mockReturnValueOnce('a, b');

      // Act
      sut.renderTags(mockParentEl, mockFile);

      // Assert
      expect(mockFormatTags).toHaveBeenCalledWith(['#a', '#b'], ', ', true);
    });

    it('should not render when formatTags returns empty string', () => {
      // Arrange
      mockGetFileTags.mockReturnValueOnce(['#a']);
      mockFormatTags.mockReturnValueOnce('');

      // Act
      sut.renderTags(mockParentEl, mockFile);

      // Assert
      // renderTags checks for falsy formattedTags and skips renderBreadcrumb
      expect(mockFormatTags).toHaveBeenCalled();
      expect(mockRenderBreadcrumb).not.toHaveBeenCalled();
    });
  });

  describe('getPathDisplayText', () => {
    const mockNormalizePath = jest.mocked(normalizePath);
    let mockRootFile: TFile;
    let mockNestedFile: TFile;
    let mockVaultRoot: MockProxy<TFolder>;

    beforeAll(() => {
      mockVaultRoot = mock<TFolder>({
        isRoot: () => true,
        path: '/',
        name: '',
      });
      mockVault.getRoot.mockReturnValue(mockVaultRoot);

      mockRootFile = new TFile();
      mockRootFile.path = mockRootFile.name;
      mockRootFile.parent = mockVaultRoot;

      mockNestedFile = new TFile();
      mockNestedFile.path = `path/to/parentFolderName/${mockNestedFile.name}`;
      mockNestedFile.parent = mock<TFolder>({
        name: 'parentFolderName',
        path: 'path/to/parentFolderName',
        isRoot: () => false,
      });
    });

    afterEach(() => {
      mockReset(mockSettings);
    });

    afterAll(() => {
      mockVault.getRoot.mockReset();
    });

    it('should not throw on falsy input', () => {
      expect(() => sut.getPathDisplayText(null, null)).not.toThrow();
    });

    test('with PathDisplayFormat.FolderWithFilename, it should return just the filename for a file a the root of the vault', () => {
      const result = sut.getPathDisplayText(
        mockRootFile,
        PathDisplayFormat.FolderWithFilename,
      );

      expect(result).toBe(mockRootFile.name);
    });

    test('with PathDisplayFormat.FolderWithFilename, it should return just the parentFolderName/filename for a nested file', () => {
      mockNormalizePath.mockImplementationOnce((path) => path);

      const result = sut.getPathDisplayText(
        mockNestedFile,
        PathDisplayFormat.FolderWithFilename,
      );

      expect(result).toBe(`${mockNestedFile.parent.name}/${mockNestedFile.name}`);
    });

    test('with PathDisplayFormat.FolderOnly, it should return just "/" for a file at the root of the vault', () => {
      const result = sut.getPathDisplayText(mockRootFile, PathDisplayFormat.FolderOnly);

      expect(result).toBe(mockRootFile.parent.path);
    });

    test('with PathDisplayFormat.FolderOnly, it should return just the parentFolderName for a nested file', () => {
      const result = sut.getPathDisplayText(mockNestedFile, PathDisplayFormat.FolderOnly);

      expect(result).toBe(mockNestedFile.parent.name);
    });

    test('with PathDisplayFormat.Full, it should return the file path', () => {
      const result = sut.getPathDisplayText(mockNestedFile, PathDisplayFormat.Full);

      expect(result).toBe(mockNestedFile.path);
    });

    test('with PathDisplayFormat.None, it should return an empty string', () => {
      const result = sut.getPathDisplayText(mockNestedFile, PathDisplayFormat.None);

      expect(result).toBe('');
    });

    test('with PathDisplayFormat.FolderPathFilenameOptional, it should return the file path', () => {
      const result = sut.getPathDisplayText(
        mockNestedFile,
        PathDisplayFormat.FolderPathFilenameOptional,
      );

      expect(result).toBe(mockNestedFile.path);
    });

    test('with PathDisplayFormat.FolderPathFilenameOptional and excludeOptionalFilename enabled, it should return the full parent folder path with trailing "/"', () => {
      const result = sut.getPathDisplayText(
        mockNestedFile,
        PathDisplayFormat.FolderPathFilenameOptional,
        true,
      );

      expect(result).toBe(mockNestedFile.parent.path + '/');
    });

    describe('with a file that has no parent folder (#266)', () => {
      let orphanFile: TFile;

      beforeAll(() => {
        orphanFile = new TFile();
        orphanFile.name = 'note.md';
        orphanFile.path = 'path/to/parentFolderName/note.md';
        orphanFile.parent = null;
      });

      test('with PathDisplayFormat.FolderWithFilename, it should return parentFolderName/filename', () => {
        const result = sut.getPathDisplayText(
          orphanFile,
          PathDisplayFormat.FolderWithFilename,
        );

        expect(result).toBe('parentFolderName/note.md');
      });

      test('with PathDisplayFormat.FolderOnly, it should return parentFolderName', () => {
        const result = sut.getPathDisplayText(orphanFile, PathDisplayFormat.FolderOnly);

        expect(result).toBe('parentFolderName');
      });

      test('with PathDisplayFormat.FolderPathFilenameOptional and excludeOptionalFilename enabled, it should return the parent folder path with trailing "/"', () => {
        const result = sut.getPathDisplayText(
          orphanFile,
          PathDisplayFormat.FolderPathFilenameOptional,
          true,
        );

        expect(result).toBe('path/to/parentFolderName/');
      });

      test('with PathDisplayFormat.FolderOnly, it should return "/" for a file at the vault root', () => {
        const rootOrphan = new TFile();
        rootOrphan.name = 'note.md';
        rootOrphan.path = 'note.md';
        rootOrphan.parent = null;

        const result = sut.getPathDisplayText(rootOrphan, PathDisplayFormat.FolderOnly);

        expect(result).toBe('/');
      });
    });

    // TExternalFile paths are "file:" prefixed absolute paths and parent is always null
    describe('with a file outside the vault', () => {
      let externalFile: TFile;

      beforeAll(() => {
        externalFile = new TFile();
        externalFile.name = 'note.md';
        externalFile.path = 'file:/abs/dir/note.md';
        externalFile.parent = null;
      });

      test('with PathDisplayFormat.Full, it should return the "file:" prefixed path', () => {
        const result = sut.getPathDisplayText(externalFile, PathDisplayFormat.Full);

        expect(result).toBe('file:/abs/dir/note.md');
      });

      test('with PathDisplayFormat.FolderWithFilename, it should return dir/filename', () => {
        const result = sut.getPathDisplayText(
          externalFile,
          PathDisplayFormat.FolderWithFilename,
        );

        expect(result).toBe('dir/note.md');
      });

      test('with PathDisplayFormat.FolderOnly, it should return the containing directory name', () => {
        const result = sut.getPathDisplayText(externalFile, PathDisplayFormat.FolderOnly);

        expect(result).toBe('dir');
      });

      test('with PathDisplayFormat.FolderPathFilenameOptional and excludeOptionalFilename enabled, it should return the "file:" prefixed directory path with trailing "/"', () => {
        const result = sut.getPathDisplayText(
          externalFile,
          PathDisplayFormat.FolderPathFilenameOptional,
          true,
        );

        expect(result).toBe('file:/abs/dir/');
      });
    });
  });

  describe('addClassesToSuggestionContainer', () => {
    it('should not throw on falsy input', () => {
      expect(() => sut.addClassesToSuggestionContainer(null, null)).not.toThrow();
    });

    it('should add the base and optional styles', () => {
      const mockEl = mock<HTMLElement>();
      const optionalStyles = ['test-style'];

      sut.addClassesToSuggestionContainer(mockEl, optionalStyles);

      expect(mockEl.addClasses).toHaveBeenCalledWith(
        expect.arrayContaining(['mod-complex', ...optionalStyles]),
      );
    });
  });

  describe('splitSearchMatchesAtBasename', () => {
    const filename = 'Pane layout II'.toLowerCase();
    const filepath = `Obsidian Help/Panes/${filename}.md`.toLowerCase();
    const file = new TFile();
    file.basename = filename;
    file.path = filepath;

    const matchPart: (query: string, offset?: number) => SearchMatchPart = (
      query,
      offset = 0,
    ) => {
      const start = filepath.indexOf(query, offset);
      const end = start + query.length;
      return [start, end];
    };

    it('should return matches for the path segment', () => {
      const query = 'help/pane';
      const matches = [matchPart(query)];

      const {
        pathMatch: { matches: pathMatches },
        basenameMatch,
      } = sut.splitSearchMatchesAtBasename(file, { matches, score: 0 });

      expect(basenameMatch).toBeNull();
      expect(pathMatches).toHaveLength(1);
      expect(filepath.slice(pathMatches[0][0], pathMatches[0][1])).toBe(query);
    });

    it('should return matches for the filename segment', () => {
      const query = 'layout';
      const matches = [matchPart(query)];

      const {
        pathMatch,
        basenameMatch: { matches: nameMatches },
      } = sut.splitSearchMatchesAtBasename(file, { matches, score: 0 });

      expect(pathMatch).toBeNull();
      expect(nameMatches).toHaveLength(1);
      expect(filename.slice(nameMatches[0][0], nameMatches[0][1])).toBe(query);
    });

    it('should return matches for both path and filename segments', () => {
      const matches = [matchPart('obsidian'), matchPart('layout')];

      const {
        pathMatch: { matches: pathMatches },
        basenameMatch: { matches: nameMatches },
      } = sut.splitSearchMatchesAtBasename(file, { matches, score: 0 });

      expect(pathMatches).toHaveLength(1);
      expect(filepath.slice(pathMatches[0][0], pathMatches[0][1])).toBe('obsidian');

      expect(nameMatches).toHaveLength(1);
      expect(filename.slice(nameMatches[0][0], nameMatches[0][1])).toBe('layout');
    });

    it('should return matches for both path and filename segments when a single match spans both segments', () => {
      const matches = [matchPart('panes/pane')];

      const {
        pathMatch: { matches: pathMatches },
        basenameMatch: { matches: nameMatches },
      } = sut.splitSearchMatchesAtBasename(file, { matches, score: 0 });

      expect(pathMatches).toHaveLength(1);
      expect(filepath.slice(pathMatches[0][0], pathMatches[0][1])).toBe('panes/');

      expect(nameMatches).toHaveLength(1);
      expect(filename.slice(nameMatches[0][0], nameMatches[0][1])).toBe('pane');
    });

    it('should return matches for both path and filename segments when there are multiple matches in each segment', () => {
      const matches = [
        matchPart('n hel'),
        matchPart('/', 8),
        matchPart('anes/p', 8),
        matchPart('n', 20),
        matchPart(' ', 20),
        matchPart('ayout', 20),
      ];

      const {
        pathMatch: { matches: pathMatches },
        basenameMatch: { matches: nameMatches },
      } = sut.splitSearchMatchesAtBasename(file, { matches, score: 0 });

      expect(pathMatches).toHaveLength(3);
      expect(filepath.slice(pathMatches[0][0], pathMatches[0][1])).toBe('n hel');
      expect(filepath.slice(pathMatches[1][0], pathMatches[1][1])).toBe('/');
      expect(filepath.slice(pathMatches[2][0], pathMatches[2][1])).toBe('anes/');

      expect(nameMatches).toHaveLength(4);
      expect(filename.slice(nameMatches[0][0], nameMatches[0][1])).toBe('p');
      expect(filename.slice(nameMatches[1][0], nameMatches[1][1])).toBe('n');
      expect(filename.slice(nameMatches[2][0], nameMatches[2][1])).toBe(' ');
      expect(filename.slice(nameMatches[3][0], nameMatches[3][1])).toBe('ayout');
    });
  });

  describe('renderAsFileInfoPanel', () => {
    const mockFile = new TFile();
    const parentElStyles = [chance.word()];
    const match = makeFuzzyMatch();
    const mockContentEl = mock<HTMLDivElement>();
    const mockParentEl = mock<HTMLElement>();
    let renderContentSpy: jest.SpyInstance;
    let renderTagsSpy: jest.SpyInstance;
    let renderPathSpy: jest.SpyInstance;

    beforeAll(() => {
      renderContentSpy = jest.spyOn(sut, 'renderContent');
      renderTagsSpy = jest.spyOn(sut, 'renderTags');
      renderPathSpy = jest.spyOn(sut, 'renderPath');
    });

    afterAll(() => {
      renderContentSpy.mockRestore();
      renderTagsSpy.mockRestore();
      renderPathSpy.mockRestore();
    });

    afterEach(() => {
      renderContentSpy.mockReset();
      renderTagsSpy.mockReset();
      renderPathSpy.mockReset();
    });

    it('should render a suggestion with primaryString match offsets', () => {
      const matchType = MatchType.Primary;
      const primaryString = chance.sentence();

      renderContentSpy.mockReturnValueOnce(mockContentEl);
      renderTagsSpy.mockReturnValueOnce(undefined);
      renderPathSpy.mockReturnValueOnce(null);

      const result = sut.renderAsFileInfoPanel(
        mockParentEl,
        parentElStyles,
        primaryString,
        mockFile,
        matchType,
        match,
      );

      expect(result).toBe(mockContentEl);
      expect(renderContentSpy).toHaveBeenCalledWith(mockParentEl, primaryString, match);

      expect(mockParentEl.addClasses).toHaveBeenCalledWith(
        expect.arrayContaining(['mod-complex', ...parentElStyles]),
      );

      expect(renderTagsSpy).toHaveBeenCalledWith(mockContentEl, mockFile);
      expect(renderPathSpy).toHaveBeenCalledWith(
        mockContentEl,
        mockFile,
        true,
        null,
        false,
      );
    });

    it('should render a suggestion with primaryString and no matches for primaryString', () => {
      const matchType = MatchType.None;
      const primaryString = chance.sentence();

      renderContentSpy.mockReturnValueOnce(mockContentEl);
      renderTagsSpy.mockReturnValueOnce(undefined);
      renderPathSpy.mockReturnValueOnce(null);

      const result = sut.renderAsFileInfoPanel(
        mockParentEl,
        parentElStyles,
        primaryString,
        mockFile,
        matchType,
        match,
      );

      expect(result).toBe(mockContentEl);
      expect(renderContentSpy).toHaveBeenCalledWith(mockParentEl, primaryString, null);

      expect(mockParentEl.addClasses).toHaveBeenCalledWith(
        expect.arrayContaining(['mod-complex', ...parentElStyles]),
      );

      expect(renderTagsSpy).toHaveBeenCalledWith(mockContentEl, mockFile);
      expect(renderPathSpy).toHaveBeenCalledWith(
        mockContentEl,
        mockFile,
        true,
        null,
        false,
      );
    });

    it('should render a suggestion with primaryString and match offsets for path', () => {
      const matchType = MatchType.Path;
      const primaryString = chance.sentence();

      renderContentSpy.mockReturnValueOnce(mockContentEl);
      renderTagsSpy.mockReturnValueOnce(undefined);
      renderPathSpy.mockReturnValueOnce(null);

      const result = sut.renderAsFileInfoPanel(
        mockParentEl,
        parentElStyles,
        primaryString,
        mockFile,
        matchType,
        match,
      );

      expect(result).toBe(mockContentEl);
      expect(renderContentSpy).toHaveBeenCalledWith(mockParentEl, primaryString, null);

      expect(mockParentEl.addClasses).toHaveBeenCalledWith(
        expect.arrayContaining(['mod-complex', ...parentElStyles]),
      );

      expect(renderTagsSpy).toHaveBeenCalledWith(mockContentEl, mockFile);
      expect(renderPathSpy).toHaveBeenCalledWith(
        mockContentEl,
        mockFile,
        true,
        match,
        true,
      );
    });

    it('should render a suggestion with basename match offsets', () => {
      const matchType = MatchType.Basename;

      renderContentSpy.mockReturnValueOnce(mockContentEl);
      renderTagsSpy.mockReturnValueOnce(undefined);
      renderPathSpy.mockReturnValueOnce(null);

      const result = sut.renderAsFileInfoPanel(
        mockParentEl,
        parentElStyles,
        null,
        mockFile,
        matchType,
        match,
      );

      expect(result).toBe(mockContentEl);
      expect(renderContentSpy).toHaveBeenCalledWith(
        mockParentEl,
        mockFile.basename,
        match,
      );

      expect(mockParentEl.addClasses).toHaveBeenCalledWith(
        expect.arrayContaining(['mod-complex', ...parentElStyles]),
      );

      expect(renderTagsSpy).toHaveBeenCalledWith(mockContentEl, mockFile);
      expect(renderPathSpy).toHaveBeenCalledWith(
        mockContentEl,
        mockFile,
        true,
        null,
        false,
      );
    });

    it('should render a suggestion with parent path match offsets', () => {
      const matchType = MatchType.Path;

      renderContentSpy.mockReturnValueOnce(mockContentEl);
      renderTagsSpy.mockReturnValueOnce(undefined);
      renderPathSpy.mockReturnValueOnce(null);

      const result = sut.renderAsFileInfoPanel(
        mockParentEl,
        parentElStyles,
        null,
        mockFile,
        matchType,
        match,
      );

      expect(result).toBe(mockContentEl);
      expect(renderContentSpy).toHaveBeenCalledWith(
        mockParentEl,
        mockFile.basename,
        null,
      );

      expect(mockParentEl.addClasses).toHaveBeenCalledWith(
        expect.arrayContaining(['mod-complex', ...parentElStyles]),
      );

      expect(renderTagsSpy).toHaveBeenCalledWith(mockContentEl, mockFile);
      expect(renderPathSpy).toHaveBeenCalledWith(
        mockContentEl,
        mockFile,
        true,
        match,
        true,
      );
    });
  });

  describe('renderOptionalIndicators', () => {
    const mockSetIcon = jest.mocked(setIcon);

    beforeEach(() => {
      mockSetIcon.mockClear();
    });

    it('should add a flair icon to an existing flair container', () => {
      const mockParentEl = mock<HTMLElement>();
      const mockFlairContainer = mock<HTMLDivElement>();
      const mockFlairEl = mock<HTMLSpanElement>();
      const sugg = makeFileSuggestion();
      sugg.isRecent = true;

      mockFlairContainer.createSpan.mockReturnValueOnce(mockFlairEl);

      const result = sut.renderOptionalIndicators(mockParentEl, sugg, mockFlairContainer);

      expect(result).toBe(mockFlairContainer);
      expect(mockParentEl.addClass).toHaveBeenCalledWith('qsp-recent-file');
      expect(mockSetIcon).toHaveBeenCalledWith(mockFlairEl, 'history');
    });

    it('should create flair container and add flair icon to it', () => {
      const mockParentEl = mock<HTMLElement>();
      const mockFlairContainer = mock<HTMLDivElement>();
      const mockFlairEl = mock<HTMLSpanElement>();
      const sugg = makeFileSuggestion();
      sugg.isOpenInEditor = true;

      mockParentEl.createDiv.mockReturnValueOnce(mockFlairContainer);
      mockFlairContainer.createSpan.mockReturnValueOnce(mockFlairEl);

      const result = sut.renderOptionalIndicators(mockParentEl, sugg, null);

      expect(result).toBe(mockFlairContainer);
      expect(mockParentEl.addClass).toHaveBeenCalledWith('qsp-open-editor');
      expect(mockSetIcon).toHaveBeenCalledWith(mockFlairEl, 'lucide-file-edit');
    });

    it('should not render icons with the showOptionalIndicatorIcons disabled', () => {
      mockSettings.showOptionalIndicatorIcons = false;
      const mockParentEl = mock<HTMLElement>();
      const mockFlairContainer = mock<HTMLDivElement>();
      mockParentEl.createDiv.mockReturnValueOnce(mockFlairContainer);

      const result = sut.renderOptionalIndicators(mockParentEl, null, null);

      expect(result).toBe(mockFlairContainer);
      expect(mockSetIcon).not.toHaveBeenCalled();

      mockSettings.showOptionalIndicatorIcons = true;
    });
  });

  describe('renderIndicator', () => {
    it('should render an SVG icon', () => {
      const mockFlairEl = mock<HTMLDivElement>();
      const mockFlairContainerEl = mock<HTMLDivElement>();
      mockFlairContainerEl.createSpan.mockReturnValueOnce(mockFlairEl);
      const mockSetIcon = jest.mocked(setIcon);

      const classes = [chance.word()];
      const iconName = chance.word();

      const result = sut.renderIndicator(mockFlairContainerEl, classes, iconName);

      expect(result).toBe(mockFlairEl);
      expect(mockFlairEl.addClass).toHaveBeenCalledWith('svg-icon');
      expect(mockSetIcon).toHaveBeenCalledWith(mockFlairEl, iconName);
      expect(mockFlairContainerEl.createSpan).toHaveBeenCalledWith(
        expect.objectContaining({ cls: ['suggestion-flair', ...classes] }),
      );
    });

    it('should render a text icon', () => {
      const mockFlairEl = mock<HTMLDivElement>();
      const mockFlairContainerEl = mock<HTMLDivElement>();
      mockFlairContainerEl.createSpan.mockReturnValueOnce(mockFlairEl);

      const classes = [chance.word()];
      const text = chance.word();

      const result = sut.renderIndicator(mockFlairContainerEl, classes, null, text);

      expect(result).toBe(mockFlairEl);
      expect(mockFlairEl.setText).toHaveBeenCalledWith(text);
      expect(mockFlairContainerEl.createSpan).toHaveBeenCalledWith(
        expect.objectContaining({ cls: ['suggestion-flair', ...classes] }),
      );
    });
  });

  describe('renderFileExtensionIndicator', () => {
    let mockFlairContainerEl: MockProxy<HTMLDivElement>;
    let mockFile: MockProxy<TFile>;

    beforeEach(() => {
      mockFlairContainerEl = mock<HTMLDivElement>();
      mockFile = mock<TFile>({ extension: 'md' });
      mockClear(mockSettings);
      mockSettings.isFileExtensionIndicatorsEnabled = true;
      mockSettings.excludeFileExtensionIndicators = [];
    });

    it('should not render if isFileExtensionIndicatorsEnabled is false', () => {
      mockSettings.isFileExtensionIndicatorsEnabled = false;

      const result = sut.renderFileExtensionIndicator(
        mockFlairContainerEl,
        mockFile,
        mockSettings,
      );

      expect(result).toBeNull();
      expect(mockFlairContainerEl.createDiv).not.toHaveBeenCalled();
    });

    it('should not render if file is null', () => {
      const result = sut.renderFileExtensionIndicator(
        mockFlairContainerEl,
        null,
        mockSettings,
      );

      expect(result).toBeNull();
      expect(mockFlairContainerEl.createDiv).not.toHaveBeenCalled();
    });

    it('should not render if file extension is in excludeFileExtensionIndicators', () => {
      mockSettings.excludeFileExtensionIndicators = ['md', 'txt'];
      mockFile.extension = 'md';

      const result = sut.renderFileExtensionIndicator(
        mockFlairContainerEl,
        mockFile,
        mockSettings,
      );

      expect(result).toBeNull();
      expect(mockFlairContainerEl.createDiv).not.toHaveBeenCalled();
    });

    it('should render if file extension is not in excludeFileExtensionIndicators', () => {
      const expectedFlairEl = mock<HTMLDivElement>();
      mockFlairContainerEl.createDiv.mockReturnValueOnce(expectedFlairEl);
      mockFile.extension = 'txt';
      mockSettings.excludeFileExtensionIndicators = ['md'];

      const result = sut.renderFileExtensionIndicator(
        mockFlairContainerEl,
        mockFile,
        mockSettings,
      );

      expect(result).toBe(expectedFlairEl);
      expect(mockFlairContainerEl.createDiv).toHaveBeenCalledWith(
        expect.objectContaining({
          cls: ['suggestion-flair', 'nav-file-tag', 'qsp-file-ext-indicator'],
          text: 'txt',
        }),
      );
    });
  });

  describe('createFlairContainer', () => {
    it('should create a container with the appropriate css classes', () => {
      const mockDivEl = mock<HTMLDivElement>();
      const mockParentEl = mock<HTMLElement>();
      mockParentEl.createDiv.mockReturnValueOnce(mockDivEl);

      const result = sut.createFlairContainer(mockParentEl);

      expect(result).toBe(mockDivEl);
      expect(mockParentEl.createDiv).toHaveBeenCalledWith(
        expect.objectContaining({ cls: ['suggestion-aux', 'qsp-aux'] }),
      );
    });
  });

  describe('getTFileByPath', () => {
    it('should return a TFile by path', () => {
      const mockFile = new TFile();
      mockVault.getFileByPath.calledWith(mockFile.path).mockReturnValueOnce(mockFile);

      const result = sut.getTFileByPath(mockFile.path);

      expect(result).toBe(mockFile);

      mockReset(mockVault);
    });

    it('returns null if a TFile is not found', () => {
      mockVault.getFileByPath.mockReturnValueOnce(null);

      const result = sut.getTFileByPath('does not exist');

      expect(result).toBe(null);

      mockReset(mockVault);
    });
  });

  describe('applyMatchPriorityPreferences', () => {
    it('should not throw on falsy input', () => {
      const sugg = makeFileSuggestion();

      mockMetadataCache.isUserIgnored.mockReturnValue(false);

      expect(() => {
        sugg.file = null;
        sut.applyMatchPriorityPreferences(sugg);
      }).not.toThrow();

      expect(() => {
        sugg.match = null;
        sut.applyMatchPriorityPreferences(sugg);
      }).not.toThrow();

      expect(() => {
        sut.applyMatchPriorityPreferences(null);
      }).not.toThrow();

      mockMetadataCache.isUserIgnored.mockReset();
    });

    it('should downrank suggestions for file that are excluded by Obsidian exclude files setting', () => {
      const sugg = makeFileSuggestion(null, null, 0);

      mockMetadataCache.isUserIgnored
        .calledWith(sugg.file.path)
        .mockReturnValueOnce(true);

      const result = sut.applyMatchPriorityPreferences(sugg);

      // by default scores are downranked by -10
      expect(result.match.score).toBe(-10);
      expect(result.downranked).toBe(true);
      expect(mockMetadataCache.isUserIgnored).toHaveBeenCalledWith(sugg.file.path);

      mockMetadataCache.isUserIgnored.mockReset();
    });

    it('should not change score if setting is not a valid number', () => {
      const mockMatchPriorityAdjustments = mockSettings.matchPriorityAdjustments;
      const sugg = makeFileSuggestion(null, null, 0);
      sugg.isBookmarked = true;

      mockMatchPriorityAdjustments.adjustments = {
        isBookmarked: {
          // @ts-expect-error -- intentionally an invalid (non-number) value to
          // exercise the "setting is not a valid number" branch below.
          value: '0NAN',
          label: '',
        },
      };

      const result = sut.applyMatchPriorityPreferences(sugg);

      expect(result.match.score).toBe(0);

      mockReset(mockSettings);
    });

    it('should not change score if setting is not set', () => {
      const mockMatchPriorityAdjustments = mockSettings.matchPriorityAdjustments;
      const sugg = makeFileSuggestion(null, null, 0);

      mockMatchPriorityAdjustments.adjustments = null;
      mockMatchPriorityAdjustments.fileExtAdjustments = null;

      const result = sut.applyMatchPriorityPreferences(sugg);

      expect(result.match.score).toBe(0);

      mockReset(mockSettings);
    });

    test.each([
      {
        score: 1000,
        factor: 0.5,
        expected: 2000,
        title: 'a positive factor should increase a positive score',
      },
      {
        score: -1000,
        factor: 0.5,
        expected: -500,
        title: 'a positive factor should increase a negative score',
      },
      {
        score: 1000,
        factor: -0.5,
        expected: 500,
        title: 'a negative factor should decrease a positive score',
      },
      {
        score: -1000,
        factor: -0.5,
        expected: -2000,
        title: 'a negative factor should decrease a negative score',
      },
    ])('$title', ({ score, factor, expected }) => {
      const mockMatchPriorityAdjustments = mockSettings.matchPriorityAdjustments;
      const sugg = makeFileSuggestion(null, null, score);
      sugg.isOpenInEditor = true;

      mockMatchPriorityAdjustments.adjustments = {
        isOpenInEditor: { value: factor, label: '' },
      };

      const result = sut.applyMatchPriorityPreferences(sugg);

      expect(result.match.score).toBe(expected);

      mockReset(mockSettings);
    });

    it('should update score for suggestions that is open in an editor', () => {
      const mockMatchPriorityAdjustments = mockSettings.matchPriorityAdjustments;
      const sugg = makeFileSuggestion(null, null, -0.15);
      sugg.isOpenInEditor = true;

      mockMatchPriorityAdjustments.adjustments = {
        isOpenInEditor: { value: 0.5, label: '' },
      };

      const result = sut.applyMatchPriorityPreferences(sugg);

      expect(result.match.score).toBe(-0.075);

      mockReset(mockSettings);
    });

    it('should update score for bookmarked suggestions', () => {
      const mockMatchPriorityAdjustments = mockSettings.matchPriorityAdjustments;
      const sugg = makeFileSuggestion(null, null, -0.15);
      sugg.isBookmarked = true;

      mockMatchPriorityAdjustments.adjustments = {
        isBookmarked: { value: 0.5, label: '' },
      };

      const result = sut.applyMatchPriorityPreferences(sugg);

      expect(result.match.score).toBe(-0.075);

      mockReset(mockSettings);
    });

    it('should update score for recently open suggestions', () => {
      const mockMatchPriorityAdjustments = mockSettings.matchPriorityAdjustments;
      const sugg = makeFileSuggestion(null, null, -0.15);
      sugg.isRecent = true;

      mockMatchPriorityAdjustments.adjustments = {
        isRecent: { value: 0.5, label: '' },
      };

      const result = sut.applyMatchPriorityPreferences(sugg);

      expect(result.match.score).toBe(-0.075);

      mockReset(mockSettings);
    });

    it('should update score for heading suggestions', () => {
      const mockMatchPriorityAdjustments = mockSettings.matchPriorityAdjustments;
      const sugg = makeHeadingSuggestion(
        mock<HeadingCache>({ level: 2 }),
        null,
        null,
        -0.15,
      );

      mockMatchPriorityAdjustments.adjustments = {
        h2: { value: 0.5, label: '' },
      };

      const result = sut.applyMatchPriorityPreferences(sugg);

      expect(result.match.score).toBe(-0.075);

      mockReset(mockSettings);
    });

    it('should update score for canvas files', () => {
      const mockMatchPriorityAdjustments = mockSettings.matchPriorityAdjustments;

      const file = new TFile();
      file.extension = 'canvas';

      const sugg = makeFileSuggestion(file, null, -0.15);
      sugg.isRecent = true;

      mockMatchPriorityAdjustments.fileExtAdjustments = {
        canvas: { value: 0.5, label: '' },
      };

      const result = sut.applyMatchPriorityPreferences(sugg);

      expect(result.match.score).toBe(-0.075);

      mockReset(mockSettings);
    });
  });

  describe('createMatchPriorityFactorResolver', () => {
    const adjustments: Record<string, MatchPriorityData> = {
      isBookmarked: { value: 0.5, label: '' },
    };

    it('should resolve factors from the default adjustments collection', () => {
      const getFactor = Handler.createMatchPriorityFactorResolver(adjustments);

      expect(getFactor('isBookmarked')).toBe(0.5);
    });

    it('should resolve factors from an explicitly supplied collection', () => {
      const fileExtAdjustments: Record<string, MatchPriorityData> = {
        canvas: { value: 0.25, label: '' },
      };
      const getFactor = Handler.createMatchPriorityFactorResolver(adjustments);

      expect(getFactor('canvas', fileExtAdjustments)).toBe(0.25);
    });

    it('should return 0 when the key is missing from the collection', () => {
      const getFactor = Handler.createMatchPriorityFactorResolver(adjustments);

      expect(getFactor('doesNotExist')).toBe(0);
    });

    it('should return 0 when the value is not a valid number', () => {
      const getFactor = Handler.createMatchPriorityFactorResolver({
        // @ts-expect-error -- intentionally an invalid (non-number) value to
        // exercise the fallback path
        isRecent: { value: '0NAN', label: '' },
      });

      expect(getFactor('isRecent')).toBe(0);
    });
  });

  describe('getPerSuggestionFactor', () => {
    it('should include the heading-level factor and type factor for heading suggestions', () => {
      const sugg = makeHeadingSuggestion(mock<HeadingCache>({ level: 2 }), new TFile());
      const getFactor = Handler.createMatchPriorityFactorResolver({
        h2: { value: 0.3, label: '' },
        [sugg.type.toString()]: { value: 0.1, label: '' },
      });

      const factor = Handler.getPerSuggestionFactor(sugg, getFactor);

      expect(factor).toBeCloseTo(0.4);
    });

    it('should include only the type factor for non-heading suggestions', () => {
      const sugg = makeFileSuggestion();
      const getFactor = Handler.createMatchPriorityFactorResolver({
        h2: { value: 0.3, label: '' },
        [sugg.type.toString()]: { value: 0.2, label: '' },
      });

      const factor = Handler.getPerSuggestionFactor(sugg, getFactor);

      expect(factor).toBeCloseTo(0.2);
    });

    it.each([
      { isAcronymMatch: true, expected: 0.5 },
      { isAcronymMatch: undefined, expected: 0 },
    ])(
      'should return $expected when isAcronymMatch is $isAcronymMatch',
      ({ isAcronymMatch, expected }) => {
        const sugg = makeCommandSuggestion();
        sugg.match = { ...makeFuzzyMatch(), isAcronymMatch };
        const getFactor = Handler.createMatchPriorityFactorResolver({
          isAcronymMatch: { value: 0.5, label: '' },
        });

        const factor = Handler.getPerSuggestionFactor(sugg, getFactor);

        expect(factor).toBe(expected);
      },
    );
  });

  describe('shouldDetectAcronymMatches', () => {
    it.each([
      { isEnabled: true, value: 0.5, expected: true },
      { isEnabled: true, value: -0.5, expected: true },
      { isEnabled: true, value: 0, expected: false },
      { isEnabled: false, value: 0.5, expected: false },
    ])(
      'should return $expected when isEnabled is $isEnabled and the adjustment is $value',
      ({ isEnabled, value, expected }) => {
        const settings = new SwitcherPlusSettings(null);
        settings.matchPriorityAdjustments.isEnabled = isEnabled;
        settings.matchPriorityAdjustments.adjustments.isAcronymMatch = {
          value,
          label: '',
        };
        const handler = new SUT(mockApp, settings);

        expect(handler.shouldDetectAcronymMatches()).toBe(expected);
      },
    );

    it('should return false when adjustments is null', () => {
      const settings = new SwitcherPlusSettings(null);
      settings.matchPriorityAdjustments.isEnabled = true;
      settings.matchPriorityAdjustments.adjustments = null;
      const handler = new SUT(mockApp, settings);

      expect(handler.shouldDetectAcronymMatches()).toBe(false);
    });
  });

  describe('calculateAdjustedScore', () => {
    test.each([
      { score: 1000, factor: 0.5, expected: 2000 },
      { score: -1000, factor: 0.5, expected: -500 },
      { score: 1000, factor: -0.5, expected: 500 },
      { score: -1000, factor: -0.5, expected: -2000 },
    ])(
      'score $score with factor $factor should produce $expected',
      ({ score, factor, expected }) => {
        expect(Handler.calculateAdjustedScore(score, factor)).toBe(expected);
      },
    );

    it.each([1, 1.2, 3])(
      'should keep a better match ahead of a worse one when both have a factor of %d',
      (factor) => {
        const better = Handler.calculateAdjustedScore(-0.1, factor);
        const worse = Handler.calculateAdjustedScore(-1, factor);

        expect(better).toBeGreaterThan(worse);
      },
    );

    it('should have the same relative effect when added to another factor', () => {
      const alone = Handler.calculateAdjustedScore(-1, 0.7) / -1;
      const stacked =
        Handler.calculateAdjustedScore(-1, 0.5 + 0.7) /
        Handler.calculateAdjustedScore(-1, 0.5);

      expect(stacked).toBeCloseTo(alone);
    });

    it('should undo a factor when the opposite factor is applied', () => {
      const boosted = Handler.calculateAdjustedScore(-1, 0.7);

      expect(Handler.calculateAdjustedScore(boosted, -0.7)).toBeCloseTo(-1);
    });
  });

  describe('updateWorkspaceEnvListStatus', () => {
    it('should not throw on falsy input', () => {
      const sugg: EditorSuggestion = null;
      const list: WorkspaceEnvList = null;
      expect(() => Handler.updateWorkspaceEnvListStatus(list, sugg)).not.toThrow();
    });

    it('should update WorkspaceListStatus', () => {
      const file = new TFile();
      const sugg = makeEditorSuggestion(null, file);
      const mockEnvList = mock<WorkspaceEnvList>();
      mockEnvList.openWorkspaceFiles = new Set<TFile>([file]);
      mockEnvList.mostRecentFiles = new Set<TFile>([file]);
      mockEnvList.fileBookmarks = new Map<TFile, BookmarksItemInfo[]>([[file, []]]);
      mockEnvList.attachmentFileExtensions = new Set<string>([file.extension]);

      Handler.updateWorkspaceEnvListStatus(mockEnvList, sugg);

      expect(sugg).toEqual(
        expect.objectContaining({
          isOpenInEditor: true,
          isRecent: true,
          isBookmarked: true,
          isAttachment: true,
        }),
      );
    });
  });

  describe('renderFileCreationSuggestion', () => {
    it('should render the create-file suggestion using core suggestion-action styling', () => {
      const filename = chance.word();
      const mockParentEl = mock<HTMLElement>();
      const mockContentEl = mock<HTMLDivElement>();
      const mockAuxEl = mock<HTMLDivElement>();

      const renderContentSpy = jest
        .spyOn(sut, 'renderContent')
        .mockReturnValueOnce(mockContentEl);
      mockParentEl.createDiv.mockReturnValueOnce(mockAuxEl);

      const result = sut.renderFileCreationSuggestion(mockParentEl, filename);

      expect(renderContentSpy).toHaveBeenCalledWith(mockParentEl, filename, null);
      expect(mockParentEl.createDiv).toHaveBeenCalledWith({ cls: 'suggestion-aux' });
      expect(mockAuxEl.createSpan).toHaveBeenCalledWith({
        cls: 'suggestion-action',
        text: 'Enter to create',
      });
      expect(result).toBe(mockContentEl);

      renderContentSpy.mockRestore();
    });
  });

  describe('createFile', () => {
    const viewState = { active: true };

    it('should call .openLinkText to create a new file', () => {
      const filename = chance.word();
      const mockEvt = mock<MouseEvent>();

      mockWorkspace.openLinkText.mockReturnValueOnce(Promise.resolve());

      sut.createFile(filename, mockEvt);

      expect(mockWorkspace.openLinkText).toHaveBeenCalledWith(
        filename,
        '',
        false,
        viewState,
      );

      mockWorkspace.openLinkText.mockReset();
    });

    it('should use the active view file path when available to create a new file', () => {
      const filename = chance.word();
      const mockEvt = mock<MouseEvent>();
      const file = new TFile();
      mockWorkspace.getActiveViewOfType.mockReturnValueOnce(mock<FileView>({ file }));

      mockWorkspace.openLinkText.mockReturnValueOnce(Promise.resolve());

      sut.createFile(filename, mockEvt);

      expect(mockWorkspace.openLinkText).toHaveBeenCalledWith(
        filename,
        file.path,
        false,
        viewState,
      );

      mockWorkspace.getActiveViewOfType.mockReset();
      mockWorkspace.openLinkText.mockReset();
    });

    // Link resolution from an external source path only considers files next to it on disk
    it('should use an empty source path when the active view file is outside the vault', () => {
      const filename = chance.word();
      const mockEvt = mock<MouseEvent>();
      const file = new TFile();
      file.path = 'file:/abs/dir/note.md';
      mockWorkspace.getActiveViewOfType.mockReturnValueOnce(mock<FileView>({ file }));

      mockWorkspace.openLinkText.mockReturnValueOnce(Promise.resolve());

      sut.createFile(filename, mockEvt);

      expect(mockWorkspace.openLinkText).toHaveBeenCalledWith(
        filename,
        '',
        false,
        viewState,
      );

      mockWorkspace.getActiveViewOfType.mockReset();
      mockWorkspace.openLinkText.mockReset();
    });

    it('should route createFile failures through notifyError', async () => {
      const filename = chance.word();
      const errorMsg = 'createFile Unit test error';
      const rejectedPromise = Promise.reject(new Error(errorMsg));
      const notifyErrorSpy = jest.spyOn(Utils, 'notifyError').mockReturnValueOnce();

      mockWorkspace.openLinkText.mockReturnValueOnce(rejectedPromise);

      sut.createFile(filename, null);

      await expect(rejectedPromise).rejects.toBeTruthy();
      expect(notifyErrorSpy).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({ message: errorMsg }),
      );
      expect(mockWorkspace.openLinkText).toHaveBeenCalledWith(
        filename,
        '',
        false,
        viewState,
      );

      mockWorkspace.openLinkText.mockReset();
      notifyErrorSpy.mockRestore();
    });
  });

  describe('activateFacet', () => {
    test('with shouldResetActiveFacets disabled, it should save changes and toggle facet', () => {
      const mockFacet = mock<Facet>({ isActive: false });
      mockSettings.quickFilters = mock<FacetSettingsData>({
        shouldResetActiveFacets: false,
      });

      sut.activateFacet([mockFacet]);

      expect(mockFacet.isActive).toBe(true);
      expect(mockSettings.save).toHaveBeenCalledWith();
    });

    test('with isReset, it should deactivate all facets when some are active', () => {
      const mockFacets = [
        mock<Facet>({ isActive: true }),
        mock<Facet>({ isActive: false }),
      ];
      mockSettings.quickFilters = mock<FacetSettingsData>({
        shouldResetActiveFacets: false,
      });

      sut.activateFacet(mockFacets, { isReset: true });

      expect(mockFacets[0].isActive).toBe(false);
      expect(mockFacets[1].isActive).toBe(false);
    });

    test('with isReset, it should activate all facets when none are active', () => {
      const mockFacets = [
        mock<Facet>({ isActive: false }),
        mock<Facet>({ isActive: false }),
      ];
      mockSettings.quickFilters = mock<FacetSettingsData>({
        shouldResetActiveFacets: false,
      });

      sut.activateFacet(mockFacets, { isReset: true });

      expect(mockFacets[0].isActive).toBe(true);
      expect(mockFacets[1].isActive).toBe(true);
    });

    test('with shouldResetActiveFacets enabled, it should not save changes', () => {
      const mockFacet = mock<Facet>({ isActive: false });
      mockSettings.quickFilters = mock<FacetSettingsData>({
        shouldResetActiveFacets: true,
      });
      mockSettings.save.mockClear();

      sut.activateFacet([mockFacet]);

      expect(mockFacet.isActive).toBe(true);
      expect(mockSettings.save).not.toHaveBeenCalled();
    });
  });

  describe('isExternalFileTypeAllowed', () => {
    let mockViewRegistry: MockProxy<ViewRegistry>;
    const ext = 'canvas';
    const file = new TFile();

    // builtInSystemOptions is a getter with no setter, so each case builds its own
    // settings mock instead of mutating the shared one.
    const makeSut = (
      showAttachments: boolean,
      showAllFileTypes: boolean,
      fileExtAllowList: string[] = [],
    ): SUT => {
      const settings = mock<SwitcherPlusSettings>({
        fileExtAllowList,
        builtInSystemOptions: {
          showAttachments,
          showAllFileTypes,
          showExistingOnly: false,
        },
      });

      return new SUT(mockApp, settings);
    };

    beforeAll(() => {
      file.extension = ext;
      mockViewRegistry = mock<ViewRegistry>();
      mockApp.viewRegistry = mockViewRegistry;
    });

    beforeEach(() => {
      mockReset(mockViewRegistry);
    });

    it('should gate a registered extension on showAttachments', () => {
      mockViewRegistry.isExtensionRegistered.mockReturnValue(true);
      const handler = makeSut(true, false);

      const result = handler['isExternalFileTypeAllowed'](file);

      expect(result).toBe(true);
      expect(mockViewRegistry.isExtensionRegistered).toHaveBeenCalledWith(ext);
    });

    it('should gate an unregistered extension on showAllFileTypes', () => {
      mockViewRegistry.isExtensionRegistered.mockReturnValue(false);
      const handler = makeSut(true, false);

      const result = handler['isExternalFileTypeAllowed'](file);

      expect(result).toBe(false);
    });

    it('should allow an otherwise gated extension listed in fileExtAllowList', () => {
      mockViewRegistry.isExtensionRegistered.mockReturnValue(false);
      const handler = makeSut(false, false, [ext]);

      const result = handler['isExternalFileTypeAllowed'](file);

      expect(result).toBe(true);
    });

    it('should reject an otherwise gated extension missing from fileExtAllowList', () => {
      mockViewRegistry.isExtensionRegistered.mockReturnValue(false);
      const handler = makeSut(false, false, ['pdf']);

      const result = handler['isExternalFileTypeAllowed'](file);

      expect(result).toBe(false);
    });
  });
});
