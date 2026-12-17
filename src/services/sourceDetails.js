import siteIcons from './siteIcons.json' with { type: 'json' };

// Use only known, bundled filenames. A link in an answer should not make the
// browser contact the destination or a favicon service until the reader clicks.
function iconFor(host, pathname) {
    if (host === 'docs.google.com') {
        if (pathname.startsWith('/forms/')) return '/sites/googleforms.svg';
        if (pathname.startsWith('/spreadsheets/')) return '/sites/googlesheets.svg';
        if (pathname.startsWith('/presentation/')) return '/sites/googleslides.svg';
    }
    if (Object.hasOwn(siteIcons, host)) return '/sites/' + siteIcons[host];
    if (host === 'nsu.ru' || host.endsWith('.nsu.ru')) return '/sites/nsu.png';
    if (host.endsWith('.wikipedia.org')) return '/sites/' + siteIcons['wikipedia.org'];
    if (host.endsWith('.zoom.us')) return '/sites/' + siteIcons['zoom.us'];
}

export function sourceDetails(raw) {
    if (typeof raw !== 'string') return null;
    try {
        const url = new URL(raw);
        if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) return null;
        const host = url.hostname.replace(/^www\./, '').replace(/\.$/, '');
        const pdf = /\.pdf$/i.test(url.pathname) ||
            ['format', 'type'].some(key => url.searchParams.get(key)?.toLowerCase() === 'pdf') ||
            ['filename', 'file'].some(key => /\.pdf$/i.test(url.searchParams.get(key) || ''));
        return { host, pdf, icon: iconFor(host, url.pathname) };
    } catch { return null; }
}
