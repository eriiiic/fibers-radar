// Fibers Radar links to no product: no premium, no payments. The engine's "packs" (a short list of tags on each trend
// and on the big story) carry the three business units of Indorama Ventures Fibers instead, so the radar can be read
// through each one. The strategist tags each trend; the tags can be changed in /admin when an edition is reviewed.
export const UNITS = [
  { slug: 'automotive', title: 'Automotive', short: 'Automotive',
    about: 'Mobility: tyre cord fabrics and industrial yarns (polyester, nylon 6.6, rayon, aramid) for tyre makers; airbag and seatbelt yarns; fibres for car interiors, carpets, headliners and insulation; reinforcement for hoses and belts.' },
  { slug: 'lifestyle', title: 'Lifestyle', short: 'Lifestyle',
    about: 'Polyester staple fibre and filament yarn for apparel, sportswear and home textiles (bedding, upholstery, fibrefill), sold to spinners, weavers, knitters and brands; recycled and bio-based grades.' },
  { slug: 'nonwovens', title: 'Nonwovens and hygiene', short: 'Nonwovens',
    about: 'Hygiene: polyester, polypropylene and bicomponent fibres and spunmelt nonwovens for diapers, feminine care, adult incontinence and wipes; fibres for filtration, medical, construction and other technical nonwovens.' },
];
export const RADAR_PACKS = UNITS.map(({ slug, title }) => ({ slug, title }));
export const PACK_SLUGS = new Set(UNITS.map((u) => u.slug));
export const packTitle = (slug) => UNITS.find((u) => u.slug === slug)?.title ?? null;
export const packHref = (slug) => (PACK_SLUGS.has(slug) ? `/radar?bu=${slug}` : '/radar');
