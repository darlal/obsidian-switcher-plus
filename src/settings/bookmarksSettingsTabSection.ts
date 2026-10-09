import { SettingsTabSection } from './settingsTabSection';
import { modeTriggerDisplayStr } from 'src/utils';
import { SettingDefinitionPage } from 'obsidian';
import { SettingsControlKey } from './switcherPlusSettings';

export class BookmarksSettingsTabSection extends SettingsTabSection {
  getSettingDefinitions(): SettingDefinitionPage<SettingsControlKey>[] {
    const { config } = this;

    return [
      {
        type: 'page',
        status: this.triggerStatus('bookmarksListCommand'),
        name: 'Bookmarks Mode',
        displayValue: () => modeTriggerDisplayStr(config.bookmarksListCommand),
        items: [
          this.triggerGroup({
            desc: 'Character that will trigger bookmarks list mode in the switcher',
            control: {
              type: 'text',
              key: 'bookmarksListCommand',
              placeholder: config.bookmarksListPlaceholderText,
            },
          }),
        ],
      },
    ];
  }
}
