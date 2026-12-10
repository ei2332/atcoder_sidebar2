import css from './sidebar.css';
import {createElement} from './dom';
import {attachDock} from './dock';
import {SidebarSession} from './SidebarSession';
import {Settings, sidebarPages, type SidebarPage} from './Settings';

function contrastingText(rgb: string) {
    const linear = (start: number) => {
        const channel = parseInt(rgb.slice(start, start + 2), 16) / 255;
        return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
    };
    const luminance = 0.2126 * linear(1) + 0.7152 * linear(3) + 0.0722 * linear(5);
    return luminance > 0.179 ? '#000' : '#fff';
}

export class Sidebar {
    private static pages = new Map<SidebarPage, HTMLElement>();
    private static buttons = new Map<SidebarPage, HTMLButtonElement>();
    private static bar = createElement('div', {id: 'acs-tab-bar'});
    private static clock = createElement('span', {id: 'acs-clock', text: '--:--:--'});
    private static content = createElement('section', {className: 'acs-panel-content is-active'});
    private static panel = createElement('aside', {id: 'acs-sidebar'});
    private static toggle = createElement('button', {id: 'acs-sidebar-toggle', text: '順位表',
        attributes: {type: 'button', 'aria-label': 'AtCoder Sidebar を開閉'}});
    private static session: SidebarSession;
    static init(session: SidebarSession) {
        this.session = session;
        document.head.append(createElement('style', {text: css}));
        this.bar.append(this.clock);
        this.panel.append(this.bar, this.content);
        document.body.append(this.panel, this.toggle);
        attachDock(this.toggle, this.panel, () => session.setOpen(!session.open));
        const applySettings = () => {
            const style = document.documentElement.style;
            style.setProperty('--acs-panel-width', Settings.value.panelWidth + 'px');
            style.setProperty('--acs-panel-height', Settings.value.panelHeight + 'px');
            const {accentColor} = Settings.value;
            style.setProperty('--acs-accent', accentColor);
            style.setProperty('--acs-accent-ink', contrastingText(accentColor));
            this.panel.classList.toggle('acs-hide-clock', Settings.value.hidePageClock);
            this.renderSelection();
        };
        applySettings();
        Settings.events.addEventListener('changed', applySettings);
        session.addEventListener('changed', () => this.renderSelection());
        this.syncClock();
    }
    private static syncClock() {
        const source = document.getElementById('fixed-server-timer');
        if (!source) {
            window.setTimeout(() => this.syncClock(), 500);
            return;
        }
        const sync = () => { this.clock.textContent = source.textContent.trim() || '--:--:--'; };
        sync();
        new MutationObserver(sync).observe(source, {subtree: true, childList: true, characterData: true});
    }
    private static setOpen(open: boolean) {
        this.panel.classList.toggle('is-open', open);
        this.toggle.classList.toggle('is-open', open);
        this.toggle.setAttribute('aria-expanded', String(open));
        this.toggle.title = open ? 'クリックで閉じる' : 'クリックで開く、ドラッグで位置を変更';
    }
    private static renderSelection() {
        const visible = [...this.buttons.keys()].filter(page => Settings.value[sidebarPages[page]]);
        const active = visible.includes(this.session.page) ? this.session.page : visible[0];
        const page = active && this.pages.get(active);
        if (page && this.content.firstChild !== page) this.content.replaceChildren(page);
        else if (!page) this.content.replaceChildren();
        this.toggle.hidden = !active;
        if (visible[0]) this.toggle.textContent = visible[0];
        this.setOpen(Boolean(active) && this.session.open);
        for (const [label, button] of this.buttons) {
            button.hidden = !Settings.value[sidebarPages[label]];
            button.classList.toggle('is-active', label === active);
            button.setAttribute('aria-selected', String(label === active));
        }
    }
    static updatePage(name: SidebarPage, element: HTMLElement) {
        if (!this.pages.has(name)) {
            const button = createElement('button', {className: 'acs-tab-button', text: name,
                attributes: {type: 'button', 'aria-selected': 'false'}});
            button.addEventListener('click', () => this.session.select(name));
            this.bar.insertBefore(button, this.clock);
            this.buttons.set(name, button);
        }
        this.pages.set(name, element);
        this.renderSelection();
    }
}
