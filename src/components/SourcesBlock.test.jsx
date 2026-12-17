import { useState } from 'react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { saveSourceMarks } from '../services/api.js';
import { messagesFromTurns } from '../services/conversationRestore.js';
import { sourceDetails } from '../services/sourceDetails.js';
import SourcesBlock from './SourcesBlock.jsx';

vi.mock('../services/api.js', () => ({ saveSourceMarks: vi.fn() }));

const first = { source_url: 'https://future.nsu.ru/', document_title: 'Поступление' };
const second = { source_url: 'https://education.nsu.ru/file.PDF#page=3', document_title: 'Правила' };
const third = { source_url: 'https://example.org/news', document_title: 'Поступление' };
const button = name => screen.getByRole('button', { name });
const start = () => fireEvent.click(button('Отметить ссылки не по теме'));
const save = () => fireEvent.click(button('Сохранить'));

function Chat({ sources = [first], ...props }) {
    const initial = messagesFromTurns([{ kind: 'answer', sources, request_id: 'run', ...props }]);
    const [chats, setChats] = useState([{ id: 'chat', messages: initial }]);
    return <SourcesBlock message={chats[0].messages[0]} chatId="chat" setChats={setChats} />;
}

beforeEach(() => {
    saveSourceMarks.mockReset().mockImplementation(async (_chat, _run, indices) => indices);
});

describe('SourcesBlock', () => {
    it('displays a local icon, a PDF and a generic fallback without requests to source sites', () => {
        const external = { source_url: 'https://other.example/page' };
        const { container } = render(<Chat sources={[first, second, external]} />);
        expect([...container.querySelectorAll('img')].map(img => img.getAttribute('src'))).toEqual(['/sites/nsu.png']);
        expect(screen.getByText('PDF')).toBeTruthy();
        expect(screen.getAllByRole('link')).toHaveLength(3);
        expect(sourceDetails('https://file.test/download?filename=book.pdf').pdf).toBe(true);
        expect(sourceDetails('https://nsu.ru.other.example/path').icon).toBeUndefined();
        expect(sourceDetails('https://example.org/file.pdf.html').pdf).toBe(false);
    });

    it('hides the whole panel for unsafe or missing links', () => {
        const urls = ['javascript:alert(1)', 'data:text/plain,test', 'https://user@nsu.ru/', 'broken', ''];
        const { container } = render(<Chat sources={urls.map(source_url => ({ source_url }))} />);
        expect(container.childElementCount).toBe(0);
    });

    it('recognises aliases and document types without trusting partial domain matches', () => {
        const icon = url => sourceDetails(url).icon;
        expect(icon('https://www.VK.com/wall1')).toBe('/sites/vk.com.png');
        expect(icon('https://m.vk.com/club1')).toBe(icon('https://vk.ru/club1'));
        expect(icon('https://docs.google.com/forms/d/x')).toBe('/sites/googleforms.svg');
        expect(icon('https://docs.google.com/spreadsheets/d/x')).toBe('/sites/googlesheets.svg');
        expect(icon('https://docs.google.com/document/d/x')).toBe('/sites/googledocs.svg');
        expect(icon('https://news.nsu.ru/')).toBe('/sites/nsu.png');
        expect(icon('https://vk.com.example/')).toBeUndefined();
        expect(icon('https://unknown.example/?site=vk.com')).toBeUndefined();
        expect(icon('https://constructor/')).toBeUndefined();
    });

    it('shows up to three distinct icons on collapsed groups and retains individual destinations', () => {
        const sources = ['vk.com/a', 'vk.ru/b', 't.me/c', 'github.com/d', 'nsu.ru/e']
            .map(url => ({ source_url: 'https://' + url, document_title: 'Сервисы' }));
        const { container } = render(<Chat sources={sources} />);
        const icons = container.querySelectorAll('.source-icon-stack img');
        expect([...icons].map(img => img.getAttribute('src'))).toEqual([
            '/sites/vk.com.png', '/sites/t.me.png', '/sites/github.com.png',
        ]);
        fireEvent.click(button(/Сервисы/));
        expect(screen.getAllByRole('link')).toHaveLength(sources.length);
    });

    it('uses one NSU mark for a group with different NSU colours', () => {
        const { container } = render(<Chat sources={[first, { ...first, source_url: 'https://priem.nsu.ru/' }]} />);
        expect(container.querySelectorAll('.source-icon-stack img')).toHaveLength(1);
        fireEvent.click(button(/Поступление/));
        const links = container.querySelectorAll('.source-link img');
        expect([...links].map(el => el.getAttribute('src'))).toEqual(['/sites/nsu.png', '/sites/education.ico']);
    });

    it('falls back to a globe on a failed image without changing the link', () => {
        const { container } = render(<Chat />);
        fireEvent.error(container.querySelector('.source-icon img'));
        expect(container.querySelector('.source-icon img')).toBeNull();
        expect(container.querySelector('.source-icon svg')).toBeTruthy();
        expect(screen.getByRole('link').href).toBe(first.source_url);
    });

    it('uses original positions even across title groups, invalid rows and duplicates', async () => {
        render(<Chat sources={[first, {}, second, third, third]} />);
        start();
        fireEvent.click(button(/Не по теме · example.org/));
        save();
        await screen.findByText('Скрыто · 1');
        expect(saveSourceMarks).toHaveBeenCalledWith('chat', 'run', [3, 4]);
        expect(screen.getAllByRole('link').map(a => a.href)).toEqual([first.source_url, second.source_url]);
    });

    it('cancels a draft on Escape without making a request', () => {
        render(<Chat />);
        start();
        fireEvent.click(button(/^Не по теме/));
        fireEvent.keyDown(button('Отмена'), { key: 'Escape' });
        expect(saveSourceMarks).not.toHaveBeenCalled();
        expect(screen.getByRole('link')).toBeTruthy();
        expect(button('Отметить ссылки не по теме')).toBeTruthy();
    });

    it('restores hidden links from history even if all were marked', async () => {
        render(<Chat irrelevant_source_indices={[0]} />);
        expect(screen.queryByRole('link')).toBeNull();
        fireEvent.click(button('Скрыто · 1'));
        fireEvent.click(button(/^Вернуть ссылку/));
        save();
        await screen.findByRole('button', { name: 'Отметить ссылки не по теме' });
        expect(saveSourceMarks).toHaveBeenCalledWith('chat', 'run', []);
        expect(screen.getByRole('link').href).toBe(first.source_url);
        expect(screen.queryByText(/Скрыто/)).toBeNull();
    });

    it('keeps the draft on failure and waits for a successful retry before hiding the link', async () => {
        saveSourceMarks.mockRejectedValueOnce(new Error('offline'));
        render(<Chat />);
        start();
        fireEvent.click(button(/^Не по теме/));
        save();
        await screen.findByRole('alert');
        expect(button(/^Вернуть ссылку/)).toBeTruthy();
        expect(screen.getByRole('link')).toBeTruthy();
        save();
        await screen.findByText('Скрыто · 1');
        expect(screen.queryByRole('link')).toBeNull();
    });

    it.each([{ request_id: null }, { interrupted: true }])('keeps read-only sources for %o', props => {
        render(<Chat {...props} />);
        expect(screen.getByRole('link')).toBeTruthy();
        expect(screen.queryByRole('button')).toBeNull();
    });
});
