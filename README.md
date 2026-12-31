# Quick Switcher++ for Obsidian

[![Latest Release](https://img.shields.io/github/v/release/darlal/obsidian-switcher-plus?include_prereleases&sort=semver&style=for-the-badge)](https://github.com/darlal/obsidian-switcher-plus/releases/latest) [![Total Downloads](https://img.shields.io/github/downloads/darlal/obsidian-switcher-plus/total?style=for-the-badge)](https://github.com/darlal/obsidian-switcher-plus/releases/latest)
[![Build Workflow Status](https://img.shields.io/github/actions/workflow/status/darlal/obsidian-switcher-plus/test.yml?branch=master&logo=github&style=for-the-badge)](https://github.com/darlal/obsidian-switcher-plus/actions/workflows/test.yml)


Find what you're looking for faster, using Quick Switcher++. An [Obsidian.md](https://obsidian.md/) plugin that extends the functionality of the builtin "Quick Switcher". [What's new?](https://github.com/darlal/obsidian-switcher-plus/releases)

## Features

* [Find files by headings instead of filename](#search-headings-instead-of-filename)
* [Navigate to symbols (Canvas Nodes, Headings, Hashtags, Links, Embeddings) in your notes](#symbol-navigation-canvas-nodes-headings-hashtags-links-embeddings)
* [Navigate between open editors, and side panels](#navigate-between-open-editors)
* [Switch between configured Workspaces quickly](#switch-workspaces)
* [Search Obsidian Bookmarks](#search-obsidian-bookmarks)
* [Run Obsidian commands](#run-commands)
* [Navigate to related files](#related-items)
* [Open vaults](#open-vaults)
* [Quick Filters to narrow down your search results](#quick-filters)
* [General Settings](#general-settings)
* [Global Commands for Hotkeys/Shortcuts](#global-commands-for-hotkeys)

**Note**: the core Obsidian "Quick Switcher" plugin must remain enabled. Quick Switcher++ extends the core switcher and shares the same configuration settings.

## Demo

### Search Headings:

Launch Switcher++ using a shortcut, trigger Headings mode using the default `#` command, then enter the search text. Notice, different heading level matches are returned, along with Alias, Unresolved and regular filename matches.

![Heading Mode gif](/demo/headings-mode.gif)

### Symbol Navigation:

Launch Switcher++ using a shortcut, filter all files to find the `Format your notes` file, then trigger the symbol command (default `@`) to open the file directly to the `External links` section.

![Symbol Mode gif](/demo/symbol-mode.gif)

### Editor Navigation:

Launch Switcher++ directly into editor mode using a shortcut, filter the currently open editors to find the `Format your notes` editor and make it active. Then use Switcher++ again to open the `backlinks` side panel.

![Symbol Mode gif](/demo/editor-mode.gif)

## Search headings instead of filename

Find the file you're looking for by searching through the headings contained in the file, instead of only searching the filename. This mode can be configured to search a) strictly through only the first H1 header, fallback to filename search if there's no match with the H1, b) through all headers, and c) respect the builtin Quick Switcher settings `Show existing only`, `Show attachments`, and `Show all file types`. By default, this mode will display the first top 50 results.

![headings mode preview](/demo/headings-command.png)


### Search headings configuration

| Setting                  | Description | Default |
|--------------------------|-------------|---------|
| Headings list mode trigger | Character that will trigger headings list mode in the switcher. | `#` |
| Search Headings | **Enabled**: search and show suggestions for Headings <br />**Disabled**: Don't search through Headings | enabled |
| Turn off filename fallback | **Enabled**: strictly search through only the headings contained in the file. Do not fallback to searching the filename when an H1 match is not found. <br />**Disabled**: fallback to searching against the filename when there is not a match in the first H1 contained in the file. | disabled |
| Search all headings | **Enabled**: search through all headings contained in the file. <br />**Disabled**: only search through the first H1 in each file. | enabled |
| Search Filenames | **Enabled**: search and show suggestions for filenames <br />**Disabled**: Don't search through filenames (except for fallback searches) | disabled |
| Search Bookmarks | **Enabled**: search and show suggestions for Bookmarks <br />**Disabled**: Don't search through Bookmarks | enabled |
| Max recent files to show | The maximum number of recent files to show when there is no search term. Set this to `0` to hide recent file suggestions in that case | 25 |
| Exclude folders | List of folder path regex that will be used to exclude folders and their sub-directories from suggestion search. One per line. | None |
| Hide Obsidian "Excluded files" | **Enabled**, suggestions for files that are in Obsidian\'s "Options > Files & Links > Excluded files" list will not be displayed. **Disabled**, suggestions for those files will be displayed but downranked. | disabled |
| File extension override | Override the "Show attachments" and the "Show all file types" builtin, system Switcher settings and always search files with the listed extensions. | `canvas` |

## Symbol Navigation (Canvas Nodes, Headings, Hashtags, Links, Embeddings)

View, filter, and navigate to any symbol (Canvas Nodes, Headings, Hashtags, Links, Embedding, Callouts) in a file directly from the Quick Switcher, whether the file is currently open in an editor or not. This feature can be triggered in two ways a) for the active file in the currently active editor pane, b) for the currently selected (highlighted) suggestion in the switcher itself.

### For active file in the active editor pane

The `Quick Switcher++: Open Symbols for the active editor` command will always trigger Symbol mode for the current **active file in the active editor pane** (the file actively being edited). Meaning, when this command is triggered (either via a hotkey, command palette, or trigger character), the list of symbol suggestions will always be symbols from **the active file in the active editor pane** when the command was triggered.

### Embedded Symbol mode: For any other file in the vault, open or not

The Symbol mode trigger character (default `@`) will trigger Symbol mode for the currently **highlighted suggestion in the switcher**. Meaning, when you open up the switcher and it's displaying a list of your recent files (or a list of file search results), the source file for whichever suggestion is highlighted when you type `@` is the file whose symbols will be displayed. The resulting list of symbol suggestions will be from the file suggestion that was highlighted when the `@` was typed. You can use the navigation keys to select (highlight) which file will be used as the source file before typing `@`.

For example: symbols can be viewed by opening Quick Switcher++, typing some characters to filter and/or using the arrow keys to select (highlight) the file of interest. Then, once the file of interest is selected/highlighted, type the trigger character (default `@`) to view the symbols for the file of interest.

![symbol outline preview](/demo/symbol-outline.png)

### Symbol Navigation Configuration

| Setting                          | Description | Default |
|----------------------------------|-------------|---------|
| Symbol list mode trigger         | Character that will trigger symbol list mode in the switcher. This triggers a display of Symbols for the source file of the currently selected (highlighted) suggestion in the switcher. If there is not a suggestion, display results for the active editor. | `@` |
| Symbol list mode trigger - Active editor only | Character that will trigger symbol list mode in the switcher. This always triggers a display of Symbols for the active editor only. Note this trigger should be different from `Symbol list mode trigger` | `$ ` (note the trailing space)|
| List symbols as indented outline | **Enabled**: symbols will be displayed in the (line) order they appear in the source text, indented under any preceding heading.<br />**Disabled**: symbols will be grouped by type: Headings, Tags, Links, Embeds. | enabled |
| Open Symbols in new pane         | **Enabled**: always open a new pane when navigating to Symbols.<br />**Disabled**: navigate in an already open pane (if one exists).<br />**Note**: overridden by `Default to open in new tab` (General Settings); that setting must be **disabled** for this one to take effect. | disabled |
| Open Symbols in active pane on mobile devices | **Enabled**: navigate to the target file and symbol in the active editor pane, in other words, don't create a new editor pane.<br />**Disabled**: open a new pane when navigating to Symbols, even on mobile devices.<br />**Note**: overridden by `Default to open in new tab` (General Settings); that setting must be **disabled** for this one to take effect. | disabled |
| Auto-select nearest heading      | **Enabled**: in an unfiltered symbol list, select the closest preceding Heading to the current cursor position. <br />**Disabled**: the first symbol in the list is selected. | enabled |
| Show Headings                    | **Enabled**: display Headings in the symbol list.<br />**Disabled**: don't show Headings in the symbol list | enabled |
| Show Tags                        | **Enabled**: display Tags in the symbol list.<br />**Disabled**: don't show Tags in the symbol list | enabled |
| Show Embeds                      | **Enabled**: display Embeds in the symbol list.<br />**Disabled**: don't show Embeds in the symbol list | enabled |
| Show Links                       | **Enabled**: display Links in the symbol list. When enabled, the following settings become visible to further refine which types of links are displayed, `Links to headings`, `Links to blocks`.<br />**Disabled**: don't show Links in the symbol list | enabled |
| Links to headings                | **Enabled**: display links that point to a header, e.g `[[file#header]]`. This setting is only visible when `Show Links` is enabled.<br />**Disabled**: don't show Links to headers | enabled |
| Links to blocks                  | **Enabled**: display links that point to a block, e.g `[[file#^blockid]]`. This setting is only visible when `Show Links` is enabled.<br />**Disabled**: don't show Links to blocks | enabled |

## Navigate between open editors

View, and filter all of the currently open editors, and navigate to any of them from Quick Switcher++ by using the default `edt ` command. Note: Symbol search works in this mode as well, so you can use both modes together e.g. `edt @`. The default builtin Quick Switcher behavior is used when no commands are present.

Editors/views from the side panels can be configured to be displayed in the list as well. For example, you could use this to navigate to the `backlinks`, `file explorer`, `tag pane`, etc.. system views/panes directly from the Quick Switcher.

![editor search preview](/demo/edt-command.png)

### Editor Navigation Configuration

| Setting                  | Description | Default |
|--------------------------|-------------|---------|
| Editor list mode trigger | Character that will trigger editor list mode in the switcher. | `edt ` |
| Include side panel views | Show the specified view types from the side panels in the switcher. Add one view type per line. Leave empty to never display side panel editors in the switcher. | `backlink`<br />`image`<br />`markdown`<br />`pdf` |
| Order default editor list by most recently accessed | **Enabled**: When there is no search term, order the list of open editors by most recent access time. | enabled |

## Switch Workspaces

View, filter, and switch between configured [Workspaces](https://help.obsidian.md/Plugins/Workspaces) quickly using the default `+` command.

Note: the built-in system [Workspaces](https://help.obsidian.md/Plugins/Workspaces) plugin must be enabled for this mode to work.

### Workspace configuration

| Setting                  | Description | Default |
|--------------------------|-------------|---------|
| Workspace list mode trigger | Character that will trigger workspace list mode in the switcher. | `+` |

## Search Obsidian Bookmarks

View, filter, and switch between Obsidian [Bookmarks](https://help.obsidian.md/Plugins) quickly using the default `'` command.

Note: the built-in system [Bookmarks](https://help.obsidian.md/Plugins) plugin must be enabled for this mode to work.

### Bookmarks configuration

| Setting                  | Description | Default |
|--------------------------|-------------|---------|
| Bookmarks list mode trigger | Character that will trigger Bookmarks list mode in the switcher. | `'` |

## Run Commands

View, search, and run Obsidian commands quickly using the default `>` command. When there is no search text, the suggestion list will display the list of pinned commands, followed by a list of commands that were recently executed. When there are no pinned commands and no recently executed commands, then all commands are displayed initially. When there is search text, the suggestion list will only display commands that matched the search text.

Commands rank higher when the search text matches the initials of their words, and words can be skipped. For example, both `sise` and `sse` match `Show in system explorer`. This requires `Result priority adjustments` to be enabled in the [General settings](#general-settings). Use the `Acronym matches` slider there to change how strongly these matches are ranked, or set it to `0` to turn acronym matching off.

**Note**: the core Obsidian "Command Palette" plugin must remain enabled. The core plugin provides the capabilities to manage [Pinned Commands](https://help.obsidian.md/Plugins/Command+palette#Pinned+commands).

### Command configuration

| Setting                  | Description | Default |
|--------------------------|-------------|---------|
| Command list mode trigger | Character that will trigger command list mode in the switcher. | `>` |
| Max recent commands | The maximum number of recently used commands to display in the list. | 25 |
| Recent commands display order | Select the sort order for recently used commands. | `desc` |

## Related Items

View, filter, and navigate to files that are "related" to the selected input file directly from the Quick Switcher, whether the file is currently open in an editor or not. The supported relation types are: Outgoing links, Backlinks, and File system location. This feature can be triggered in two ways a) for the active file in the currently active editor pane, b) for the currently selected (highlighted) suggestion in the switcher itself.

### For active file in the active editor pane:

The `Quick Switcher++: Open Related Items for the active editor` command will always trigger Related Items mode for the current **active file in the active editor pane** (the file actively being edited). Meaning, when this command is triggered (either via a hotkey, command palette, or trigger character), the list of related item suggestions will always be related to **the active file in the active editor pane** when the command was triggered.

### For any other file in the vault, open or not:

The Related Items mode trigger character (default `~`) will trigger Related Items mode for the currently **highlighted suggestion in the switcher**. Meaning, when you open up the switcher and it's displaying a list of your recent files (or a list of file search results), the source file for whichever suggestion is highlighted when you type `~` is the file whose relations will be displayed. The resulting list of related item suggestions will be for the file suggestion that was highlighted when the `~` was typed. You can use the navigation keys to select (highlight) which file will be used as the source file before typing `~`.

For example: related items can be viewed by opening Quick Switcher++, typing some characters to filter and/or using the arrow keys to select (highlight) the file of interest. Then, once the file of interest is selected/highlighted, type the trigger character (default `~`) to view the related items for the file of interest.

### Backlinks relation (`backlink`)

When the Related Items command is triggered for a selected input suggestion/file, the entire vault is searched for all backlinks. Backlinks are files that contain an outgoing link pointing to the input file. These will be displayed in the result list along with a count of the number of links to the input file they contain.

#### Backlinks for Unresolved Links

Unresolved Links are outgoing links that point to files that do not exist in the vault. The Related Items commands can also be triggered for Unresolved Link suggestions, and will behave the same as a regular file.

### Outgoing links relation (`outgoing-link`)

When the Related Items command is triggered for a selected input suggestion/file, all of the internal outgoing links from the input file will displayed in the result list.

### File system location relation (`disk-location`)

When the Related Items command is triggered for a selected input suggestion/file, all files that are located in the same directory in the File System (or otherwise specified in the settings) as the input file will be displayed in the result list.

### Related Items Configuration

| Setting                         | Description | Default |
|---------------------------------|-------------|---------|
| Related items list mode trigger | Character that will trigger related items list mode in the switcher. This triggers a display of Related Items for the source file of the currently selected (highlighted) suggestion in the switcher. If there is not a suggestion, display results for the active editor. | `~` |
| Related Items list mode trigger - Active editor only | Character that will trigger related items list mode in the switcher. This always triggers a display of Related Items for the active editor only. Note this trigger should be different from `Related items list mode trigger` | `^ ` (note the trailing space)|
| Show related item types         | Specify which relation types are enabled to be displayed in the result list. | `backlink`<br />`disk-location`<br />`outgoing-link` |
| Exclude open files              | **Enabled**: related files which are already open in an editor will not be displayed in the list.<br />**Disabled**: All related files will be displayed in the list. | disabled |

## Open Vaults

Note: this is an experimental feature.

Open existing [vaults](https://help.obsidian.md/Files+and+folders/Manage+vaults) directly from the switcher using the default `vault ` command.

### Vault configuration

| Setting                  | Description | Default |
|--------------------------|-------------|---------|
| Vault list mode trigger | Character that will trigger vault list mode in the switcher. | `vault ` |

## Quick Filters

Quick Filters enable you to quickly narrow down the types of items that appear in your search results without having to change your query. Each type of results will have a hotkey assigned that can be used to toggle (show/hide) that type from the result list. When active, only results that match the Quick Filter type will be displayed, multiple Quick Filters can be active at the same time.

In the demo below, `Quick Switcher++: Open Symbols for the active editor` global command is triggered for the active file. Notice towards the bottom of the Switcher the hotkeys assigned to each result type. The `headings` Quick Filter is triggered using the `Ctrl+Alt+1` hotkey, this restricts the result list to only display Heading results. Multiple Quick Filters are activated using their corresponding hotkeys, and all Quick Filters can be quickly toggle off using `Ctrl+Alt+0`.

![quick filters gif](/demo/quick-filters.gif)

## General Settings

| Setting                         | Description | Default |
|---------------------------------|-------------|---------|
| Show ribbon icons | List of modes that should be accessible from the ribbon menu. | `HeadingsList`<br />`SymbolList` |
| New tab and mobile launcher buttons | Select the Mode to launch Switcher++ in from the empty tab page and mobile navigation bar button, or select "Do not override" to disable the feature. | `Do not override` |
| Override default Switcher launch button on mobile platforms | **Enabled**: override the "🔍" button (in the Navigation Bar) on mobile platforms to launch Switcher++ instead of the default system switcher. Only visible when a launch mode is selected above. | enabled |
| Display launch button on the "New tab" page | **Enabled**: a button to launch Switcher++ using the selected mode above will be added to the default Obsidian "New tab" page. Only visible when a launch mode is selected above. | enabled |
| Preferred suggestion title source | The preferred source to use for the "title" text that will be searched and displayed for file based suggestions. One of `First H₁ heading`, `Default` (filename), or `Frontmatter property`. | `First H₁ heading` |
| Frontmatter property path | The path to the frontmatter property to use as the title. Use dot notation for nested properties (e.g. `title` or `meta.display_name`). The property value must be a string, number, or boolean; if it doesn't exist or has an invalid type, the default filename is used. Only visible when the title source is set to `Frontmatter property`. | `title` |
| Preferred file path display format | The preferred way to display file paths in suggestions. Note: by default, path information will not be displayed for files at the root of the vault. | `Parent folder & filename` |
| Hide path for root items | **Enabled**: path information will be hidden for items at the root of the vault. | enabled |
| Mode trigger escape character | A character that can be used as a prefix to force a mode trigger character to be treated just as normal text. | `!` |
| Allow Backspace key to close the Switcher | **Enabled**: when the search box is empty, pressing the backspace key will close Switcher++. | disabled |
| Default to open in new tab | **Enabled**: navigating to un-opened files will open a new editor tab whenever possible (as if cmd/ctrl were held). When the file is already open, the existing tab will be activated. This overrides all other tab settings, specifically `Open Symbols in new pane` and `Open Symbols in active pane on mobile devices`, which are only consulted while this setting is **disabled**. | enabled |
| Override Standard mode file open behavior | **Enabled**: Switcher++ will change the default Obsidian builtin Switcher functionality (Standard mode) to inject custom file open (tab navigation) behavior.<br />**Disabled**: No changes are made to the default Obsidian builtin functionality (Standard Mode). | enabled |
| Override Standard mode rendering | **Enabled**: Switcher++ will change the default Obsidian builtin Switcher functionality (Standard mode) to render suggestions as multi-line. Including display of additional indicator information, and special path display handling.<br />**Disabled**: No changes are made to the default Obsidian builtin functionality (Standard Mode). | enabled |
| Show indicator icons | **Enabled**: Display icons to indicate an item's file extension (when applicable), is recent, bookmarks status, etc... | enabled |
| Show tags in suggestions | **Enabled**: tags associated with a file will be displayed in suggestions. | disabled |
| Tag source | Select which tags to display: inline tags (in document body), frontmatter tags, or both. Only visible when `Show tags in suggestions` is enabled. | `Both` |
| Excluded tags | Tags to exclude from display, one per line. Tags should be entered without the `#` prefix. Only visible when `Show tags in suggestions` is enabled. | None |
| Max tags to display | Maximum number of tags to show per suggestion. Set to `0` for unlimited. Only visible when `Show tags in suggestions` is enabled. | `0` |
| Tag separator | The string used to separate multiple tags in the display. Only visible when `Show tags in suggestions` is enabled. | ` ` (a space) |
| Remove # prefix from tags | **Enabled**: the `#` prefix will be removed from tags when displayed. Only visible when `Show tags in suggestions` is enabled. | disabled |
| Result priority adjustments | **Enabled**: Make matches of the specified item types count as better or worse, so they appear higher or lower in the results list (does not apply to Standard Mode). `1` makes a match count as 4× better, `-1` as 4× worse, and `0` has no effect. A much better match can still rank above a boosted one. See the default list of [priority types](src/settings/switcherPlusSettings.ts#72) that can be prioritized. Note that the adjustments are independent of each other, e.g. if adjustments are specified for both `Bookmarked items` and `Open items` a result for a file that is open and bookmarked will receive both adjustments. `Acronym matches` applies when the search text matches the initials of an item's words, see [Run Commands](#run-commands).<br />**Disabled** result match scores are not adjusted. | enabled |
| Use filename as alias | **Enabled**: The file basename will be set as the link alias.<br />**Disabled**: An alias will not be set | enabled |
| Use heading as alias | **Enabled**: The file heading will be set as the link alias. This overrides the "use filename as alias" setting.<br />**Disabled**: fall back to the "use filename as alias" setting. | enabled |
| Restore previous input in Command Mode | **Enabled**: restore previous command mode input when launched via global command hotkey | disabled |
| Restore previous input | **Enabled**: restore previous switcher input when launched via global command hotkey | disabled |
| Display mode trigger instructions | **Enabled**: the trigger key for each mode will be displayed in the instructions section of the Switcher. | enabled |
| Display markdown content as Live Preview | **Enabled**: Markdown content in symbol suggestions (Headings, Links, Tags, and Callouts) will be rendered as HTML similar to the Obsidian "Live Preview" display. When enabled, individual symbol types can be toggled on/off via their respective settings. Note that when HTML rendering is enabled, search matches in the rendered content will not be highlighted. The `toggle preview (selected item)` hotkey can be used to toggle the display for individual results.<br />**Disabled**: All symbol content will be rendered as raw text and search matches will be highlighted. | disabled |
| Enable quick open hotkeys for top results | **Enabled**: hotkeys will be defined for each of the top N results displayed in the Switcher. These hotkeys can be used to quickly open the associated suggestion directly.<br />**Disabled**: hotkeys are not defined. | enabled |
| Reset active Quick Filters | **Enabled**: the switcher will reset all Quick Filters back to inactive for each session. | disabled |

### Mode trigger matching

IME punctuation variants are recognized without changing your configured triggers or search text. The longest matching trigger takes priority. Among matches of the same length, Switcher++ prefers:

1. An exact match to the characters you typed.
2. A trigger configured in its canonical (folded) form.
3. The first registered command, if the candidates are identical or no canonical trigger is configured.

For example, with `>` configured for Command mode and `》` for Symbol mode, `>foo` opens Command mode, `》foo` opens Symbol mode, and `＞foo` selects Command mode through its canonical `>` trigger.

Settings show warnings for identical triggers, ambiguous IME fallback groups, and triggers that share the escape character or its IME variants. These warnings allow you to save and correct either field in any order. Existing saved configurations are also checked at startup, with each conflict reported once per plugin session. Escape processing still takes priority when an escape character is followed by a mode trigger.

## Global Commands for Hotkeys

The following Global Commands are registered by the plugin, which can be used for global hotkeys/shortcuts.

* `Quick Switcher++: Open in Standard Mode`
* `Quick Switcher++: Open in Editor Mode`
* `Quick Switcher++: Open Symbols for selected suggestion or editor`
* `Quick Switcher++: Open Symbols for the active editor`
* `Quick Switcher++: Open in Workspaces Mode`
* `Quick Switcher++: Open in Headings Mode`
* `Quick Switcher++: Open in Bookmarks Mode`
* `Quick Switcher++: Open in Commands Mode`
* `Quick Switcher++: Open in Vaults Mode`
* `Quick Switcher++: Open Related Items for selected suggestion or editor`
* `Quick Switcher++: Open Related Items for the active editor`

## Installation

### From Obsidian

From Obsidian v0.9.10, this plugin can be activated from within Obsidian:
- Open Settings > Third-party plugin
- Make sure Safe mode is **off**
- Click Browse community plugins
- Search for "Quick Switcher++"
- Click the "Install" button
- Once installed, close the community plugins window
- Under the "Installed plugins" section, enable Quick Switcher++

### From Github

- Download the [Latest release distribution](https://github.com/darlal/obsidian-switcher-plus/releases)
- Extract the the contents of the distribution zip file to your vault's plugins folder: `<vault>/.obsidian/plugins/`
Note: On MacOs the `.obsidian` folder may be hidden by default.
- Reload Obsidian
- Open Settings, third-party plugins, make sure safe mode is off and enable "Quick Switcher++" from there.

## Contributing

Contributions via bug fixes, documentation, and general improvements are always welcome. For more major feature work, please create a [Discussion](https://github.com/darlal/obsidian-switcher-plus/discussions) about the feature idea, or reach out to me so we can judge feasibility and how best to implement it.

A primary design goal for Switcher++ is to be a "drop in" replacement for the built-in system Switcher. Such that, a user can simply replace the built-in system Switcher with Switcher++ and have all the built-in functionality continue to work as expected.

### Getting started

* Clone the repository
* `cd` into the repository directory
* Run `npm install`
* Run `npm run dev` this will monitor for any source file changes and run unit tests, linter, and build the plugin whenever a change is detected.
* Happy coding! 😀

## Change Log

* See the [releases page](https://github.com/darlal/obsidian-switcher-plus/releases) for changes in each release.

## Notes

* This plugin very much experimental at the moment, use it at your own risk. It's only been tested on MacOS, other platforms may have issues.

## Giving Thanks 🙏

If this project has been useful to you, give thanks to support its continued development and maintenance. Any contribution towards a cup of ☕ or 🍺 is greatly appreciated. Thank you!

[![Give Thanks Paypal](https://img.shields.io/badge/Give%20Thanks-Paypal-blue?style=flat&logo=paypal)](https://paypal.me/darla) [![Give Thanks buymeacoffee](https://img.shields.io/badge/Give%20Thanks-Buy%20me%20a%20coffee-%23FFDD00?style=flat&logo=buymeacoffee)](https://www.buymeacoffee.com/darlal)
