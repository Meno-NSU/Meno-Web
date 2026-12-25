import { math } from 'micromark-extension-math';

// Use the same tokenizer as remark-math. Reject a false match *before* it
// consumes the opening $ of the next formula or swallows Markdown formatting.
const dollar = '$'.charCodeAt(0);
const syntax = math();

function onlyIf(construct, accept) {
    return {
        ...construct,
        tokenize(effects, ok, nok) {
            const start = this.now();
            return construct.tokenize.call(this, effects, next => {
                const raw = this.sliceSerialize({ start, end: this.now() });
                return accept(raw, next, this.interrupt) ? ok(next) : nok(next);
            }, nok);
        },
    };
}

const isDigit = code => code >= 48 && code <= 57;
const inline = syntax.text[dollar];
syntax.text[dollar] = onlyIf(inline, (raw, next) => {
    const display = raw.startsWith('$$');
    const body = display ? raw.slice(2, -2) : raw.slice(1, -1);
    if (!body.trim() || body.includes('`') || body.includes('](')) return false;
    if (display) return true;
    // Keep $5–$10, 5$–10$ and a price followed by **$x$** as separate tokens.
    // A single $ must hug its formula on both sides, on the same line.
    const priceBeforeMarkup = /^\d[\d.,]*\s/.test(body) && '([*_'.includes(body.at(-1));
    return !priceBeforeMarkup && !isDigit(next) && body === body.trim() && !/[\r\n$]|\\$/.test(body);
});
syntax.text[dollar].previous = function (code) {
    return !isDigit(code) && inline.previous.call(this, code);
};

// An open flow fence normally consumes the rest of the message. Let ordinary
// Markdown handle it until closed, including $$...$$ followed by punctuation.
syntax.flow[dollar] = onlyIf(syntax.flow[dollar], (raw, next, interrupt) =>
    interrupt ? raw.trim() === '$$' : /\n[ \t]*\$\$[ \t]*$/.test(raw));

// Keep the delimiters for incomplete streams, error fallback and distinguishing
// $$x$$ from $x$. A fenced code sample (even one tagged "math") stays code.
function enterFormula(token) {
    const value = this.sliceSerialize(token).trimEnd();
    this.enter({ type: 'formula', value, data: { hName: 'answer-formula' } }, token);
    this.buffer();
}

function exitFormula(token) {
    this.resume();
    this.exit(token);
}

export function remarkAnswerMath() {
    const data = this.data();
    (data.micromarkExtensions ??= []).push(syntax);
    (data.fromMarkdownExtensions ??= []).push({
        enter: { mathText: enterFormula, mathFlow: enterFormula },
        exit: { mathText: exitFormula, mathFlow: exitFormula },
    });
}
