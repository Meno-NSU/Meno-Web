import { useState } from 'react';
import { Swords } from './icons.jsx';
import './ArenaMark.css';

export default function ArenaMark({ animateOnMount = true }) {
    // On first entry the dialog owns the animation. Closing it must not
    // replay the exchange in the header, which is already mounted.
    const [animate] = useState(animateOnMount);
    return (
        <span className="arena-mark" data-animate={animate || undefined} aria-hidden="true">
            <img src="/menon-icon.svg" alt="" draggable="false" width="32" height="32" />
            <img src="/menon-icon.svg" alt="" draggable="false" width="32" height="32" />
            <Swords size={24} />
        </span>
    );
}
