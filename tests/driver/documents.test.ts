import { test, expect, vi } from 'vitest';
import { authorizeCall } from '@getdory/app-protocol';
import { features } from '../../driver/src/features';
import { documentOperation } from '../../driver/src/documents';

const signal = new AbortController().signal;
const approved = { workWrite: true } as const;
const args = { index: 'orders', id: 'item-1' };
const version = { seqNo: 7, primaryTerm: 1 };
const current = { _index: args.index, _id: args.id };
const resolved = { indices: [{ name: args.index, attributes: ['open'] }] };
type Send = Parameters<typeof documentOperation>[2];

test('writes require both host approval and trusted driver context', async () => {
    const send = vi.fn<Send>();
    const method = 'workWrite_insert';
    const params = { method, args: { ...args, document: { status: 'new' }, workWrite: true } };
    expect(() => authorizeCall(features, { method: 'invoke', params })).toThrow('FORBIDDEN');
    await expect(documentOperation(method, params.args, send, signal)).rejects.toThrow('FORBIDDEN');
    await expect(documentOperation(method, args, send, AbortSignal.abort(), approved)).rejects.toThrow();
    expect(send).not.toHaveBeenCalled();
});

test('creates are insert-only and mutations use sequence and primary term from getDocument', async () => {
    const send = vi.fn<Send>();
    const run = (method: string, data = {}) => documentOperation(method, { ...args, ...data }, send, signal, approved);
    const document = { status: 'new' };
    const patch = { status: 'paid' };
    send.mockResolvedValueOnce(resolved).mockResolvedValueOnce({ ...current, result: 'created' });
    expect(await run('workWrite_insert', { document })).toEqual({ affected: 1 });
    expect(send).toHaveBeenLastCalledWith('PUT', '/orders/_create/item-1', signal, document);
    send.mockResolvedValueOnce(resolved).mockResolvedValueOnce({
        ...current,
        found: true,
        _source: document,
        _seq_no: 7,
        _primary_term: 1,
    });
    expect(await run('getDocument')).toEqual({ document, version });
    send.mockResolvedValueOnce(resolved).mockResolvedValueOnce({ ...current, result: 'updated' });
    expect(await run('workWrite_update', { version, patch })).toEqual({ affected: 1 });
    expect(send).toHaveBeenLastCalledWith('POST', '/orders/_update/item-1?if_seq_no=7&if_primary_term=1', signal, { doc: patch });
    send.mockResolvedValueOnce(resolved).mockResolvedValueOnce({ ...current, result: 'deleted' });
    expect(await run('workWrite_delete', { version })).toEqual({ affected: 1 });
    expect(send).toHaveBeenLastCalledWith('DELETE', '/orders/_doc/item-1?if_seq_no=7&if_primary_term=1', signal);
});

test('aliases, paths, unguarded mutations and oversized data never send a write', async () => {
    const send = vi.fn<Send>().mockResolvedValue(resolved);
    const update = (data: object) =>
        documentOperation('workWrite_update', { ...args, version, patch: { status: 'paid' }, ...data }, send, signal, approved);
    for (const input of [
        { index: '*' },
        { index: '.system' },
        { index: 'alias' },
        { id: '..' },
        { id: 'a%2Fb' },
        { id: 'x?refresh' },
        { patch: {} },
        { script: {} },
        { patch: { _id: 'x' } },
        { patch: { x: 'a'.repeat(65537) } },
        { version: null },
        { version: { seqNo: -1, primaryTerm: 0 } },
    ])
        await expect(update(input)).rejects.toThrow();
    expect(send.mock.calls.every(([method]) => method === 'GET')).toBe(true);
    send.mockResolvedValueOnce(resolved).mockRejectedValueOnce(Error('INVALID_QUERY'));
    await expect(update({})).rejects.toThrow('INVALID_QUERY');
    expect(send.mock.calls.filter(([method]) => method === 'POST')).toHaveLength(1);
});

test('Work verifies the exact id without writing or returning the document', async () => {
    const send = vi.fn<Send>();
    const run = (method: string, result: object, data = {}) => {
        send.mockResolvedValueOnce(resolved).mockResolvedValueOnce({ docs: [{ ...current, ...result }] });
        return documentOperation(method, { ...args, ...data }, send, signal);
    };
    const found = { found: true, _source: { status: 'open' } };
    expect(await run('workVerify_insert', found, { document: { status: 'open' } })).toEqual({ verdict: 'matched' });
    expect(await run('workVerify_update', found, { patch: { status: 'paid' } })).toEqual({ verdict: 'mismatch' });
    expect(await run('workVerify_delete', { found: false })).toEqual({ verdict: 'matched' });
    await expect(run('workVerify_delete', { error: 'shard' })).rejects.toThrow();
    expect(send.mock.calls.every(([, path]) => path === '/_resolve/index/orders' || path === '/orders/_mget')).toBe(true);
});
