import { declaredMetadata, mappingFields, parseResponse, requireCompleteSearch, workSearch } from './analysis';
import { queryDocuments, documentOperation } from './documents';
import { sample } from './sample';
import { randomUUID } from 'node:crypto';
import http from 'node:http';
import https from 'node:https';
import type { AppDriver, RemoteConfig } from '@getdory/app-protocol';
import { features } from './features';
import { bounded, check, record, valid, timeout, resolveHost, failure, type Row } from './common';
import { defineDriver, type DriverOperations } from '@getdory/app-protocol/driver';

const blocked = new Set([
    'script',
    'wrapper',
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
            index.length > 0 &&
            index.length <= 255 &&
            !/[\\\/,:*?#%\s]/.test(index) &&
            !index.startsWith('_') &&
            !index.startsWith('-') &&
            !index.startsWith('+') &&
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
                                              : status === 404 && path === '/_search' && !!data?.pit
                                                ? 'CURSOR_EXPIRED'
                                                : status === 408 || status === 504
                                                  ? 'QUERY_TIMEOUT'
                                                  : 'INVALID_QUERY',
                                    ),
                                );
                            try {
                                const out = parseResponse(Buffer.concat(parts).toString());
                                if (Array.isArray(out) && path.startsWith('/_cat/')) return resolve({ rows: out });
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
const probe: AppDriver<RemoteConfig>['test'] = async (config, signal) => {
    if (config.preview) return;
    const send = await transport(config);
    await send('POST', config.remote.index ? resource(config.remote.index) + '/_search' : '/_search', signal, {
        size: 0,
        track_total_hits: false,
        query: { match_none: {} },
    });
};
type State = { id: string; body: ReturnType<typeof query>; after?: unknown[]; timer?: NodeJS.Timeout; busy?: boolean };
async function openSession(config: RemoteConfig, signal: AbortSignal): Promise<DriverOperations> {
    signal.throwIfAborted();
    const send = config.preview ? sample() : await transport(config);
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
    // Both variants must see one immutable snapshot. ES can replace pit_id after each search.
    async function compare(index: unknown, a: unknown, b: unknown, s: AbortSignal) {
        const variants = [query(a), query(b)];
        valid(variants.every((v) => !v.aggs && !v.aggregations));
        const pit = await send('POST', resource(index) + '/_pit?keep_alive=90s', s);
        valid(typeof pit.id === 'string');
        let id = pit.id;
        try {
            const results = [];
            for (const body of variants) {
                s.throwIfAborted();
                const result = await send('POST', '/_search', s, { ...body, size: 20, sort: ['_score'], pit: { id, keep_alive: '90s' } });
                if (typeof result.pit_id === 'string') id = result.pit_id;
                valid(record(result.hits) && Array.isArray(result.hits.hits));
                results.push({
                    rows: result.hits.hits,
                    total: result.hits.total,
                    took: result.took,
                    shards: result._shards,
                    timedOut: result.timed_out,
                });
            }
            return bounded({ a: results[0], b: results[1] });
        } finally {
            await send('DELETE', '/_pit', AbortSignal.timeout(1500), { id }).catch(() => {});
        }
    }
    const mapping = (name: unknown, s: AbortSignal) => send('GET', resource(name) + '/_mapping', s);
    return {
        capabilities: () => (config.preview ? { ...features, capabilities: ['catalog.list', 'schema.read', 'data.scan'] } : features),
        query(args, signal) {
            valid(!config.preview, 'FORBIDDEN');
            return queryDocuments(args, send, signal);
        },
        insert(args, signal) {
            valid(!config.preview, 'FORBIDDEN');
            return documentOperation('insert', args, send, signal);
        },
        update(args, signal) {
            valid(!config.preview, 'FORBIDDEN');
            return documentOperation('update', args, send, signal);
        },
        delete(args, signal) {
            valid(!config.preview, 'FORBIDDEN');
            return documentOperation('delete', args, send, signal);
        },
        async listTables(_, s) {
            return (await list(s)).resources.map((r) => r.name);
        },
        async describeTable({ table }, s) {
            return mappingFields(await mapping(table, s), table).columns;
        },
        async scan({ table, columns, offset, limit }, s) {
            valid(offset + limit + 1 <= 10000);
            const out = await send('POST', resource(table) + '/_search', s, { from: offset, size: limit + 1, _source: columns });
            const { hits, total } = requireCompleteSearch(out);
            const rows = hits.slice(0, limit).map((hit) => {
                valid(record(hit) && record(hit._source));
                return hit._source;
            });
            const nextOffset = offset + rows.length;
            const hasMore =
                hits.length > limit ||
                (record(total) && (total.relation !== 'eq' || (typeof total.value === 'number' && total.value > nextOffset)));
            return bounded({ rows, nextOffset, hasMore });
        },
        async invoke({ method, args }, s) {
            s.throwIfAborted();
            switch (method) {
                case 'describeMetadata':
                    valid(typeof args.table === 'string');
                    return declaredMetadata(await mapping(args.table, s), args.table);
                case 'searchTable':
                case 'aggregateTable':
                    return workSearch(args, method, query(args.body), (request) =>
                        send('POST', resource(args.index) + '/_search', s, request),
                    );
                case 'listResources':
                    return list(s);
                case 'getMapping':
                    return bounded(await mapping(args.index, s));
                case 'getSettings':
                    return bounded(await send('GET', resource(args.index) + '/_settings', s));
                case 'clusterHealth':
                    return bounded(await send('GET', '/_cluster/health', s));
                case 'clusterNodes':
                    return bounded(
                        await send(
                            'GET',
                            '/_cat/nodes?format=json&bytes=b&h=name,node.role,master,heap.percent,cpu,disk.used,disk.avail',
                            s,
                        ),
                    );
                case 'clusterShards':
                    return bounded(await send('GET', '/_cat/shards?format=json&bytes=b&h=index,shard,prirep,state,docs,store,node', s));
                case 'fieldCaps':
                    return bounded(await send('GET', resource(args.index) + '/_field_caps?fields=*', s));
                case 'compareSearch':
                    return compare(args.index, args.a, args.b, s);
                case 'explainHit': {
                    const { id } = args;
                    valid(typeof id === 'string' && id.length > 0 && id.length <= 512 && id !== '.' && id !== '..' && !/[\\/]/.test(id));
                    valid(record(args.query));
                    const body = query({ query: args.query });
                    return bounded(
                        await send('POST', resource(args.index) + '/_explain/' + encodeURIComponent(id), s, { query: body.query }),
                    );
                }
                case 'analyzeText': {
                    const { field, text } = args;
                    valid(
                        typeof field === 'string' &&
                            field.length > 0 &&
                            field.length <= 1024 &&
                            typeof text === 'string' &&
                            text.length > 0 &&
                            text.length <= 2048,
                    );
                    return bounded(await send('POST', resource(args.index) + '/_analyze', s, { field, text }));
                }
                case 'profileSearch': {
                    const body = query(args.body);
                    const result = await send('POST', resource(args.index) + '/_search', s, { ...body, profile: true });
                    return bounded({ profile: result.profile, took: result.took, timedOut: result.timed_out, shards: result._shards });
                }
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
}

export const { hello, test, open } = defineDriver<RemoteConfig>({ features, open: openSession, test: probe });
