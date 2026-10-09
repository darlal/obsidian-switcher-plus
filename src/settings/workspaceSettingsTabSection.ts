import { SettingsTabSection } from './settingsTabSection';
import { modeTriggerDisplayStr } from 'src/utils';
import { SettingDefinitionPage } from 'obsidian';
import { SettingsControlKey } from './switcherPlusSettings';

export class WorkspaceSettingsTabSection extends SettingsTabSection {
  getSettingDefinitions(): SettingDefinitionPage<SettingsControlKey>[] {
    const { config } = this;

    return [
      {
        type: 'page',
        status: this.triggerStatus('workspaceListCommand'),
        name: 'Workspace Mode',
        displayValue: () => modeTriggerDisplayStr(config.workspaceListCommand),
        items: [
          this.triggerGroup({
            desc: 'Character that will trigger workspace list mode in the switcher',
            control: {
              type: 'text',
              key: 'workspaceListCommand',
              placeholder: config.workspaceListPlaceholderText,
            },
          }),
        ],
      },
    ];
  }
}
