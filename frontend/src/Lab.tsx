import { JsonView } from './JsonViewer';
import { useState } from 'react';
import { Button, Input, Select, EmptyState } from '@getdory/app-ui';
import { ranks, searchBody, asRow, display, type View, type Variant, type Result, type Row, type Hit, type Field } from './model';
import { Data, Explain, Highlight, Drawer, RequestView, useCall, useCan, useText } from './Shared';

function Weights({ label, variant, fields, change }: { label: string; variant: Variant; fields: Field[]; change: (v: Variant) => void }) {
    const t = useText();
    const update = (i: number, patch: Partial<Variant['fields'][number]>) =>
        change({ fields: variant.fields.map((f, n) => (n === i ? { ...f, ...patch } : f)) });
    const remaining = fields.filter((f) => !variant.fields.some((v) => v.name === f.name));
    return (
        <div className="weights">
            <div className="row">
                <strong>{label}</strong>
                <small>{t.weights}</small>
                <span className="flex" />
                <button
                    disabled={!remaining.length || variant.fields.length >= 8}
                    onClick={() => change({ fields: [...variant.fields, { name: remaining[0].name, weight: 1 }] })}
                >
                    + {t.field}
                </button>
            </div>
            {variant.fields.map((f, i) => (
                <div key={i} className="row">
                    <Select
                        className="grow"
                        aria-label={label + ' ' + t.field}
                        value={f.name}
                        onChange={(e) => update(i, { name: e.target.value })}
                    >
                        {fields.map((o) => (
                            <option key={o.name} disabled={o.name !== f.name && !remaining.includes(o)}>
                                {o.name}
                            </option>
                        ))}
                    </Select>
                    <small>×</small>
                    <Input
                        aria-label={label + ' ' + f.name}
                        type="number"
                        min={0.1}
                        max={100}
                        step={0.1}
                        value={f.weight}
                        onChange={(e) => update(i, { weight: Number(e.target.value) })}
                    />
                    <button
                        disabled={variant.fields.length <= 1}
                        aria-label={t.remove + ' ' + f.name}
                        onClick={() => change({ fields: variant.fields.filter((_, n) => n !== i) })}
                    >
                        ×
                    </button>
                </div>
            ))}
        </div>
    );
}
function Analysis({ view, fields }: { view: View; fields: Field[] }) {
    const t = useText();
    const [name, setName] = useState(fields[0]?.name ?? '');
    const [run, submit] = useState<Row>();
    const tokens = useCall('analyzeText', run ?? {}, !!run);
    return (
        <details className="analysis">
            <summary>{t.tokens}</summary>
            <div className="row">
                <Select value={name} aria-label={t.field} onChange={(e) => setName(e.target.value)}>
                    {fields.map((f) => (
                        <option key={f.name}>{f.name}</option>
                    ))}
                </Select>
                <Button
                    variant="outline"
                    disabled={!view.lab.text.trim() || !name}
                    onClick={() => submit({ index: view.index, field: name, text: view.lab.text })}
                >
                    {t.analyze}
                </Button>
                <small>{t.tokensHint}</small>
            </div>
            {run && (
                <>
                    <small>
                        {display(run.field)} · {display(run.text)}
                    </small>
                    <Data source={tokens}>{(out) => <JsonView data={out.tokens} />}</Data>
                </>
            )}
        </details>
    );
}
function Snippet({ hit }: { hit: Hit }) {
    const snippets = Object.values(hit.highlight ?? {})
        .flat()
        .slice(0, 2);
    return (
        <div className="snippet">
            {snippets.length
                ? snippets.map((v, i) => (
                      <div key={i}>
                          <Highlight value={v} />
                      </div>
                  ))
                : display(hit._source?.title ?? hit._source?.message ?? hit._source).slice(0, 250)}
        </div>
    );
}
export function Lab({
    view,
    fields,
    edit,
    openDsl,
    record,
    explain,
}: {
    view: View;
    fields: Field[];
    edit: (v: View) => void;
    openDsl: (body: Row) => void;
    record: (v: View) => void;
    explain: boolean;
}) {
    const t = useText(),
        canAnalyze = useCan('analyzeText');
    const [job, start] = useState<{ a: Row; b: Row; index: string }>();
    const [detail, inspect] = useState<{ hit: Hit; variant: 'a' | 'b' }>();
    const [raw, show] = useState(false);
    const [id, setId] = useState('');
    const [revision, bump] = useState(0);
    const request = useCall<{ a: Result; b: Result }>('compareSearch', job ?? {}, !!job, revision);
    const available = fields.filter(
        (f) => f.searchable && ['text', 'keyword', 'search_as_you_type', 'match_only_text', 'wildcard'].includes(f.type),
    );
    const lab = view.lab;
    const bodies = { a: searchBody(lab.text, lab.a), b: searchBody(lab.text, lab.b) };
    const ready = available.length > 0 && bodies.a && bodies.b && !request.isFetching;
    function execute() {
        const { a, b } = bodies;
        if (!ready || !a || !b) return;
        start({ index: view.index, a, b });
        bump((n) => n + 1);
        inspect(undefined);
        record(view);
    }
    return (
        <>
            <div className="searchbar">
                <Input
                    className="grow"
                    aria-label={t.labSearch}
                    value={lab.text}
                    onChange={(e) => edit({ ...view, lab: { ...lab, text: e.target.value } })}
                    onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.nativeEvent.isComposing) execute();
                    }}
                    placeholder={t.labSearch}
                />
                <Button disabled={!ready} onClick={execute}>
                    {t.compare20}
                </Button>
            </div>
            <div className="lab-grid">
                {(['a', 'b'] as const).map((key) => (
                    <div key={key}>
                        <Weights
                            label={key.toUpperCase()}
                            fields={available}
                            variant={lab[key]}
                            change={(variant) => edit({ ...view, lab: { ...lab, [key]: variant } })}
                        />
                        <button
                            disabled={!available.length || !bodies[key]}
                            onClick={() => {
                                const body = bodies[key];
                                if (body) openDsl(body);
                            }}
                        >
                            {t.toDsl} ↗
                        </button>
                    </div>
                ))}
            </div>
            {available.length > 0 && lab.text.trim() && (!bodies.a || !bodies.b) && (
                <small className="hint" role="status">
                    {t.labWeightsHint}
                </small>
            )}
            {canAnalyze && <Analysis view={view} fields={available} />}
            {!job ? (
                <EmptyState>{!available.length ? t.noSearch : !lab.text.trim() ? t.labTextHint : t.labHint}</EmptyState>
            ) : (
                <Data source={request}>
                    {(out) => {
                        const hits = ranks(out.a.rows, out.b.rows);
                        return (
                            <>
                                <div className="strip">
                                    <strong>{t.ranking}</strong>
                                    <small>
                                        A · {out.a.took} ms　 B · {out.b.took} ms
                                    </small>
                                    <button aria-pressed={raw} onClick={() => show(!raw)}>
                                        {t.request} / {t.response}
                                    </button>
                                    {explain && (
                                        <div className="row">
                                            <Input placeholder="_id" aria-label="_id" value={id} onChange={(e) => setId(e.target.value)} />
                                            {(['a', 'b'] as const).map((k) => (
                                                <button
                                                    key={k}
                                                    disabled={!id}
                                                    onClick={() => inspect({ hit: { _id: id, _index: view.index }, variant: k })}
                                                >
                                                    {t.explain} {k.toUpperCase()}
                                                </button>
                                            ))}
                                        </div>
                                    )}
                                </div>
                                {out.a.timedOut || out.b.timedOut || out.a.shards?.failed || out.b.shards?.failed ? (
                                    <div role="alert">{t.partial}</div>
                                ) : null}
                                <div className="results">
                                    {raw ? (
                                        <RequestView body={job} out={out} />
                                    ) : (
                                        <div className="dory-table lab-table">
                                            <table>
                                                <thead>
                                                    <tr>
                                                        <th>A</th>
                                                        <th>B</th>
                                                        <th>Δ</th>
                                                        <th>{t.hits}</th>
                                                        <th>_id</th>
                                                    </tr>
                                                </thead>
                                                <tbody>
                                                    {hits.map(({ hit, a, b }) => (
                                                        <tr key={JSON.stringify([hit._index, hit._id])}>
                                                            <td>
                                                                {a ? (
                                                                    <button
                                                                        onClick={() => inspect({ hit: out.a.rows[a - 1], variant: 'a' })}
                                                                    >
                                                                        #{a} <small>{out.a.rows[a - 1]._score?.toFixed(3)}</small>
                                                                    </button>
                                                                ) : (
                                                                    '—'
                                                                )}
                                                            </td>
                                                            <td>
                                                                {b ? (
                                                                    <button
                                                                        onClick={() => inspect({ hit: out.b.rows[b - 1], variant: 'b' })}
                                                                    >
                                                                        #{b} <small>{out.b.rows[b - 1]._score?.toFixed(3)}</small>
                                                                    </button>
                                                                ) : (
                                                                    '—'
                                                                )}
                                                            </td>
                                                            <td className={b && (!a || a > b) ? 'positive' : ''}>
                                                                {!a
                                                                    ? t.entered
                                                                    : !b
                                                                      ? t.exited
                                                                      : a > b
                                                                        ? '↑ ' + (a - b)
                                                                        : b > a
                                                                          ? '↓ ' + (b - a)
                                                                          : '—'}
                                                            </td>
                                                            <td>
                                                                <button
                                                                    className="left"
                                                                    onClick={() => inspect({ hit, variant: a ? 'a' : 'b' })}
                                                                >
                                                                    <Snippet hit={hit} />
                                                                </button>
                                                            </td>
                                                            <td>{hit._id}</td>
                                                        </tr>
                                                    ))}
                                                </tbody>
                                            </table>
                                            {!hits.length && <EmptyState />}
                                        </div>
                                    )}
                                    {detail && (
                                        <Drawer
                                            key={detail.variant + detail.hit._id}
                                            title={detail.variant.toUpperCase() + ' · ' + detail.hit._id}
                                            close={() => inspect(undefined)}
                                        >
                                            {explain && (
                                                <Explain index={view.index} id={detail.hit._id} body={asRow(job[detail.variant])} />
                                            )}
                                            <JsonView data={detail.hit} />
                                        </Drawer>
                                    )}
                                </div>
                            </>
                        );
                    }}
                </Data>
            )}
        </>
    );
}
