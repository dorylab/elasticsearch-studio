import { JsonView } from './JsonViewer';
import { useState } from 'react';
import { Button, Select, DataTable, EmptyState } from '@getdory/app-ui';
import { asRow, asArray, display, flatten, type Resource, type Field, type Row } from './model';
import { Data, Value, SearchFilter, Diff, Raw, useCall, useText } from './Shared';
export function Overview() {
    const t = useText();
    const [part, setPart] = useState<'clusterNodes' | 'clusterShards'>('clusterNodes');
    const [text, filter] = useState('');
    const health = useCall('clusterHealth', {});
    const data = useCall<{ rows: Row[] }>(part, {});
    return (
        <div className="scroll">
            <Data source={health}>
                {(out) => (
                    <>
                        <div className="strip">
                            <strong>{display(out.cluster_name)}</strong>
                            <span className="pill">{display(out.status)}</span>
                        </div>
                        <div className="metrics">
                            {(
                                [
                                    'number_of_nodes',
                                    'number_of_data_nodes',
                                    'active_primary_shards',
                                    'active_shards',
                                    'unassigned_shards',
                                ] as const
                            ).map((k) => (
                                <div key={k}>
                                    <small>{t[k]}</small>
                                    <b>
                                        <Value value={out[k]} />
                                    </b>
                                </div>
                            ))}
                        </div>
                        <Raw data={out} />
                    </>
                )}
            </Data>
            <div className="strip">
                {(['clusterNodes', 'clusterShards'] as const).map((k) => (
                    <button
                        key={k}
                        aria-pressed={part === k}
                        onClick={() => {
                            setPart(k);
                            filter('');
                        }}
                    >
                        {t[k]}
                    </button>
                ))}
                <span className="flex" />
                <SearchFilter value={text} change={filter} placeholder={t.search} />
            </div>
            <Data source={data}>
                {(out) => {
                    const total = out.rows.reduce((n, r) => n + Number(r[part === 'clusterNodes' ? 'disk.used' : 'store'] ?? 0), 0);
                    return (
                        <>
                            <p>
                                <small>
                                    {part === 'clusterNodes' ? t.disk : t.store} · <Value value={total} /> B
                                </small>
                            </p>
                            <DataTable
                                rows={out.rows.filter((row) =>
                                    Object.values(row).some((v) => display(v).toLowerCase().includes(text.toLowerCase())),
                                )}
                            />
                        </>
                    );
                }}
            </Data>
        </div>
    );
}
export function Indices({
    index,
    resources,
    fields,
    choose,
}: {
    index: string;
    resources: Resource[];
    fields: Field[];
    choose: (r: Resource) => void;
}) {
    const t = useText();
    const [part, setPart] = useState<'mapping' | 'settings' | 'fields' | 'resources'>('fields');
    const [text, filter] = useState('');
    const [target, setTarget] = useState('');
    const mapping = useCall('getMapping', { index }, part === 'mapping');
    const settings = useCall('getSettings', { index }, part === 'settings');
    const compare = useCall('getMapping', { index: target }, !!target && part === 'mapping');
    const match = (name: string) => name.toLowerCase().includes(text.toLowerCase());
    const normal = (data: Row) => (Object.keys(data).length === 1 ? flatten(asRow(Object.values(data)[0])) : flatten(data));
    return (
        <>
            <div className="strip">
                {(['fields', 'mapping', 'settings', 'resources'] as const).map((k) => (
                    <button
                        key={k}
                        aria-pressed={part === k}
                        onClick={() => {
                            setPart(k);
                            filter('');
                        }}
                    >
                        {t[k]}
                    </button>
                ))}
                <span className="flex" />
                {part === 'mapping' ? (
                    <Select aria-label={t.compare} value={target} onChange={(e) => setTarget(e.target.value)}>
                        <option value="">{t.compare}</option>
                        {resources
                            .filter((r) => r.name !== index)
                            .map((r) => (
                                <option key={r.name}>{r.name}</option>
                            ))}
                    </Select>
                ) : (
                    part !== 'settings' && <SearchFilter value={text} change={filter} placeholder={t.search} />
                )}
            </div>
            <div className="scroll">
                {part === 'fields' && (
                    <DataTable
                        columns={[
                            { key: 'name', title: t.field },
                            { key: 'type', title: t.type },
                            ...(['searchable', 'aggregatable', 'conflict'] as const).map((k) => ({
                                key: k,
                                title: t[k],
                                render: (v: unknown) => (v ? '✓' : '—'),
                            })),
                        ]}
                        rows={fields.filter((f) => match(f.name))}
                    />
                )}
                {part === 'resources' && (
                    <DataTable
                        columns={[
                            {
                                key: 'name',
                                title: t.resources,
                                render: (_, row) => <button onClick={() => choose(row as Resource)}>{display(row.name)} ↗</button>,
                            },
                            { key: 'kind', title: t.type, render: (v) => t[v as Resource['kind']] },
                        ]}
                        rows={resources.filter((r) => match(r.name))}
                    />
                )}
                {part === 'settings' && <Data source={settings}>{(out) => <JsonView data={out} />}</Data>}
                {part === 'mapping' && (
                    <Data source={mapping}>
                        {(out) =>
                            target ? (
                                <Data source={compare}>
                                    {(other) => <Diff left={normal(out)} right={normal(other)} labels={[index, target]} />}
                                </Data>
                            ) : (
                                <JsonView data={out} />
                            )
                        }
                    </Data>
                )}
            </div>
        </>
    );
}
function Timings({ items }: { items: Row[] }) {
    return (
        <div className="timings">
            {items.map((node, i) => (
                <details key={i} open>
                    <summary>
                        {display(node.type ?? node.name)} <small>{display(node.description ?? node.reason)}</small> ·{' '}
                        <b>
                            <Value value={Number(node.time_in_nanos) / 1e6} /> ms
                        </b>
                    </summary>
                    {node.breakdown ? <Raw data={node.breakdown} /> : null}
                    {Array.isArray(node.children) && <Timings items={asArray(node.children)} />}
                </details>
            ))}
        </div>
    );
}
export function Profile({ index, body, close }: { index: string; body: Row; close: () => void }) {
    const t = useText();
    const [start, run] = useState(false);
    const data = useCall('profileSearch', { index, body }, start);
    return (
        <div className="scroll">
            <div className="strip">
                <strong>{t.profile}</strong>
                <Button variant="outline" onClick={close}>
                    {t.close} ×
                </Button>
            </div>
            <p>{t.profileHint}</p>
            {!start ? (
                <Button onClick={() => run(true)}>{t.profileRun}</Button>
            ) : (
                <Data source={data}>
                    {(out) => {
                        const shards = asArray(asRow(out.profile).shards);
                        return (
                            <>
                                <p>
                                    {t.server} · <Value value={out.took} /> ms
                                </p>
                                {out.timedOut || asRow(out.shards).failed ? <p role="alert">{t.partial}</p> : null}
                                {shards.map((s, i) => (
                                    <details key={i} open={!i}>
                                        <summary>{display(s.id)}</summary>
                                        {asArray(s.searches).map((q, j) => (
                                            <section key={j}>
                                                <Timings items={asArray(q.query)} />
                                                <Timings items={asArray(q.collector)} />
                                            </section>
                                        ))}
                                        <Timings items={asArray(s.aggregations)} />
                                    </details>
                                ))}
                                {!shards.length && <EmptyState />}
                                <Raw data={out} />
                            </>
                        );
                    }}
                </Data>
            )}
        </div>
    );
}
