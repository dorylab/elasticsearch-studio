import { test, expect } from 'vitest';
import {
    aggregate,
    bucketFilter,
    condition,
    csv,
    discover,
    initial,
    parseDSL,
    ranks,
    readFields,
    searchBody,
} from '../../frontend/src/model';

const fields = readFields({
    fields: {
        service: { keyword: { type: 'keyword', searchable: true, aggregatable: true } },
        '@timestamp': { date: { type: 'date', searchable: true, aggregatable: true } },
        mixed: { text: { type: 'text', searchable: true }, long: { type: 'long', aggregatable: true } },
    },
});
const view = initial('logs', fields);

test('time windows, bool filters, interval selection and field conflicts', () => {
    expect(fields[2]).toMatchObject({ conflict: true, aggregatable: false, searchable: false });
    expect(discover(view, 3600000)).toMatchObject({
        query: { bool: { filter: [{ range: { '@timestamp': { gte: '1970-01-01T00:00:00.000Z', lt: '1970-01-01T01:00:00.000Z' } } }] } },
        aggs: { timeline: { date_histogram: { fixed_interval: '1m' } } },
    });
    expect(discover(initial('products', []))).toEqual({ size: 50, query: { match_all: {} } });
    expect(() => condition('', [], { ...view.time, range: 'custom', from: 1, to: 0 })).toThrow();
    expect(
        condition('', [
            { op: 'term', field: 'a', value: false, exclude: true },
            { op: 'term', field: 'b', value: 0, disabled: true },
        ]),
    ).toEqual({ bool: { must_not: [{ term: { a: false } }] } });
});
test('aggregation thresholds, metric and drill-down boundaries', () => {
    const agg = {
        ...view.agg,
        group: 'range' as const,
        field: 'latency',
        metric: 'percentiles' as const,
        target: 'latency',
        bounds: '10, 20',
    };
    expect(aggregate({ ...view, agg })).toMatchObject({
        aggs: {
            groups: {
                range: { ranges: [{ to: 10 }, { from: 10, to: 20 }, { from: 20 }] },
                aggs: { metric: { percentiles: { percents: [50, 95, 99] } } },
            },
        },
    });
    expect(bucketFilter(agg, { key: '10-20', doc_count: 4, from: 10, to: 20 })).toEqual({
        field: 'latency',
        op: 'range',
        value: { gte: 10, lt: 20 },
    });
    expect(() => aggregate({ ...view, agg: { ...agg, bounds: '20,10' } })).toThrow();
    expect(() => parseDSL('[]')).toThrow();
});
test('rank comparisons use index and id; exporting cells neutralizes formula strings', () => {
    expect(ranks([{ _index: 'left', _id: '1' }], [{ _index: 'right', _id: '1' }]).map((v) => [v.a, v.b])).toEqual([
        [0, 1],
        [1, 0],
    ]);
    expect(searchBody('coffee', { fields: [{ name: 'title', weight: 2 }] })).toMatchObject({
        query: { multi_match: { fields: ['title^2'] } },
    });
    expect(csv([{ a: '=1+2', b: 'foo"bar', n: -3 }], ['a', 'b', 'n'])).toEqual('"a","b","n"\r\n"\'=1+2","foo""bar","-3"');
});
