import { test, expect, vi } from 'vitest';
import { authorizeCall } from '@getdory/app-protocol';
import { features } from '../../driver/src/features';
import { documentOperation, queryDocuments } from '../../driver/src/documents';

const signal = new AbortController().signal;
const args = { table: 'orders', id: 'item-1' };
const version = { seqNo: 7, primaryTerm: 1 };
const current = { _index: args.table, _id: args.id };
const resolved = { indices: [{ name: args.table, attributes: ['open'] }] };
type Send = Parameters<typeof documentOperation>[2];

test('mutations cannot be invoked as ordinary reads or approved through payload fields', async () => {
    const method = 'insert';
    const params = { ...args, values: { status: 'new' } };
    expect(() => authorizeCall(features, { method, params })).toThrow('FORBIDDEN');
    expect(() => authorizeCall(features, { method: 'invoke', params: { method, args: params } })).toThrow('FORBIDDEN');
    expect(() => authorizeCall(features, { method, params: { ...params, workWrite: true } })).toThrow();
    expect(authorizeCall(features, { method, params }, false, true)).toEqual({ method, params });
    const send = vi.fn<Send>();
    await expect(documentOperation(method, params, send, AbortSignal.abort())).rejects.toThrow();
    expect(send).not.toHaveBeenCalled();
});

test('creates are insert-only and mutations use sequence and primary term from queries', async () => {
    const send = vi.fn<Send>();
    const run = (method: string, data = {}) => documentOperation(method, { ...args, ...data }, send, signal);
    const document = { status: 'new' };
    const patch = { status: 'paid' };
    send.mockResolvedValueOnce(resolved).mockResolvedValueOnce({ ...current, result: 'created' });
    expect(await run('insert', { values: document })).toEqual({ affected: 1 });
    expect(send).toHaveBeenLastCalledWith('PUT', '/orders/_create/item-1', signal, document);
    send.mockResolvedValueOnce(resolved).mockResolvedValueOnce({
        docs: [{ ...current, found: true, _source: document, _seq_no: 7, _primary_term: 1 }],
    });
    expect(await queryDocuments({ ...args, limit: 1 }, send, signal)).toEqual({
        rows: [{ id: args.id, values: document, version }],
        hasMore: false,
    });
    send.mockResolvedValueOnce(resolved).mockResolvedValueOnce({ ...current, result: 'updated' });
    expect(await run('update', { version, values: patch })).toEqual({ affected: 1 });
    expect(send).toHaveBeenLastCalledWith('POST', '/orders/_update/item-1?if_seq_no=7&if_primary_term=1', signal, { doc: patch });
    send.mockResolvedValueOnce(resolved).mockResolvedValueOnce({ ...current, result: 'deleted' });
    expect(await run('delete', { version })).toEqual({ affected: 1 });
    expect(send).toHaveBeenLastCalledWith('DELETE', '/orders/_doc/item-1?if_seq_no=7&if_primary_term=1', signal);
});

test('aliases, paths, unguarded mutations and oversized data never send a write', async () => {
    const send = vi.fn<Send>().mockResolvedValue(resolved);
    const update = (data: object) => documentOperation('update', { ...args, version, values: { status: 'paid' }, ...data }, send, signal);
    for (const input of [
        { table: '*' },
        { table: '.system' },
        { table: 'alias' },
        { id: '..' },
        { id: 'a%2Fb' },
        { id: 'x?refresh' },
        { values: {} },
        { script: {} },
        { values: { _id: 'x' } },
        { values: { x: 'a'.repeat(65537) } },
        { version: null },
        { version: { seqNo: -1, primaryTerm: 0 } },
    ])
        await expect(update(input)).rejects.toThrow();
    expect(send.mock.calls.every(([method]) => method === 'GET')).toBe(true);
    send.mockResolvedValueOnce(resolved).mockRejectedValueOnce(Error('INVALID_QUERY'));
    await expect(update({})).rejects.toThrow('INVALID_QUERY');
    expect(send.mock.calls.filter(([method]) => method === 'POST')).toHaveLength(1);
});

test('exact reads distinguish absence from read errors without writing', async () => {
    const send = vi.fn<Send>();
    const read = (result: object) => {
        send.mockResolvedValueOnce(resolved).mockResolvedValueOnce({ docs: [{ ...current, ...result }] });
        return queryDocuments({ ...args, limit: 1 }, send, signal);
    };
    expect(await read({ found: false })).toEqual({ rows: [], hasMore: false });
    await expect(read({ error: 'shard' })).rejects.toThrow();
    await expect(read({ found: false, _id: 'other' })).rejects.toThrow();
    expect(send.mock.calls.every(([, path]) => path === '/_resolve/index/orders' || path === '/orders/_mget')).toBe(true);
});
