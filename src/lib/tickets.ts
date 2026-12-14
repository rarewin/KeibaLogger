// --- Combinations Expansion Helpers ---
export function getCombinations(array: string[], size: number): string[][] {
  const result: string[][] = [];
  function p(t: string[], a: string[], n: number) {
    if (n === 0) {
      result.push(t);
      return;
    }
    for (let i = 0, l = a.length; i <= l - n; i++) {
      p(t.concat([a[i]]), a.slice(i + 1), n - 1);
    }
  }
  p([], array, size);
  return result;
}

export function getPermutations(array: string[], size: number): string[][] {
  const result: string[][] = [];
  function p(t: string[], a: string[]) {
    if (t.length === size) {
      result.push(t);
      return;
    }
    for (let i = 0, l = a.length; i < l; i++) {
      const rest = a.slice();
      rest.splice(i, 1);
      p(t.concat([a[i]]), rest);
    }
  }
  p([], array);
  return result;
}

export function normalizeTicketType(type: string): string {
  const t = (type || "").trim();
  if (t === "三連複" || t === "３連複" || t === "3連複") return "3連複";
  if (t === "三連単" || t === "３連単" || t === "3連単") return "3連単";
  if (t === "馬連" || t === "馬ﾚﾝ") return "馬連";
  if (t === "馬単" || t === "馬ﾀﾝ") return "馬単";
  if (t === "ワイド" || t === "ﾜｲﾄﾞ") return "ワイド";
  if (t === "枠連" || t === "枠ﾚﾝ") return "枠連";
  if (t === "単勝" || t === "単") return "単勝";
  if (t === "複勝" || t === "複") return "複勝";
  if (t === "応援馬券") return "応援馬券";
  return t;
}

export function parseNumList(str: string): string[] {
  return (str || "")
    .replace(/[０-９]/g, (s) => String.fromCharCode(s.charCodeAt(0) - 0xfee0))
    .split(/[,、\s]+/)
    .map((x) => x.trim())
    .filter((x) => Boolean(x) && x !== "-");
}

// Sanitizes racing ticket selection by filtering out horse/bracket numbers that exceed limits
export function sanitizeTicketSelection(
  type: string,
  selection: string,
  maxNumber: number,
): string {
  const clean = (selection || "").trim();
  if (!clean || maxNumber <= 0) return clean;

  const isWaku = normalizeTicketType(type) === "枠連";
  const limit = isWaku ? 8 : maxNumber;

  const filterAndFormatNums = (str: string) => {
    const nums = parseNumList(str)
      .map(Number)
      .filter((n) => !isNaN(n) && n >= 1 && n <= limit);
    return Array.from(new Set(nums))
      .sort((a, b) => a - b)
      .join(",");
  };

  const upper = clean.toUpperCase();
  if (upper.includes("BOX") || upper.includes("ボックス")) {
    const rawNums = clean.replace(/BOX|ボックス/gi, "");
    const filtered = filterAndFormatNums(rawNums);
    return filtered ? `BOX ${filtered}` : "";
  }

  // Extract modifier suffix if present (e.g. "(マルチ)", "(2着固定)", "マルチ", etc.)
  let modifierSuffix = "";
  const multiMatch = clean.match(
    /(\s*(?:\([^)]*マルチ[^)]*\)|（[^)]*マルチ[^)]*）|マルチ|MULTI))/i,
  );
  const fixMatch = clean.match(
    /(\s*(?:\([^)]*(?:着固定|着)[^)]*\)|（[^)]*(?:着固定|着)[^)]*）|[1-3][・,\s-]*[1-3]着(?:固定)?|[1-3]着(?:固定)?))/i,
  );
  if (multiMatch) {
    modifierSuffix = ` ${multiMatch[1].trim()}`;
  } else if (fixMatch) {
    modifierSuffix = ` ${fixMatch[1].trim()}`;
  }

  const cleanForSections = clean
    .replace(/\(.*?\)/g, "")
    .replace(/（.*?）/g, "")
    .replace(/マルチ|MULTI/gi, "")
    .replace(/[1-3][・,\s-]*[1-3]着(?:固定)?/g, "")
    .replace(/[1-3]着(?:固定)?/g, "")
    .trim();

  const normalizedClean = cleanForSections.replace(/[ー―−－–—〜~=➔→⇒★]+/g, "-");
  const sections = normalizedClean.split("-");
  if (sections.length > 1) {
    const filteredSections = sections.map((s) => filterAndFormatNums(s));
    if (filteredSections.every((s) => !s)) return "";
    return `${filteredSections.join(" - ")}${modifierSuffix}`;
  }

  const filtered = filterAndFormatNums(cleanForSections);
  return filtered ? `${filtered}${modifierSuffix}` : "";
}

// Expands racing notations (BOX, Nagashi, Formations) into discrete tickets (e.g. "3-6", "3-4")
export function expandTicketSelection(
  type: string,
  selection: string,
): string[] {
  const clean = (selection || "").trim().toUpperCase();
  if (!clean) return [];

  const normType = normalizeTicketType(type);
  const targetSizeMap: Record<string, number> = {
    単勝: 1,
    複勝: 1,
    応援馬券: 1,
    枠連: 2,
    馬連: 2,
    馬単: 2,
    ワイド: 2,
    "3連複": 3,
    "3連単": 3,
  };
  const size = targetSizeMap[normType] || 1;
  const isOrderSensitive = normType === "馬単" || normType === "3連単";

  // 1. Single horse wagers (単勝, 複勝, 応援馬券)
  if (size === 1) {
    const nums = parseNumList(clean);
    return Array.from(new Set(nums));
  }

  // 2. BOX Notation (e.g., "BOX 3,5,6" or "3,5,6 BOX")
  const isBox = clean.includes("BOX") || clean.includes("ボックス");
  if (isBox) {
    const rawNums = clean.replace(/BOX|ボックス/gi, "");
    const nums = parseNumList(rawNums);
    if (nums.length < size) return [];

    if (isOrderSensitive) {
      return getPermutations(nums, size).map((arr) => arr.join("-"));
    }
    return getCombinations(nums, size).map((arr) =>
      arr.sort((a, b) => Number(a) - Number(b)).join("-"),
    );
  }

  // Check Nagashi modifier options (マルチ, 着固定)
  const isMulti = /マルチ|MULTI/i.test(clean);
  let fixType = "default";
  if (/1[・,\s-]*2着/i.test(clean) || /1着.*2着/i.test(clean)) {
    fixType = "1_2";
  } else if (/1[・,\s-]*3着/i.test(clean) || /1着.*3着/i.test(clean)) {
    fixType = "1_3";
  } else if (/2[・,\s-]*3着/i.test(clean) || /2着.*3着/i.test(clean)) {
    fixType = "2_3";
  } else if (/2着/i.test(clean)) {
    fixType = "2";
  } else if (/3着/i.test(clean)) {
    fixType = "3";
  } else if (/1着/i.test(clean)) {
    fixType = "1";
  }

  // Clean modifiers before splitting sections
  const cleanForSections = clean
    .replace(/\(.*?\)/g, "")
    .replace(/（.*?）/g, "")
    .replace(/マルチ|MULTI/gi, "")
    .replace(/[1-3][・,\s-]*[1-3]着(?:固定)?/g, "")
    .replace(/[1-3]着(?:固定)?/g, "")
    .trim();

  // 3. Nagashi (流し) & Formation (フォーメーション)
  // Splits sections by "-", "=>", "→", "⇒" or "★"
  const normalizedClean = cleanForSections.replace(/[ー―−－–—〜~=➔→⇒★]+/g, "-");
  const sections = normalizedClean
    .split("-")
    .map((s) => parseNumList(s))
    .filter((arr) => arr.length > 0);

  if (sections.length > 1) {
    // 3.1 Nagashi (流し)
    // Check Nagashi if modifiers are present or if sections length is 2 for 3-horse wagers
    if (
      sections.length === 2 &&
      (isMulti || fixType !== "default" || size === 3)
    ) {
      const axis = sections[0];
      const opponents = sections[1];
      const axisCount = axis.length;

      // 2-Horse wagers (Exacta / 馬単)
      if (size === 2) {
        const results: string[] = [];
        for (const singleAxis of axis) {
          for (const opp of opponents) {
            if (singleAxis === opp) continue;
            if (isOrderSensitive) {
              if (isMulti) {
                results.push(`${singleAxis}-${opp}`);
                results.push(`${opp}-${singleAxis}`);
              } else if (fixType === "2") {
                results.push(`${opp}-${singleAxis}`);
              } else {
                results.push(`${singleAxis}-${opp}`);
              }
            } else {
              results.push(
                [singleAxis, opp]
                  .sort((a, b) => Number(a) - Number(b))
                  .join("-"),
              );
            }
          }
        }
        return Array.from(new Set(results));
      }

      // 3-Horse wagers (Trio / Trifecta / 3連複 / 3連単)
      if (size === 3) {
        const results: string[] = [];
        if (axisCount === 1) {
          // 1頭軸流し
          const singleAxis = axis[0];
          const oppCombos = getCombinations(opponents, 2);
          for (const combo of oppCombos) {
            if (combo.includes(singleAxis)) continue;
            const [o1, o2] = combo;

            if (isOrderSensitive) {
              // 3連単 1頭軸
              if (isMulti) {
                results.push(`${singleAxis}-${o1}-${o2}`);
                results.push(`${singleAxis}-${o2}-${o1}`);
                results.push(`${o1}-${singleAxis}-${o2}`);
                results.push(`${o2}-${singleAxis}-${o1}`);
                results.push(`${o1}-${o2}-${singleAxis}`);
                results.push(`${o2}-${o1}-${singleAxis}`);
              } else if (fixType === "2") {
                results.push(`${o1}-${singleAxis}-${o2}`);
                results.push(`${o2}-${singleAxis}-${o1}`);
              } else if (fixType === "3") {
                results.push(`${o1}-${o2}-${singleAxis}`);
                results.push(`${o2}-${o1}-${singleAxis}`);
              } else {
                // 1着固定 (デフォルト)
                results.push(`${singleAxis}-${o1}-${o2}`);
                results.push(`${singleAxis}-${o2}-${o1}`);
              }
            } else {
              // 3連複 1頭軸
              results.push(
                [singleAxis, ...combo]
                  .sort((a, b) => Number(a) - Number(b))
                  .join("-"),
              );
            }
          }
        } else if (axisCount === 2) {
          // 2頭軸流し
          const axis1 = axis[0];
          const axis2 = axis[1];
          if (axis1 === axis2) return [];
          for (const opp of opponents) {
            if (opp === axis1 || opp === axis2) continue;

            if (isOrderSensitive) {
              // 3連単 2頭軸
              if (isMulti) {
                results.push(`${axis1}-${axis2}-${opp}`);
                results.push(`${axis1}-${opp}-${axis2}`);
                results.push(`${axis2}-${axis1}-${opp}`);
                results.push(`${axis2}-${opp}-${axis1}`);
                results.push(`${opp}-${axis1}-${axis2}`);
                results.push(`${opp}-${axis2}-${axis1}`);
              } else if (fixType === "1_3") {
                results.push(`${axis1}-${opp}-${axis2}`);
              } else if (fixType === "2_3") {
                results.push(`${opp}-${axis1}-${axis2}`);
              } else {
                // 1・2着固定 (デフォルト)
                results.push(`${axis1}-${axis2}-${opp}`);
              }
            } else {
              // 3連複 2頭軸
              results.push(
                [axis1, axis2, opp]
                  .sort((a, b) => Number(a) - Number(b))
                  .join("-"),
              );
            }
          }
        }
        return Array.from(new Set(results));
      }
    }

    // 3.2 Formation (e.g., "1,2 - 3,4 - 5,6")
    if (sections.length === size) {
      const results: string[] = [];

      function helper(currentIndex: number, currentCombination: string[]) {
        if (currentIndex === size) {
          if (new Set(currentCombination).size === size) {
            if (isOrderSensitive) {
              results.push(currentCombination.join("-"));
            } else {
              results.push(
                [...currentCombination]
                  .sort((a, b) => Number(a) - Number(b))
                  .join("-"),
              );
            }
          }
          return;
        }
        for (const num of sections[currentIndex]) {
          helper(currentIndex + 1, currentCombination.concat([num]));
        }
      }

      helper(0, []);
      return Array.from(new Set(results));
    }

    // 3.3 Fallback Nagashi for normal 2-section wagers without modifiers (e.g. 馬連 "1 - 2,3,4")
    if (sections.length === 2 && size === 2) {
      const axis = sections[0];
      const opponents = sections[1];
      const results: string[] = [];
      for (const singleAxis of axis) {
        for (const opp of opponents) {
          if (singleAxis === opp) continue;
          if (isOrderSensitive) {
            results.push(`${singleAxis}-${opp}`);
          } else {
            results.push(
              [singleAxis, opp].sort((a, b) => Number(a) - Number(b)).join("-"),
            );
          }
        }
      }
      return Array.from(new Set(results));
    }
  }

  // 4. Multiple comma-separated selections for multi-horse wagers without dashes (e.g. "3, 5, 8" for 馬連)
  const nums = parseNumList(clean);
  if (nums.length >= size) {
    if (nums.length === size) {
      if (isOrderSensitive) return [nums.join("-")];
      return [nums.sort((a, b) => Number(a) - Number(b)).join("-")];
    }
    if (isOrderSensitive) {
      return getPermutations(nums, size).map((arr) => arr.join("-"));
    }
    return getCombinations(nums, size).map((arr) =>
      arr.sort((a, b) => Number(a) - Number(b)).join("-"),
    );
  }

  return [clean];
}

// Calculate payouts and hit statuses for an array of tickets based on scraped dividends
export function calculateTicketsPayout<
  T extends {
    type: string;
    selection: string;
    investment: number;
    payout: number;
    isHit: boolean;
  },
>(
  ticketsList: T[],
  scrapedPayouts: Record<string, { selection: string; amount: number }[]>,
): T[] {
  if (!scrapedPayouts || Object.keys(scrapedPayouts).length === 0) {
    return ticketsList;
  }

  const normalize = (s: string) =>
    parseNumList(s)
      .sort((a, b) => Number(a) - Number(b))
      .join("-");

  return ticketsList.map((t) => {
    const normType = normalizeTicketType(t.type);

    // 1. Check Special 応援馬券 Support Wagers
    if (normType === "応援馬券") {
      const tanshoPayouts = scrapedPayouts["単勝"];
      const fukushoPayouts = scrapedPayouts["複勝"];

      let supportPayout = 0;
      let isSupportHit = false;
      const targetHorseNums = expandTicketSelection("応援馬券", t.selection);
      if (targetHorseNums.length === 0)
        return { ...t, isHit: false, payout: 0 };

      // Each horse has 1 unit of 単勝 and 1 unit of 複勝 (total bets = targetHorseNums.length * 2)
      const totalBets = targetHorseNums.length * 2;
      const unitInvestment = Math.round(t.investment / totalBets);

      for (const targetHorseNum of targetHorseNums) {
        if (tanshoPayouts) {
          const matchedTansho = tanshoPayouts.find(
            (p) => parseNumList(p.selection).join("-") === targetHorseNum,
          );
          if (matchedTansho) {
            supportPayout += Math.round(
              unitInvestment * (matchedTansho.amount / 100),
            );
            isSupportHit = true;
          }
        }
        if (fukushoPayouts) {
          const matchedFukusho = fukushoPayouts.find(
            (p) => parseNumList(p.selection).join("-") === targetHorseNum,
          );
          if (matchedFukusho) {
            supportPayout += Math.round(
              unitInvestment * (matchedFukusho.amount / 100),
            );
            isSupportHit = true;
          }
        }
      }

      return {
        ...t,
        isHit: isSupportHit,
        payout: supportPayout,
      };
    }

    // 2. BOX, Nagashi, Formations or Plain Single Bets
    const combos = expandTicketSelection(normType, t.selection);
    if (combos.length === 0) return { ...t, isHit: false, payout: 0 };

    const typePayouts = scrapedPayouts[normType] || scrapedPayouts[t.type];
    if (!typePayouts) return { ...t, isHit: false, payout: 0 };

    // Calculate investment unit cost per combination
    const unitInvestment = Math.round(t.investment / combos.length);
    const isOrderSensitive =
      normType === "馬単" ||
      normType === "3連単" ||
      normType === "単勝" ||
      normType === "複勝";

    let totalPayoutForTicket = 0;
    let isHit = false;

    for (const combo of combos) {
      const matched = typePayouts.find((p) => {
        if (isOrderSensitive) {
          return (
            parseNumList(p.selection).join("-") ===
            parseNumList(combo).join("-")
          );
        }
        return normalize(p.selection) === normalize(combo);
      });

      if (matched) {
        totalPayoutForTicket += Math.round(
          unitInvestment * (matched.amount / 100),
        );
        isHit = true;
      }
    }

    return {
      ...t,
      isHit,
      payout: totalPayoutForTicket,
    };
  });
}
