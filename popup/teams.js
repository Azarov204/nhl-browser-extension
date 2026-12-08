// Full team names and brand colours (primary first). The NHL API doesn't provide
// either, so they're kept here. Colours are listed in brand order; popup.js skips
// any that don't stand out against the popup background or the other team.
"use strict";

const NHL_TEAMS = {
  ANA: { name: "Anaheim Ducks",         colors: ["#FC4C02", "#B9975B", "#000000"] },
  BOS: { name: "Boston Bruins",         colors: ["#000000", "#FFB81C", "#FFFFFF"] },
  BUF: { name: "Buffalo Sabres",        colors: ["#003087", "#FFB81C", "#FFFFFF"] },
  CGY: { name: "Calgary Flames",        colors: ["#C8102E", "#F1BE48", "#111111"] },
  CAR: { name: "Carolina Hurricanes",   colors: ["#CE1126", "#000000", "#A2AAAD"] },
  CHI: { name: "Chicago Blackhawks",    colors: ["#CF0A2C", "#000000", "#FF671F"] },
  COL: { name: "Colorado Avalanche",    colors: ["#6F263D", "#236192", "#A2AAAD"] },
  CBJ: { name: "Columbus Blue Jackets", colors: ["#002654", "#CE1126", "#A4A9AD"] },
  DAL: { name: "Dallas Stars",          colors: ["#006847", "#8F8F8C", "#111111", "#FFFFFF"] },
  DET: { name: "Detroit Red Wings",     colors: ["#CE1126", "#FFFFFF"] },
  EDM: { name: "Edmonton Oilers",       colors: ["#041E42", "#FF4C00", "#FFFFFF"] },
  FLA: { name: "Florida Panthers",      colors: ["#C8102E", "#041E42", "#B9975B"] },
  LAK: { name: "Los Angeles Kings",     colors: ["#111111", "#A2AAAD", "#FFFFFF"] },
  MIN: { name: "Minnesota Wild",        colors: ["#154734", "#A6192E", "#DDCBA4"] },
  MTL: { name: "Montréal Canadiens",    colors: ["#AF1E2D", "#192168", "#FFFFFF"] },
  NSH: { name: "Nashville Predators",   colors: ["#FFB81C", "#041E42", "#FFFFFF"] },
  NJD: { name: "New Jersey Devils",     colors: ["#CE1126", "#000000", "#FFFFFF"] },
  NYI: { name: "New York Islanders",    colors: ["#00539B", "#F47D30", "#FFFFFF"] },
  NYR: { name: "New York Rangers",      colors: ["#0038A8", "#CE1126", "#FFFFFF"] },
  OTT: { name: "Ottawa Senators",       colors: ["#DA1A32", "#000000", "#B79257"] },
  PHI: { name: "Philadelphia Flyers",   colors: ["#F74902", "#000000", "#FFFFFF"] },
  PIT: { name: "Pittsburgh Penguins",   colors: ["#000000", "#FCB514", "#CFC493"] },
  SJS: { name: "San Jose Sharks",       colors: ["#006D75", "#EA7200", "#000000"] },
  SEA: { name: "Seattle Kraken",        colors: ["#001628", "#99D9D9", "#E9072B"] },
  STL: { name: "St. Louis Blues",       colors: ["#002F87", "#FCB514", "#041E42"] },
  TBL: { name: "Tampa Bay Lightning",   colors: ["#002868", "#FFFFFF"] },
  TOR: { name: "Toronto Maple Leafs",   colors: ["#00205B", "#FFFFFF"] },
  UTA: { name: "Utah Mammoth",          colors: ["#010101", "#69B3E7", "#FFFFFF"] },
  VAN: { name: "Vancouver Canucks",     colors: ["#00205B", "#00843D", "#FFFFFF"] },
  VGK: { name: "Vegas Golden Knights",  colors: ["#B4975A", "#333F42", "#C8102E"] },
  WSH: { name: "Washington Capitals",   colors: ["#C8102E", "#041E42", "#FFFFFF"] },
  WPG: { name: "Winnipeg Jets",         colors: ["#041E42", "#004C97", "#AC162C"] },
};

// ---------- colour helpers ----------
function hexToRgb(hex) {
  const n = parseInt(hex.replace("#", ""), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function linear(c) {
  c /= 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

/** CIE76 colour difference in Lab space: < ~30 reads as "the same colour". */
function colorDistance(a, b) {
  const lab = (hex) => {
    const [r, g, bl] = hexToRgb(hex).map(linear);
    const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
    const x = f((0.4124 * r + 0.3576 * g + 0.1805 * bl) / 0.95047);
    const y = f(0.2126 * r + 0.7152 * g + 0.0722 * bl);
    const z = f((0.0193 * r + 0.1192 * g + 0.9505 * bl) / 1.08883);
    return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
  };
  const [l1, a1, b1] = lab(a);
  const [l2, a2, b2] = lab(b);
  return Math.hypot(l1 - l2, a1 - a2, b1 - b2);
}

/**
 * Bar colours for a matchup. Home gets its primary colour; away gets its primary,
 * or its next brand colour if the primaries look alike. Colours that would vanish
 * against the background (e.g. black in dark mode) are skipped. If the away team
 * has no usable distinct colour, a neutral fallback is used.
 */
function matchupColors(homeAbbrev, awayAbbrev, background, fallbacks) {
  const SIMILAR = 40;
  const visible = (c) => colorDistance(c, background) >= 25;
  const list = (abbrev) => (NHL_TEAMS[abbrev]?.colors || []).filter(visible);

  const home = list(homeAbbrev)[0] || fallbacks.home;
  const away = list(awayAbbrev).find((c) => colorDistance(c, home) >= SIMILAR) || fallbacks.away;
  return { home, away };
}
