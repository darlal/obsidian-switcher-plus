import SwitcherPlusPlugin from 'src/main';
import { SwitcherPlusModal, HandlerRegistry, ModeHandler } from 'src/switcherPlus';
import * as Utils from 'src/utils/utils';
import { mock, mockClear, MockProxy } from 'jest-mock-extended';
import { App, Chooser, QuickSwitcherPluginInstance, Scope } from 'obsidian';
import { Chance } from 'chance';
import { SwitcherPlusSettings } from 'src/settings';
import {
  AnySuggestion,
  Mode,
  SwitcherPlus,
  EditorSuggestion,
  SessionOpts,
} from 'src/types';

jest.mock('src/switcherPlus/switcherPlusKeymap');

const chance = new Chance();
const mockChooser = mock<Chooser<AnySuggestion>>();
const mockScope = mock<Scope>({ keys: [] });
const mockModalEl = mock<HTMLElement>({
  createDiv: jest.fn(),
});

class MockSystemSwitcherModal {
  protected chooser: Chooser<AnySuggestion>;
  scope: Scope;
  modalEl: HTMLElement;
  inputEl: HTMLInputElement;

  app: App;

  constructor(app: App) {
    this.app = app;
    this.chooser = mockChooser;
    this.scope = mockScope;
    this.modalEl = mockModalEl;
  }
  updateSuggestions(): void {
    /* noop */
  }
  renderSuggestion(_value: AnySuggestion, _el: HTMLElement): void {
    /* noop */
  }
  getSuggestions(_input: string): AnySuggestion[] {
    throw new Error('Not implemented');
  }
  onChooseSuggestion(_item: AnySuggestion, _evt: MouseEvent | KeyboardEvent): void {
    /* noop */
  }
  open(): void {
    this.updateSuggestions();
  }
  onOpen(): void {
    /* noop */
  }
  onClose(): void {
    /* noop */
  }
}

describe('switcherPlus', () => {
  let mockApp: MockProxy<App>;
  let mockPlugin: MockProxy<SwitcherPlusPlugin>;

  // mock version of the built in system Switcher plugin instance
  // QuickSwitcherModal is the Class that SwitcherPlus inherits from, so set
  // that to the mock class from above
  const mockSystemSwitcherPluginInstance = mock<QuickSwitcherPluginInstance>({
    QuickSwitcherModal: MockSystemSwitcherModal,
  });

  // Spy on the utility that retrieves the builtin switcher plugin instance.
  // Set up in beforeAll because the inner describe's beforeAll calls
  // createSwitcherPlus(), which needs this spy active. Default return value
  // is the mocked plugin instance; tests override per-call as needed.
  let getSystemSwitcherInstanceSpy: jest.SpyInstance;

  beforeAll(() => {
    getSystemSwitcherInstanceSpy = jest
      .spyOn(Utils, 'getSystemSwitcherInstance')
      .mockReturnValue(mockSystemSwitcherPluginInstance);

    mockApp = mock<App>();
    mockPlugin = mock<SwitcherPlusPlugin>({ app: mockApp });

    const config = new SwitcherPlusSettings(mockPlugin);
    mockPlugin.options = config;

    // Disable these two setting so that state isn't store between tests
    config.preserveCommandPaletteLastInput = false;
    config.preserveQuickSwitcherLastInput = false;
  });

  afterAll(() => {
    getSystemSwitcherInstanceSpy.mockRestore();
  });

  describe('SwitcherPlusModal.create', () => {
    it('should route startup failures through logError when the builtin QuickSwitcherModal is not accessible', () => {
      const logErrorSpy = jest.spyOn(Utils, 'logError').mockReturnValueOnce();

      getSystemSwitcherInstanceSpy.mockReturnValueOnce(null);

      const result = SwitcherPlusModal.create(mockApp, mockPlugin);

      expect(result).toBeNull();
      expect(getSystemSwitcherInstanceSpy).toHaveBeenCalledWith(mockApp);
      expect(logErrorSpy).toHaveBeenCalledWith(
        expect.stringContaining(
          'Unable to extend system switcher. Plugin UI will not be loaded.',
        ),
      );

      logErrorSpy.mockRestore();
    });

    it('should return an instance of a class that implements SwitcherPlus', () => {
      const result = SwitcherPlusModal.create(mockApp, mockPlugin);

      // todo: more thorough checking needed here
      expect(result).not.toBeFalsy();
      expect(getSystemSwitcherInstanceSpy).toHaveBeenLastCalledWith(mockApp);
    });
  });

  describe('createAndOpen', () => {
    beforeEach(() => {
      mockPlugin.activeModal = null;
    });

    it('should return true and call openInMode when system switcher is available', () => {
      const mockModal = mock<SwitcherPlus>();
      const createSpy = jest
        .spyOn(SwitcherPlusModal, 'create')
        .mockReturnValue(mockModal);

      const result = SwitcherPlusModal.createAndOpen(
        mockApp,
        mockPlugin,
        Mode.EditorList,
      );

      expect(result).toBe(true);
      expect(createSpy).toHaveBeenCalledWith(mockApp, mockPlugin);
      expect(mockModal.openInMode).toHaveBeenCalledWith({ mode: Mode.EditorList });

      createSpy.mockRestore();
    });

    it('should pass sessionOpts to openInMode when provided', () => {
      const mockModal = mock<SwitcherPlus>();
      const createSpy = jest
        .spyOn(SwitcherPlusModal, 'create')
        .mockReturnValue(mockModal);
      const sessionOpts = { useActiveEditorAsSource: true };

      SwitcherPlusModal.createAndOpen(mockApp, mockPlugin, Mode.SymbolList, sessionOpts);

      expect(mockModal.openInMode).toHaveBeenCalledWith({
        mode: Mode.SymbolList,
        useActiveEditorAsSource: true,
      });

      createSpy.mockRestore();
    });

    it('should return false when system switcher is unavailable', () => {
      const createSpy = jest.spyOn(SwitcherPlusModal, 'create').mockReturnValue(null);

      const result = SwitcherPlusModal.createAndOpen(mockApp, mockPlugin, Mode.Standard);

      expect(result).toBe(false);

      createSpy.mockRestore();
    });

    it('should reuse the open modal instead of creating a new one', () => {
      const openModal = mock<SwitcherPlus>({ isOpen: true });
      mockPlugin.activeModal = openModal;
      const createSpy = jest.spyOn(SwitcherPlusModal, 'create');
      const sessionOpts = { useActiveEditorAsSource: chance.bool() };

      const result = SwitcherPlusModal.createAndOpen(
        mockApp,
        mockPlugin,
        Mode.SymbolList,
        sessionOpts,
      );

      expect(result).toBe(true);
      expect(createSpy).not.toHaveBeenCalled();
      expect(openModal.openInMode).toHaveBeenCalledWith({
        mode: Mode.SymbolList,
        ...sessionOpts,
      });

      createSpy.mockRestore();
    });

    it('should create a new modal when the tracked modal is closed', () => {
      const closedModal = mock<SwitcherPlus>({ isOpen: false });
      const newModal = mock<SwitcherPlus>();
      mockPlugin.activeModal = closedModal;
      const createSpy = jest.spyOn(SwitcherPlusModal, 'create').mockReturnValue(newModal);

      SwitcherPlusModal.createAndOpen(mockApp, mockPlugin, Mode.EditorList);

      expect(createSpy).toHaveBeenCalledWith(mockApp, mockPlugin);
      expect(newModal.openInMode).toHaveBeenCalledWith({ mode: Mode.EditorList });
      expect(closedModal.openInMode).not.toHaveBeenCalled();
      expect(mockPlugin.activeModal).toBe(newModal);

      createSpy.mockRestore();
    });

    it('should record the opened modal on the plugin', () => {
      const newModal = mock<SwitcherPlus>();
      const createSpy = jest.spyOn(SwitcherPlusModal, 'create').mockReturnValue(newModal);

      SwitcherPlusModal.createAndOpen(mockApp, mockPlugin, Mode.HeadingsList);

      expect(mockPlugin.activeModal).toBe(newModal);

      createSpy.mockRestore();
    });

    it('should leave the tracked modal unchanged when system switcher is unavailable', () => {
      const createSpy = jest.spyOn(SwitcherPlusModal, 'create').mockReturnValue(null);

      const result = SwitcherPlusModal.createAndOpen(mockApp, mockPlugin, Mode.Standard);

      expect(result).toBe(false);
      expect(mockPlugin.activeModal).toBeNull();

      createSpy.mockRestore();
    });
  });

  describe('SwitcherPlusModal', () => {
    let sut: SwitcherPlus;

    beforeAll(() => {
      HandlerRegistry.reset();
      sut = SwitcherPlusModal.create(mockApp, mockPlugin);
    });

    test('openInMode() should forward to ModeHandler and  call super.Open()', () => {
      const opts = mock<SessionOpts>({ mode: Mode.EditorList });
      const setSessionOpenModeSpy = jest.spyOn(
        ModeHandler.prototype,
        'setSessionOpenMode',
      );

      const superOpenSpy = jest
        .spyOn(MockSystemSwitcherModal.prototype, 'open')
        .mockReturnValueOnce();

      sut.openInMode(opts);

      expect(setSessionOpenModeSpy).toHaveBeenCalledWith(mockChooser, opts);
      expect(superOpenSpy).toHaveBeenCalled();

      setSessionOpenModeSpy.mockReset();
      superOpenSpy.mockRestore();
    });

    describe('openInMode when already open', () => {
      const sessionOpts: SessionOpts = { mode: Mode.HeadingsList };
      let isShowingModeSpy: jest.SpyInstance;
      let setSessionOpenModeSpy: jest.SpyInstance;
      let setInitialInputSpy: jest.SpyInstance;
      let mhUpdateSuggestionsSpy: jest.SpyInstance;
      let superOpenSpy: jest.SpyInstance;

      beforeEach(() => {
        (sut as unknown as { isOpen: boolean }).isOpen = true;
        sut.inputEl = mock<HTMLInputElement>({ value: chance.word() });

        isShowingModeSpy = jest.spyOn(ModeHandler.prototype, 'isShowingMode');
        setSessionOpenModeSpy = jest
          .spyOn(ModeHandler.prototype, 'setSessionOpenMode')
          .mockReturnValue();
        setInitialInputSpy = jest
          .spyOn(ModeHandler.prototype, 'setInitialInputForSession')
          .mockReturnValue();
        mhUpdateSuggestionsSpy = jest
          .spyOn(ModeHandler.prototype, 'updateSuggestions')
          .mockReturnValue(true);
        superOpenSpy = jest
          .spyOn(MockSystemSwitcherModal.prototype, 'open')
          .mockReturnValue();
      });

      afterEach(() => {
        (sut as unknown as { isOpen: boolean }).isOpen = false;
        isShowingModeSpy.mockRestore();
        setSessionOpenModeSpy.mockRestore();
        setInitialInputSpy.mockRestore();
        mhUpdateSuggestionsSpy.mockRestore();
        superOpenSpy.mockRestore();
      });

      it('should do nothing when the requested mode is already showing', () => {
        isShowingModeSpy.mockReturnValue(true);
        const inputText = sut.inputEl.value;

        sut.openInMode(sessionOpts);

        expect(isShowingModeSpy).toHaveBeenCalledWith(sessionOpts);
        expect(setSessionOpenModeSpy).not.toHaveBeenCalled();
        expect(superOpenSpy).not.toHaveBeenCalled();
        expect(sut.inputEl.value).toBe(inputText);
      });

      it('should switch to the requested mode in place without reopening the modal', () => {
        isShowingModeSpy.mockReturnValue(false);

        sut.openInMode(sessionOpts);

        expect(setSessionOpenModeSpy).toHaveBeenCalledWith(mockChooser, sessionOpts);
        expect(setInitialInputSpy).toHaveBeenCalledWith(sut.inputEl);
        expect(mhUpdateSuggestionsSpy).toHaveBeenCalledWith(
          sut.inputEl.value,
          mockChooser,
          sut,
        );
        expect(superOpenSpy).not.toHaveBeenCalled();
      });

      it('should empty stale input before setting the initial input for the new mode', () => {
        isShowingModeSpy.mockReturnValue(false);
        let inputTextAtSetInitialInput: string;
        setInitialInputSpy.mockImplementation((inputEl: HTMLInputElement) => {
          inputTextAtSetInitialInput = inputEl.value;
        });

        sut.openInMode(sessionOpts);

        expect(inputTextAtSetInitialInput).toBe('');
      });
    });

    test('onOpen() should forward to ModeHandler and call super.onOpen()', () => {
      const mhOnOpenSpy = jest.spyOn(ModeHandler.prototype, 'onOpen').mockReturnValue();

      const superOnOpenSpy = jest.spyOn(MockSystemSwitcherModal.prototype, 'onOpen');

      void sut.onOpen();

      expect(mhOnOpenSpy).toHaveBeenCalled();
      expect(superOnOpenSpy).toHaveBeenCalled();

      mhOnOpenSpy.mockReset();
      superOnOpenSpy.mockRestore();
    });

    test('onClose() should forward to ModeHandler and call super.onClose()', () => {
      const mhOnCloseSpy = jest.spyOn(ModeHandler.prototype, 'onClose');

      const superOnCloseSpy = jest.spyOn(MockSystemSwitcherModal.prototype, 'onClose');

      sut.onClose();

      expect(mhOnCloseSpy).toHaveBeenCalled();
      expect(superOnCloseSpy).toHaveBeenCalled();

      mhOnCloseSpy.mockReset();
      superOnCloseSpy.mockRestore();
    });

    describe('onClose releasing the active modal', () => {
      afterEach(() => {
        mockPlugin.activeModal = null;
      });

      it('should clear plugin.activeModal when it is this modal', () => {
        mockPlugin.activeModal = sut;

        sut.onClose();

        expect(mockPlugin.activeModal).toBeNull();
      });

      it('should leave plugin.activeModal alone when it is a different modal', () => {
        const newerModal = mock<SwitcherPlus>();
        mockPlugin.activeModal = newerModal;

        sut.onClose();

        expect(mockPlugin.activeModal).toBe(newerModal);
      });
    });

    it('should forward to ModeHandler to get suggestions', () => {
      const insertCmdStringSpy = jest
        .spyOn(ModeHandler.prototype, 'setInitialInputForSession')
        .mockReturnValueOnce();

      const mhUpdateSuggestionsSpy = jest
        .spyOn(ModeHandler.prototype, 'updateSuggestions')
        .mockReturnValue(true); // true to signify that ModeHandler handled it

      const superUpdateSuggestionsSpy = jest.spyOn(
        MockSystemSwitcherModal.prototype,
        'updateSuggestions',
      );

      const inputText = 'foo';
      const mockInputEl = mock<HTMLInputElement>({ value: inputText });
      sut.inputEl = mockInputEl;

      // internally calls updateSuggestions()
      sut.open();

      expect(insertCmdStringSpy).toHaveBeenCalledWith(mockInputEl);
      expect(mhUpdateSuggestionsSpy).toHaveBeenCalledWith(inputText, mockChooser, sut);

      // expect to not get called because ModeHandler should have handled it
      expect(superUpdateSuggestionsSpy).not.toHaveBeenCalled();

      insertCmdStringSpy.mockReset();
      mhUpdateSuggestionsSpy.mockReset();
      superUpdateSuggestionsSpy.mockRestore();
      mockClear(sut.inputEl);
    });

    it('should forward to builtin system switcher if not handled by Modehandler', () => {
      const insertCmdStringSpy = jest.spyOn(
        ModeHandler.prototype,
        'setInitialInputForSession',
      );

      const mhUpdateSuggestionsSpy = jest
        .spyOn(ModeHandler.prototype, 'updateSuggestions')
        .mockReturnValue(false); // false to signify that ModeHandler did not handled it

      const superUpdateSuggestionsSpy = jest.spyOn(
        MockSystemSwitcherModal.prototype,
        'updateSuggestions',
      );

      const inputText = 'foo';
      const mockInputEl = mock<HTMLInputElement>({ value: inputText });
      sut.inputEl = mockInputEl;

      // internally calls updateSuggestions()
      sut.open();

      expect(insertCmdStringSpy).toHaveBeenCalledWith(mockInputEl);
      expect(mhUpdateSuggestionsSpy).toHaveBeenCalledWith(inputText, mockChooser, sut);

      // expect to get called because ModeHandler did not handle it
      expect(superUpdateSuggestionsSpy).toHaveBeenCalled();

      insertCmdStringSpy.mockReset();
      mhUpdateSuggestionsSpy.mockReset();
      superUpdateSuggestionsSpy.mockRestore();
      mockClear(sut.inputEl);
    });

    test('onChooseSuggestion() should forward to ModeHandler', () => {
      const mhOnChooseSuggestionSpy = jest
        .spyOn(ModeHandler.prototype, 'onChooseSuggestion')
        .mockReturnValue(true); // true to signify that ModeHandler handled it

      const superOnChooseSuggestionSpy = jest.spyOn(
        MockSystemSwitcherModal.prototype,
        'onChooseSuggestion',
      );

      const mockSugg = mock<EditorSuggestion>();
      const mockEvt = mock<MouseEvent>();

      sut.onChooseSuggestion(mockSugg, mockEvt);

      expect(mhOnChooseSuggestionSpy).toHaveBeenCalledWith(mockSugg, mockEvt);

      // expect to not get called because ModeHandler should have handled it
      expect(superOnChooseSuggestionSpy).not.toHaveBeenCalled();

      mhOnChooseSuggestionSpy.mockReset();
      superOnChooseSuggestionSpy.mockRestore();
    });

    test('onChooseSuggestion() should forward to builtin system switcher if not handled by ModeHandler', () => {
      const mhOnChooseSuggestionSpy = jest
        .spyOn(ModeHandler.prototype, 'onChooseSuggestion')
        .mockReturnValue(false); // false to signify that ModeHandler did not handled it

      const superOnChooseSuggestionSpy = jest.spyOn(
        MockSystemSwitcherModal.prototype,
        'onChooseSuggestion',
      );

      const mockSugg = mock<EditorSuggestion>();
      const mockEvt = mock<MouseEvent>();

      sut.onChooseSuggestion(mockSugg, mockEvt);

      expect(mhOnChooseSuggestionSpy).toHaveBeenCalledWith(mockSugg, mockEvt);

      // expect to get called because ModeHandler did not handle it
      expect(superOnChooseSuggestionSpy).toHaveBeenCalledWith(mockSugg, mockEvt);

      mhOnChooseSuggestionSpy.mockReset();
      superOnChooseSuggestionSpy.mockRestore();
    });

    test('renderSuggestion() should forward to ModeHandler', () => {
      const mhRenderSuggestionSpy = jest
        .spyOn(ModeHandler.prototype, 'renderSuggestion')
        .mockReturnValue(true); // true to signify that ModeHandler handled it

      const superRenderSuggestionSpy = jest.spyOn(
        MockSystemSwitcherModal.prototype,
        'renderSuggestion',
      );

      const mockSugg = mock<EditorSuggestion>();
      const mockEl = mock<HTMLElement>();

      sut.renderSuggestion(mockSugg, mockEl);

      expect(mhRenderSuggestionSpy).toHaveBeenCalledWith(mockSugg, mockEl);

      // expect to not get called because ModeHandler should have handled it
      expect(superRenderSuggestionSpy).not.toHaveBeenCalled();

      mhRenderSuggestionSpy.mockReset();
      superRenderSuggestionSpy.mockRestore();
    });

    test('renderSuggestion() should forward to builtin system switcher if not handled by ModeHandler', () => {
      const mhRenderSuggestionSpy = jest
        .spyOn(ModeHandler.prototype, 'renderSuggestion')
        .mockReturnValue(false); // false to signify that ModeHandler did not handled it

      const superRenderSuggestionSpy = jest.spyOn(
        MockSystemSwitcherModal.prototype,
        'renderSuggestion',
      );

      const mockSugg = mock<EditorSuggestion>();
      const mockEl = mock<HTMLElement>();

      sut.renderSuggestion(mockSugg, mockEl);

      expect(mhRenderSuggestionSpy).toHaveBeenCalledWith(mockSugg, mockEl);

      // expect to get called because ModeHandler did not handle it
      expect(superRenderSuggestionSpy).toHaveBeenCalledWith(mockSugg, mockEl);

      mhRenderSuggestionSpy.mockReset();
      superRenderSuggestionSpy.mockRestore();
    });

    test('getSuggestions() should hide files outside the vault from the builtin switcher', () => {
      const { workspace } = mockApp;
      const getRecentFiles = jest.fn(() => ['note.md', 'file://wsl.localhost/note.md']);
      workspace.getRecentFiles = getRecentFiles;

      let builtinRecentFiles: string[];
      const superGetSuggestionSpy = jest
        .spyOn(MockSystemSwitcherModal.prototype, 'getSuggestions')
        .mockImplementationOnce(() => {
          builtinRecentFiles = workspace.getRecentFiles(null);
          return [];
        });

      sut.getSuggestions('');

      expect(builtinRecentFiles).toEqual(['note.md']);
      expect(workspace.getRecentFiles).toBe(getRecentFiles);

      superGetSuggestionSpy.mockRestore();
    });

    test('getSuggestions() should retrieve parsed input from ModeHandler in standard mode', () => {
      const expectedInput = chance.word();
      const superGetSuggestionSpy = jest
        .spyOn(MockSystemSwitcherModal.prototype, 'getSuggestions')
        .mockReturnValueOnce(null);

      sut.getSuggestions(expectedInput);

      expect(superGetSuggestionSpy).toHaveBeenCalledWith(expectedInput);

      superGetSuggestionSpy.mockRestore();
    });
  });
});
