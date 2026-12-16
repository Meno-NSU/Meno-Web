// An absent duration is different from a measured zero. Summary time includes
// overhead, so prefer it even when the individual stage timings are available.
export function totalDuration(summary, stages) {
    if (Number.isFinite(summary?.totalMs) && summary.totalMs >= 0) return summary.totalMs;
    const timed = stages.filter(s => Number.isFinite(s.durationMs) && s.durationMs >= 0);
    return timed.length ? timed.reduce((sum, s) => sum + s.durationMs, 0) : null;
}

export function durationText(ms, lang, stage = false) {
    if (!Number.isFinite(ms) || ms < 0) return '';
    const ru = lang === 'ru';
    const unit = (value, suffix, english) => ru ? value + ' ' + suffix : value + english;
    if (ms < (stage ? 1000 : 100)) return unit(Math.round(ms), 'мс', 'ms');
    if (ms < 10000) {
        const seconds = (ms / 1000).toLocaleString(lang, { maximumFractionDigits: 1 });
        return unit(seconds, 'с', 's');
    }
    const total = Math.round(ms / 1000);
    const minutes = Math.floor(total / 60);
    const seconds = total % 60;
    return [
        minutes && unit(minutes, 'мин', 'm'),
        seconds && unit(seconds, 'с', 's'),
    ].filter(Boolean).join(' ');
}
