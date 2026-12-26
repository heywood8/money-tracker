/**
 * Whose currency is spent where, for the first launch's guess (utils/deviceLocale.js).
 * Only the currencies the app has. A wrong guess is one tap away from the right one.
 */

/** IANA time zones. Said most precisely: the phone's language and region often are not. */
export const CURRENCY_ZONES = {
  USD: [
    'America/New_York', 'America/Detroit', 'America/Chicago', 'America/Denver', 'America/Phoenix',
    'America/Los_Angeles', 'America/Anchorage', 'America/Boise', 'America/Juneau', 'America/Sitka',
    'America/Nome', 'America/Adak', 'America/Menominee', 'America/Indiana/Indianapolis', 'America/Indianapolis',
    'America/Kentucky/Louisville', 'Pacific/Honolulu', 'America/Puerto_Rico', 'America/El_Salvador',
    'America/Guayaquil', 'America/Panama',
  ],
  EUR: [
    'Europe/Berlin', 'Europe/Paris', 'Europe/Madrid', 'Europe/Rome', 'Europe/Amsterdam', 'Europe/Brussels',
    'Europe/Vienna', 'Europe/Dublin', 'Europe/Lisbon', 'Europe/Athens', 'Europe/Helsinki', 'Europe/Vilnius',
    'Europe/Riga', 'Europe/Tallinn', 'Europe/Bratislava', 'Europe/Ljubljana', 'Europe/Luxembourg',
    'Europe/Malta', 'Europe/Zagreb', 'Europe/Sofia', 'Europe/Podgorica', 'Atlantic/Canary',
    'Atlantic/Madeira', 'Atlantic/Azores', 'Africa/Ceuta', 'Asia/Nicosia',
  ],
  GBP: ['Europe/London', 'Europe/Belfast', 'Europe/Jersey', 'Europe/Guernsey', 'Europe/Isle_of_Man'],
  CHF: ['Europe/Zurich', 'Europe/Vaduz'],
  SEK: ['Europe/Stockholm'],
  NOK: ['Europe/Oslo'],
  RUB: [
    'Europe/Moscow', 'Europe/Kaliningrad', 'Europe/Samara', 'Europe/Saratov', 'Europe/Volgograd',
    'Europe/Astrakhan', 'Europe/Ulyanovsk', 'Europe/Kirov', 'Asia/Yekaterinburg', 'Asia/Omsk',
    'Asia/Novosibirsk', 'Asia/Barnaul', 'Asia/Tomsk', 'Asia/Novokuznetsk', 'Asia/Krasnoyarsk',
    'Asia/Irkutsk', 'Asia/Chita', 'Asia/Yakutsk', 'Asia/Vladivostok', 'Asia/Magadan', 'Asia/Sakhalin',
    'Asia/Kamchatka', 'Asia/Anadyr',
  ],
  AMD: ['Asia/Yerevan'],
  GEL: ['Asia/Tbilisi'],
  TRY: ['Europe/Istanbul', 'Asia/Istanbul'],
  JPY: ['Asia/Tokyo'],
  KRW: ['Asia/Seoul'],
  CNY: ['Asia/Shanghai', 'Asia/Urumqi', 'Asia/Chongqing', 'Asia/Harbin'],
  HKD: ['Asia/Hong_Kong'],
  SGD: ['Asia/Singapore'],
  THB: ['Asia/Bangkok'],
  INR: ['Asia/Kolkata', 'Asia/Calcutta'],
  AUD: [
    'Australia/Sydney', 'Australia/Melbourne', 'Australia/Brisbane', 'Australia/Perth', 'Australia/Adelaide',
    'Australia/Hobart', 'Australia/Darwin', 'Australia/Canberra',
  ],
  NZD: ['Pacific/Auckland', 'Pacific/Chatham'],
  CAD: [
    'America/Toronto', 'America/Vancouver', 'America/Montreal', 'America/Edmonton', 'America/Winnipeg',
    'America/Halifax', 'America/St_Johns', 'America/Regina', 'America/Moncton', 'America/Whitehorse',
  ],
  MXN: [
    'America/Mexico_City', 'America/Cancun', 'America/Merida', 'America/Monterrey', 'America/Mazatlan',
    'America/Chihuahua', 'America/Ciudad_Juarez', 'America/Hermosillo', 'America/Tijuana',
  ],
  BRL: [
    'America/Sao_Paulo', 'America/Bahia', 'America/Fortaleza', 'America/Recife', 'America/Manaus',
    'America/Belem', 'America/Cuiaba', 'America/Campo_Grande', 'America/Porto_Velho', 'America/Boa_Vista',
    'America/Maceio', 'America/Rio_Branco',
  ],
  ZAR: ['Africa/Johannesburg'],
};

/** ISO 3166 countries, where the time zone says nothing. */
export const REGION_CURRENCY = {
  US: 'USD', PR: 'USD', EC: 'USD', SV: 'USD', PA: 'USD',
  AT: 'EUR', BE: 'EUR', BG: 'EUR', CY: 'EUR', DE: 'EUR', EE: 'EUR', ES: 'EUR', FI: 'EUR', FR: 'EUR',
  GR: 'EUR', HR: 'EUR', IE: 'EUR', IT: 'EUR', LT: 'EUR', LU: 'EUR', LV: 'EUR', ME: 'EUR', MT: 'EUR',
  NL: 'EUR', PT: 'EUR', SI: 'EUR', SK: 'EUR',
  GB: 'GBP', CH: 'CHF', LI: 'CHF', SE: 'SEK', NO: 'NOK', RU: 'RUB', AM: 'AMD', GE: 'GEL', TR: 'TRY',
  JP: 'JPY', KR: 'KRW', CN: 'CNY', HK: 'HKD', SG: 'SGD', TH: 'THB', IN: 'INR',
  AU: 'AUD', NZ: 'NZD', CA: 'CAD', MX: 'MXN', BR: 'BRL', ZA: 'ZAR',
};

/** The app's own languages, when the phone names no country either. */
export const LANGUAGE_CURRENCY = {
  en: 'USD', it: 'EUR', ru: 'RUB', es: 'EUR', fr: 'EUR', zh: 'CNY', de: 'EUR', hy: 'AMD', ja: 'JPY', ko: 'KRW', pt: 'EUR',
};
