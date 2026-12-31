import { getSystemSwitcherInstance, logError } from 'src/utils';
import type SwitcherPlusPlugin from 'src/main';
import { Hotkey, QuickSwitcherOptions } from 'obsidian';
import { getFacetMap } from './facetConstants';
import { merge } from 'ts-deepmerge';
import { WritableKeys } from 'ts-essentials';
import {
  FacetSettingsData,
  FulltextSearchConfig,
  InsertLinkConfig,
  MatchPriorityData,
  MobileLauncherConfig,
  Mode,
  NavigationKeysConfig,
  OpenDefaultAppConfig,
  OpenInBackgroundConfig,
  PathDisplayFormat,
  QuickOpenConfig,
  RecentCommandDisplayOrder,
  RelationType,
  RenderMarkdownContentConfig,
  SettingsData,
  SymbolType,
  TagSource,
  TitleSource,
} from 'src/types';

type Indexable = Record<string, unknown>;

function isIndexable(value: unknown): value is Indexable {
  return value !== null && typeof value === 'object';
}

/**
 * Walks a dot separated path one segment at a time, starting at the settings facade
 * itself. Segment one therefore resolves through a SwitcherPlusSettings accessor rather
 * than the private data object, which matters because several accessors expose keys that
 * loadSettings merges into the defaults; reading data directly would return undefined for
 * users whose saved file predates a key. Nested getters return live references into the
 * underlying data, so later segments are plain property lookups and a write through the
 * resolved parent mutates the stored data.
 * @param  {SwitcherPlusSettings} root
 * @param  {string[]} parts
 * @returns unknown the value at the path, or undefined if the path does not resolve
 */
function resolvePath(root: SwitcherPlusSettings, parts: string[]): unknown {
  let cursor: unknown = root;

  for (const part of parts) {
    if (!isIndexable(cursor)) {
      return undefined;
    }

    cursor = cursor[part];
  }

  return cursor;
}

/**
 * The literal dot-notation paths a declarative settings control may bind to, for settings
 * nested inside a config object rather than exposed as a top level accessor. Declared as
 * a value rather than a type so that tests can walk the same list the type is built from.
 */
export const NESTED_CONTROL_KEYS = [
  'matchPriorityAdjustments.isEnabled',
  'quickFilters.shouldResetActiveFacets',
  'quickOpen.isEnabled',
  'insertLinkInEditor.useBasenameAsAlias',
  'insertLinkInEditor.useHeadingAsAlias',
  'renderMarkdownContentInSuggestions.isEnabled',
  'renderMarkdownContentInSuggestions.renderHeadings',
  'renderMarkdownContentInSuggestions.renderLinks',
  'renderMarkdownContentInSuggestions.renderTags',
  'renderMarkdownContentInSuggestions.renderCallouts',
] as const;

/**
 * Every nested dot path, the literal ones above plus the two whose final segments are
 * keyed dynamically and so cannot be enumerated as literals.
 */
type NestedControlKey =
  | (typeof NESTED_CONTROL_KEYS)[number]
  | `matchPriorityAdjustments.${'adjustments' | 'fileExtAdjustments'}.${string}.value`
  // CanvasNode and BaseView name the file format a symbol came out of, not a kind of
  // symbol within it, so they have no stored key and binding a control to one would read
  // undefined.
  | `enabledSymbolTypes.${Exclude<
      SymbolType,
      SymbolType.CanvasNode | SymbolType.BaseView
    >}`;

/**
 * Every key a declarative `control` definition is allowed to bind to. Passed as
 * the K type parameter to SettingDefinitionItem so that a typo in a control key
 * fails to compile.
 */
export type SettingsControlKey = WritableKeys<SwitcherPlusSettings> | NestedControlKey;

export class SwitcherPlusSettings {
  private readonly data: SettingsData;

  static get defaults(): SettingsData {
    const enabledSymbolTypes = {} as Record<SymbolType, boolean>;
    enabledSymbolTypes[SymbolType.Link] = true;
    enabledSymbolTypes[SymbolType.Embed] = true;
    enabledSymbolTypes[SymbolType.Tag] = true;
    enabledSymbolTypes[SymbolType.Heading] = true;
    enabledSymbolTypes[SymbolType.Callout] = true;

    return {
      version: '2.0.0',
      onOpenPreferNewTab: true,
      alwaysNewTabForSymbols: false,
      useActiveTabForSymbolsOnMobile: false,
      symbolsInLineOrder: true,
      editorListCommand: 'edt ',
      symbolListCommand: '@',
      symbolListActiveEditorCommand: '$ ',
      workspaceListCommand: '+',
      headingsListCommand: '#',
      bookmarksListCommand: "'",
      commandListCommand: '>',
      recentCommandDisplayOrder: 'desc',
      maxRecentCommands: 25,
      vaultListCommand: 'vault ',
      relatedItemsListCommand: '~',
      relatedItemsListActiveEditorCommand: '^ ',
      shouldSearchHeadings: true,
      strictHeadingsOnly: false,
      searchAllHeadings: [1, 2, 3, 4, 5, 6],
      headingsSearchDebounceMilli: 250,
      excludeViewTypes: ['empty'],
      referenceViews: ['backlink', 'localgraph', 'outgoing-link', 'outline'],
      limit: 50,
      includeSidePanelViewTypes: ['backlink', 'image', 'markdown', 'pdf'],
      enabledSymbolTypes,
      selectNearestHeading: true,
      excludeFolders: [],
      excludeLinkSubTypes: 0,
      excludeRelatedFolders: [''],
      excludeOpenRelatedFiles: false,
      excludeObsidianIgnoredFiles: false,
      shouldSearchFilenames: false,
      shouldSearchBookmarks: false,
      shouldSearchRecentFiles: true,
      pathDisplayFormat: PathDisplayFormat.FolderWithFilename,
      hidePathIfRoot: true,
      enabledRelatedItems: Object.values(RelationType),
      showOptionalIndicatorIcons: true,
      isFileExtensionIndicatorsEnabled: true,
      excludeFileExtensionIndicators: ['md'],
      overrideStandardModeBehaviors: true,
      overrideStandardModeRendering: true,
      enabledRibbonCommands: [
        Mode[Mode.HeadingsList] as keyof typeof Mode,
        Mode[Mode.SymbolList] as keyof typeof Mode,
      ],
      fileExtAllowList: ['canvas'],
      matchPriorityAdjustments: {
        isEnabled: true,
        adjustments: {
          isOpenInEditor: { value: 0, label: 'Open items' },
          isBookmarked: { value: 0, label: 'Bookmarked items' },
          isRecent: { value: 0, label: 'Recent items' },
          isAttachment: { value: 0, label: 'Attachment file types' },
          file: { value: 0, label: 'Filenames' },
          alias: { value: 0, label: 'Aliases' },
          unresolved: { value: 0, label: 'Unresolved filenames' },
          h1: { value: 0, label: 'H₁ headings' },
          isAcronymMatch: { value: 0.5, label: 'Acronym matches' },
        },
        fileExtAdjustments: {
          canvas: { value: 0, label: 'Canvas files' },
        },
      },
      quickFilters: {
        resetKey: '0',
        keyList: ['1', '2', '3', '4', '5', '6', '7', '8', '9'],
        modifiers: ['Ctrl', 'Alt'],
        facetList: getFacetMap(),
        shouldResetActiveFacets: false,
        shouldShowFacetInstructions: true,
      },
      preserveCommandPaletteLastInput: false,
      preserveQuickSwitcherLastInput: false,
      shouldCloseModalOnBackspace: false,
      maxRecentFileSuggestionsOnInit: 25,
      orderEditorListByAccessTime: true,
      insertLinkInEditor: {
        isEnabled: true,
        keymap: {
          modifiers: ['Mod'],
          key: 'i',
          purpose: 'insert in editor',
        },
        insertableEditorTypes: ['markdown'],
        useBasenameAsAlias: true,
        useHeadingAsAlias: true,
      },
      removeDefaultTabBinding: true,
      navigationKeys: {
        nextKeys: [
          { modifiers: ['Ctrl'], key: 'n' },
          { modifiers: ['Ctrl'], key: 'j' },
        ],
        prevKeys: [
          { modifiers: ['Ctrl'], key: 'p' },
          { modifiers: ['Ctrl'], key: 'k' },
        ],
      },
      preferredSourceForTitle: 'H1',
      frontmatterTitleProperty: 'title',
      closeWhenEmptyKeys: [{ modifiers: null, key: 'Backspace' }],
      navigateToHotkeySelectorKeys: { modifiers: ['Ctrl', 'Shift'], key: 'h' },
      togglePinnedCommandKeys: { modifiers: ['Ctrl', 'Shift'], key: 'p' },
      escapeCmdChar: '!',
      mobileLauncher: {
        isEnabled: false,
        isMobileButtonEnabled: true,
        isEmptyTabButtonEnabled: true,
        modeString: Mode[Mode.HeadingsList],
        iconName: '',
        coreLauncherButtonIconSelector: 'span.clickable-icon',
        coreLauncherButtonSelector:
          '.mobile-navbar-action.mobile-navbar-action-quick-switcher',
      },
      showModeTriggerInstructions: true,
      renderMarkdownContentInSuggestions: {
        isEnabled: false,
        renderHeadings: false,
        renderLinks: false,
        renderTags: false,
        renderCallouts: false,
        toggleContentRenderingKeys: { modifiers: ['Shift', 'Ctrl'], key: 'm' },
      },
      quickOpen: {
        isEnabled: true,
        modifiers: ['Alt'],
        keyList: ['1', '2', '3', '4', '5', '6', '7', '8', '9'],
      },
      openDefaultApp: {
        isEnabled: true,
        openInDefaultAppKeys: { modifiers: ['Shift', 'Ctrl'], key: 'o' },
        excludeFileExtensions: [],
      },
      fulltextSearch: {
        isEnabled: true,
        searchKeys: { modifiers: ['Mod', 'Shift'], key: 'f' },
      },
      openInBackground: {
        isEnabled: true,
        openKeys: [
          {
            openType: 'tab',
            hotkey: { modifiers: ['Mod', 'Shift'], key: 't' },
          },
          {
            openType: 'vertical',
            hotkey: null,
          },
          {
            openType: 'horizontal',
            hotkey: null,
          },
          {
            openType: 'window',
            hotkey: null,
          },
        ],
      },
      saveWorkspaceAndSwitchKeys: { modifiers: ['Mod', 'Shift'], key: 's' },
      showHeadingBreadcrumbs: true,
      headingBreadcrumbSeparator: ' > ',
      maxBreadcrumbDepth: 0,
      showHeadingBreadcrumbsInSymbolMode: false,
      showTagsInSuggestions: false,
      tagSource: TagSource.Both,
      excludeTagsFromDisplay: [],
      tagDisplaySeparator: ' ',
      removeHashPrefixFromTags: false,
      maxTagsToDisplay: 0,
    };
  }

  // this is a builtin system setting as well, but it's different from the others
  // in that it's not a user option. It doesn't live on the plugin instance, instead
  // it sourced from the switcher modal instance
  shouldShowAlias: boolean;

  get version(): string {
    return this.data.version;
  }

  set version(value: string) {
    this.data.version = value;
  }

  get builtInSystemOptions(): QuickSwitcherOptions {
    return getSystemSwitcherInstance(this.plugin.app)?.options;
  }

  get showAllFileTypes(): boolean {
    // forward to core switcher settings
    return this.builtInSystemOptions?.showAllFileTypes;
  }

  get showAttachments(): boolean {
    // forward to core switcher settings
    return this.builtInSystemOptions?.showAttachments;
  }

  get showExistingOnly(): boolean {
    // forward to core switcher settings
    return this.builtInSystemOptions?.showExistingOnly;
  }

  get onOpenPreferNewTab(): boolean {
    return this.data.onOpenPreferNewTab;
  }

  set onOpenPreferNewTab(value: boolean) {
    this.data.onOpenPreferNewTab = value;
  }

  get alwaysNewTabForSymbols(): boolean {
    return this.data.alwaysNewTabForSymbols;
  }

  set alwaysNewTabForSymbols(value: boolean) {
    this.data.alwaysNewTabForSymbols = value;
  }

  get useActiveTabForSymbolsOnMobile(): boolean {
    return this.data.useActiveTabForSymbolsOnMobile;
  }

  set useActiveTabForSymbolsOnMobile(value: boolean) {
    this.data.useActiveTabForSymbolsOnMobile = value;
  }

  get symbolsInLineOrder(): boolean {
    return this.data.symbolsInLineOrder;
  }

  set symbolsInLineOrder(value: boolean) {
    this.data.symbolsInLineOrder = value;
  }

  get editorListPlaceholderText(): string {
    return SwitcherPlusSettings.defaults.editorListCommand;
  }

  get editorListCommand(): string {
    return this.data.editorListCommand;
  }

  set editorListCommand(value: string) {
    this.data.editorListCommand = value;
  }

  get symbolListPlaceholderText(): string {
    return SwitcherPlusSettings.defaults.symbolListCommand;
  }

  get symbolListCommand(): string {
    return this.data.symbolListCommand;
  }

  set symbolListCommand(value: string) {
    this.data.symbolListCommand = value;
  }

  get symbolListActiveEditorCommand(): string {
    return this.data.symbolListActiveEditorCommand;
  }

  set symbolListActiveEditorCommand(value: string) {
    this.data.symbolListActiveEditorCommand = value;
  }

  get workspaceListCommand(): string {
    return this.data.workspaceListCommand;
  }

  set workspaceListCommand(value: string) {
    this.data.workspaceListCommand = value;
  }

  get workspaceListPlaceholderText(): string {
    return SwitcherPlusSettings.defaults.workspaceListCommand;
  }

  get headingsListCommand(): string {
    return this.data.headingsListCommand;
  }

  set headingsListCommand(value: string) {
    this.data.headingsListCommand = value;
  }

  get headingsListPlaceholderText(): string {
    return SwitcherPlusSettings.defaults.headingsListCommand;
  }

  get bookmarksListCommand(): string {
    return this.data.bookmarksListCommand;
  }

  set bookmarksListCommand(value: string) {
    this.data.bookmarksListCommand = value;
  }

  get bookmarksListPlaceholderText(): string {
    return SwitcherPlusSettings.defaults.bookmarksListCommand;
  }

  get commandListCommand(): string {
    return this.data.commandListCommand;
  }

  set commandListCommand(value: string) {
    this.data.commandListCommand = value;
  }

  get recentCommandDisplayOrder(): RecentCommandDisplayOrder {
    return this.data.recentCommandDisplayOrder;
  }

  set recentCommandDisplayOrder(value: RecentCommandDisplayOrder) {
    this.data.recentCommandDisplayOrder = value;
  }

  get maxRecentCommands(): number {
    return this.data.maxRecentCommands;
  }

  set maxRecentCommands(value: number) {
    this.data.maxRecentCommands = value;
  }

  get commandListPlaceholderText(): string {
    return SwitcherPlusSettings.defaults.commandListCommand;
  }

  get vaultListCommand(): string {
    return this.data.vaultListCommand;
  }

  set vaultListCommand(value: string) {
    this.data.vaultListCommand = value;
  }

  get vaultListPlaceholderText(): string {
    return SwitcherPlusSettings.defaults.vaultListCommand;
  }

  get relatedItemsListCommand(): string {
    return this.data.relatedItemsListCommand;
  }

  set relatedItemsListCommand(value: string) {
    this.data.relatedItemsListCommand = value;
  }

  get relatedItemsListPlaceholderText(): string {
    return SwitcherPlusSettings.defaults.relatedItemsListCommand;
  }

  get relatedItemsListActiveEditorCommand(): string {
    return this.data.relatedItemsListActiveEditorCommand;
  }

  set relatedItemsListActiveEditorCommand(value: string) {
    this.data.relatedItemsListActiveEditorCommand = value;
  }

  get shouldSearchHeadings(): boolean {
    return this.data.shouldSearchHeadings;
  }

  set shouldSearchHeadings(value: boolean) {
    this.data.shouldSearchHeadings = value;
  }

  get strictHeadingsOnly(): boolean {
    return this.data.strictHeadingsOnly;
  }

  set strictHeadingsOnly(value: boolean) {
    this.data.strictHeadingsOnly = value;
  }

  /**
   * The heading levels (H1–H6) to search in Headings list mode, as an array of
   * level numbers. An empty array means "search only the first H1". Legacy boolean values
   * are normalized on read so every consumer can work with a single `number[]`
   * shape: `true` → all levels, `false` → first H1 only (empty array).
   */
  get searchAllHeadings(): number[] {
    const value = this.data.searchAllHeadings;

    if (Array.isArray(value)) {
      return value;
    }

    return value ? [1, 2, 3, 4, 5, 6] : [];
  }

  set searchAllHeadings(value: boolean | number[]) {
    this.data.searchAllHeadings = value;
  }

  get headingsSearchDebounceMilli(): number {
    return this.data.headingsSearchDebounceMilli;
  }

  set headingsSearchDebounceMilli(value: number) {
    this.data.headingsSearchDebounceMilli = value;
  }

  get excludeViewTypes(): Array<string> {
    return this.data.excludeViewTypes;
  }

  set excludeViewTypes(value: Array<string>) {
    this.data.excludeViewTypes = value;
  }

  get referenceViews(): Array<string> {
    return this.data.referenceViews;
  }

  set referenceViews(value: Array<string>) {
    this.data.referenceViews = value;
  }

  get limit(): number {
    return this.data.limit;
  }

  set limit(value: number) {
    this.data.limit = value;
  }

  get includeSidePanelViewTypes(): Array<string> {
    return this.data.includeSidePanelViewTypes;
  }

  set includeSidePanelViewTypes(value: Array<string>) {
    // remove any duplicates before storing
    this.data.includeSidePanelViewTypes = [...new Set(value)];
  }

  get selectNearestHeading(): boolean {
    return this.data.selectNearestHeading;
  }

  set selectNearestHeading(value: boolean) {
    this.data.selectNearestHeading = value;
  }

  get excludeFolders(): Array<string> {
    return this.data.excludeFolders;
  }

  set excludeFolders(value: Array<string>) {
    // remove any duplicates before storing
    this.data.excludeFolders = [...new Set(value)];
  }

  get excludeLinkSubTypes(): number {
    return this.data.excludeLinkSubTypes;
  }

  set excludeLinkSubTypes(value: number) {
    this.data.excludeLinkSubTypes = value;
  }

  get excludeRelatedFolders(): Array<string> {
    return this.data.excludeRelatedFolders;
  }

  set excludeRelatedFolders(value: Array<string>) {
    this.data.excludeRelatedFolders = [...new Set(value)];
  }

  get excludeOpenRelatedFiles(): boolean {
    return this.data.excludeOpenRelatedFiles;
  }

  set excludeOpenRelatedFiles(value: boolean) {
    this.data.excludeOpenRelatedFiles = value;
  }

  get excludeObsidianIgnoredFiles(): boolean {
    return this.data.excludeObsidianIgnoredFiles;
  }

  set excludeObsidianIgnoredFiles(value: boolean) {
    this.data.excludeObsidianIgnoredFiles = value;
  }

  get shouldSearchFilenames(): boolean {
    return this.data.shouldSearchFilenames;
  }

  set shouldSearchFilenames(value: boolean) {
    this.data.shouldSearchFilenames = value;
  }

  get shouldSearchBookmarks(): boolean {
    return this.data.shouldSearchBookmarks;
  }

  set shouldSearchBookmarks(value: boolean) {
    this.data.shouldSearchBookmarks = value;
  }

  get shouldSearchRecentFiles(): boolean {
    return this.data.shouldSearchRecentFiles;
  }

  set shouldSearchRecentFiles(value: boolean) {
    this.data.shouldSearchRecentFiles = value;
  }

  get pathDisplayFormat(): PathDisplayFormat {
    return this.data.pathDisplayFormat;
  }

  set pathDisplayFormat(value: PathDisplayFormat) {
    this.data.pathDisplayFormat = value;
  }

  get pathDisplayFormatString(): string {
    return this.pathDisplayFormat.toString();
  }

  set pathDisplayFormatString(value: string) {
    this.pathDisplayFormat = Number(value);
  }

  get hidePathIfRoot(): boolean {
    return this.data.hidePathIfRoot;
  }

  set hidePathIfRoot(value: boolean) {
    this.data.hidePathIfRoot = value;
  }

  get enabledRelatedItems(): RelationType[] {
    return this.data.enabledRelatedItems;
  }

  set enabledRelatedItems(value: RelationType[]) {
    this.data.enabledRelatedItems = value;
  }

  get showOptionalIndicatorIcons(): boolean {
    return this.data.showOptionalIndicatorIcons;
  }

  set showOptionalIndicatorIcons(value: boolean) {
    this.data.showOptionalIndicatorIcons = value;
  }

  get isFileExtensionIndicatorsEnabled(): boolean {
    return this.data.isFileExtensionIndicatorsEnabled;
  }

  set isFileExtensionIndicatorsEnabled(value: boolean) {
    this.data.isFileExtensionIndicatorsEnabled = value;
  }

  get excludeFileExtensionIndicators(): Array<string> {
    return this.data.excludeFileExtensionIndicators;
  }

  set excludeFileExtensionIndicators(value: Array<string>) {
    this.data.excludeFileExtensionIndicators = [...new Set(value)];
  }

  get overrideStandardModeBehaviors(): boolean {
    return this.data.overrideStandardModeBehaviors;
  }

  set overrideStandardModeBehaviors(value: boolean) {
    this.data.overrideStandardModeBehaviors = value;
  }

  get overrideStandardModeRendering(): boolean {
    return this.data.overrideStandardModeRendering;
  }

  set overrideStandardModeRendering(value: boolean) {
    this.data.overrideStandardModeRendering = value;
  }

  get enabledRibbonCommands(): Array<keyof typeof Mode> {
    return this.data.enabledRibbonCommands;
  }

  set enabledRibbonCommands(value: Array<keyof typeof Mode>) {
    // remove any duplicates before storing
    this.data.enabledRibbonCommands = [...new Set(value)];
  }

  get fileExtAllowList(): Array<string> {
    return this.data.fileExtAllowList;
  }

  set fileExtAllowList(value: Array<string>) {
    this.data.fileExtAllowList = value;
  }

  get matchPriorityAdjustments(): SettingsData['matchPriorityAdjustments'] {
    return this.data.matchPriorityAdjustments;
  }

  set matchPriorityAdjustments(value: SettingsData['matchPriorityAdjustments']) {
    this.data.matchPriorityAdjustments = value;
  }

  get quickFilters(): FacetSettingsData {
    return this.data.quickFilters;
  }

  set quickFilters(value: FacetSettingsData) {
    this.data.quickFilters = value;
  }

  get preserveCommandPaletteLastInput(): boolean {
    return this.data.preserveCommandPaletteLastInput;
  }

  set preserveCommandPaletteLastInput(value: boolean) {
    this.data.preserveCommandPaletteLastInput = value;
  }

  get preserveQuickSwitcherLastInput(): boolean {
    return this.data.preserveQuickSwitcherLastInput;
  }

  set preserveQuickSwitcherLastInput(value: boolean) {
    this.data.preserveQuickSwitcherLastInput = value;
  }

  get shouldCloseModalOnBackspace(): boolean {
    return this.data.shouldCloseModalOnBackspace;
  }

  set shouldCloseModalOnBackspace(value: boolean) {
    this.data.shouldCloseModalOnBackspace = value;
  }

  get maxRecentFileSuggestionsOnInit(): number {
    return this.data.maxRecentFileSuggestionsOnInit;
  }

  set maxRecentFileSuggestionsOnInit(value: number) {
    this.data.maxRecentFileSuggestionsOnInit = value;
  }

  get orderEditorListByAccessTime(): boolean {
    return this.data.orderEditorListByAccessTime;
  }

  set orderEditorListByAccessTime(value: boolean) {
    this.data.orderEditorListByAccessTime = value;
  }

  get insertLinkInEditor(): InsertLinkConfig {
    return this.data.insertLinkInEditor;
  }

  set insertLinkInEditor(value: InsertLinkConfig) {
    this.data.insertLinkInEditor = value;
  }

  get removeDefaultTabBinding(): boolean {
    return this.data.removeDefaultTabBinding;
  }

  set removeDefaultTabBinding(value: boolean) {
    this.data.removeDefaultTabBinding = value;
  }

  get navigationKeys(): NavigationKeysConfig {
    return this.data.navigationKeys;
  }

  set navigationKeys(value: NavigationKeysConfig) {
    this.data.navigationKeys = value;
  }

  get preferredSourceForTitle(): TitleSource {
    return this.data.preferredSourceForTitle;
  }

  set preferredSourceForTitle(value: TitleSource) {
    this.data.preferredSourceForTitle = value;
  }

  get frontmatterTitleProperty(): string {
    return this.data.frontmatterTitleProperty;
  }

  set frontmatterTitleProperty(value: string) {
    this.data.frontmatterTitleProperty = value;
  }

  get closeWhenEmptyKeys(): Hotkey[] {
    return this.data.closeWhenEmptyKeys;
  }

  set closeWhenEmptyKeys(value: Hotkey[]) {
    this.data.closeWhenEmptyKeys = value;
  }

  get navigateToHotkeySelectorKeys(): Hotkey {
    return this.data.navigateToHotkeySelectorKeys;
  }

  set navigateToHotkeySelectorKeys(value: Hotkey) {
    this.data.navigateToHotkeySelectorKeys = value;
  }

  get togglePinnedCommandKeys(): Hotkey {
    return this.data.togglePinnedCommandKeys;
  }

  set togglePinnedCommandKeys(value: Hotkey) {
    this.data.togglePinnedCommandKeys = value;
  }

  get escapeCmdChar(): string {
    return this.data.escapeCmdChar;
  }

  set escapeCmdChar(value: string) {
    this.data.escapeCmdChar = value;
  }

  get mobileLauncher(): MobileLauncherConfig {
    return this.data.mobileLauncher;
  }

  set mobileLauncher(value: MobileLauncherConfig) {
    this.data.mobileLauncher = value;
  }

  get enabledSymbolTypes(): Record<SymbolType, boolean> {
    return this.data.enabledSymbolTypes;
  }

  set enabledSymbolTypes(value: Record<SymbolType, boolean>) {
    this.data.enabledSymbolTypes = value;
  }

  get showModeTriggerInstructions(): boolean {
    return this.data.showModeTriggerInstructions;
  }

  set showModeTriggerInstructions(value: boolean) {
    this.data.showModeTriggerInstructions = value;
  }

  get renderMarkdownContentInSuggestions(): RenderMarkdownContentConfig {
    return this.data.renderMarkdownContentInSuggestions;
  }

  set renderMarkdownContentInSuggestions(value: RenderMarkdownContentConfig) {
    this.data.renderMarkdownContentInSuggestions = value;
  }

  get quickOpen(): QuickOpenConfig {
    return this.data.quickOpen;
  }

  set quickOpen(value: QuickOpenConfig) {
    this.data.quickOpen = value;
  }

  get openDefaultApp(): OpenDefaultAppConfig {
    return this.data.openDefaultApp;
  }

  set openDefaultApp(value: OpenDefaultAppConfig) {
    this.data.openDefaultApp = value;
  }

  get fulltextSearch(): FulltextSearchConfig {
    return this.data.fulltextSearch;
  }

  set fulltextSearch(value: FulltextSearchConfig) {
    this.data.fulltextSearch = value;
  }

  get openInBackground(): OpenInBackgroundConfig {
    return this.data.openInBackground;
  }

  set openInBackground(value: OpenInBackgroundConfig) {
    this.data.openInBackground = value;
  }

  get saveWorkspaceAndSwitchKeys(): Hotkey {
    return this.data.saveWorkspaceAndSwitchKeys;
  }

  set saveWorkspaceAndSwitchKeys(value: Hotkey) {
    this.data.saveWorkspaceAndSwitchKeys = value;
  }

  get showHeadingBreadcrumbs(): boolean {
    return this.data.showHeadingBreadcrumbs;
  }

  set showHeadingBreadcrumbs(value: boolean) {
    this.data.showHeadingBreadcrumbs = value;
  }

  get headingBreadcrumbSeparator(): string {
    return this.data.headingBreadcrumbSeparator;
  }

  set headingBreadcrumbSeparator(value: string) {
    this.data.headingBreadcrumbSeparator = value;
  }

  get maxBreadcrumbDepth(): number {
    return this.data.maxBreadcrumbDepth;
  }

  set maxBreadcrumbDepth(value: number) {
    this.data.maxBreadcrumbDepth = value;
  }

  get showHeadingBreadcrumbsInSymbolMode(): boolean {
    return this.data.showHeadingBreadcrumbsInSymbolMode;
  }

  set showHeadingBreadcrumbsInSymbolMode(value: boolean) {
    this.data.showHeadingBreadcrumbsInSymbolMode = value;
  }

  get showTagsInSuggestions(): boolean {
    return this.data.showTagsInSuggestions;
  }

  set showTagsInSuggestions(value: boolean) {
    this.data.showTagsInSuggestions = value;
  }

  get tagSource(): TagSource {
    return this.data.tagSource;
  }

  set tagSource(value: TagSource) {
    this.data.tagSource = value;
  }

  get excludeTagsFromDisplay(): Array<string> {
    return this.data.excludeTagsFromDisplay;
  }

  set excludeTagsFromDisplay(value: Array<string>) {
    this.data.excludeTagsFromDisplay = value;
  }

  get tagDisplaySeparator(): string {
    return this.data.tagDisplaySeparator;
  }

  set tagDisplaySeparator(value: string) {
    this.data.tagDisplaySeparator = value;
  }

  get removeHashPrefixFromTags(): boolean {
    return this.data.removeHashPrefixFromTags;
  }

  set removeHashPrefixFromTags(value: boolean) {
    this.data.removeHashPrefixFromTags = value;
  }

  get maxTagsToDisplay(): number {
    return this.data.maxTagsToDisplay;
  }

  set maxTagsToDisplay(value: number) {
    this.data.maxTagsToDisplay = value;
  }

  constructor(private plugin: SwitcherPlusPlugin) {
    this.data = SwitcherPlusSettings.defaults;
  }

  async updateDataAndLoadSettings(): Promise<void> {
    await SwitcherPlusSettings.transformDataFile(
      this.plugin,
      SwitcherPlusSettings.defaults,
    );
    return await this.loadSettings();
  }

  async loadSettings(): Promise<void> {
    const copy = <T extends SettingsData>(
      savedData: T,
      defaultData: T,
      keys: Array<keyof T>,
    ): void => {
      const keysToMerge = [
        'matchPriorityAdjustments',
        'quickFilters',
        'mobileLauncher',
        'enabledSymbolTypes',
      ];

      const deepMerge = (key: keyof T) => {
        return merge.withOptions(
          { mergeArrays: false },
          defaultData[key],
          savedData[key],
        ) as T[keyof T];
      };

      for (const key of keys) {
        if (key in savedData) {
          defaultData[key] = keysToMerge.includes(key as string)
            ? deepMerge(key)
            : savedData[key];
        }
      }
    };

    try {
      const savedData = (await this.plugin?.loadData()) as SettingsData;
      if (savedData) {
        const keys = Object.keys(SwitcherPlusSettings.defaults) as Array<
          keyof SettingsData
        >;
        copy(savedData, this.data, keys);
      }
    } catch (err) {
      logError('Error loading settings, using defaults. ', err);
    }
  }

  /**
   * Reads the saved settings again over the defaults, for when data.json changed
   * on disk. Keys missing from the file go back to their defaults.
   */
  async reloadSettings(): Promise<void> {
    Object.assign(this.data, SwitcherPlusSettings.defaults);
    await this.loadSettings();
  }

  async saveSettings(): Promise<void> {
    const { plugin, data } = this;
    await plugin?.saveData(data);
  }

  save(): void {
    this.saveSettings().catch((e) => {
      logError('Error saving changes to settings', e);
    });
  }

  /**
   * Reads the value a declarative control should display for a settings key.
   * @param  {string} key top level property name, or a dot separated path
   * @returns unknown the stored value, or undefined if the path does not resolve
   */
  readControlValue(key: string): unknown {
    return resolvePath(this, key.split('.'));
  }

  /**
   * Stores the value a declarative control produced for a settings key. Does not create
   * missing intermediate objects, an unresolvable path is an error in a
   * control definition.
   * @param  {string} key top level property name, or a dot separated path
   * @param  {unknown} value
   * @returns void
   */
  writeControlValue(key: string, value: unknown): void {
    const parts = key.split('.');
    const leaf = parts.pop();
    const cursor = resolvePath(this, parts);

    if (isIndexable(cursor)) {
      cursor[leaf] = value;
    }
  }

  /**
   * Determines whether a given symbol type should be rendered as HTML based on the
   * current render markdown content settings.
   *
   * This method checks if the markdown rendering feature is enabled globally, and if so,
   * returns the specific render setting for the given symbol type. Only certain symbol
   * types support HTML rendering (Headings, Links, Tags, and Callouts). Unsupported
   * symbol types (such as Embeds, CanvasNodes, and BaseViews) will always return false
   * as they do not have corresponding render settings.
   *
   * @param symbolType - The symbol type to check render settings for.
   * @returns `true` if the symbol type should be rendered as HTML, `false` otherwise.
   *          Returns `false` if the feature is disabled globally or if the symbol type
   *          is not supported for HTML rendering.
   */
  shouldRenderSymbolAsHTML(symbolType: SymbolType): boolean {
    const { renderMarkdownContentInSuggestions } = this.data;

    // If feature is disabled globally, no symbol types should be rendered as HTML
    if (!renderMarkdownContentInSuggestions.isEnabled) {
      return false;
    }

    // Map symbol types to their corresponding render settings
    // Only certain symbol types support HTML rendering
    const symbolTypeToRenderSetting: Partial<
      Record<
        SymbolType,
        'renderHeadings' | 'renderLinks' | 'renderTags' | 'renderCallouts'
      >
    > = {
      [SymbolType.Heading]: 'renderHeadings',
      [SymbolType.Link]: 'renderLinks',
      [SymbolType.Tag]: 'renderTags',
      [SymbolType.Callout]: 'renderCallouts',
    };

    // Get the render setting key for this symbol type
    const renderSettingKey = symbolTypeToRenderSetting[symbolType];

    // Return false for unsupported symbol types (e.g., Embed, CanvasNode, BaseView)
    // These types do not have corresponding render settings
    if (!renderSettingKey) {
      return false;
    }

    // Return the value of the corresponding render setting
    return renderMarkdownContentInSuggestions[renderSettingKey];
  }

  static async transformDataFile(
    plugin: SwitcherPlusPlugin,
    defaults: SettingsData,
  ): Promise<void> {
    await SwitcherPlusSettings.transformDataFileToV1(plugin, defaults);
    await SwitcherPlusSettings.transformDataFileToV2(plugin, defaults);
  }

  static async transformDataFileToV1(
    plugin: SwitcherPlusPlugin,
    defaults: SettingsData,
  ): Promise<boolean> {
    let isTransformed = false;

    try {
      const data = (await plugin?.loadData()) as Record<string, unknown>;
      if (data && typeof data === 'object') {
        const versionKey = 'version';

        if (!Object.prototype.hasOwnProperty.call(data, versionKey)) {
          // rename from starred to bookmarks
          const starredCommandKey = 'starredListCommand';
          if (Object.prototype.hasOwnProperty.call(data, starredCommandKey)) {
            data['bookmarksListCommand'] =
              data[starredCommandKey] ?? defaults.bookmarksListCommand;
            delete data[starredCommandKey];
          }

          // rename isStarred to isBookmarked
          const isStarredKey = 'isStarred';
          const adjustments = data['matchPriorityAdjustments'] as Record<string, number>;
          if (
            adjustments &&
            Object.prototype.hasOwnProperty.call(adjustments, isStarredKey)
          ) {
            adjustments['isBookmarked'] = adjustments[isStarredKey];
            delete adjustments[isStarredKey];
          }

          data[versionKey] = '1.0.0';
          await plugin?.saveData(data);
          isTransformed = true;
        }
      }
    } catch (error) {
      logError('Error transforming data.json to v1.0.0', error);
    }

    return isTransformed;
  }

  static async transformDataFileToV2(
    plugin: SwitcherPlusPlugin,
    defaults: SettingsData,
  ): Promise<boolean> {
    let isTransformed = false;

    try {
      const data = (await plugin?.loadData()) as Record<string, unknown>;
      if (data && typeof data === 'object') {
        const versionKey = 'version';

        if (data[versionKey] === '1.0.0') {
          const matchPriorityAdjustmentsKey = 'matchPriorityAdjustments';
          if (Object.prototype.hasOwnProperty.call(data, matchPriorityAdjustmentsKey)) {
            // Convert matchPriorityAdjustments to key/object pairs
            // Version <= 1.0.0 type was Record<string, number>
            const oldAdjustments = data[matchPriorityAdjustmentsKey] as Record<
              string,
              number
            >;

            const adjustments: Record<string, MatchPriorityData> = {};
            data[matchPriorityAdjustmentsKey] = {
              isEnabled: !!data['enableMatchPriorityAdjustments'],
              adjustments,
            };

            delete data['enableMatchPriorityAdjustments'];

            Object.entries(oldAdjustments).forEach(([key, value]) => {
              const label =
                defaults.matchPriorityAdjustments.adjustments[key]?.label ?? '';
              adjustments[key] = { value, label };
            });
          }

          const quickFiltersKey = 'quickFilters';
          if (Object.prototype.hasOwnProperty.call(data, quickFiltersKey)) {
            // convert .facetList from Array<Object> to Record<string, Object>
            const facetListKey = 'facetList';
            type UnknownRecord = Record<string, unknown>;
            const quickFiltersData = data[quickFiltersKey] as UnknownRecord;
            const oldFacetList = quickFiltersData[facetListKey] as UnknownRecord[];

            const facetList = oldFacetList?.reduce((facetMap, oldFacet) => {
              const facetId = oldFacet['id'] as string;
              facetMap[facetId] = oldFacet;
              return facetMap;
            }, {} as UnknownRecord);

            quickFiltersData[facetListKey] = facetList;
          }

          data[versionKey] = '2.0.0';
          await plugin?.saveData(data);
          isTransformed = true;
        }
      }
    } catch (error) {
      logError('Error transforming data.json to v2.0.0', error);
    }

    return isTransformed;
  }
}
