import type { DriverInvocationContext } from '@getdory/app-protocol';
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

export async function documentOperation(method: string, args: Row, send: Send, signal: AbortSignal, context?: DriverInvocationContext) {
    signal.throwIfAborted();
    if (method !== 'getDocument') valid(context?.workWrite === true, 'FORBIDDEN');
    const extra =
        method === 'workWrite_insert'
            ? ['document']
            : method === 'workWrite_update'
              ? ['version', 'patch']
              : method === 'workWrite_delete'
                ? ['version']
                : [];
    valid(Object.keys(args).every((key) => ['index', 'id', ...extra].includes(key)));
    const { index, id } = args;
    valid(typeof index === 'string' && /^[a-z0-9][a-z0-9._-]{0,254}$/.test(index));
    valid(typeof id === 'string' && /^[A-Za-z0-9_~-][A-Za-z0-9._~-]{0,511}$/.test(id));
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
    const path = '/' + index + '/_doc/' + id;
    if (method === 'getDocument') {
        const result = await send('GET', path, signal);
        valid(result._index === index && result._id === id && result.found === true && record(result._source));
        const version = { seqNo: result._seq_no, primaryTerm: result._primary_term };
        concurrency(version);
        return { version, document: result._source };
    }
    let result: Row;
    if (method === 'workWrite_insert') {
        result = await send('PUT', '/' + index + '/_create/' + id, signal, fields(args.document));
        valid(result.result === 'created');
    } else if (method === 'workWrite_update') {
        result = await send('POST', '/' + index + '/_update/' + id + concurrency(args.version), signal, { doc: fields(args.patch) });
        valid(result.result === 'updated' || result.result === 'noop');
    } else {
        valid(method === 'workWrite_delete', 'FORBIDDEN');
        result = await send('DELETE', path + concurrency(args.version), signal);
        valid(result.result === 'deleted');
    }
    valid(result._index === index && result._id === id);
    return { affected: result.result === 'noop' ? 0 : 1 };
}
