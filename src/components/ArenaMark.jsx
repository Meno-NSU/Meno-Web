import { Swords } from './icons.jsx';
import './ArenaMark.css';

// The final frame doubles as the still mark in the introduction and
// for people who prefer less motion. The two original logos stay intact.
export default function ArenaMark() {
    return (
        <span className="arena-mark" aria-hidden="true">
            <img src="/menon-icon.svg" alt="" draggable="false" width="32" height="32" />
            <img src="/menon-icon.svg" alt="" draggable="false" width="32" height="32" />
            <Swords size={24} />
        </span>
    );
}
