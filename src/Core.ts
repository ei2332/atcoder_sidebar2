import {ParsePage} from './ParsePage';
import {ProblemsHTML} from './ProblemsHTML';
import {JudgeScheduler, type JudgeQueueChange, type JudgeSubmission} from './JudgeScheduler';
import {JudgeNotices} from './JudgeNotices';
import {ResultsScheduler} from './ResultsScheduler';
import {StandingsScheduler} from './StandingsScheduler';
import {SettingHTML} from './SettingHTML';
import {Settings} from './Settings';
import {Sidebar} from './Sidebar';
import {SidebarSession} from './SidebarSession';
import {Standings} from './Standings';
import {StandingsHTML} from './StandingsHTML';
import {QueueHTML} from './QueueHTML';

// Debug only. Keep using predictions after the standings are fixed.
const FORCE_PREDICTED_PERF = false;

export class Core {
    private static standings?: StandingsScheduler;
    private static judge?: JudgeScheduler;
    static start() {
        ParsePage.init();
        const {contestId} = ParsePage.info;
        if (!contestId || this.standings) return;
        Settings.init();
        const session = new SidebarSession(contestId, ParsePage.info.currentUser);
        Sidebar.init(session);
        const base = 'https://atcoder.jp/contests/' + encodeURIComponent(contestId);
        const standings = this.standings = new StandingsScheduler(base + '/standings/json', FORCE_PREDICTED_PERF);
        const judge = this.judge = new JudgeScheduler(base + '/submissions/me/status/json');
        const notices = new JudgeNotices(contestId);
        let results: ResultsScheduler | undefined;
        const renderRank = () => {
            const data = Standings.data;
            const showOfficial = !FORCE_PREDICTED_PERF && data?.fixed && data.standings.length > 0
                && (data.hasRatedParticipants ?? data.standings.some(row => row.performance != null));
            if (showOfficial && Settings.value.showPerf && !results) {
                results = new ResultsScheduler(base + '/results/json');
                results.addEventListener('updated', renderRank);
                results.start();
            }
            Sidebar.updatePage('順位表', StandingsHTML.render(session,
                showOfficial ? {values: results?.performances} : undefined));
        };
        const renderStandings = () => {
            renderRank();
            Sidebar.updatePage('難易度', ProblemsHTML.render());
        };
        renderStandings();
        Sidebar.updatePage('キュー', QueueHTML.render(contestId, []));
        GM_registerMenuCommand('AtCoder Sidebar 設定', () => SettingHTML.open());
        Settings.events.addEventListener('changed', renderStandings);
        Standings.events.addEventListener('updated', renderStandings);
        judge.addEventListener('verdict', event => notices.show((event as CustomEvent<JudgeSubmission>).detail));
        judge.addEventListener('queueview', event => {
            Sidebar.updatePage('キュー', QueueHTML.render(contestId, (event as CustomEvent<JudgeSubmission[]>).detail));
        });
        judge.addEventListener('queuechange', event => {
            void standings.requestRefresh((event as CustomEvent<JudgeQueueChange>).detail.revision);
        });
        standings.start();
        judge.start();
    }
}
