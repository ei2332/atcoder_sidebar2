import {createElement, createMessage} from './dom';
import {Standings} from './Standings';
import {ParsePage} from './ParsePage';
import {Settings} from './Settings';

import {RATING_BANDS} from './ratingBands';

function countValuesBelow(sortedValues: readonly number[], target: number) {
    let lower = -1;
    let upper = sortedValues.length;
    while (upper - lower > 1) {
        const middle = (lower + upper) >> 1;
        if (sortedValues[middle] < target) lower = middle;
        else upper = middle;
    }
    return upper;
}

function createRatingBar(ratings: readonly number[], predictedInner?: number) {
    const bar = createElement('div', {className: 'acs-rate-bar'});
    if (ratings.length < 100) {
        bar.classList.add('is-low-sample');
        bar.title = 'サンプル数が少ないため精度が低い可能性があります';
    }

    RATING_BANDS.forEach((band, index) => {
        const lower = countValuesBelow(ratings, band.minimum);
        const upper = index + 1 < RATING_BANDS.length
            ? countValuesBelow(ratings, RATING_BANDS[index + 1].minimum)
            : ratings.length;
        const ratio = (upper - lower) / ratings.length;
        if (ratio <= 0) return;

        const segment = createElement('span');
        segment.style.width = `${ratio * 100}%`;
        segment.style.background = band.color;
        segment.title = `${band.label}: ${Math.round(ratio * 100)}%`;
        bar.appendChild(segment);
    });
    if (predictedInner !== undefined) {
        const percentile = 100 * countValuesBelow(ratings, predictedInner) / ratings.length;
        const marker = createElement('span', {className: 'acs-difficulty-marker', attributes: {'aria-hidden': 'true'}});
        marker.style.left = Math.max(1, Math.min(99, percentile)) + '%';
        bar.appendChild(marker);
    }
    return bar;
}

export class ProblemsHTML {
    static render() {
        const cache = Standings.data;
        const contestId = ParsePage.info.contestId;
        if (!cache?.tasks) return createMessage('データ取得中...');

        const table = createElement('table', {className: 'acs-problems-table'});
        const headerRow = table.createTHead().insertRow();
        ['問題', 'AC数', '内部レート'].forEach(label => {
            headerRow.appendChild(createElement('th', {text: label}));
        });

        const body = table.createTBody();
        cache.tasks.forEach(task => {
            const row = body.insertRow();
            if (task.solvedByCurrentUser) row.classList.add('acs-solved-problem');

            const problemCell = row.insertCell();
            problemCell.className = 'acs-problem-label';
            problemCell.appendChild(createElement('a', {
                text: task.assignment,
                attributes: {href: `/contests/${encodeURIComponent(contestId ?? "")}/tasks/${encodeURIComponent(task.name)}`},
            }));

            row.insertCell().textContent = `n=${task.acCount}`;
            const ratingCell = row.insertCell();
            const ratings = task.ratings;
            const prediction = Settings.value.showDifficulty ? task.prediction : null;
            if (ratings.length > 0) ratingCell.appendChild(createRatingBar(ratings, prediction?.inner));
            else ratingCell.textContent = '-';
            if (prediction) ratingCell.appendChild(createElement('div', {text: '推定難易度 ' + prediction.display}));
        });
        return table;
    }
}
