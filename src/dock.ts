import {Storage} from './Storage';

const edges = ['right', 'left', 'bottom', 'top'] as const;
type Edge = typeof edges[number];
type Position = {edge: Edge; fraction: number};
const key = 'drawer-position';

function readPosition(): Position {
    const saved = Storage.getPersistent(key) as Partial<Position> | null;
    if (saved?.edge && edges.includes(saved.edge) && typeof saved.fraction === 'number'
        && Number.isFinite(saved.fraction) && saved.fraction >= 0 && saved.fraction <= 1) {
        return {edge: saved.edge, fraction: saved.fraction};
    }
    return {edge: 'right', fraction: 1};
}

export function attachDock(button: HTMLButtonElement, panel: HTMLElement, toggle: () => void) {
    let position = readPosition();
    let drag: {id: number; x: number; y: number; dx: number; dy: number; moved: boolean} | undefined;
    let suppressClick = false;
    const place = () => {
        for (const element of [button, panel]) {
            element.dataset.edge = position.edge;
            element.style.setProperty('--acs-along', position.fraction * 100 + '%');
            element.style.setProperty('--acs-offset', -position.fraction * 100 + '%');
        }
    };
    place();
    button.addEventListener('pointerdown', event => {
        if (drag || !event.isPrimary || event.button !== 0) return;
        suppressClick = false;
        if (button.getAttribute('aria-expanded') === 'true') return;
        const rect = button.getBoundingClientRect();
        drag = {id: event.pointerId, x: event.clientX, y: event.clientY,
            dx: event.clientX - rect.left, dy: event.clientY - rect.top, moved: false};
        button.setPointerCapture(event.pointerId);
    });
    button.addEventListener('pointermove', event => {
        if (!drag || drag.id !== event.pointerId) return;
        if (!drag.moved && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 5) return;
        drag.moved = true;
        button.classList.add('is-dragging');
        const viewport = document.documentElement;
        const left = Math.max(0, Math.min(event.clientX - drag.dx, viewport.clientWidth - button.offsetWidth));
        const top = Math.max(0, Math.min(event.clientY - drag.dy, viewport.clientHeight - button.offsetHeight));
        button.style.setProperty('--acs-drag-x', left + 'px');
        button.style.setProperty('--acs-drag-y', top + 'px');
    });
    button.addEventListener('pointerup', event => {
        if (!drag || drag.id !== event.pointerId) return;
        suppressClick = drag.moved;
        drag = undefined;
        button.classList.remove('is-dragging');
        if (!suppressClick) return;
        const width = document.documentElement.clientWidth;
        const height = document.documentElement.clientHeight;
        const x = event.clientX, y = event.clientY;
        const distance = {left: x, right: width - x, top: y, bottom: height - y};
        const edge = edges.reduce((best, next) => distance[next] < distance[best] ? next : best, position.edge);
        const vertical = edge === 'left' || edge === 'right';
        button.dataset.edge = edge;
        const size = vertical ? button.offsetHeight : button.offsetWidth;
        const travel = (vertical ? height : width) - size;
        const fraction = travel > 0 ? ((vertical ? y : x) - size / 2) / travel : 0;
        position = {edge, fraction: Math.max(0, Math.min(1, fraction))};
        place();
        try { Storage.setPersistent(key, position); }
        catch (error) { console.warn('[AtCoder Sidebar] ボタン位置を保存できませんでした', error); }
    });
    const cancel = (event: PointerEvent) => {
        if (drag?.id !== event.pointerId) return;
        suppressClick = drag.moved;
        drag = undefined;
        button.classList.remove('is-dragging');
    };
    button.addEventListener('pointercancel', cancel);
    button.addEventListener('lostpointercapture', cancel);
    button.addEventListener('click', event => {
        if (!suppressClick || event.detail === 0) toggle();
        suppressClick = false;
    });
}
