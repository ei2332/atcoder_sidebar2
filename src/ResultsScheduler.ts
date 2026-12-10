import {API} from './API';
import {NewScheduler} from './NewScheduler';
import {displayPerformance} from './performance';

type Result = {UserScreenName: string; IsRated: boolean; Performance: number};
type Snapshot = {id: string; performances: Map<string, number>} | null;
const publicationInterval = 120_000;
const resultsCacheLifetime = 30 * 60_000;

export class ResultsScheduler extends NewScheduler<Snapshot> {
    private displayed?: Snapshot;

    constructor(url: string) { super(url); }

    get performances(): ReadonlyMap<string, number> | undefined { return this.displayed?.performances; }

    protected initialData(): Snapshot { return null; }

    protected interval(snapshot: Snapshot) { return snapshot ? -1 : publicationInterval; }

    protected resumeInterval(_snapshot: Snapshot, age: number) {
        return age >= resultsCacheLifetime ? publicationInterval : undefined;
    }

    protected retryInterval() { return publicationInterval; }

    protected async fetchUpdate(_snapshot: Snapshot, timeout: number) {
        const results = await API.json<Result[] | null>(this.url, timeout);
        const performances = new Map<string, number>();
        for (const row of results ?? []) {
            if (row.IsRated === true && typeof row.UserScreenName === 'string' && Number.isFinite(row.Performance)) {
                performances.set(row.UserScreenName, displayPerformance(row.Performance));
            }
        }
        if (!performances.size) return (current: Snapshot) => current;
        const snapshot = {id: crypto.randomUUID(), performances};
        return () => snapshot;
    }

    protected publish(snapshot: Snapshot) {
        if (!snapshot || snapshot.id === this.displayed?.id) return;
        this.displayed = snapshot;
        this.dispatchEvent(new Event('updated'));
    }
}
