import {API} from './API';
import {NewScheduler} from './NewScheduler';
import {Settings} from './Settings';

export type JudgeVerdict = {id: string; status: string};
export type JudgeSubmission = JudgeVerdict & {problem?: string};
export type JudgeQueueChange = {ids: readonly string[]; revision: number};
type CompletedVerdict = JudgeVerdict & {finishedAt?: number};
type Queue = {
    ids: string[];
    revision: number;
    serverInterval?: number;
    provisional?: Record<string, JudgeVerdict>;
    completed: CompletedVerdict[];
    problems?: Record<string, string>;
    // Keep the last batch available to notify even when some rows exceed the display limit.
    lastNotice?: {time: number; results: JudgeSubmission[]};
};
type JudgeResponse = {Result?: Record<string, {Html?: string}>; Interval?: number};

const logIntervalMs = 5000;
const historyLifetimeMs = 30 * 60_000;
const waitingIcon = 'img[src$="/assets/icon/waiting.gif"]';

function newestFirst(a: string, b: string) {
    return b.length - a.length || b.localeCompare(a);
}

function recentIds(pending: readonly string[], completed: readonly CompletedVerdict[]) {
    return [...pending, ...completed.map(entry => entry.id)].sort(newestFirst).slice(0, Settings.value.queueMaxEntries);
}

function trimHistory(queue: Queue, now: number): Queue {
    const unexpired = queue.completed.filter(verdict =>
        verdict.finishedAt === undefined || now - verdict.finishedAt < historyLifetimeMs);
    const visible = new Set(recentIds(queue.ids, unexpired));
    const completed = unexpired.filter(verdict => visible.has(verdict.id))
        .map(verdict => verdict.finishedAt === undefined ? {...verdict, finishedAt: now} : verdict);
    const lastNotice = queue.lastNotice && now - queue.lastNotice.time < historyLifetimeMs ? queue.lastNotice : undefined;
    if (completed.length === queue.completed.length && completed.every((entry, index) => entry === queue.completed[index])
        && lastNotice === queue.lastNotice) return queue;

    const retained = new Set([...queue.ids, ...completed.map(entry => entry.id)]);
    const provisional = Object.fromEntries(Object.entries(queue.provisional ?? {}).filter(([id]) => retained.has(id)));
    const problems = Object.fromEntries(Object.entries(queue.problems ?? {}).filter(([id]) => retained.has(id)));
    return {...queue, completed, provisional, problems, lastNotice};
}

function isWaiting(element: ParentNode) {
    return Boolean(element.querySelector('.waiting-judge, ' + waitingIcon));
}

function readSubmissions() {
    const submissions = new Map<string, {id: string; problem?: string; pending: boolean}>();
    for (const row of document.querySelectorAll('tbody tr')) {
        let id = row.querySelector('.submission-score[data-id], .waiting-judge[data-id]')?.getAttribute('data-id');
        if (!id) {
            for (const link of row.querySelectorAll<HTMLAnchorElement>('a[href*="/submissions/"]')) {
                id = link.pathname.match(/\/submissions\/(\d+)\/?$/)?.[1];
                if (id) break;
            }
        }
        if (!id || !/^\d+$/.test(id)) continue;
        const task = row.querySelector<HTMLAnchorElement>('a[href*="/tasks/"]');
        const problem = task?.textContent.replace(/\s+/g, ' ').trim()
            || task?.pathname.match(/_([a-z][a-z0-9]*)$/i)?.[1].toUpperCase();
        submissions.set(id, {id, problem, pending: isWaiting(row)});
    }
    return [...submissions.values()];
}

function parseVerdict(id: string, html: string): (JudgeVerdict & {final: boolean}) | undefined {
    const doc = new DOMParser().parseFromString('<table><tr>' + html + '</tr></table>', 'text/html');
    const cell = doc.querySelector('td');
    if (!cell) return;
    const text = cell.textContent.replace(/\d+\s*\/\s*\d+/g, ' ');
    const final = text === cell.textContent && !cell.classList.contains('waiting-judge') && !isWaiting(cell);
    const status = final
        ? (cell.querySelector('.label') ?? cell).textContent.trim()
        : text.match(/\b(?:WA|TLE|MLE|RE|CE|OLE|IE|PE|QLE|JE)\b/)?.[0];
    if (!status || !/^[A-Z]{2,5}$/.test(status) || status === 'WJ' || status === 'WR') return;
    return {id, status, final};
}

export class JudgeScheduler extends NewScheduler<Queue> {
    private revision = 0;
    private logTimer?: number;
    private historyTimer?: number;
    private latestQueue?: Queue;
    private initialized = false;
    private announced = new Set<string>();
    private rowsKey = '';

    constructor(url: string) { super(url); }

    start() {
        let interval = Settings.pollInterval('judgeUpdateInterval');
        let entries = Settings.value.queueMaxEntries;
        Settings.events.addEventListener('changed', () => {
            const next = Settings.pollInterval('judgeUpdateInterval');
            if (next !== interval) {
                interval = next;
                void this.reschedule();
            }
            if (entries !== Settings.value.queueMaxEntries) {
                entries = Settings.value.queueMaxEntries;
                if (this.latestQueue) this.publishHistory(this.latestQueue);
            }
        });
        super.start();
        const submissionsPath = new URL(this.url).pathname.replace(/\/status\/json$/, '');
        if (location.pathname.replace(/\/$/, '') !== submissionsPath) return;
        const discovered = readSubmissions();
        if (!discovered.length) return;
        void this.changeData(queue => {
            const added = discovered.filter(row => row.pending && !queue.ids.includes(row.id)).map(row => row.id);
            const ids = [...queue.ids, ...added];
            const tracked = new Set([...ids, ...queue.completed.map(verdict => verdict.id)]);
            const problems = {...queue.problems};
            let namesChanged = false;
            for (const {id, problem} of discovered) {
                if (!problem || !tracked.has(id) || problems[id] === problem) continue;
                problems[id] = problem;
                namesChanged = true;
            }
            if (!added.length) return namesChanged ? {...queue, problems} : queue;
            const completed = queue.completed.filter(verdict => !added.includes(verdict.id));
            const provisional = {...queue.provisional};
            for (const id of added) delete provisional[id];
            return {...queue, ids, revision: queue.revision + 1, provisional, completed, problems};
        });
    }

    protected initialData(): Queue { return {ids: [], revision: 0, completed: []}; }

    protected interval(queue: Queue) {
        return queue.ids.length ? Math.max(Settings.pollInterval('judgeUpdateInterval'), queue.serverInterval ?? 0) : -1;
    }

    protected async fetchUpdate(queue: Queue, timeout: number) {
        const url = new URL(this.url);
        url.searchParams.set('reload', 'true');
        for (const id of queue.ids) url.searchParams.append('sids[]', id);
        const response = await API.json<JudgeResponse>(url.href, timeout);
        const entries = queue.ids.flatMap(id => {
            const html = response?.Result?.[id]?.Html;
            return typeof html === 'string' && html.trim() ? [{id, html}] : [];
        });
        if (!entries.length) throw new Error('追跡中の提出の判定を取得できませんでした');
        const verdicts = entries.flatMap(({id, html}) => {
            const verdict = parseVerdict(id, html);
            return verdict ? [verdict] : [];
        });
        const serverInterval = typeof response.Interval === 'number' && Number.isFinite(response.Interval)
            ? response.Interval : undefined;

        // Merge against the latest queue so IDs added during the request survive.
        return (current: Queue): Queue => {
            const provisional = {...current.provisional};
            const completed: CompletedVerdict[] = [];
            const now = Date.now();
            for (const {final, ...verdict} of verdicts) {
                if (final) {
                    completed.push({...verdict, finishedAt: now});
                } else {
                    provisional[verdict.id] ??= verdict;
                }
            }
            const ids = current.ids.filter(id => !completed.some(verdict => verdict.id === id));
            const lastNotice = completed.length ? {time: now, results: completed.map(({id, status}) => ({
                id, status: provisional[id]?.status ?? status, problem: current.problems?.[id],
            }))} : current.lastNotice;
            return {...current, ids, revision: current.revision + Number(completed.length > 0),
                serverInterval: ids.length ? serverInterval : undefined, provisional,
                completed: [...current.completed, ...completed], lastNotice};
        };
    }

    private announce(verdict: JudgeSubmission) {
        if (this.announced.has(verdict.id)) return;
        this.announced.add(verdict.id);
        this.dispatchEvent(new CustomEvent<JudgeSubmission>('verdict', {detail: verdict}));
    }

    protected publish(queue: Queue) {
        this.latestQueue = queue;
        if (!this.initialized) {
            for (const verdict of queue.completed) this.announced.add(verdict.id);
            for (const verdict of queue.lastNotice?.results ?? []) this.announced.add(verdict.id);
            this.initialized = true;
        }
        for (const verdict of Object.values(queue.provisional ?? {})) {
            this.announce({...verdict, problem: queue.problems?.[verdict.id]});
        }
        for (const verdict of queue.lastNotice?.results ?? []) this.announce(verdict);
        for (const {id, status} of queue.completed) this.announce({id, status, problem: queue.problems?.[id]});
        this.publishHistory(queue);
        if (this.revision === queue.revision) return;
        this.revision = queue.revision;
        const log = () => console.log('[AtCoder Sidebar] ジャッジ待機キュー', queue.ids);
        log();
        if (queue.completed.length) console.log('[AtCoder Sidebar] ジャッジ結果', queue.completed);
        window.clearInterval(this.logTimer);
        if (queue.ids.length) this.logTimer = window.setInterval(log, logIntervalMs);
        this.dispatchEvent(new CustomEvent<JudgeQueueChange>('queuechange', {
            detail: {ids: queue.ids, revision: queue.revision},
        }));
    }

    private publishHistory(queue: Queue) {
        const now = Date.now();
        const history = trimHistory(queue, now);
        if (history !== queue) void this.changeData(current => trimHistory(current, Date.now()));
        window.clearTimeout(this.historyTimer);
        const expires = [
            ...history.completed.map(verdict => verdict.finishedAt! + historyLifetimeMs),
            ...(history.lastNotice ? [history.lastNotice.time + historyLifetimeMs] : []),
        ];
        if (expires.length) {
            this.historyTimer = window.setTimeout(() => {
                if (this.latestQueue) this.publishHistory(this.latestQueue);
            }, Math.max(0, Math.min(...expires) - now));
        }
        const completed = new Map(history.completed.map(verdict => [verdict.id, verdict.status]));
        const rows: JudgeSubmission[] = recentIds(history.ids, history.completed).map(id => ({
            id, status: completed.get(id) ?? history.provisional?.[id]?.status ?? 'WJ',
            problem: history.problems?.[id],
        }));
        const key = JSON.stringify(rows);
        if (this.rowsKey === key) return;
        this.rowsKey = key;
        this.dispatchEvent(new CustomEvent<JudgeSubmission[]>('queueview', {detail: rows}));
    }
}
