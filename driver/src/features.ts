import type { Features } from '@getdory/app-protocol';
export const features: Features = {
    methods: [
        'listResources',
        'getMapping',
        'getSettings',
        'search',
        'nextPage',
        'closeCursor',
        'fieldCaps',
        'clusterHealth',
        'clusterNodes',
        'clusterShards',
        'compareSearch',
        'explainHit',
        'analyzeText',
        'profileSearch',
    ],
    capabilities: ['catalog.list', 'schema.read', 'data.scan', 'data.query', 'data.insert', 'data.update', 'data.delete'],
};
export const hello = () => ({ protocolVersion: 1 as const, ...features });
