// Local icons only. Rendering an answer must not disclose visits to third-party sites.
export function sourceDetails(raw) {
    if (typeof raw !== 'string') return null;
    try {
        const url = new URL(raw);
        if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) return null;
        const host = url.hostname.replace(/^www\./, '');
        const pdf = /\.pdf$/i.test(url.pathname) ||
            ['format', 'type'].some(key => url.searchParams.get(key)?.toLowerCase() === 'pdf') ||
            ['filename', 'file'].some(key => /\.pdf$/i.test(url.searchParams.get(key) || ''));
        let icon;
        if (host === 'education.nsu.ru') icon = '/sites/education.ico';
        else if (host === 'nsu.ru' || host.endsWith('.nsu.ru')) icon = '/sites/nsu.png';
        return { host, pdf, icon };
    } catch { return null; }
}
