import {Settings, isValidNumericSetting, type SettingKey, type ToggleSetting} from './Settings';
import {createElement} from './dom';

const tabs = [
    {id: 'standings', label: '順位表'},
    {id: 'difficulty', label: '難易度'},
    {id: 'queue', label: 'キュー'},
    {id: 'all', label: 'All'},
] as const;
type TabId = typeof tabs[number]['id'];

export class SettingHTML {
    static open() {
        if (document.querySelector('#acs-settings-dialog[open]')) return;
        const initial = Settings.value;
        const dialog = createElement('dialog', {id: 'acs-settings-dialog',
            attributes: {'aria-labelledby': 'acs-settings-title'}});
        const form = createElement('form');
        form.noValidate = true;
        const bar = createElement('div', {className: 'acs-settings-tabs',
            attributes: {role: 'tablist', 'aria-label': '設定カテゴリ'}});
        const panels = new Map<TabId, HTMLElement>();
        const buttons = new Map<TabId, HTMLButtonElement>();
        form.append(createElement('h3', {id: 'acs-settings-title', text: 'AtCoder Sidebar 設定'}), bar);
        for (const {id, label} of tabs) {
            const buttonId = 'acs-settings-tab-' + id;
            const panelId = 'acs-settings-panel-' + id;
            const button = createElement('button', {id: buttonId, className: 'acs-tab-button', text: label,
                attributes: {type: 'button', role: 'tab', 'aria-controls': panelId}});
            const panel = createElement('section', {id: panelId, className: 'acs-settings-panel',
                attributes: {role: 'tabpanel', 'aria-labelledby': buttonId}});
            button.addEventListener('click', () => select(id));
            buttons.set(id, button);
            panels.set(id, panel);
            bar.append(button);
            form.append(panel);
        }
        function select(id: TabId) {
            for (const tab of tabs) {
                const active = tab.id === id;
                const button = buttons.get(tab.id)!;
                button.classList.toggle('is-active', active);
                button.setAttribute('aria-selected', String(active));
                button.tabIndex = active ? 0 : -1;
                panels.get(tab.id)!.hidden = !active;
            }
        }
        bar.addEventListener('keydown', event => {
            const focused = tabs.findIndex(tab => buttons.get(tab.id) === event.target);
            if (focused < 0) return;
            let index = focused;
            switch (event.key) {
                case 'ArrowLeft': index = (focused + tabs.length - 1) % tabs.length; break;
                case 'ArrowRight': index = (focused + 1) % tabs.length; break;
                case 'Home': index = 0; break;
                case 'End': index = tabs.length - 1; break;
                default: return;
            }
            event.preventDefault();
            const id = tabs[index].id;
            select(id);
            buttons.get(id)!.focus();
        });
        select('standings');

        const numbers = new Map<SettingKey, {tab: TabId; input: HTMLInputElement}>();
        const toggles = new Map<ToggleSetting, HTMLInputElement>();
        function row(tab: TabId, label: HTMLLabelElement) {
            panels.get(tab)!.append(createElement('div', {className: 'acs-settings-row'}, [label]));
        }
        function number(tab: TabId, key: SettingKey, label: string) {
            const input = createElement('input', {attributes: {type: 'number',
                step: key === 'queueMaxEntries' ? '1' : 'any', required: '',
                value: String(initial[key])}});
            row(tab, createElement('label', {text: label}, [input]));
            numbers.set(key, {tab, input});
        }
        function toggle(tab: TabId, key: ToggleSetting, label: string) {
            const input = createElement('input', {attributes: {type: 'checkbox'}});
            input.checked = initial[key];
            row(tab, createElement('label', {}, [input, document.createTextNode(' ' + label)]));
            toggles.set(key, input);
        }
        function predictionNote(tab: TabId) {
            panels.get(tab)!.append(createElement('small', {text: '※ 予測値は目安です。正確性は保証されません。'}));
        }

        toggle('standings', 'showStandingsPage', '順位表タブを表示');
        number('standings', 'updateInterval', '順位表の更新間隔 (秒)');
        toggle('standings', 'showPerf', '順位列のPerf切り替えを有効にする');
        predictionNote('standings');

        toggle('difficulty', 'showDifficultyPage', '難易度タブを表示');
        toggle('difficulty', 'showDifficulty', '問題の推定難易度を表示');
        predictionNote('difficulty');

        toggle('queue', 'showQueuePage', 'キュータブを表示');
        number('queue', 'judgeUpdateInterval', 'ジャッジ結果の確認間隔 (秒)');
        number('queue', 'queueMaxEntries', 'キューの最大表示件数');
        toggle('queue', 'judgeNotifications', 'ジャッジ結果を通知');

        number('all', 'panelWidth', 'パネル幅 (px)');
        number('all', 'panelHeight', 'パネル高さ (px)');
        const accent = createElement('input', {attributes: {type: 'color', value: initial.accentColor}});
        row('all', createElement('label', {text: 'アクセント色 '}, [accent]));
        toggle('all', 'hidePageClock', 'サイドバーを開いている間は AtCoder 本体の時計を隠す');

        const message = createElement('output', {attributes: {'aria-live': 'polite'}});
        const cancel = createElement('button', {className: 'acs-settings-cancel', text: 'キャンセル',
            attributes: {type: 'button'}});
        cancel.addEventListener('click', () => dialog.close());
        const save = createElement('button', {className: 'acs-settings-save', text: '保存',
            attributes: {type: 'submit'}});
        form.append(message, createElement('div', {className: 'acs-settings-actions'}, [cancel, save]));
        form.addEventListener('submit', event => {
            event.preventDefault();
            const config = {...Settings.value};
            for (const [key, {tab, input}] of numbers) {
                const value = input.valueAsNumber;
                if (!isValidNumericSetting(key, value)) {
                    select(tab);
                    input.focus();
                    message.value = key === 'queueMaxEntries' ? '1以上の整数を入力してください' : '正の数値を入力してください';
                    return;
                }
                if (value !== initial[key]) config[key] = value;
            }
            for (const [key, input] of toggles) {
                if (input.checked !== initial[key]) config[key] = input.checked;
            }
            if (accent.value !== initial.accentColor) config.accentColor = accent.value;
            try {
                Settings.save(config);
                dialog.close();
            } catch (error) {
                message.value = '保存できませんでした。' + (error instanceof Error ? error.message : '');
            }
        });
        dialog.append(form);
        dialog.addEventListener('close', () => dialog.remove(), {once: true});
        document.body.append(dialog);
        dialog.showModal();
    }
}
