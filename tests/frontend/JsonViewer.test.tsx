import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { test, expect, afterEach, vi } from 'vitest';
import { JsonTree, JsonView } from '../../frontend/src/JsonViewer';

vi.mock('@getdory/app-ui/monaco', () => ({
    QueryEditor: ({ value, readOnly, ariaLabel }: { value: string; readOnly: boolean; ariaLabel: string }) => (
        <textarea value={value} readOnly={readOnly} aria-label={ariaLabel} />
    ),
}));

afterEach(cleanup);

test('switching tree and JSON keeps empty collections intact and read-only', async () => {
    const user = userEvent.setup();
    const { container, rerender } = render(<JsonView data={[]} />);
    await user.click(screen.getByRole('button', { name: 'JSON' }));
    const readout = screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'JSON' });
    expect(readout.value).toBe('[]');
    expect(readout.readOnly).toBe(true);
    rerender(<JsonView data={{}} />);
    expect(readout.value).toBe('{}');
    await user.click(screen.getByRole('button', { name: 'Tree' }));
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(container.querySelector('.json-tree')?.textContent).toContain('{}');
});

test('empty collections retain their root and type', () => {
    const { container, rerender } = render(<JsonTree data={{}} />);
    expect(container.textContent).toContain('{}');
    expect(container.textContent).toContain('0');
    rerender(<JsonTree data={[]} />);
    expect(container.textContent).toContain('[]');
    expect(container.textContent).toContain('0');
});
test('objects are expandable by keyboard and values are rendered as text', async () => {
    const user = userEvent.setup();
    const { container } = render(<JsonTree data={{ payload: { ok: false, nothing: null, html: '<b>content</b>', nested: [] } }} />);
    const label = screen.getByRole('button', { name: 'payload' });
    expect(label.getAttribute('aria-expanded')).toBe('true');
    expect(container.textContent).toContain('false');
    expect(container.textContent).toContain('null');
    expect(container.textContent).toContain('<b>content</b>');
    expect(container.querySelector('b')).toBeNull();
    await user.click(label);
    expect(container.textContent).not.toContain('content');
    label.focus();
    await user.keyboard('{Enter}');
    expect(container.textContent).toContain('content');
});
test('large arrays start folded after the first object', async () => {
    const { container } = render(<JsonTree data={Array.from({ length: 200 }, (_, i) => ({ name: 'item-' + i }))} />);
    expect(container.textContent).toContain('item-0');
    expect(container.textContent).not.toContain('item-1');
    expect(container.querySelectorAll('button').length).toBeLessThanOrEqual(50);
    await userEvent.setup().click(screen.getByRole('button', { name: '1' }));
    expect(container.textContent).toContain('item-1');
});
