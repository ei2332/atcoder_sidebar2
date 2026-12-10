import {Storage} from './Storage';
const defaults = {panelWidth: 340, panelHeight: 340, updateInterval: 30, judgeUpdateInterval: 1, queueMaxEntries: 10};
const switches = {
    hidePageClock: true, showDifficulty: true, showPerf: true,
    showStandingsPage: true, showDifficultyPage: true, showQueuePage: true, judgeNotifications: true,
};
const initialConfig = {...defaults, ...switches, accentColor: '#00a0e9'};
export const sidebarPages = {'順位表': 'showStandingsPage', '難易度': 'showDifficultyPage', 'キュー': 'showQueuePage'} as const;
export type SidebarPage = keyof typeof sidebarPages;
export type ToggleSetting = keyof typeof switches;
export type Config = typeof initialConfig;
function validColor(value: unknown): value is string {
    return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
}
export type SettingKey = keyof typeof defaults;
const keys = Object.keys(defaults) as SettingKey[];
function valid(value: unknown): value is number {
    return typeof value === 'number' && Number.isFinite(value) && value > 0;
}
export function isValidNumericSetting(key: SettingKey, value: unknown): value is number {
    return valid(value) && (key !== 'queueMaxEntries' || Number.isSafeInteger(value));
}

export class Settings {
    static readonly events = new EventTarget();
    private static current: Readonly<Config> = initialConfig;
    static get value() { return this.current; }
    static pollInterval(key: 'updateInterval' | 'judgeUpdateInterval' = 'updateInterval') {
        const saved = Storage.getPersistent('config') as Partial<Config> | null;
        const seconds = saved?.[key];
        return 1000 * (valid(seconds) ? seconds : this.current[key]);
    }
    static init() {
        this.load();
        window.addEventListener('storage', event => {
            if (event.storageArea === localStorage && (event.key === 'acs:config' || event.key === null)) this.load();
        });
    }
    private static load() {
        const saved = Storage.getPersistent('config');
        const config = {...initialConfig};
        if (saved && typeof saved === 'object') {
            const values = saved as Partial<Config>;
            for (const key of Object.keys(switches) as ToggleSetting[]) {
                const value = values[key];
                if (typeof value === 'boolean') config[key] = value;
            }
            for (const key of keys) {
                const value = values[key];
                if (isValidNumericSetting(key, value)) config[key] = value;
            }
            if ('accentColor' in saved && validColor(saved.accentColor)) config.accentColor = saved.accentColor;
        }
        this.apply(config);
    }
    static save(config: Config) {
        if (!keys.every(key => isValidNumericSetting(key, config[key]))) throw new Error('数値の設定を確認してください');
        if (!validColor(config.accentColor)) throw new Error('有効なRGB色を選択してください');
        if ((Object.keys(initialConfig) as (keyof Config)[]).every(key => config[key] === this.current[key])) return;
        Storage.setPersistent('config', config);
        this.apply(config);
    }
    private static apply(config: Config) {
        this.current = Object.freeze({...config});
        this.events.dispatchEvent(new Event('changed'));
    }
}
