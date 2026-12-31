import {
  App,
  Component,
  EditorPosition,
  FileView,
  FrontMatterCache,
  HeadingCache,
  Keymap,
  Loc,
  MarkdownRenderer,
  MarkdownView,
  MetadataCache,
  normalizePath,
  OpenViewState,
  PaneType,
  Platform,
  Pos,
  renderResults,
  SearchMatches,
  SearchResult,
  setIcon,
  SplitDirection,
  TFile,
  View,
  Workspace,
  WorkspaceLeaf,
} from 'obsidian';
import {
  AnySuggestion,
  Facet,
  MatchPriorityData,
  MatchPriorityFactorResolver,
  MatchType,
  Mode,
  PathDisplayFormat,
  PathSegments,
  SessionOpts,
  SourceInfo,
  Suggestion,
  SuggestionMatch,
  SuggestionType,
} from 'src/types';
import { InputInfo, ParsedCommand, WorkspaceEnvList } from 'src/switcherPlus';
import { SwitcherPlusSettings } from 'src/settings';
import {
  CORE_FILE_EXTENSIONS,
  ComponentManager,
  getTFileByPath,
  leafHasLoadedViewOfType,
  isEditorSuggestion,
  isHeadingSuggestion,
  stripMDExtensionFromPath,
  getTFileFromLeaf,
  getDestinationFileForSuggestion,
  getHeadingBreadcrumbs,
  formatHeadingBreadcrumbs,
  getFileTags,
  formatTags,
  logError,
  notifyError,
  filenameFromPath,
  folderPathFromPath,
} from 'src/utils';

// How many times better a match counts when its priority adjustments add up to 1
const MATCH_PRIORITY_BASE = 4;

export abstract class Handler<T extends AnySuggestion> {
  facets: Facet[];

  constructor(
    protected app: App,
    protected settings: SwitcherPlusSettings,
  ) {}

  abstract renderSuggestion(sugg: T, parentEl: HTMLElement): boolean;
  abstract onChooseSuggestion(sugg: T, evt: MouseEvent | KeyboardEvent): boolean;
  abstract getSuggestions(inputInfo: InputInfo): T[] | Promise<T[]>;
  abstract getCommandString(sessionOpts?: SessionOpts): string;

  abstract validateCommand(
    inputInfo: InputInfo,
    index: number,
    filterText: string,
    activeSuggestion: AnySuggestion,
    activeLeaf: WorkspaceLeaf,
  ): ParsedCommand;

  reset(): void {
    /* noop */
  }

  onNoResultsCreateAction(
    _inputInfo: InputInfo,
    _evt: MouseEvent | KeyboardEvent,
  ): boolean {
    return false;
  }

  getFacets(mode: Mode): Facet[] {
    if (!this.facets) {
      const facetList = this.settings?.quickFilters?.facetList;

      if (facetList) {
        this.facets = Object.values(facetList).filter((facet) => facet.mode === mode);
      }
    }

    return this.facets ?? [];
  }

  getAvailableFacets(inputInfo: InputInfo): Facet[] {
    return this.getFacets(inputInfo.mode).filter((v) => v.isAvailable);
  }

  activateFacet(facets: Facet[], options: { isReset?: boolean } = {}): void {
    if (options.isReset) {
      const hasActive = facets.some((v) => v.isActive);
      facets.forEach((v) => (v.isActive = !hasActive));
    } else {
      // Expect facets to contain a single item to toggle
      facets.forEach((v) => (v.isActive = !v.isActive));
    }

    if (!this.settings.quickFilters.shouldResetActiveFacets) {
      this.settings.save();
    }
  }

  getActiveFacetIds(inputInfo: InputInfo): Set<string> {
    const facetIds = this.getAvailableFacets(inputInfo)
      .filter((v) => v.isActive)
      .map((v) => v.id);

    return new Set(facetIds);
  }

  getActiveFacetContext(inputInfo: InputInfo): { ids: Set<string>; hasActive: boolean } {
    const ids = this.getActiveFacetIds(inputInfo);
    return { ids, hasActive: ids.size > 0 };
  }

  isIncludedByFacetFilter(activeFacetIds: Set<string>, facetId: string): boolean {
    return !activeFacetIds.size || activeFacetIds.has(facetId);
  }

  getEditorInfo(leaf: WorkspaceLeaf): SourceInfo {
    const { excludeViewTypes } = this.settings;
    let file: TFile = null;
    let isValidSource = false;
    let cursor: EditorPosition = null;

    if (leaf) {
      file = getTFileFromLeaf(leaf);
      cursor = this.getCursorPosition(leaf);

      // determine if the current active editor pane is valid
      const isCurrentEditorValid = !excludeViewTypes.includes(leaf.view.getViewType());

      // whether or not the current active editor can be used as the target for
      // symbol search
      isValidSource = isCurrentEditorValid && !!file;
    }

    return { isValidSource, leaf, file, suggestion: null, cursor };
  }

  getSuggestionInfo(suggestion: AnySuggestion): SourceInfo {
    const info = this.getSourceInfoFromSuggestion(suggestion);
    let leaf = info.leaf;

    if (info.isValidSource) {
      // try to find a matching leaf for suggestion types that don't explicitly
      // provide one. This is primarily needed to be able to focus an
      // existing pane if there is one
      ({ leaf } = this.findMatchingLeaf(info.file, info.leaf));
    }

    // Get the cursor information to support `selectNearestHeading`
    const cursor = this.getCursorPosition(leaf);

    return { ...info, leaf, cursor };
  }

  protected getSourceInfoFromSuggestion(suggestion: AnySuggestion): SourceInfo {
    let file: TFile = null;
    let leaf: WorkspaceLeaf = null;

    // Can't use these suggestions as the target for another symbol command,
    // because they don't point to a file
    const invalidTypes = [
      SuggestionType.SymbolList,
      SuggestionType.Unresolved,
      SuggestionType.WorkspaceList,
      SuggestionType.CommandList,
      SuggestionType.VaultList,
    ];

    const isFileBasedSuggestion = suggestion && !invalidTypes.includes(suggestion.type);
    if (isFileBasedSuggestion) {
      file = (suggestion as { file: TFile }).file;
    }

    if (isEditorSuggestion(suggestion)) {
      leaf = suggestion.item;
    }

    const isValidSource = !!file;

    return { isValidSource, leaf, file, suggestion };
  }

  /**
   * Retrieves the position that represents where the user currently is in the document.
   * In editing modes that is the cursor position. Reading mode has no
   * cursor, so the line the reader has scrolled to is used instead, with the column
   * defaulted to 0.
   *
   * @param  {WorkspaceLeaf} leaf
   * @returns EditorPosition
   */
  getCursorPosition(leaf: WorkspaceLeaf): EditorPosition {
    let cursor: EditorPosition = null;

    if (leafHasLoadedViewOfType(leaf, 'markdown')) {
      const md = leaf.view as MarkdownView;

      if (md.getMode() === 'preview') {
        // In Reading mode the scroll position is the only signal for where the reader is.
        // getScroll() reports a fractional line, the portion of the
        // line already scrolled past the top edge so truncate to stay on that line. It
        // reports null until the preview sections are rendered and measured, fall back
        // to the top of the document in that case.
        const scrollLine = md.previewMode.getScroll();
        cursor = { line: Math.floor(scrollLine ?? 0), ch: 0 };
      } else {
        cursor = md.editor.getCursor('head');
      }
    }

    return cursor;
  }

  /**
   * Returns the text of the first H1 contained in sourceFile, or sourceFile
   * path if an H1 does not exist
   * @param  {TFile} sourceFile
   * @returns string
   */
  getTitleText(sourceFile: TFile): string {
    const path = stripMDExtensionFromPath(sourceFile);
    const h1 = this.getFirstH1(sourceFile);

    return h1?.heading ?? path;
  }

  /**
   * Finds and returns the first H1 from sourceFile
   * @param  {TFile} sourceFile
   * @returns HeadingCache
   */
  getFirstH1(sourceFile: TFile): HeadingCache | null {
    return Handler.getFirstH1(sourceFile, this.app.metadataCache);
  }

  static getFirstH1(
    sourceFile: TFile,
    metadataCache: MetadataCache,
  ): HeadingCache | null {
    let h1: HeadingCache = null;
    const headingList: HeadingCache[] =
      metadataCache.getFileCache(sourceFile)?.headings?.filter((v) => v.level === 1) ??
      [];

    if (headingList.length) {
      h1 = headingList.reduce((acc, curr) => {
        const { line: currLine } = curr.position.start;
        const accLine = acc.position.start.line;

        return currLine < accLine ? curr : acc;
      });
    }

    return h1;
  }

  /**
   * Determines whether any non-core file type is searchable, from the same settings
   * as {@link isExternalFileTypeAllowed}. The allowlist can also hold core extensions,
   * which don't count.
   */
  protected isAnyExternalFileTypeAllowed(): boolean {
    const {
      fileExtAllowList,
      builtInSystemOptions: { showAttachments, showAllFileTypes },
    } = this.settings;

    return (
      showAttachments ||
      showAllFileTypes ||
      fileExtAllowList.some((extension) => !CORE_FILE_EXTENSIONS.has(extension))
    );
  }

  /**
   * Determines whether a non-core file type is searchable. Extensions
   * registered in the viewRegistry are gated by the showAttachments system
   * setting, unregistered ones by showAllFileTypes, with the fileExtAllowList
   * setting as a final override.
   */
  protected isExternalFileTypeAllowed(file: TFile): boolean {
    const {
      app: { viewRegistry },
      settings: {
        fileExtAllowList,
        builtInSystemOptions: { showAttachments, showAllFileTypes },
      },
    } = this;
    const { extension } = file;

    let isAllowed = viewRegistry.isExtensionRegistered(extension)
      ? showAttachments
      : showAllFileTypes;

    if (!isAllowed) {
      isAllowed = fileExtAllowList.includes(extension);
    }

    return isAllowed;
  }

  /**
   * Extracts a string value from frontmatter using a property path.
   * Supports nested properties using dot notation (e.g., "meta.display_name").
   *
   * @param frontmatter The frontmatter cache object
   * @param propertyPath Dot-separated path to the property
   * @returns The string value, or null if not found or not a valid type
   */
  static getFrontmatterProperty(
    frontmatter: FrontMatterCache,
    propertyPath: string,
  ): string | null {
    if (!frontmatter || !propertyPath) {
      return null;
    }

    const keys = propertyPath.split('.');
    let value: unknown = frontmatter;

    // Navigate through nested properties
    for (const key of keys) {
      if (
        value &&
        typeof value === 'object' &&
        key in (value as Record<string, unknown>)
      ) {
        value = (value as Record<string, unknown>)[key];
      } else {
        return null; // Property path doesn't exist
      }
    }

    // Only accept string, number, or boolean values
    // Anything else (arrays, objects, null, undefined) returns null
    if (typeof value === 'string' && value.trim().length > 0) {
      return value.trim();
    } else if (typeof value === 'number' || typeof value === 'boolean') {
      return String(value);
    }

    return null; // Invalid type, will fallback to Default
  }

  /**
   * Caps a result list to a maximum length. A limit of zero or less means
   * "no limit". Returns the input array untouched when no cap applies.
   *
   * @param results the results to cap
   * @param limit the maximum number of results to keep
   * @returns the capped list, or the original array when within the limit
   */
  static applyResultLimit<T>(results: T[], limit: number): T[] {
    return limit > 0 && results.length > limit ? results.slice(0, limit) : results;
  }

  /**
   * Finds the first open WorkspaceLeaf that is showing source file.
   * @param  {TFile} file The source file that is being shown to find
   * @param  {WorkspaceLeaf} leaf An already open editor, or, a 'reference' WorkspaceLeaf (example: backlinks, outline, etc.. views) that is used to find the associated editor if one exists.
   * @param  {} shouldIncludeRefViews=false set to true to make reference view types valid return candidates.
   * @returns TargetInfo
   */
  findMatchingLeaf(
    file: TFile,
    leaf?: WorkspaceLeaf,
    shouldIncludeRefViews = false,
  ): SourceInfo {
    let matchingLeaf = null;
    const hasSourceLeaf = !!leaf;
    const {
      settings: { referenceViews, excludeViewTypes, includeSidePanelViewTypes },
    } = this;

    const isMatch = (candidateLeaf: WorkspaceLeaf) => {
      let val = false;

      if (candidateLeaf?.view) {
        const isCandidateRefView = referenceViews.includes(
          candidateLeaf.view.getViewType(),
        );
        const isValidCandidate = shouldIncludeRefViews || !isCandidateRefView;
        const isSourceRefView =
          hasSourceLeaf && referenceViews.includes(leaf.view.getViewType());

        if (isValidCandidate) {
          if (hasSourceLeaf && (shouldIncludeRefViews || !isSourceRefView)) {
            val = candidateLeaf === leaf;
          } else {
            val = getTFileFromLeaf(candidateLeaf) === file;
          }
        }
      }

      return val;
    };

    // Prioritize the active leaf matches first, otherwise find the first matching leaf
    const activeLeaf = this.getActiveLeaf();
    if (isMatch(activeLeaf)) {
      matchingLeaf = activeLeaf;
    } else {
      const leaves = this.getOpenLeaves(excludeViewTypes, includeSidePanelViewTypes);

      // put leaf at the first index so it gets checked first
      matchingLeaf = [leaf, ...leaves].find(isMatch);
    }

    return {
      leaf: matchingLeaf ?? null,
      file,
      suggestion: null,
      isValidSource: false,
    };
  }

  /** Determines if an existing tab should be reused, or create new tab, or create new window based on evt and taking into account user preferences
   * @param  {MouseEvent|KeyboardEvent} evt
   * @param  {boolean} isAlreadyOpen?
   * @param  {Mode} mode? Only Symbol mode has special handling.
   * @returns {navType: boolean | PaneType; splitDirection: SplitDirection}
   */
  extractTabNavigationType(
    evt: MouseEvent | KeyboardEvent,
    isAlreadyOpen?: boolean,
    mode?: Mode,
  ): { navType: boolean | PaneType; splitDirection: SplitDirection } {
    const splitDirection: SplitDirection = evt?.shiftKey ? 'horizontal' : 'vertical';

    const key = (evt as KeyboardEvent)?.key;
    let navType = Keymap.isModEvent(evt) ?? false;

    if (navType === true || navType === 'tab') {
      if (key === 'o') {
        // cmd-o to create new window
        navType = 'window';
      } else if (key === '\\') {
        // cmd-\ to create split
        navType = 'split';
      }
    }

    navType = this.applyTabCreationPreferences(navType, isAlreadyOpen, mode);
    return { navType, splitDirection };
  }

  /**
   * Determines whether or not a new leaf should be created taking user
   * settings into account
   * @param  {PaneType | boolean} navType
   * @param  {} isAlreadyOpen=false Set to true if there is a pane showing the file already
   * @param  {Mode} mode? Only Symbol mode has special handling.
   * @returns boolean
   */
  applyTabCreationPreferences(
    navType: PaneType | boolean,
    isAlreadyOpen = false,
    mode?: Mode,
  ): PaneType | boolean {
    let preferredNavType = navType;
    const { onOpenPreferNewTab, alwaysNewTabForSymbols, useActiveTabForSymbolsOnMobile } =
      this.settings;

    if (navType === false) {
      if (onOpenPreferNewTab) {
        preferredNavType = !isAlreadyOpen;
      } else if (mode === Mode.SymbolList) {
        preferredNavType = Platform.isMobile
          ? !useActiveTabForSymbolsOnMobile
          : alwaysNewTabForSymbols;
      }
    }

    return preferredNavType;
  }

  /**
   * Determines if a leaf belongs to the main editor panel (workspace.rootSplit or
   * workspace.floatingSplit) as opposed to the side panels
   * @param  {WorkspaceLeaf} leaf
   * @returns boolean
   */
  isMainPanelLeaf(leaf: WorkspaceLeaf): boolean {
    const { workspace } = this.app;
    const root = leaf?.getRoot();
    return root === workspace.rootSplit || root === workspace.floatingSplit;
  }

  /**
   * Reveals and optionally bring into focus a WorkspaceLeaf, including leaves
   * from the side panels.
   * @param  {WorkspaceLeaf} leaf
   * @param  {Record<string, unknown>} eState?
   * @returns void
   */
  async activateLeaf(
    leaf: WorkspaceLeaf,
    eState?: Record<string, unknown>,
  ): Promise<void> {
    const { workspace } = this.app;

    try {
      await workspace.revealLeaf(leaf);
      workspace.setActiveLeaf(leaf, { focus: true });
      leaf.view.setEphemeralState({ focus: true, ...eState });
    } catch (err) {
      const title = leaf?.getDisplayText();
      notifyError(`Error activating WorkspaceLeaf with title: ${title}`, err);
    }
  }

  /**
   * Returns a array of all open WorkspaceLeaf taking into account
   * excludeMainPanelViewTypes and includeSidePanelViewTypes.
   * @param  {string[]} excludeMainPanelViewTypes?
   * @param  {string[]} includeSidePanelViewTypes?
   * @returns WorkspaceLeaf[]
   */
  getOpenLeaves(
    excludeMainPanelViewTypes?: string[],
    includeSidePanelViewTypes?: string[],
    options?: { orderByAccessTime?: boolean },
  ): WorkspaceLeaf[] {
    const leaves: WorkspaceLeaf[] = [];

    const saveLeaf = (l: WorkspaceLeaf) => {
      const viewType = l?.view?.getViewType();

      if (this.isMainPanelLeaf(l)) {
        if (!excludeMainPanelViewTypes?.includes(viewType)) {
          leaves.push(l);
        }
      } else if (includeSidePanelViewTypes?.includes(viewType)) {
        leaves.push(l);
      }
    };

    this.app.workspace.iterateAllLeaves(saveLeaf);

    if (options?.orderByAccessTime) {
      leaves.sort((a, b) => {
        const t1 = a?.activeTime ?? 0;
        const t2 = b?.activeTime ?? 0;
        return t2 - t1;
      });
    }

    return leaves;
  }

  /**
   * Loads a file into a WorkspaceLeaf based on navType
   *
   * @static
   * @async
   * @param {TFile} file
   * @param {(PaneType | boolean)} navType
   * @param {Workspace} workspace
   * @param {?OpenViewState} [openState]
   * @param {SplitDirection} [splitDirection='vertical'] if navType is 'split', the
   * direction to open the split. Defaults to 'vertical'
   * @returns {Promise<void>}
   */
  static async openFileInLeaf(
    file: TFile,
    navType: PaneType | boolean,
    workspace: Workspace,
    openState?: OpenViewState,
    splitDirection: SplitDirection = 'vertical',
  ): Promise<void> {
    const leaf =
      navType === 'split'
        ? workspace.getLeaf(navType, splitDirection)
        : workspace.getLeaf(navType);

    await leaf.openFile(file, openState);
  }

  /**
   * Determines whether to activate (make active and focused) an existing WorkspaceLeaf
   * (searches through all leaves), or create a new WorkspaceLeaf, or reuse an unpinned
   * WorkspaceLeaf, or create a new window in order to display file. This takes user
   * settings and event status into account.
   * @param  {MouseEvent|KeyboardEvent} evt navigation trigger event
   * @param  {TFile} file The file to display
   * @param  {string} errorContext Custom text to save in error messages
   * @param  {OpenViewState} openState? State to pass to the new, or activated view. If
   * falsy, default values will be used
   * @param  {WorkspaceLeaf} leaf? WorkspaceLeaf, or reference WorkspaceLeaf
   * (backlink, outline, etc..) to activate if it's already known
   * @param  {Mode} mode? Only Symbol mode has custom handling
   * @param  {boolean} shouldIncludeRefViews whether reference WorkspaceLeaves are valid
   * targets for activation
   * @returns void
   */
  navigateToLeafOrOpenFile(
    evt: MouseEvent | KeyboardEvent,
    file: TFile,
    errorContext: string,
    openState?: OpenViewState,
    leaf?: WorkspaceLeaf,
    mode?: Mode,
    shouldIncludeRefViews = false,
  ): void {
    this.navigateToLeafOrOpenFileAsync(
      evt,
      file,
      openState,
      leaf,
      mode,
      shouldIncludeRefViews,
    ).catch((reason) => {
      notifyError(`Error navigating to open file. ${errorContext}`, reason);
    });
  }

  /**
   * Determines whether to activate (make active and focused) an existing WorkspaceLeaf
   * (searches through all leaves), or create a new WorkspaceLeaf, or reuse an unpinned
   * WorkspaceLeaf, or create a new window in order to display file. This takes user
   * settings and event status into account.
   * @param  {MouseEvent|KeyboardEvent} evt navigation trigger event
   * @param  {TFile} file The file to display
   * @param  {OpenViewState} openState? State to pass to the new, or activated view. If
   * falsy, default values will be used
   * @param  {WorkspaceLeaf} leaf? WorkspaceLeaf, or reference WorkspaceLeaf
   * (backlink, outline, etc..) to activate if it's already known
   * @param  {Mode} mode? Only Symbol mode has custom handling
   * @param  {boolean} shouldIncludeRefViews whether reference WorkspaceLeaves are valid
   * targets for activation
   * @returns void
   */
  async navigateToLeafOrOpenFileAsync(
    evt: MouseEvent | KeyboardEvent,
    file: TFile,
    openState?: OpenViewState,
    leaf?: WorkspaceLeaf,
    mode?: Mode,
    shouldIncludeRefViews = false,
  ): Promise<void> {
    const { leaf: targetLeaf } = this.findMatchingLeaf(file, leaf, shouldIncludeRefViews);
    const isAlreadyOpen = !!targetLeaf;

    const { navType, splitDirection } = this.extractTabNavigationType(
      evt,
      isAlreadyOpen,
      mode,
    );

    await this.activateLeafOrOpenFile(
      navType,
      file,
      targetLeaf,
      openState,
      splitDirection,
    );
  }

  /**
   * Activates leaf (if provided), or load file into another leaf based on navType
   * @param  {PaneType|boolean} navType
   * @param  {TFile} file
   * @param  {WorkspaceLeaf} leaf? optional if supplied and navType is
   * false then leaf will be activated
   * @param  {OpenViewState} openState?
   * @param  {SplitDirection} splitDirection? if navType is 'split', the direction to
   * open the split
   * @returns void
   */
  async activateLeafOrOpenFile(
    navType: PaneType | boolean,
    file: TFile,
    leaf?: WorkspaceLeaf,
    openState?: OpenViewState,
    splitDirection?: SplitDirection,
  ): Promise<void> {
    // default to having the pane active and focused
    openState = openState ?? this.getOpenViewActiveState();

    if (leaf && navType === false) {
      const eState = openState?.eState;
      await this.activateLeaf(leaf, eState);
    } else {
      await Handler.openFileInLeaf(
        file,
        navType,
        this.app.workspace,
        openState,
        splitDirection,
      );
    }
  }

  /**
   * Renders the UI elements to display path information for file using the
   * stored configuration settings
   * @param  {HTMLElement} parentEl containing element, this should be the element with
   * the "suggestion-content" style
   * @param  {TFile} file
   * @param  {boolean} excludeOptionalFilename? set to true to hide the filename in cases
   * where when {PathDisplayFormat} is set to FolderPathFilenameOptional
   * @param  {SearchResult} match?
   * @param  {boolean} overridePathFormat? set to true force display the path and set
   * {PathDisplayFormat} to FolderPathFilenameOptional
   * @returns void
   */
  renderPath(
    parentEl: HTMLElement,
    file: TFile,
    excludeOptionalFilename?: boolean,
    match?: SearchResult,
    overridePathFormat?: boolean,
  ): void {
    if (!parentEl || !file) {
      return;
    }

    const isRoot = !folderPathFromPath(file.path);
    let format = this.settings.pathDisplayFormat;
    let hidePath =
      format === PathDisplayFormat.None || (isRoot && this.settings.hidePathIfRoot);

    if (overridePathFormat) {
      format = PathDisplayFormat.FolderPathFilenameOptional;
      hidePath = false;
    }

    if (!hidePath) {
      const path = this.getPathDisplayText(file, format, excludeOptionalFilename);
      this.renderBreadcrumb(parentEl, path, 'lucide-folder-open', match, ['qsp-path']);
    }
  }

  /**
   * Renders a breadcrumb UI element with an icon and content text.
   * This is a generalized method that can be used to render various types of
   * breadcrumbs (folder paths, headings, tags, etc.) with different icons.
   *
   * @param parentEl - The containing element, typically the element with
   *   "suggestion-content" style
   * @param content - The text content to display in the breadcrumb
   * @param iconName - The name of the icon to display (e.g., 'lucide-folder-open',
   *   'lucide-heading', 'lucide-tags')
   * @param match - Optional search result for highlighting matched text in the content
   * @param cssClasses - Optional additional CSS classes to apply to the wrapper element
   * @returns void
   */
  renderBreadcrumb(
    parentEl: HTMLElement,
    content: string,
    iconName: string,
    match?: SearchResult,
    cssClasses?: string[],
  ): void {
    if (!parentEl || !content) {
      return;
    }

    const baseClasses = ['suggestion-note', 'qsp-note'];
    if (cssClasses) {
      baseClasses.push(...cssClasses);
    }

    const wrapperEl = parentEl.createDiv({ cls: baseClasses });
    const iconEl = wrapperEl.createSpan({ cls: ['qsp-breadcrumb-indicator'] });
    setIcon(iconEl, iconName);

    const contentEl = wrapperEl.createSpan({ cls: 'qsp-breadcrumb' });
    renderResults(contentEl, content, match);
  }

  /**
   * Renders heading breadcrumbs for a given heading, showing the hierarchical path
   * of parent headings leading to the current heading. Breadcrumbs are only rendered
   * if the setting is enabled and the heading has parent headings (H1 headings have
   * no breadcrumbs).
   *
   * @param parentEl - The containing element, typically the element with
   *   "suggestion-content" style
   * @param item - The heading for which to render breadcrumbs
   * @param file - The file containing the heading
   * @param enabledSetting - Optional boolean to override the default setting check.
   *   If not provided, defaults to checking `this.settings.showHeadingBreadcrumbs`
   * @returns void
   */
  renderHeadingBreadcrumbs(
    parentEl: HTMLElement,
    item: HeadingCache,
    file: TFile,
    enabledSetting?: boolean,
  ): void {
    const isEnabled = enabledSetting ?? this.settings.showHeadingBreadcrumbs;

    if (!isEnabled || !parentEl || !item || !file) {
      return;
    }

    // H1 headings have no parent headings, so no breadcrumbs to render
    if (item.level === 1) {
      return;
    }

    const breadcrumbs = getHeadingBreadcrumbs(item, file, this.app.metadataCache);

    if (breadcrumbs.length === 0) {
      return;
    }

    // Determine if truncation will occur - truncation indicator rendered via CSS
    const { maxBreadcrumbDepth } = this.settings;
    const cssClasses = ['qsp-heading-breadcrumbs'];
    if (maxBreadcrumbDepth > 0 && breadcrumbs.length > maxBreadcrumbDepth) {
      cssClasses.push('qsp-truncated');
    }

    const formattedBreadcrumbs = formatHeadingBreadcrumbs(
      breadcrumbs,
      this.settings.headingBreadcrumbSeparator,
      maxBreadcrumbDepth,
    );

    if (formattedBreadcrumbs) {
      this.renderBreadcrumb(
        parentEl,
        formattedBreadcrumbs,
        'lucide-heading',
        undefined,
        cssClasses,
      );
    }
  }

  /**
   * Renders tags for a file as a breadcrumb element. Tags are extracted based on the
   * configured tag source setting (frontmatter, inline, or both), optionally filtered
   * against an exclusion list, and truncated if they exceed the max display limit.
   *
   * @param parentEl - The containing element, typically the element with "suggestion-content" style
   * @param file - The file to extract tags from
   * @returns void
   */
  renderTags(parentEl: HTMLElement, file: TFile): void {
    const { settings } = this;

    if (!settings.showTagsInSuggestions || !parentEl || !file) {
      return;
    }

    // Convert the exclusion array to a Set for the utility function
    const excludeTagsSet = new Set(settings.excludeTagsFromDisplay);

    const tags = getFileTags(
      file,
      this.app.metadataCache,
      settings.tagSource,
      excludeTagsSet,
    );

    if (tags.length === 0) {
      return;
    }

    // Handle max tags limit - truncation indicator is rendered via CSS
    let displayTags = tags;
    const cssClasses = ['qsp-tags-breadcrumbs'];
    if (settings.maxTagsToDisplay > 0 && tags.length > settings.maxTagsToDisplay) {
      displayTags = tags.slice(0, settings.maxTagsToDisplay);
      cssClasses.push('qsp-truncated');
    }

    const formattedTags = formatTags(
      displayTags,
      settings.tagDisplaySeparator,
      settings.removeHashPrefixFromTags,
    );

    if (formattedTags) {
      this.renderBreadcrumb(
        parentEl,
        formattedTags,
        'lucide-tags',
        undefined,
        cssClasses,
      );
    }
  }

  /**
   * Formats the path of file based on displayFormat
   * @param  {TFile} file
   * @param  {PathDisplayFormat} displayFormat
   * @param  {boolean} excludeOptionalFilename? Only applicable to
   * {PathDisplayFormat.FolderPathFilenameOptional}. When true will exclude the filename from the returned string
   * @returns string
   */
  getPathDisplayText(
    file: TFile,
    displayFormat: PathDisplayFormat,
    excludeOptionalFilename?: boolean,
  ): string {
    let text = '';

    if (file) {
      const folderPath = folderPathFromPath(file.path);
      const dirname = filenameFromPath(folderPath);
      const isRoot = !folderPath;

      // root path is expected to always be "/"
      const rootPath = this.app.vault.getRoot().path;

      switch (displayFormat) {
        case PathDisplayFormat.FolderWithFilename:
          text = isRoot ? `${file.name}` : normalizePath(`${dirname}/${file.name}`);
          break;
        case PathDisplayFormat.FolderOnly:
          text = isRoot ? rootPath : dirname;
          break;
        case PathDisplayFormat.Full:
          text = file.path;
          break;
        case PathDisplayFormat.FolderPathFilenameOptional:
          if (excludeOptionalFilename) {
            // add explicit trailing / for nested folders
            text = isRoot ? rootPath : `${folderPath}${rootPath}`;
          } else {
            text = this.getPathDisplayText(file, PathDisplayFormat.Full);
          }
          break;
      }
    }

    return text;
  }

  /**
   * Displays the primary suggestion content.
   * @param  {HTMLElement} parentEl containing element, this should be the element with
   * the "suggestion-item" style
   * @param  {string} content
   * @param  {SearchResult} match
   * @param  {number} offset?
   * @returns HTMLDivElement
   */
  renderContent(
    parentEl: HTMLElement,
    content: string,
    match: SearchResult,
    offset?: number,
  ): HTMLDivElement {
    const { contentEl, titleEl } = Handler.createContentStructureElements(parentEl);
    renderResults(titleEl, content, match, offset);

    return contentEl;
  }

  /**
   * Creates the DOM structure for displaying the primary suggestion content
   *
   * @static
   * @param {HTMLElement} parentEl
   * @returns {{
   *     contentEl: HTMLDivElement;
   *     titleEl: HTMLDivElement;
   *   }}
   */
  static createContentStructureElements(parentEl: HTMLElement): {
    contentEl: HTMLDivElement;
    titleEl: HTMLDivElement;
  } {
    const contentEl = parentEl.createDiv({
      cls: ['suggestion-content', 'qsp-content'],
    });

    const titleEl = contentEl.createDiv({
      cls: ['suggestion-title', 'qsp-title'],
    });

    return { contentEl, titleEl };
  }

  /**
   * Asynchronously renders (converts) markdown string content to an HTML element
   *
   * @param {App} app
   * @param {HTMLElement} containerEl The parent element for the rendered content. This
   * should usually be the 'suggestion-title' element.
   * @param {string} content The markdown source to render
   * @param {string} sourcePath The normalized path of this markdown file, used to resolve relative internal links
   * @returns {Promise<void>} settles once rendering (including any async embeds and
   * postprocessors) has finished. Failures are logged, so it never rejects.
   */
  static async renderMarkdownContentAsync(
    app: App,
    containerEl: HTMLElement,
    content: string,
    sourcePath: string,
  ): Promise<void> {
    try {
      await Handler.renderMarkdownContent(
        app,
        containerEl,
        content,
        sourcePath,
        ComponentManager.getRootComponent(),
      );
    } catch (reason) {
      logError('Error rendering markdown to html. ', reason, `content: ${content}`);
    }
  }

  /**
   * Renders (converts) markdown string content to an HTML element
   *
   * @async
   * @param {App} app
   * @param {HTMLElement} containerEl The parent element for the rendered content. This
   * should usually be the 'suggestion-title' element.
   * @param {string} content The markdown source to render
   * @param {string} sourcePath The normalized path of this markdown file, used to resolve relative internal links
   * @param {Component} component A parent component to manage the lifecycle of the rendered child components.
   * @returns {Promise<HTMLSpanElement>} the inline span wrapper containing the rendered
   * elements. The renderer's <p> is intentionally left in place (and neutralized by CSS)
   * because async postprocessors and embed loaders may still hold references to it.
   */
  static async renderMarkdownContent(
    app: App,
    containerEl: HTMLElement,
    content: string,
    sourcePath: string,
    component: Component,
  ): Promise<HTMLSpanElement> {
    const wrapperEl = containerEl.createSpan({ cls: ['qsp-rendered-container'] });
    await MarkdownRenderer.render(app, content, wrapperEl, sourcePath, component);
    return wrapperEl;
  }

  /** add the base suggestion styles to the suggestion container element
   * @param  {HTMLElement} parentEl container element
   * @param  {string[]} additionalStyles? optional styles to add
   */
  addClassesToSuggestionContainer(parentEl: HTMLElement, additionalStyles?: string[]) {
    const styles = ['mod-complex'];

    if (additionalStyles) {
      styles.push(...additionalStyles);
    }

    parentEl?.addClasses(styles);
  }

  /**
   * Separate match into two groups, one that only matches the path segment of file, and
   * a second that only matches the filename segment
   * @param  {PathSegments} pathSegments
   * @param  {SearchResult} match
   * @returns {SearchResult; SearchResult}
   */
  splitSearchMatchesAtBasename(
    pathSegments: PathSegments,
    match: SearchResult,
  ): { pathMatch: SearchResult; basenameMatch: SearchResult } {
    let basenameMatch: SearchResult = null;
    let pathMatch: SearchResult = null;

    // function to re-anchor offsets by a certain amount
    const decrementOffsets = (offsets: SearchMatches, amount: number) => {
      offsets.forEach((offset) => {
        offset[0] -= amount;
        offset[1] -= amount;
      });
    };

    if (pathSegments && match?.matches) {
      const nameIndex = pathSegments.path.lastIndexOf(pathSegments.basename);

      if (nameIndex >= 0) {
        const { matches, score } = match;
        const matchStartIndex = matches[0][0];
        const matchEndIndex = matches[matches.length - 1][1];

        if (matchStartIndex >= nameIndex) {
          // the entire match offset is in the basename segment, so match can be used
          // for basename
          basenameMatch = match;
          decrementOffsets(basenameMatch.matches, nameIndex);
        } else if (matchEndIndex <= nameIndex) {
          // the entire match offset is in the path segment
          pathMatch = match;
        } else {
          // the match offset spans both path and basename, so they will have to
          // to be split up. Note that the entire SearchResult can span both, and
          // a single SearchMatchPart inside the SearchResult can also span both
          let i = matches.length;
          while (i--) {
            const matchPartStartIndex = matches[i][0];
            const matchPartEndIndex = matches[i][1];
            const nextMatchPartIndex = i + 1;

            if (matchPartEndIndex <= nameIndex) {
              // the last path segment MatchPart ends cleanly in the path segment
              pathMatch = { score, matches: matches.slice(0, nextMatchPartIndex) };

              basenameMatch = { score, matches: matches.slice(nextMatchPartIndex) };
              decrementOffsets(basenameMatch.matches, nameIndex);
              break;
            } else if (matchPartStartIndex < nameIndex) {
              // the last MatchPart starts in path segment and ends in basename segment
              // adjust the end of the path segment MatchPart to finish at the end
              // of the path segment
              let offsets = matches.slice(0, nextMatchPartIndex);
              offsets[offsets.length - 1] = [matchPartStartIndex, nameIndex];
              pathMatch = { score, matches: offsets };

              // adjust the beginning of the first basename segment MatchPart to start
              // at the beginning of the basename segment
              offsets = matches.slice(i);
              decrementOffsets(offsets, nameIndex);
              offsets[0][0] = 0;
              basenameMatch = { score, matches: offsets };
              break;
            }
          }
        }
      }
    }

    return { pathMatch, basenameMatch };
  }

  /**
   * Display the provided information as a suggestion with the content, tags,
   * and path information on separate lines
   * @param  {HTMLElement} parentEl
   * @param  {string[]} parentElStyles
   * @param  {string} primaryString
   * @param  {TFile} file
   * @param  {MatchType} matchType
   * @param  {SearchResult} match
   * @param  {} excludeOptionalFilename=true
   * @returns HTMLDivElement
   */
  renderAsFileInfoPanel(
    parentEl: HTMLElement,
    parentElStyles: string[],
    primaryString: string,
    file: TFile,
    matchType: MatchType,
    match: SearchResult,
    excludeOptionalFilename = true,
  ): HTMLDivElement {
    let primaryMatch: SearchResult = null;
    let pathMatch: SearchResult = null;

    if (primaryString?.length) {
      if (matchType === MatchType.Primary) {
        primaryMatch = match;
      } else if (matchType === MatchType.Path) {
        pathMatch = match;
      }
    } else if (file) {
      primaryString = file.basename;

      if (matchType === MatchType.Basename) {
        primaryMatch = match;
      } else if (matchType === MatchType.Path) {
        // MatchType.ParentPath can span both filename and basename
        // (partial match in each) so try to split the match offsets
        ({ pathMatch, basenameMatch: primaryMatch } = this.splitSearchMatchesAtBasename(
          file,
          match,
        ));
      }
    }

    this.addClassesToSuggestionContainer(parentEl, parentElStyles);

    const contentEl = this.renderContent(parentEl, primaryString, primaryMatch);
    this.renderPath(contentEl, file, excludeOptionalFilename, pathMatch, !!pathMatch);
    this.renderTags(contentEl, file);

    return contentEl;
  }

  /**
   * Returns the currently active leaf across all root workspace splits
   * @returns WorkspaceLeaf | null
   */
  getActiveLeaf(): WorkspaceLeaf | null {
    return Handler.getActiveLeaf(this.app.workspace);
  }

  /**
   * Returns the currently active leaf across all root workspace splits
   * @param  {Workspace} workspace
   * @returns WorkspaceLeaf | null
   */
  static getActiveLeaf(workspace: Workspace): WorkspaceLeaf | null {
    const leaf = workspace?.getActiveViewOfType(View)?.leaf;
    return leaf ?? null;
  }

  /**
   * Displays extra flair icons for an item, and adds any associated css classes
   * to parentEl
   * @param  {HTMLElement} parentEl the suggestion container element
   * @param  {AnySuggestion} sugg the suggestion item
   * @param  {HTMLDivElement=null} flairContainerEl optional, if null, it will be created
   * @returns HTMLDivElement the flairContainerEl that was passed in or created
   */
  renderOptionalIndicators(
    parentEl: HTMLElement,
    sugg: AnySuggestion,
    flairContainerEl: HTMLDivElement = null,
  ): HTMLDivElement {
    const { settings } = this;

    const indicatorData = new Map<keyof AnySuggestion, Record<string, string>>();
    indicatorData.set('isRecent', {
      iconName: 'history',
      parentElClass: 'qsp-recent-file',
      indicatorElClass: 'qsp-recent-indicator',
    });

    indicatorData.set('isOpenInEditor', {
      iconName: 'lucide-file-edit',
      parentElClass: 'qsp-open-editor',
      indicatorElClass: 'qsp-editor-indicator',
    });

    indicatorData.set('isBookmarked', {
      iconName: 'lucide-bookmark',
      parentElClass: 'qsp-bookmarked-file',
      indicatorElClass: 'qsp-bookmarked-indicator',
    });

    if (!flairContainerEl) {
      flairContainerEl = this.createFlairContainer(parentEl);
    }

    if (settings.showOptionalIndicatorIcons) {
      const file = getDestinationFileForSuggestion(sugg);
      this.renderFileExtensionIndicator(flairContainerEl, file, settings);

      for (const [state, data] of indicatorData.entries()) {
        if (sugg[state] === true) {
          if (data.parentElClass) {
            parentEl?.addClass(data.parentElClass);
          }

          this.renderIndicator(flairContainerEl, [data.indicatorElClass], data.iconName);
        }
      }
    }

    return flairContainerEl;
  }

  /**
   * @param  {HTMLDivElement} flairContainerEl
   * @param  {string[]} indicatorClasses additional css classes to add to flair element
   * @param  {string} svgIconName? the name of the svg icon to use
   * @param  {string} indicatorText? the text content of the flair element
   * @returns HTMLElement the flair icon wrapper element
   */
  renderIndicator(
    flairContainerEl: HTMLDivElement,
    indicatorClasses: string[],
    svgIconName?: string,
    indicatorText?: string,
  ): HTMLElement {
    const cls = ['suggestion-flair', ...indicatorClasses];
    const flairEl = flairContainerEl?.createSpan({ cls });

    if (flairEl) {
      if (svgIconName) {
        flairEl.addClass('svg-icon');
        setIcon(flairEl, svgIconName);
      }

      if (indicatorText) {
        flairEl.setText(indicatorText);
      }
    }

    return flairEl;
  }

  /**
   * Displays the file extension as a flair icon.
   * @param  {HTMLDivElement} flairContainerEl
   * @param  {TFile} file the file whose extension should be displayed as a flair
   * @param  {SwitcherPlusSettings} config
   * @returns HTMLDivElement the rendered flair indicator element
   */
  renderFileExtensionIndicator(
    flairContainerEl: HTMLDivElement,
    file: TFile,
    config: SwitcherPlusSettings,
  ): HTMLDivElement {
    let flairEl: HTMLDivElement = null;
    const { isFileExtensionIndicatorsEnabled, excludeFileExtensionIndicators } = config;

    if (!isFileExtensionIndicatorsEnabled || !file) {
      return flairEl;
    }

    if (!excludeFileExtensionIndicators?.includes(file.extension)) {
      flairEl = flairContainerEl?.createDiv({
        cls: ['suggestion-flair', 'nav-file-tag', 'qsp-file-ext-indicator'],
        text: file.extension,
      });
    }

    return flairEl;
  }

  /**
   * Creates a child Div element with the appropriate css classes for flair icons
   * @param  {HTMLElement} parentEl
   * @returns HTMLDivElement
   */
  createFlairContainer(parentEl: HTMLElement): HTMLDivElement {
    return parentEl?.createDiv({ cls: ['suggestion-aux', 'qsp-aux'] });
  }

  /**
   * Retrieves a TFile object using path. Return null if path does not represent
   * a TFile object.
   * @param  {string} path
   * @returns TFile|null
   */
  getTFileByPath(path: string): TFile | null {
    return getTFileByPath(path, this.app.vault);
  }

  /**
   * Downranks suggestions for files that live in Obsidian ignored paths, or,
   * increases the suggestion score by a factor specified in settings. This instance
   * version just forwards to the static version
   * @param  {V} sugg the suggestion objects
   * @returns V
   */
  applyMatchPriorityPreferences<
    U,
    V extends Omit<Suggestion<U>, 'file' | 'item'> & { file?: TFile },
  >(sugg: V): V {
    return Handler.applyMatchPriorityPreferences(
      sugg,
      this.settings,
      this.app.metadataCache,
    );
  }

  /**
   * Determines whether searches should look for acronym matches. When the adjustment has
   * no effect, detection stays off so that matching and highlighting don't change either.
   * @returns boolean
   */
  shouldDetectAcronymMatches(): boolean {
    const { isEnabled, adjustments } = this.settings.matchPriorityAdjustments;
    const getFactor = Handler.createMatchPriorityFactorResolver(adjustments ?? {});

    return isEnabled && getFactor('isAcronymMatch') !== 0;
  }

  /**
   * Creates a resolver over match-priority adjustment collections. Missing
   * keys and non-numeric values resolve to 0 so malformed settings never
   * poison a score.
   */
  static createMatchPriorityFactorResolver(
    adjustments: Record<string, MatchPriorityData>,
  ): MatchPriorityFactorResolver {
    return (key, collection = adjustments) => {
      let val = 0;

      if (Object.prototype.hasOwnProperty.call(collection, key)) {
        val = Number(collection[key]?.value);
      }

      return isNaN(val) ? 0 : val;
    };
  }

  /**
   * Returns the factor contributed by the suggestion itself. The
   * heading-level factor (h1..h6) for heading suggestions, plus any factor
   * registered for the suggestion's type, plus the acronym factor when the
   * query matched the initials of its words. Types handled by dedicated flags
   * elsewhere (e.g. isBookmarked) should not also be registered by type,
   * otherwise they would be counted twice.
   */
  static getPerSuggestionFactor(
    sugg: { type: SuggestionType; match?: SuggestionMatch },
    getFactor: MatchPriorityFactorResolver,
  ): number {
    let factor = 0;

    if (isHeadingSuggestion(sugg)) {
      factor += getFactor(`h${sugg.item?.level}`);
    }

    factor += getFactor(sugg.type.toString());

    if (sugg.match?.isAcronymMatch) {
      factor += getFactor('isAcronymMatch');
    }

    return factor;
  }

  /**
   * Scales a score by a match-priority factor, so that a factor of 1 makes a match count
   * as MATCH_PRIORITY_BASE times better and -1 as that many times worse. The factor is an
   * exponent so that factors can be summed, matches with the same total keep their
   * relative order, and opposite factors cancel out.
   */
  static calculateAdjustedScore(score: number, factor: number): number {
    // Higher scores are better, so a negative score improves by shrinking towards 0
    const exponent = score < 0 ? -factor : factor;
    return score * Math.pow(MATCH_PRIORITY_BASE, exponent);
  }

  /**
   * Downranks suggestions for files that live in Obsidian ignored paths, or,
   * increases the suggestion score by a factor specified in settings.
   * @param  {V} sugg the suggestion objects
   * @param  {SwitcherPlusSettings} settings
   * @param  {MetadataCache} metadataCache
   * @returns V
   */
  static applyMatchPriorityPreferences<
    U,
    V extends Omit<Suggestion<U>, 'file' | 'item'> & { file?: TFile },
  >(sugg: V, settings: SwitcherPlusSettings, metadataCache: MetadataCache): V {
    if (sugg?.match) {
      const { match, type, file } = sugg;

      if (file && metadataCache?.isUserIgnored(file.path)) {
        // downrank suggestions that are in an obsidian ignored paths
        sugg.downranked = true;
        sugg.match.score -= 10;
      } else if (settings?.matchPriorityAdjustments?.isEnabled) {
        const { matchPriorityAdjustments } = settings;
        const adjustments = matchPriorityAdjustments.adjustments ?? {};
        const fileExtAdjustments = matchPriorityAdjustments.fileExtAdjustments ?? {};
        let factor = 0;

        const getFactor = Handler.createMatchPriorityFactorResolver(adjustments);

        const getFactorConstrained = (searchType: SuggestionType, searchKey: keyof V) => {
          let val = 0;

          if ((searchType !== null && searchType === type) || sugg[searchKey]) {
            val = getFactor(searchKey as string);
          }

          return val;
        };

        factor += getFactorConstrained(SuggestionType.Bookmark, 'isBookmarked');
        factor += getFactorConstrained(SuggestionType.EditorList, 'isOpenInEditor');
        factor += getFactorConstrained(null, 'isRecent');
        factor += getFactorConstrained(null, 'isAttachment');
        factor += getFactor(file?.extension, fileExtAdjustments);
        factor += Handler.getPerSuggestionFactor(sugg, getFactor);

        match.score = Handler.calculateAdjustedScore(match.score, factor);
      }
    }

    return sugg;
  }

  /**
   * Sets isOpenInEditor, isRecent, isBookmarked, isAttachment, status of sugg
   * based on currentWorkspaceEnvList
   * @param  {WorkspaceEnvList} currentWorkspaceEnvList
   * @param  {V} sugg
   * @returns V
   */
  static updateWorkspaceEnvListStatus<U, V extends Omit<Suggestion<U>, 'item'>>(
    currentWorkspaceEnvList: WorkspaceEnvList,
    sugg: V,
  ): V {
    if (currentWorkspaceEnvList && sugg?.file) {
      const { file } = sugg;

      sugg.isOpenInEditor = currentWorkspaceEnvList.openWorkspaceFiles?.has(file);
      sugg.isRecent = currentWorkspaceEnvList.mostRecentFiles?.has(file);
      sugg.isBookmarked = currentWorkspaceEnvList.fileBookmarks?.has(file);

      sugg.isAttachment = currentWorkspaceEnvList.attachmentFileExtensions?.has(
        file.extension,
      );
    }

    return sugg;
  }

  /**
   * Renders a suggestion hint for creating a new note
   * @param  {HTMLElement} parentEl
   * @param  {string} filename
   * @returns HTMLDivElement
   */
  renderFileCreationSuggestion(parentEl: HTMLElement, filename: string): HTMLDivElement {
    this.addClassesToSuggestionContainer(parentEl);
    const contentEl = this.renderContent(parentEl, filename, null);

    const auxEl = parentEl.createDiv({ cls: 'suggestion-aux' });
    auxEl.createSpan({ cls: 'suggestion-action', text: 'Enter to create' });

    return contentEl;
  }

  /**
   * Creates a new note in the vault with filename. Uses evt to determine the
   * navigation type (reuse tab, new tab, new window) to use for opening the newly
   * created note.
   * @param  {string} filename
   * @param  {MouseEvent|KeyboardEvent} evt
   * @returns void
   */
  createFile(filename: string, evt: MouseEvent | KeyboardEvent): void {
    const { workspace } = this.app;
    const { navType } = this.extractTabNavigationType(evt);
    const activeView = workspace.getActiveViewOfType(FileView);
    let sourcePath = '';

    // Files outside the vault (TExternalFile) have a "file:" path prefix. When given one as
    // the source path, openLinkText only looks for the file next to it on disk and shows
    // "File not found" instead of creating it. Use an empty source path so the new file
    // is created in the vault.
    if (activeView?.file && !activeView.file.path.startsWith('file:')) {
      sourcePath = activeView.file.path;
    }

    workspace
      .openLinkText(filename, sourcePath, navType, { active: true })
      .catch((err) => {
        notifyError('Error creating new file. ', err);
      });
  }

  /**
   * Returns the state information for how to configure the View when opening
   * sugg in an editor.
   *
   * @param {?T} [sugg]
   * @param {?{ active?: boolean; focus?: boolean }} [options]
   * @returns {OpenViewState}
   */
  getOpenViewState(
    sugg?: T,
    options?: { active?: boolean; focus?: boolean },
  ): OpenViewState {
    const activeLinePos = this.getPreferredViewLinePosition(sugg);
    const { eState } = this.getOpenViewLinePositionState(activeLinePos);
    const activeState = this.getOpenViewActiveState(options);
    Object.assign(activeState.eState, eState);

    return activeState;
  }

  /**
   * Returns the state information for how to configure wether or not the View should
   * be active and focused. The default value for .active and .focus is true.
   *
   * @param {?{ active?: boolean; focus?: boolean }} [options]
   * @returns {OpenViewState}
   */
  getOpenViewActiveState(options?: { active?: boolean; focus?: boolean }): OpenViewState {
    const { active, focus } = Object.assign({ active: true, focus: true }, options);

    return {
      active,
      eState: {
        active,
        focus,
      },
    };
  }

  /**
   * Returns the position of the active line for a View. Subclasses override
   * to consume the suggestion; the base implementation ignores it.
   *
   * @param {?T} [_sugg]
   * @returns {Pos}
   */
  getPreferredViewLinePosition(_sugg?: T): Pos {
    const loc: Loc = { line: 0, col: 0, offset: 0 };
    return { start: loc, end: loc };
  }

  /**
   * Returns the eState information for where to place the cursor in the viewport
   * based on position when opening an editor view.
   *
   * @param {?Pos} position
   * @returns {OpenViewState}
   */
  getOpenViewLinePositionState(position?: Pos): OpenViewState {
    const startLoc = Object.assign({ line: 0, col: 0, offset: 0 }, position?.start);
    const endLoc = Object.assign({ line: 0, col: 0, offset: 0 }, position?.end);
    const { line, col } = startLoc;

    return {
      eState: {
        startLoc,
        endLoc,
        line,
        cursor: {
          from: { line, ch: col },
          to: { line, ch: col },
        },
      },
    };
  }
}
