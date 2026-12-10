// This site's radar profile: what the shared engine in admin-kit/radar-*.js reads. Change the radar's prompts, groups,
// rings, settings and sources in these files, not in the kit.
export * from './defaults.js';
export * from './packs.js';
export { default as SOURCES } from './sources.json' with { type: 'json' };
// Sources with no feed are read as web pages (links of their news listing), free: see page-source.js.
export { readSourcePage } from './page-source.js';
