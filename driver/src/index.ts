import { randomUUID } from 'node:crypto';
import http from 'node:http';
import https from 'node:https';
import type { AppDriver, RemoteConfig, DriverConnection } from '@getdory/app-protocol';
import { features } from './features';
import { bounded, check, record, valid, timeout, resolveHost, failure, type Row } from './common';
export { hello } from './features';

const blocked = new Set([
    'script',
    'script_fields',
    'script_score',
    'scripted_metric',
    'runtime_mappings',
    'terms_lookup',
    'percolate',
    'pit',
    'search_after',
    'knn',
    'indexed_shape',
    'index',
    'lookup',
    'significant_terms',
    'significant_text',
]);
export function query(value: unknown): Row & { size: number; sort: unknown[] } {
    valid(
        record(value) &&
            Object.keys(value).every((k) =>
                [
                    'query',
                    'sort',
                    '_source',
                    'aggs',
                    'aggregations',
                    'size',
                    'track_total_hits',
                    'post_filter',
                    'highlight',
                    'min_score',
                ].includes(k),
            ),
    );
    check(value, blocked);
    const size = value.size ?? 50;
    valid(typeof size === 'number' && Number.isInteger(size) && size >= 0 && size <= 200);
    const sort = value.sort ?? ['_score'];
    return { ...value, size, sort: Array.isArray(sort) ? sort : [sort] };
}
function resource(index: unknown) {
    valid(
        typeof index === 'string' &&
            index.length <= 255 &&
            !/[\\\/,:*?#%\s]/.test(index) &&
            !index.startsWith('_') &&
            index !== '.' &&
            index !== '..',
    );
    return '/' + encodeURIComponent(index);
}
async function transport({ remote: o }: RemoteConfig) {
    const url = new URL(o.endpoint);
    valid(
        ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password && !url.search && !url.hash && url.pathname === '/',
        'INVALID_REQUEST',
    );
    const secure = url.protocol === 'https:';
    const host = url.hostname.replace(/^\[|\]$/g, '');
    const [{ address }] = await resolveHost(host, o);
    const authorization =
        o.auth === 'Basic'
            ? 'Basic ' + Buffer.from(o.username + ':' + o.password).toString('base64')
            : o.auth === 'API Key'
              ? 'ApiKey ' + o.apiKey
              : '';
    const ms = timeout(o);
    return async (method: string, path: string, signal: AbortSignal, data?: Row): Promise<Row> => {
        const body = data ? JSON.stringify(data) : undefined;
        const deadline = AbortSignal.timeout(ms);
        try {
            return await new Promise<Row>((resolve, reject) => {
                const req = (secure ? https : http).request(
                    {
                        hostname: address,
                        port: url.port || (secure ? 443 : 80),
                        headers: {
                            Host: url.host,
                            ...(authorization ? { Authorization: authorization } : {}),
                            ...(body ? { 'Content-Type': 'application/json' } : {}),
                        },
                        ...(secure ? { servername: host, ca: o.ca || undefined } : {}),
                        path,
                        method,
                        agent: false,
                        signal: AbortSignal.any([signal, deadline]),
                    },
                    (res) => {
                        const parts: Buffer[] = [];
                        let bytes = 0;
                        res.on('data', (part: Buffer) => {
                            bytes += part.length;
                            if (bytes > 12 * 1024 * 1024) res.destroy(Error('MESSAGE_TOO_LARGE'));
                            else parts.push(part);
                        });
                        res.on('error', reject);
                        res.on('end', () => {
                            const status = res.statusCode ?? 500;
                            if (status >= 300)
                                return reject(
                                    Error(
                                        status === 401
                                            ? 'AUTH_FAILED'
                                            : status === 403
                                              ? 'FORBIDDEN'
                                              : status === 404
                                                ? 'CURSOR_EXPIRED'
                                                : status === 408 || status === 504
                                                  ? 'QUERY_TIMEOUT'
                                                  : 'INVALID_QUERY',
                                    ),
                                );
                            try {
                                const out: unknown = JSON.parse(Buffer.concat(parts).toString());
                                valid(record(out));
                                resolve(out);
                            } catch {
                                reject(Error('INVALID_QUERY'));
                            }
                        });
                    },
                );
                req.on('error', reject);
                req.end(body);
            });
        } catch (e) {
            if (deadline.aborted) throw Error('QUERY_TIMEOUT');
            if (signal.aborted) throw Error('CANCELLED');
            return failure(e);
        }
    };
}
export const test: AppDriver<RemoteConfig>['test'] = async (config, signal) => {
    if (config.preview) return;
    const send = await transport(config);
    await send('POST', config.remote.index ? resource(config.remote.index) + '/_search' : '/_search', signal, {
        size: 0,
        track_total_hits: false,
        query: { match_none: {} },
    });
};
type State = { id: string; body: ReturnType<typeof query>; after?: unknown[]; timer?: NodeJS.Timeout; busy?: boolean };
export const open: AppDriver<RemoteConfig>['open'] = async (config, signal): Promise<DriverConnection> => {
    signal.throwIfAborted();
    const send = config.preview ? sample : await transport(config);
    const cursors = new Map<string, State>();
    async function release(key: string) {
        const c = cursors.get(key);
        if (!c) return;
        clearTimeout(c.timer);
        cursors.delete(key);
        await send('DELETE', '/_pit', AbortSignal.timeout(1500), { id: c.id }).catch(() => {});
    }
    async function list(s: AbortSignal) {
        const result = await send('GET', '/_resolve/index/*?expand_wildcards=open', s);
        const resources: { name: string; kind: string }[] = [];
        for (const kind of ['indices', 'aliases', 'data_streams']) {
            const items = result[kind];
            if (Array.isArray(items))
                for (const item of items) if (record(item) && typeof item.name === 'string') resources.push({ name: item.name, kind });
        }
        return { resources, preferred: config.remote.index };
    }
    async function page(key: string, s: AbortSignal) {
        const c = cursors.get(key);
        valid(c && !c.busy, 'CURSOR_EXPIRED');
        c.busy = true;
        clearTimeout(c.timer);
        try {
            const { size, ...body } = c.body;
            const out = await send('POST', '/_search', s, {
                ...body,
                size: size ? size + 1 : 0,
                pit: { id: c.id, keep_alive: '90s' },
                ...(c.after ? { search_after: c.after } : {}),
            });
            if (typeof out.pit_id === 'string') c.id = out.pit_id;
            valid(record(out.hits) && Array.isArray(out.hits.hits));
            const hits: Row[] = out.hits.hits;
            const rows: Row[] = [];
            let bytes = 0;
            for (const hit of hits.slice(0, size)) {
                const length = Buffer.byteLength(JSON.stringify(hit));
                if (bytes + length > 3_500_000) {
                    valid(rows.length, 'MESSAGE_TOO_LARGE');
                    break;
                }
                bytes += length;
                rows.push(hit);
            }
            const last = rows.at(-1);
            const more = !!last && hits.length > rows.length;
            if (more) {
                valid(Array.isArray(last.sort));
                c.after = last.sort;
                delete c.body.aggs;
                delete c.body.aggregations;
                c.timer = setTimeout(() => void release(key), 80000);
                c.timer.unref();
            } else await release(key);
            return bounded({
                rows,
                cursor: more ? key : undefined,
                total: out.hits.total,
                took: out.took,
                shards: out._shards,
                timedOut: out.timed_out,
                aggregations: out.aggregations,
            });
        } catch (e) {
            await release(key);
            throw e;
        } finally {
            c.busy = false;
        }
    }
    async function search(index: unknown, input: unknown, s: AbortSignal) {
        const body = query(input);
        valid(cursors.size < 8);
        const pit = await send('POST', resource(index) + '/_pit?keep_alive=90s', s);
        valid(typeof pit.id === 'string');
        const key = randomUUID();
        cursors.set(key, { id: pit.id, body });
        return page(key, s);
    }
    const mapping = (name: unknown, s: AbortSignal) => send('GET', resource(name) + '/_mapping', s);
    return {
        capabilities: () => features,
        async listTables(_, s) {
            return (await list(s)).resources.map((r) => r.name);
        },
        async describeTable({ table }, s) {
            const data = await mapping(table, s);
            const cols = new Map<string, string>();
            function walk(props: unknown, prefix = '') {
                if (record(props))
                    for (const [k, v] of Object.entries(props))
                        if (record(v)) {
                            cols.set(prefix + k, String(v.type ?? 'object'));
                            walk(v.properties, prefix + k + '.');
                            walk(v.fields, prefix + k + '.');
                        }
            }
            for (const v of Object.values(data)) if (record(v) && record(v.mappings)) walk(v.mappings.properties);
            return Array.from(cols, ([name, type]) => ({ name, type }));
        },
        async scan({ table, columns, offset, limit }, s) {
            valid(offset + limit + 1 <= 10000);
            const out = await send('POST', resource(table) + '/_search', s, { from: offset, size: limit + 1, _source: columns });
            valid(record(out.hits) && Array.isArray(out.hits.hits));
            const rows: Row[] = out.hits.hits.slice(0, limit).map((hit) => hit._source ?? {});
            return bounded({ rows, nextOffset: offset + rows.length, hasMore: out.hits.hits.length > limit });
        },
        async invoke({ method, args }, s) {
            s.throwIfAborted();
            switch (method) {
                case 'listResources':
                    return list(s);
                case 'getMapping':
                    return bounded(await mapping(args.index, s));
                case 'getSettings':
                    return bounded(await send('GET', resource(args.index) + '/_settings', s));
                case 'search':
                    return search(args.index, args.body, s);
                case 'nextPage':
                    return page(String(args.cursor), s);
                case 'closeCursor':
                    return release(String(args.cursor));
                default:
                    throw Error('FORBIDDEN');
            }
        },
        async close() {
            await Promise.all([...cursors.keys()].map(release));
        },
    };
};

async function sample(method: string, path: string, s: AbortSignal, body?: Row): Promise<Row> {
    s.throwIfAborted();
    const names = ['logs-production', 'products', 'events'];
    if (path.startsWith('/_resolve'))
        return { indices: names.map((name) => ({ name })), aliases: [{ name: 'logs-current' }], data_streams: [{ name: 'metrics' }] };
    if (path.includes('_pit')) return { id: 'sample' };
    if (path.endsWith('_mapping'))
        return {
            sample: { mappings: { properties: { service: { type: 'keyword' }, latency: { type: 'long' }, status: { type: 'integer' } } } },
        };
    if (path.endsWith('_settings')) return { sample: { settings: { index: { number_of_shards: 1 } } } };
    const start = Array.isArray(body?.search_after) ? Number(body.search_after[0]) + 1 : Number(body?.from ?? 0);
    const hits = Array.from({ length: 125 }, (_, i) => ({
        _id: String(i + 1),
        _index: 'logs-production',
        _source: { service: ['billing', 'api', 'search'][i % 3], latency: (i * 17) % 300, status: i % 7 ? 200 : 503 },
        sort: [i],
    }));
    return {
        took: 3,
        hits: { total: { value: hits.length, relation: 'eq' }, hits: hits.slice(start, start + Number(body?.size ?? 50)) },
        ...(body?.aggs ? { aggregations: { services: { buckets: [{ key: 'api', doc_count: 42 }] } } } : {}),
    };
}
