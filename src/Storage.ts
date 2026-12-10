export class Storage {
    private static memory = new Map<string, unknown>();
    static get<T>(key: string) { return this.memory.get(key) as T | undefined; }
    static set<T>(key: string, value: T) { this.memory.set(key, value); }
    static remove(key: string) { this.memory.delete(key); }
    static getPersistent(key: string): unknown {
        try { return JSON.parse(localStorage.getItem('acs:' + key) ?? 'null'); }
        catch { return undefined; }
    }
    static setPersistent(key: string, value: unknown) {
        localStorage.setItem('acs:' + key, JSON.stringify(value));
    }
    static removePersistent(key: string) { localStorage.removeItem('acs:' + key); }
}
