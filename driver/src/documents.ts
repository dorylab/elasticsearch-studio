import type { DriverQueryPage, QueryParams } from '@getdory/app-protocol';
import { check, record, valid, type Row } from './common';

type Send = (method: string, path: string, signal: AbortSignal, body?: Row) => Promise<Row>;

function fields(value: unknown) {
    valid(record(value) && Object.keys(value).length > 0 && !Object.hasOwn(value, '_id'));
    check(value, new Set());
    valid(Buffer.byteLength(JSON.stringify(value)) <= 65536, 'MESSAGE_TOO_LARGE');
    return value;
}

function concurrency(version: unknown) {
    valid(record(version) && Object.keys(version).length === 2);
    const { seqNo, primaryTerm } = version;
    valid(typeof seqNo === 'number' && Number.isSafeInteger(seqNo) && seqNo >= 0);
    valid(typeof primaryTerm === 'number' && Number.isSafeInteger(primaryTerm) && primaryTerm > 0);
    return '?if_seq_no=' + seqNo + '&if_primary_term=' + primaryTerm;
}

async function concrete(index: unknown, send: Send, signal: AbortSignal): Promise<string> {
    signal.throwIfAborted();
    valid(typeof index === 'string' && /^[a-z0-9][a-z0-9._-]{0,254}$/.test(index));
    // Resolve a single concrete, open index. Never route writes through an alias, wildcard or data stream.
    const resolved = await send('GET', '/_resolve/index/' + index, signal);
    valid(Array.isArray(resolved.indices) && resolved.indices.length === 1, 'FORBIDDEN');
    const [target] = resolved.indices;
    valid(
        record(target) &&
            target.name === index &&
            Array.isArray(target.attributes) &&
            target.attributes.includes('open') &&
            !target.data_stream,
        'FORBIDDEN',
    );
    signal.throwIfAborted();
    return index;
}

function documentId(id: unknown) {
    valid(typeof id === 'string' && /^[A-Za-z0-9_~-][A-Za-z0-9._~-]{0,511}$/.test(id));
    return id;
}

export async function queryDocuments(args: QueryParams, send: Send, signal: AbortSignal): Promise<DriverQueryPage> {
    valid(args.version === undefined);
    const index = await concrete(args.table, send, signal);
    function row(doc: unknown) {
        valid(record(doc) && doc._index === index && typeof doc._id === 'string' && record(doc._source));
        const version = { seqNo: doc._seq_no, primaryTerm: doc._primary_term };
        concurrency(version);
        return { id: doc._id, values: doc._source, version: { seqNo: Number(version.seqNo), primaryTerm: Number(version.primaryTerm) } };
    }
    if (args.id !== undefined) {
        const id = documentId(args.id);
        const result = await send('POST', '/' + index + '/_mget', signal, { ids: [id] });
        valid(Array.isArray(result.docs) && result.docs.length === 1);
        const [doc] = result.docs;
        valid(record(doc) && doc._id === id && doc._index === index && !doc.error && typeof doc.found === 'boolean');
        return { rows: doc.found ? [row(doc)] : [], hasMore: false };
    }
    const filter = Object.entries(args.filter ?? {}).map(([name, value]) => {
        valid(!['__proto__', 'constructor', 'prototype'].includes(name));
        return value === null ? { bool: { must_not: [{ exists: { field: name } }] } } : { term: { [name]: value } };
    });
    const result = await send('POST', '/' + index + '/_search', signal, {
        size: args.limit + 1,
        seq_no_primary_term: true,
        query: { bool: { filter } },
    });
    valid(
        result.timed_out === false &&
            record(result._shards) &&
            result._shards.failed === 0 &&
            record(result.hits) &&
            Array.isArray(result.hits.hits),
    );
    const hits: unknown[] = result.hits.hits;
    return { rows: hits.slice(0, args.limit).map(row), hasMore: hits.length > args.limit };
}

export async function documentOperation(method: string, args: Row, send: Send, signal: AbortSignal) {
    signal.throwIfAborted();
    const extra = method === 'insert' ? ['values'] : method === 'update' ? ['version', 'values'] : ['version'];
    valid(Object.keys(args).every((key) => ['table', 'id', ...extra].includes(key)));
    const id = documentId(args.id);
    const index = await concrete(args.table, send, signal);
    const path = '/' + index + '/_doc/' + id;
    let result: Row;
    if (method === 'insert') {
        result = await send('PUT', '/' + index + '/_create/' + id, signal, fields(args.values));
        valid(result.result === 'created');
    } else if (method === 'update') {
        result = await send('POST', '/' + index + '/_update/' + id + concurrency(args.version), signal, { doc: fields(args.values) });
        valid(result.result === 'updated' || result.result === 'noop');
    } else {
        valid(method === 'delete', 'FORBIDDEN');
        result = await send('DELETE', path + concurrency(args.version), signal);
        valid(result.result === 'deleted');
    }
    valid(result._index === index && result._id === id);
    return { affected: result.result === 'noop' ? 0 : 1 };
}
