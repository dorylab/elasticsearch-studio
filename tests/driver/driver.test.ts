import { test, expect } from 'vitest';
import { hello, open, test as probe } from '../../driver/src/index';
import manifest from '../../dory.manifest.json';
const config = { remote: {}, preview: true };
test('driver contract, browse and cancellation', async () => {
    const s = new AbortController().signal;
    expect(hello()).toMatchObject({ methods: manifest.driver.methods, capabilities: manifest.driver.capabilities });
    await probe(config, s);
    const conn = await open(config, s);
    try {
        const [table] = await conn.listTables!({}, s);
        expect(conn.capabilities().capabilities).toEqual(['catalog.list', 'schema.read', 'data.scan']);
        await expect(conn.insert({ table, id: 'preview', values: { id: 1 } })).rejects.toThrow('FORBIDDEN');
        await expect(conn.scan({ table, limit: 201 })).rejects.toThrow('INVALID_REQUEST');
        expect((await conn.describeTable!({ table }, s)).length).toBeGreaterThan(0);
        expect((await conn.scan!({ table, limit: 10, offset: 0 }, s)).rows).toHaveLength(10);
        await expect(async () => conn.invoke!({ method: 'nextPage', args: {} }, AbortSignal.abort())).rejects.toThrow();
    } finally {
        await conn.close();
    }
    await expect(conn.listTables({})).rejects.toThrow('SESSION_CLOSED');
});
import { query } from '../../driver/src/index';
test('reject arbitrary requests and embedded scripts', () => {
    for (const body of [{ path: '/_bulk' }, { pit: {} }, { size: 201 }, { query: { bool: { must: [{ script: {} }] } } }])
        expect(() => query(body)).toThrow();
    expect(query({ query: { match_all: {} } }).size).toBe(50);
});

test('bounded read only diagnostics, snapshot pagination and ranking', async () => {
    const s = new AbortController().signal;
    const conn = await open(config, s);
    const invoke = (method: string, args: Record<string, unknown> = {}) => conn.invoke!({ method, args }, s);
    const index = 'logs-production';
    try {
        for (const method of ['clusterHealth', 'clusterNodes', 'clusterShards']) expect(await invoke(method)).toBeTruthy();
        expect(await invoke('fieldCaps', { index })).toMatchObject({ fields: { '@timestamp': { date: { aggregatable: true } } } });
        const result = await invoke('search', { index, body: { size: 20, aggs: { services: { terms: { field: 'service' } } } } });
        expect(result).toMatchObject({ cursor: expect.any(String), aggregations: { services: { buckets: expect.any(Array) } } });
        const cursor = (result as { cursor: string }).cursor;
        expect(await invoke('nextPage', { cursor })).toMatchObject({
            rows: expect.arrayContaining([expect.objectContaining({ _id: '21' })]),
            aggregations: undefined,
        });
        await invoke('closeCursor', { cursor });
        await expect(invoke('nextPage', { cursor })).rejects.toThrow('CURSOR_EXPIRED');
        const variant = (fields: string[]) => ({
            query: { multi_match: { query: 'wireless headphones', fields } },
            highlight: { fields: { title: {} } },
        });
        const a = variant(['title^3', 'description']),
            b = variant(['title', 'description^3']);
        const pair = (await invoke('compareSearch', { index: 'products', a, b })) as {
            a: { rows: { _id: string; highlight?: unknown }[] };
            b: { rows: { _id: string }[] };
        };
        expect(pair.a.rows).toHaveLength(20);
        expect(pair.a.rows[0].highlight).toBeTruthy();
        expect(pair.b.rows.map((h) => h._id)).not.toEqual(pair.a.rows.map((h) => h._id));
        expect(await invoke('explainHit', { index: 'products', query: a.query, id: pair.a.rows[0]._id })).toMatchObject({ matched: true });
        expect(await invoke('analyzeText', { index: 'products', field: 'title', text: 'Travel speaker' })).toMatchObject({
            tokens: [{ token: 'travel' }, { token: 'speaker' }],
        });
        expect(await invoke('profileSearch', { index, body: { query: { match_all: {} } } })).toHaveProperty('profile.shards');
        for (const [method, args] of [
            ['fieldCaps', { index: '*' }],
            ['fieldCaps', { index: '' }],
            ['fieldCaps', { index: '_all' }],
            ['fieldCaps', { index: 'a,b' }],
            ['profileSearch', { index, body: { script_fields: {} } }],
            ['profileSearch', { index, body: { path: '/_bulk' } }],
            ['compareSearch', { index, a, b: { query: { script: {} } } }],
            ['compareSearch', { index, a, b: { size: 210 } }],
            ['analyzeText', { index, field: 'title', text: 'x'.repeat(2049) }],
            ['explainHit', { index, query: { match_all: {} }, id: '../../_settings' }],
            ['explainHit', { index, query: { script: {} }, id: '1' }],
            ['deleteDocument', { index }],
        ] as const)
            await expect(invoke(method, args)).rejects.toThrow();
    } finally {
        await conn.close();
    }
});
