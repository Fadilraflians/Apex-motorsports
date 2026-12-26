/* Negara yang bisa dipilih untuk driver: kode tiga huruf seperti di papan nama balapan dan kode ISO dua huruf.
   Nama negara tidak disimpan di sini: browser sudah punya terjemahannya (Intl.DisplayNames).
   Urutan daftar = urutan gambar di public/flags.webp (dibuat dengan scripts/build_flags.mjs). */

const LIST =
  'AFG:AF ALB:AL ALG:DZ AND:AD ANG:AO ANT:AG ARG:AR ARM:AM ARU:AW ASA:AS AUS:AU AUT:AT AZE:AZ BAH:BS BAN:BD BAR:BB BDI:BI BEL:BE BEN:BJ BER:BM ' +
  'BHU:BT BIH:BA BIZ:BZ BLR:BY BOL:BO BOT:BW BRA:BR BRN:BH BRU:BN BUL:BG BUR:BF CAF:CF CAM:KH CAN:CA CAY:KY CGO:CG CHA:TD CHI:CL CHN:CN CIV:CI ' +
  'CMR:CM COD:CD COK:CK COL:CO COM:KM CPV:CV CRC:CR CRO:HR CUB:CU CYP:CY CZE:CZ DEN:DK DJI:DJ DMA:DM DOM:DO ECU:EC EGY:EG ERI:ER ESA:SV ESP:ES ' +
  'EST:EE ETH:ET FIJ:FJ FIN:FI FRA:FR FSM:FM GAB:GA GAM:GM GBR:GB GBS:GW GEO:GE GEQ:GQ GER:DE GHA:GH GRE:GR GRN:GD GUA:GT GUI:GN GUM:GU GUY:GY ' +
  'HAI:HT HKG:HK HON:HN HUN:HU INA:ID IND:IN IRI:IR IRL:IE IRQ:IQ ISL:IS ISR:IL ISV:VI ITA:IT IVB:VG JAM:JM JOR:JO JPN:JP KAZ:KZ KEN:KE KGZ:KG ' +
  'KIR:KI KOR:KR KOS:XK KSA:SA KUW:KW LAO:LA LAT:LV LBA:LY LBN:LB LBR:LR LCA:LC LES:LS LIE:LI LTU:LT LUX:LU MAC:MO MAD:MG MAR:MA MAS:MY MAW:MW ' +
  'MDA:MD MDV:MV MEX:MX MGL:MN MHL:MH MKD:MK MLI:ML MLT:MT MNE:ME MON:MC MOZ:MZ MRI:MU MTN:MR MYA:MM NAM:NA NCA:NI NED:NL NEP:NP NGA:NG NIG:NE ' +
  'NOR:NO NRU:NR NZL:NZ OMA:OM PAK:PK PAN:PA PAR:PY PER:PE PHI:PH PLE:PS PLW:PW PNG:PG POL:PL POR:PT PRK:KP PUR:PR QAT:QA ROU:RO RSA:ZA RUS:RU ' +
  'RWA:RW SAM:WS SEN:SN SEY:SC SGP:SG SKN:KN SLE:SL SLO:SI SMR:SM SOL:SB SOM:SO SRB:RS SRI:LK SSD:SS STP:ST SUD:SD SUI:CH SUR:SR SVK:SK SWE:SE ' +
  'SWZ:SZ SYR:SY TAN:TZ TGA:TO THA:TH TJK:TJ TKM:TM TLS:TL TOG:TG TPE:TW TTO:TT TUN:TN TUR:TR TUV:TV UAE:AE UGA:UG UKR:UA URU:UY USA:US UZB:UZ ' +
  'VAN:VU VAT:VA VEN:VE VIE:VN VIN:VC YEM:YE ZAM:ZM ZIM:ZW';

export type Country = { code: string; iso: string };
export const countries: Country[] = LIST.split(' ').map(item => ({ code: item.slice(0, 3), iso: item.slice(4) }));

/** Lembar bendera: kolom per baris, sama dengan scripts/build_flags.mjs. */
export const FLAG_COLUMNS = 15;
export const FLAG_ROWS = Math.ceil(countries.length / FLAG_COLUMNS);
const places = new Map(countries.map((country, index) => [country.code, index]));

export const isCountry = (code: unknown): code is string => typeof code === 'string' && places.has(code);
export const flagPlace = (code: string) => places.get(code) ?? -1;

const books = new Map<string, Map<string, string>>();
/** Nama negara dalam bahasa permainan, mis. countryName('GER', 'id') = Jerman. */
export function countryName(code: string, language: 'id' | 'en') {
  let book = books.get(language);
  if (!book) {
    book = new Map();
    let names: Intl.DisplayNames | null = null;
    try {
      names = new Intl.DisplayNames([language], { type: 'region' });
    } catch {
      // Browser sangat lama: pakai kodenya saja.
    }
    for (const country of countries) {
      // Buang keterangan panjang, mis. "Hong Kong DAK Tiongkok" atau "Myanmar (Burma)".
      const name = names?.of(country.iso) ?? country.code;
      book.set(country.code, SHORT[country.code]?.[language] ?? name.replace(/\s*\(.*\)$/, ''));
    }
    books.set(language, book);
  }
  return book.get(code) ?? code;
}

const SHORT: Record<string, { id: string; en: string }> = {
  HKG: { id: 'Hong Kong', en: 'Hong Kong' },
  MAC: { id: 'Makau', en: 'Macao' },
  PLE: { id: 'Palestina', en: 'Palestine' },
};
