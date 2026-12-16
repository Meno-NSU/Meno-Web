// 24-unit grid. Round caps and joins keep diagonals and curves equally soft.
// The outline of menon-icon.svg is 707.973 × 557.519 with r = 154.
// At stroke 1.65 the frame below measures 21.65 × 17.05, outer r = 4.725.
// Increase the relative weight for the smallest glyphs to retain a 1.2px line.
function glyph(name, drawing) {
    function Icon({ size = 20, title, style, ...props }) {
        const weight = typeof size === 'number' ? Math.max(1.65, 28.8 / size) : 1.65;
        return (
            <svg
                viewBox="0 0 24 24" width={size} height={size}
                fill="none" stroke="currentColor" strokeWidth={weight}
                strokeLinecap="round" strokeLinejoin="round"
                aria-hidden={!title || undefined} role={title ? 'img' : undefined}
                focusable="false" style={{ display: 'block', flexShrink: 0, ...style }}
                {...props}
            >
                {title && <title>{title}</title>}
                {drawing}
            </svg>
        );
    }
    Icon.displayName = name;
    return Icon;
}

const frame = <rect x="2" y="4.3" width="20" height="15.4" rx="3.9" />;
const bubble = <path d="M6.4 3.5h11.2a4.1 4.1 0 0 1 4.1 4.1v6.3a4.1 4.1 0 0 1-4.1 4.1H11l-5.6 3a.75.75 0 0 1-1.1-.7v-2.9a4.1 4.1 0 0 1-2-3.5V7.6a4.1 4.1 0 0 1 4.1-4.1Z" />;
const ring = <circle cx="12" cy="12" r="9.5" />;
const back = <path d="M20 12H4m7-7-7 7 7 7" />;
const smallBack = <path d="M16.5 12h-9m4-4-4 4 4 4" />;
const chevron = <path d="m9 5.5 6.5 6.5L9 18.5" />;
const tick = <path d="m4 12 5.5 5.5L20 7" />;

// Navigation and conversations
export const PanelLeftClose = glyph('PanelLeftClose', <>{frame}<path d="M8.5 4.5v15" /></>);
export const PanelLeft = glyph('PanelLeft', <>{frame}<path d="M8.5 4.5v15" /><path d="m13.5 9 3 3-3 3" /></>);
export const Menu = glyph('Menu', <path d="M3.5 5.5h17M3.5 12h17M3.5 18.5h17" />);
export const MessageSquare = glyph('MessageSquare', bubble);
export const MessageTyping = glyph('MessageTyping', <>
    {bubble}
    <path d="M8 11h.01M12 11h.01M16 11h.01" strokeWidth="2.3" />
</>);
export const MessageSquarePlus = glyph('MessageSquarePlus', <>
    <path d="M11 4H7.33A4.33 4.33 0 0 0 3 8.33v8.34A4.33 4.33 0 0 0 7.33 21h8.34A4.33 4.33 0 0 0 20 16.67V13" />
    <path d="m9 15 1-4 7.8-7.8a2.12 2.12 0 0 1 3 3L13 14Z" />
</>);
export const RateReview = glyph('RateReview', <>{bubble}<path d="M7.5 8.5h9M7.5 13h5" /></>);
export const Copy = glyph('Copy', <>
    <rect x="7.5" y="8.5" width="14" height="12" rx="2.95" />
    <path d="M16.2 5.2a2.95 2.95 0 0 0-2.67-1.7H5.45A2.95 2.95 0 0 0 2.5 6.45v6.1a2.95 2.95 0 0 0 1.8 2.72" />
</>);
export const ExternalLink = glyph('ExternalLink', <>
    <path d="M10.5 4H7.05A4.05 4.05 0 0 0 3 8.05v7.9A4.05 4.05 0 0 0 7.05 20h8.9A4.05 4.05 0 0 0 20 15.95V13" />
    <path d="M13.5 3H21v7.5M21 3 11 13" />
</>);
// In the composer the rounded stem widens into the stop square.
export const Send = glyph('Send', <g strokeWidth="2.5">
    <rect className="send-stem" x="10.75" y="3.75" width="2.5" height="17" rx="1.25" fill="currentColor" stroke="none" />
    <path className="send-head" d="M5 12l7-7 7 7" />
</g>);
export const Stop = glyph('Stop', <rect x="3" y="3" width="18" height="18" rx="5" fill="currentColor" stroke="none" />);
export const Trash2 = glyph('Trash2', <path d="M3 6h18M9 6V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v1M5 6l.8 12.2A3 3 0 0 0 8.8 21h6.4a3 3 0 0 0 3-2.8L19 6m-9 4.5v6m4-6v6" />);

// Settings, identity and themes
export const Settings = glyph('Settings', <>
    <path d="M3 7.5h3.5m5 0H21M3 16.5h9.5m5 0H21" />
    <rect x="6.5" y="4" width="5" height="7" rx="2.5" />
    <rect x="12.5" y="13" width="5" height="7" rx="2.5" />
</>);
export const Moon = glyph('Moon', <path d="M10.4 2.8a9.3 9.3 0 1 0 10.8 10.8A8.2 8.2 0 0 1 10.4 2.8Z" />);
export const Sun = glyph('Sun', <>
    <circle cx="12" cy="12" r="5" />
    <path d="M12 1.8V4m0 16v2.2M1.8 12H4m16 0h2.2M4.8 4.8l1.5 1.5m11.4 11.4 1.5 1.5m0-14.4-1.5 1.5M6.3 17.7l-1.5 1.5" />
</>);
const door = <path d="M11 3.5h6a4 4 0 0 1 4 4v9a4 4 0 0 1-4 4h-6" />;
export const LogIn = glyph('LogIn', <>{door}<path d="M2 12h12m-5-5 5 5-5 5" /></>);
export const LogOut = glyph('LogOut', <>{door}<path d="M14 12H2m5-5-5 5 5 5" /></>);
export const UserRound = glyph('UserRound', <>
    <circle cx="12" cy="7.5" r="4.5" />
    <path d="M4 21v-1c0-3.2 3.5-5 8-5s8 1.8 8 5v1" />
</>);
export const Users = glyph('Users', <>
    <circle cx="9" cy="8" r="4" />
    <path d="M2 20v-.5c0-3 3.1-4.8 7-4.8s7 1.8 7 4.8v.5m0-15.8a3.9 3.9 0 0 1 0 7.6m2 3c2.5.7 4 2.2 4 4.7v.5" />
</>);
export const Lock = glyph('Lock', <>
    <rect x="4" y="9.5" width="16" height="12" rx="2.95" />
    <path d="M7.5 9.5V7a4.5 4.5 0 0 1 9 0v2.5m-4.5 5v2" />
</>);

// Shared actions and statuses
export const ArrowLeft = glyph('ArrowLeft', back);
export const ArrowCircleLeft = glyph('ArrowCircleLeft', <>{ring}{smallBack}</>);
export const ArrowCircleRight = glyph('ArrowCircleRight', <>{ring}<g transform="rotate(180 12 12)">{smallBack}</g></>);
export const ChevronDown = glyph('ChevronDown', <g transform="rotate(90 12 12)">{chevron}</g>);
export const ChevronRight = glyph('ChevronRight', chevron);
export const Check = glyph('Check', tick);
export const CheckCircle = glyph('CheckCircle', <>{ring}<path d="m7.5 12 3 3 6-6" /></>);
export const X = glyph('X', <path d="m5 5 14 14M19 5 5 19" />);
export const Circle = glyph('Circle', <circle cx="12" cy="12" r="9" stroke="none" fill="currentColor" />);
export const Loader = glyph('Loader', <path d="M12 2.5A9.5 9.5 0 1 1 2.5 12" />);
export const Schedule = glyph('Schedule', <>{ring}<path d="M12 6v6l4 2.5" /></>);
export const AlertCircle = glyph('AlertCircle', <>{ring}<path d="M12 7v6m0 3.6v.1" /></>);
export const Info = glyph('Info', <>{ring}<path d="M12 17v-6m0-3.6v-.1" /></>);
export const RotateCw = glyph('RotateCw', <path d="M21 4v6h-6m6 0a9 9 0 1 0-.5 6" />);
export const CloudOff = glyph('CloudOff', <path d="m3 3 18 18M17 17.5H6.5a5 5 0 0 1-1-9.9l.4-1.6m3.3-2.5a7 7 0 0 1 10 6A4.2 4.2 0 0 1 21 16" />);
export const Wrench = glyph('Wrench', <path d="M20.9 6.5 17 10.4 13.6 7l3.9-3.9a6.6 6.6 0 0 0-8.4 8.1l-6 6a2.6 2.6 0 0 0 3.7 3.7l6-6a6.6 6.6 0 0 0 8.1-8.4Z" />);
export const Database = glyph('Database', <>
    <ellipse cx="12" cy="6" rx="8.5" ry="3.5" />
    <path d="M3.5 6v12a8.5 3.5 0 0 0 17 0V6m-17 6a8.5 3.5 0 0 0 17 0" />
</>);
const hemisphere = <path d="M12 6a3.5 3.5 0 0 0-7 .2 4 4 0 0 0-1.5 6.7A4.3 4.3 0 0 0 5 19a3.6 3.6 0 0 0 7-1V6ZM3.5 12.9c.9-1 1.9-1.4 3.1-1.4M12 17c0-1.8-1-2.8-2.6-3.2M12 9c-1.3 0-2.4-.8-2.8-2" />;
export const Brain = glyph('Brain', <>{hemisphere}<g transform="translate(24) scale(-1 1)">{hemisphere}</g></>);

// Feedback and comparison
const thumb = <path d="M7 10v10H4a2 2 0 0 1-2-2v-6a2 2 0 0 1 2-2Zm0 0 4-6.7c.8-1.4 3.8-.6 3.3 2.5L14 9h5a3 3 0 0 1 3 3.6l-1.2 5.5a3.2 3.2 0 0 1-3.1 2.5h-5.4c-1.7 0-3.5-.3-5.3-.6" />;
const down = 'rotate(180 12 12)';
export const ThumbsUp = glyph('ThumbsUp', thumb);
export const ThumbsDown = glyph('ThumbsDown', <g transform={down}>{thumb}</g>);
export const ThumbsUpFill = glyph('ThumbsUpFill', <g fill="currentColor">{thumb}</g>);
export const ThumbsDownFill = glyph('ThumbsDownFill', <g fill="currentColor" transform={down}>{thumb}</g>);
// Mirror one silhouette. Keep the static 45° tilt separate from the animated
// wrist so the mark in the header settles on the same icon as the sidebar.
const sword = (
    <g transform="rotate(45 6.5 17.5)">
        <path d="M5.75 17.5 5.9 1 6.5-1.5 7.1 1 7.25 17.5Z" fill="currentColor" strokeWidth=".75" />
        <path d="M3 17.5h7m-3.5 0V22" />
        <circle cx="6.5" cy="22" r="1.25" fill="currentColor" stroke="none" />
    </g>
);
export const Swords = glyph('Swords', <>
    <g className="arena-blade left">{sword}</g>
    <g className="arena-blade right"><g transform="translate(24) scale(-1 1)">{sword}</g></g>
    <path className="arena-spark" d="M12 1.5V4M8.5 3l1 1.75M15.5 3l-1 1.75" opacity="0" />
</>);
export const Trophy = glyph('Trophy', <path d="M7.5 3.5h9A1.5 1.5 0 0 1 18 5v4.5a6 6 0 0 1-12 0V5a1.5 1.5 0 0 1 1.5-1.5ZM6 6H3a1 1 0 0 0-1 1c0 3 1.8 5 4.5 5M18 6h3a1 1 0 0 1 1 1c0 3-1.8 5-4.5 5M12 15.5v5m-4 0h8" />);
export const Handshake = glyph('Handshake', <path d="m2 12 3-6 5.5.4m-8.5 5.6 8.7 7.3c1.8 1.4 3.2.1 3.3-1.1 1.7.5 2.8-.3 2.9-1.8 1.7.1 2.6-1.2 2-2.5L14 9.3l-3 2c-2 1.4-4-.6-2.7-2.2l3-3.6c.6-.7 1.4-1 2.2-.9L19 6l3 6-3.1 1.9m-5 4.3L11.5 16m5.4.4L14 14" />);
