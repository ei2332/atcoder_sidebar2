import {Storage} from './Storage';
import {ParsePage} from './ParsePage';
import {defaultInnerRating, predictDifficulty} from './difficulty';
import {predictAbcPerformances} from './abcPerformance';
import {predictPerformances} from './performance';

type Result = {Status?: number; Pending?: boolean; Count?: number; Failure?: number; Score: number};
type Row = {UserScreenName: string; UserIsDeleted?: boolean; Rank: number; Rating: number;
    IsRated?: boolean; IsTeam?: boolean;
    Competitions: number; OldRating?: number; TotalResult?: {Count?: number}; TaskResults?: Record<string, Result>};
export type RawStandings = {TaskInfo: {TaskScreenName: string; Assignment: string}[];
    StandingsData: Row[]; Fixed?: boolean};
type Status = 'ac' | 'pending' | 'wa' | 'none';
export type State = Readonly<{judging: boolean; fixed: boolean}>;
type Task = Readonly<{name: string; assignment: string}>;
export type Data = State & {
    // Standings snapshots from v2.5.0 may lack this field.
    readonly hasRatedParticipants?: boolean;
    readonly taskMeta: readonly Task[];
    readonly tasks: readonly (Task & {readonly acCount: number; readonly ratings: readonly number[];
        readonly prediction: ReturnType<typeof predictDifficulty>; readonly solvedByCurrentUser: boolean})[];
    readonly standings: readonly Readonly<{user: string; rank: number; rating: number; performance: number | null;
        isCurrentUser: boolean; results: Readonly<Record<string, Status>>}>[];
};

function favorites() {
    const users = new Set<string>();
    try {
        const saved: unknown = JSON.parse(localStorage.getItem('fav') ?? '[]');
        if (Array.isArray(saved)) for (const user of saved) if (typeof user === 'string') users.add(user);
    } catch { /* ログインユーザーだけでも表示する。 */ }
    if (ParsePage.info.currentUser) users.add(ParsePage.info.currentUser);
    return users;
}
function status(result?: Result): Status {
    if (result?.Status === 1) return 'ac';
    if (result?.Pending) return 'pending';
    return (result?.Count ?? 0) > 0 ? 'wa' : 'none';
}
function innerRating(rating: number, competitions: number) {
    const normalized = rating < 400 ? 400 * (1 - Math.log(400 / rating)) : rating;
    const adjustment = Math.sqrt(1 - 0.81 ** competitions) / (1 - 0.9 ** competitions) - 1;
    return normalized + 1200 * adjustment / (Math.sqrt(19) - 1);
}

export class Standings {
    static readonly events = new EventTarget();
    static get data() { return Storage.get<Data>('standings'); }
    static process(raw: RawStandings): Data {
        const {currentUser} = ParsePage.info;
        const users = favorites();
        const rows = raw.StandingsData;
        const fallback = defaultInnerRating(ParsePage.info.contestId ?? '');
        const participants = rows.flatMap(row => {
            const rating = raw.Fixed ? row.OldRating : row.Rating;
            const submitted = row.TotalResult?.Count ?? Object.values(row.TaskResults ?? {}).some(r =>
                r && (r.Score > 0 || Number(r.Count) > 0 || Number(r.Failure) > 0 || r.Pending));
            if (!submitted || !Number.isFinite(row.Competitions) || row.Competitions <= 0 ||
                typeof rating !== 'number' || !Number.isFinite(rating) || rating <= 0) return [];
            return [{row, ability: innerRating(rating, row.Competitions)}];
        });
        const ratedParticipants = participants.filter(({row}) => row.IsRated);
        const allRatings = participants.map(p => p.ability);
        const ratedRatings = ratedParticipants.map(p => p.ability);
        const estimateAbility = (row: Row, rating: number) => {
            return Number.isFinite(rating) && rating > 0 && Number.isFinite(row.Competitions) && row.Competitions > 0
                ? innerRating(rating, row.Competitions) : fallback;
        };
        const contest = ParsePage.info.contestId ?? '';
        const modernAbc = /^abc(\d+)$/i.exec(contest);
        const useBlend = modernAbc !== null && Number(modernAbc[1]) >= 430;
        const eligible = (row: Row) => !row.IsTeam &&
            Number.isInteger(row.Rank) && row.Rank > 0;
        const displayRows = rows.filter(row => !row.UserIsDeleted && users.has(row.UserScreenName));
        const rated = /^(abc|arc|agc)\d+$/i.test(contest)
            ? rows.filter(row => !row.UserIsDeleted && eligible(row) && row.IsRated === true) : [];
        const wanted = new Set(displayRows.filter(eligible).map(row => row.Rank));
        const performances = useBlend ? predictAbcPerformances(rated.map(row => {
            const rating = raw.Fixed ? row.OldRating : row.Rating;
            return {rank: row.Rank, rating: typeof rating === 'number' && Number.isFinite(rating) && rating > 0 ? rating : 0,
                competitions: Number.isInteger(row.Competitions) && row.Competitions > 0 ? row.Competitions : 0};
        }), wanted, raw.Fixed === true) : predictPerformances(rated.map(row => ({
            rank: row.Rank, ability: estimateAbility(row, Number(raw.Fixed ? row.OldRating : row.Rating)),
        })), wanted);
        const me = rows.find(row => row.UserScreenName === currentUser);
        const taskMeta = raw.TaskInfo.map(task => ({name: task.TaskScreenName, assignment: task.Assignment}));
        const tasks = taskMeta.map(task => {
            const entries = rows.filter(row => !row.UserIsDeleted && row.TaskResults?.[task.name]);
            const result = (row: Row) => row.TaskResults![task.name];
            const maximum = entries.reduce((score, row) => Math.max(score, result(row).Score), 0);
            const ratings = maximum > 0 ? entries
                .filter(row => row.Competitions > 0 && result(row).Score === maximum)
                .map(row => innerRating(Math.max(1, row.Rating), row.Competitions)).sort((a, b) => a - b) : [];
            const abcTask = /^abc(\d+)_([ab])$/i.exec(task.name);
            const ratedOnly = abcTask !== null && Number(abcTask[1]) >= 42;
            const cohort = ratedOnly ? ratedParticipants : participants;
            const fullScore = rows.reduce((best, row) => Math.max(best, row.TaskResults?.[task.name]?.Score ?? 0), 0);
            const accepted = fullScore > 0 ? cohort.filter(({row}) => {
                const submission = row.TaskResults?.[task.name];
                return submission?.Status === 1 && submission.Score === fullScore;
            }).length : 0;
            return {...task, acCount: entries.filter(row => result(row).Status === 1).length, ratings,
                prediction: predictDifficulty(ratedOnly ? ratedRatings : allRatings, accepted),
                solvedByCurrentUser: me?.TaskResults?.[task.name]?.Status === 1};
        });
        const standings = displayRows.map(row => ({
            user: row.UserScreenName, rank: row.Rank, isCurrentUser: row.UserScreenName === currentUser,
            performance: eligible(row) ? performances.get(row.Rank) ?? null : null,
            rating: Number.isFinite(row.Rating) ? row.Rating : 0,
            results: Object.fromEntries(taskMeta.map(({name}) => [name, status(row.TaskResults?.[name])])),
        })).sort((a, b) => a.rank - b.rank || b.rating - a.rating || a.user.localeCompare(b.user, 'en'));
        const judging = Object.values(me?.TaskResults ?? {}).some(result => result?.Pending);
        const fixed = raw.Fixed === true;
        const hasRatedParticipants = rows.some(row => row.IsRated === true);
        return {taskMeta, tasks, standings, judging, fixed, hasRatedParticipants};
    }
    static apply(data: Data) {
        const previous = this.data;
        const {judging, fixed} = data;
        Storage.set('standings', data);
        this.events.dispatchEvent(new CustomEvent<State>('updated', {detail: {judging, fixed}}));
        if (judging !== (previous?.judging ?? false)) this.events.dispatchEvent(new Event(judging ? 'judgeStart' : 'judgeEnd'));
        if (fixed && !previous?.fixed) this.events.dispatchEvent(new Event('fixed'));
    }
}
