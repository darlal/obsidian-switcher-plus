import { mock, mockClear, mockFn, MockProxy, mockReset } from 'jest-mock-extended';
import { SwitcherPlusSettings } from 'src/settings';
import {
  AnySuggestion,
  Mode,
  SwitcherPlus,
  SymbolType,
  KeymapConfig,
  RelationType,
  Facet,
  FacetSettingsData,
  BookmarksItemInfo,
} from 'src/types';
import { Chance } from 'chance';
import {
  SwitcherPlusKeymap,
  ModeHandler,
  InputInfo,
  HandlerRegistry,
} from 'src/switcherPlus';
import {
  EditorHandler,
  HeadingsHandler,
  SymbolHandler,
  WorkspaceHandler,
  CommandHandler,
  RelatedItemsHandler,
  StandardExHandler,
  Handler,
  BookmarksHandler,
  BOOKMARKS_PLUGIN_ID,
  WORKSPACE_PLUGIN_ID,
  VaultHandler,
  COMMAND_PALETTE_PLUGIN_ID,
} from 'src/Handlers';
import {
  App,
  Chooser,
  debounce,
  View,
  InternalPlugins,
  Workspace,
  Debouncer,
  TFile,
  Vault,
  BookmarksPluginItem,
  BookmarksPluginSearchItem,
  ViewRegistry,
  Platform,
} from 'obsidian';
import * as Utils from 'src/utils/utils';
import {
  editorTrigger,
  symbolTrigger,
  workspaceTrigger,
  headingsTrigger,
  makeHeading,
  getHeadings,
  commandTrigger,
  relatedItemsTrigger,
  makeFileSuggestion,
  makeEditorSuggestion,
  makeCommandSuggestion,
  makeRelatedItemsSuggestion,
  makeHeadingSuggestion,
  makeWorkspaceSuggestion,
  makeSymbolSuggestion,
  makeLeaf,
  makeAliasSuggestion,
  bookmarksTrigger,
  makeBookmarkedFileSuggestion,
  symbolActiveTrigger,
  relatedItemsActiveTrigger,
  escapeCmdCharTrigger,
  vaultTrigger,
  makeVaultSuggestion,
  makeLeafDeferred,
} from '@fixtures';

const chance = new Chance();

// dataset used for various test scenarios
const modeHandlingData = [
  {
    title: 'EDITOR MODE',
    mode: Mode.EditorList,
    handlerPrototype: EditorHandler.prototype,
    trigger: editorTrigger,
    suggestions: [makeEditorSuggestion(makeLeaf())],
  },
  {
    title: 'BOOKMARKED MODE',
    mode: Mode.BookmarksList,
    handlerPrototype: BookmarksHandler.prototype,
    trigger: bookmarksTrigger,
    suggestions: [makeBookmarkedFileSuggestion()],
  },
  {
    title: 'WORKSPACE MODE',
    mode: Mode.WorkspaceList,
    handlerPrototype: WorkspaceHandler.prototype,
    trigger: workspaceTrigger,
    suggestions: [makeWorkspaceSuggestion('foo')],
  },
  {
    title: 'HEADING MODE',
    mode: Mode.HeadingsList,
    handlerPrototype: HeadingsHandler.prototype,
    trigger: headingsTrigger,
    suggestions: [makeHeadingSuggestion(makeHeading('foo', 1))],
  },
  {
    title: 'COMMAND MODE',
    mode: Mode.CommandList,
    handlerPrototype: CommandHandler.prototype,
    trigger: commandTrigger,
    suggestions: [makeCommandSuggestion()],
  },
  {
    title: 'VAULT MODE',
    mode: Mode.VaultList,
    handlerPrototype: VaultHandler.prototype,
    trigger: vaultTrigger,
    suggestions: [makeVaultSuggestion()],
  },
  {
    title: 'SYMBOL MODE',
    mode: Mode.SymbolList,
    handlerPrototype: SymbolHandler.prototype,
    trigger: symbolTrigger,
    isSourcedCmd: true, // requires source file
    suggestions: Promise.resolve([
      makeSymbolSuggestion(getHeadings()[0], SymbolType.Heading),
    ]),
  },
  {
    title: 'RELATEDITEMS MODE',
    mode: Mode.RelatedItemsList,
    handlerPrototype: RelatedItemsHandler.prototype,
    trigger: relatedItemsTrigger,
    isSourcedCmd: true, // requires source file
    suggestions: [makeRelatedItemsSuggestion()],
  },
];

describe('modeHandler', () => {
  const excludedViewType = 'excludedViewType';
  let mockApp: MockProxy<App>;
  let mockSettings: MockProxy<SwitcherPlusSettings>;
  let mockWorkspace: MockProxy<Workspace>;
  let mockVault: MockProxy<Vault>;

  const mockDebouncedGetSuggestions =
    mockFn<Debouncer<[InputInfo, Chooser<AnySuggestion>], void>>();
  mockDebouncedGetSuggestions.cancel = mockFn();

  const mockDebounce = jest.mocked(debounce);
  mockDebounce.mockReturnValue(mockDebouncedGetSuggestions);

  const mockPlatform = jest.mocked<typeof Platform>(Platform);

  beforeAll(() => {
    const mockInternalPlugins = mock<InternalPlugins>();
    mockInternalPlugins.getEnabledPluginById
      .calledWith(WORKSPACE_PLUGIN_ID)
      .mockReturnValue({
        id: WORKSPACE_PLUGIN_ID,
      });

    mockInternalPlugins.getEnabledPluginById
      .calledWith(BOOKMARKS_PLUGIN_ID)
      .mockReturnValue({
        id: BOOKMARKS_PLUGIN_ID,
      });

    mockInternalPlugins.getEnabledPluginById
      .calledWith(COMMAND_PALETTE_PLUGIN_ID)
      .mockReturnValue({
        id: COMMAND_PALETTE_PLUGIN_ID,
      });

    mockVault = mock<Vault>();
    mockWorkspace = mock<Workspace>();
    mockWorkspace.iterateAllLeaves.mockImplementation(() => {});

    mockApp = mock<App>({
      internalPlugins: mockInternalPlugins,
      workspace: mockWorkspace,
      vault: mockVault,
      viewRegistry: mock<ViewRegistry>({
        typeByExtension: {},
      }),
    });

    mockSettings = mock<SwitcherPlusSettings>({
      editorListCommand: editorTrigger,
      symbolListCommand: symbolTrigger,
      symbolListActiveEditorCommand: symbolActiveTrigger,
      workspaceListCommand: workspaceTrigger,
      headingsListCommand: headingsTrigger,
      bookmarksListCommand: bookmarksTrigger,
      commandListCommand: commandTrigger,
      vaultListCommand: vaultTrigger,
      relatedItemsListCommand: relatedItemsTrigger,
      relatedItemsListActiveEditorCommand: relatedItemsActiveTrigger,
      escapeCmdChar: escapeCmdCharTrigger,
      excludeViewTypes: [excludedViewType],
      referenceViews: [],
      overrideStandardModeBehaviors: false,
      preserveCommandPaletteLastInput: false,
      preserveQuickSwitcherLastInput: false,
      fileExtAllowList: [],
      maxRecentFileSuggestionsOnInit: 2,
    });
  });

  beforeEach(() => {
    HandlerRegistry.reset();
  });

  afterAll(() => {
    mockDebounce.mockReset();
  });

  describe('retrieving input text for fulltext search', () => {
    const mockKeymap = mock<SwitcherPlusKeymap>();
    const mockChooser = mock<Chooser<AnySuggestion>>();
    let sut: ModeHandler;

    beforeAll(() => {
      HandlerRegistry.reset();
      sut = new ModeHandler(mockApp, mockSettings, mockKeymap);
    });

    test('In sourced modes, it should return the filter text along with the associated sourced file', () => {
      const filterText = chance.word();
      const input = `${symbolTrigger}${filterText}`;
      const mockFile = new TFile();

      const getActiveSuggestionSpy = jest
        .spyOn(ModeHandler, 'getActiveSuggestion')
        .mockReturnValueOnce(makeFileSuggestion(mockFile));

      // Not necessary for this test
      const getSuggestionSpy = jest.spyOn(sut, 'getSuggestions').mockReturnValueOnce();

      sut.updateSuggestions(input, mockChooser, null);

      expect(sut.inputTextForFulltextSearch()).toMatchObject({
        mode: Mode.SymbolList,
        parsedInput: filterText,
        file: mockFile,
      });

      getActiveSuggestionSpy.mockRestore();
      getSuggestionSpy.mockRestore();
    });
  });

  describe('retrieving input text for Standard mode', () => {
    let sut: ModeHandler;

    beforeAll(() => {
      HandlerRegistry.reset();
      sut = new ModeHandler(mockApp, mockSettings, mock<SwitcherPlusKeymap>());
    });

    it('should return the cleanInput when in standard mode', () => {
      const expected = 'search text';
      const inputInfo = new InputInfo('input text', Mode.Standard);
      inputInfo.cleanInput = expected;
      const spy = jest.spyOn(sut, 'inputInfo', 'get').mockReturnValue(inputInfo);

      const result = sut.inputTextForStandardMode('input text');

      expect(result).toBe(expected);

      spy.mockRestore();
    });
  });

  describe('opening and closing the modal', () => {
    const mockKeymap = mock<SwitcherPlusKeymap>();
    let sut: ModeHandler;

    beforeAll(() => {
      sut = new ModeHandler(mockApp, mockSettings, mockKeymap);
    });

    test('onOpen() should open the keymap', () => {
      mockKeymap.isOpen = false;

      sut.onOpen();

      expect(mockKeymap.isOpen).toBe(true);
    });

    test('with shouldResetActiveFacets enabled, .onOpen() should set all facets to inactive', () => {
      mockSettings.quickFilters = mock<FacetSettingsData>({
        shouldResetActiveFacets: true,
        facetList: {
          test1: mock<Facet>({ isActive: true }),
          test2: mock<Facet>({ isActive: true }),
        },
      });

      sut.onOpen();

      const { facetList } = mockSettings.quickFilters;
      expect(facetList['test1'].isActive).toBeFalsy();
      expect(facetList['test2'].isActive).toBeFalsy();
    });

    test('onClose() should close the keymap', () => {
      mockKeymap.isOpen = true;

      sut.onClose();

      expect(mockKeymap.isOpen).toBe(false);
    });
  });

  describe('isShowingMode', () => {
    let sut: ModeHandler;
    let inputInfoSpy: jest.SpyInstance;

    beforeAll(() => {
      sut = new ModeHandler(mockApp, mockSettings, mock<SwitcherPlusKeymap>());
    });

    afterEach(() => {
      inputInfoSpy?.mockRestore();
      inputInfoSpy = undefined;
    });

    it('should return false when the shown mode differs from the requested mode', () => {
      const inputInfo = new InputInfo('', Mode.EditorList);
      inputInfoSpy = jest.spyOn(sut, 'inputInfo', 'get').mockReturnValue(inputInfo);

      const result = sut.isShowingMode({ mode: Mode.HeadingsList });

      expect(result).toBe(false);
    });

    it('should return true for a non-sourced mode when modes match even if the source flags differ', () => {
      const inputInfo = new InputInfo('', Mode.EditorList, {
        useActiveEditorAsSource: true,
      });
      inputInfoSpy = jest.spyOn(sut, 'inputInfo', 'get').mockReturnValue(inputInfo);

      const result = sut.isShowingMode({
        mode: Mode.EditorList,
        useActiveEditorAsSource: false,
      });

      expect(result).toBe(true);
    });

    it.each([Mode.SymbolList, Mode.RelatedItemsList])(
      'should return true for sourced mode %s when modes match and undefined/false source flags agree',
      (mode) => {
        const inputInfo = new InputInfo('', mode, { useActiveEditorAsSource: undefined });
        inputInfoSpy = jest.spyOn(sut, 'inputInfo', 'get').mockReturnValue(inputInfo);

        const result = sut.isShowingMode({ mode, useActiveEditorAsSource: false });

        expect(result).toBe(true);
      },
    );

    it.each([Mode.SymbolList, Mode.RelatedItemsList])(
      'should return false for sourced mode %s when modes match but the source flags differ',
      (mode) => {
        const inputInfo = new InputInfo('', mode, { useActiveEditorAsSource: true });
        inputInfoSpy = jest.spyOn(sut, 'inputInfo', 'get').mockReturnValue(inputInfo);

        const result = sut.isShowingMode({ mode });

        expect(result).toBe(false);
      },
    );

    it('should return true for Standard mode right after construction', () => {
      HandlerRegistry.reset();
      const freshSut = new ModeHandler(mockApp, mockSettings, mock<SwitcherPlusKeymap>());

      const result = freshSut.isShowingMode({ mode: Mode.Standard });

      expect(result).toBe(true);
    });
  });

  describe('Restoring previous session input', () => {
    const mockKeymap = mock<SwitcherPlusKeymap>();
    const mockChooser = mock<Chooser<AnySuggestion>>();
    const mockInputEl = mock<HTMLInputElement>();
    let mockHistory: Record<Mode, InputInfo>;
    let sut: ModeHandler;
    let getSuggestionsSpy: jest.SpyInstance;
    let historySpy: jest.SpyInstance;

    beforeEach(() => {
      sut = new ModeHandler(mockApp, mockSettings, mockKeymap);
      mockHistory = {} as Record<Mode, InputInfo>;
      historySpy = jest
        .spyOn(sut, 'previousInputHistory', 'get')
        .mockReturnValue(mockHistory);

      mockClear(mockInputEl);
      HandlerRegistry.reset();

      // Prevent getSuggestions from running its complex logic
      getSuggestionsSpy = jest
        .spyOn(ModeHandler.prototype, 'getSuggestions')
        .mockReturnValue();
    });

    afterEach(() => {
      getSuggestionsSpy.mockRestore();
      historySpy.mockRestore();
    });

    it('should do nothing if a session has not been started in a specific mode', () => {
      mockInputEl.value = '';
      sut.setInitialInputForSession(mockInputEl);
      expect(mockInputEl.value).toBe('');
    });

    it('should insert the command string for the mode if no previous input is preserved', () => {
      mockSettings.preserveQuickSwitcherLastInput = false;
      sut.setSessionOpenMode(mockChooser, { mode: Mode.EditorList });

      sut.setInitialInputForSession(mockInputEl);

      expect(mockInputEl.value).toBe(editorTrigger);
    });

    it('should do nothing for standard mode if no previous input is preserved', () => {
      mockInputEl.value = '';
      mockSettings.preserveQuickSwitcherLastInput = false;
      sut.setSessionOpenMode(mockChooser, { mode: Mode.Standard });

      sut.setInitialInputForSession(mockInputEl);

      expect(mockInputEl.value).toBe('');
    });

    describe('when preserving input is enabled', () => {
      it('should restore previous input for CommandList mode', () => {
        mockSettings.preserveCommandPaletteLastInput = true;
        const previousInput = `${commandTrigger} some command`;
        // Extract the parsedInput (the part after the command trigger)
        const parsedInput = previousInput.substring(commandTrigger.length);

        // Simulate a previous session
        sut.updateSuggestions(previousInput, mockChooser, null);

        // Start a new session
        sut.setSessionOpenMode(mockChooser, { mode: Mode.CommandList });
        sut.setInitialInputForSession(mockInputEl);

        // Verify the input is reconstructed from commandString + parsedInput
        const expectedInput = commandTrigger + parsedInput;
        expect(mockInputEl.value).toBe(expectedInput);
        expect(mockInputEl.setSelectionRange).toHaveBeenCalledWith(
          commandTrigger.length,
          expectedInput.length,
        );

        mockSettings.preserveCommandPaletteLastInput = false;
      });

      it('should restore previous input for other modes (e.g., EditorList)', () => {
        mockSettings.preserveQuickSwitcherLastInput = true;
        const previousInput = `${editorTrigger} some file`;
        // Extract the parsedInput (the part after the editor trigger)
        const parsedInput = previousInput.substring(editorTrigger.length);

        // Simulate a previous session
        sut.updateSuggestions(previousInput, mockChooser, null);

        // Start a new session
        sut.setSessionOpenMode(mockChooser, { mode: Mode.EditorList });
        sut.setInitialInputForSession(mockInputEl);

        // Verify the input is reconstructed from commandString + parsedInput
        const expectedInput = editorTrigger + parsedInput;
        expect(mockInputEl.value).toBe(expectedInput);
        expect(mockInputEl.setSelectionRange).toHaveBeenCalledWith(
          editorTrigger.length,
          expectedInput.length,
        );

        mockSettings.preserveQuickSwitcherLastInput = false;
      });

      it('should restore previous input for Standard mode using inputText', () => {
        mockSettings.preserveQuickSwitcherLastInput = true;
        const previousInput = 'some search text';

        // Simulate a previous session in Standard mode
        sut.updateSuggestions(previousInput, mockChooser, null);

        // Start a new session in Standard mode
        sut.setSessionOpenMode(mockChooser, { mode: Mode.Standard });
        sut.setInitialInputForSession(mockInputEl);

        // Verify the input is restored as the raw inputText (no command prefix for Standard)
        expect(mockInputEl.value).toBe(previousInput);
        expect(mockInputEl.setSelectionRange).toHaveBeenCalledWith(
          0,
          previousInput.length,
        );

        mockSettings.preserveQuickSwitcherLastInput = false;
      });

      it('should restore escaped command chars in Standard mode using inputText, not cleanInput', () => {
        mockSettings.preserveQuickSwitcherLastInput = true;
        const previousInput = `${escapeCmdCharTrigger}${symbolTrigger}bar`;

        // Simulate a previous session where user escaped a command char (e.g., !@bar)
        sut.updateSuggestions(previousInput, mockChooser, null);

        // Start a new session in Standard mode
        sut.setSessionOpenMode(mockChooser, { mode: Mode.Standard });
        sut.setInitialInputForSession(mockInputEl);

        // Verify the input is restored as inputText (with escape char preserved),
        // NOT cleanInput (which would strip the escape and trigger Symbol mode on re-parse)
        expect(mockInputEl.value).toBe(previousInput);
        expect(mockInputEl.setSelectionRange).toHaveBeenCalledWith(
          0,
          previousInput.length,
        );

        mockSettings.preserveQuickSwitcherLastInput = false;
      });

      it('should not restore input from a different mode', () => {
        mockSettings.preserveQuickSwitcherLastInput = true;
        const previousInput = `${editorTrigger} some file`;

        // Simulate a previous session in EditorList mode
        sut.updateSuggestions(previousInput, mockChooser, null);

        // Start a new session in a different mode (e.g. HeadingsList)
        sut.setSessionOpenMode(mockChooser, { mode: Mode.HeadingsList });
        sut.setInitialInputForSession(mockInputEl);

        // It should just insert the trigger for HeadingsList, not the input from EditorList
        expect(mockInputEl.value).toBe(headingsTrigger);

        mockSettings.preserveQuickSwitcherLastInput = false;
      });
    });

    describe('Restoring previous session input for sourced modes with different command variants', () => {
      describe('SymbolList mode', () => {
        let getActiveSuggestionSpy: jest.SpyInstance;
        let getActiveLeafSpy: jest.SpyInstance;
        const mockFile = new TFile();
        const mockLeaf = makeLeaf();

        beforeEach(() => {
          // Symbol mode requires an active file suggestion to validate the command
          getActiveSuggestionSpy = jest
            .spyOn(ModeHandler, 'getActiveSuggestion')
            .mockReturnValue(makeFileSuggestion(mockFile));
          // Mock active leaf for active editor trigger cases
          getActiveLeafSpy = jest
            .spyOn(Handler, 'getActiveLeaf')
            .mockReturnValue(mockLeaf);
        });

        afterEach(() => {
          getActiveSuggestionSpy.mockRestore();
          getActiveLeafSpy.mockRestore();
        });

        test('symbol mode should restore filter text when switching from sourced trigger to active editor trigger', () => {
          mockSettings.preserveQuickSwitcherLastInput = true;
          const filterText = 'heading search';
          const previousInput = `${symbolTrigger}${filterText}`;

          // Simulate a previous session with sourced trigger
          sut.updateSuggestions(previousInput, mockChooser, null);

          // Start a new session with active editor trigger
          sut.setSessionOpenMode(mockChooser, {
            mode: Mode.SymbolList,
            useActiveEditorAsSource: true,
          });
          sut.setInitialInputForSession(mockInputEl);

          // Verify the input is reconstructed using current command string (active editor trigger) + previous parsedInput
          const expectedInput = symbolActiveTrigger + filterText;
          expect(mockInputEl.value).toBe(expectedInput);
          expect(mockInputEl.setSelectionRange).toHaveBeenCalledWith(
            symbolActiveTrigger.length,
            expectedInput.length,
          );

          mockSettings.preserveQuickSwitcherLastInput = false;
        });

        test('symbol mode should restore filter text when switching from active editor trigger to sourced trigger', () => {
          mockSettings.preserveQuickSwitcherLastInput = true;
          const filterText = 'heading search';
          const previousInput = `${symbolActiveTrigger}${filterText}`;

          // Simulate a previous session with active editor trigger
          sut.updateSuggestions(previousInput, mockChooser, null);

          // Start a new session with sourced trigger
          sut.setSessionOpenMode(mockChooser, {
            mode: Mode.SymbolList,
            useActiveEditorAsSource: false,
          });
          sut.setInitialInputForSession(mockInputEl);

          // Verify the input is reconstructed using current command string (sourced trigger) + previous parsedInput
          const expectedInput = symbolTrigger + filterText;
          expect(mockInputEl.value).toBe(expectedInput);
          expect(mockInputEl.setSelectionRange).toHaveBeenCalledWith(
            symbolTrigger.length,
            expectedInput.length,
          );

          mockSettings.preserveQuickSwitcherLastInput = false;
        });

        it('should restore only filter text from embedded command, discard prefix', () => {
          mockSettings.preserveQuickSwitcherLastInput = true;
          const prefix = 'test file';
          const filterText = 'heading search';
          const previousInput = `${prefix}${symbolTrigger}${filterText}`;

          // Simulate a previous session with embedded command (file prefix + trigger + filter)
          sut.updateSuggestions(previousInput, mockChooser, null);

          // Start a new session with active editor trigger
          sut.setSessionOpenMode(mockChooser, {
            mode: Mode.SymbolList,
            useActiveEditorAsSource: true,
          });
          sut.setInitialInputForSession(mockInputEl);

          // Verify the input is reconstructed using current command string + previous parsedInput (no prefix)
          // The parsedInput should only be the filter text after the trigger, not including the prefix
          const expectedInput = symbolActiveTrigger + filterText;
          expect(mockInputEl.value).toBe(expectedInput);
          expect(mockInputEl.value).not.toContain(prefix);
          expect(mockInputEl.setSelectionRange).toHaveBeenCalledWith(
            symbolActiveTrigger.length,
            expectedInput.length,
          );

          mockSettings.preserveQuickSwitcherLastInput = false;
        });

        it('relatedItems mode should restore filter text when switching from sourced trigger to active editor trigger', () => {
          mockSettings.preserveQuickSwitcherLastInput = true;
          const filterText = 'related search';
          const previousInput = `${relatedItemsTrigger}${filterText}`;

          // Simulate a previous session with sourced trigger
          sut.updateSuggestions(previousInput, mockChooser, null);

          // Start a new session with active editor trigger
          sut.setSessionOpenMode(mockChooser, {
            mode: Mode.RelatedItemsList,
            useActiveEditorAsSource: true,
          });
          sut.setInitialInputForSession(mockInputEl);

          // Verify the input is reconstructed using current command string (active editor trigger) + previous parsedInput
          const expectedInput = relatedItemsActiveTrigger + filterText;
          expect(mockInputEl.value).toBe(expectedInput);
          expect(mockInputEl.setSelectionRange).toHaveBeenCalledWith(
            relatedItemsActiveTrigger.length,
            expectedInput.length,
          );

          mockSettings.preserveQuickSwitcherLastInput = false;
        });

        it('relatedItems mode should restore filter text when switching from active editor trigger to sourced trigger', () => {
          mockSettings.preserveQuickSwitcherLastInput = true;
          const filterText = 'related search';
          const previousInput = `${relatedItemsActiveTrigger}${filterText}`;

          // Simulate a previous session with active editor trigger
          sut.updateSuggestions(previousInput, mockChooser, null);

          // Start a new session with sourced trigger
          sut.setSessionOpenMode(mockChooser, {
            mode: Mode.RelatedItemsList,
            useActiveEditorAsSource: false,
          });
          sut.setInitialInputForSession(mockInputEl);

          // Verify the input is reconstructed using current command string (sourced trigger) + previous parsedInput
          const expectedInput = relatedItemsTrigger + filterText;
          expect(mockInputEl.value).toBe(expectedInput);
          expect(mockInputEl.setSelectionRange).toHaveBeenCalledWith(
            relatedItemsTrigger.length,
            expectedInput.length,
          );

          mockSettings.preserveQuickSwitcherLastInput = false;
        });
      });
    });

    describe('when preserving input is disabled', () => {
      it('should not restore previous input for CommandList mode', () => {
        mockSettings.preserveCommandPaletteLastInput = false;
        const previousInput = `${commandTrigger} some command`;

        // Simulate a previous session
        sut.updateSuggestions(previousInput, mockChooser, null);

        // Start a new session
        sut.setSessionOpenMode(mockChooser, { mode: Mode.CommandList });
        sut.setInitialInputForSession(mockInputEl);

        // Should only have the trigger, not the full previous input
        expect(mockInputEl.value).toBe(commandTrigger);
      });

      it('should not restore previous input for other modes', () => {
        mockSettings.preserveQuickSwitcherLastInput = false;
        const previousInput = `${editorTrigger} some file`;

        // Simulate a previous session
        sut.updateSuggestions(previousInput, mockChooser, null);

        // Start a new session
        sut.setSessionOpenMode(mockChooser, { mode: Mode.EditorList });
        sut.setInitialInputForSession(mockInputEl);

        // Should only have the trigger, not the full previous input
        expect(mockInputEl.value).toBe(editorTrigger);
      });

      it('should not restore previous input for Standard mode when the setting is disabled', () => {
        mockSettings.preserveQuickSwitcherLastInput = false;
        mockInputEl.value = '';
        const previousInput = 'some search text';

        // Simulate a previous session in Standard mode
        sut.updateSuggestions(previousInput, mockChooser, null);

        // Start a new session in Standard mode
        sut.setSessionOpenMode(mockChooser, { mode: Mode.Standard });
        sut.setInitialInputForSession(mockInputEl);

        // Standard mode has no command string, so input should stay empty
        expect(mockInputEl.value).toBe('');
      });
    });

    it('should only populate input on the first call per session', () => {
      mockSettings.preserveQuickSwitcherLastInput = false;
      sut.setSessionOpenMode(mockChooser, { mode: Mode.EditorList });

      // First call
      sut.setInitialInputForSession(mockInputEl);
      expect(mockInputEl.value).toBe(editorTrigger);

      // Second call
      mockInputEl.value = 'user typed something';
      sut.setInitialInputForSession(mockInputEl);
      expect(mockInputEl.value).toBe('user typed something'); // should not change
    });
  });

  describe('managing suggestions', () => {
    const mockEvt = mock<MouseEvent>();
    const mockParentEl = mock<HTMLElement>();
    const mockChooser = mock<Chooser<AnySuggestion>>();
    const mockSetSuggestion = mockChooser.setSuggestions.mockImplementation(() => {});
    let sut: ModeHandler;

    beforeAll(() => {
      sut = new ModeHandler(mockApp, mockSettings, mock<SwitcherPlusKeymap>());

      // needed for file sourced command modes i.e. Symbol, RelatedItems
      mockWorkspace.getActiveViewOfType
        .calledWith(View)
        .mockReturnValue(mock<View>({ leaf: makeLeaf() }));
    });

    afterAll(() => {
      mockWorkspace.getActiveViewOfType.mockReset();
    });

    test('updateSuggestions should return not handled (false) with falsy input', () => {
      const results = sut.updateSuggestions(null, null, null);
      expect(results).toBe(false);
    });

    test('renderSuggestion should return not handled (false) with falsy input', () => {
      const result = sut.renderSuggestion(null, null);
      expect(result).toBe(false);
    });

    test('onChooseSuggestion should return not handled (false) with falsy input', () => {
      const result = sut.onChooseSuggestion(null, null);
      expect(result).toBe(false);
    });

    it('should route async handler failures through notifyError', async () => {
      const errorMsg = 'managing suggestions Unit test error';
      const rejectedPromise = Promise.reject(new Error(errorMsg));
      const notifyErrorSpy = jest.spyOn(Utils, 'notifyError').mockReturnValueOnce();

      // Spy on SymbolHandler for the test here because it returns a promise.
      const getSuggestionSpy = jest
        .spyOn(SymbolHandler.prototype, 'getSuggestions')
        .mockReturnValueOnce(rejectedPromise);

      sut.updateSuggestions(symbolTrigger, mockChooser, null);

      await expect(rejectedPromise).rejects.toBeTruthy();
      expect(notifyErrorSpy).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({ message: errorMsg }),
      );

      getSuggestionSpy.mockRestore();
      notifyErrorSpy.mockRestore();
    });

    it('should debounce searches in Headings mode with filter text', () => {
      HandlerRegistry.reset();
      mockDebounce.mockClear();
      mockClear(mockDebouncedGetSuggestions);

      const validateCommandSpy = jest
        .spyOn(HeadingsHandler.prototype, 'validateCommand')
        .mockImplementation((inputInfo) => {
          inputInfo.mode = Mode.HeadingsList;
          const cmd = inputInfo.parsedCommand(Mode.HeadingsList);
          cmd.parsedInput = 'foo';
          cmd.isValidated = true;
          return cmd;
        });

      sut = new ModeHandler(mockApp, mockSettings, mock<SwitcherPlusKeymap>());

      const results = sut.updateSuggestions(headingsTrigger, mockChooser, null);

      expect(results).toBe(true);
      expect(mockDebounce).toHaveBeenCalled();
      expect(mockDebouncedGetSuggestions).toHaveBeenCalled();
      expect(mockDebouncedGetSuggestions.cancel).toHaveBeenCalled();
      expect(validateCommandSpy).toHaveBeenCalled();

      validateCommandSpy.mockRestore();
    });

    it('should set the active suggestion in Symbol Mode', async () => {
      const sugg = makeSymbolSuggestion(getHeadings()[0], SymbolType.Heading, null, true);
      const expectedSuggs = [sugg];
      const expectedSuggEls = expectedSuggs.map((_v) => mock<HTMLDivElement>());

      const getSuggestionsPromise = Promise.resolve(expectedSuggs);

      const getSuggestionSpy = jest
        .spyOn(SymbolHandler.prototype, 'getSuggestions')
        .mockReturnValue(getSuggestionsPromise);

      mockSetSuggestion.mockImplementationOnce(() => {
        mockChooser.values = expectedSuggs;
        mockChooser.suggestions = expectedSuggEls;
        mockChooser.selectedItem = 0;
      });

      const results = sut.updateSuggestions(symbolTrigger, mockChooser, null);

      await expect(getSuggestionsPromise).resolves.toBeTruthy();
      expect(results).toBe(true);
      expect(getSuggestionSpy).toHaveBeenCalled();
      expect(mockChooser.setSelectedItem).toHaveBeenCalledWith(0, null); // <-- here
      expect(expectedSuggEls[0].scrollIntoView).toHaveBeenCalled();
      expect(mockSetSuggestion).toHaveBeenLastCalledWith(expectedSuggs);

      getSuggestionSpy.mockRestore();
      mockReset(mockChooser);
    });

    test('with a null sugg param, .renderSuggestion should show a hint suggestion to create a new file', () => {
      const searchText = 'filename';
      const mockParentEl = mock<HTMLElement>();
      const getSuggestionSpy = jest
        .spyOn(HeadingsHandler.prototype, 'getSuggestions')
        .mockReturnValue([]);

      const renderNoteCreationSuggestionSpy = jest
        .spyOn(Handler.prototype, 'renderFileCreationSuggestion')
        .mockReturnValueOnce(null);

      sut.updateSuggestions(`${headingsTrigger}${searchText}`, mockChooser, null);

      const handled = sut.renderSuggestion(null, mockParentEl);

      expect(handled).toBe(true);
      expect(renderNoteCreationSuggestionSpy).toHaveBeenCalledWith(
        mockParentEl,
        searchText,
      );

      getSuggestionSpy.mockRestore();
      renderNoteCreationSuggestionSpy.mockRestore();
    });

    test('with a null sugg param in Workspace mode, .renderSuggestion should render the create-file suggestion', () => {
      const searchText = 'new workspace';
      const mockParentEl = mock<HTMLElement>();
      // Workspace mode resolves suggestions synchronously and routes an empty
      // result through modal.onNoSuggestion(), so a real modal mock is required.
      const mockModal = mock<SwitcherPlus>();
      const getSuggestionSpy = jest
        .spyOn(WorkspaceHandler.prototype, 'getSuggestions')
        .mockReturnValue([]);

      const renderCreationSpy = jest
        .spyOn(Handler.prototype, 'renderFileCreationSuggestion')
        .mockReturnValueOnce(null);

      sut.updateSuggestions(`${workspaceTrigger}${searchText}`, mockChooser, mockModal);

      const handled = sut.renderSuggestion(null, mockParentEl);

      expect(handled).toBe(true);
      expect(renderCreationSpy).toHaveBeenCalledWith(mockParentEl, searchText);

      getSuggestionSpy.mockRestore();
      renderCreationSpy.mockRestore();
    });

    test('when there are no results for a search term, it should call .onNoSuggestion() on the modal', () => {
      const mockModal = mock<SwitcherPlus>();
      const getSuggestionSpy = jest
        .spyOn(HeadingsHandler.prototype, 'getSuggestions')
        .mockReturnValue([]);

      const inputInfo = new InputInfo('', Mode.HeadingsList);
      inputInfo.parsedCommand(Mode.HeadingsList).parsedInput = chance.word();

      sut.getSuggestions(inputInfo, mockChooser, mockModal);

      expect(mockModal.onNoSuggestion).toHaveBeenCalled();

      getSuggestionSpy.mockRestore();
    });

    test('with no results and no search term, it should set suggestions to null', () => {
      mockReset(mockChooser);
      const getSuggestionSpy = jest
        .spyOn(HeadingsHandler.prototype, 'getSuggestions')
        .mockReturnValue([]);

      const inputInfo = new InputInfo('', Mode.HeadingsList);

      sut.getSuggestions(inputInfo, mockChooser, null);

      expect(mockChooser.setSuggestions).toHaveBeenCalledWith(null);

      getSuggestionSpy.mockRestore();
      mockReset(mockChooser);
    });

    test('with a null sugg param, .onChooseSuggestion should create a new file in Headings mode', () => {
      const searchText = 'filename';
      const mockEvt = mock<MouseEvent>();
      const getSuggestionSpy = jest
        .spyOn(HeadingsHandler.prototype, 'getSuggestions')
        .mockReturnValue([]);

      const createNoteSpy = jest
        .spyOn(Handler.prototype, 'createFile')
        .mockReturnValueOnce();

      sut.updateSuggestions(`${headingsTrigger}${searchText}`, mockChooser, null);

      const handled = sut.onChooseSuggestion(null, mockEvt);

      expect(handled).toBe(true);
      expect(createNoteSpy).toHaveBeenCalledWith(searchText, mockEvt);

      getSuggestionSpy.mockRestore();
      createNoteSpy.mockRestore();
    });

    test.each([makeFileSuggestion()])(
      'renderSuggestion should use the StandardExHandler when in Headings mode for File Suggestions',
      (sugg) => {
        const mockParentEl = mock<HTMLElement>();
        const getSuggestionSpy = jest
          .spyOn(HeadingsHandler.prototype, 'getSuggestions')
          .mockReturnValue([sugg]);

        const renderSuggestionSpy = jest
          .spyOn(StandardExHandler.prototype, 'renderSuggestion')
          .mockReturnValue(true);

        sut.updateSuggestions(`${headingsTrigger}`, mockChooser, null);

        const handled = sut.renderSuggestion(sugg, mockParentEl);

        expect(renderSuggestionSpy).toHaveBeenCalledWith(sugg, mockParentEl);
        expect(handled).toBe(true);

        getSuggestionSpy.mockRestore();
        renderSuggestionSpy.mockRestore();
        mockClear(mockChooser);
      },
    );

    test('with overrideStandardModeRendering enabled, renderSuggestion() should use the StandardExHandler', () => {
      mockSettings.overrideStandardModeRendering = true;
      const sugg = makeFileSuggestion();

      const renderSuggestionSpy = jest
        .spyOn(StandardExHandler.prototype, 'renderSuggestion')
        .mockImplementation();

      sut.renderSuggestion(sugg, null);

      expect(renderSuggestionSpy).toHaveBeenCalledWith(sugg, null);

      renderSuggestionSpy.mockRestore();

      mockSettings.overrideStandardModeRendering = false;
    });

    test('with overrideStandardModeBehaviors enabled, onChooseSuggestion should use the StandardExHandler', () => {
      mockSettings.overrideStandardModeBehaviors = true;
      const sugg = makeFileSuggestion();

      const onChooseSuggestionSpy = jest
        .spyOn(StandardExHandler.prototype, 'onChooseSuggestion')
        .mockImplementation();

      sut.updateSuggestions(chance.word(), mockChooser, null);

      sut.onChooseSuggestion(sugg, mockEvt);

      expect(onChooseSuggestionSpy).toHaveBeenCalledWith(sugg, mockEvt);

      onChooseSuggestionSpy.mockRestore();

      mockSettings.overrideStandardModeBehaviors = false;
    });

    test.each([makeFileSuggestion(), makeAliasSuggestion()])(
      'onChooseSuggestion should use the StandardExHandler when in Headings mode for File & Alias Suggestions',
      (sugg) => {
        const getSuggestionSpy = jest
          .spyOn(HeadingsHandler.prototype, 'getSuggestions')
          .mockReturnValue([sugg]);

        const onChooseSuggestionSpy = jest
          .spyOn(StandardExHandler.prototype, 'onChooseSuggestion')
          .mockImplementation();

        const handled = sut.updateSuggestions(`${headingsTrigger}`, mockChooser, null);

        sut.onChooseSuggestion(sugg, mockEvt);

        expect(onChooseSuggestionSpy).toHaveBeenCalledWith(sugg, mockEvt);
        expect(handled).toBe(true);

        getSuggestionSpy.mockRestore();
        onChooseSuggestionSpy.mockRestore();
        mockClear(mockChooser);
      },
    );

    describe.each(modeHandlingData)(
      '$title',
      ({ handlerPrototype, trigger, suggestions }) => {
        it('should get suggestions', async () => {
          const getSuggestionSpy = jest
            .spyOn(handlerPrototype, 'getSuggestions')
            .mockReturnValue(suggestions);

          let sugg: AnySuggestion[];
          let promise: Promise<void | AnySuggestion[]> = Promise.resolve();

          if (Array.isArray(suggestions)) {
            sugg = suggestions;
          } else {
            sugg = await suggestions;
            promise = suggestions;
          }

          // This value is checked in .setActiveSuggestion for Symbol mode
          mockChooser.values = sugg;
          const result = sut.updateSuggestions(trigger, mockChooser, null);

          return promise.finally(() => {
            expect(result).toBe(true);
            expect(getSuggestionSpy).toHaveBeenCalled();
            expect(mockSetSuggestion).toHaveBeenLastCalledWith(sugg);

            getSuggestionSpy.mockRestore();
            mockSetSuggestion.mockReset();
          });
        });
      },
    );

    // Note: BookmarksList mode does not render or action suggestions
    describe.each(modeHandlingData.filter((v) => v.mode !== Mode.BookmarksList))(
      '$title',
      ({ handlerPrototype, suggestions }) => {
        it('should render suggestions', async () => {
          const expected = (
            Array.isArray(suggestions) ? suggestions : await suggestions
          )[0];

          const renderSuggestionSpy = jest
            .spyOn(handlerPrototype, 'renderSuggestion')
            .mockReturnValue(true);

          const result = sut.renderSuggestion(expected, mockParentEl);

          expect(result).toBe(true);
          expect(renderSuggestionSpy).toHaveBeenCalledWith(expected, mockParentEl);

          renderSuggestionSpy.mockRestore();
        });

        it('should action the chosen suggestion', async () => {
          const expected = (
            Array.isArray(suggestions) ? suggestions : await suggestions
          )[0];

          const onChooseSuggestionSpy = jest
            .spyOn(handlerPrototype, 'onChooseSuggestion')
            .mockReturnValue(true);

          const result = sut.onChooseSuggestion(expected, mockEvt);

          expect(result).toBe(true);
          expect(onChooseSuggestionSpy).toHaveBeenCalledWith(expected, mockEvt);

          onChooseSuggestionSpy.mockRestore();
        });
      },
    );
  });

  describe('getRecentFiles', () => {
    let sut: ModeHandler;
    const fileData: Record<string, TFile> = {};
    let file = new TFile();
    fileData[file.path] = file;

    file = new TFile();
    fileData[file.path] = file;

    file = new TFile();
    fileData[file.path] = file;

    const fileDataKeys = Object.keys(fileData);

    beforeAll(() => {
      sut = new ModeHandler(mockApp, mockSettings, null);

      mockWorkspace.getRecentFiles.mockReturnValue(fileDataKeys);
      mockVault.getAbstractFileByPath.mockImplementation(
        (path: string) => fileData[path],
      );
    });

    afterAll(() => {
      mockWorkspace.getRecentFiles.mockReset();
      mockVault.getAbstractFileByPath.mockReset();
    });

    it('should not throw with falsy values', () => {
      expect(() => sut.getRecentFiles(mockWorkspace, mockVault, null)).not.toThrow();
    });

    it('should not include ignored files', () => {
      const ignoredFile = Object.values(fileData)[0];

      const results = sut.getRecentFiles(
        mockWorkspace,
        mockVault,
        new Set([ignoredFile]),
      );

      const found = results.has(ignoredFile);

      expect(found).toBe(false);
      expect(results.size).toBe(fileDataKeys.length - 1);
    });

    it('should request every recent file from the workspace', () => {
      sut.getRecentFiles(mockWorkspace, mockVault, new Set());

      expect(mockWorkspace.getRecentFiles).toHaveBeenLastCalledWith(
        expect.objectContaining({ maxCount: Number.MAX_SAFE_INTEGER }),
      );
    });

    it('should request canvas and base files from the workspace', () => {
      sut.getRecentFiles(mockWorkspace, mockVault, new Set());

      expect(mockWorkspace.getRecentFiles).toHaveBeenLastCalledWith(
        expect.objectContaining({ showNonAttachments: true }),
      );
    });
  });

  describe('buildWorkspaceEnvList', () => {
    let sut: ModeHandler;

    beforeAll(() => {
      sut = new ModeHandler(mockApp, mockSettings, null);
    });

    it('should build a workspace environment list', () => {
      const editors = [makeLeaf()];
      const editorFiles = editors.map((v) => v.view.file);
      const recentFiles = new Set([new TFile(), new TFile(), ...editorFiles]);

      const fileBookmark = mock<BookmarksItemInfo>({
        file: new TFile(),
        item: mock<BookmarksPluginItem>({ type: 'file' }),
      });

      const searchBookmark = mock<BookmarksItemInfo>({
        file: null,
        item: mock<BookmarksPluginSearchItem>(),
      });

      const editorSpy = jest
        .spyOn(EditorHandler.prototype, 'getItems')
        .mockReturnValueOnce(editors);

      const bookmarksSpy = jest
        .spyOn(BookmarksHandler.prototype, 'getItems')
        .mockReturnValueOnce({
          fileBookmarks: new Map([[fileBookmark.file, [fileBookmark]]]),
          nonFileBookmarks: new Set([searchBookmark]),
          allBookmarks: null,
        });

      const recentSpy = jest
        .spyOn(sut, 'getRecentFiles')
        .mockReturnValueOnce(recentFiles);

      const result = sut.buildWorkspaceEnvList(
        mockWorkspace,
        mockVault,
        mockApp.viewRegistry,
        sut.handlerRegistry,
        mockSettings,
      );

      expect(recentSpy).toHaveBeenCalledWith(mockWorkspace, mockVault, expect.any(Set));

      expect(result).toMatchObject({
        openWorkspaceLeaves: new Set(editors),
        openWorkspaceFiles: new Set(editorFiles),
        mostRecentFiles: new Set(recentFiles),
        fileBookmarks: new Map<TFile, BookmarksItemInfo[]>([
          [fileBookmark.file, [fileBookmark]],
        ]),
        nonFileBookmarks: new Set([searchBookmark]),
      });

      editorSpy.mockRestore();
      bookmarksSpy.mockRestore();
      recentSpy.mockRestore();
    });

    test('.openWorkspaceFiles should include files from deferred views', () => {
      const mockFile = new TFile();
      const editorSpy = jest
        .spyOn(EditorHandler.prototype, 'getItems')
        .mockReturnValueOnce([makeLeafDeferred({ file: mockFile })]);

      const result = sut.buildWorkspaceEnvList(
        mockWorkspace,
        mockVault,
        mockApp.viewRegistry,
        sut.handlerRegistry,
        mockSettings,
      );

      expect(result).toMatchObject({
        openWorkspaceFiles: new Set([mockFile]),
      });

      editorSpy.mockRestore();
    });
  });

  describe('getAttachmentFileExtensions', () => {
    let sut: ModeHandler;

    beforeAll(() => {
      sut = new ModeHandler(mockApp, mockSettings, null);
    });

    test('exemptFileExtensions should not be in the attachment file extensions list', () => {
      const expected = chance.word();
      const exempt = chance.word();
      const mockViewRegister = mock<ViewRegistry>({
        typeByExtension: { [expected]: 'UnitTestType' },
      });

      mockViewRegister.typeByExtension[exempt] = '';

      const results = sut.getAttachmentFileExtensions(mockViewRegister, [exempt]);

      expect(results).toContain(expected);
      expect(results).not.toContain(exempt);
    });

    it('should route ViewRegistry failures through logError', () => {
      const logErrorSpy = jest.spyOn(Utils, 'logError').mockReturnValueOnce();

      sut.getAttachmentFileExtensions(null, null);

      expect(logErrorSpy).toHaveBeenCalledWith(
        'Error retrieving attachment list from ViewRegistry',
        expect.anything(),
      );

      logErrorSpy.mockRestore();
    });
  });

  describe('updatedKeymapForMode', () => {
    const mockKeymap = mock<SwitcherPlusKeymap>();
    const mockModal = mock<SwitcherPlus>();
    const mockChooser = mock<Chooser<AnySuggestion>>();
    const mode = Mode.RelatedItemsList;
    const inputInfo = new InputInfo('', mode);
    let sut: ModeHandler;
    let getSuggestionSpy: jest.SpyInstance;

    const facetList: Record<string, Facet> = {};
    facetList[RelationType.Backlink] = {
      id: RelationType.Backlink,
      mode: mode,
      label: 'backlinks',
      isActive: false,
      isAvailable: true,
    };

    facetList[RelationType.OutgoingLink] = {
      id: RelationType.OutgoingLink,
      mode: mode,
      label: 'outgoing links',
      isActive: false,
      isAvailable: true,
    };

    const mockSettingsLocal = mock<SwitcherPlusSettings>({ quickFilters: { facetList } });

    beforeAll(() => {
      sut = new ModeHandler(mockApp, mockSettingsLocal, mockKeymap);
      getSuggestionSpy = jest.spyOn(sut, 'getSuggestions').mockReturnValue();
    });

    afterEach(() => {
      getSuggestionSpy.mockClear();
      mockReset(mockKeymap);
    });

    afterAll(() => {
      getSuggestionSpy.mockRestore();
    });

    test('on facet activation, it should toggle the facet to active (.isActive) and rerun getSuggestions', () => {
      let keymapConfig: KeymapConfig;
      mockKeymap.updateKeymapForMode.mockImplementationOnce((config) => {
        keymapConfig = config;
      });

      sut.updatedKeymapForMode(
        inputInfo,
        mockChooser,
        mockModal,
        mockKeymap,
        mockSettings,
        null,
      );

      // ensure the facet is not active to start with
      const facet = keymapConfig.facets.facetList[0];
      facet.isActive = false;

      // trigger the callback
      keymapConfig.facets.onToggleFacet([facet], false);

      expect(facet.isActive).toBe(true);
      expect(getSuggestionSpy).toHaveBeenCalledWith(inputInfo, mockChooser, mockModal);
    });

    test('on reset trigger, if at least 1 facet is active, it should toggle all facets to in-active and rerun getSuggestions', () => {
      let keymapConfig: KeymapConfig;
      mockKeymap.updateKeymapForMode.mockImplementationOnce((config) => {
        keymapConfig = config;
      });

      sut.updatedKeymapForMode(
        inputInfo,
        mockChooser,
        mockModal,
        mockKeymap,
        mockSettings,
        null,
      );

      // start with at least one facet being active
      const { facetList } = keymapConfig.facets;
      facetList[0].isActive = true;
      facetList[1].isActive = false;

      // trigger the callback
      keymapConfig.facets.onToggleFacet(facetList, true);

      expect(facetList.every((facet) => facet.isActive === false)).toBe(true);
      expect(getSuggestionSpy).toHaveBeenCalledWith(inputInfo, mockChooser, mockModal);
    });

    test('on reset trigger, if all facets are in-active, it should toggle all facets to active and rerun getSuggestions', () => {
      let keymapConfig: KeymapConfig;
      mockKeymap.updateKeymapForMode.mockImplementationOnce((config) => {
        keymapConfig = config;
      });

      sut.updatedKeymapForMode(
        inputInfo,
        mockChooser,
        mockModal,
        mockKeymap,
        mockSettings,
        null,
      );

      // start with all facets being inactive
      const { facetList } = keymapConfig.facets;
      facetList[0].isActive = false;
      facetList[1].isActive = false;

      // trigger the callback
      keymapConfig.facets.onToggleFacet(facetList, true);

      expect(facetList.every((facet) => facet.isActive === true)).toBe(true);
      expect(getSuggestionSpy).toHaveBeenCalledWith(inputInfo, mockChooser, mockModal);
    });
  });

  describe('toggleMobileCreateFileButton', () => {
    let mockModal: MockProxy<SwitcherPlus>;
    let sut: ModeHandler;

    beforeAll(() => {
      mockPlatform.isMobile = true;
      sut = new ModeHandler(mockApp, mockSettings, mock<SwitcherPlusKeymap>());
    });

    beforeEach(() => {
      mockModal = mock<SwitcherPlus>({
        // A detached button has a null parentElement; tests that simulate an
        // already-attached button override createButtonEl with a truthy one.
        createButtonEl: mock<HTMLElement>({ parentElement: null }),
        ctaEl: mock<HTMLElement>(),
      });
    });

    afterAll(() => {
      mockPlatform.isMobile = false;
    });

    it('should enable and attach the button in a supported prefixed mode with a filename', () => {
      const inputInfo = new InputInfo('', Mode.HeadingsList);
      inputInfo.parsedCommand(Mode.HeadingsList).parsedInput = 'my note';

      sut.toggleMobileCreateFileButton(mockModal, inputInfo);

      expect(mockModal.allowCreateNewFile).toBe(true);
      expect(mockModal.ctaEl.appendChild).toHaveBeenCalledWith(mockModal.createButtonEl);
    });

    it('should enable and attach the button in Standard mode using the raw input as the name', () => {
      const inputInfo = new InputInfo('my note', Mode.Standard);

      sut.toggleMobileCreateFileButton(mockModal, inputInfo);

      expect(mockModal.allowCreateNewFile).toBe(true);
      expect(mockModal.ctaEl.appendChild).toHaveBeenCalledWith(mockModal.createButtonEl);
    });

    it('should enable the button in WorkspaceList mode', () => {
      const inputInfo = new InputInfo('', Mode.WorkspaceList);
      inputInfo.parsedCommand(Mode.WorkspaceList).parsedInput = 'my note';

      sut.toggleMobileCreateFileButton(mockModal, inputInfo);

      expect(mockModal.allowCreateNewFile).toBe(true);
    });

    it('should not re-attach the button when it is already attached', () => {
      mockModal.createButtonEl = mock<HTMLElement>({
        parentElement: mock<HTMLElement>(),
      });
      const inputInfo = new InputInfo('', Mode.HeadingsList);
      inputInfo.parsedCommand(Mode.HeadingsList).parsedInput = 'my note';

      sut.toggleMobileCreateFileButton(mockModal, inputInfo);

      expect(mockModal.allowCreateNewFile).toBe(true);
      expect(mockModal.ctaEl.appendChild).not.toHaveBeenCalled();
    });

    it('should hide the button when a prefixed mode has only its prefix (no filename)', () => {
      const inputInfo = new InputInfo('', Mode.HeadingsList);
      inputInfo.parsedCommand(Mode.HeadingsList).parsedInput = '';

      sut.toggleMobileCreateFileButton(mockModal, inputInfo);

      expect(mockModal.allowCreateNewFile).toBe(false);
      expect(mockModal.createButtonEl.detach).toHaveBeenCalled();
      expect(mockModal.ctaEl.appendChild).not.toHaveBeenCalled();
    });

    it('should hide the button in unsupported modes', () => {
      const inputInfo = new InputInfo('', Mode.EditorList);
      inputInfo.parsedCommand(Mode.EditorList).parsedInput = 'my note';

      sut.toggleMobileCreateFileButton(mockModal, inputInfo);

      expect(mockModal.allowCreateNewFile).toBe(false);
      expect(mockModal.createButtonEl.detach).toHaveBeenCalled();
    });

    it('should do nothing on non-mobile platforms', () => {
      mockPlatform.isMobile = false;
      const inputInfo = new InputInfo('', Mode.HeadingsList);
      inputInfo.parsedCommand(Mode.HeadingsList).parsedInput = 'my note';

      sut.toggleMobileCreateFileButton(mockModal, inputInfo);

      expect(mockModal.ctaEl.appendChild).not.toHaveBeenCalled();
      expect(mockModal.createButtonEl.detach).not.toHaveBeenCalled();

      mockPlatform.isMobile = true; // restore for remaining tests in this block
    });
  });

  describe('addPropertiesToStandardSuggestions', () => {
    let sut: ModeHandler;

    beforeAll(() => {
      sut = new ModeHandler(mockApp, mockSettings, mock<SwitcherPlusKeymap>());
    });

    test.each([makeFileSuggestion(), makeAliasSuggestion()])(
      'with overrideStandardModeRendering enabled, it should add properties to a supported Standard mode suggestion',
      (sugg) => {
        mockSettings.overrideStandardModeBehaviors = false;
        mockSettings.overrideStandardModeRendering = true;
        const addPropsSpy = jest
          .spyOn(StandardExHandler.prototype, 'addPropertiesToStandardSuggestions')
          .mockImplementation();

        sut.addPropertiesToStandardSuggestions([sugg], mockSettings);

        expect(addPropsSpy).toHaveBeenCalled();

        addPropsSpy.mockRestore();
        mockSettings.overrideStandardModeRendering = false;
      },
    );

    test('with overrideStandardModeBehaviors enabled, it should add properties to a Standard mode bookmark suggestion', () => {
      mockSettings.overrideStandardModeBehaviors = true;
      const sugg = makeBookmarkedFileSuggestion();
      const addPropsSpy = jest
        .spyOn(BookmarksHandler.prototype, 'addPropertiesToStandardSuggestions')
        .mockImplementation();

      sut.addPropertiesToStandardSuggestions([sugg], mockSettings);

      expect(addPropsSpy).toHaveBeenCalled();

      addPropsSpy.mockRestore();
      mockSettings.overrideStandardModeBehaviors = false;
    });
  });

  describe('openSuggestionInBackground', () => {
    let sut: ModeHandler;
    const sugg = makeFileSuggestion();

    beforeAll(() => {
      sut = new ModeHandler(mockApp, mockSettings, mock<SwitcherPlusKeymap>());
    });

    it('should route missing-destination failures through notifyError', () => {
      const notifyErrorSpy = jest.spyOn(Utils, 'notifyError').mockReturnValueOnce();

      sut.openSuggestionInBackground(null, null, null);

      expect(notifyErrorSpy).toHaveBeenCalledWith(
        expect.stringContaining('Error cannot open in background'),
        null,
      );

      notifyErrorSpy.mockRestore();
    });

    it('should route open-in-leaf failures through notifyError', async () => {
      const errorMsg = '.openSuggestionInBackground() fail open unit test error';
      const rejectedPromise = Promise.reject(new Error(errorMsg));
      const notifyErrorSpy = jest.spyOn(Utils, 'notifyError').mockReturnValueOnce();

      const openFileInLeafSpy = jest
        .spyOn(Handler, 'openFileInLeaf')
        .mockReturnValueOnce(rejectedPromise);

      sut.openSuggestionInBackground(sugg, 'tab', 'vertical');

      await expect(rejectedPromise).rejects.toEqual(
        expect.objectContaining({ message: errorMsg }),
      );
      expect(notifyErrorSpy).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({ message: errorMsg }),
      );

      openFileInLeafSpy.mockRestore();
      notifyErrorSpy.mockRestore();
    });
  });
});
