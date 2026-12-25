import { lazy, Suspense } from 'react';

// Normal conversations need neither the typesetter nor its stylesheet/fonts.
const KatexFormula = lazy(() => import('./KatexFormula.jsx').catch(() => ({
    default: ({ source }) => source,
})));

export default function AnswerFormula({ children: source }) {
    const display = source.startsWith('$$');
    const delimiter = display ? '$$' : '$';
    const tex = source.slice(delimiter.length, -delimiter.length).trim();
    if (!tex) return source;
    return (
        <Suspense fallback={source}>
            <KatexFormula source={source} tex={tex} display={display} />
        </Suspense>
    );
}
