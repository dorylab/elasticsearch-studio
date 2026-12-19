import { act, waitFor, render, screen, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, test, vi, afterEach } from 'vitest';
import { DoryProvider } from '@getdory/app-ui';
import App from '../../frontend/src/App';
afterEach(cleanup);
const download = vi.hoisted(() => vi.fn());
vi.mock('@getdory/app-ui/monaco', () => ({ QueryEditor: () => null }));
const sidebar = vi.hoisted(() => ({
    enabled: false,
    register: vi.fn(),
}));
vi.mock('@getdory/app-sdk', () => ({
    createDoryApp: async () => ({
        app: {
            ready: async () => {},
            registerNavigation: sidebar.register,
            getContext: async () => ({
                sidebarNavigation: sidebar.enabled,
                locale: 'en',
                connectionName: 'Local',
                methods: ['downloadFile'],
            }),
            onThemeChange() {},
            dispose() {},
        },
        storage: { get: async () => ({}), set: async () => {} },
        driver: {
            invoke: async (method: string, args: unknown) => {
                if (method === 'downloadFile') return download(args);
                if (method === 'nextPage') return { rows: [{ _id: 'order-2', _source: { name: 'Example' } }], took: 3 };
                if (method === 'listDatabases') return ['shop'];
                if (method === 'listCollections') return [{ name: 'orders', kind: 'collection' }];
                if (method === 'listResources') return { resources: [{ name: 'orders', kind: 'indices' }] };
                return { rows: [{ _id: 'order-1' }], cursor: 'demo', took: 2 };
            },
        },
    }),
}));
test('view a document without sending another query', async () => {
    render(
        <DoryProvider apiVersion={2}>
            <App />
        </DoryProvider>,
    );
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Details 1' }));
    expect(screen.getByRole('button', { name: /Close/ })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: /Close/ }));
    expect(screen.queryByRole('button', { name: /Close/ })).toBeNull();
});

test('exports the displayed page while the next query is still a draft', async () => {
    render(
        <DoryProvider apiVersion={2}>
            <App />
        </DoryProvider>,
    );
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Next page' }));
    await screen.findByText('Example');
    await user.type(screen.getByRole('searchbox', { name: 'Search all fields…' }), 'pending');
    // JSDOM has no layout engine. Radix scrolls the active option on open.
    HTMLElement.prototype.scrollIntoView ??= vi.fn();
    screen.getByRole('combobox', { name: 'Export page' }).focus();
    await user.keyboard('{Enter}');
    await screen.findByRole('option', { name: 'JSONL' });
    await user.keyboard('{End}{Enter}');
    expect(download).toHaveBeenCalledWith({ filename: 'es-page.jsonl', content: '{"_id":"order-2","_source":{"name":"Example"}}' });
});

test('host sidebar selects an aggregation without duplicating the inline menu', async () => {
    sidebar.enabled = true;
    sidebar.register.mockImplementation((_menu, _select, visible) => {
        visible(true);
        return () => {};
    });
    try {
        render(
            <DoryProvider apiVersion={2}>
                <App />
            </DoryProvider>,
        );
        await screen.findByRole('button', { name: 'Details 1' });
        await waitFor(() => expect(sidebar.register.mock.lastCall?.[0].active).toBe('documents'));
        expect(screen.queryByRole('button', { name: 'Aggregations' })).toBeNull();
        const user = userEvent.setup();
        const resourceTabs = () => document.querySelectorAll('.tab-list button[aria-pressed]');
        await user.click(screen.getByRole('button', { name: 'Duplicate' }));
        expect(resourceTabs()).toHaveLength(2);
        expect(resourceTabs()[1].textContent).toContain('(2)');
        act(() => sidebar.register.mock.lastCall?.[1]('aggregate'));
        expect(resourceTabs()).toHaveLength(1);
        await user.click(screen.getByRole('button', { name: 'Duplicate' }));
        await user.click(resourceTabs()[0]);
        expect(sidebar.register.mock.lastCall?.[0].active).toBe('aggregate');
        act(() => sidebar.register.mock.lastCall?.[1]('documents'));
        expect(resourceTabs()[1].getAttribute('aria-pressed')).toBe('true');
        act(() => sidebar.register.mock.lastCall?.[1]('aggregate'));
        expect(resourceTabs()[0].getAttribute('aria-pressed')).toBe('true');
        await waitFor(() => expect(sidebar.register.mock.lastCall?.[0].active).toBe('aggregate'));
        act(() => sidebar.register.mock.lastCall?.[2](false));
        expect(screen.getByRole('button', { name: 'Aggregations', pressed: true })).toBeTruthy();
    } finally {
        sidebar.enabled = false;
        sidebar.register.mockReset();
    }
});
