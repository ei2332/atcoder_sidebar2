import {sidebarPages, type SidebarPage} from './Settings';

type Versioned<T> = {value: T; time: number; writer: string};
type Fields = {open: Versioned<boolean>; page: Versioned<SidebarPage>; performance: Versioned<boolean>};
const sessionKey = 'acs:sidebar-session:v1';

function newer<T>(candidate: unknown, current: Versioned<T>): candidate is Versioned<T> {
    if (!candidate || typeof candidate !== 'object') return false;
    const field = candidate as Partial<Versioned<T>>;
    return typeof field.value === typeof current.value && typeof field.writer === 'string' &&
        typeof field.time === 'number' && Number.isSafeInteger(field.time) &&
        (field.time > current.time || (field.time === current.time && field.writer > current.writer));
}

// Each document maintains its own session copy and merges each field independently.
export class SidebarSession extends EventTarget {
    private fields: Fields = {
        open: {value: false, time: 0, writer: ''},
        page: {value: '順位表', time: 0, writer: ''},
        performance: {value: false, time: 0, writer: ''},
    };
    private readonly writer = crypto.randomUUID();
    private channel?: BroadcastChannel;
    private readonly scope: string;
    constructor(contest: string, user: string | null) {
        super();
        this.scope = JSON.stringify([contest, user]);
        try {
            const saved = JSON.parse(sessionStorage.getItem(sessionKey) ?? 'null');
            if (saved?.scope === this.scope) this.merge(saved.fields);
        } catch { /* Other tabs can still provide the current state. */ }
        this.save();
        this.connect();
        window.addEventListener('pagehide', () => {
            this.channel?.close();
            this.channel = undefined;
        });
        window.addEventListener('pageshow', () => {
            if (!this.channel) this.connect();
        });
        document.addEventListener('resume', () => this.requestState());
    }
    get open() { return this.fields.open.value; }
    get page() { return this.fields.page.value; }
    get performanceSelected() { return this.fields.performance.value; }
    setOpen(value: boolean) { this.change('open', value); }
    select(value: SidebarPage) { this.change('page', value); }
    selectPerformance(value: boolean) { this.change('performance', value); }

    private connect() {
        this.channel = new BroadcastChannel(sessionKey + ':' + this.scope);
        this.channel.onmessage = ({data}) => {
            if (data?.type !== 'hello' && data?.type !== 'state') return;
            this.merge(data.fields);
            if (data.type === 'hello') this.channel?.postMessage({type: 'state', fields: this.fields});
        };
        this.requestState();
    }
    private requestState() { this.channel?.postMessage({type: 'hello', fields: this.fields}); }
    private change(key: keyof Fields, value: string | boolean) {
        const time = Math.max(Date.now(), this.fields[key].time + 1);
        const fields = {[key]: {value, time, writer: this.writer}};
        this.merge(fields);
        this.channel?.postMessage({type: 'state', fields});
    }
    private merge(fields: Partial<Fields> | undefined) {
        if (!fields || typeof fields !== 'object') return;
        let changed = false;
        if (newer(fields.open, this.fields.open)) {
            this.fields.open = fields.open;
            changed = true;
        }
        if (newer(fields.page, this.fields.page) && Object.hasOwn(sidebarPages, fields.page.value)) {
            this.fields.page = fields.page;
            changed = true;
        }
        const performance = fields.performance;
        const performanceChanged = newer(performance, this.fields.performance);
        if (performanceChanged) {
            this.fields.performance = performance;
        }
        if (changed || performanceChanged) this.save();
        if (changed) this.dispatchEvent(new Event('changed'));
        if (performanceChanged) this.dispatchEvent(new Event('performancechange'));
    }
    private save() {
        try { sessionStorage.setItem(sessionKey, JSON.stringify({scope: this.scope, fields: this.fields})); }
        catch { /* Continue with in-memory synchronization if storage is unavailable. */ }
    }
}
