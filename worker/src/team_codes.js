// Club codes for alert payloads — the same table as app.js TEAM_CODES (kept in
// step by test/rounds_slots.test.mjs), with the same initials fallback.
export const TEAM_CODES = {
  "Arsenal": "ARS",
  "Aston Villa": "AVL",
  "AFC Bournemouth": "BOU",
  "Brentford": "BRE",
  "Brighton & Hove Albion": "BHA",
  "Chelsea": "CHE",
  "Coventry City": "COV",
  "Crystal Palace": "CRY",
  "Everton": "EVE",
  "Fulham": "FUL",
  "Hull City": "HUL",
  "Ipswich Town": "IPS",
  "Leeds United": "LEE",
  "Liverpool": "LIV",
  "Manchester City": "MCI",
  "Manchester United": "MUN",
  "Newcastle United": "NEW",
  "Nottingham Forest": "NFO",
  "Sunderland": "SUN",
  "Tottenham Hotspur": "TOT",
  // EFL Championship 2026/27.
  "Birmingham City": "BIR",
  "Blackburn Rovers": "BLB",
  "Bolton Wanderers": "BOL",
  "Bristol City": "BRC",
  "Burnley": "BUR",
  "Cardiff City": "CAR",
  "Charlton Athletic": "CHA",
  "Derby County": "DER",
  "Lincoln City": "LIN",
  "Middlesbrough": "MID",
  "Millwall": "MIL",
  "Norwich City": "NOR",
  "Portsmouth": "POR",
  "Preston North End": "PNE",
  "Queens Park Rangers": "QPR",
  "Sheffield United": "SHU",
  "Southampton": "SOU",
  "Stoke City": "STK",
  "Swansea City": "SWA",
  "Watford": "WAT",
  "West Bromwich Albion": "WBA",
  "West Ham United": "WHU",
  "Wolverhampton Wanderers": "WOL",
  "Wrexham": "WRE",
};

export function teamCode(name) {
  if (TEAM_CODES[name]) return TEAM_CODES[name];
  const words = String(name || "?").trim().split(/\s+/).filter(Boolean);
  if (!words.length) return "?";
  if (words.length === 1) return words[0].slice(0, 3).toUpperCase();
  return words.map((word) => word[0]).join("").slice(0, 3).toUpperCase();
}
