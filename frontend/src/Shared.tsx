import { useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useAppLocale, useMessages, useDory, useDoryContext, Button, ErrorState, Loading, EmptyState, Input } from '@getdory/app-ui';
import { messages } from './messages';
import { JsonView, JsonCode } from './JsonViewer';
import { asRow, display, type Row } from './model';

export function useText() {
    return useMessages(messages);
}
export function useCan(method: string) {
    const context = useDoryContext();
    return !!context.methods?.includes(method);
}
export function useCall<T = Row>(method: string, args: Row, enabled = true, revision = 0) {
    const api = useDory();
    const { connectionId } = useDoryContext();
    return useQuery({
        queryKey: [connectionId, method, args, revision],
        enabled,
        staleTime: 30000,
        gcTime: 60000,
        refetchOnReconnect: false,
        queryFn: ({ signal }) => api.driver.invoke<T>(method, args, { signal }),
    });
}
export function Problem({ error, retry }: { error: unknown; retry?: () => void }) {
    const t = useText();
    const text = error instanceof Error ? error.message : String(error);
    const map: Record<string, string> = {
        FORBIDDEN: t.denied,
        INVALID_QUERY: t.invalidQuery,
        MESSAGE_TOO_LARGE: t.large,
        CURSOR_EXPIRED: t.expired,
        QUERY_TIMEOUT: t.timeout,
        CANCELLED: t.cancelled,
        INVALID_TIME: t.invalidTime,
    };
    return <ErrorState error={new Error(map[text] ?? text)} retry={retry} />;
}
export function Data<T>({ source, children }: { source: ReturnType<typeof useCall<T>>; children: (value: T) => ReactNode }) {
    if (source.isLoading) return <Loading />;
    if (source.error) return <Problem error={source.error} retry={() => void source.refetch()} />;
    return source.data !== undefined ? <>{children(source.data)}</> : <EmptyState />;
}
export function Diff({ left, right, labels }: { left: Row; right: Row; labels: [string, string] }) {
    const t = useText();
    const [only, setOnly] = useState(true);
    const keys = [...new Set([...Object.keys(left), ...Object.keys(right)])].filter((k) => !only || display(left[k]) !== display(right[k]));
    return (
        <>
            <div className="strip">
                <label>
                    <input type="checkbox" checked={only} onChange={(e) => setOnly(e.target.checked)} />
                    {t.differences}
                </label>
            </div>
            <div className="dory-table wrap">
                <table>
                    <thead>
                        <tr>
                            <th>{t.field}</th>
                            <th>{labels[0]}</th>
                            <th>{labels[1]}</th>
                        </tr>
                    </thead>
                    <tbody>
                        {keys.map((k) => (
                            <tr key={k} data-changed={display(left[k]) !== display(right[k])}>
                                <td>{k}</td>
                                <td>{display(left[k])}</td>
                                <td>{display(right[k])}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
                {!keys.length && <EmptyState />}
            </div>
        </>
    );
}
export function Raw({ data }: { data: unknown }) {
    const t = useText();
    const [show, setShow] = useState(false);
    return (
        <details open={show} onToggle={(e) => setShow(e.currentTarget.open)}>
            <summary>{t.response}</summary>
            {show && <JsonView data={data} startAsCode />}
        </details>
    );
}
export function Drawer({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
    const t = useText();
    return (
        <aside
            className="detail"
            aria-label={title}
            onKeyDown={(e) => {
                if (e.key === 'Escape') close();
            }}
        >
            <div className="strip">
                <b>{title}</b>
                <Button variant="outline" onClick={close}>
                    {t.close} ×
                </Button>
            </div>
            {children}
        </aside>
    );
}
export function Value({ value }: { value: unknown }) {
    const locale = useAppLocale();
    return <>{typeof value === 'number' ? value.toLocaleString(locale, { maximumFractionDigits: 5 }) : display(value)}</>;
}
export function Highlight({ value }: { value: string }) {
    // Render only the literal ES emphasis delimiters. Untrusted fragments stay text, never markup.
    return <>{value.split(/(<em>.*?<\/em>)/gs).map((v, i) => (i % 2 ? <mark key={i}>{v.slice(4, -5)}</mark> : v))}</>;
}
export function Explain({ index, id, body }: { index: string; id: string; body: Row }) {
    const t = useText();
    const [enabled, setEnabled] = useState(false);
    const allowed = useCan('explainHit');
    const entry = useCall('explainHit', { index, id, query: body.query ?? { match_all: {} } }, allowed && enabled);
    if (!allowed) return null;
    return (
        <div className="block">
            <Button variant="outline" onClick={() => setEnabled(!enabled)}>
                {t.explain}
            </Button>
            {enabled && (
                <>
                    <p>{t.explainHint}</p>
                    <Data source={entry}>{(out) => <JsonView data={out} />}</Data>
                </>
            )}
        </div>
    );
}
export function SearchFilter({ value, change, placeholder }: { value: string; change: (value: string) => void; placeholder: string }) {
    return (
        <Input type="search" aria-label={placeholder} placeholder={placeholder} value={value} onChange={(e) => change(e.target.value)} />
    );
}
export function RequestView({ body, out }: { body: Row; out?: unknown }) {
    const t = useText();
    const { cursor, ...response } = asRow(out);
    void cursor;
    return (
        <div className="scroll raw">
            <JsonCode data={body} label={t.request} />
            {out !== undefined && <JsonCode data={response} label={t.response} />}
        </div>
    );
}
