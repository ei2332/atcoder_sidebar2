import {API} from './API';
import {NewScheduler} from './NewScheduler';
import {Settings} from './Settings';
import {Standings, type Data, type RawStandings} from './Standings';

type Snapshot = {id: string; data: Data} | null;
const fixedCacheLifetime = 30 * 60_000;

export class StandingsScheduler extends NewScheduler<Snapshot> {
    private displayed?: string;

    constructor(url: string, private readonly forcePredictedPerf = false) {
        // Debug snapshots retain predictions for fixed standings, so they use a separate cache.
        super(url, forcePredictedPerf ? 3 : 2);
    }

    start() {
        let interval = Settings.value.updateInterval;
        Settings.events.addEventListener('changed', () => {
            if (Settings.value.updateInterval === interval) return;
            interval = Settings.value.updateInterval;
            void this.reschedule();
        });
        super.start();
    }

    requestRefresh(queueRevision: number) { return this.refreshFor(queueRevision); }

    protected initialData(): Snapshot { return null; }

    protected interval(snapshot: Snapshot) {
        return snapshot?.data.fixed ? -1 : Settings.pollInterval();
    }

    protected resumeInterval(snapshot: Snapshot, age: number) {
        return snapshot?.data.fixed && age >= fixedCacheLifetime ? Settings.pollInterval() : undefined;
    }

    protected async fetchUpdate(_snapshot: Snapshot, timeout: number) {
        const raw = await API.json<RawStandings>(this.url, timeout);
        const snapshot = {id: crypto.randomUUID(), data: Standings.process(raw, this.forcePredictedPerf)};
        return () => snapshot;
    }

    protected publish(snapshot: Snapshot) {
        if (!snapshot || snapshot.id === this.displayed) return;
        this.displayed = snapshot.id;
        Standings.apply(snapshot.data);
    }
}
