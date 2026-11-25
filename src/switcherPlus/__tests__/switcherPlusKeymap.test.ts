import { Chance } from 'chance';
import { SwitcherPlusSettings } from 'src/settings';
import { CustomKeymapInfo, SwitcherPlusKeymap } from 'src/switcherPlus';
import { CommandHandler, SymbolHandler, WorkspaceHandler } from 'src/Handlers';
import {
  MockProxy,
  anyFunction,
  mock,
  mockClear,
  mockFn,
  mockReset,
} from 'jest-mock-extended';
import {
  App,
  Chooser,
  KeymapContext,
  KeymapEventHandler,
  KeymapEventListener,
  MarkdownView,
  Modifier,
  Scope,
  View,
  Workspace,
  WorkspaceLeaf,
  TFile,
  Editor,
  HotkeysSettingTab,
  CommandPalettePluginInstance,
  renderResults,
  Platform,
  InternalPlugins,
  GlobalSearchPluginInstance,
  WorkspacesPluginInstance,
  ViewState,
} from 'obsidian';
import * as Utils from 'src/utils/utils';
import {
  AnySuggestion,
  KeymapConfig,
  Mode,
  SwitcherPlus,
  Facet,
  FacetSettingsData,
  InsertLinkConfig,
  CommandSuggestion,
  SuggestionType,
  SymbolInfo,
  SymbolType,
  QuickOpenConfig,
  FileSuggestion,
  ModeDispatcher,
  HeadingSuggestion,
  OpenInBackgroundConfig,
  WorkspaceSuggestion,
  EditorSuggestion,
} from 'src/types';
import {
  makeFileSuggestion,
  makeHeading,
  makeHeadingSuggestion,
  makeSymbolSuggestion,
  makeLeaf,
} from '@fixtures';

const chance = new Chance();

describe('SwitcherPlusKeymap', () => {
  const selector = '.prompt-instructions';
  const mockScope = mock<Scope>({ keys: [] });
  const mockChooser = mock<Chooser<AnySuggestion>>();
  const mockWorkspace = mock<Workspace>();
  const config = new SwitcherPlusSettings(null);
  const mockConfig = mock<SwitcherPlusSettings>({
    closeWhenEmptyKeys: [],
    // Mode triggers are rendered as text when the keymap is constructed
    symbolListActiveEditorCommand: config.symbolListActiveEditorCommand,
    symbolListCommand: config.symbolListCommand,
    editorListCommand: config.editorListCommand,
    relatedItemsListActiveEditorCommand: config.relatedItemsListActiveEditorCommand,
    relatedItemsListCommand: config.relatedItemsListCommand,
    commandListCommand: config.commandListCommand,
    headingsListCommand: config.headingsListCommand,
    bookmarksListCommand: config.bookmarksListCommand,
    workspaceListCommand: config.workspaceListCommand,
    vaultListCommand: config.vaultListCommand,
  });

  // The .prompt-instruction wrapper element
  const mockInstructionEl = mock<HTMLDivElement>();
  const createInstructionElFn =
    mockFn<typeof createDiv>().mockReturnValue(mockInstructionEl);

  // The .prompt-instructions container element
  const mockInstructionsContainerEl = mock<HTMLDivElement>({
    createDiv: () => createInstructionElFn(),
  });

  const createInstructionsContainerElFn = mockFn<typeof createDiv>().mockImplementation(
    () => mockInstructionsContainerEl,
  );

  const mockModalEl = mock<HTMLElement>({
    createDiv: () => createInstructionsContainerElFn(),
  });

  const mockExMode = mock<ModeDispatcher>();
  const mockModal = mock<SwitcherPlus>({ modalEl: mockModalEl, exMode: mockExMode });

  const mockApp = mock<App>({
    workspace: mockWorkspace,
    internalPlugins: mock<InternalPlugins>(),
  });

  describe('Platform specific properties', () => {
    let mockPlatform: MockProxy<typeof Platform>;

    beforeAll(() => {
      mockPlatform = jest.mocked<typeof Platform>(Platform);
    });

    afterAll(() => {
      mockReset(mockPlatform);
    });

    test('.modKey property should return "Meta" for MacOS Platform', () => {
      mockPlatform.isMacOS = true;
      expect(SwitcherPlusKeymap.modKey).toBe('Meta');
    });

    test('.modKey property should return "Ctrl" for non-MacOS Platform', () => {
      mockPlatform.isMacOS = false;
      expect(SwitcherPlusKeymap.modKey).toBe('Ctrl');
    });

    test('.keyDisplayStr property should return MacOS specific modifier display strings', () => {
      mockPlatform.isMacOS = true;
      expect(SwitcherPlusKeymap.keyDisplayStr['Mod']).toBe('⌘');
    });

    test('keyDisplayStr property should return non-MacOs modifier display strings on other platforms', () => {
      mockPlatform.isMacOS = false;
      expect(SwitcherPlusKeymap.keyDisplayStr['Mod']).toBe('Ctrl');
    });
  });

  it('should remove the builtin Tab hotkey binding', () => {
    mockConfig.removeDefaultTabBinding = true;

    const mockKeymap = mock<KeymapEventHandler>({ modifiers: null, key: 'Tab' });
    mockScope.keys.push(mockKeymap);

    new SwitcherPlusKeymap(mockApp, mockScope, mockChooser, mockModal, mockConfig);

    expect(mockScope.unregister).toHaveBeenCalledWith(mockKeymap);
  });

  describe('isOpen property', () => {
    let sut: SwitcherPlusKeymap;

    beforeAll(() => {
      sut = new SwitcherPlusKeymap(
        mockApp,
        mockScope,
        mockChooser,
        mockModal,
        mockConfig,
      );
    });

    it('should save the value provided for isOpen', () => {
      sut.isOpen = true;
      const result = sut.isOpen;
      expect(result).toBe(true);
    });
  });

  describe('registerNavigationBindings', () => {
    const config = new SwitcherPlusSettings(null);
    const navKeys = [
      ['n', 'p'],
      ['j', 'k'],
    ];

    beforeEach(() => {
      mockReset(mockScope);
      mockReset(mockChooser);
    });

    it.each(navKeys)(
      'should register Next/Previous navigation keys: ctrl-%s/%s',
      (nextKey, previousKey) => {
        new SwitcherPlusKeymap(mockApp, mockScope, mockChooser, mockModal, config);

        expect(mockScope.register).toHaveBeenCalledWith(
          expect.arrayContaining(['Ctrl']),
          nextKey,
          expect.any(Function),
        );

        expect(mockScope.register).toHaveBeenCalledWith(
          expect.arrayContaining(['Ctrl']),
          previousKey,
          expect.any(Function),
        );
      },
    );

    it.each(navKeys)(
      'when Open, it should change the selected item with Next/Previous navigation keys: ctrl-%s/%s',
      (nextKey, previousKey) => {
        const selectedIndex = 1;
        const evtHandlers: Record<string, KeymapEventListener> = {};
        const mockKeyboardEvent = mock<KeyboardEvent>();

        mockScope.register.mockImplementation((_m, key, func) => {
          evtHandlers[key] = func;
          return null;
        });

        mockChooser.selectedItem = selectedIndex;

        const sut = new SwitcherPlusKeymap(
          mockApp,
          mockScope,
          mockChooser,
          mockModal,
          config,
        );
        sut.isOpen = true; // here

        evtHandlers[nextKey](mockKeyboardEvent, mock<KeymapContext>({ key: nextKey }));

        evtHandlers[previousKey](
          mockKeyboardEvent,
          mock<KeymapContext>({ key: previousKey }),
        );

        expect(mockChooser.setSelectedItem).toHaveBeenCalledWith(
          selectedIndex + 1,
          mockKeyboardEvent,
        );
        expect(mockChooser.setSelectedItem).toHaveBeenCalledWith(
          selectedIndex - 1,
          mockKeyboardEvent,
        );
      },
    );

    it.each(navKeys)(
      'when Closed, it should not change the selected item with Next/Previous navigation keys: ctrl-%s/%s',
      (nextKey, previousKey) => {
        const selectedIndex = 1;
        const evtHandlers: Record<string, KeymapEventListener> = {};

        mockScope.register.mockImplementation((_m, key, func) => {
          evtHandlers[key] = func;
          return null;
        });

        mockChooser.selectedItem = selectedIndex;

        const sut = new SwitcherPlusKeymap(
          mockApp,
          mockScope,
          mockChooser,
          mockModal,
          config,
        );
        sut.isOpen = false; // here

        evtHandlers[nextKey](
          mock<KeyboardEvent>(),
          mock<KeymapContext>({ key: nextKey }),
        );
        evtHandlers[previousKey](
          mock<KeyboardEvent>(),
          mock<KeymapContext>({ key: previousKey }),
        );

        expect(mockChooser.setSelectedItem).not.toHaveBeenCalled();
      },
    );
  });

  describe('registerEditorTabBindings', () => {
    beforeEach(() => {
      mockReset(mockScope);
    });

    it('should register Tab creation keys', () => {
      const { modKey } = SwitcherPlusKeymap;
      const keys: [Modifier[], string][] = [
        [[modKey], '\\'],
        [[modKey, 'Shift'], '\\'],
        [[modKey], 'o'],
      ];

      new SwitcherPlusKeymap(mockApp, mockScope, mockChooser, mockModal, mockConfig);

      // convert to [][] so each call can be checked separately
      const expected = keys.map(([modifiers, key]) => {
        return [modifiers, key, expect.any(Function)];
      });

      expect(mockScope.register.mock.calls).toEqual(expect.arrayContaining(expected));
    });
  });

  describe('Launching fulltext search', () => {
    let sut: SwitcherPlusKeymap;
    let mockGlobalSearchPluginInstance: MockProxy<GlobalSearchPluginInstance>;
    let getSystemGlobalSearchInstanceSpy: jest.SpyInstance;

    beforeAll(() => {
      sut = new SwitcherPlusKeymap(mockApp, mockScope, mockChooser, mockModal, config);

      mockGlobalSearchPluginInstance = mock<GlobalSearchPluginInstance>();
      getSystemGlobalSearchInstanceSpy = jest
        .spyOn(Utils, 'getSystemGlobalSearchInstance')
        .mockReturnValue(mockGlobalSearchPluginInstance);
    });

    afterAll(() => {
      getSystemGlobalSearchInstanceSpy.mockRestore();
    });

    it('should register the hotkey to trigger fulltext search', () => {
      mockReset(mockScope);

      sut.registerFulltextSearchBindings(mockScope, config);

      const { searchKeys } = config.fulltextSearch;
      expect(mockScope.register).toHaveBeenCalledWith(
        expect.arrayContaining(searchKeys.modifiers),
        searchKeys.key,
        expect.any(Function),
      );
    });

    it('should trigger the system global search with the input text', () => {
      const parsedInput = chance.word();
      mockExMode.inputTextForFulltextSearch.mockReturnValueOnce({
        mode: Mode.Standard,
        parsedInput,
      });

      sut.LaunchSystemGlobalSearch(null, null);

      expect(mockGlobalSearchPluginInstance.openGlobalSearch).toHaveBeenCalledWith(
        parsedInput,
      );
    });

    it('should trigger the system global search with input text and a file path operator when an associated sourced mode file is available', () => {
      const file = new TFile();
      const parsedInput = chance.word();
      mockExMode.inputTextForFulltextSearch.mockReturnValueOnce({
        mode: Mode.SymbolList,
        parsedInput,
        file,
      });

      sut.LaunchSystemGlobalSearch(null, null);

      const expectedText = `path:"${file.path}" ${parsedInput}`;
      expect(mockGlobalSearchPluginInstance.openGlobalSearch).toHaveBeenCalledWith(
        expectedText,
      );
    });
  });

  describe('registerCloseWhenEmptyBindings', () => {
    const config = new SwitcherPlusSettings(null);

    beforeEach(() => {
      mockReset(mockScope);
    });

    it('should register backspace key to close the modal', () => {
      new SwitcherPlusKeymap(mockApp, mockScope, mockChooser, mockModal, config);

      expect(mockScope.register).toHaveBeenCalledWith(
        null,
        'Backspace',
        expect.any(Function),
      );
    });

    test('with shouldCloseModalOnBackspace enabled it should close the modal when the search box is empty', () => {
      config.shouldCloseModalOnBackspace = true;
      const emptyModal = mock<SwitcherPlus>({
        modalEl: mockModalEl,
        inputEl: mock<HTMLInputElement>({ value: '' }),
      });

      const sut = new SwitcherPlusKeymap(
        mockApp,
        mockScope,
        mockChooser,
        emptyModal,
        config,
      );

      sut.closeModalIfEmpty(mock<KeyboardEvent>(), null);

      expect(emptyModal.close).toHaveBeenCalled();

      mockConfig.shouldCloseModalOnBackspace = false;
    });

    test('with shouldCloseModalOnBackspace enabled it should not close the modal when the search box has text', () => {
      config.shouldCloseModalOnBackspace = true;
      const emptyModal = mock<SwitcherPlus>({
        modalEl: mockModalEl,
        inputEl: mock<HTMLInputElement>({ value: chance.word() }),
      });

      const sut = new SwitcherPlusKeymap(
        mockApp,
        mockScope,
        mockChooser,
        emptyModal,
        config,
      );

      sut.closeModalIfEmpty(mock<KeyboardEvent>(), null);

      expect(emptyModal.close).not.toHaveBeenCalled();

      mockConfig.shouldCloseModalOnBackspace = false;
    });
  });

  describe('updateInsertIntoEditorCommand', () => {
    let sut: SwitcherPlusKeymap;
    let customKeysInfo: CustomKeymapInfo[];
    const mode = Mode.Standard;
    const insertableViewType = 'supportedViewType';
    const mockInsertConfig = mock<InsertLinkConfig>();
    const mockEditor = mock<WorkspaceLeaf>({
      view: mock<View>(),
    });

    beforeAll(() => {
      sut = new SwitcherPlusKeymap(
        mockApp,
        mockScope,
        mockChooser,
        mockModal,
        mockConfig,
      );
    });

    afterEach(() => {
      mockReset(mockEditor);
      mockReset(mockInsertConfig);
      mockReset(mockModal);

      mockInsertConfig.isEnabled = true;
      mockInsertConfig.insertableEditorTypes = [insertableViewType];

      (mockEditor.view as MockProxy<View>).getViewType.mockReturnValue(
        insertableViewType,
      );
    });

    test('with isEnabled set to false, it should return null', () => {
      customKeysInfo = [];
      mockInsertConfig.isEnabled = false;

      const result = sut.updateInsertIntoEditorCommand(
        mode,
        mockEditor,
        customKeysInfo,
        mockInsertConfig,
      );

      expect(customKeysInfo).toHaveLength(0);
      expect(result).toBeNull();
    });

    test('when the active editor type is excluded, it should return null', () => {
      // exclude supportedViewType from the allowed view types
      mockInsertConfig.insertableEditorTypes = [];
      customKeysInfo = [];

      const result = sut.updateInsertIntoEditorCommand(
        mode,
        mockEditor,
        customKeysInfo,
        mockInsertConfig,
      );

      expect(customKeysInfo).toHaveLength(0);
      expect(result).toBeNull();
    });

    it("should create a keymap if it doesn't exist", () => {
      customKeysInfo = [];
      const { keymap } = mockInsertConfig;
      keymap.key = 'x';
      keymap.modifiers = ['Alt', 'Ctrl'];
      keymap.purpose = chance.word();

      const result = sut.updateInsertIntoEditorCommand(
        mode,
        mockEditor,
        customKeysInfo,
        mockInsertConfig,
      );

      expect(customKeysInfo).toHaveLength(1);
      expect(customKeysInfo[0]).toBe(result);
      expect(result.key).toBe(keymap.key);
      expect(result.purpose).toBe(keymap.purpose);
      expect(result.isInstructionOnly).toBeFalsy();
      expect(result.modifiers).toBe(keymap.modifiers);
    });

    test('when the keymap already exists, it should update the keymap handler function', () => {
      customKeysInfo = [
        {
          isInstructionOnly: false,
          modes: [Mode.HeadingsList],
          eventListener: null,
          command: null,
          modifiers: null,
          key: null,
          purpose: null,
        },
      ];

      const result = sut.updateInsertIntoEditorCommand(
        mode,
        mockEditor,
        customKeysInfo,
        mockInsertConfig,
      );

      expect(result.eventListener).not.toBeNull();
      expect(result.modes[0]).toBe(Mode.Standard);
    });

    test('the keymap handler should close the modal when executed', () => {
      customKeysInfo = [];

      const insertSpy = jest.spyOn(sut, 'insertIntoEditorAsLink').mockReturnValueOnce();

      const result = sut.updateInsertIntoEditorCommand(
        mode,
        mockEditor,
        customKeysInfo,
        mockInsertConfig,
      );

      // simulate the keymap being triggered
      result.eventListener(mock<KeyboardEvent>(), mock<KeymapContext>());

      expect(mockModal.close).toHaveBeenCalled();
      expect(insertSpy).toHaveBeenCalled();

      insertSpy.mockRestore();
    });

    test('the keymap handler should insert a link into the editor', () => {
      const linkText = chance.word();
      customKeysInfo = [];

      const mockView = mock<MarkdownView>({ editor: mock<Editor>() });
      mockView.leaf = mockEditor;
      mockView.file = new TFile();

      mockWorkspace.getActiveViewOfType.mockReturnValueOnce(mockView);
      const generateMarkdownLinkSpy = jest
        .spyOn(Utils, 'generateMarkdownLink')
        .mockReturnValueOnce(linkText);

      const result = sut.updateInsertIntoEditorCommand(
        mode,
        mockEditor,
        customKeysInfo,
        mockInsertConfig,
      );

      // simulate the keymap being triggered
      result.eventListener(mock<KeyboardEvent>(), mock<KeymapContext>());

      expect(mockView.editor.replaceSelection).toHaveBeenCalledWith(linkText);

      generateMarkdownLinkSpy.mockRestore();
    });
  });

  describe('registerKeys', () => {
    beforeEach(() => {
      mockReset(mockScope);
    });

    it('should register each keymap', () => {
      const key = 'x';
      const eventListener = () => false;
      const command = chance.word();
      const purpose = chance.word();

      const sut = new SwitcherPlusKeymap(
        mockApp,
        mockScope,
        mockChooser,
        mockModal,
        mockConfig,
      );

      const modifiers: Modifier[] = ['Alt', 'Mod'];
      const keymaps = [{ modifiers, key, eventListener, command, purpose }];

      sut.registerKeys(mockScope, keymaps);

      expect(mockScope.register).toHaveBeenCalledWith(modifiers, key, eventListener);
    });
  });

  describe('updateKeymapForMode', () => {
    let sut: SwitcherPlusKeymap;
    const mockInstructionsEl = mock<HTMLElement>();

    const mockShiftEnter = mock<KeymapEventHandler>({
      modifiers: 'Shift',
      key: 'Enter',
    });

    const mockMetaShiftEnter = mock<KeymapEventHandler>({
      modifiers: 'Meta,Shift',
      key: 'Enter',
    });

    beforeAll(() => {
      mockModalEl.find.calledWith(selector).mockReturnValue(mockInstructionsEl);
    });

    beforeEach(() => {
      // use a new one for each test since it's stateful
      // Note: the new instance should be created before clearing the other objects
      // because it's constructor makes calls to scope.register()
      sut = new SwitcherPlusKeymap(
        mockApp,
        mockScope,
        mockChooser,
        mockModal,
        mockConfig,
      );

      mockReset(mockInstructionsEl);
      mockReset(mockScope);
      mockScope.keys = [];

      mockClear(mockModalEl);
      mockClear(mockModal);
      mockClear(mockInstructionsContainerEl);
      mockClear(mockInstructionEl);
      mockClear(createInstructionElFn);
      mockClear(createInstructionsContainerElFn);
    });

    it('should hide the default prompt instructions in custom modes', () => {
      sut.updateKeymapForMode({ mode: Mode.EditorList });

      expect(mockInstructionsEl.style.display).toBe('none');
    });

    it('should show the default prompt instructions in standard modes', () => {
      sut.updateKeymapForMode({ mode: Mode.Standard });

      expect(mockInstructionsEl.style.display).toBe('');
    });

    it('should show custom prompt instructions in custom modes', () => {
      const mode = Mode.EditorList;

      sut.updateKeymapForMode({ mode });

      expect(mockModalEl.appendChild).toHaveBeenCalledWith(mockInstructionsContainerEl);
    });

    it('should not remove Enter hotkey without shift/meta modifier', () => {
      const mockEnter = mock<KeymapEventHandler>({
        key: 'Enter',
      });

      mockScope.keys = [mockEnter];

      sut.updateKeymapForMode({ mode: Mode.EditorList });

      expect(mockScope.unregister).not.toHaveBeenCalled();
    });

    it('should restore standard keymaps in standard mode', () => {
      mockScope.keys = [mockMetaShiftEnter, mockShiftEnter];

      // should first update for a custom mode
      sut.updateKeymapForMode({ mode: Mode.HeadingsList });
      mockScope.register.mockReset();

      // should restore all standard hotkeys
      sut.updateKeymapForMode({ mode: Mode.Standard });

      // convert to [][] so each call can be checked separately
      const expected = sut.standardKeysInfo.map((v) => {
        return [v.modifiers, v.key, expect.any(Function)];
      });

      expect(mockScope.register.mock.calls).toEqual(expected);
    });

    it('should register custom keymaps in custom modes', () => {
      const mode = Mode.BookmarksList;
      const customKeymaps = sut.customKeysInfo.filter(
        (v) => v.modes?.includes(mode) && !v.isInstructionOnly,
      );

      const unregisterKeysSpy = jest.spyOn(sut, 'unregisterKeys').mockReturnValue([]);

      sut.updateKeymapForMode({ mode });

      // convert to [][] so each call can be checked separately
      const expected = customKeymaps.map((v) => {
        return [v.modifiers, v.key, v.eventListener];
      });

      expect(mockScope.register.mock.calls).toEqual(expected);
      expect(unregisterKeysSpy).toHaveBeenCalled();

      unregisterKeysSpy.mockRestore();
    });

    it('should unregister keys that are found to be registered', () => {
      mockScope.keys = [mockShiftEnter];

      const keymap: CustomKeymapInfo = {
        modifiers: ['Shift'],
        key: 'Enter',
        command: null,
        purpose: null,
      };

      const removed = sut.unregisterKeys(mockScope, [keymap]);

      expect(mockScope.unregister).toHaveBeenCalledWith(mockShiftEnter);
      expect(removed[0][1]).toEqual(mockShiftEnter);
    });

    test('.updateKeymapForStandardMode() should register standard keys that were unregistered', () => {
      const mockKeymap = mock<CustomKeymapInfo>({
        modifiers: ['Alt'],
        key: chance.letter(),
      });

      const mockEvenHandler = mock<KeymapEventHandler>({
        func: () => null,
      });

      mockScope.register.mockReset();
      sut.updateKeymapForStandardMode(mockScope, [], [[mockKeymap, mockEvenHandler]]);

      expect(mockScope.register).toHaveBeenCalledWith(
        mockKeymap.modifiers,
        mockKeymap.key,
        mockEvenHandler.func,
      );
    });

    test('updateKeymapForCustomModes() should unregister standard keys', () => {
      const mockModEnter = mock<KeymapEventHandler>({
        modifiers: SwitcherPlusKeymap.modKey,
        key: 'Enter',
      });

      mockScope.keys = [mockModEnter];
      const mockKeymap = mock<CustomKeymapInfo>({
        modifiers: ['Mod'],
        key: 'Enter',
      });

      sut.updateKeymapForCustomModes(
        mockScope,
        [],
        [mockKeymap],
        mock<KeymapConfig>(),
        mockModal,
      );

      expect(mockScope.unregister).toHaveBeenCalledWith(mockModEnter);
      expect(sut.savedStandardKeysInfo[0][0]).toBe(mockKeymap);
      expect(sut.savedStandardKeysInfo[0][1]).toBe(mockModEnter);
    });
  });

  describe('useSelectedItem', () => {
    it('should forward the keyboard event to the modal chooser', () => {
      const mockEvt = mock<KeyboardEvent>();
      const sut = new SwitcherPlusKeymap(
        mockApp,
        mockScope,
        mockChooser,
        mockModal,
        mockConfig,
      );

      sut.useSelectedItem(mockEvt, null);

      expect(mockChooser.useSelectedItem).toHaveBeenCalledWith(mockEvt);
    });
  });

  describe('registerFacetBinding', () => {
    let sut: SwitcherPlusKeymap;

    beforeAll(() => {
      sut = new SwitcherPlusKeymap(
        mockApp,
        mockScope,
        mockChooser,
        mockModal,
        mockConfig,
      );
    });

    beforeEach(() => {
      mockClear(mockScope);
    });

    test('should register a facet binding using default shortcut keys', () => {
      const key = chance.letter();
      const modifiers = chance.pickset<Modifier>(['Alt', 'Ctrl', 'Shift', 'Meta'], 3);
      const facet = mock<Facet>({
        modifiers: undefined,
        key: null,
      });
      const mockKeymapConfig = mock<KeymapConfig>({
        facets: {
          facetList: [facet],
          facetSettings: {
            modifiers,
            keyList: [key],
          },
        },
      });

      sut.registerFacetBinding(mockScope, mockKeymapConfig);

      expect(mockScope.register).toHaveBeenCalledWith(
        modifiers,
        key,
        expect.any(Function),
      );
    });

    test('should register a facet binding using custom shortcut keys', () => {
      const facet = mock<Facet>({
        modifiers: [chance.pickone<Modifier>(['Alt', 'Ctrl', 'Shift'])],
        key: chance.letter(),
      });
      const mockKeymapConfig = mock<KeymapConfig>({
        facets: {
          facetList: [facet],
        },
      });

      sut.registerFacetBinding(mockScope, mockKeymapConfig);

      expect(mockScope.register).toHaveBeenCalledWith(
        facet.modifiers,
        facet.key,
        expect.any(Function),
      );
    });

    test('should log error to the console when the list of default shortcut keys is used up', () => {
      const consoleWarnSpy = jest.spyOn(console, 'warn').mockReturnValueOnce();
      const facet = mock<Facet>({
        modifiers: null,
        key: null,
      });
      const mockKeymapConfig = mock<KeymapConfig>({
        facets: {
          facetList: [facet],
          facetSettings: {
            keyList: [],
          },
        },
      });

      sut.registerFacetBinding(mockScope, mockKeymapConfig);

      expect(consoleWarnSpy).toHaveBeenCalledWith(
        expect.stringContaining('Switcher++: Unable to register hotkey for facet:'),
      );

      consoleWarnSpy.mockRestore();
    });

    test('should toggle all facets using resetModifiers shortcut key', () => {
      const resetKey = chance.letter();
      const mockKeymapConfig = mock<KeymapConfig>({
        facets: {
          facetList: [mock<Facet>()],
          facetSettings: {
            resetKey,
            keyList: [chance.letter()],
            resetModifiers: chance.pickset<Modifier>(['Alt', 'Ctrl', 'Shift'], 2),
          },
          onToggleFacet: mockFn(),
        },
      });
      const { resetModifiers } = mockKeymapConfig.facets.facetSettings;

      let keymapFn: KeymapEventListener;
      mockScope.register
        .calledWith(resetModifiers, resetKey, anyFunction())
        .mockImplementationOnce((_m, _k, evtListener) => {
          keymapFn = evtListener;
          return null;
        });

      // perform registration
      sut.registerFacetBinding(mockScope, mockKeymapConfig);

      //execute callback
      keymapFn(null, null);

      expect(mockScope.register).toHaveBeenCalledWith(
        resetModifiers,
        resetKey,
        expect.any(Function),
      );

      expect(mockKeymapConfig.facets.onToggleFacet).toHaveBeenCalledWith(
        mockKeymapConfig.facets.facetList,
        true,
      );
    });

    test('should register the toggle all shortcut key using modifiers if resetModifiers is falsy', () => {
      const resetKey = chance.letter();
      const modifiers = chance.pickset<Modifier>(['Alt', 'Ctrl', 'Shift'], 2);
      const mockKeymapConfig = mock<KeymapConfig>({
        facets: {
          facetList: [mock<Facet>()],
          facetSettings: {
            resetKey,
            modifiers,
            resetModifiers: null,
            keyList: [chance.letter()],
          },
        },
      });

      sut.registerFacetBinding(mockScope, mockKeymapConfig);

      expect(mockScope.register).toHaveBeenCalledWith(
        modifiers,
        resetKey,
        expect.any(Function),
      );
    });
  });

  describe('renderFacetInstructions', () => {
    let sut: SwitcherPlusKeymap;
    let mockPlatform: MockProxy<typeof Platform>;

    beforeAll(() => {
      sut = new SwitcherPlusKeymap(
        mockApp,
        mockScope,
        mockChooser,
        mockModal,
        mockConfig,
      );

      mockPlatform = jest.mocked<typeof Platform>(Platform);
      mockPlatform.isMacOS = true;
    });

    beforeEach(() => {
      mockClear(mockModalEl);
      mockClear(mockModal);
      mockClear(mockInstructionsContainerEl);
      mockClear(mockInstructionEl);
      mockClear(createInstructionElFn);
      mockClear(createInstructionsContainerElFn);
    });

    afterAll(() => {
      mockReset(mockModal);
      mockReset(mockPlatform);
    });

    it('should render a facet indicator using default modifiers', () => {
      const key = chance.letter();
      const modifiers = chance.pickset<Modifier>(['Alt', 'Ctrl', 'Shift', 'Meta'], 3);

      const facetSettings = mock<FacetSettingsData>({
        modifiers,
        keyList: [key],
      });

      const facetKeyInfo = mock<CustomKeymapInfo & { facet: Facet }>({
        command: key,
        facet: mock<Facet>({
          modifiers: undefined,
          isActive: false,
        }),
      });

      sut.renderFacetInstructions(mockModal.modalEl, facetSettings, [facetKeyInfo]);

      expect(mockInstructionEl.createSpan).toHaveBeenCalledWith(
        expect.objectContaining({
          cls: ['prompt-instruction-command'],
          text: key,
        }),
      );
    });

    it('should render a facet indicator using custom modifiers', () => {
      const key = chance.letter();
      const modifiers: Modifier[] = ['Ctrl'];

      const facetSettings = mock<FacetSettingsData>({
        keyList: [key],
        modifiers: [],
      });

      const facetKeyInfo = mock<CustomKeymapInfo & { facet: Facet }>({
        command: key,
        facet: mock<Facet>({
          modifiers,
          isActive: false,
        }),
      });

      sut.renderFacetInstructions(mockModal.modalEl, facetSettings, [facetKeyInfo]);

      expect(mockInstructionEl.createSpan).toHaveBeenCalledWith(
        expect.objectContaining({
          cls: ['prompt-instruction-command'],
          text: `(⌃) ${key}`,
        }),
      );
    });

    it('should add an additional css class to indicate a facet is active', () => {
      const key = chance.letter();
      const modifiers = chance.pickset<Modifier>(['Alt', 'Ctrl'], 1);

      const facetSettings = mock<FacetSettingsData>({
        modifiers,
        keyList: [key],
      });

      const facetKeyInfo = mock<CustomKeymapInfo & { facet: Facet }>({
        command: key,
        purpose: chance.sentence(),
        facet: mock<Facet>({
          modifiers: undefined,
          isActive: true,
        }),
      });

      sut.renderFacetInstructions(mockModal.modalEl, facetSettings, [facetKeyInfo]);

      expect(mockInstructionEl.createSpan).toHaveBeenCalledWith(
        expect.objectContaining({
          cls: ['qsp-filter-active'],
          text: facetKeyInfo.purpose,
        }),
      );
    });

    it('should render the reset toggle indicator', () => {
      const key = chance.letter();
      const resetModifiers: Modifier[] = ['Ctrl'];

      const facetSettings = mock<FacetSettingsData>({
        resetKey: key,
        resetModifiers,
        modifiers: [],
      });

      const facetKeyInfo = mock<CustomKeymapInfo & { facet: Facet }>({
        facet: null,
      });

      sut.renderFacetInstructions(mockModal.modalEl, facetSettings, [facetKeyInfo]);

      expect(mockInstructionEl.createSpan).toHaveBeenCalledWith(
        expect.objectContaining({
          cls: ['prompt-instruction-command'],
          text: `(⌃) ${key}`,
        }),
      );
    });
  });

  describe('renderCustomInstructions', () => {
    let sut: SwitcherPlusKeymap;

    beforeAll(() => {
      sut = new SwitcherPlusKeymap(
        mockApp,
        mockScope,
        mockChooser,
        mockModal,
        mockConfig,
      );
    });

    beforeEach(() => {
      mockClear(mockModalEl);
      mockClear(mockModal);
      mockClear(mockInstructionsContainerEl);
      mockClear(mockInstructionEl);
      mockClear(createInstructionElFn);
      mockClear(createInstructionsContainerElFn);
    });

    afterAll(() => {
      mockReset(mockModal);
    });

    it('should render custom instructions element', () => {
      const mockInstructionEl = mock<HTMLDivElement>();
      const mockInstructionContainerEl = mock<HTMLDivElement>({
        createDiv: () => mockInstructionEl,
      });

      const mockParentEl = mock<HTMLDivElement>({
        createDiv: () => mockInstructionContainerEl,
      });

      const mockKeymap = mock<CustomKeymapInfo>({
        command: chance.word(),
        purpose: chance.word(),
      });

      sut.renderCustomInstructions(mockParentEl, [mockKeymap]);

      expect(mockParentEl.appendChild).toHaveBeenCalledWith(mockInstructionContainerEl);
      expect(mockInstructionEl.createSpan).toHaveBeenCalledWith(
        expect.objectContaining({
          cls: ['prompt-instruction-command'],
          text: mockKeymap.command,
        }),
      );

      expect(mockInstructionEl.createSpan).toHaveBeenCalledWith(
        expect.objectContaining({
          text: mockKeymap.purpose,
        }),
      );
    });
  });

  describe('Rendering mode trigger prompt instructions', () => {
    let sut: SwitcherPlusKeymap;

    beforeAll(() => {
      sut = new SwitcherPlusKeymap(
        mockApp,
        mockScope,
        mockChooser,
        mockModal,
        mockConfig,
      );
    });

    test('.showModeTriggerInstructions() should attach instruction element to DOM', () => {
      const isEnabled = true;
      const mockParentEl = mock<HTMLElement>();

      sut.showModeTriggerInstructions(mockParentEl, isEnabled);

      expect(mockParentEl.appendChild).toHaveBeenCalled();
    });

    describe('renderModeTriggerInstructions', () => {
      const mockCommandEl = mock<HTMLElement>();

      beforeEach(() => {
        mockInstructionEl.find.mockReturnValue(mockCommandEl);
      });

      afterEach(() => {
        mockReset(mockInstructionEl);
        mockReset(mockCommandEl);
      });

      it('should render spaces in a mode trigger as a visible glyph', () => {
        sut.renderModeTriggerInstructions(mockModalEl, mockConfig);

        expect(mockInstructionEl.createSpan).toHaveBeenCalledWith(
          expect.objectContaining({ cls: ['prompt-instruction-command'], text: 'edt␣' }),
        );
      });

      it('should spell out the spaces in a mode trigger as an aria-label', () => {
        sut.renderModeTriggerInstructions(mockModalEl, mockConfig);

        expect(mockCommandEl.setAttr).toHaveBeenCalledWith('aria-label', 'edt space');
      });

      it('should not set an aria-label when a mode trigger has no spaces', () => {
        sut.renderModeTriggerInstructions(mockModalEl, mockConfig);

        expect(mockCommandEl.setAttr).not.toHaveBeenCalledWith(
          'aria-label',
          mockConfig.headingsListCommand,
        );
      });
    });
  });

  describe('createPromptInstructionCommandEl', () => {
    let sut: SwitcherPlusKeymap;
    let mockParentEl: MockProxy<HTMLElement>;
    let mockInstructionsEl: MockProxy<HTMLDivElement>;

    beforeAll(() => {
      sut = new SwitcherPlusKeymap(
        mockApp,
        mockScope,
        mockChooser,
        mockModal,
        mockConfig,
      );

      mockInstructionsEl = mock<HTMLDivElement>();
      mockParentEl = mock<HTMLElement>({
        createDiv: () => mockInstructionsEl,
      });
    });

    beforeEach(() => {
      mockClear(mockParentEl);
      mockClear(mockInstructionsEl);
    });

    it('should create command element with custom css class', () => {
      const command = chance.word();
      const cls = chance.word();

      const result = sut.createPromptInstructionCommandEl(mockParentEl, command, null, [
        cls,
      ]);

      expect(result).toBe(mockInstructionsEl);
      expect(mockInstructionsEl.createSpan).toHaveBeenCalledWith(
        expect.objectContaining({
          cls: ['prompt-instruction-command', cls],
          text: command,
        }),
      );
    });

    it('should create command element with purpose hint text and custom css class', () => {
      const command = chance.word();
      const purpose = chance.word();
      const cls = chance.word();

      const result = sut.createPromptInstructionCommandEl(
        mockParentEl,
        command,
        purpose,
        null,
        [cls],
      );

      expect(result).toBe(mockInstructionsEl);
      expect(mockInstructionsEl.createSpan).toHaveBeenCalledWith(
        expect.objectContaining({
          cls: [cls],
          text: purpose,
        }),
      );
    });
  });

  describe('Launching the hotkey selection dialog for Commands', () => {
    const commandId = 'testCommandId';
    let sut: SwitcherPlusKeymap;
    let mockCommandSugg: MockProxy<CommandSuggestion>;
    let mockSetting: MockProxy<App['setting']>;
    let mockHotkeySettingTab: MockProxy<HotkeysSettingTab>;

    beforeAll(() => {
      mockHotkeySettingTab = mock<HotkeysSettingTab>();

      mockCommandSugg = mock<CommandSuggestion>({
        type: SuggestionType.CommandList,
        item: { id: commandId },
      });

      mockSetting = mock<App['setting']>();
      mockApp.setting = mockSetting;

      const mockChooserLocal = mock<Chooser<CommandSuggestion>>({
        values: [mockCommandSugg],
        selectedItem: 0,
      });

      sut = new SwitcherPlusKeymap(
        mockApp,
        mockScope,
        mockChooserLocal,
        mockModal,
        mockConfig,
      );
    });

    afterEach(() => {
      mockClear(mockSetting);
      mockClear(mockHotkeySettingTab);
    });

    afterAll(() => {
      mockApp.setting = null;
    });

    it('should return false to prevent default', () => {
      const result = sut.navigateToCommandHotkeySelector(null, null);

      expect(result).toBe(false);
    });

    test('When there is an active selected command, it should open the builtin hotkey settings tab for assigning a hotkey', () => {
      mockSetting.openTabById.mockReturnValueOnce(mockHotkeySettingTab);

      sut.navigateToCommandHotkeySelector(null, null);

      expect(mockSetting.open).toHaveBeenCalled();
      expect(mockSetting.openTabById).toHaveBeenCalledWith('hotkeys');
    });

    it('should trigger a query using the Id of the selected command', () => {
      mockSetting.openTabById.mockReturnValueOnce(mockHotkeySettingTab);

      sut.navigateToCommandHotkeySelector(null, null);

      expect(mockHotkeySettingTab.setQuery).toHaveBeenCalledWith(commandId);
    });
  });

  describe('QuickOpen Hotkeys', () => {
    let sut: SwitcherPlusKeymap;
    let mockChooserLocal: MockProxy<Chooser<CommandSuggestion>>;
    let mockQuickOpenConfig: QuickOpenConfig;

    beforeAll(() => {
      mockChooserLocal = mock<Chooser<CommandSuggestion>>();
      mockQuickOpenConfig = mock<QuickOpenConfig>({
        isEnabled: true,
        modifiers: ['Alt'],
        keyList: ['1'],
      });

      sut = new SwitcherPlusKeymap(
        mockApp,
        mockScope,
        mockChooserLocal,
        mockModal,
        mockConfig,
      );

      mockConfig.quickOpen = mockQuickOpenConfig;
      mockReset(mockScope);
    });

    afterAll(() => {
      mockReset(mockConfig.quickOpen);
    });

    afterEach(() => {
      mockReset(mockScope);
    });

    it('should register the Quick Open hotkeys', () => {
      sut.registerQuickOpenBindings(mockScope, mockConfig);

      expect(mockScope.register).toHaveBeenCalledWith(
        mockQuickOpenConfig.modifiers,
        mockQuickOpenConfig.keyList[0],
        expect.any(Function),
      );
    });

    test('.quickOpenByIndex() should return false to prevent default', () => {
      const result = sut.quickOpenByIndex(null, mock<KeymapContext>());
      expect(result).toBe(false);
    });

    test('.quickOpenByIndex() should open the item at the index number associated with the key pressed', () => {
      const mockEvt = mock<KeyboardEvent>();
      mockChooserLocal.values = [mock<CommandSuggestion>()];

      // Use the same key from the config keyList
      const vkey = mockQuickOpenConfig.keyList[0];
      const mockCtx = mock<KeymapContext>({ vkey });

      sut.quickOpenByIndex(mockEvt, mockCtx);

      expect(mockChooserLocal.setSelectedItem).toHaveBeenCalledWith(0, mockEvt);
      expect(mockChooserLocal.useSelectedItem).toHaveBeenCalledWith(mockEvt);
    });

    test('.renderQuickOpenFlairIcons() should add flair icons to existing suggestion div elements', () => {
      const mockFlairContainer = mock<HTMLDivElement>();

      const mockSuggEl = mock<HTMLDivElement>();
      mockSuggEl.createDiv.mockReturnValueOnce(mockFlairContainer);

      sut.renderQuickOpenFlairIcons([mockSuggEl], mockConfig);

      expect(mockFlairContainer.createEl).toHaveBeenCalledWith(
        'kbd',
        expect.objectContaining({
          cls: ['suggestion-flair', 'suggestion-hotkey', 'qsp-quick-open-hotkey'],
        }),
      );
    });
  });

  describe('Open in background Hotkey handling', () => {
    let sut: SwitcherPlusKeymap;
    let mockChooserLocal: MockProxy<Chooser<HeadingSuggestion>>;
    let mockOpenInBackConfig: OpenInBackgroundConfig;

    beforeAll(() => {
      mockChooserLocal = mock<Chooser<HeadingSuggestion>>();
      mockOpenInBackConfig = mock<OpenInBackgroundConfig>({
        isEnabled: true,
        openKeys: [
          {
            hotkey: { modifiers: ['Alt'], key: 't' },
          },
        ],
      });

      sut = new SwitcherPlusKeymap(
        mockApp,
        mockScope,
        mockChooserLocal,
        mockModal,
        mockConfig,
      );

      mockConfig.openInBackground = mockOpenInBackConfig;
      mockReset(mockScope);
    });

    afterAll(() => {
      mockReset(mockConfig.openInBackground);
    });

    afterEach(() => {
      mockReset(mockScope);
    });

    it('should register the configured hotkeys', () => {
      sut.registerOpenInBackgroundBindings(mockScope, mockConfig);

      const hotkey = mockOpenInBackConfig.openKeys[0].hotkey;
      expect(mockScope.register).toHaveBeenCalledWith(
        hotkey.modifiers,
        hotkey.key,
        expect.any(Function),
      );
    });

    test('.openInBackground() should open a suggestion in a new tab', () => {
      mockChooserLocal.values = [mock<HeadingSuggestion>()];
      mockChooserLocal.selectedItem = 0;

      sut.openInBackground(mockChooserLocal, 'tab');

      expect(mockExMode.openSuggestionInBackground).toHaveBeenCalledWith(
        mockChooserLocal.values[0],
        'tab',
        'vertical',
      );
    });

    test('.openInBackground() should open a suggestion in a new split pane', () => {
      mockChooserLocal.values = [mock<HeadingSuggestion>()];
      mockChooserLocal.selectedItem = 0;

      sut.openInBackground(mockChooserLocal, 'vertical');

      expect(mockExMode.openSuggestionInBackground).toHaveBeenCalledWith(
        mockChooserLocal.values[0],
        'split',
        'vertical',
      );
    });
  });

  describe('Toggle pinned state for Commands', () => {
    const commandId = 'testCommandId';
    let sut: SwitcherPlusKeymap;
    let mockCommandSugg: MockProxy<CommandSuggestion>;
    let getPluginInstanceSpy: jest.SpyInstance;
    let renderSuggestionSpy: jest.SpyInstance;
    let mockPluginInstance: MockProxy<CommandPalettePluginInstance>;
    let mockSuggParentEl: MockProxy<HTMLElement>;

    beforeAll(() => {
      mockSuggParentEl = mock<HTMLElement>();
      mockPluginInstance = mock<CommandPalettePluginInstance>({
        options: { pinned: null },
      });

      getPluginInstanceSpy = jest
        .spyOn(CommandHandler, 'getEnabledCommandPalettePluginInstance')
        .mockReturnValue(mockPluginInstance);

      renderSuggestionSpy = jest
        .spyOn(CommandHandler.prototype, 'renderSuggestion')
        .mockReturnValue(true);

      mockCommandSugg = mock<CommandSuggestion>({
        type: SuggestionType.CommandList,
        item: { id: commandId },
      });

      const mockChooserLocal = mock<Chooser<CommandSuggestion>>({
        values: [mockCommandSugg],
        suggestions: [mockSuggParentEl],
        selectedItem: 0,
      });

      sut = new SwitcherPlusKeymap(
        mockApp,
        mockScope,
        mockChooserLocal,
        mockModal,
        config,
      );
    });

    afterEach(() => {
      mockClear(mockPluginInstance);
      mockClear(mockSuggParentEl);
      getPluginInstanceSpy.mockClear();
    });

    afterAll(() => {
      getPluginInstanceSpy.mockRestore();
      renderSuggestionSpy.mockRestore();
    });

    it('should return false to prevent default', () => {
      const result = sut.togglePinnedCommand(null, null);

      expect(result).toBe(false);
    });

    test('when the pinned command list is undefined it should create a new list containing the command', () => {
      mockPluginInstance.options.pinned = undefined;

      sut.togglePinnedCommand(null, null);

      expect(mockPluginInstance.options.pinned).toHaveLength(1);
      expect(mockPluginInstance.options.pinned[0]).toBe(commandId);
      expect(mockPluginInstance.saveSettings).toHaveBeenCalled();
    });

    test('when the pinned command list already contains the command, it should remove (toggle) the command from the list', () => {
      mockPluginInstance.options.pinned = [commandId];

      sut.togglePinnedCommand(null, null);

      expect(mockPluginInstance.options.pinned).toHaveLength(0);
      expect(mockPluginInstance.saveSettings).toHaveBeenCalled();
    });

    test('when the pinned command list does not contain the command, it should add the command to the list', () => {
      mockPluginInstance.options.pinned = [];

      sut.togglePinnedCommand(null, null);

      expect(mockPluginInstance.options.pinned).toHaveLength(1);
      expect(mockPluginInstance.options.pinned[0]).toBe(commandId);
      expect(mockPluginInstance.saveSettings).toHaveBeenCalled();
    });

    test('after modifying the pinned command list, it should re-render the suggestion', () => {
      mockPluginInstance.options.pinned = [];

      sut.togglePinnedCommand(null, null);

      expect(mockPluginInstance.options.pinned).toHaveLength(1);
      expect(mockPluginInstance.options.pinned[0]).toBe(commandId);

      // Expect it to first clear all the child elements
      expect(mockSuggParentEl.empty).toHaveBeenCalled();
      expect(renderSuggestionSpy).toHaveBeenCalledWith(mockCommandSugg, mockSuggParentEl);
    });
  });

  describe('toggleEditorLeafPinned', () => {
    let sut: SwitcherPlusKeymap;
    let mockEditorSugg: MockProxy<EditorSuggestion>;
    let mockLeaf: MockProxy<WorkspaceLeaf>;
    let mockSuggParentEl: MockProxy<HTMLElement>;
    let mockChooserLocal: MockProxy<Chooser<AnySuggestion>>;

    beforeAll(() => {
      mockSuggParentEl = mock<HTMLElement>();
      mockLeaf = makeLeaf();
      mockEditorSugg = mock<EditorSuggestion>({
        type: SuggestionType.EditorList,
        item: mockLeaf,
      });

      mockChooserLocal = mock<Chooser<AnySuggestion>>({
        values: [mockEditorSugg],
        suggestions: [mockSuggParentEl],
        selectedItem: 0,
      });

      sut = new SwitcherPlusKeymap(
        mockApp,
        mockScope,
        mockChooserLocal,
        mockModal,
        config,
      );
    });

    afterEach(() => {
      mockClear(mockLeaf);
      mockClear(mockSuggParentEl);
      mockClear(mockExMode);
    });

    it('should return false to prevent default', () => {
      const result = sut.toggleEditorLeafPinned(null, null);

      expect(result).toBe(false);
    });

    it('should toggle the leaf pinned state via the native API', () => {
      sut.toggleEditorLeafPinned(null, null);

      expect(mockLeaf.togglePinned).toHaveBeenCalled();
    });

    it('should update isPinned on the suggestion from the leaf view state', () => {
      mockLeaf.getViewState.mockReturnValue(mock<ViewState>({ pinned: true }));

      sut.toggleEditorLeafPinned(null, null);

      expect(mockEditorSugg.isPinned).toBe(true);
    });

    it('should clear and re-render the selected suggestion via exModeHandler', () => {
      sut.toggleEditorLeafPinned(null, null);

      expect(mockSuggParentEl.empty).toHaveBeenCalled();
      expect(mockExMode.renderSuggestion).toHaveBeenCalledWith(
        mockEditorSugg,
        mockSuggParentEl,
      );
    });

    it('should do nothing when there is no selected suggestion', () => {
      mockChooserLocal.values = [];

      sut.toggleEditorLeafPinned(null, null);

      expect(mockExMode.renderSuggestion).not.toHaveBeenCalled();
    });

    it('should register a "toggle pinned" keymap for Editor mode using togglePinnedCommandKeys', () => {
      const localSut = new SwitcherPlusKeymap(
        mockApp,
        mockScope,
        mockChooser,
        mockModal,
        config,
      );

      const editorTogglePinned = localSut.customKeysInfo.filter(
        (v) => v.purpose === 'toggle pinned' && v.modes?.includes(Mode.EditorList),
      );

      expect(editorTogglePinned).toHaveLength(1);
      expect(editorTogglePinned[0].key).toBe(config.togglePinnedCommandKeys.key);
      expect(editorTogglePinned[0].modifiers).toEqual(
        config.togglePinnedCommandKeys.modifiers,
      );
    });
  });

  describe('Rendering Markdown content', () => {
    const mockRenderResults = jest.mocked<typeof renderResults>(renderResults);
    let sut: SwitcherPlusKeymap;
    let mockSuggParentEl: MockProxy<HTMLDivElement>;
    let mockTitleEl: MockProxy<HTMLElement>;
    let file: TFile;
    let renderSymbolContentSpy: jest.SpyInstance;

    beforeAll(() => {
      file = new TFile();
      sut = new SwitcherPlusKeymap(mockApp, mockScope, mockChooser, mockModal, config);

      mockTitleEl = mock<HTMLElement>();
      // Default: no .qsp-rendered-container found → shouldRenderAsHTML = true.
      // Individual tests override with mockReturnValueOnce for the toggle-off case.
      mockTitleEl.findAll.calledWith('.qsp-rendered-container').mockReturnValue([]);
      mockSuggParentEl = mock<HTMLDivElement>({
        find: mockFn().calledWith('.qsp-title').mockReturnValue(mockTitleEl),
      });

      mockConfig.renderMarkdownContentInSuggestions = {
        isEnabled: true,
        renderHeadings: false,
        renderLinks: false,
        renderTags: false,
        renderCallouts: false,
        toggleContentRenderingKeys: null,
      };

      // Mock shouldRenderSymbolAsHTML to return true for headings
      // Note: config is used to create the keymap, so we spy on config.shouldRenderSymbolAsHTML
      jest.spyOn(config, 'shouldRenderSymbolAsHTML').mockReturnValue(true);

      // Mock SymbolHandler.renderSymbolContent instead of Handler.renderMarkdownContentAsync
      renderSymbolContentSpy = jest
        .spyOn(SymbolHandler, 'renderSymbolContent')
        .mockResolvedValue();
    });

    afterEach(() => {
      mockChooser.values = null;
      mockChooser.suggestions = null;
      renderSymbolContentSpy.mockClear();
      mockRenderResults.mockClear();

      mockClear(mockChooser);
      mockClear(mockSuggParentEl);
      mockClear(mockTitleEl);
    });

    afterAll(() => {
      mockConfig.renderMarkdownContentInSuggestions = null;
      jest.restoreAllMocks();
      renderSymbolContentSpy.mockRestore();
    });

    it('should render a HeadingSuggestion as HTML', () => {
      const heading = makeHeading(chance.word(), 1);
      const sugg = makeHeadingSuggestion(heading, file, null);
      mockChooser.values = [sugg];
      mockChooser.suggestions = [mockSuggParentEl];
      mockChooser.selectedItem = 0;

      sut.toggleMarkdownContentRendering(null, null);

      // Verify shouldRenderSymbolAsHTML was called with SymbolType.Heading
      expect(config.shouldRenderSymbolAsHTML).toHaveBeenCalledWith(SymbolType.Heading);

      // Verify renderSymbolContent was called with correct parameters
      const expectedSymbolInfo: SymbolInfo = {
        type: 'symbolInfo',
        symbol: heading,
        symbolType: SymbolType.Heading,
      };
      expect(renderSymbolContentSpy).toHaveBeenCalledWith(
        mockApp,
        config,
        mockTitleEl,
        expectedSymbolInfo,
        file,
        sugg.match,
        true, // shouldRenderAsHTML is true when .qsp-rendered-container doesn't exist
      );
    });

    it('should render a SymbolSuggestion with a Heading payload as HTML', () => {
      const heading = makeHeading(chance.word(), 1);
      const sugg = makeSymbolSuggestion(heading, SymbolType.Heading, file);
      mockChooser.values = [sugg];
      mockChooser.suggestions = [mockSuggParentEl];
      mockChooser.selectedItem = 0;

      sut.toggleMarkdownContentRendering(null, null);

      // Verify shouldRenderSymbolAsHTML was called with SymbolType.Heading
      expect(config.shouldRenderSymbolAsHTML).toHaveBeenCalledWith(SymbolType.Heading);

      // Verify renderSymbolContent was called with the SymbolInfo from the suggestion
      expect(renderSymbolContentSpy).toHaveBeenCalledWith(
        mockApp,
        config,
        mockTitleEl,
        sugg.item, // SymbolSuggestion.item is already a SymbolInfo
        file,
        sugg.match,
        true, // shouldRenderAsHTML is true when .qsp-rendered-container doesn't exist
      );
    });

    it('should toggle the rendering from HTML to raw text', () => {
      const heading = makeHeading(chance.word(), 1);
      const sugg = makeHeadingSuggestion(heading, file, null);
      mockChooser.values = [sugg];
      mockChooser.suggestions = [mockSuggParentEl];
      mockChooser.selectedItem = 0;

      // Return a non-empty array here to indicate that the suggestion is currently
      // being displayed as HTML and therefore should be toggled to raw text
      mockTitleEl.findAll
        .calledWith('.qsp-rendered-container')
        .mockReturnValueOnce([mock<HTMLElement>()]);

      sut.toggleMarkdownContentRendering(null, null);

      // Verify shouldRenderSymbolAsHTML was called with SymbolType.Heading
      expect(config.shouldRenderSymbolAsHTML).toHaveBeenCalledWith(SymbolType.Heading);

      // Verify renderSymbolContent was called with renderAsHTMLOverride = false
      const expectedSymbolInfo: SymbolInfo = {
        type: 'symbolInfo',
        symbol: heading,
        symbolType: SymbolType.Heading,
      };
      expect(renderSymbolContentSpy).toHaveBeenCalledWith(
        mockApp,
        config,
        mockTitleEl,
        expectedSymbolInfo,
        file,
        sugg.match,
        false, // shouldRenderAsHTML is false when .qsp-rendered-container exists
      );
    });

    it('should toggle the rendering from raw text to HTML', () => {
      const heading = makeHeading(chance.word(), 1);
      const sugg = makeHeadingSuggestion(heading, file, null);
      mockChooser.values = [sugg];
      mockChooser.suggestions = [mockSuggParentEl];
      mockChooser.selectedItem = 0;

      // Return an empty array here to indicate that the suggestion is currently
      // being displayed as raw text and should be toggled to HTML
      mockTitleEl.findAll.calledWith('.qsp-rendered-container').mockReturnValueOnce([]);

      sut.toggleMarkdownContentRendering(null, null);

      // Verify shouldRenderSymbolAsHTML was called with SymbolType.Heading
      expect(config.shouldRenderSymbolAsHTML).toHaveBeenCalledWith(SymbolType.Heading);

      // Verify renderSymbolContent was called with renderAsHTMLOverride = true
      const expectedSymbolInfo: SymbolInfo = {
        type: 'symbolInfo',
        symbol: heading,
        symbolType: SymbolType.Heading,
      };
      expect(renderSymbolContentSpy).toHaveBeenCalledWith(
        mockApp,
        config,
        mockTitleEl,
        expectedSymbolInfo,
        file,
        sugg.match,
        true, // shouldRenderAsHTML is true when .qsp-rendered-container doesn't exist
      );
    });
  });

  describe('Open file in default app', () => {
    let sut: SwitcherPlusKeymap;
    const mockFile = new TFile();
    let mockFileSugg: MockProxy<FileSuggestion>;

    beforeAll(() => {
      mockFileSugg = makeFileSuggestion(mockFile);

      const mockChooserLocal = mock<Chooser<FileSuggestion>>({
        values: [mockFileSugg],
        selectedItem: 0,
      });

      sut = new SwitcherPlusKeymap(
        mockApp,
        mockScope,
        mockChooserLocal,
        mockModal,
        config,
      );
    });

    afterEach(() => {
      mockApp.openWithDefaultApp.mockClear();
    });

    it('should open a file in the default system registered app', () => {
      mockApp.openWithDefaultApp.mockResolvedValueOnce(null);

      sut.openDefaultApp(null, null);

      expect(mockApp.openWithDefaultApp).toHaveBeenCalledWith(mockFile.path);
    });

    test('file extensions that have been excluded should not be opened in the default app', () => {
      config.openDefaultApp.excludeFileExtensions.push(mockFile.extension);

      sut.openDefaultApp(null, null);

      expect(mockApp.openWithDefaultApp).not.toHaveBeenCalled();

      config.openDefaultApp.excludeFileExtensions.pop();
    });

    it('should route open-default-app failures through notifyError', async () => {
      const notifyErrorSpy = jest.spyOn(Utils, 'notifyError').mockReturnValueOnce();

      const errorMsg = 'openDefaultApp unit test error';
      const rejectedPromise = Promise.reject(new Error(errorMsg));
      mockApp.openWithDefaultApp.mockReturnValueOnce(rejectedPromise);

      sut.openDefaultApp(null, null);

      await expect(rejectedPromise).rejects.toBeTruthy();
      expect(notifyErrorSpy).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({ message: errorMsg }),
      );

      notifyErrorSpy.mockRestore();
    });
  });

  describe('Facet hash caching', () => {
    let sut: SwitcherPlusKeymap;
    const mockInstructionsEl = mock<HTMLElement>();

    beforeAll(() => {
      mockModalEl.find.calledWith(selector).mockReturnValue(mockInstructionsEl);
    });

    beforeEach(() => {
      // Ensure renderMarkdownContentInSuggestions is set (may be null from prior test cleanup)
      mockConfig.renderMarkdownContentInSuggestions = {
        isEnabled: false,
        renderHeadings: false,
        renderLinks: false,
        renderTags: false,
        renderCallouts: false,
        toggleContentRenderingKeys: null,
      };

      sut = new SwitcherPlusKeymap(
        mockApp,
        mockScope,
        mockChooser,
        mockModal,
        mockConfig,
      );

      mockReset(mockInstructionsEl);
      mockReset(mockScope);
      mockScope.keys = [];

      mockClear(mockModalEl);
      mockClear(mockModal);
      mockClear(mockInstructionsContainerEl);
      mockClear(mockInstructionEl);
      mockClear(createInstructionElFn);
      mockClear(createInstructionsContainerElFn);
    });

    it('should unregister and re-register facet keys when facet list changes', () => {
      const facetA = mock<Facet>({
        id: 'a',
        isActive: true,
        modifiers: undefined,
        key: null,
      });
      const facetB = mock<Facet>({
        id: 'b',
        isActive: false,
        modifiers: undefined,
        key: null,
      });
      const facetSettings = mock<FacetSettingsData>({
        modifiers: ['Alt'],
        keyList: ['1', '2'],
        resetKey: 'r',
        resetModifiers: ['Alt'],
      });

      const keymapConfig1 = mock<KeymapConfig>({
        mode: Mode.HeadingsList,
        facets: {
          facetList: [facetA],
          facetSettings,
          onToggleFacet: mockFn(),
        },
      });

      const unregisterKeysSpy = jest.spyOn(sut, 'unregisterKeys').mockReturnValue([]);
      const registerFacetSpy = jest.spyOn(sut, 'registerFacetBinding').mockReturnValue();

      // First call - facets are new, should register
      sut.updateKeymapForMode(keymapConfig1);
      expect(registerFacetSpy).toHaveBeenCalledWith(mockScope, keymapConfig1);

      registerFacetSpy.mockClear();
      unregisterKeysSpy.mockClear();

      // Second call with different facet list
      const keymapConfig2 = mock<KeymapConfig>({
        mode: Mode.HeadingsList,
        facets: {
          facetList: [facetA, facetB],
          facetSettings,
          onToggleFacet: mockFn(),
        },
      });

      sut.updateKeymapForMode(keymapConfig2);
      expect(registerFacetSpy).toHaveBeenCalledWith(mockScope, keymapConfig2);

      unregisterKeysSpy.mockRestore();
      registerFacetSpy.mockRestore();
    });

    it('should skip facet unregister/register when facet hash is unchanged', () => {
      const facetA = mock<Facet>({
        id: 'a',
        isActive: true,
        modifiers: undefined,
        key: null,
      });
      const facetSettings = mock<FacetSettingsData>({
        modifiers: ['Alt'],
        keyList: ['1'],
        resetKey: 'r',
        resetModifiers: ['Alt'],
      });

      const keymapConfig = mock<KeymapConfig>({
        mode: Mode.HeadingsList,
        facets: {
          facetList: [facetA],
          facetSettings,
          onToggleFacet: mockFn(),
        },
      });

      const unregisterKeysSpy = jest.spyOn(sut, 'unregisterKeys').mockReturnValue([]);
      const registerFacetSpy = jest.spyOn(sut, 'registerFacetBinding').mockReturnValue();

      // First call - should register
      sut.updateKeymapForMode(keymapConfig);
      expect(registerFacetSpy).toHaveBeenCalledTimes(1);

      // Simulate that facetKeysInfo was populated by registerFacetBinding
      sut.facetKeysInfo.push({
        facet: facetA,
        command: '1',
        purpose: 'test',
        modifiers: ['Alt'],
        key: '1',
      });

      registerFacetSpy.mockClear();
      unregisterKeysSpy.mockClear();

      // Second call with same facets - should NOT unregister facet keys or re-register
      sut.updateKeymapForMode(keymapConfig);
      // unregisterKeys is called once for customKeymaps but NOT for facetKeysInfo
      expect(unregisterKeysSpy).not.toHaveBeenCalledWith(mockScope, sut.facetKeysInfo);
      expect(registerFacetSpy).not.toHaveBeenCalled();

      unregisterKeysSpy.mockRestore();
      registerFacetSpy.mockRestore();
    });

    it('should invoke the latest onToggleFacet when facet keys are kept across updates', () => {
      const facetA = mock<Facet>({
        id: 'a',
        label: 'a',
        isActive: false,
        modifiers: undefined,
        key: null,
      });
      const facetSettings = mock<FacetSettingsData>({
        modifiers: ['Alt'],
        keyList: ['1'],
        resetKey: 'r',
        resetModifiers: ['Alt'],
      });
      const makeConfig = () =>
        mock<KeymapConfig>({
          mode: Mode.HeadingsList,
          facets: {
            facetList: [facetA],
            facetSettings,
            onToggleFacet: mockFn(),
          },
        });

      // First update registers the facet keys, the second leaves them in place
      // because the facet hash is unchanged
      const keymapConfig1 = makeConfig();
      const keymapConfig2 = makeConfig();
      sut.updateKeymapForMode(keymapConfig1);
      sut.updateKeymapForMode(keymapConfig2);

      const facetKeyListener = mockScope.register.mock.calls.find(
        ([, key]) => key === '1',
      )[2];

      facetKeyListener(null, null);

      expect(keymapConfig1.facets.onToggleFacet).not.toHaveBeenCalled();
      expect(keymapConfig2.facets.onToggleFacet).toHaveBeenCalledWith([facetA], false);
    });

    it('should rebuild facet keys when isActive state changes', () => {
      const facetA = mock<Facet>({
        id: 'a',
        isActive: false,
        modifiers: undefined,
        key: null,
      });
      const facetSettings = mock<FacetSettingsData>({
        modifiers: ['Alt'],
        keyList: ['1'],
        resetKey: 'r',
        resetModifiers: ['Alt'],
      });

      const keymapConfig1 = mock<KeymapConfig>({
        mode: Mode.HeadingsList,
        facets: {
          facetList: [facetA],
          facetSettings,
          onToggleFacet: mockFn(),
        },
      });

      const unregisterKeysSpy = jest.spyOn(sut, 'unregisterKeys').mockReturnValue([]);
      const registerFacetSpy = jest.spyOn(sut, 'registerFacetBinding').mockReturnValue();

      // First call
      sut.updateKeymapForMode(keymapConfig1);
      expect(registerFacetSpy).toHaveBeenCalledTimes(1);

      // Simulate that facetKeysInfo was populated
      sut.facetKeysInfo.push({
        facet: facetA,
        command: '1',
        purpose: 'test',
        modifiers: ['Alt'],
        key: '1',
      });

      registerFacetSpy.mockClear();

      // Change isActive state
      const facetAActive = mock<Facet>({
        id: 'a',
        isActive: true,
        modifiers: undefined,
        key: null,
      });
      const keymapConfig2 = mock<KeymapConfig>({
        mode: Mode.HeadingsList,
        facets: {
          facetList: [facetAActive],
          facetSettings,
          onToggleFacet: mockFn(),
        },
      });

      sut.updateKeymapForMode(keymapConfig2);
      expect(registerFacetSpy).toHaveBeenCalledTimes(1);

      unregisterKeysSpy.mockRestore();
      registerFacetSpy.mockRestore();
    });

    it('should reset facet hash when isOpen is set to false', () => {
      const facetA = mock<Facet>({
        id: 'a',
        isActive: true,
        modifiers: undefined,
        key: null,
      });
      const facetSettings = mock<FacetSettingsData>({
        modifiers: ['Alt'],
        keyList: ['1'],
        resetKey: 'r',
        resetModifiers: ['Alt'],
      });

      const keymapConfig = mock<KeymapConfig>({
        mode: Mode.HeadingsList,
        facets: {
          facetList: [facetA],
          facetSettings,
          onToggleFacet: mockFn(),
        },
      });

      const unregisterKeysSpy = jest.spyOn(sut, 'unregisterKeys').mockReturnValue([]);
      const registerFacetSpy = jest.spyOn(sut, 'registerFacetBinding').mockReturnValue();

      // First call - registers facets
      sut.updateKeymapForMode(keymapConfig);
      expect(registerFacetSpy).toHaveBeenCalledTimes(1);

      // Simulate that facetKeysInfo was populated
      sut.facetKeysInfo.push({
        facet: facetA,
        command: '1',
        purpose: 'test',
        modifiers: ['Alt'],
        key: '1',
      });

      registerFacetSpy.mockClear();

      // Same config again - should skip
      sut.updateKeymapForMode(keymapConfig);
      expect(registerFacetSpy).not.toHaveBeenCalled();

      registerFacetSpy.mockClear();

      // Simulate close
      sut.isOpen = false;

      // Same config again after close - should re-register because hash was reset
      sut.updateKeymapForMode(keymapConfig);
      expect(registerFacetSpy).toHaveBeenCalledTimes(1);

      unregisterKeysSpy.mockRestore();
      registerFacetSpy.mockRestore();
    });

    it('should not reset facet hash when isOpen is set to true', () => {
      const facetA = mock<Facet>({
        id: 'a',
        isActive: true,
        modifiers: undefined,
        key: null,
      });
      const facetSettings = mock<FacetSettingsData>({
        modifiers: ['Alt'],
        keyList: ['1'],
        resetKey: 'r',
        resetModifiers: ['Alt'],
      });

      const keymapConfig = mock<KeymapConfig>({
        mode: Mode.HeadingsList,
        facets: {
          facetList: [facetA],
          facetSettings,
          onToggleFacet: mockFn(),
        },
      });

      const unregisterKeysSpy = jest.spyOn(sut, 'unregisterKeys').mockReturnValue([]);
      const registerFacetSpy = jest.spyOn(sut, 'registerFacetBinding').mockReturnValue();

      // First call - registers facets
      sut.updateKeymapForMode(keymapConfig);

      // Simulate that facetKeysInfo was populated
      sut.facetKeysInfo.push({
        facet: facetA,
        command: '1',
        purpose: 'test',
        modifiers: ['Alt'],
        key: '1',
      });

      registerFacetSpy.mockClear();

      // Set isOpen to true - should NOT reset hash
      sut.isOpen = true;

      // Same config again - should skip since hash wasn't reset
      sut.updateKeymapForMode(keymapConfig);
      expect(registerFacetSpy).not.toHaveBeenCalled();

      unregisterKeysSpy.mockRestore();
      registerFacetSpy.mockRestore();
    });
  });

  describe('saveCurrentAndOpenSelectedWorkspace', () => {
    let sut: SwitcherPlusKeymap;
    let mockWorkspaceSugg: MockProxy<WorkspaceSuggestion>;
    let mockWorkspacesPlugin: MockProxy<WorkspacesPluginInstance>;
    let mockChooserLocal: MockProxy<Chooser<WorkspaceSuggestion>>;

    beforeAll(() => {
      mockWorkspaceSugg = mock<WorkspaceSuggestion>({
        item: { id: 'workspaceId' },
      });

      mockChooserLocal = mock<Chooser<WorkspaceSuggestion>>({
        values: [mockWorkspaceSugg],
        selectedItem: 0,
      });

      mockWorkspacesPlugin = mock<WorkspacesPluginInstance>();
      jest
        .spyOn(WorkspaceHandler, 'getEnabledWorkspacesPluginInstance')
        .mockReturnValue(mockWorkspacesPlugin);

      sut = new SwitcherPlusKeymap(
        mockApp,
        mockScope,
        mockChooserLocal,
        mockModal,
        config,
      );
    });

    it('should save the current workspace, load the selected one, and close the modal', () => {
      sut.saveCurrentAndOpenSelectedWorkspace();

      expect(mockWorkspacesPlugin.saveWorkspace).toHaveBeenCalled();
      expect(mockWorkspacesPlugin.loadWorkspace).toHaveBeenCalledWith('workspaceId');
      expect(mockModal.close).toHaveBeenCalled();
    });

    it('should not do anything if there is no suggestion', () => {
      mockClear(mockWorkspacesPlugin);
      mockClear(mockModal);
      mockChooserLocal.values = [];
      sut.saveCurrentAndOpenSelectedWorkspace();

      expect(mockWorkspacesPlugin.saveWorkspace).not.toHaveBeenCalled();
      expect(mockWorkspacesPlugin.loadWorkspace).not.toHaveBeenCalled();
      expect(mockModal.close).not.toHaveBeenCalled();
    });

    it('should not do anything if the workspaces plugin is not enabled', () => {
      mockClear(mockWorkspacesPlugin);
      mockClear(mockModal);
      jest
        .spyOn(WorkspaceHandler, 'getEnabledWorkspacesPluginInstance')
        .mockReturnValueOnce(null);
      sut.saveCurrentAndOpenSelectedWorkspace();

      expect(mockWorkspacesPlugin.saveWorkspace).not.toHaveBeenCalled();
      expect(mockWorkspacesPlugin.loadWorkspace).not.toHaveBeenCalled();
      expect(mockModal.close).not.toHaveBeenCalled();
    });
  });
});
