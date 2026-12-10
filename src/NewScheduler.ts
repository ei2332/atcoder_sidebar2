type Lease = {id: string; deadline: number};
type Shared<T> = {
    data: T;
    saved: number;
    interval: number;
    next: number;
    allowance: number;
    lease?: Lease;
    refreshRevision?: number;
    refreshPending?: boolean;
    retrying?: boolean;
};

type Update<T> = (current: T) => T;
type Outcome<T> = Update<T> | 'timeout' | 'error';

export abstract class NewScheduler<T> extends EventTarget {
    private static database?: Promise<IDBDatabase>;
    private readonly channel: BroadcastChannel;
    private readonly key: string;
    private timer?: number;
    private running = false;
    private wakePending = false;
    private firstRun = true;

    protected constructor(protected readonly url: string, cacheVersion = 1,
        private readonly timeout = {initial: 5000, minimum: 3000, maximum: 30_000}) {
        super();
        this.key = 'acs:poll:v' + cacheVersion + ':' + url;
        this.channel = new BroadcastChannel(this.key);
    }

    protected abstract initialData(): T;
    protected abstract interval(data: T): number;
    protected abstract fetchUpdate(data: T, timeout: number): Promise<Update<T>>;
    protected abstract publish(data: T): void;

    protected resumeInterval(_data: T, _age: number): number | undefined { return undefined; }
    protected retryInterval(outcome: 'timeout' | 'error'): number { return outcome === 'timeout' ? 0 : 10_000; }

    start() {
        this.channel.onmessage = () => void this.run();
        void this.run();
    }

    protected changeData(update: Update<T>) {
        return this.change(state => {
            const data = update(state.data);
            if (data === state.data) return false;
            const wasStopped = state.interval < 0;
            state.data = data;
            state.interval = this.interval(data);
            if (wasStopped && state.interval >= 0) {
                state.retrying = false;
                state.next = Date.now();
            }
            return true;
        });
    }

    protected refreshFor(revision: number) {
        return this.change(state => {
            if (revision <= (state.refreshRevision ?? 0)) return false;
            state.refreshRevision = revision;
            if (state.interval >= 0) {
                if (state.lease) state.refreshPending = true;
                else if (!state.retrying) state.next = Math.min(state.next, Date.now());
            }
            return true;
        });
    }

    protected reschedule() {
        return this.change(state => {
            if (!state.saved || state.lease || state.retrying || state.interval < 0) return false;
            const interval = this.interval(state.data);
            if (state.interval === interval) return false;
            state.interval = interval;
            state.next = state.saved + interval;
            return true;
        });
    }

    private static openDatabase() {
        return new Promise<IDBDatabase>((resolve, reject) => {
            const request = indexedDB.open('acs-poll-v1', 1);
            request.onupgradeneeded = () => request.result.createObjectStore('resources');
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
        });
    }

    // Only read/modify/write of the shared record runs inside the lock.
    private async transaction(change: (state: Shared<T>) => boolean) {
        const db = await (NewScheduler.database ??= NewScheduler.openDatabase());
        return navigator.locks.request(this.key, () => new Promise<{state: Shared<T>; changed: boolean}>((resolve, reject) => {
            const tx = db.transaction('resources', 'readwrite');
            const store = tx.objectStore('resources');
            const read = store.get(this.key);
            let state: Shared<T>;
            let changed: boolean;
            read.onsuccess = () => {
                try {
                    if (read.result) state = read.result;
                    else {
                        const data = this.initialData();
                        state = {data, saved: 0, interval: this.interval(data), next: 0, allowance: this.timeout.initial};
                    }
                    changed = change(state);
                    if (changed) store.put(state, this.key);
                } catch (error) {
                    reject(error);
                    tx.abort();
                }
            };
            tx.oncomplete = () => resolve({state, changed});
            tx.onabort = () => reject(tx.error ?? new Error('共有状態の更新に失敗しました'));
        }));
    }

    private async change(update: (state: Shared<T>) => boolean) {
        try {
            const {changed} = await this.transaction(update);
            if (changed) {
                this.channel.postMessage('updated');
                void this.run();
            }
        } catch (error) {
            console.error('[AtCoder Sidebar]', this.url, error);
        }
    }

    private async claim() {
        let lease: Lease | undefined;
        const {state} = await this.transaction(record => {
            const now = Date.now();
            let resumed = false;
            if (this.firstRun && record.interval < 0 && record.saved) {
                const interval = this.resumeInterval(record.data, now - record.saved);
                if (interval !== undefined) {
                    record.interval = interval;
                    record.next = now;
                    resumed = true;
                }
            }
            if (record.interval < 0 || record.next > now ||
                (record.lease && record.lease.deadline > now)) return resumed;
            lease = {id: crypto.randomUUID(), deadline: now + record.allowance};
            record.lease = lease;
            record.refreshPending = false;
            return true;
        });
        this.firstRun = false;
        return {state, lease};
    }

    private async finish(lease: Lease, outcome: Outcome<T>) {
        const {state, changed} = await this.transaction(record => {
            const owns = record.lease?.id === lease.id;
            const now = Date.now();
            const result = typeof outcome === 'function' && now >= lease.deadline ? 'timeout' : outcome;
            if (result === 'timeout') {
                record.allowance = Math.min(this.timeout.maximum, record.allowance + 5000);
            }
            if (!owns) return result === 'timeout';
            delete record.lease;
            record.retrying = typeof result === 'string';
            if (typeof result === 'function') {
                record.data = result(record.data);
                record.saved = now;
                record.interval = this.interval(record.data);
                record.allowance = Math.max(this.timeout.minimum, record.allowance - 1000);
                record.next = record.refreshPending ? now : now + Math.max(0, record.interval);
            } else {
                record.next = now + this.retryInterval(result);
            }
            record.refreshPending = false;
            return true;
        });
        if (changed) this.channel.postMessage('updated');
        return state;
    }

    private async run() {
        if (this.running) {
            this.wakePending = true;
            return;
        }
        this.running = true;
        window.clearTimeout(this.timer);
        let next: number | undefined;
        try {
            const claim = await this.claim();
            let state = claim.state;
            this.publish(state.data);
            const {lease} = claim;
            if (lease) {
                let outcome: Outcome<T>;
                try {
                    const remaining = lease.deadline - Date.now();
                    if (remaining <= 0) throw new DOMException('期限切れ', 'TimeoutError');
                    outcome = await this.fetchUpdate(state.data, remaining);
                } catch (error) {
                    outcome = error instanceof DOMException && error.name === 'TimeoutError' ? 'timeout' : 'error';
                    console.warn('[AtCoder Sidebar]', this.url, error);
                }
                state = await this.finish(lease, outcome);
                this.publish(state.data);
            }
            if (state.interval >= 0) next = state.lease?.deadline ?? state.next;
        } catch (error) {
            console.error('[AtCoder Sidebar]', this.url, error);
            next = Date.now() + 10_000;
        } finally {
            this.running = false;
            if (this.wakePending) {
                this.wakePending = false;
                next = Date.now();
            }
            if (next !== undefined) {
                const delay = Math.min(2147483647, Math.max(0, next - Date.now()));
                this.timer = window.setTimeout(() => void this.run(), delay);
            }
        }
    }
}
