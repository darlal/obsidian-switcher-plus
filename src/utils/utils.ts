import {
  App,
  HeadingCache,
  InstalledPlugin,
  LinkCache,
  QuickSwitcherPluginInstance,
  TagCache,
  TFile,
  TFolder,
  PluginInstance,
  FileManager,
  ReferenceCache,
  parseLinktext,
  Vault,
  normalizePath,
  WorkspaceLeaf,
  stripHeadingForLink,
  GlobalSearchPluginInstance,
  MetadataCache,
  Notice,
} from 'obsidian';
import {
  SymbolSuggestion,
  EditorSuggestion,
  FileSuggestion,
  AliasSuggestion,
  UnresolvedSuggestion,
  AnySystemSuggestion,
  HeadingSuggestion,
  AnySuggestion,
  AnyExSuggestion,
  LinkType,
  SuggestionType,
  CalloutCache,
  Mode,
  BookmarksSuggestion,
  TagSource,
} from 'src/types';
import { FrontMatterParser } from 'src/utils/frontMatterParser';

/**
 * File extensions treated as first-class ("core") Obsidian content types.
 * Files with these extensions are always searchable, regardless of the
 * showAttachments / showAllFileTypes system settings that gate other
 * (external) file types.
 */
export const CORE_FILE_EXTENSIONS = new Set(['md', 'canvas', 'base']);

export function isOfType<T>(
  obj: unknown,
  discriminator: keyof T,
  val?: unknown,
): obj is T {
  let ret = false;

  if (obj && (obj as T)[discriminator] !== undefined) {
    ret = true;
    if (val !== undefined && val !== obj[discriminator]) {
      ret = false;
    }
  }

  return ret;
}

export function isSymbolSuggestion(obj: unknown): obj is SymbolSuggestion {
  return isOfType<SymbolSuggestion>(obj, 'type', SuggestionType.SymbolList);
}

export function isEditorSuggestion(obj: unknown): obj is EditorSuggestion {
  return isOfType<EditorSuggestion>(obj, 'type', SuggestionType.EditorList);
}

export function isHeadingSuggestion(obj: unknown): obj is HeadingSuggestion {
  return isOfType<HeadingSuggestion>(obj, 'type', SuggestionType.HeadingsList);
}

export function isFileSuggestion(obj: unknown): obj is FileSuggestion {
  return isOfType<FileSuggestion>(obj, 'type', SuggestionType.File);
}

export function isAliasSuggestion(obj: unknown): obj is AliasSuggestion {
  return isOfType<AliasSuggestion>(obj, 'type', SuggestionType.Alias);
}

export function isUnresolvedSuggestion(obj: unknown): obj is UnresolvedSuggestion {
  return isOfType<UnresolvedSuggestion>(obj, 'type', SuggestionType.Unresolved);
}

export function isBookmarksSuggestion(obj: unknown): obj is BookmarksSuggestion {
  return isOfType<BookmarksSuggestion>(obj, 'type', SuggestionType.Bookmark);
}

export function isSystemSuggestion(obj: unknown): obj is AnySystemSuggestion {
  return isFileSuggestion(obj) || isUnresolvedSuggestion(obj) || isAliasSuggestion(obj);
}

export function isExSuggestion(sugg: AnySuggestion): sugg is AnyExSuggestion {
  return sugg && !isSystemSuggestion(sugg);
}

export function isHeadingCache(obj: unknown): obj is HeadingCache {
  return isOfType<HeadingCache>(obj, 'level');
}

export function isTagCache(obj: unknown): obj is TagCache {
  return isOfType<TagCache>(obj, 'tag');
}

export function isCalloutCache(obj: unknown): obj is CalloutCache {
  return isOfType<CalloutCache>(obj, 'type', 'callout');
}

export function isTFile(obj: unknown): obj is TFile {
  return isOfType<TFile>(obj, 'extension');
}

export function isTFolder(obj: unknown): obj is TFolder {
  return isOfType<TFolder>(obj, 'children');
}

/**
 * Returns the CSS class encoding a heading's level (e.g. "qsp-headings-l2").
 * Shared by the Headings-mode suggestion renderer and the Plus-mode
 * match-item renderer so the class template cannot drift between the two
 * (the level classes are styling hooks defined in styles.css).
 */
export function headingLevelClass(level: number): string {
  return `qsp-headings-l${level}`;
}

/**
 * Returns a mode trigger with each space replaced by a visible "␣" (U+2423),
 * for display only. Otherwise a trailing space, as in the default "edt "
 * trigger, is indiscernible to the user.
 */
export function modeTriggerDisplayStr(trigger: string): string {
  return trigger.replaceAll(' ', '␣');
}

export function getInternalPluginById(app: App, id: string): InstalledPlugin {
  return app?.internalPlugins?.getPluginById(id);
}

export function getInternalEnabledPluginById(app: App, id: string): PluginInstance {
  return app?.internalPlugins?.getEnabledPluginById(id);
}

export function getSystemSwitcherInstance(app: App): QuickSwitcherPluginInstance {
  const plugin = getInternalPluginById(app, 'switcher');
  return plugin?.instance as QuickSwitcherPluginInstance;
}

export function getSystemGlobalSearchInstance(app: App): GlobalSearchPluginInstance {
  return getInternalEnabledPluginById(app, 'global-search') as GlobalSearchPluginInstance;
}
/**
 * @returns Array The string names for all the available Modes.
 */
export function getModeNames(): Array<keyof typeof Mode> {
  return Object.values(Mode)
    .filter((v) => isNaN(Number(v)))
    .sort() as Array<keyof typeof Mode>;
}

/**
 * Returns an array of Modes that operate on specific, named source files, such
 * as Symbol/RelatedItems modes
 *
 * @export
 * @returns {Mode[]}
 */
export function getSourcedModes(): Mode[] {
  return [Mode.RelatedItemsList, Mode.SymbolList];
}

export function stripMDExtensionFromPath(file: TFile): string {
  let retVal: string = null;

  if (file) {
    const { path } = file;
    retVal = path;

    if (file.extension === 'md') {
      const index = path.lastIndexOf('.');

      if (index !== -1 && index !== path.length - 1 && index !== 0) {
        retVal = path.slice(0, index);
      }
    }
  }

  return retVal;
}

export function filenameFromPath(path: string): string {
  let filename = null;

  if (path) {
    const normalizedPath = normalizePath(path);
    const index = normalizedPath.lastIndexOf('/');
    filename = index === -1 ? normalizedPath : normalizedPath.slice(index + 1);
  }

  return filename;
}

/**
 * Returns the vault relative path of the folder containing path. Derived from the
 * path string because Obsidian can leave TAbstractFile.parent null in some cases.
 *
 * @param path - vault relative file path
 * @returns the folder path, or an empty string when path is at the vault root
 */
export function folderPathFromPath(path: string): string {
  const index = path ? path.lastIndexOf('/') : -1;
  return index === -1 ? '' : path.slice(0, index);
}

/**
 * Shows an Obsidian Notice toast prefixed with "Switcher++:" and logs the
 * details to console.error. Use for runtime failures that the user initiated
 * and should be told about (e.g. navigation or IO operations that failed
 * silently). For background or per-item failures where a toast would spam,
 * use {@link logError}.
 *
 * @param userMessage - body of the toast; will be prefixed with "Switcher++: "
 * @param err - optional value to pass alongside the message to console.error
 */
export function notifyError(userMessage: string, err?: unknown): void {
  new Notice(`Switcher++: ${userMessage}`);
  logError(userMessage, err);
}

/**
 * Shows an Obsidian Notice toast prefixed with "Switcher++:" and logs the same
 * message to console.warn. Use for problems the user should fix but that don't
 * stop the plugin working (e.g. conflicting settings found at startup). For
 * failures use {@link notifyError}; to only log, use {@link logWarn}.
 *
 * @param userMessage - body of the toast; will be prefixed with "Switcher++: "
 * @param duration - optional time in milliseconds before the toast hides itself
 */
export function notifyWarn(userMessage: string, duration?: number): void {
  new Notice(`Switcher++: ${userMessage}`, duration);
  logWarn(userMessage);
}

/**
 * Logs a message to the developer console via console.error prefixed with "Switcher++: ".
 * Use for background or per-item failures that should not interrupt the user (e.g.
 * per-file parse errors during symbol enumeration, or one-shot startup
 * failures the user can't act on). For user-initiated failures that warrant
 * a toast, use {@link notifyError}.
 *
 * @param message - log message
 * @param rest - additional values to log (e.g. the error object)
 */
export function logError(message: string, ...rest: unknown[]): void {
  console.error(`Switcher++: ${message}`, ...rest);
}

/**
 * Logs a message to the developer console via console.warn prefixed with "Switcher++: ".
 * Use for non-error conditions worth surfacing to developers — misconfiguration,
 * duplicate initialization, or other "shouldn't happen but we'll continue" cases.
 * For actual failures use {@link logError} or {@link notifyError}.
 *
 * @param message - log message
 * @param rest - additional values to log
 */
export function logWarn(message: string, ...rest: unknown[]): void {
  console.warn(`Switcher++: ${message}`, ...rest);
}

export function matcherFnForRegExList(
  regExStrings: string[],
): (input: string) => boolean {
  regExStrings = regExStrings ?? [];
  const regExList: RegExp[] = [];

  for (const str of regExStrings) {
    try {
      const rx = new RegExp(str);
      regExList.push(rx);
    } catch (err) {
      logError(`Error creating RegExp from string: ${str}`, err);
    }
  }

  const isMatchFn: (input: string) => boolean = (input) => {
    for (const rx of regExList) {
      if (rx.test(input)) {
        return true;
      }
    }

    return false;
  };

  return isMatchFn;
}

export function getLinkType(linkCache: LinkCache): LinkType {
  let type = LinkType.None;

  if (linkCache) {
    // remove the display text before trying to parse the link target
    const linkStr = linkCache.link.split('|')[0];

    if (linkStr.includes('#^')) {
      type = LinkType.Block;
    } else if (linkStr.includes('#')) {
      type = LinkType.Heading;
    } else {
      type = LinkType.Normal;
    }
  }

  return type;
}

/**
 * Retrieves a TFile object using path. Return null if path does not represent
 * a TFile object.
 * @param  {string} path
 * @param  {Vault} vault
 * @returns TFile
 */
export function getTFileByPath(path: string, vault: Vault): TFile | null {
  return vault?.getFileByPath(path);
}

/**
 * Returns the underlying source file associated with the view of leaf. If leaf is
 * deferred, it will retrieve the source file from view state without loading the view.
 *
 * @export
 * @param {WorkspaceLeaf} leaf
 * @returns {(TFile | null)}
 */
export function getTFileFromLeaf(leaf: WorkspaceLeaf): TFile | null {
  let file: TFile = null;

  if (!leaf) {
    return file;
  }

  if (leaf.isDeferred) {
    // Oct 2024: Obsidian 1.7.4 deferred views contain view state that includes the
    // source file path for the view.
    const filepath = leaf.getViewState()?.state?.file as string;

    if (filepath) {
      file = getTFileByPath(filepath, leaf.app?.vault);
    }
  } else if (leaf.view?.file) {
    // If the leaf is not deferred then the file object is directly accessible from the View.
    file = leaf.view.file;
  }

  return file;
}

export function generateMarkdownLink(
  fileManager: FileManager,
  vault: Vault,
  sugg: AnySuggestion,
  sourcePath: string,
  options?: { useBasenameAsAlias?: boolean; useHeadingAsAlias?: boolean },
): string {
  let linkStr: string = null;
  options = Object.assign({ useBasenameAsAlias: true, useHeadingAsAlias: true }, options);

  if (sugg) {
    let destFile = getDestinationFileForSuggestion(sugg);
    let alias = null;
    let subpath = null;

    switch (sugg.type) {
      case SuggestionType.Unresolved:
        linkStr = generateMarkdownLinkForUnresolved(sugg.linktext);
        break;
      case SuggestionType.Alias:
        alias = sugg.alias;
        break;
      case SuggestionType.Bookmark: {
        const { item } = sugg;
        if (item.type === 'file' && item.title) {
          alias = item.title;
        }
        break;
      }
      case SuggestionType.HeadingsList: {
        const { heading } = sugg.item;
        ({ subpath, alias } = sanitizeStringForLinkSubpath(
          heading,
          options.useHeadingAsAlias,
        ));
        break;
      }
      case SuggestionType.SymbolList: {
        const {
          item: { symbol },
        } = sugg;

        if (isHeadingCache(symbol)) {
          ({ subpath, alias } = sanitizeStringForLinkSubpath(
            symbol.heading,
            options.useHeadingAsAlias,
          ));
        } else if (isOfType<ReferenceCache>(symbol, 'link')) {
          // Test if the link matches the external link format [text](url)
          const isExternalLink = new RegExp(/^\[(.*?)\]\((.+?)\)/).test(symbol.original);

          if (isExternalLink) {
            linkStr = symbol.original;
          } else {
            linkStr = generateMarkdownLinkForReferenceCache(
              fileManager,
              vault,
              sourcePath,
              symbol,
              destFile,
              options.useBasenameAsAlias,
            );
          }
        } else {
          // Disable link generation for other symbol types by setting destFile to null
          destFile = null;
        }
        break;
      }
      case SuggestionType.RelatedItemsList: {
        const { item } = sugg;
        if (item.unresolvedText) {
          linkStr = generateMarkdownLinkForUnresolved(item.unresolvedText);
        }
        break;
      }
    }

    if (destFile && !linkStr) {
      // if an alias has be not identified use the filename as alias
      if (!alias && options.useBasenameAsAlias) {
        alias = destFile.basename;
      }

      linkStr = fileManager.generateMarkdownLink(destFile, sourcePath, subpath, alias);
    }
  }

  return linkStr;
}

function sanitizeStringForLinkSubpath(
  input: string,
  useInputAsAlias: boolean,
): { subpath: string; alias: string | null } {
  const sanitizedInput = stripHeadingForLink(input);

  return {
    subpath: `#${sanitizedInput}`,
    alias: useInputAsAlias ? sanitizedInput : null,
  };
}

/**
 * Determines if sugg is a file-based suggestion, and if so, returns the associated
 * destination TFile. Otherwise returns null.
 * @param  {AnySuggestion} sugg
 * @returns TFile|null
 */
export function getDestinationFileForSuggestion(sugg: AnySuggestion): TFile | null {
  let destFile: TFile = null;
  const fileSuggTypes = [
    SuggestionType.Alias,
    SuggestionType.Bookmark,
    SuggestionType.HeadingsList,
    SuggestionType.SymbolList,
    SuggestionType.RelatedItemsList,
    SuggestionType.EditorList,
    SuggestionType.File,
  ];

  if (fileSuggTypes.includes(sugg?.type)) {
    // For file based suggestions, get the destination file
    destFile = (sugg as { file: TFile }).file;
  }

  return destFile;
}

function generateMarkdownLinkForUnresolved(path: string, displayText?: string): string {
  displayText = displayText?.length ? `|${displayText}` : '';
  return `[[${path}${displayText}]]`;
}

function generateMarkdownLinkForReferenceCache(
  fileManager: FileManager,
  vault: Vault,
  sourcePath: string,
  refCache: ReferenceCache,
  refCacheSourceFile: TFile,
  useBasenameAsAlias: boolean,
): string {
  const { link, displayText } = refCache;
  const { path, subpath } = parseLinktext(link);
  let alias = displayText;
  let destFile: TFile = null;
  let linkStr: string = null;

  if (!path?.length) {
    // the path portion of the link is empty, meaning the destination path
    // is the file that contains the ReferenceCache
    destFile = refCacheSourceFile;
  } else {
    destFile = getTFileByPath(path, vault);
  }

  if (destFile) {
    if (!alias?.length && useBasenameAsAlias) {
      alias = destFile.basename;
    }

    linkStr = fileManager.generateMarkdownLink(destFile, sourcePath, subpath, alias);
  } else {
    linkStr = generateMarkdownLinkForUnresolved(path, alias);
  }

  return linkStr;
}

/**
 * Extracts the hierarchical parent headings for a given heading. This builds a breadcrumb
 * trail that represents the heading's position in the document hierarchy.
 *
 * The headings above the target are walked backwards (bottom-up), each one with a
 * lower level than the most recently found ancestor is the next ancestor, until an
 * H1 or the top of the file is reached.
 *
 * @param heading - The heading for which to extract breadcrumbs
 * @param file - The file containing the heading
 * @param metadataCache - The Obsidian metadata cache to retrieve file headings
 * @returns Array of HeadingCache objects representing parent headings, sorted by level (H1 → H2 → H3)
 */
export function getHeadingBreadcrumbs(
  heading: HeadingCache,
  file: TFile,
  metadataCache: MetadataCache,
): HeadingCache[] {
  const allHeadings = metadataCache.getFileCache(file)?.headings ?? [];
  const headingLine = heading.position.start.line;

  // Headings from the cache are expected to be in document order, so walking the array
  // backwards walks the file bottom-up
  const breadcrumbs: HeadingCache[] = [];
  let minLevel = heading.level;

  for (let i = allHeadings.length - 1; i >= 0 && minLevel > 1; i--) {
    const h = allHeadings[i];

    if (h.position.start.line < headingLine && h.level < minLevel) {
      breadcrumbs.unshift(h);
      minLevel = h.level;
    }
  }

  return breadcrumbs;
}

/**
 * Formats a breadcrumbs array into a display string with optional depth truncation.
 * When maxDepth is set to N > 0 and breadcrumbs exceed it, only the rightmost N
 * breadcrumbs (most immediate parents) are kept. This allows showing only the most
 * relevant parent context when the hierarchy is deep.
 *
 * @param breadcrumbs - Array of HeadingCache objects to format
 * @param separator - String to use between breadcrumb items (default: ' > ')
 * @param maxDepth - Maximum number of breadcrumbs to display. 0 = unlimited (default: 0)
 * @returns Formatted string like "Big Idea > Section" or empty string if no breadcrumbs
 */
export function formatHeadingBreadcrumbs(
  breadcrumbs: HeadingCache[],
  separator: string = ' > ',
  maxDepth: number = 0, // 0 = unlimited
): string {
  let crumbs = breadcrumbs;

  // If maxDepth is set and breadcrumbs exceed it, keep only the rightmost N
  if (maxDepth > 0 && breadcrumbs.length > maxDepth) {
    crumbs = breadcrumbs.slice(-maxDepth);
  }

  return crumbs.map((h) => h.heading).join(separator);
}

/**
 * Returns true if leaf has a view that is currently loaded (not deferred), and view has
 * a type that matches viewType. Otherwise, false.
 *
 * @export
 * @param {WorkspaceLeaf} leaf
 * @param {string} viewType
 * @returns {boolean}
 */
export function leafHasLoadedViewOfType(leaf: WorkspaceLeaf, viewType: string): boolean {
  return leaf?.view?.getViewType() === viewType && !leaf.isDeferred;
}

/**
 * Extracts tags from a file based on the specified tag source (inline, frontmatter, or both).
 * Tags are deduplicated, optionally filtered against an exclusion set, and returned sorted.
 *
 * @param file - The file to extract tags from
 * @param metadataCache - The Obsidian metadata cache to retrieve file metadata
 * @param tagSource - Which source(s) to retrieve tags from (default: TagSource.Both)
 * @param excludeTags - Optional set of tag names (without #) to exclude from results
 * @returns Sorted array of unique tag strings (with # prefix), or empty array if no tags found
 */
export function getFileTags(
  file: TFile,
  metadataCache: MetadataCache,
  tagSource: TagSource = TagSource.Both,
  excludeTags?: Set<string>,
): string[] {
  const fileCache = metadataCache.getFileCache(file);
  if (!fileCache) {
    return [];
  }

  const tagSet = new Set<string>();

  // Get inline tags if requested
  if (tagSource === TagSource.Inline || tagSource === TagSource.Both) {
    const inlineTags = fileCache.tags ?? [];
    inlineTags.forEach((tc) => tagSet.add(tc.tag));
  }

  // Get frontmatter tags if requested
  if (tagSource === TagSource.Frontmatter || tagSource === TagSource.Both) {
    const fmTags = FrontMatterParser.getTags(fileCache.frontmatter);
    // Frontmatter tags may not have # prefix, so normalize them
    fmTags.forEach((tag) => {
      tagSet.add(tag.startsWith('#') ? tag : `#${tag}`);
    });
  }

  let tags = Array.from(tagSet);

  // Filter excluded tags
  if (excludeTags && excludeTags.size > 0) {
    tags = tags.filter((tag) => {
      const tagName = tag.startsWith('#') ? tag.slice(1) : tag;
      return !excludeTags.has(tagName);
    });
  }

  return tags.sort();
}

/**
 * Formats an array of tags into a display string.
 *
 * @param tags - Array of tag strings to format
 * @param separator - String to use between tags (default: ', ')
 * @param removeHashPrefix - Whether to remove the # prefix from tags (default: false)
 * @returns Formatted string with tags joined by separator
 */
export function formatTags(
  tags: string[],
  separator: string = ' ',
  removeHashPrefix: boolean = false,
): string {
  if (!tags || tags.length === 0) {
    return '';
  }

  const formattedTags = removeHashPrefix
    ? tags.map((tag) => (tag.startsWith('#') ? tag.slice(1) : tag))
    : tags;

  return formattedTags.join(separator);
}

/**
 * Groups items into arrays by a computed key. Keys keep the order they are first seen in
 * and each group keeps the input order, so a sorted input stays sorted per group. Should
 * be migrated to Map.groupBy() when it becomes available.
 *
 * @param items - The items to group.
 * @param keyFn - Returns the group key for an item.
 * @returns A map from each key to the items that produced it.
 */
export function groupBy<T, K>(items: Iterable<T>, keyFn: (item: T) => K): Map<K, T[]> {
  const groups = new Map<K, T[]>();

  for (const item of items) {
    const key = keyFn(item);
    const group = groups.get(key);

    if (group) {
      group.push(item);
    } else {
      groups.set(key, [item]);
    }
  }

  return groups;
}
