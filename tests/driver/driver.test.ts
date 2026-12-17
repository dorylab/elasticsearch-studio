import { test, expect } from 'vitest';
import { hello, open, test as probe } from '../../driver/src/index';
import manifest from '../../dory.manifest.json';
const config = { remote: {}, preview: true };
test('driver contract, browse and cancellation', async () => {
    const s = new AbortController().signal;
    expect(hello().methods).toEqual(manifest.driver.methods);
    await probe(config, s);
    const conn = await open(config, s);
    try {
        const [table] = await conn.listTables!({}, s);
        expect((await conn.describeTable!({ table }, s)).length).toBeGreaterThan(0);
        expect((await conn.scan!({ table, limit: 10, offset: 0 }, s)).rows).toHaveLength(10);
        await expect(async () => conn.invoke!({ method: 'nextPage', args: {} }, AbortSignal.abort())).rejects.toThrow();
    } finally {
        await conn.close();
    }
});
import { query } from '../../driver/src/index';
test('reject arbitrary requests and embedded scripts', () => {
    for (const body of [{ path: '/_bulk' }, { pit: {} }, { size: 201 }, { query: { bool: { must: [{ script: {} }] } } }])
        expect(() => query(body)).toThrow();
    expect(query({ query: { match_all: {} } }).size).toBe(50);
});
