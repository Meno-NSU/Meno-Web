import { useState } from 'react';

// Keep the content for the closing transition, then release it. Long chats
// shouldn't render every collapsed reasoning block on each streamed token.
export default function Expandable({ open, children, id }) {
    const [mounted, setMounted] = useState(open);
    if (open && !mounted) setMounted(true);
    return (
        <div id={id} className="expandable" aria-hidden={!open} inert={!open}
            onTransitionEnd={event => {
                if (!open && event.target === event.currentTarget && event.propertyName === 'grid-template-rows') {
                    setMounted(false);
                }
            }}>
            <div>{mounted && children}</div>
        </div>
    );
}
