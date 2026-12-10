import {Core} from './Core';

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => Core.start(), {once: true});
} else {
    Core.start();
}
