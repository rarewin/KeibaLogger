import iconv from "iconv-lite";

export interface HorseDetail {
  waku: number;
  gate?: number;
  umaban: number;
  horseName: string;
  jockey?: string;
}

export interface RaceResultItem {
  rank: number;
  horseNumber: string;
  horseName: string;
  jockey?: string;
}

export interface PayoutItem {
  selection: string;
  amount: number;
}

export interface RaceMeta {
  date: string;
  track: string;
  raceNumber: string;
}

/**
 * Decodes an HTTP HTML buffer using Content-Type header or HTML meta charset (EUC-JP vs UTF-8).
 */
export function decodeHtmlBuffer(
  buffer: Buffer,
  contentTypeHeader?: string | string[],
): string {
  const ct = Array.isArray(contentTypeHeader)
    ? contentTypeHeader.join("; ")
    : contentTypeHeader || "";
  if (/euc-jp/i.test(ct)) {
    return iconv.decode(buffer, "euc-jp");
  }
  const headAscii = buffer.subarray(0, 4096).toString("ascii");
  if (/charset=["']?\s*euc-jp/i.test(headAscii)) {
    return iconv.decode(buffer, "euc-jp");
  }
  return buffer.toString("utf-8");
}

function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, " ")
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = Number(dec);
      return Number.isFinite(code) ? String.fromCodePoint(code) : _;
    })
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : _;
    });
}

function stripTags(html: string): string {
  return decodeHtmlEntities(
    html
      .replace(/<[^>]+>/g, "")
      .replace(/\s+/g, " ")
      .trim(),
  );
}

/**
 * Extracts a horse name from a table row, supporting both <a> links and plain <span class="HorseNameSpan"> (used in overseas races).
 */
export function extractHorseNameFromRow(row: string): string | null {
  const tdMatches = [
    ...row.matchAll(
      /<td[^>]*class=["'][^"']*\b(?:Horse_?Name|Horse_?Info|HorseInfo)\b[^"']*["'][^>]*>([\s\S]*?)<\/td>/gi,
    ),
  ];

  const searchTargets =
    tdMatches.length > 0 ? tdMatches.map((m) => m[1]) : [row];

  for (const target of searchTargets) {
    const titleInLink =
      target.match(
        /class=["'][^"']*\bHorse_?Name\b[^"']*["'][\s\S]*?<a[^>]*title=["']([^"']+)["']/i,
      ) || target.match(/<a[^>]*title=["']([^"']+)["']/i);
    if (titleInLink?.[1]) {
      const name = decodeHtmlEntities(titleInLink[1].trim());
      if (name && name !== "馬名") return name;
    }

    const linkText =
      target.match(
        /class=["'][^"']*\bHorse_?Name\b[^"']*["'][^>]*>[\s\S]*?<a[^>]*>([\s\S]*?)<\/a>/i,
      ) || target.match(/<a[^>]*>([\s\S]*?)<\/a>/i);
    if (linkText?.[1]) {
      const name = stripTags(linkText[1]);
      if (name && name !== "馬名") return name;
    }

    const spanMatch = target.match(
      /<span[^>]*class=["'][^"']*\bHorseNameSpan\b[^"']*["'][^>]*>([\s\S]*?)<\/span>/i,
    );
    if (spanMatch?.[1]) {
      const name = stripTags(spanMatch[1]);
      if (name && name !== "馬名") return name;
    }

    const horseNameElMatch = target.match(
      /<(?:span|div)[^>]*class=["'][^"']*\bHorse_?Name\b[^"']*["'][^>]*>([\s\S]*?)<\/(?:span|div)>/i,
    );
    if (horseNameElMatch?.[1]) {
      const name = stripTags(horseNameElMatch[1]);
      if (name && name !== "馬名") return name;
    }
  }

  return null;
}

function extractJockeyFromRow(row: string): string | undefined {
  const jockeyMatch =
    row.match(
      /<td[^>]*class=["'][^"']*\bJockey\b[^"']*["'][^>]*>[\s\S]*?<a[^>]*>([\s\S]*?)<\/a>/i,
    ) ||
    row.match(
      /<td[^>]*class=["'][^"']*\bJockey\b[^"']*["'][^>]*>([\s\S]*?)<\/td>/i,
    ) ||
    row.match(
      /<span[^>]*class=["'][^"']*\bJockey\b[^"']*["'][^>]*>([\s\S]*?)<\/span>/i,
    );

  if (!jockeyMatch?.[1]) return undefined;
  const jockey = stripTags(jockeyMatch[1]);
  return jockey || undefined;
}

const NUM_TXT_C_CELL_REGEX =
  /<td[^>]*class=["'](?=[^"']*\bNum\b)(?=[^"']*\bTxt_C\b)(?![^"']*\bWaku\b)[^"']*["'][^>]*>([\s\S]*?)<\/td>/i;

/**
 * Extracts the horse number (馬番) from a result.html row without confusing it with the gate/waku cell (Num Waku).
 */
function extractResultUmabanFromRow(row: string): number | null {
  const umabanCell = row.match(
    /<td[^>]*class=["'][^"']*\bUmaban\d*\b[^"']*["'][^>]*>([\s\S]*?)<\/td>/i,
  );
  if (umabanCell?.[1]) {
    const m = stripTags(umabanCell[1]).match(/(\d+)/);
    if (m) return parseInt(m[1], 10);
  }

  // JRA & Overseas result.html: <td class="Num Txt_C"><div>11</div></td>
  const numTxtCCell = row.match(NUM_TXT_C_CELL_REGEX);
  if (numTxtCCell?.[1]) {
    const m = stripTags(numTxtCCell[1]).match(/(\d+)/);
    if (m) return parseInt(m[1], 10);
  }

  // Plain <td class="Num">
  const plainNumCell = row.match(
    /<td[^>]*class=["']Num["'][^>]*>([\s\S]*?)<\/td>/i,
  );
  if (plainNumCell?.[1]) {
    const m = stripTags(plainNumCell[1]).match(/(\d+)/);
    if (m) return parseInt(m[1], 10);
  }

  // NAR result.html fallback: Waku is "Num Waku{1-8}" and Umaban is "Num Waku" (no digit in class)
  if (!numTxtCCell) {
    const narUmabanCell = row.match(
      /<td[^>]*class=["']Num\s+Waku["'][^>]*>([\s\S]*?)<\/td>/i,
    );
    if (narUmabanCell?.[1]) {
      const m = stripTags(narUmabanCell[1]).match(/(\d+)/);
      if (m) return parseInt(m[1], 10);
    }
  }

  return null;
}

interface ParsedRawHorseRow {
  wakuClassNum?: number;
  cellGateOrWakuNum?: number;
  hasWakubanOff: boolean;
  hasNoDigitNumWakuGate: boolean;
  umaban: number;
  horseName: string;
  jockey?: string;
}

/**
 * Extracts horses (waku or gate, umaban, horseName, jockey) from shutuba.html or result.html.
 * For overseas races (where gate numbers are used instead of Japanese 1-8 brackets), normalizes waku to 0 and populates gate.
 */
export function extractHorsesWithDetails(
  html: string,
  options?: { isOverseas?: boolean },
): HorseDetail[] {
  const rawRows: ParsedRawHorseRow[] = [];
  const trMatches = [...html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)];

  for (const trMatch of trMatches) {
    const fullTr = trMatch[0];
    if (/<tr[^>]*class=["'][^"']*\bHeader\b[^"']*["']/i.test(fullTr)) {
      continue;
    }
    const row = trMatch[1];

    // 1. Try shutuba.html parsing style (<td class="Waku1 Txt_C ..."> + <td class="Umaban9 Txt_C">)
    const shutubaWakuCell = row.match(
      /<td[^>]*class=["']([^"']*\bWaku(\d+)\b[^"']*)["'][^>]*>([\s\S]*?)<\/td>/i,
    );
    const shutubaUmabanCell = row.match(
      /<td[^>]*class=["'][^"']*\bUmaban\d*\b[^"']*["'][^>]*>([\s\S]*?)<\/td>/i,
    );

    if (shutubaUmabanCell) {
      const umabanText = stripTags(shutubaUmabanCell[1]);
      const umabanMatch = umabanText.match(/^(\d+)$/);
      const horseName = extractHorseNameFromRow(row);
      if (umabanMatch && horseName) {
        const wakuClassStr = shutubaWakuCell?.[1] || "";
        const wakuClassNum = shutubaWakuCell?.[2]
          ? parseInt(shutubaWakuCell[2], 10)
          : undefined;
        const wakuCellText = shutubaWakuCell?.[3]
          ? stripTags(shutubaWakuCell[3])
          : "";
        const wakuCellNumMatch = wakuCellText.match(/^(\d+)$/);
        const cellGateOrWakuNum = wakuCellNumMatch
          ? parseInt(wakuCellNumMatch[1], 10)
          : undefined;

        rawRows.push({
          wakuClassNum,
          cellGateOrWakuNum,
          hasWakubanOff: /\bwakuban_off\b/i.test(wakuClassStr),
          hasNoDigitNumWakuGate: false,
          umaban: parseInt(umabanMatch[1], 10),
          horseName,
          jockey: extractJockeyFromRow(row),
        });
        continue;
      }
    }

    // 2. Fallback: result.html parsing style
    const umaban = extractResultUmabanFromRow(row);
    const horseName = extractHorseNameFromRow(row);
    if (umaban === null || !horseName) {
      continue;
    }

    // Numbered Waku cell (JRA: "Num Waku7", NAR: "Num Waku5")
    const numberedWakuCell = row.match(
      /<td[^>]*class=["']([^"']*\bWaku(\d+)\b[^"']*)["'][^>]*>([\s\S]*?)<\/td>/i,
    );
    // Unnumbered "Num Waku" cell (Overseas result.html gate cell when Num Txt_C is also present)
    const hasNumTxtCCell = NUM_TXT_C_CELL_REGEX.test(row);
    const unnumberedNumWakuCell =
      !numberedWakuCell && hasNumTxtCCell
        ? row.match(
            /<td[^>]*class=["']([^"']*\bNum\s+Waku\b[^"']*)["'][^>]*>([\s\S]*?)<\/td>/i,
          )
        : null;

    let wakuClassNum: number | undefined;
    let cellGateOrWakuNum: number | undefined;
    let hasWakubanOff = false;
    let hasNoDigitNumWakuGate = false;

    if (numberedWakuCell) {
      wakuClassNum = parseInt(numberedWakuCell[2], 10);
      hasWakubanOff = /\bwakuban_off\b/i.test(numberedWakuCell[1]);
      const cellText = stripTags(numberedWakuCell[3]);
      const m = cellText.match(/^(\d+)$/);
      if (m) cellGateOrWakuNum = parseInt(m[1], 10);
    } else if (unnumberedNumWakuCell) {
      hasNoDigitNumWakuGate = true;
      hasWakubanOff = /\bwakuban_off\b/i.test(unnumberedNumWakuCell[1]);
      const cellText = stripTags(unnumberedNumWakuCell[2]);
      const m = cellText.match(/^(\d+)$/);
      if (m) cellGateOrWakuNum = parseInt(m[1], 10);
    }

    rawRows.push({
      wakuClassNum,
      cellGateOrWakuNum,
      hasWakubanOff,
      hasNoDigitNumWakuGate,
      umaban,
      horseName,
      jockey: extractJockeyFromRow(row),
    });
  }

  // Detect overseas gate-number mode across the entire race
  const isGateMode =
    Boolean(options?.isOverseas) ||
    /ゲ(?:<span>｜<\/span>|(?:<br\s*\/?>)?｜<br\s*\/?>)ト|change_mark_mode\(\s*['"]shutuba_abroad['"]/i.test(
      html,
    ) ||
    rawRows.some(
      (r) =>
        r.hasWakubanOff ||
        r.hasNoDigitNumWakuGate ||
        (r.cellGateOrWakuNum !== undefined &&
          (r.cellGateOrWakuNum > 8 ||
            (r.wakuClassNum !== undefined &&
              r.wakuClassNum !== r.cellGateOrWakuNum))),
    );

  const uniqueMap = new Map<number, HorseDetail>();
  for (const raw of rawRows) {
    if (isGateMode) {
      uniqueMap.set(raw.umaban, {
        waku: 0,
        ...(raw.cellGateOrWakuNum !== undefined
          ? { gate: raw.cellGateOrWakuNum }
          : {}),
        umaban: raw.umaban,
        horseName: raw.horseName,
        jockey: raw.jockey,
      });
    } else {
      const waku = raw.cellGateOrWakuNum ?? raw.wakuClassNum ?? 0;
      uniqueMap.set(raw.umaban, {
        waku,
        umaban: raw.umaban,
        horseName: raw.horseName,
        jockey: raw.jockey,
      });
    }
  }

  return Array.from(uniqueMap.values()).sort((a, b) => a.umaban - b.umaban);
}

/**
 * Extracts HTML <title> text.
 */
export function extractTitle(html: string): string {
  const titleMatch = html.match(/<title>([^<]+)<\/title>/i);
  return titleMatch ? decodeHtmlEntities(titleMatch[1].trim()) : "";
}

/**
 * Extracts date (YYYY-MM-DD), track name, and race number from a netkeiba <title> string.
 */
export function extractRaceMetaFromTitle(title: string): RaceMeta | null {
  const metaMatch = title.match(
    /(\d{4}年\d{1,2}月\d{1,2}日)\s+([^|\d]+?)(\d{1,2})R/,
  );
  if (!metaMatch) return null;

  const dateMatch = metaMatch[1].match(/(\d{4})年(\d{1,2})月(\d{1,2})日/);
  if (!dateMatch) return null;

  const yyyy = dateMatch[1];
  const mm = dateMatch[2].padStart(2, "0");
  const dd = dateMatch[3].padStart(2, "0");

  return {
    date: `${yyyy}-${mm}-${dd}`,
    track: metaMatch[2].trim(),
    raceNumber: String(parseInt(metaMatch[3], 10)),
  };
}

/**
 * Scrapes JRA/NAR/Overseas dividends and payouts table from result.html.
 */
export function extractPayouts(html: string): Record<string, PayoutItem[]> {
  const payoutMap: Record<string, PayoutItem[]> = {};
  const ticketTypes = [
    { key: "単勝", className: "Tansho", chunkSize: 1 },
    { key: "複勝", className: "Fukusho", chunkSize: 1 },
    { key: "枠連", className: "Wakuren", chunkSize: 2 },
    { key: "馬連", className: "Umaren", chunkSize: 2 },
    { key: "馬単", className: "Umatan", chunkSize: 2 },
    { key: "ワイド", className: "Wide", chunkSize: 2 },
    { key: "3連複", className: "(?:Fuku3|Sanrenpuku)", chunkSize: 3 },
    { key: "3連単", className: "(?:Tan3|Sanrentan)", chunkSize: 3 },
  ];

  for (const type of ticketTypes) {
    const trRegex = new RegExp(
      `<tr[^>]*class=["'](?:[^"']*\\s+)?${type.className}(?:\\s+[^"']*)?["'][^>]*>([\\s\\S]*?)<\\/tr>`,
      "i",
    );
    const trMatch = html.match(trRegex);
    if (!trMatch) continue;

    const block = trMatch[1];
    const resultMatch = block.match(
      /<td\s+[^>]*class=["']Result["'][^>]*>([\s\S]*?)<\/td>/i,
    );
    const payoutMatch = block.match(
      /<td\s+[^>]*class=["']Payout["'][^>]*>([\s\S]*?)<\/td>/i,
    );

    if (!resultMatch || !payoutMatch) continue;

    const rawResultText = resultMatch[1]
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/div>/gi, "\n")
      .replace(/<\/li>/gi, "\n")
      .replace(/<[^>]+>/g, "")
      .trim();

    const rawSelections = rawResultText
      .split("\n")
      .map((x) => x.trim())
      .filter((x) => /^\d+$/.test(x));

    const selections: string[] = [];
    for (let i = 0; i < rawSelections.length; i += type.chunkSize) {
      const chunk = rawSelections.slice(i, i + type.chunkSize);
      if (chunk.length === type.chunkSize) {
        selections.push(chunk.join("-"));
      }
    }

    const rawPayoutText = payoutMatch[1].replace(/<[^>]+>/g, "\n");
    const amounts = rawPayoutText
      .split("\n")
      .map((x) => x.trim().replace(/,/g, "").replace("円", ""))
      .filter((x) => /^\d+$/.test(x));

    if (selections.length > 0) {
      payoutMap[type.key] = selections.map((sel, idx) => ({
        selection: sel,
        amount: parseInt(amounts[idx], 10) || 0,
      }));
    }
  }
  return payoutMap;
}

/**
 * Scrapes top 5 finishing order results from result.html.
 */
export function extractResults(html: string): RaceResultItem[] {
  const results: RaceResultItem[] = [];
  const trMatches = [...html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)];

  for (const trMatch of trMatches) {
    const row = trMatch[1];
    const rankMatch =
      row.match(/class=["'](?:Result_Num|Rank)["'][^>]*>[\s\S]*?(\d+)/i) ||
      row.match(/<div class=["']Rank["'][^>]*>[\s\S]*?(\d+)/i);

    if (!rankMatch) continue;

    const rank = parseInt(rankMatch[1], 10);
    if (rank < 1 || rank > 5) continue;

    const umaban = extractResultUmabanFromRow(row);
    const horseName = extractHorseNameFromRow(row);
    const jockey = extractJockeyFromRow(row);

    if (umaban !== null && horseName) {
      results.push({
        rank,
        horseNumber: String(umaban),
        horseName,
        jockey,
      });
    }
  }

  return results.sort((a, b) => a.rank - b.rank);
}

/**
 * Searches race.netkeiba.com/top/race_list_sub.html for a matching race_id.
 */
export function findRaceIdInRaceListSubHtml(
  html: string,
  params: {
    year: string;
    trackCode?: string;
    trackAliases: string[];
    raceNum: number;
  },
): string | null {
  const { year, trackCode, trackAliases, raceNum } = params;
  const raceNumPadded = String(raceNum).padStart(2, "0");

  if (trackCode) {
    const directIdRegex = new RegExp(
      `race_id=(${year}${trackCode}[A-Za-z0-9]{4}${raceNumPadded})(?![A-Za-z0-9])`,
    );
    const directMatch = html.match(directIdRegex);
    if (directMatch) return directMatch[1];
  }

  const dlMatches = [
    ...html.matchAll(
      /<dl class=["']RaceList_DataList[^"']*["'][^>]*>([\s\S]*?)<\/dl>/g,
    ),
  ];

  for (const dlMatch of dlMatches) {
    const block = dlMatch[1];
    const headerMatch = block.match(
      /<dt class=["']RaceList_DataHeader["'][^>]*>([\s\S]*?)<\/dt>/,
    );
    const headerText = headerMatch ? stripTags(headerMatch[1]) : "";

    const matchesTrack =
      Boolean(headerText) &&
      trackAliases.some((alias) => headerText.includes(alias));

    if (!matchesTrack) continue;

    const raceItemMatches = [
      ...block.matchAll(
        /<li[^>]*class=["']RaceList_DataItem[^"']*["'][\s\S]*?<\/li>/g,
      ),
    ];
    for (const itemMatch of raceItemMatches) {
      const item = itemMatch[0];
      const rNumMatch =
        item.match(/class=["']Race_Num["'][^>]*>[\s\S]*?(\d+)R/i) ||
        item.match(/(\d+)\s*R/i);
      if (rNumMatch && parseInt(rNumMatch[1], 10) === raceNum) {
        const idMatch = item.match(
          /race_id=(\d{4}[A-Za-z0-9]{8})(?![A-Za-z0-9])/,
        );
        if (idMatch) return idMatch[1];
      }
    }
  }

  return null;
}

/**
 * Searches db.netkeiba.com/race/list/YYYYMMDD/ HTML for a matching race_id (supports JRA, NAR, and overseas alphanumeric IDs).
 */
export function findRaceIdInDbListHtml(
  html: string,
  params: {
    year: string;
    trackCode?: string;
    trackAliases: string[];
    raceNum: number;
  },
): string | null {
  const { year, trackCode, trackAliases, raceNum } = params;
  const raceNumPadded = String(raceNum).padStart(2, "0");

  if (trackCode) {
    const directDbRegex = new RegExp(
      `\\/race\\/(${year}${trackCode}[A-Za-z0-9]{4}${raceNumPadded})\\/`,
    );
    const directDbMatch = html.match(directDbRegex);
    if (directDbMatch) return directDbMatch[1];
  }

  const holdSections = html.split('<dl class="race_top_hold_list">');
  for (let i = 1; i < holdSections.length; i++) {
    const section = holdSections[i];
    const headerMatch = section.match(
      /<dt class="race_top_hold_data">[\s\S]*?<p>([\s\S]*?)<\/p>/,
    );
    const sectionTrack = headerMatch ? stripTags(headerMatch[1]) : "";
    if (!sectionTrack) continue;

    const matchesTrack = trackAliases.some(
      (alias) => sectionTrack === alias || sectionTrack.includes(alias),
    );
    if (!matchesTrack) continue;

    const raceDtRegex = new RegExp(`^0?${raceNum}R$`, "i");
    const liMatches = [...section.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/gi)];
    for (const liMatch of liMatches) {
      const liBlock = liMatch[1];
      const dtMatch = liBlock.match(/<dt[^>]*>([\s\S]*?)<\/dt>/i);
      const dtText = dtMatch ? stripTags(dtMatch[1]) : "";
      if (!raceDtRegex.test(dtText)) continue;

      const idMatch = liBlock.match(/\/race\/(\d{4}[A-Za-z0-9]{8})\//);
      if (idMatch) return idMatch[1];
    }
  }

  return null;
}

/**
 * Shifts a YYYYMMDD date string by deltaDays using UTC arithmetic.
 */
export function shiftDateString(yyyymmdd: string, deltaDays: number): string {
  if (yyyymmdd.length !== 8) return yyyymmdd;
  const year = Number(yyyymmdd.substring(0, 4));
  const month = Number(yyyymmdd.substring(4, 6)) - 1;
  const day = Number(yyyymmdd.substring(6, 8));
  const date = new Date(Date.UTC(year, month, day + deltaDays));
  const y = String(date.getUTCFullYear());
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  const d = String(date.getUTCDate()).padStart(2, "0");
  return `${y}${m}${d}`;
}
