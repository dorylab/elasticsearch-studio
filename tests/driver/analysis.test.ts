import { expect, test } from 'vitest';
import { tableResultSchema } from '@getdory/app-protocol';
import { open } from '../../driver/src/index';
import { declaredMetadata, parseResponse, requireCompleteSearch, workSearch } from '../../driver/src/analysis';
import manifest from '../../dory.manifest.json';
const signal = new AbortController().signal;

async function invoke(method: string, args: Record<string, unknown>) {
    const connection = await open({ remote: {}, preview: true }, signal);
    try {
        return await connection.invoke({ method, args }, signal);
    } finally {
        await connection.close();
    }
}

test('Work methods return typed hits and mapping metadata without taking over search in Studio', async () => {
    const methods = manifest.driver.reads.map((r) => r.method);
    expect(methods).toEqual(expect.arrayContaining(['searchTable', 'aggregateTable', 'describeMetadata']));
    expect(methods).not.toContain('search');
    expect(await invoke('describeMetadata', { table: 'products' })).toMatchObject({ version: 1, origin: 'declared', coverage: 'complete' });
    const mapped = { mappings: { properties: { a: { type: 'long' } } } };
    expect(declaredMetadata({ a: mapped, b: mapped }, 'items').coverage).toEqual('partial');
    const args = { index: 'products', body: { query: { match_all: {} } } };
    const first = tableResultSchema.parse(await invoke('searchTable', args));
    expect(first.page).toMatchObject({ total: 300, offset: 0 });
    expect(first.rows).toHaveLength(50);
    expect(first.rows[0]).toMatchObject({ _index: 'products', rank: 1, _score: expect.any(Number), price: expect.any(Number) });
    const doryPage = { version: first.version, cursor: first.page!.nextCursor };
    const second = tableResultSchema.parse(await invoke('searchTable', { ...args, doryPage }));
    expect(second.rows[0]).toMatchObject({ rank: 51 });
    await expect(invoke('searchTable', { ...args, body: { ...args.body, track_total_hits: true }, doryPage })).rejects.toThrow();
    expect(await invoke('searchTable', { ...args, topK: 5 })).toMatchObject({ scope: 'topK', topK: 5, approximate: false });
    expect(await invoke('searchTable', { ...args, body: { size: 2 } })).toMatchObject({ scope: 'partial', replayable: false });
    for (const body of [{ query: { script: {} } }, { pit: {} }, { aggs: {} }])
        await expect(invoke('searchTable', { index: 'products', body })).rejects.toThrow();
});

test('scalar metrics, buckets and partial counts are distinct, rankings do not imply totals', async () => {
    const index = 'logs-production';
    const terms = (size: number) =>
        invoke('aggregateTable', {
            index,
            body: { size: 0, aggs: { by_service: { terms: { field: 'service', size }, aggs: { total: { sum: { field: 'latency' } } } } } },
        });
    const groups = tableResultSchema.parse(await terms(10));
    expect(groups).toMatchObject({ scope: 'complete', replayable: true });
    expect(groups.rows).toHaveLength(5);
    expect(groups.rows[0]).toMatchObject({ key: expect.any(String), doc_count: expect.any(Number), total: expect.any(Number) });
    expect(groups.rows.reduce((total, row) => total + Number(row.doc_count), 0)).toBe(300);
    expect(await terms(1)).toMatchObject({ scope: 'partial', replayable: false });
    const metrics = (aggs: Record<string, unknown>) => invoke('aggregateTable', { index, body: { size: 0, aggs } });
    expect(await metrics({ events: { value_count: { field: 'service' } } })).toMatchObject({ scope: 'complete', rows: [{ events: 300 }] });
    expect(await metrics({ unique: { cardinality: { field: 'service' } } })).toMatchObject({ scope: 'partial', replayable: false });
    await expect(metrics({ dangerous: { scripted_metric: {} } })).rejects.toThrow();
});

test('timed out and failed shards cannot produce snapshots, long integers remain exact', async () => {
    const response = { timed_out: false, _shards: { failed: 0 }, hits: { hits: [], total: { relation: 'eq', value: 0 } } };
    for (const bad of [{ timed_out: true }, { _shards: { failed: 1 } }, { terminated_early: true }]) {
        expect(() => requireCompleteSearch({ ...response, ...bad })).toThrow();
        await expect(workSearch({ index: 'logs', body: {} }, 'searchTable', {}, async () => ({ ...response, ...bad }))).rejects.toThrow();
    }
    expect(parseResponse('{"id":9223372036854775807,"n":5}')).toEqual({ id: '9223372036854775807', n: 5 });
    const empty = await workSearch({ index: 'logs', body: {} }, 'searchTable', {}, async () => response);
    expect(empty.rows).toHaveLength(0);
    expect(empty.columns.map((c) => c.name)).toContain('_id');
});
