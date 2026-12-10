declare module '*.css' { const css: string; export default css; }
declare function GM_registerMenuCommand(label: string, callback: () => void): void;
declare function GM_xmlhttpRequest(options: {method: 'GET'; url: string; timeout: number;
    onload(response: {status: number; responseText: string}): void; onerror(): void; ontimeout(): void; onabort(): void}): void;
