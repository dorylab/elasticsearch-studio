import { tableContinuationSchema, tableMetadata, tableResult, tableResultPage } from '@getdory/app-protocol/driver';
import { record, valid, type Row } from './common';

// JSON.parse normally rounds long integer fields before the driver can
// inspect their values. Node 24 provides the original token to the reviver.
export function parseResponse(text: string): unknown {
    return JSON.parse(text, (_key: string, value: unknown, context?: { source?: string }) => {
        if (typeof value === 'number' && (!Number.isFinite(value) || (Number.isInteger(value) && !Number.isSafeInteger(value)))) {
            valid(context?.source);
            return context.source;
        }
        return value;
    });
}

export function requireCompleteSearch(out: Row) {
    valid(out.timed_out === false && out.terminated_early !== true && record(out._shards) && out._shards.failed === 0);
    valid(record(out.hits) && Array.isArray(out.hits.hits));
    return { hits: out.hits.hits as unknown[], total: out.hits.total };
}

export function mappingFields(data: Row, table: string) {
    const cols = new Map<string, string>();
    // An alias or data stream can silently drop a backing index or contain
    // conflicting field types. It cannot prove removal of a field.
    let complete = Object.keys(data).length === 1 && Object.hasOwn(data, table);
    function walk(props: unknown, prefix = '') {
        if (props === undefined) return;
        valid(record(props));
        for (const [key, field] of Object.entries(props)) {
            valid(record(field));
            const name = prefix + key;
            const type = String(field.type ?? 'object');
            if (cols.has(name) && cols.get(name) !== type) {
                complete = false;
                cols.set(name, 'mixed');
            } else cols.set(name, type);
            walk(field.properties, name + '.');
            walk(field.fields, name + '.');
        }
    }
    for (const item of Object.values(data)) {
        valid(record(item) && record(item.mappings));
        walk(item.mappings.properties);
        walk(item.mappings.runtime);
    }
    return { columns: Array.from(cols, ([name, type]) => ({ name, type })), complete };
}
export function declaredMetadata(data: Row, table: string) {
    const { columns, complete } = mappingFields(data, table);
    return tableMetadata({
        columns: columns.slice(0, 512),
        coverage: complete && columns.length <= 512 ? 'complete' : 'partial',
        origin: 'declared',
    });
}

function hitRows(hits: unknown[]) {
    const names = new Set<string>();
    const identities = new Set<string>();
    for (const hit of hits) {
        valid(record(hit) && typeof hit._id === 'string' && typeof hit._index === 'string');
        const identity = JSON.stringify([hit._index, hit._id]);
        valid(!identities.has(identity));
        identities.add(identity);
        if (record(hit._source)) for (const key of Object.keys(hit._source)) names.add(key);
    }
    function free(name: string) {
        while (names.has(name)) name = '_' + name;
        return name;
    }
    const id = free('_id'),
        index = free('_index'),
        score = free('_score'),
        rank = free('rank');
    return hits.map((item, i) => {
        valid(record(item));
        return {
            [index]: item._index,
            [id]: item._id,
            [rank]: i + 1,
            [score]: item._score ?? null,
            ...(record(item._source) ? item._source : {}),
        };
    });
}

const bucketOps = ['terms', 'date_histogram', 'histogram', 'range', 'date_range'];
const metricOps = ['min', 'max', 'sum', 'avg', 'value_count', 'cardinality', 'stats', 'filter', 'missing'];

function aggregateRows(definitions: unknown, aggregations: unknown) {
    valid(record(definitions) && record(aggregations) && Object.keys(definitions).length);
    const metrics: [string, string][] = [];
    let bucket: { op: string; name: string } | undefined;
    let partial = false;
    const hints = new Map<string, string>();
    function field(key: string, type: string) {
        valid(!hints.has(key) && !['__proto__', 'prototype', 'constructor'].includes(key));
        hints.set(key, type);
    }
    function visit(specs: Row, root: boolean) {
        for (const [name, spec] of Object.entries(specs)) {
            valid(record(spec));
            const ops = Object.keys(spec).filter((k) => k !== 'aggs' && k !== 'aggregations' && k !== 'meta');
            valid(ops.length === 1);
            const op = ops[0],
                children = spec.aggs ?? spec.aggregations;
            if (bucketOps.includes(op)) {
                valid(root && Object.keys(specs).length === 1);
                bucket = { op, name };
                field('key', 'unknown');
                field('doc_count', 'number');
                valid(!record(children) || !Object.hasOwn(children, 'key_as_string'));
                if (children !== undefined) {
                    valid(record(children));
                    visit(children, false);
                }
            } else {
                valid(metricOps.includes(op) && children === undefined);
                if (op === 'cardinality') partial = true;
                if (op === 'stats') for (const k of ['count', 'min', 'max', 'avg', 'sum']) field(name + '.' + k, 'number');
                else field(name, 'number');
                metrics.push([name, op]);
            }
        }
    }
    visit(definitions, true);
    function values(item: Row) {
        const row: Row = {};
        for (const [name, op] of metrics) {
            const result = item[name];
            valid(record(result));
            const numeric = (v: unknown) => {
                valid(v === null || typeof v === 'number' || (typeof v === 'string' && /^-?\d+$/.test(v)));
                return v;
            };
            if (op === 'stats') for (const k of ['count', 'min', 'max', 'avg', 'sum']) row[name + '.' + k] = numeric(result[k]);
            else row[name] = numeric(op === 'filter' || op === 'missing' ? result.doc_count : result.value);
        }
        return row;
    }
    if (!bucket) return { rows: [values(aggregations)], hints, partial };
    const group = aggregations[bucket.name];
    valid(record(group) && Array.isArray(group.buckets));
    if (bucket.op === 'terms' && (group.sum_other_doc_count !== 0 || group.doc_count_error_upper_bound !== 0)) partial = true;
    const rows: Row[] = group.buckets.map((b: unknown) => {
        valid(record(b) && b.key != null && Number.isSafeInteger(b.doc_count));
        if (b.doc_count_error_upper_bound !== undefined && b.doc_count_error_upper_bound !== 0) partial = true;
        return {
            key: b.key,
            doc_count: b.doc_count,
            ...(typeof b.key_as_string === 'string' && { key_as_string: b.key_as_string }),
            ...values(b),
        };
    });
    return { rows, hints, partial };
}

export async function workSearch(args: Row, method: string, body: Row, read: (request: Row) => Promise<Row>) {
    const { doryPage, ...params } = args;
    valid(Object.keys(params).every((k) => ['index', 'body', 'topK'].includes(k)));
    valid(record(params.body));
    const continuation = tableContinuationSchema.optional().parse(doryPage);
    const { topK } = params;
    const aggs = body.aggs ?? body.aggregations;
    const aggregate = method === 'aggregateTable';
    valid(aggregate ? aggs !== undefined && topK === undefined && !body.post_filter : aggs === undefined);
    if (topK !== undefined) valid(typeof topK === 'number' && Number.isInteger(topK) && topK >= 1 && topK <= 200 && !continuation);
    const explicit = params.body.size;
    if (explicit !== undefined)
        valid(aggregate ? explicit === 0 : typeof explicit === 'number' && explicit > 0 && (topK === undefined || topK === explicit));
    const size = aggregate ? 0 : Number(topK ?? explicit ?? 5000);
    const out = await read({ ...body, size, track_total_hits: true });
    const hits = requireCompleteSearch(out);

    const total = hits.total;
    const exact = record(total) && total.relation === 'eq' && Number.isSafeInteger(total.value);
    const { rows, hints, partial } = aggregate
        ? aggregateRows(aggs, out.aggregations)
        : {
              rows: hitRows(hits.hits),
              hints: new Map<string, string>([
                  ['_index', 'string'],
                  ['_id', 'string'],
                  ['rank', 'number'],
                  ['_score', 'number'],
              ]),
              partial: topK !== undefined ? hits.hits.length !== topK : !exact || total.value !== hits.hits.length,
          };
    const types = rows.length ? new Map<string, string>() : hints;
    for (const row of rows)
        for (const [key, value] of Object.entries(row)) {
            const type = value == null ? 'unknown' : typeof value === 'object' ? 'json' : typeof value;
            const before = types.get(key);
            if (!before || before === 'unknown') types.set(key, type);
            else if (type !== 'unknown' && before !== type) types.set(key, 'json');
        }
    valid(types.size <= 512, 'MESSAGE_TOO_LARGE');
    const columns = Array.from(types, ([name, type]) => ({ name, type: type === 'unknown' ? (hints.get(name) ?? type) : type }));
    const expanded: Row[] = [];
    let bytes = 0;
    for (const row of rows) {
        const data = Object.fromEntries(columns.map(({ name }) => [name, Object.hasOwn(row, name) ? row[name] : null]));
        bytes += Buffer.byteLength(JSON.stringify(data));
        if (bytes > 2 * 1024 * 1024) {
            valid(expanded.length, 'MESSAGE_TOO_LARGE');
            break;
        }
        expanded.push(data);
    }
    const result = await tableResultPage({
        columns,
        rows: expanded,
        identity: { method, ...params },
        partial: partial || expanded.length !== rows.length,
        replayable: true,
        doryPage: continuation,
        pageSize: topK,
    });
    if (topK === undefined) return result;
    if (result.scope === 'complete') return tableResult({ ...result, scope: 'topK', topK, approximate: false });
    return tableResult({ columns: result.columns, rows: result.rows, scope: 'partial' });
}
