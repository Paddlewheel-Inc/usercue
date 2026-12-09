const NAMES: readonly (readonly [zone: string, name: string])[] = [
  ["Etc/GMT+12", "International Date Line West"],
  ["Etc/GMT+11", "Coordinated Universal Time-11"],
  ["America/Adak", "Aleutian Islands"],
  ["Pacific/Honolulu", "Hawaii"],
  ["Pacific/Marquesas", "Marquesas Islands"],
  ["America/Anchorage", "Alaska"],
  ["Etc/GMT+9", "Coordinated Universal Time-09"],
  ["America/Tijuana", "Baja California"],
  ["Etc/GMT+8", "Coordinated Universal Time-08"],
  ["America/Los_Angeles", "Pacific Time (US & Canada)"],
  ["America/Phoenix", "Arizona"],
  ["America/Mazatlan", "Chihuahua, La Paz, Mazatlan"],
  ["America/Denver", "Mountain Time (US & Canada)"],
  ["America/Vancouver", "British Columbia"],
  ["America/Whitehorse", "Yukon"],
  ["America/Edmonton", "Alberta"],
  ["America/Guatemala", "Central America"],
  ["America/Chicago", "Central Time (US & Canada)"],
  ["Pacific/Easter", "Easter Island"],
  ["America/Mexico_City", "Guadalajara, Mexico City, Monterrey"],
  ["America/Regina", "Saskatchewan"],
  ["America/Winnipeg", "Manitoba"],
  ["America/Bogota", "Bogota, Lima, Quito, Rio Branco"],
  ["America/Cancun", "Chetumal"],
  ["America/New_York", "Eastern Time (US & Canada)"],
  ["America/Port-au-Prince", "Haiti"],
  ["America/Havana", "Havana"],
  ["America/Indiana/Indianapolis", "Indiana (East)"],
  ["America/Grand_Turk", "Turks and Caicos"],
  ["America/Asuncion", "Asuncion"],
  ["America/Halifax", "Atlantic Time (Canada)"],
  ["America/Caracas", "Caracas"],
  ["America/Cuiaba", "Cuiaba"],
  ["America/La_Paz", "Georgetown, La Paz, Manaus, San Juan"],
  ["America/Santiago", "Santiago"],
  ["America/St_Johns", "Newfoundland"],
  ["America/Araguaina", "Araguaina"],
  ["America/Sao_Paulo", "Brasilia"],
  ["America/Cayenne", "Cayenne, Fortaleza"],
  ["America/Argentina/Buenos_Aires", "City of Buenos Aires"],
  ["America/Nuuk", "Greenland"],
  ["America/Montevideo", "Montevideo"],
  ["America/Punta_Arenas", "Punta Arenas"],
  ["America/Miquelon", "Saint Pierre and Miquelon"],
  ["America/Bahia", "Salvador"],
  ["Etc/GMT+2", "Coordinated Universal Time-02"],
  ["Atlantic/Azores", "Azores"],
  ["Atlantic/Cape_Verde", "Cabo Verde Is."],
  ["Etc/UTC", "Coordinated Universal Time"],
  ["Europe/London", "Greenwich Mean Time, Dublin, Edinburgh, Lisbon, London"],
  ["Atlantic/Reykjavik", "Monrovia, Reykjavik"],
  ["Africa/Sao_Tome", "Sao Tome"],
  ["Africa/Casablanca", "Casablanca"],
  ["Europe/Berlin", "Amsterdam, Berlin, Bern, Rome, Stockholm, Vienna"],
  ["Europe/Budapest", "Belgrade, Bratislava, Budapest, Ljubljana, Prague"],
  ["Europe/Paris", "Brussels, Copenhagen, Madrid, Paris"],
  ["Europe/Warsaw", "Sarajevo, Skopje, Warsaw, Zagreb"],
  ["Africa/Lagos", "West Central Africa"],
  ["Asia/Amman", "Amman"],
  ["Europe/Bucharest", "Athens, Bucharest"],
  ["Asia/Beirut", "Beirut"],
  ["Africa/Cairo", "Cairo"],
  ["Europe/Chisinau", "Chisinau"],
  ["Asia/Damascus", "Damascus"],
  ["Asia/Hebron", "Gaza, Hebron"],
  ["Africa/Johannesburg", "Harare, Pretoria"],
  ["Europe/Kyiv", "Helsinki, Kyiv, Riga, Sofia, Tallinn, Vilnius"],
  ["Asia/Jerusalem", "Jerusalem"],
  ["Africa/Juba", "Juba"],
  ["Europe/Kaliningrad", "Kaliningrad"],
  ["Africa/Khartoum", "Khartoum"],
  ["Africa/Tripoli", "Tripoli"],
  ["Africa/Windhoek", "Windhoek"],
  ["Asia/Baghdad", "Baghdad"],
  ["Europe/Istanbul", "Istanbul"],
  ["Asia/Riyadh", "Kuwait, Riyadh"],
  ["Europe/Minsk", "Minsk"],
  ["Europe/Moscow", "Moscow, St. Petersburg"],
  ["Africa/Nairobi", "Nairobi"],
  ["Asia/Tehran", "Tehran"],
  ["Asia/Dubai", "Abu Dhabi, Muscat"],
  ["Europe/Astrakhan", "Astrakhan, Ulyanovsk"],
  ["Asia/Baku", "Baku"],
  ["Europe/Samara", "Izhevsk, Samara"],
  ["Indian/Mauritius", "Port Louis"],
  ["Europe/Saratov", "Saratov"],
  ["Asia/Tbilisi", "Tbilisi"],
  ["Europe/Volgograd", "Volgograd"],
  ["Asia/Yerevan", "Yerevan"],
  ["Asia/Kabul", "Kabul"],
  ["Asia/Tashkent", "Ashgabat, Tashkent"],
  ["Asia/Yekaterinburg", "Ekaterinburg"],
  ["Asia/Karachi", "Islamabad, Karachi"],
  ["Asia/Qyzylorda", "Qyzylorda"],
  ["Asia/Kolkata", "Chennai, Kolkata, Mumbai, New Delhi"],
  ["Asia/Colombo", "Sri Jayawardenepura"],
  ["Asia/Kathmandu", "Kathmandu"],
  ["Asia/Dhaka", "Dhaka"],
  ["Asia/Omsk", "Omsk"],
  ["Asia/Yangon", "Yangon (Rangoon)"],
  ["Asia/Bangkok", "Bangkok, Hanoi, Jakarta"],
  ["Asia/Barnaul", "Barnaul, Gorno-Altaysk"],
  ["Asia/Hovd", "Hovd"],
  ["Asia/Krasnoyarsk", "Krasnoyarsk"],
  ["Asia/Novosibirsk", "Novosibirsk"],
  ["Asia/Tomsk", "Tomsk"],
  ["Asia/Shanghai", "Beijing, Chongqing, Hong Kong, Urumqi"],
  ["Asia/Irkutsk", "Irkutsk"],
  ["Asia/Singapore", "Kuala Lumpur, Singapore"],
  ["Australia/Perth", "Perth"],
  ["Asia/Taipei", "Taipei"],
  ["Asia/Ulaanbaatar", "Ulaanbaatar"],
  ["Australia/Eucla", "Eucla"],
  ["Asia/Chita", "Chita"],
  ["Asia/Tokyo", "Osaka, Sapporo, Tokyo"],
  ["Asia/Pyongyang", "Pyongyang"],
  ["Asia/Seoul", "Seoul"],
  ["Asia/Yakutsk", "Yakutsk"],
  ["Australia/Adelaide", "Adelaide"],
  ["Australia/Darwin", "Darwin"],
  ["Australia/Brisbane", "Brisbane"],
  ["Australia/Sydney", "Canberra, Melbourne, Sydney"],
  ["Pacific/Port_Moresby", "Guam, Port Moresby"],
  ["Australia/Hobart", "Hobart"],
  ["Asia/Vladivostok", "Vladivostok"],
  ["Australia/Lord_Howe", "Lord Howe Island"],
  ["Pacific/Bougainville", "Bougainville Island"],
  ["Asia/Srednekolymsk", "Chokurdakh"],
  ["Asia/Magadan", "Magadan"],
  ["Pacific/Norfolk", "Norfolk Island"],
  ["Asia/Sakhalin", "Sakhalin"],
  ["Pacific/Guadalcanal", "Solomon Is., New Caledonia"],
  ["Asia/Kamchatka", "Anadyr, Petropavlovsk-Kamchatsky"],
  ["Pacific/Auckland", "Auckland, Wellington"],
  ["Etc/GMT-12", "Coordinated Universal Time+12"],
  ["Pacific/Fiji", "Fiji"],
  ["Pacific/Chatham", "Chatham Islands"],
  ["Etc/GMT-13", "Coordinated Universal Time+13"],
  ["Pacific/Tongatapu", "Nuku'alofa"],
  ["Pacific/Apia", "Samoa"],
  ["Pacific/Kiritimati", "Kiritimati Island"],
  ["Asia/Bishkek", "Bishkek"],
];

const ALIASES = new Map([
  ["America/Indianapolis", "America/Indiana/Indianapolis"],
  ["America/Buenos_Aires", "America/Argentina/Buenos_Aires"],
  ["America/Godthab", "America/Nuuk"],
  ["Europe/Kiev", "Europe/Kyiv"],
  ["Asia/Calcutta", "Asia/Kolkata"],
  ["Asia/Katmandu", "Asia/Kathmandu"],
  ["Asia/Rangoon", "Asia/Yangon"],
  ["UTC", "Etc/UTC"],
]);

const NAME_BY_ZONE = new Map(NAMES);

type ZoneOption = { value: string; label: string; offset: number };

let listed: ZoneOption[] | null = null;

function offsetAt(zone: string, at: number): number | null {
  try {
    const name = new Intl.DateTimeFormat("en-GB", { timeZone: zone, timeZoneName: "longOffset" })
      .formatToParts(at)
      .find((part) => part.type === "timeZoneName")?.value;
    const match = /^GMT(?:([+-])(\d\d):(\d\d))?$/.exec(name ?? "");
    if (!match) return null;
    const minutes = Number(match[2] ?? 0) * 60 + Number(match[3] ?? 0);
    return match[1] === "-" ? -minutes : minutes;
  } catch {
    return null;
  }
}

function standardOffset(zone: string): number | null {
  const year = new Date().getUTCFullYear();
  const january = offsetAt(zone, Date.UTC(year, 0, 1));
  const july = offsetAt(zone, Date.UTC(year, 6, 1));
  if (january === null || july === null) return null;
  return Math.min(january, july);
}

function formatOffset(minutes: number): string {
  const sign = minutes < 0 ? "-" : "+";
  const hours = String(Math.floor(Math.abs(minutes) / 60)).padStart(2, "0");
  const rest = String(Math.abs(minutes) % 60).padStart(2, "0");
  return `(GMT${sign}${hours}:${rest})`;
}

function option(zone: string): ZoneOption {
  const offset = standardOffset(zone);
  if (offset === null) return { value: zone, label: zone, offset: Number.POSITIVE_INFINITY };
  const name =
    NAME_BY_ZONE.get(ALIASES.get(zone) ?? zone) ??
    (zone.split("/").at(-1) ?? zone).replaceAll("_", " ");
  return { value: zone, label: `${formatOffset(offset)} ${name}`, offset };
}

export function timeZoneLabel(zone: string): string {
  return option(zone).label;
}

export function timeZoneOptions(current: string): { value: string; label: string }[] {
  listed ??= NAMES.map(([zone]) => option(zone)).filter((entry) => Number.isFinite(entry.offset));
  const canonical = ALIASES.get(current) ?? current;
  const all = listed.some((entry) => entry.value === canonical)
    ? listed.map((entry) => (entry.value === canonical ? { ...entry, value: current } : entry))
    : [...listed, option(current)];
  return [...all].sort((a, b) => a.offset - b.offset).map(({ value, label }) => ({ value, label }));
}
