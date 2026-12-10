import {createElement, createMessage} from './dom';
import {Standings} from './Standings';
import {Settings} from './Settings';
import {ratingColor} from './ratingBands';
import type {SidebarSession} from './SidebarSession';

export class StandingsHTML {
    private static columnListener?: AbortController;

    static render(session: SidebarSession, officialPerf?: {values: ReadonlyMap<string, number> | undefined}) {
        this.columnListener?.abort();
        const cache = Standings.data;
        if (!cache?.standings) return createMessage('データ取得中...');

        const taskMeta = cache.taskMeta || [];
        const table = createElement('table', {className: 'acs-standings-table'});
        const headerRow = table.createTHead().insertRow();
        const canShowPerf = Settings.value.showPerf && (officialPerf ? cache.standings.length > 0
            : cache.standings.some(standing => standing.performance != null));
        const perfLabel = officialPerf ? '公式Perf' : '予測Perf';
        table.classList.toggle('has-perf-switch', canShowPerf);
        const rankHeader = createElement('th', {className: 'acs-sticky acs-sticky-rank'});
        const switchButton = createElement('button', {className: 'acs-rank-switch',
            attributes: {type: 'button', 'aria-label': '順位と' + perfLabel + 'を切り替える'}});
        if (canShowPerf) rankHeader.append(switchButton);
        else rankHeader.textContent = '順位';
        headerRow.append(rankHeader, createElement('th', {className: 'acs-sticky acs-sticky-user acs-user', text: 'ユーザー'}));
        taskMeta.forEach(task => {
            const cell = createElement('th', {text: task.assignment});
            cell.style.width = '28px';
            headerRow.appendChild(cell);
        });

        const body = table.createTBody();
        if (cache.standings.length === 0) {
            const cell = body.insertRow().insertCell();
            cell.colSpan = headerRow.cells.length;
            cell.appendChild(createMessage('お気に入りユーザーがいません'));
            return table;
        }

        const rankCells = cache.standings.map(standing => {
            const row = body.insertRow();
            if (standing.isCurrentUser) row.classList.add('acs-current-user');

            const rank = row.insertCell();
            rank.className = 'acs-sticky acs-sticky-rank';

            const user = row.insertCell();
            user.className = 'acs-sticky acs-sticky-user acs-user';
            user.textContent = standing.user;
            user.style.color = standing.rating > 0 ? ratingColor(standing.rating) : '#000';

            taskMeta.forEach(task => {
                const cell = row.insertCell();
                const status = standing.results[task.name];
                if (status === 'ac') {
                    cell.className = 'acs-status-ac';
                    cell.textContent = '✓';
                } else if (status === 'pending') {
                    cell.textContent = '…';
                } else if (status === 'wa') {
                    cell.textContent = '✗';
                    cell.className = 'acs-status-wa';
                } else {
                    cell.textContent = '-';
                }
            });
            return {cell: rank, standing};
        });
        const updateRankColumn = () => {
            const showPerf = canShowPerf && session.performanceSelected;
            switchButton.textContent = showPerf ? perfLabel : '順位';
            switchButton.title = showPerf && officialPerf && !officialPerf.values ? '公式成績の公開待ち'
                : showPerf ? '順位を表示' : perfLabel + 'を表示';
            switchButton.setAttribute('aria-pressed', String(showPerf));
            for (const {cell, standing} of rankCells) {
                const performance = officialPerf ? officialPerf.values?.get(standing.user) : standing.performance;
                cell.textContent = showPerf ? String(performance ?? '—') : String(standing.rank);
                cell.style.color = showPerf && performance != null ? ratingColor(performance) : '';
            }
        };
        if (canShowPerf) {
            this.columnListener = new AbortController();
            switchButton.addEventListener('click', () => session.selectPerformance(!session.performanceSelected));
            session.addEventListener('performancechange', updateRankColumn, {signal: this.columnListener.signal});
        }
        updateRankColumn();
        return table;
    }
}
