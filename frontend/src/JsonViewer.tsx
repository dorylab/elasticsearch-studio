import { useMemo, useRef, useState } from 'react';
import { JSONTree } from 'react-json-tree';
import { QueryEditor, type QueryEditorHandle } from '@getdory/app-ui/monaco';
import { useMessages } from '@getdory/app-ui';
import { messages } from './messages';
import { pretty } from './model';

const ink = 'var(--code-foreground, var(--foreground, CanvasText))';
// The standalone preview supplies color-scheme only. Use separate system
// colors when the host hasn't supplied the corresponding syntax tokens.
const tone = (token: string, ratio: number) => `color-mix(in srgb, ${token} ${ratio}%, ${ink})`;
const keyColor = tone('var(--chart-1, LinkText)', 72);
const stringColor = tone('var(--chart-2, CanvasText)', 52);
const numberColor = tone('var(--code-number, var(--chart-3, ActiveText))', 68);
const nullColor = tone('var(--chart-4, VisitedText)', 64);
const treeTheme = {
    base00: 'transparent',
    base03: 'var(--quiet)',
    base07: ink,
    base08: nullColor,
    base09: numberColor,
    base0B: stringColor,
    base0D: keyColor,
    tree: { margin: 0, userSelect: 'text', WebkitUserSelect: 'text' },
    label: { fontWeight: 550, whiteSpace: 'pre-wrap' },
    valueText: { whiteSpace: 'pre-wrap' },
    nestedNodeChildren: { borderLeft: 'var(--line)' },
} as const;

export function JsonTree({ data }: { data: unknown }) {
    const list = Array.isArray(data);
    const hideRoot = !!data && typeof data === 'object' && Object.keys(data).length > 0;
    return (
        <div className="json-tree">
            <JSONTree
                data={data}
                hideRoot={hideRoot}
                keyPath={['JSON']}
                collectionLimit={50}
                theme={treeTheme}
                invertTheme={false}
                shouldExpandNodeInitially={(path, _, level) => level === 0 || (level === 1 && (!list || path[0] === 0))}
                getItemString={(_, value, indicator) => (
                    <>
                        {indicator} {value && typeof value === 'object' ? Object.keys(value).length : 0}
                    </>
                )}
                labelRenderer={([key], _, expanded, expandable) =>
                    expandable ? (
                        <button type="button" aria-label={String(key)} aria-expanded={expanded}>
                            {key}
                        </button>
                    ) : (
                        <span>{key}:</span>
                    )
                }
            />
        </div>
    );
}

export function JsonCode({ data, label = 'JSON' }: { data: unknown; label?: string }) {
    const editor = useRef<QueryEditorHandle>(null);
    const t = useMessages(messages);
    const text = useMemo(() => pretty(data) ?? 'null', [data]);
    return (
        <div className="json-code">
            <div className="row">
                <small>
                    {label} · {t.readOnly}
                </small>
                <span className="flex" />
                <button type="button" onClick={() => editor.current?.find()}>
                    {t.findJson} <small>⌘ / Ctrl F</small>
                </button>
            </div>
            <div className="json-text">
                <QueryEditor ref={editor} readOnly ariaLabel={label} value={text} />
            </div>
        </div>
    );
}

export function JsonView({ data, startAsCode = false }: { data: unknown; startAsCode?: boolean }) {
    const [code, toggle] = useState(startAsCode);
    const t = useMessages(messages);
    return (
        <section className="json-view">
            <div className="row">
                <button type="button" aria-pressed={!code} onClick={() => toggle(false)}>
                    {t.tree}
                </button>
                <button type="button" aria-pressed={code} onClick={() => toggle(true)}>
                    JSON
                </button>
            </div>
            {code ? <JsonCode data={data} /> : <JsonTree data={data} />}
        </section>
    );
}
