import type { Features } from '@getdory/app-protocol';
export const features: Features = {
    methods: ['listResources', 'getMapping', 'getSettings', 'search', 'nextPage', 'closeCursor'],
    capabilities: ['catalog.list', 'schema.read', 'data.scan'],
};
export const hello = () => ({ protocolVersion: 1 as const, ...features });
