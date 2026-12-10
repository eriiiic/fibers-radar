// The third unit is Hygiene (Eric, 10 Dec 2026): the two former units, Nonwoven Fibers and Nonwovens, are one. Its slug
// stays `nonwovens` so addresses and stored tags keep working; its tag is HYG.
// Fibers Radar links to no product: no premium, no payments. The engine's "packs" (a short list of tags on each trend
// and on the big story) carry the three business units of Indorama Ventures Fibers instead, so the radar can be read
// through each one. The strategist tags each trend; the tags can be changed in /admin when an edition is reviewed.
export const UNITS = [
  { slug: 'automotive', title: 'Mobility', short: 'Mobility',
    about: 'Indorama Mobility: tyre cord yarns and dipped fabrics (high-modulus polyester, nylon 6.6, rayon under the Glanzstoff name, aramid and hybrid cords) for tyre makers; airbag and seatbelt yarns for safety module makers; fibres for car carpets, insulation and interiors; reinforcement for hoses and belts.' },
  { slug: 'lifestyle', title: 'Lifestyle', short: 'Lifestyle',
    about: 'Staple fibres and filament yarns (polyester, low-melt, recycled, modified and yarn-dyed grades, with speciality filaments from Trevira and Sinterama) for apparel, home, contract and industrial textiles, sold to spinners, weavers, knitters and brands; recycled and bio-based grades under the deja name.' },
  { slug: 'nonwovens', title: 'Hygiene', short: 'Hygiene',
    about: 'Hygiene: polyolefin and bicomponent staple fibres (FiberVisions) and polyester fibres for nonwovens in diapers, feminine care, adult incontinence, wipes and medical disposables, and spunmelt nonwovens (Avgol); customers are roll-goods makers and, through them, the hygiene brands; speciality fibres for technical nonwovens.' },
];
export const RADAR_PACKS = UNITS.map(({ slug, title }) => ({ slug, title }));
export const PACK_SLUGS = new Set(UNITS.map((u) => u.slug));
export const packTitle = (slug) => UNITS.find((u) => u.slug === slug)?.title ?? null;
export const packHref = (slug) => (PACK_SLUGS.has(slug) ? `/radar?bu=${slug}` : '/radar');
