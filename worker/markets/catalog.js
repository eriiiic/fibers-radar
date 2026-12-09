// The market series the site follows by default: free, official, public sources only (no paid price services, no
// keys needed). FRED republishes the IMF commodity prices, US producer prices and US industrial production; Eurostat
// gives EU producer prices and production by industry (NACE); the ECB gives euro-area rates and inflation.
//
// Paid assessments (ICIS, Platts, CCF, Argus) for PX, PTA, MEG, MTBE or fibre prices are not here: their licences do
// not allow them on a site without a password. The admin can add a "typed" series for a figure quoted in public
// press, with its source.
//
// Each series: id, source (fred | eurostat | ecb | typed), code, label, unit, group, units (business units it bears
// on; empty = all), and how its change is read: 'pct' (percent change) or 'pts' (difference, for rates in %).

export const GROUPS = {
  energy: { label: 'Energy and feedstock', what: 'Crude oil and gas set the cost of paraxylene, PTA and MEG, and so of polyester.' },
  chain: { label: 'Chemical chain prices', what: 'Official producer price indices for the organic chemicals, plastics and man-made fibres around polyester.' },
  inputs: { label: 'Competing fibres and inputs', what: 'Cotton competes with polyester in apparel; natural rubber moves with tyre demand.' },
  demand: { label: 'Demand: what our customers make', what: 'Production volumes in textiles, apparel, hygiene paper, rubber products and vehicles.' },
  fx: { label: 'Currencies', what: 'The currencies of our plants and of our competitors, against the US dollar.' },
  macro: { label: 'Macro backdrop', what: 'Industrial output, interest rates and inflation in the US and the euro area.' },
};

const fred = (id, code, label, unit, group, units = [], o = {}) => ({ id, source: 'fred', code, label, unit, group, units, read: 'pct', ...o });
const esPpi = (id, nace, label, units = []) => ({ id, source: 'eurostat', code: `sts_inppd_m?geo=EU27_2020&nace_r2=${nace}&unit=I21&s_adj=NSA`, label, unit: 'index 2021=100', group: 'chain', units, read: 'pct' });
const esProd = (id, nace, label, units = [], group = 'demand') => ({ id, source: 'eurostat', code: `sts_inpr_m?geo=EU27_2020&nace_r2=${nace}&unit=I21&s_adj=SCA`, label, unit: 'index 2021=100', group, units, read: 'pct' });

export const CATALOG = [
  fred('brent', 'DCOILBRENTEU', 'Brent crude oil', 'USD a barrel', 'energy'),
  fred('wti', 'DCOILWTICO', 'WTI crude oil', 'USD a barrel', 'energy'),
  fred('gas_eu', 'PNGASEUUSDM', 'Natural gas, Europe (TTF, IMF)', 'USD per MMBtu', 'energy'),
  fred('gas_us', 'DHHNGSP', 'Natural gas, US Henry Hub', 'USD per MMBtu', 'energy'),
  fred('lng_asia', 'PNGASJPUSDM', 'Liquefied natural gas, Asia (Japan, IMF)', 'USD per MMBtu', 'energy'),
  fred('energy_idx', 'PNRGINDEXM', 'Global energy price index (IMF)', 'index 2016=100', 'energy'),

  esPpi('eu_ppi_organics', 'C2014', 'EU producer prices: organic basic chemicals (PX, PTA, MEG and others)'),
  esPpi('eu_ppi_plastics', 'C2016', 'EU producer prices: plastics in primary forms (incl. PET resin)'),
  esPpi('eu_ppi_mmf', 'C206', 'EU producer prices: man-made fibres'),
  fred('us_ppi_resins', 'WPU066', 'US producer prices: plastic resins and materials', 'index 1982=100', 'chain'),
  fred('us_ppi_fibres', 'WPU031', 'US producer prices: synthetic fibres', 'index 1982=100', 'chain'),

  fred('cotton', 'PCOTTINDUSDM', 'Cotton (Cotlook A, IMF)', 'US cents a pound', 'inputs', ['lifestyle']),
  fred('rubber', 'PRUBBUSDM', 'Natural rubber (IMF)', 'US cents a pound', 'inputs', ['automotive']),

  { ...esProd('eu_prod_mmf', 'C206', 'Germany production: man-made fibres'), code: 'sts_inpr_m?geo=DE&nace_r2=C206&unit=I21&s_adj=SCA' }, // not published for the EU as a whole
  esProd('eu_prod_textiles', 'C13', 'EU production: textiles', ['lifestyle', 'nonwovens']),
  esProd('eu_prod_apparel', 'C14', 'EU production: apparel', ['lifestyle']),
  esProd('eu_prod_hygiene', 'C172', 'EU production: articles of paper (incl. hygiene goods)', ['nonwovens']),
  esProd('eu_prod_rubber', 'C221', 'EU production: rubber products (incl. tyres)', ['automotive']),
  esProd('eu_prod_vehicles', 'C291', 'EU production: motor vehicles', ['automotive']),
  fred('us_prod_textiles', 'IPG313S', 'US production: textile mills', 'index 2017=100', 'demand', ['lifestyle', 'nonwovens']),
  fred('us_prod_fibres', 'IPG3252S', 'US production: resins, synthetic rubber and fibres', 'index 2017=100', 'demand'),
  fred('us_vehicle_sales', 'TOTALSA', 'US light vehicle sales', 'million a year, seasonally adjusted', 'demand', ['automotive']),
  fred('us_clothing_retail', 'MRTSSM448USS', 'US clothing store sales', 'USD million a month', 'demand', ['lifestyle']),

  fred('usd_cny', 'DEXCHUS', 'Chinese yuan per US dollar', 'CNY per USD', 'fx'),
  fred('usd_thb', 'DEXTHUS', 'Thai baht per US dollar', 'THB per USD', 'fx'),
  fred('usd_inr', 'DEXINUS', 'Indian rupee per US dollar', 'INR per USD', 'fx'),
  fred('usd_krw', 'DEXKOUS', 'Korean won per US dollar', 'KRW per USD', 'fx', ['automotive']),
  fred('eur_usd', 'DEXUSEU', 'US dollars per euro', 'USD per EUR', 'fx'),

  fred('us_ip', 'INDPRO', 'US industrial production', 'index 2017=100', 'macro'),
  esProd('eu_ip', 'B-D', 'EU industrial production', [], 'macro'),
  fred('fed_funds', 'FEDFUNDS', 'US federal funds rate', '%', 'macro', [], { read: 'pts' }),
  { id: 'ecb_dfr', source: 'ecb', code: 'FM/D.U2.EUR.4F.KR.DFR.LEV', label: 'ECB deposit rate', unit: '%', group: 'macro', units: [], read: 'pts' },
  { id: 'ea_hicp', source: 'eurostat', code: 'prc_hicp_manr?geo=EA&coicop=CP00&unit=RCH_A', label: 'Euro-area inflation (HICP, year on year)', unit: '%', group: 'macro', units: [], read: 'pts' },
];

/** Where a person can check a series by hand. */
export function sourceUrl(s) {
  if (s.source === 'fred') return `https://fred.stlouisfed.org/series/${encodeURIComponent(s.code)}`;
  if (s.source === 'eurostat') return `https://ec.europa.eu/eurostat/databrowser/view/${encodeURIComponent(String(s.code).split('?')[0])}/default/table`;
  if (s.source === 'ecb') return `https://data.ecb.europa.eu/data/datasets/${encodeURIComponent(String(s.code).split('/')[0])}/${encodeURIComponent(String(s.code).replace('/', '.'))}`;
  return /^https?:\/\/\S+$/.test(String(s.note ?? '')) ? s.note : '';
}
export const SOURCE_NAME = { fred: 'FRED (St. Louis Fed)', eurostat: 'Eurostat', ecb: 'ECB Data Portal', typed: 'Typed in the admin' };
