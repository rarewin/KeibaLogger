// JRA Race Tracks Map
export const JRA_TRACKS: Record<string, string> = {
  "01": "札幌",
  "02": "函館",
  "03": "福島",
  "04": "新潟",
  "05": "東京",
  "06": "中山",
  "07": "中京",
  "08": "京都",
  "09": "阪神",
  "10": "小倉",
};

// NAR (地方競馬) Race Tracks Map
export const NAR_TRACKS: Record<string, string> = {
  "30": "門別",
  "31": "北見",
  "32": "岩見沢",
  "33": "帯広",
  "34": "旭川",
  "35": "盛岡",
  "36": "水沢",
  "37": "上山",
  "38": "三条",
  "39": "足利",
  "40": "宇都宮",
  "41": "高崎",
  "42": "浦和",
  "43": "船橋",
  "44": "大井",
  "45": "川崎",
  "46": "金沢",
  "47": "笠松",
  "48": "名古屋",
  "49": "紀三井寺",
  "50": "園田",
  "51": "姫路",
  "52": "益田",
  "53": "福山",
  "54": "高知",
  "55": "佐賀",
  "56": "荒尾",
  "57": "中津",
  "58": "札幌(地方)",
  "59": "函館(地方)",
  "60": "新潟(地方)",
  "61": "中京(地方)",
  "62": "春木",
  "63": "北見(地方)",
  "64": "岩見沢(地方)",
  "65": "ばんえい帯広",
};

// Confirmed Overseas Race Tracks Map (netkeiba 2-char alphanumeric codes)
export const OVERSEAS_TRACKS: Record<string, string> = {
  H1: "シャティン",
  H0: "ハッピーヴァレー",
  C8: "パリロンシャン",
  C4: "ドーヴィル",
  C5: "シャンティイ",
  J0: "メイダン",
  P0: "キングアブドゥルアジーズ",
  FP: "デルマー",
  F3: "サンタアニタパーク",
  F4: "チャーチルダウンズ",
  F5: "キーンランド",
  FE: "サラトガ",
  FC: "アケダクト",
  F7: "ガルフストリームパーク",
  A0: "アスコット",
  A1: "エプソム",
  A7: "ニューマーケット",
  AH: "ヨーク",
  G4: "フレミントン",
  G6: "コーフィールド",
  GE: "ランドウィック",
  E3: "ウッドバイン",
};

export const ALL_TRACKS: Record<string, string> = {
  ...OVERSEAS_TRACKS,
  ...NAR_TRACKS,
  ...JRA_TRACKS,
};

// Overseas track name alias groups (canonical name first, followed by aliases)
export const OVERSEAS_TRACK_ALIAS_GROUPS: readonly (readonly string[])[] = [
  ["シャティン", "沙田"],
  ["ハッピーヴァレー", "ハッピーバレー", "快活谷"],
  ["パリロンシャン", "ロンシャン"],
  ["ドーヴィル"],
  ["シャンティイ"],
  ["メイダン"],
  ["キングアブドゥルアジーズ", "キングアブドゥルアジズ", "リヤド"],
  ["デルマー"],
  ["サンタアニタパーク", "サンタアニタ"],
  ["チャーチルダウンズ"],
  ["キーンランド"],
  ["ベルモントパーク", "ベルモント"],
  ["サラトガ"],
  ["アケダクト"],
  ["ガルフストリームパーク"],
  ["アスコット"],
  ["ヨーク"],
  ["エプソム", "エプソムダウンズ"],
  ["ニューマーケット"],
  ["グッドウッド"],
  ["カラ"],
  ["レパーズタウン"],
  ["フレミントン"],
  ["ランドウィック", "ロイヤルランドウィック"],
  ["コーフィールド"],
  ["ムーニーバレー"],
  ["クランジ"],
  ["ウッドバイン"],
];

// Reverse map from track name (and aliases) to track code
export const TRACK_NAME_TO_CODE: Record<string, string> = {};
for (const [code, name] of Object.entries(OVERSEAS_TRACKS)) {
  TRACK_NAME_TO_CODE[name] = code;
}
for (const group of OVERSEAS_TRACK_ALIAS_GROUPS) {
  const matchedCode = group
    .map((alias) => TRACK_NAME_TO_CODE[alias])
    .find(Boolean);
  if (matchedCode) {
    for (const alias of group) {
      TRACK_NAME_TO_CODE[alias] = matchedCode;
    }
  }
}
for (const [code, name] of Object.entries(NAR_TRACKS)) {
  TRACK_NAME_TO_CODE[name] = code;
}
for (const [code, name] of Object.entries(JRA_TRACKS)) {
  TRACK_NAME_TO_CODE[name] = code;
}
TRACK_NAME_TO_CODE["帯広"] = "65";
TRACK_NAME_TO_CODE["帯広(ば)"] = "65";
TRACK_NAME_TO_CODE["ばんえい"] = "65";

export const SELECT_JRA_TRACKS: readonly string[] = [
  "東京",
  "中山",
  "京都",
  "阪神",
  "新潟",
  "中京",
  "小倉",
  "福島",
  "函館",
  "札幌",
];

export const SELECT_NAR_TRACKS: readonly string[] = [
  "大井",
  "川崎",
  "船橋",
  "浦和",
  "門別",
  "盛岡",
  "水沢",
  "金沢",
  "笠松",
  "名古屋",
  "園田",
  "姫路",
  "高知",
  "佐賀",
  "ばんえい帯広",
  "地方(他)",
];

export const SELECT_OVERSEAS_TRACKS: readonly string[] = [
  "シャティン",
  "ハッピーヴァレー",
  "パリロンシャン",
  "ドーヴィル",
  "シャンティイ",
  "メイダン",
  "キングアブドゥルアジーズ",
  "デルマー",
  "サンタアニタパーク",
  "チャーチルダウンズ",
  "キーンランド",
  "ベルモントパーク",
  "サラトガ",
  "アスコット",
  "ヨーク",
  "エプソム",
  "ニューマーケット",
  "カラ",
  "フレミントン",
  "ランドウィック",
  "コーフィールド",
  "クランジ",
  "海外(他)",
  "その他",
];

export const ALL_SELECT_TRACKS: ReadonlySet<string> = new Set([
  ...SELECT_JRA_TRACKS,
  ...SELECT_NAR_TRACKS,
  ...SELECT_OVERSEAS_TRACKS,
]);

const JRA_NAME_SET = new Set(Object.values(JRA_TRACKS));
const NAR_NAME_SET = new Set([
  ...Object.values(NAR_TRACKS),
  "帯広(ば)",
  "ばんえい",
  "地方(他)",
]);
const OVERSEAS_NAME_SET = new Set([
  ...Object.values(OVERSEAS_TRACKS),
  ...OVERSEAS_TRACK_ALIAS_GROUPS.flat(),
  "海外(他)",
]);

/**
 * Normalizes a track name by unifying Obihiro/Banei variants and removing the "競馬場" suffix.
 */
export function normalizeTrackName(track: string): string {
  const trimmed = (track || "").trim();
  if (trimmed.includes("帯広") || trimmed.includes("ばんえい")) {
    return "ばんえい帯広";
  }
  return trimmed.replace(/競馬場/g, "").trim();
}

/**
 * Resolves a netkeiba 2-character track code from a track name or alias.
 */
export function resolveTrackCode(trackName: string): string | undefined {
  const normalized = normalizeTrackName(trackName);
  return TRACK_NAME_TO_CODE[normalized];
}

/**
 * Returns search aliases for a track name so netkeiba headers can match variants (e.g. ロンシャン <-> パリロンシャン).
 */
export function getTrackSearchAliases(trackName: string): string[] {
  const normalized = normalizeTrackName(trackName);
  if (!normalized) return [];

  const aliases = new Set<string>([normalized]);
  if (normalized === "ばんえい帯広") {
    aliases.add("帯広(ば)");
    aliases.add("帯広");
  }
  for (const group of OVERSEAS_TRACK_ALIAS_GROUPS) {
    if (group.includes(normalized)) {
      for (const alias of group) {
        aliases.add(alias);
      }
    }
  }

  const code = TRACK_NAME_TO_CODE[normalized];
  if (code && ALL_TRACKS[code]) {
    aliases.add(ALL_TRACKS[code]);
  }

  return Array.from(aliases);
}

/**
 * Extracts a 12-character netkeiba race_id (digits or alphanumeric for overseas races) from a URL or ID string.
 */
export function extractRaceIdFromInput(input: string): string | null {
  const trimmed = (input || "").trim();
  if (!trimmed) return null;

  const queryMatch = trimmed.match(
    /race_id=(\d{4}[A-Za-z0-9]{8})(?![A-Za-z0-9])/i,
  );
  if (queryMatch) return queryMatch[1];

  const pathMatch = trimmed.match(
    /\/race\/(\d{4}[A-Za-z0-9]{8})(?![A-Za-z0-9])/i,
  );
  if (pathMatch) return pathMatch[1];

  const exactMatch = trimmed.match(/^(\d{4}[A-Za-z0-9]{8})$/);
  if (exactMatch) return exactMatch[1];

  return null;
}

/**
 * Returns true only for 2-digit NAR track codes (>= 30). Alphanumeric overseas codes return false.
 */
export function isNarTrackCode(trackCode: string): boolean {
  if (!trackCode) return false;
  if (NAR_TRACKS[trackCode]) return true;
  return /^\d{2}$/.test(trackCode) && Number(trackCode) >= 30;
}

/**
 * Determines whether a target URL or race_id belongs to NAR (nar.netkeiba.com).
 * Overseas alphanumeric race IDs always route to race.netkeiba.com (returns false).
 */
export function isNarTarget(target: string, raceId: string | null): boolean {
  if (
    target.includes("nar.netkeiba.com") ||
    target.includes("nar.sp.netkeiba.com")
  ) {
    return true;
  }
  if (raceId) {
    return isNarTrackCode(raceId.substring(4, 6));
  }
  return false;
}

/**
 * Determines whether a 12-character race_id represents an overseas race.
 */
export function isOverseasRaceId(raceId: string | null): boolean {
  if (typeof raceId !== "string" || raceId.length !== 12) return false;
  const trackCode = raceId.substring(4, 6);
  if (OVERSEAS_TRACKS[trackCode]) return true;
  // Overseas race IDs contain letters in the track/kai/day positions (indices 4..9)
  return /[A-Za-z]/.test(raceId.substring(4, 10));
}

/**
 * Determines whether a track name refers to an overseas racecourse.
 */
export function isOverseasTrackName(trackName: string): boolean {
  const normalized = normalizeTrackName(trackName);
  if (!normalized || normalized === "その他") return false;
  if (JRA_NAME_SET.has(normalized) || NAR_NAME_SET.has(normalized)) {
    return false;
  }
  if (OVERSEAS_NAME_SET.has(normalized)) return true;
  const code = TRACK_NAME_TO_CODE[normalized];
  if (code) {
    return Boolean(OVERSEAS_TRACKS[code]) || /[A-Za-z]/.test(code);
  }
  return false;
}

/**
 * Determines whether a race is overseas from either its race_id or track name.
 */
export function isOverseasRace(
  raceId: string | null,
  trackName?: string,
): boolean {
  if (isOverseasRaceId(raceId)) return true;
  if (trackName && isOverseasTrackName(trackName)) return true;
  return false;
}

/**
 * Builds the canonical netkeiba race URL for a 12-character race_id.
 */
export function buildNetkeibaUrl(
  raceId: string,
  page: "result" | "shutuba" = "result",
): string {
  const domain = isNarTarget("", raceId)
    ? "https://nar.netkeiba.com"
    : "https://race.netkeiba.com";
  return `${domain}/race/${page}.html?race_id=${raceId}`;
}
