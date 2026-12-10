import {createElement, createMessage} from './dom';
import type {JudgeSubmission} from './JudgeScheduler';

export class QueueHTML {
    static render(contestId: string, rows: readonly JudgeSubmission[]) {
        if (!rows.length) return createMessage('追跡した提出はありません');
        const list = createElement('ul', {className: 'acs-queue-list', attributes: {'aria-label': '追跡した提出'}});
        const base = '/contests/' + encodeURIComponent(contestId) + '/submissions/';
        for (const {id, problem, status} of rows) {
            const title = problem || '提出 #' + id;
            const link = createElement('a', {text: title, attributes: {href: base + id, title}});
            const verdict = createElement('strong', {text: status, className: 'acs-judge-status',
                attributes: {'data-acs-judge-status': status}});
            list.append(createElement('li', {}, [link, verdict]));
        }
        return list;
    }
}
