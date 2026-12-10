export class API {
    static json<T>(url: string, timeout: number): Promise<T> {
        return new Promise((resolve, reject) => {
            const fail = () => reject(new Error('データの通信に失敗しました'));
            GM_xmlhttpRequest({method: 'GET', url, timeout, onerror: fail, onabort: fail,
                ontimeout: () => reject(new DOMException('データの取得期限を超えました', 'TimeoutError')),
                onload(response) {
                    if (response.status < 200 || response.status >= 300) {
                        reject(new Error('HTTP ' + response.status));
                        return;
                    }
                    try { resolve(JSON.parse(response.responseText)); }
                    catch (error) { reject(error); }
                },
            });
        });
    }
}
