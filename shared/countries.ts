/**
 * Countries for the waitlist form, as ISO 3166-1 alpha-2 codes. Names come
 * from the browser or Node (Intl.DisplayNames), so the list stays short.
 * Ghana is the default and is listed first; the rest are A–Z.
 */

export const DEFAULT_COUNTRY = 'GH';

const CODES = (
  'AF AX AL DZ AS AD AO AI AQ AG AR AM AW AU AT AZ BS BH BD BB BY BE BZ BJ BM BT BO BQ BA BW BV BR IO BN BG BF BI CV KH CM CA KY CF TD CL CN CX CC CO KM CG CD CK CR CI HR CU CW CY CZ '
  + 'DK DJ DM DO EC EG SV GQ ER EE SZ ET FK FO FJ FI FR GF PF TF GA GM GE DE GH GI GR GL GD GP GU GT GG GN GW GY HT HM VA HN HK HU IS IN ID IR IQ IE IM IL IT JM JP JE JO KZ KE KI KP KR KW KG '
  + 'LA LV LB LS LR LY LI LT LU MO MG MW MY MV ML MT MH MQ MR MU YT MX FM MD MC MN ME MS MA MZ MM NA NR NP NL NC NZ NI NE NG NU NF MK MP NO OM PK PW PS PA PG PY PE PH PN PL PT PR QA RE RO RU RW '
  + 'BL SH KN LC MF PM VC WS SM ST SA SN RS SC SL SG SX SK SI SB SO ZA GS SS ES LK SD SR SJ SE CH SY TW TJ TZ TH TL TG TK TO TT TN TR TM TC TV UG UA AE GB US UM UY UZ VU VE VN VG VI WF EH YE ZM ZW XK'
).split(' ');

const COUNTRY_CODES = new Set(CODES);
export const isCountry = (value: unknown): value is string => typeof value === 'string' && COUNTRY_CODES.has(value);

let names: Intl.DisplayNames | null | undefined;
/** "Ghana" for "GH". Falls back to the code where Intl.DisplayNames is missing. */
export function countryName(code: string): string {
  if (names === undefined) {
    try {
      names = new Intl.DisplayNames(['en-GB'], { type: 'region' });
    } catch {
      names = null;
    }
  }
  if (code === 'XK') return 'Kosovo';
  return names?.of(code) ?? code;
}

/** Ghana first, then every other country by name. */
export function countryOptions(): { code: string; name: string }[] {
  const rest = CODES.filter((code) => code !== DEFAULT_COUNTRY)
    .map((code) => ({ code, name: countryName(code) }))
    .sort((a, b) => a.name.localeCompare(b.name, 'en-GB'));
  return [{ code: DEFAULT_COUNTRY, name: countryName(DEFAULT_COUNTRY) }, ...rest];
}

/* ── Phone numbers: a country code, then the number without its first 0 ─── */

/** International calling codes (ITU E.164). Countries that share +1 or +7 add their area code to the number. */
const DIAL: Record<string, string> = Object.fromEntries(
  (
    'AF93 AX358 AL355 DZ213 AS1 AD376 AO244 AI1 AQ672 AG1 AR54 AM374 AW297 AU61 AT43 AZ994 BS1 BH973 BD880 BB1 BY375 BE32 BZ501 BJ229 BM1 BT975 BO591 BQ599 BA387 BW267 BV47 BR55 IO246 '
    + 'BN673 BG359 BF226 BI257 CV238 KH855 CM237 CA1 KY1 CF236 TD235 CL56 CN86 CX61 CC61 CO57 KM269 CG242 CD243 CK682 CR506 CI225 HR385 CU53 CW599 CY357 CZ420 DK45 DJ253 DM1 DO1 '
    + 'EC593 EG20 SV503 GQ240 ER291 EE372 SZ268 ET251 FK500 FO298 FJ679 FI358 FR33 GF594 PF689 TF262 GA241 GM220 GE995 DE49 GH233 GI350 GR30 GL299 GD1 GP590 GU1 GT502 GG44 GN224 '
    + 'GW245 GY592 HT509 HM672 VA39 HN504 HK852 HU36 IS354 IN91 ID62 IR98 IQ964 IE353 IM44 IL972 IT39 JM1 JP81 JE44 JO962 KZ7 KE254 KI686 KP850 KR82 KW965 KG996 LA856 LV371 LB961 '
    + 'LS266 LR231 LY218 LI423 LT370 LU352 MO853 MG261 MW265 MY60 MV960 ML223 MT356 MH692 MQ596 MR222 MU230 YT262 MX52 FM691 MD373 MC377 MN976 ME382 MS1 MA212 MZ258 MM95 NA264 '
    + 'NR674 NP977 NL31 NC687 NZ64 NI505 NE227 NG234 NU683 NF672 MK389 MP1 NO47 OM968 PK92 PW680 PS970 PA507 PG675 PY595 PE51 PH63 PN64 PL48 PT351 PR1 QA974 RE262 RO40 RU7 RW250 '
    + 'BL590 SH290 KN1 LC1 MF590 PM508 VC1 WS685 SM378 ST239 SA966 SN221 RS381 SC248 SL232 SG65 SX1 SK421 SI386 SB677 SO252 ZA27 GS500 SS211 ES34 LK94 SD249 SR597 SJ47 SE46 CH41 '
    + 'SY963 TW886 TJ992 TZ255 TH66 TL670 TG228 TK690 TO676 TT1 TN216 TR90 TM993 TC1 TV688 UG256 UA380 AE971 GB44 US1 UM1 UY598 UZ998 VU678 VE58 VN84 VG1 VI1 WF681 EH212 YE967 '
    + 'ZM260 ZW263 XK383'
  ).split(' ').map((pair) => [pair.slice(0, 2), pair.slice(2)]),
);

/** Where the leading 0 is part of the number itself, so it stays. */
const KEEPS_ZERO = new Set(['CI', 'IT', 'SM', 'VA']);

/** "233" for "GH". */
export const dialCode = (code: string): string => DIAL[code] ?? DIAL[DEFAULT_COUNTRY];

/** 🇬🇭 for "GH" (shows as two letters where the system has no flag emoji). */
export const flag = (code: string): string => String.fromCodePoint(...[...code.toUpperCase()].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65));

/** Digits only, without the first 0 (where the country drops it). "024 123 4567" → "241234567". */
export function nationalDigits(code: string, value: string): string {
  const digits = value.replace(/\D/g, '');
  return KEEPS_ZERO.has(code) ? digits : digits.replace(/^0+/, '');
}

/** As someone types: keeps their spacing but drops a first 0 (where the country drops it). */
export const dropFirstZero = (code: string, value: string): string => (KEEPS_ZERO.has(code) ? value : value.replace(/^[\s0]+/, ''));

/**
 * "+233 241234567" from Ghana and "024 123 4567", or null if it can't be a
 * number. Ghana's numbers are 9 digits after the 0; elsewhere 4 to 14 digits,
 * 15 at most with the code (E.164).
 */
export function toInternational(code: string, value: string): string | null {
  if (!DIAL[code]) return null;
  const number = nationalDigits(code, value);
  const dial = dialCode(code);
  if (code === 'GH' ? number.length !== 9 : number.length < 4 || number.length > 14 || dial.length + number.length > 15) return null;
  return `+${dial} ${number}`;
}

/** The usual country for a code several share (+44 is the UK before Guernsey). */
const MAIN: Record<string, string> = { 1: 'US', 7: 'RU', 39: 'IT', 44: 'GB', 47: 'NO', 61: 'AU', 64: 'NZ', 212: 'MA', 262: 'RE', 358: 'FI', 590: 'GP', 599: 'CW', 672: 'NF' };

/**
 * For a number typed or pasted with its code ("+234 803…", "00233…"): the
 * country and the rest. `prefer` breaks ties between countries sharing a code.
 */
export function splitInternational(value: string, prefer = DEFAULT_COUNTRY): { code: string; number: string } | null {
  const trimmed = value.trim();
  if (!/^(\+|00)/.test(trimmed)) return null;
  const digits = trimmed.replace(/\D/g, '').slice(trimmed.startsWith('00') ? 2 : 0);
  for (let length = 3; length >= 1; length--) {
    const dial = digits.slice(0, length);
    const matches = CODES.filter((code) => DIAL[code] === dial);
    if (matches.length) return { code: matches.includes(prefer) ? prefer : MAIN[dial] ?? matches[0], number: digits.slice(length) };
  }
  return null;
}

/** Codes for the phone picker: Ghana first, then A–Z by country. */
export function dialOptions(): { code: string; name: string; dial: string }[] {
  return countryOptions().map(({ code, name }) => ({ code, name, dial: dialCode(code) }));
}
