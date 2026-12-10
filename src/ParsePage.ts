type PageInfo = Readonly<{contestId: string | null; currentUser: string | null}>;
export class ParsePage {
    private static parsed: PageInfo;
    static get info() { return this.parsed; }
    static init() {
        const profile = Array.from(document.querySelectorAll<HTMLAnchorElement>('a[href^="/users/"]'))
            .find(link => ['My Profile', 'マイプロフィール'].includes(link.textContent.trim()));
        this.parsed = Object.freeze({
            contestId: location.pathname.match(/^\/contests\/([^/]+)/)?.[1] ?? null,
            currentUser: profile?.pathname.slice('/users/'.length) || null,
        });
    }
}
