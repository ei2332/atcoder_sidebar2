export function createElement<K extends keyof HTMLElementTagNameMap>(tagName: K,
    options: {className?: string; text?: string | number; id?: string; attributes?: Record<string, string>} = {},
    children: Node[] = []) {
    const element = document.createElement(tagName);
    if (options.className) element.className = options.className;
    if (options.text !== undefined) element.textContent = String(options.text);
    if (options.id) element.id = options.id;

    Object.entries(options.attributes || {}).forEach(([name, value]) => {
        element.setAttribute(name, String(value));
    });

    const childList = Array.isArray(children) ? children : [children];
    childList.filter(Boolean).forEach(child => element.appendChild(child));
    return element;
}

export function createMessage(text: string) {
    return createElement('div', {className: 'acs-message', text});
}
