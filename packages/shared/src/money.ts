/**
 * Countries and currencies.
 *
 * Amounts are stored as integers in the currency's *minor unit as Stripe expects it*:
 * - most currencies: 2 decimals (EUR 12.50 → 1250)
 * - zero-decimal currencies: whole units (GNF 50 000 → 50000, JPY 1 500 → 1500)
 * - three-decimal currencies: 3 decimals, last digit 0 (KWD 1.250 → 1250)
 *
 * `stripe: false` currencies can be shown and used for free events, but card payments aren't available in them.
 */

export interface CurrencyInfo {
  code: string;
  name: string;
  symbol?: string;
  /** Decimals in the stored amount (Stripe's exponent). */
  decimals: 0 | 2 | 3;
  stripe: boolean;
}

const ZERO = new Set(['BIF', 'CLP', 'DJF', 'GNF', 'JPY', 'KMF', 'KRW', 'MGA', 'PYG', 'RWF', 'UGX', 'VND', 'VUV', 'XAF', 'XOF', 'XPF']);
const THREE = new Set(['BHD', 'JOD', 'KWD', 'OMR', 'TND']);
/** Currencies Stripe can't charge in (shown for free events only). */
const NO_STRIPE = new Set(['BTN', 'CUP', 'ERN', 'IQD', 'IRR', 'KPW', 'LYD', 'MRU', 'SDG', 'SLL', 'SSP', 'SYP', 'TMT', 'VES', 'ZWL']);

const C = (code: string, name: string, symbol?: string): CurrencyInfo => ({
  code,
  name,
  symbol,
  decimals: ZERO.has(code) ? 0 : THREE.has(code) ? 3 : 2,
  stripe: !NO_STRIPE.has(code),
});

/** Active ISO 4217 currencies. */
export const CURRENCIES: readonly CurrencyInfo[] = [
  C('USD', 'US Dollar', '$'), C('EUR', 'Euro', '€'), C('GBP', 'British Pound', '£'), C('CAD', 'Canadian Dollar', 'CA$'), C('AUD', 'Australian Dollar', 'A$'),
  C('XOF', 'West African CFA Franc', 'CFA'), C('XAF', 'Central African CFA Franc', 'FCFA'), C('GNF', 'Guinean Franc', 'FG'), C('NGN', 'Nigerian Naira', '₦'), C('GHS', 'Ghanaian Cedi', 'GH₵'),
  C('AED', 'UAE Dirham'), C('AFN', 'Afghan Afghani'), C('ALL', 'Albanian Lek'), C('AMD', 'Armenian Dram'), C('ANG', 'Netherlands Antillean Guilder'), C('AOA', 'Angolan Kwanza'),
  C('ARS', 'Argentine Peso'), C('AWG', 'Aruban Florin'), C('AZN', 'Azerbaijani Manat'), C('BAM', 'Bosnia-Herzegovina Convertible Mark'), C('BBD', 'Barbadian Dollar'),
  C('BDT', 'Bangladeshi Taka'), C('BGN', 'Bulgarian Lev'), C('BHD', 'Bahraini Dinar'), C('BIF', 'Burundian Franc'), C('BMD', 'Bermudan Dollar'), C('BND', 'Brunei Dollar'),
  C('BOB', 'Bolivian Boliviano'), C('BRL', 'Brazilian Real', 'R$'), C('BSD', 'Bahamian Dollar'), C('BTN', 'Bhutanese Ngultrum'), C('BWP', 'Botswanan Pula'), C('BYN', 'Belarusian Ruble'),
  C('BZD', 'Belize Dollar'), C('CDF', 'Congolese Franc'), C('CHF', 'Swiss Franc'), C('CLP', 'Chilean Peso'), C('CNY', 'Chinese Yuan', '¥'), C('COP', 'Colombian Peso'),
  C('CRC', 'Costa Rican Colón'), C('CUP', 'Cuban Peso'), C('CVE', 'Cape Verdean Escudo'), C('CZK', 'Czech Koruna'), C('DJF', 'Djiboutian Franc'), C('DKK', 'Danish Krone'),
  C('DOP', 'Dominican Peso'), C('DZD', 'Algerian Dinar'), C('EGP', 'Egyptian Pound'), C('ERN', 'Eritrean Nakfa'), C('ETB', 'Ethiopian Birr'), C('FJD', 'Fijian Dollar'),
  C('FKP', 'Falkland Islands Pound'), C('GEL', 'Georgian Lari'), C('GIP', 'Gibraltar Pound'), C('GMD', 'Gambian Dalasi'), C('GTQ', 'Guatemalan Quetzal'), C('GYD', 'Guyanaese Dollar'),
  C('HKD', 'Hong Kong Dollar', 'HK$'), C('HNL', 'Honduran Lempira'), C('HTG', 'Haitian Gourde'), C('HUF', 'Hungarian Forint'), C('IDR', 'Indonesian Rupiah'), C('ILS', 'Israeli New Shekel', '₪'),
  C('INR', 'Indian Rupee', '₹'), C('IQD', 'Iraqi Dinar'), C('IRR', 'Iranian Rial'), C('ISK', 'Icelandic Króna'), C('JMD', 'Jamaican Dollar'), C('JOD', 'Jordanian Dinar'),
  C('JPY', 'Japanese Yen', '¥'), C('KES', 'Kenyan Shilling', 'KSh'), C('KGS', 'Kyrgystani Som'), C('KHR', 'Cambodian Riel'), C('KMF', 'Comorian Franc'), C('KPW', 'North Korean Won'),
  C('KRW', 'South Korean Won', '₩'), C('KWD', 'Kuwaiti Dinar'), C('KYD', 'Cayman Islands Dollar'), C('KZT', 'Kazakhstani Tenge'), C('LAK', 'Laotian Kip'), C('LBP', 'Lebanese Pound'),
  C('LKR', 'Sri Lankan Rupee'), C('LRD', 'Liberian Dollar'), C('LSL', 'Lesotho Loti'), C('LYD', 'Libyan Dinar'), C('MAD', 'Moroccan Dirham'), C('MDL', 'Moldovan Leu'),
  C('MGA', 'Malagasy Ariary'), C('MKD', 'Macedonian Denar'), C('MMK', 'Myanmar Kyat'), C('MNT', 'Mongolian Tugrik'), C('MOP', 'Macanese Pataca'), C('MRU', 'Mauritanian Ouguiya'),
  C('MUR', 'Mauritian Rupee'), C('MVR', 'Maldivian Rufiyaa'), C('MWK', 'Malawian Kwacha'), C('MXN', 'Mexican Peso', 'MX$'), C('MYR', 'Malaysian Ringgit'), C('MZN', 'Mozambican Metical'),
  C('NAD', 'Namibian Dollar'), C('NIO', 'Nicaraguan Córdoba'), C('NOK', 'Norwegian Krone'), C('NPR', 'Nepalese Rupee'), C('NZD', 'New Zealand Dollar', 'NZ$'), C('OMR', 'Omani Rial'),
  C('PAB', 'Panamanian Balboa'), C('PEN', 'Peruvian Sol'), C('PGK', 'Papua New Guinean Kina'), C('PHP', 'Philippine Peso', '₱'), C('PKR', 'Pakistani Rupee'), C('PLN', 'Polish Zloty'),
  C('PYG', 'Paraguayan Guarani'), C('QAR', 'Qatari Riyal'), C('RON', 'Romanian Leu'), C('RSD', 'Serbian Dinar'), C('RUB', 'Russian Ruble'), C('RWF', 'Rwandan Franc'),
  C('SAR', 'Saudi Riyal'), C('SBD', 'Solomon Islands Dollar'), C('SCR', 'Seychellois Rupee'), C('SDG', 'Sudanese Pound'), C('SEK', 'Swedish Krona'), C('SGD', 'Singapore Dollar'),
  C('SHP', 'St. Helena Pound'), C('SLE', 'Sierra Leonean Leone'), C('SOS', 'Somali Shilling'), C('SRD', 'Surinamese Dollar'), C('SSP', 'South Sudanese Pound'), C('STN', 'São Tomé & Príncipe Dobra'),
  C('SYP', 'Syrian Pound'), C('SZL', 'Swazi Lilangeni'), C('THB', 'Thai Baht', '฿'), C('TJS', 'Tajikistani Somoni'), C('TMT', 'Turkmenistani Manat'), C('TND', 'Tunisian Dinar'),
  C('TOP', 'Tongan Paʻanga'), C('TRY', 'Turkish Lira', '₺'), C('TTD', 'Trinidad & Tobago Dollar'), C('TWD', 'New Taiwan Dollar', 'NT$'), C('TZS', 'Tanzanian Shilling'), C('UAH', 'Ukrainian Hryvnia', '₴'),
  C('UGX', 'Ugandan Shilling'), C('UYU', 'Uruguayan Peso'), C('UZS', 'Uzbekistani Som'), C('VES', 'Venezuelan Bolívar'), C('VND', 'Vietnamese Dong', '₫'), C('VUV', 'Vanuatu Vatu'),
  C('WST', 'Samoan Tala'), C('XCD', 'East Caribbean Dollar', 'EC$'), C('XPF', 'CFP Franc'), C('YER', 'Yemeni Rial'), C('ZAR', 'South African Rand', 'R'), C('ZMW', 'Zambian Kwacha'),
  C('ZWL', 'Zimbabwean Dollar'),
];
const BY_CODE = new Map(CURRENCIES.map((c) => [c.code, c]));
export const CURRENCY_CODES = CURRENCIES.map((c) => c.code);
export const currencyInfo = (code: string): CurrencyInfo => BY_CODE.get(code?.toUpperCase()) ?? C(code?.toUpperCase() || 'USD', code);
export const currencyDecimals = (code: string) => currencyInfo(code).decimals;
export const isStripeCurrency = (code: string) => currencyInfo(code).stripe;

/** Stored integer → major units (number). */
export const fromMinor = (amount: number, currency: string) => amount / 10 ** currencyDecimals(currency);
/** Major units typed by a person ("12.50", "50 000", "12,5") → stored integer, or NaN. Three-decimal amounts end in 0 (Stripe). */
export function toMinor(input: string | number, currency: string): number {
  const d = currencyDecimals(currency);
  const s = typeof input === 'number' ? String(input) : input.trim().replace(/[\s  ']/g, '').replace(/,(?=\d{1,3}$)/, '.').replace(/,/g, '');
  if (!/^\d*(\.\d*)?$/.test(s) || s === '' || s === '.') return NaN;
  const v = Math.round(Number(s) * 10 ** d);
  return d === 3 ? Math.round(v / 10) * 10 : v;
}
/** Stored integer → the string to prefill an amount field with ("12.50", "50000"). */
export const minorToInput = (amount: number, currency: string) => fromMinor(amount, currency).toFixed(currencyDecimals(currency));

/* ---------------------------------------------------------------- Countries */

export interface CountryInfo {
  code: string;
  name: string;
  /** Default currency for events there. */
  currency: string;
}

const K = (code: string, name: string, currency: string): CountryInfo => ({ code, name, currency });

/** ISO 3166-1 countries and territories with their usual currency. */
export const COUNTRIES: readonly CountryInfo[] = [
  K('AF', 'Afghanistan', 'AFN'), K('AX', 'Åland Islands', 'EUR'), K('AL', 'Albania', 'ALL'), K('DZ', 'Algeria', 'DZD'), K('AS', 'American Samoa', 'USD'), K('AD', 'Andorra', 'EUR'),
  K('AO', 'Angola', 'AOA'), K('AI', 'Anguilla', 'XCD'), K('AG', 'Antigua & Barbuda', 'XCD'), K('AR', 'Argentina', 'ARS'), K('AM', 'Armenia', 'AMD'), K('AW', 'Aruba', 'AWG'),
  K('AU', 'Australia', 'AUD'), K('AT', 'Austria', 'EUR'), K('AZ', 'Azerbaijan', 'AZN'), K('BS', 'Bahamas', 'BSD'), K('BH', 'Bahrain', 'BHD'), K('BD', 'Bangladesh', 'BDT'),
  K('BB', 'Barbados', 'BBD'), K('BY', 'Belarus', 'BYN'), K('BE', 'Belgium', 'EUR'), K('BZ', 'Belize', 'BZD'), K('BJ', 'Benin', 'XOF'), K('BM', 'Bermuda', 'BMD'),
  K('BT', 'Bhutan', 'BTN'), K('BO', 'Bolivia', 'BOB'), K('BQ', 'Caribbean Netherlands', 'USD'), K('BA', 'Bosnia & Herzegovina', 'BAM'), K('BW', 'Botswana', 'BWP'), K('BR', 'Brazil', 'BRL'),
  K('IO', 'British Indian Ocean Territory', 'USD'), K('VG', 'British Virgin Islands', 'USD'), K('BN', 'Brunei', 'BND'), K('BG', 'Bulgaria', 'BGN'), K('BF', 'Burkina Faso', 'XOF'), K('BI', 'Burundi', 'BIF'),
  K('CV', 'Cape Verde', 'CVE'), K('KH', 'Cambodia', 'KHR'), K('CM', 'Cameroon', 'XAF'), K('CA', 'Canada', 'CAD'), K('KY', 'Cayman Islands', 'KYD'), K('CF', 'Central African Republic', 'XAF'),
  K('TD', 'Chad', 'XAF'), K('CL', 'Chile', 'CLP'), K('CN', 'China', 'CNY'), K('CX', 'Christmas Island', 'AUD'), K('CC', 'Cocos (Keeling) Islands', 'AUD'), K('CO', 'Colombia', 'COP'),
  K('KM', 'Comoros', 'KMF'), K('CG', 'Congo - Brazzaville', 'XAF'), K('CD', 'Congo - Kinshasa', 'CDF'), K('CK', 'Cook Islands', 'NZD'), K('CR', 'Costa Rica', 'CRC'), K('CI', 'Côte d’Ivoire', 'XOF'),
  K('HR', 'Croatia', 'EUR'), K('CU', 'Cuba', 'CUP'), K('CW', 'Curaçao', 'ANG'), K('CY', 'Cyprus', 'EUR'), K('CZ', 'Czechia', 'CZK'), K('DK', 'Denmark', 'DKK'),
  K('DJ', 'Djibouti', 'DJF'), K('DM', 'Dominica', 'XCD'), K('DO', 'Dominican Republic', 'DOP'), K('EC', 'Ecuador', 'USD'), K('EG', 'Egypt', 'EGP'), K('SV', 'El Salvador', 'USD'),
  K('GQ', 'Equatorial Guinea', 'XAF'), K('ER', 'Eritrea', 'ERN'), K('EE', 'Estonia', 'EUR'), K('SZ', 'Eswatini', 'SZL'), K('ET', 'Ethiopia', 'ETB'), K('FK', 'Falkland Islands', 'FKP'),
  K('FO', 'Faroe Islands', 'DKK'), K('FJ', 'Fiji', 'FJD'), K('FI', 'Finland', 'EUR'), K('FR', 'France', 'EUR'), K('GF', 'French Guiana', 'EUR'), K('PF', 'French Polynesia', 'XPF'),
  K('TF', 'French Southern Territories', 'EUR'), K('GA', 'Gabon', 'XAF'), K('GM', 'Gambia', 'GMD'), K('GE', 'Georgia', 'GEL'), K('DE', 'Germany', 'EUR'), K('GH', 'Ghana', 'GHS'),
  K('GI', 'Gibraltar', 'GIP'), K('GR', 'Greece', 'EUR'), K('GL', 'Greenland', 'DKK'), K('GD', 'Grenada', 'XCD'), K('GP', 'Guadeloupe', 'EUR'), K('GU', 'Guam', 'USD'),
  K('GT', 'Guatemala', 'GTQ'), K('GG', 'Guernsey', 'GBP'), K('GN', 'Guinea', 'GNF'), K('GW', 'Guinea-Bissau', 'XOF'), K('GY', 'Guyana', 'GYD'), K('HT', 'Haiti', 'HTG'),
  K('HN', 'Honduras', 'HNL'), K('HK', 'Hong Kong', 'HKD'), K('HU', 'Hungary', 'HUF'), K('IS', 'Iceland', 'ISK'), K('IN', 'India', 'INR'), K('ID', 'Indonesia', 'IDR'),
  K('IR', 'Iran', 'IRR'), K('IQ', 'Iraq', 'IQD'), K('IE', 'Ireland', 'EUR'), K('IM', 'Isle of Man', 'GBP'), K('IL', 'Israel', 'ILS'), K('IT', 'Italy', 'EUR'),
  K('JM', 'Jamaica', 'JMD'), K('JP', 'Japan', 'JPY'), K('JE', 'Jersey', 'GBP'), K('JO', 'Jordan', 'JOD'), K('KZ', 'Kazakhstan', 'KZT'), K('KE', 'Kenya', 'KES'),
  K('KI', 'Kiribati', 'AUD'), K('XK', 'Kosovo', 'EUR'), K('KW', 'Kuwait', 'KWD'), K('KG', 'Kyrgyzstan', 'KGS'), K('LA', 'Laos', 'LAK'), K('LV', 'Latvia', 'EUR'),
  K('LB', 'Lebanon', 'LBP'), K('LS', 'Lesotho', 'LSL'), K('LR', 'Liberia', 'LRD'), K('LY', 'Libya', 'LYD'), K('LI', 'Liechtenstein', 'CHF'), K('LT', 'Lithuania', 'EUR'),
  K('LU', 'Luxembourg', 'EUR'), K('MO', 'Macao', 'MOP'), K('MG', 'Madagascar', 'MGA'), K('MW', 'Malawi', 'MWK'), K('MY', 'Malaysia', 'MYR'), K('MV', 'Maldives', 'MVR'),
  K('ML', 'Mali', 'XOF'), K('MT', 'Malta', 'EUR'), K('MH', 'Marshall Islands', 'USD'), K('MQ', 'Martinique', 'EUR'), K('MR', 'Mauritania', 'MRU'), K('MU', 'Mauritius', 'MUR'),
  K('YT', 'Mayotte', 'EUR'), K('MX', 'Mexico', 'MXN'), K('FM', 'Micronesia', 'USD'), K('MD', 'Moldova', 'MDL'), K('MC', 'Monaco', 'EUR'), K('MN', 'Mongolia', 'MNT'),
  K('ME', 'Montenegro', 'EUR'), K('MS', 'Montserrat', 'XCD'), K('MA', 'Morocco', 'MAD'), K('MZ', 'Mozambique', 'MZN'), K('MM', 'Myanmar', 'MMK'), K('NA', 'Namibia', 'NAD'),
  K('NR', 'Nauru', 'AUD'), K('NP', 'Nepal', 'NPR'), K('NL', 'Netherlands', 'EUR'), K('NC', 'New Caledonia', 'XPF'), K('NZ', 'New Zealand', 'NZD'), K('NI', 'Nicaragua', 'NIO'),
  K('NE', 'Niger', 'XOF'), K('NG', 'Nigeria', 'NGN'), K('NU', 'Niue', 'NZD'), K('NF', 'Norfolk Island', 'AUD'), K('KP', 'North Korea', 'KPW'), K('MK', 'North Macedonia', 'MKD'),
  K('MP', 'Northern Mariana Islands', 'USD'), K('NO', 'Norway', 'NOK'), K('OM', 'Oman', 'OMR'), K('PK', 'Pakistan', 'PKR'), K('PW', 'Palau', 'USD'), K('PS', 'Palestine', 'ILS'),
  K('PA', 'Panama', 'PAB'), K('PG', 'Papua New Guinea', 'PGK'), K('PY', 'Paraguay', 'PYG'), K('PE', 'Peru', 'PEN'), K('PH', 'Philippines', 'PHP'), K('PN', 'Pitcairn Islands', 'NZD'),
  K('PL', 'Poland', 'PLN'), K('PT', 'Portugal', 'EUR'), K('PR', 'Puerto Rico', 'USD'), K('QA', 'Qatar', 'QAR'), K('RE', 'Réunion', 'EUR'), K('RO', 'Romania', 'RON'),
  K('RU', 'Russia', 'RUB'), K('RW', 'Rwanda', 'RWF'), K('WS', 'Samoa', 'WST'), K('SM', 'San Marino', 'EUR'), K('ST', 'São Tomé & Príncipe', 'STN'), K('SA', 'Saudi Arabia', 'SAR'),
  K('SN', 'Senegal', 'XOF'), K('RS', 'Serbia', 'RSD'), K('SC', 'Seychelles', 'SCR'), K('SL', 'Sierra Leone', 'SLE'), K('SG', 'Singapore', 'SGD'), K('SX', 'Sint Maarten', 'ANG'),
  K('SK', 'Slovakia', 'EUR'), K('SI', 'Slovenia', 'EUR'), K('SB', 'Solomon Islands', 'SBD'), K('SO', 'Somalia', 'SOS'), K('ZA', 'South Africa', 'ZAR'), K('GS', 'South Georgia & South Sandwich Islands', 'GBP'),
  K('KR', 'South Korea', 'KRW'), K('SS', 'South Sudan', 'SSP'), K('ES', 'Spain', 'EUR'), K('LK', 'Sri Lanka', 'LKR'), K('BL', 'St. Barthélemy', 'EUR'), K('SH', 'St. Helena', 'SHP'),
  K('KN', 'St. Kitts & Nevis', 'XCD'), K('LC', 'St. Lucia', 'XCD'), K('MF', 'St. Martin', 'EUR'), K('PM', 'St. Pierre & Miquelon', 'EUR'), K('VC', 'St. Vincent & Grenadines', 'XCD'), K('SD', 'Sudan', 'SDG'),
  K('SR', 'Suriname', 'SRD'), K('SJ', 'Svalbard & Jan Mayen', 'NOK'), K('SE', 'Sweden', 'SEK'), K('CH', 'Switzerland', 'CHF'), K('SY', 'Syria', 'SYP'), K('TW', 'Taiwan', 'TWD'),
  K('TJ', 'Tajikistan', 'TJS'), K('TZ', 'Tanzania', 'TZS'), K('TH', 'Thailand', 'THB'), K('TL', 'Timor-Leste', 'USD'), K('TG', 'Togo', 'XOF'), K('TK', 'Tokelau', 'NZD'),
  K('TO', 'Tonga', 'TOP'), K('TT', 'Trinidad & Tobago', 'TTD'), K('TN', 'Tunisia', 'TND'), K('TR', 'Türkiye', 'TRY'), K('TM', 'Turkmenistan', 'TMT'), K('TC', 'Turks & Caicos Islands', 'USD'),
  K('TV', 'Tuvalu', 'AUD'), K('UM', 'U.S. Outlying Islands', 'USD'), K('VI', 'U.S. Virgin Islands', 'USD'), K('UG', 'Uganda', 'UGX'), K('UA', 'Ukraine', 'UAH'), K('AE', 'United Arab Emirates', 'AED'),
  K('GB', 'United Kingdom', 'GBP'), K('US', 'United States', 'USD'), K('UY', 'Uruguay', 'UYU'), K('UZ', 'Uzbekistan', 'UZS'), K('VU', 'Vanuatu', 'VUV'), K('VA', 'Vatican City', 'EUR'),
  K('VE', 'Venezuela', 'VES'), K('VN', 'Vietnam', 'VND'), K('WF', 'Wallis & Futuna', 'XPF'), K('EH', 'Western Sahara', 'MAD'), K('YE', 'Yemen', 'YER'), K('ZM', 'Zambia', 'ZMW'),
  K('ZW', 'Zimbabwe', 'USD'),
];
const COUNTRY_BY_CODE = new Map(COUNTRIES.map((c) => [c.code, c]));
export const COUNTRY_CODES = COUNTRIES.map((c) => c.code);
export const countryInfo = (code?: string | null) => (code ? COUNTRY_BY_CODE.get(code.toUpperCase()) : undefined);
/** 🇬🇳 from "GN". */
export const countryFlag = (code: string) => (/^[A-Za-z]{2}$/.test(code) ? String.fromCodePoint(...[...code.toUpperCase()].map((ch) => 0x1f1e6 + ch.charCodeAt(0) - 65)) : '🏳️');

/** Localised country/currency names where the runtime has Intl.DisplayNames (browsers); English otherwise (Hermes). */
function displayName(type: 'region' | 'currency', code: string, lang: string, fallback: string) {
  try {
    const DN = (Intl as unknown as { DisplayNames?: new (l: string[], o: { type: string }) => { of(c: string): string | undefined } }).DisplayNames;
    if (DN && lang !== 'en') return new DN([lang], { type }).of(code) ?? fallback;
  } catch {
    /* unsupported */
  }
  return fallback;
}
export const countryName = (code: string, lang = 'en') => displayName('region', code, lang, countryInfo(code)?.name ?? code);
export const currencyName = (code: string, lang = 'en') => displayName('currency', code, lang, currencyInfo(code).name);
