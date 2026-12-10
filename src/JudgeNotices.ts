import {createElement} from './dom';
import type {JudgeSubmission} from './JudgeScheduler';
import {Settings} from './Settings';

export class JudgeNotices {
    private readonly list = createElement('div', {id: 'acs-judge-notices',
        attributes: {'aria-label': 'ジャッジ結果の通知', 'aria-live': 'polite'}});
    constructor(private readonly contestId: string) {
        document.body.append(this.list);
        Settings.events.addEventListener('changed', () => {
            if (!Settings.value.judgeNotifications) this.list.replaceChildren();
        });
    }

    show({id, problem, status}: JudgeSubmission) {
        if (!Settings.value.judgeNotifications) return;
        const title = problem || '提出 #' + id;
        const detail = createElement('a', {className: 'acs-judge-notice-message', text: title, attributes: {
            href: '/contests/' + encodeURIComponent(this.contestId) + '/submissions/' + id,
            title,
        }});
        const verdict = createElement('strong', {className: 'acs-judge-status', text: status});
        const close = createElement('button', {className: 'acs-judge-notice-close', text: '×',
            attributes: {type: 'button', 'aria-label': '提出 #' + id + ' の通知を閉じる'}});
        const card = createElement('div', {className: 'acs-judge-notice',
            attributes: {'data-acs-judge-status': status}}, [detail, verdict, close]);
        close.addEventListener('click', () => card.remove());
        this.list.prepend(card);
    }
}
