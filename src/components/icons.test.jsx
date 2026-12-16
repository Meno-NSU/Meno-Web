import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import * as icons from './icons.jsx';

afterEach(cleanup);

describe('Meno icons', () => {
    it('uses a single scalable grid and hides decorative icons from screen readers', () => {
        for (const Icon of Object.values(icons)) {
            const { container } = render(<Icon size={20} />);
            const svg = container.firstElementChild;
            expect(svg.getAttribute('aria-hidden')).toBe('true');
            expect(svg.getAttribute('viewBox')).toBe('0 0 24 24');
            expect(svg.getAttribute('stroke')).toBe('currentColor');
            expect(svg.getAttribute('stroke-width')).toBe('1.65');
            expect(svg.getAttribute('stroke-linejoin')).toBe('round');
            expect(svg.getAttribute('stroke-linecap')).toBe('round');
        }
    });
    it('preserves informative labels and the minimum stroke at small sizes', () => {
        const { getByRole } = render(<icons.Lock size={12} title="Требуется вход" />);
        const svg = getByRole('img', { name: 'Требуется вход' });
        expect(Number(svg.getAttribute('stroke-width')) * 12 / 24).toBeGreaterThanOrEqual(1.2);
    });
    it.each(['Lock', 'Copy'])(
        'rounds rectangular frames in proportion to the logo (%s)', (name) => {
            const Icon = icons[name];
            const { container } = render(<Icon />);
            const stroke = Number(container.querySelector('svg').getAttribute('stroke-width'));
            const frame = container.querySelector('rect');
            const height = Number(frame.getAttribute('height')) + stroke;
            const radius = Number(frame.getAttribute('rx')) + stroke / 2;
            expect(radius / height).toBeCloseTo(154 / 557.519, 2);
        },
    );
    it.each(['PanelLeft', 'PanelLeftClose'])('keeps the %s divider within a Menon-shaped frame', (name) => {
        const Icon = icons[name];
        const { container } = render(<Icon />);
        const stroke = Number(container.querySelector('svg').getAttribute('stroke-width'));
        const frame = container.querySelector('rect');
        const height = Number(frame.getAttribute('height')) + stroke;
        const width = Number(frame.getAttribute('width')) + stroke;
        const radius = Number(frame.getAttribute('rx')) + stroke / 2;
        expect(width / height).toBeCloseTo((707.973 / 557.519 + 499.476 / 358.95) / 2, 2);
        expect(radius / height).toBeCloseTo(154 / 557.519, 1);
    });
    it('rounds both blades equally and mirrors a single outline', () => {
        const { container } = render(<icons.Swords />);
        const blades = container.querySelectorAll('.arena-blade rect');
        expect(blades).toHaveLength(2);
        expect(blades[0].isEqualNode(blades[1])).toBe(true);
        expect(Number(blades[0].getAttribute('rx')) * 2).toBe(Number(blades[0].getAttribute('width')));
    });
});
