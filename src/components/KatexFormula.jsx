import { memo } from 'react';
import katex from 'katex';
import 'katex/dist/katex.min.css';

// While a reply streams, only typeset newly completed formulas. Keep the
// original text if the model emits invalid or unsupported TeX.
export default memo(function KatexFormula({ source, tex, display }) {
    let html;
    try {
        html = katex.renderToString(tex, {
            displayMode: display,
            trust: false,
            maxSize: 20,
            maxExpand: 1000,
            throwOnError: true,
        });
    } catch {
        return source;
    }
    return <span className={display ? 'formula-block' : 'formula-inline'}
        dangerouslySetInnerHTML={{ __html: html }} />;
});
