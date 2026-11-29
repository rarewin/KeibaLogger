"use client";

import { useState, useEffect, useMemo, useRef } from "react";
import {
  getMemos,
  saveMemo,
  deleteMemo,
  importMemos,
  type MemoData,
  type TicketData,
  type RaceResult,
  type ImportMode,
} from "./actions";
import styles from "./page.module.css";

interface ScrapedHorse {
  waku: number;
  umaban: number;
  horseName: string;
  jockey?: string;
}

// JRA standard bracket color styling map
const WAKU_COLORS: Record<
  number,
  { bg: string; text: string; border: string }
> = {
  1: { bg: "#ffffff", text: "#000000", border: "#cccccc" }, // 1枠: 白
  2: { bg: "#1f2937", text: "#ffffff", border: "transparent" }, // 2枠: 黒
  3: { bg: "#ef4444", text: "#ffffff", border: "transparent" }, // 3枠: 赤
  4: { bg: "#3b82f6", text: "#ffffff", border: "transparent" }, // 4枠: 青
  5: { bg: "#eab308", text: "#000000", border: "transparent" }, // 5枠: 黄
  6: { bg: "#10b981", text: "#ffffff", border: "transparent" }, // 6枠: 緑
  7: { bg: "#f97316", text: "#ffffff", border: "transparent" }, // 7枠: 橙
  8: { bg: "#ec4899", text: "#ffffff", border: "transparent" }, // 8枠: 桃
};

// --- Combinations Expansion Helpers ---
function getCombinations(array: string[], size: number): string[][] {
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

function getPermutations(array: string[], size: number): string[][] {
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

function normalizeTicketType(type: string): string {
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

function parseNumList(str: string): string[] {
  return (str || "")
    .replace(/[０-９]/g, (s) => String.fromCharCode(s.charCodeAt(0) - 0xfee0))
    .split(/[,、\s]+/)
    .map((x) => x.trim())
    .filter((x) => Boolean(x) && x !== "-");
}

// Sanitizes racing ticket selection by filtering out horse/bracket numbers that exceed limits
function sanitizeTicketSelection(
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
function expandTicketSelection(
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
                [singleAxis, opp].sort((a, b) => Number(a) - Number(b)).join("-"),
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
function calculateTicketsPayout<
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
      if (targetHorseNums.length === 0) return { ...t, isHit: false, payout: 0 };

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

// Initial dummy data with nested tickets and results
const INITIAL_MEMOS: Omit<MemoData, "id">[] = [
  {
    date: "2026-06-28",
    track: "阪神",
    raceNumber: "11",
    raceName: "宝塚記念 (G1)",
    prediction: {
      honmei: "15 ドウデュース",
      taiko: "6 ジャスティンパレス",
      anago: "4 ベラジオオペラ",
      renge: "3 ソールオリエンス",
      hoshi: "",
      check: "",
    },
    memoText:
      "重馬場想定。内側の傷みが激しいため外差しが決まる展開とみる。本命ドウデュースは武豊騎手の神騎乗に期待。結果はドウデュースが素晴らしい末脚で差し切り勝ち。対抗のジャスティンパレスは惜しくも届かず4着だったが、3連複が的中して快勝！",
    result: "hit",
    resultList: [
      { rank: 1, horseNumber: "15", horseName: "ドウデュース" },
      { rank: 2, horseNumber: "6", horseName: "ジャスティンパレス" },
      { rank: 3, horseNumber: "4", horseName: "ベラジオオペラ" },
    ],
    tickets: [
      {
        type: "3連複",
        selection: "4-6-15",
        investment: 5000,
        payout: 18500,
        isHit: true,
      },
    ],
  },
  {
    date: "2026-05-24",
    track: "東京",
    raceNumber: "11",
    raceName: "日本ダービー (G1)",
    prediction: {
      honmei: "15 ジャスティンミラノ",
      taiko: "12 レガレイラ",
      anago: "6 シックスペンス",
      renge: "2 ダノンデサイル",
      hoshi: "",
      check: "",
    },
    memoText:
      "スローペース濃厚。先行できるジャスティンミラノを軸にする。ダノンデサイルは馬場状態が合えば一発あると思い連下に。結果はダノンデサイルがインを突いて快勝。本命ジャスティンミラノが2着で馬連はハズレ。ダービーの難しさを改めて実感。",
    result: "miss",
    resultList: [
      { rank: 1, horseNumber: "12", horseName: "ダノンデサイル" },
      { rank: 2, horseNumber: "15", horseName: "ジャスティンミラノ" },
      { rank: 3, horseNumber: "13", horseName: "シンエンペラー" },
    ],
    tickets: [
      {
        type: "馬連",
        selection: "12-15",
        investment: 3000,
        payout: 0,
        isHit: false,
      },
    ],
  },
];

const normalizeDate = (dateStr: string): string => {
  if (!dateStr) return "";
  const clean = dateStr
    .replace(/[年月]/g, "-")
    .replace(/日/g, "")
    .replace(/\//g, "-");
  const parts = clean.split("-");
  if (parts.length === 3) {
    const y = parts[0].trim();
    const m = parts[1].trim().padStart(2, "0");
    const d = parts[2].trim().padStart(2, "0");
    return `${y}-${m}-${d}`;
  }
  return dateStr;
};

type StatsPeriod = "all" | "week" | "month" | "year";
type LogSortKey = "date" | "created" | "income" | "payout" | "recovery";
type MarkType = "honmei" | "taiko" | "anago" | "renge" | "hoshi" | "check";

const MARK_DEFINITIONS: readonly {
  key: MarkType;
  symbol: string;
  label: string;
  fullLabel: string;
  badgeClass: string;
  triggerClass: string;
  placeholder: string;
}[] = [
  {
    key: "honmei",
    symbol: "◎",
    label: "本命",
    fullLabel: "◎ 本命",
    badgeClass: "mark-honmei",
    triggerClass: styles.markTriggerHonmei,
    placeholder: "本命馬名 / 馬番 (例: 15 ドウデュース)",
  },
  {
    key: "taiko",
    symbol: "◯",
    label: "対抗",
    fullLabel: "◯ 対抗",
    badgeClass: "mark-taiko",
    triggerClass: styles.markTriggerTaiko,
    placeholder: "対抗馬名 / 馬番 (例: 6 ジャスティンパレス)",
  },
  {
    key: "anago",
    symbol: "▲",
    label: "単穴",
    fullLabel: "▲ 単穴",
    badgeClass: "mark-anago",
    triggerClass: styles.markTriggerAnago,
    placeholder: "単穴馬名 / 馬番 (複数可)",
  },
  {
    key: "renge",
    symbol: "△",
    label: "連下",
    fullLabel: "△ 連下",
    badgeClass: "mark-renge",
    triggerClass: styles.markTriggerRenge,
    placeholder: "連下馬名 / 馬番 (複数可)",
  },
  {
    key: "hoshi",
    symbol: "☆",
    label: "星",
    fullLabel: "☆ 星",
    badgeClass: "mark-hoshi",
    triggerClass: styles.markTriggerHoshi,
    placeholder: "星・特注馬名 / 馬番 (複数可)",
  },
  {
    key: "check",
    symbol: "✓",
    label: "チェック",
    fullLabel: "✓ チェック",
    badgeClass: "mark-check",
    triggerClass: styles.markTriggerCheck,
    placeholder: "チェック・注意馬名 / 馬番 (複数可)",
  },
];

const LOG_SORT_OPTIONS: readonly { key: LogSortKey; label: string }[] = [
  { key: "date", label: "📅 開催日" },
  { key: "created", label: "🕒 登録順" },
  { key: "income", label: "💰 収支" },
  { key: "payout", label: "🏆 払戻額" },
  { key: "recovery", label: "📈 回収率" },
];

function getTodayDateString(): string {
  const d = new Date();
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function getWeekRange(d: Date): {
  startStr: string;
  endStr: string;
  label: string;
} {
  const target = new Date(d);
  const day = target.getDay(); // 0 (Sun) to 6 (Sat)
  const diffToMonday = day === 0 ? -6 : 1 - day;

  const monday = new Date(target);
  monday.setDate(target.getDate() + diffToMonday);

  const sunday = new Date(monday);
  sunday.setDate(monday.getDate() + 6);

  const mYear = monday.getFullYear();
  const mMonth = String(monday.getMonth() + 1).padStart(2, "0");
  const mDate = String(monday.getDate()).padStart(2, "0");

  const sYear = sunday.getFullYear();
  const sMonth = String(sunday.getMonth() + 1).padStart(2, "0");
  const sDate = String(sunday.getDate()).padStart(2, "0");

  let label = `${mYear}/${mMonth}/${mDate} 〜 ${sMonth}/${sDate}`;
  if (mYear !== sYear) {
    label = `${mYear}/${mMonth}/${mDate} 〜 ${sYear}/${sMonth}/${sDate}`;
  }

  const startStr = `${mYear}-${mMonth}-${mDate}`;
  const endStr = `${sYear}-${sMonth}-${sDate}`;

  return { startStr, endStr, label };
}

function getMonthRange(d: Date): {
  startStr: string;
  endStr: string;
  label: string;
} {
  const y = d.getFullYear();
  const m = d.getMonth();
  const end = new Date(y, m + 1, 0);
  const startStr = `${y}-${String(m + 1).padStart(2, "0")}-01`;
  const endStr = `${y}-${String(m + 1).padStart(2, "0")}-${String(end.getDate()).padStart(2, "0")}`;
  const label = `${y}年 ${m + 1}月`;
  return { startStr, endStr, label };
}

function getYearRange(d: Date): {
  startStr: string;
  endStr: string;
  label: string;
} {
  const y = d.getFullYear();
  const startStr = `${y}-01-01`;
  const endStr = `${y}-12-31`;
  const label = `${y}年`;
  return { startStr, endStr, label };
}

// Classify race grade / class
function classifyGrade(raceName: string): string {
  const n = (raceName || "").toUpperCase();
  if (
    n.includes("G1") ||
    n.includes("Ｇ１") ||
    n.includes("GⅠ") ||
    n.includes("JPN1") ||
    n.includes("ＪＰＮ１")
  )
    return "G1";
  if (
    n.includes("G2") ||
    n.includes("Ｇ２") ||
    n.includes("GⅡ") ||
    n.includes("JPN2") ||
    n.includes("ＪＰＮ２")
  )
    return "G2";
  if (
    n.includes("G3") ||
    n.includes("Ｇ３") ||
    n.includes("GⅢ") ||
    n.includes("JPN3") ||
    n.includes("ＪＰＮ３")
  )
    return "G3";
  if (n.includes("重賞")) return "重賞";
  if (
    n.includes("OP") ||
    n.includes("オープン") ||
    n.includes("リステッド") ||
    n.includes("(L)")
  )
    return "オープン・L";
  if (
    n.includes("3勝クラス") ||
    n.includes("３勝クラス") ||
    n.includes("1600万")
  )
    return "3勝クラス";
  if (
    n.includes("2勝クラス") ||
    n.includes("２勝クラス") ||
    n.includes("1000万")
  )
    return "2勝クラス";
  if (
    n.includes("1勝クラス") ||
    n.includes("１勝クラス") ||
    n.includes("500万")
  )
    return "1勝クラス";
  if (n.includes("新馬")) return "新馬戦";
  if (n.includes("未勝利")) return "未勝利戦";
  return "平場・その他";
}

// Extract Jockey name from prediction text or fetched horses
function extractJockey(
  str: string,
  fetchedHorses?: ScrapedHorse[],
  resultList?: RaceResult[],
): string | null {
  if (!str) return null;
  const match = str.match(/\(([^)]+)\)/);
  if (match) return match[1].trim();

  // Try matching horse number
  const horseNumMatch = str.match(/\b\d+\b/);
  if (horseNumMatch) {
    const numStr = horseNumMatch[0];
    if (fetchedHorses && fetchedHorses.length > 0) {
      const found = fetchedHorses.find((h) => String(h.umaban) === numStr);
      if (found && found.jockey) return found.jockey.trim();
    }
    if (resultList && resultList.length > 0) {
      const found = resultList.find((r) => String(r.horseNumber) === numStr);
      if (found && found.jockey) return found.jockey.trim();
    }
  }
  return null;
}

export default function Home() {
  const [memos, setMemos] = useState<MemoData[]>([]);
  const [activeMemoId, setActiveMemoId] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [isFetching, setIsFetching] = useState(false);
  const [fetchedHorses, setFetchedHorses] = useState<ScrapedHorse[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const editingIdRef = useRef<string | null>(null);
  const [netkeibaUrl, setNetkeibaUrl] = useState("");
  const [viewMode, setViewMode] = useState<"list" | "calendar" | "analytics">(
    "list",
  );
  const [preEditViewMode, setPreEditViewMode] = useState<
    "list" | "calendar" | "analytics" | null
  >(null);
  const [calendarDate, setCalendarDate] = useState(new Date());
  const [selectedDateStr, setSelectedDateStr] = useState<string | null>(null);

  // Analytics sub-tab & sorting states
  const [analyticsTab, setAnalyticsTab] = useState<
    "track" | "jockey" | "ticketType" | "grade" | "prediction"
  >("track");
  const [analyticsSortBy, setAnalyticsSortBy] = useState<
    "recoveryRate" | "races" | "income"
  >("recoveryRate");

  // Log History sorting states
  const [logSortBy, setLogSortBy] = useState<LogSortKey>("date");
  const [logSortOrder, setLogSortOrder] = useState<"desc" | "asc">("desc");

  // Active GUI index and select states for wagers tickets
  const [activeTicketGuiIndex, setActiveTicketGuiIndex] = useState<
    number | null
  >(null);
  const [guiBetType, setGuiBetType] = useState<"normal" | "nagashi" | "box">(
    "normal",
  );
  const [guiNagashiAxisCount, setGuiNagashiAxisCount] = useState<1 | 2>(1);
  const [guiNagashiOption, setGuiNagashiOption] = useState<string>("default");
  const [guiSelection1, setGuiSelection1] = useState<number[]>([]);
  const [guiSelection2, setGuiSelection2] = useState<number[]>([]);
  const [guiSelection3, setGuiSelection3] = useState<number[]>([]);

  const resetTicketGuiState = () => {
    setActiveTicketGuiIndex(null);
    setGuiBetType("normal");
    setGuiNagashiAxisCount(1);
    setGuiNagashiOption("default");
    setGuiSelection1([]);
    setGuiSelection2([]);
    setGuiSelection3([]);
  };

  const createDefaultTicket = (): Omit<TicketData, "id"> => ({
    type: "単勝",
    selection: "",
    investment: 100,
    payout: 0,
    isHit: false,
  });

  // Get calendar grid days (including padding from prev/next month)
  const getCalendarDays = (year: number, month: number) => {
    const firstDay = new Date(year, month, 1);
    const lastDay = new Date(year, month + 1, 0);

    const startOffset = firstDay.getDay();
    const totalDays = lastDay.getDate();

    const days: { dateStr: string; dayNum: number; isCurrentMonth: boolean }[] =
      [];

    // Padding from previous month
    const prevMonthLastDay = new Date(year, month, 0).getDate();
    for (let i = startOffset - 1; i >= 0; i--) {
      const prevDate = new Date(year, month - 1, prevMonthLastDay - i);
      const offset = prevDate.getTimezoneOffset();
      const localPrevDate = new Date(prevDate.getTime() - offset * 60 * 1000);
      days.push({
        dateStr: localPrevDate.toISOString().split("T")[0],
        dayNum: prevMonthLastDay - i,
        isCurrentMonth: false,
      });
    }

    // Current month days
    for (let i = 1; i <= totalDays; i++) {
      const d = new Date(year, month, i);
      const offset = d.getTimezoneOffset();
      const localD = new Date(d.getTime() - offset * 60 * 1000);
      days.push({
        dateStr: localD.toISOString().split("T")[0],
        dayNum: i,
        isCurrentMonth: true,
      });
    }

    // Padding for next month
    const remainingCells = (7 - (days.length % 7)) % 7;
    for (let i = 1; i <= remainingCells; i++) {
      const nextDate = new Date(year, month + 1, i);
      const offset = nextDate.getTimezoneOffset();
      const localNextDate = new Date(nextDate.getTime() - offset * 60 * 1000);
      days.push({
        dateStr: localNextDate.toISOString().split("T")[0],
        dayNum: i,
        isCurrentMonth: false,
      });
    }

    return days;
  };

  // Scraped results data
  const [scrapedPayouts, setScrapedPayouts] = useState<
    Record<string, { selection: string; amount: number }[]>
  >({});
  const [scrapedResults, setScrapedResults] = useState<RaceResult[]>([]);

  // Form states
  const [date, setDate] = useState(getTodayDateString);
  const lastRegisteredDateRef = useRef<string>(getTodayDateString());
  const [track, setTrack] = useState("東京");
  const [raceNumber, setRaceNumber] = useState("11");
  const [raceName, setRaceName] = useState("");
  const [honmei, setHonmei] = useState("");
  const [taiko, setTaiko] = useState("");
  const [anago, setAnago] = useState("");
  const [renge, setRenge] = useState("");
  const [hoshi, setHoshi] = useState("");
  const [check, setCheck] = useState("");
  const [openMarkDropdownUmaban, setOpenMarkDropdownUmaban] = useState<
    number | null
  >(null);
  const [memoText, setMemoText] = useState("");
  const [urlInput, setUrlInput] = useState("");

  // Multiple Tickets Form State (Default unit investment is now 100 Yen)
  const [tickets, setTickets] = useState<Omit<TicketData, "id">[]>([
    createDefaultTicket(),
  ]);
  const [syncingMemoId, setSyncingMemoId] = useState<string | null>(null);

  // Statistics Period Filter State (All, Week, Month, Year)
  const [statsPeriod, setStatsPeriod] = useState<StatsPeriod>("all");
  const [statsReferenceDate, setStatsReferenceDate] = useState<Date>(
    new Date(),
  );

  // Helper to load and sync data from DB
  const refreshMemos = async () => {
    const data = await getMemos();
    setMemos(data);
  };

  // Load memos on mount
  useEffect(() => {
    refreshMemos();
  }, []);

  // Close mark dropdown on outside click or Escape key
  useEffect(() => {
    if (openMarkDropdownUmaban === null) return;

    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target?.closest("[data-mark-dropdown]")) {
        setOpenMarkDropdownUmaban(null);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpenMarkDropdownUmaban(null);
      }
    };

    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [openMarkDropdownUmaban]);

  // Toast handler
  const showToast = (message: string) => {
    setToastMessage(message);
    setTimeout(() => {
      setToastMessage(null);
    }, 3000);
  };

  // Period label and memo filtering for statistics
  const { filteredStatsMemos, statsPeriodLabel } = useMemo(() => {
    if (statsPeriod === "all") {
      return {
        filteredStatsMemos: memos,
        statsPeriodLabel: "全期間",
      };
    }

    let startStr = "";
    let endStr = "";
    let label = "";

    if (statsPeriod === "week") {
      const range = getWeekRange(statsReferenceDate);
      startStr = range.startStr;
      endStr = range.endStr;
      label = range.label;
    } else if (statsPeriod === "month") {
      const range = getMonthRange(statsReferenceDate);
      startStr = range.startStr;
      endStr = range.endStr;
      label = range.label;
    } else {
      const range = getYearRange(statsReferenceDate);
      startStr = range.startStr;
      endStr = range.endStr;
      label = range.label;
    }

    const filtered = memos.filter((m) => {
      const mDate = normalizeDate(m.date);
      return mDate >= startStr && mDate <= endStr;
    });

    return {
      filteredStatsMemos: filtered,
      statsPeriodLabel: label,
    };
  }, [memos, statsPeriod, statsReferenceDate]);

  // Helper: Calculate actual investment for a single ticket
  const getTicketCost = (t: Omit<TicketData, "id"> | TicketData) => {
    return t.investment;
  };

  // Sorted memos for Log History
  const sortedMemos = useMemo(() => {
    const indexed = memos.map((memo, index) => {
      const totalInvest = memo.tickets.reduce(
        (sum, t) => sum + getTicketCost(t),
        0,
      );
      const totalPay = memo.tickets.reduce((sum, t) => sum + t.payout, 0);
      const income = totalPay - totalInvest;
      const recovery = totalInvest > 0 ? (totalPay / totalInvest) * 100 : 0;
      const normDate = normalizeDate(memo.date);
      const raceNum = parseInt(memo.raceNumber, 10) || 0;
      const hasConfirmedResult =
        memo.tickets.length > 0 && memo.result !== "pending";
      return {
        memo,
        index,
        totalInvest,
        totalPay,
        income,
        recovery,
        normDate,
        raceNum,
        hasConfirmedResult,
      };
    });

    const dir = logSortOrder === "desc" ? -1 : 1;

    indexed.sort((a, b) => {
      if (logSortBy === "created") {
        // index 0 is newest createdAt in DB
        return logSortOrder === "desc" ? a.index - b.index : b.index - a.index;
      }

      if (logSortBy === "date") {
        const dateCmp = a.normDate.localeCompare(b.normDate);
        if (dateCmp !== 0) return dateCmp * dir;
        const raceCmp = a.raceNum - b.raceNum;
        if (raceCmp !== 0) return raceCmp * dir;
        return a.index - b.index;
      }

      // Place pending / no-ticket records at the end when sorting by financial metrics
      if (
        logSortBy === "income" ||
        logSortBy === "payout" ||
        logSortBy === "recovery"
      ) {
        if (a.hasConfirmedResult !== b.hasConfirmedResult) {
          return a.hasConfirmedResult ? -1 : 1;
        }
      }

      if (logSortBy === "income") {
        if (a.income !== b.income) return (a.income - b.income) * dir;
      } else if (logSortBy === "payout") {
        if (a.totalPay !== b.totalPay) return (a.totalPay - b.totalPay) * dir;
      } else if (logSortBy === "recovery") {
        if (a.recovery !== b.recovery) return (a.recovery - b.recovery) * dir;
        if (a.income !== b.income) return (a.income - b.income) * dir;
      }

      // Tie-breaker: newest race date & race number first
      const dateCmp = b.normDate.localeCompare(a.normDate);
      if (dateCmp !== 0) return dateCmp;
      const raceCmp = b.raceNum - a.raceNum;
      if (raceCmp !== 0) return raceCmp;
      return a.index - b.index;
    });

    return indexed.map((item) => item.memo);
  }, [memos, logSortBy, logSortOrder]);

  // Filtered memos to display in list or calendar view
  const displayedMemos = useMemo(() => {
    if (viewMode === "list") return sortedMemos;
    if (!selectedDateStr) return [];
    const targetDate = normalizeDate(selectedDateStr);
    return sortedMemos.filter(
      (memo) => normalizeDate(memo.date) === targetDate,
    );
  }, [sortedMemos, viewMode, selectedDateStr]);

  const handleLogSortChange = (key: LogSortKey) => {
    if (logSortBy === key) {
      setLogSortOrder((prev) => (prev === "desc" ? "asc" : "desc"));
    } else {
      setLogSortBy(key);
      setLogSortOrder("desc");
    }
  };

  // Calculate Aggregated Statistics (Scoped to selected period)
  const totalInvestment = filteredStatsMemos.reduce((sum, memo) => {
    return sum + memo.tickets.reduce((tSum, t) => tSum + getTicketCost(t), 0);
  }, 0);

  const totalPayout = filteredStatsMemos.reduce((sum, memo) => {
    return sum + memo.tickets.reduce((tSum, t) => tSum + t.payout, 0);
  }, 0);

  const totalIncome = totalPayout - totalInvestment;
  const recoveryRate =
    totalInvestment > 0 ? Math.round((totalPayout / totalInvestment) * 100) : 0;

  const totalRacesWithResult = filteredStatsMemos.filter(
    (item) => item.result !== "pending",
  ).length;
  const hitRaces = filteredStatsMemos.filter((item) => item.result === "hit").length;
  const hitRate =
    totalRacesWithResult > 0
      ? Math.round((hitRaces / totalRacesWithResult) * 100)
      : 0;

  const periodLabelMap: Record<
    StatsPeriod,
    { income: string; recovery: string; hit: string }
  > = {
    all: { income: "通算収支", recovery: "回収率", hit: "的中率" },
    week: { income: "週間収支", recovery: "週間回収率", hit: "週間的中率" },
    month: { income: "月間収支", recovery: "月間回収率", hit: "月間的中率" },
    year: { income: "年間収支", recovery: "年間回収率", hit: "年間的中率" },
  };

  // Aggregated Analytics Computation
  const analyticsData = useMemo(() => {
    // 1. TRACK / COURSE STATS
    const trackMap: Record<
      string,
      { track: string; races: number; hits: number; invest: number; payout: number }
    > = {};

    // 2. TICKET TYPE STATS
    const typeMap: Record<
      string,
      { type: string; count: number; hits: number; invest: number; payout: number }
    > = {};

    // 3. JOCKEY STATS (Honmei Jockey)
    const jockeyMap: Record<
      string,
      {
        jockey: string;
        races: number;
        hits: number;
        invest: number;
        payout: number;
        wins: number;
        top2: number;
        top3: number;
      }
    > = {};

    // 4. GRADE STATS
    const gradeMap: Record<
      string,
      { grade: string; races: number; hits: number; invest: number; payout: number }
    > = {};

    // 5. PREDICTION MARKS STATS
    const markStats: Record<
      MarkType,
      { mark: string; count: number; win: number; top2: number; top3: number; out: number }
    > = {
      honmei: { mark: "◎ 本命", count: 0, win: 0, top2: 0, top3: 0, out: 0 },
      taiko: { mark: "◯ 対抗", count: 0, win: 0, top2: 0, top3: 0, out: 0 },
      anago: { mark: "▲ 単穴", count: 0, win: 0, top2: 0, top3: 0, out: 0 },
      renge: { mark: "△ 連下", count: 0, win: 0, top2: 0, top3: 0, out: 0 },
      hoshi: { mark: "☆ 星", count: 0, win: 0, top2: 0, top3: 0, out: 0 },
      check: { mark: "✓ チェック", count: 0, win: 0, top2: 0, top3: 0, out: 0 },
    };

    for (const m of filteredStatsMemos) {
      const tInv = m.tickets.reduce((sum, t) => sum + getTicketCost(t), 0);
      const tPay = m.tickets.reduce((sum, t) => sum + t.payout, 0);
      const isHit = m.result === "hit";

      // 1. Track
      const trk = m.track || "その他";
      if (!trackMap[trk]) {
        trackMap[trk] = { track: trk, races: 0, hits: 0, invest: 0, payout: 0 };
      }
      trackMap[trk].races += 1;
      trackMap[trk].invest += tInv;
      trackMap[trk].payout += tPay;
      if (isHit) trackMap[trk].hits += 1;

      // 2. Ticket Types
      for (const t of m.tickets) {
        const normType = normalizeTicketType(t.type);
        if (!typeMap[normType]) {
          typeMap[normType] = {
            type: normType,
            count: 0,
            hits: 0,
            invest: 0,
            payout: 0,
          };
        }
        typeMap[normType].count += 1;
        typeMap[normType].invest += getTicketCost(t);
        typeMap[normType].payout += t.payout;
        if (t.isHit || t.payout > 0) typeMap[normType].hits += 1;
      }

      // 3. Jockey (Honmei)
      const j = extractJockey(m.prediction.honmei, m.fetchedHorses, m.resultList);
      if (j) {
        if (!jockeyMap[j]) {
          jockeyMap[j] = {
            jockey: j,
            races: 0,
            hits: 0,
            invest: 0,
            payout: 0,
            wins: 0,
            top2: 0,
            top3: 0,
          };
        }
        jockeyMap[j].races += 1;
        jockeyMap[j].invest += tInv;
        jockeyMap[j].payout += tPay;
        if (isHit) jockeyMap[j].hits += 1;

        if (m.resultList && m.resultList.length > 0) {
          const horseNumMatch = m.prediction.honmei.match(/\b\d+\b/);
          if (horseNumMatch) {
            const num = horseNumMatch[0];
            const found = m.resultList.find((r) => String(r.horseNumber) === num);
            if (found) {
              if (found.rank === 1) jockeyMap[j].wins += 1;
              if (found.rank <= 2) jockeyMap[j].top2 += 1;
              if (found.rank <= 3) jockeyMap[j].top3 += 1;
            }
          }
        }
      }

      // 4. Grade
      const g = classifyGrade(m.raceName);
      if (!gradeMap[g]) {
        gradeMap[g] = { grade: g, races: 0, hits: 0, invest: 0, payout: 0 };
      }
      gradeMap[g].races += 1;
      gradeMap[g].invest += tInv;
      gradeMap[g].payout += tPay;
      if (isHit) gradeMap[g].hits += 1;

      // 5. Prediction Marks
      if (m.resultList && m.resultList.length > 0) {
        const top1Num = m.resultList.find((r) => r.rank === 1)?.horseNumber;
        const top2Nums = m.resultList
          .filter((r) => r.rank <= 2)
          .map((r) => String(r.horseNumber));
        const top3Nums = m.resultList
          .filter((r) => r.rank <= 3)
          .map((r) => String(r.horseNumber));

        const markEntries: {
          key: MarkType;
          str: string;
        }[] = [
          { key: "honmei", str: m.prediction.honmei },
          { key: "taiko", str: m.prediction.taiko },
          { key: "anago", str: m.prediction.anago },
          { key: "renge", str: m.prediction.renge },
          { key: "hoshi", str: m.prediction.hoshi },
          { key: "check", str: m.prediction.check },
        ];

        for (const { key, str } of markEntries) {
          if (!str) continue;
          const matches = str.match(/\b\d+\b/g) || [];
          for (const num of Array.from(new Set(matches))) {
            markStats[key].count += 1;
            if (num === String(top1Num)) markStats[key].win += 1;
            if (top2Nums.includes(num)) markStats[key].top2 += 1;
            if (top3Nums.includes(num)) markStats[key].top3 += 1;
            if (!top3Nums.includes(num)) markStats[key].out += 1;
          }
        }
      }
    }

    // Sort function helper
    const sortList = <
      T extends { recoveryRate: number; invest: number; income: number },
    >(
      list: T[],
      countKey: keyof T,
    ) => {
      return [...list].sort((a, b) => {
        if (analyticsSortBy === "recoveryRate") {
          return (
            b.recoveryRate - a.recoveryRate ||
            (b[countKey] as number) - (a[countKey] as number)
          );
        }
        if (analyticsSortBy === "races") {
          return (
            (b[countKey] as number) - (a[countKey] as number) ||
            b.recoveryRate - a.recoveryRate
          );
        }
        return b.income - a.income || b.recoveryRate - a.recoveryRate;
      });
    };

    const trackList = sortList(
      Object.values(trackMap).map((t) => ({
        ...t,
        income: t.payout - t.invest,
        recoveryRate:
          t.invest > 0 ? Math.round((t.payout / t.invest) * 100) : 0,
        hitRate: t.races > 0 ? Math.round((t.hits / t.races) * 100) : 0,
      })),
      "races",
    );

    const typeList = sortList(
      Object.values(typeMap).map((t) => ({
        ...t,
        income: t.payout - t.invest,
        recoveryRate:
          t.invest > 0 ? Math.round((t.payout / t.invest) * 100) : 0,
        hitRate: t.count > 0 ? Math.round((t.hits / t.count) * 100) : 0,
      })),
      "count",
    );

    const jockeyList = sortList(
      Object.values(jockeyMap).map((j) => ({
        ...j,
        income: j.payout - j.invest,
        recoveryRate:
          j.invest > 0 ? Math.round((j.payout / j.invest) * 100) : 0,
        hitRate: j.races > 0 ? Math.round((j.hits / j.races) * 100) : 0,
        winRate: j.races > 0 ? Math.round((j.wins / j.races) * 100) : 0,
        top2Rate: j.races > 0 ? Math.round((j.top2 / j.races) * 100) : 0,
        top3Rate: j.races > 0 ? Math.round((j.top3 / j.races) * 100) : 0,
      })),
      "races",
    );

    const gradeList = sortList(
      Object.values(gradeMap).map((g) => ({
        ...g,
        income: g.payout - g.invest,
        recoveryRate:
          g.invest > 0 ? Math.round((g.payout / g.invest) * 100) : 0,
        hitRate: g.races > 0 ? Math.round((g.hits / g.races) * 100) : 0,
      })),
      "races",
    );

    const predictionList = Object.values(markStats).map((s) => ({
      ...s,
      winRate: s.count > 0 ? Math.round((s.win / s.count) * 100) : 0,
      top2Rate: s.count > 0 ? Math.round((s.top2 / s.count) * 100) : 0,
      top3Rate: s.count > 0 ? Math.round((s.top3 / s.count) * 100) : 0,
    }));

    return {
      trackList,
      typeList,
      jockeyList,
      gradeList,
      predictionList,
    };
  }, [filteredStatsMemos, analyticsSortBy]);

  // Toggle Accordion Detail
  const toggleDetail = (id: string) => {
    setActiveMemoId(activeMemoId === id ? null : id);
  };

  // Dynamic ticket row actions (Default investment is now 100 Yen)
  const handleAddTicket = () => {
    const honmeiNum = honmei ? honmei.match(/^\s*(\d+)/)?.[1] || "" : "";
    setTickets([
      ...tickets,
      {
        type: "単勝",
        selection: honmeiNum,
        investment: 100,
        payout: 0,
        isHit: false,
      },
    ]);
  };

  const handleRemoveTicket = (index: number) => {
    setTickets(tickets.filter((_, i) => i !== index));
    if (activeTicketGuiIndex === index) {
      resetTicketGuiState();
    } else if (activeTicketGuiIndex !== null && activeTicketGuiIndex > index) {
      setActiveTicketGuiIndex(activeTicketGuiIndex - 1);
    }
  };

  // Triggers updates for selections and auto-fills investment if combos are matched
  const handleTicketChange = (
    index: number,
    key: keyof Omit<TicketData, "id">,
    value: any,
  ) => {
    const newTickets = tickets.map((t, i) => {
      if (i !== index) return t;
      const updated = { ...t };
      if (key === "selection") {
        updated.selection = value;
        // Auto-compute combinations count and fill total investment (200 Yen per horse for 応援馬券, 100 Yen per combo for others)
        const combos = expandTicketSelection(updated.type, value);
        if (combos.length > 0) {
          const unitCost =
            normalizeTicketType(updated.type) === "応援馬券"
              ? 200
              : 100;
          updated.investment = unitCost * combos.length;
        }
      } else if (key === "type") {
        updated.type = value;
        // Re-compute combos count on type change
        const combos = expandTicketSelection(value, updated.selection);
        if (combos.length > 0) {
          const unitCost =
            normalizeTicketType(value) === "応援馬券" ? 200 : 100;
          updated.investment = unitCost * combos.length;
        }
      } else {
        (updated as any)[key] =
          key === "investment" || key === "payout" ? Number(value) || 0 : value;
      }
      return updated;
    });

    if (scrapedPayouts && Object.keys(scrapedPayouts).length > 0) {
      setTickets(calculateTicketsPayout(newTickets, scrapedPayouts));
    } else {
      setTickets(newTickets);
    }
  };

  // Auto-calculate payouts based on scraped dividends (supports multi-hits for BOX/Formations)
  const handleAutoCalculatePayouts = () => {
    if (!scrapedPayouts || Object.keys(scrapedPayouts).length === 0) {
      showToast("払戻金データがありません。レース結果を取得してください。");
      return;
    }

    const updatedTickets = calculateTicketsPayout(tickets, scrapedPayouts);
    setTickets(updatedTickets);
    showToast("払戻金・的中状況を自動計算しました！");
  };

  // Apply scraped race data to form state
  const applyFetchedRaceData = (
    data: {
      date?: string;
      track?: string;
      raceNumber?: string;
      raceName?: string;
      horses?: ScrapedHorse[];
      payouts?: Record<string, { selection: string; amount: number }[]>;
      results?: RaceResult[];
      url?: string;
    },
    fallbackUrl?: string,
  ) => {
    if (data.date) setDate(data.date);
    if (data.track) setTrack(data.track);
    if (data.raceNumber) setRaceNumber(data.raceNumber);
    if (data.raceName) setRaceName(data.raceName);

    // Reset predictions and load horses
    setHonmei("");
    setTaiko("");
    setAnago("");
    setRenge("");
    setHoshi("");
    setCheck("");
    setOpenMarkDropdownUmaban(null);

    // Reset tickets and GUI markcard selection for the new race
    setTickets([createDefaultTicket()]);
    resetTicketGuiState();

    // Sort fetched horses by Umaban
    const sortedHorses = (data.horses || []).sort(
      (a: ScrapedHorse, b: ScrapedHorse) => a.umaban - b.umaban,
    );
    setFetchedHorses(sortedHorses);

    // Load payouts and finishing order
    if (data.payouts && Object.keys(data.payouts).length > 0) {
      setScrapedPayouts(data.payouts);
    } else {
      setScrapedPayouts({});
    }

    if (data.results && data.results.length > 0) {
      setScrapedResults(data.results);
      showToast(
        `「${data.track || ""} ${data.raceNumber ? data.raceNumber + "R " : ""}${data.raceName || ""}」の情報、結果、払戻金を自動取得しました！`,
      );
    } else {
      setScrapedResults([]);
      showToast(
        `「${data.track || ""} ${data.raceNumber ? data.raceNumber + "R " : ""}${data.raceName || ""}」の出走馬情報を取得しました！`,
      );
    }

    // Generate and save netkeiba link
    let finalUrl = data.url || fallbackUrl || "";
    if (finalUrl && !finalUrl.startsWith("http")) {
      const idMatch = finalUrl.match(/\b\d{12}\b/);
      if (idMatch) {
        const trackCode = idMatch[0].substring(4, 6);
        const isNar = parseInt(trackCode, 10) >= 30;
        const domain = isNar
          ? "https://nar.netkeiba.com"
          : "https://race.netkeiba.com";
        finalUrl = `${domain}/race/result.html?race_id=${idMatch[0]}`;
      }
    }
    setNetkeibaUrl(finalUrl);
  };

  // Fetch race information based on Date + Track + Race Number
  const handleFetchByConditions = async () => {
    if (!date) {
      showToast("日付を選択してください");
      return;
    }
    if (!track) {
      showToast("開催場を選択してください");
      return;
    }
    if (!raceNumber) {
      showToast("レース番号を選択してください");
      return;
    }

    setIsFetching(true);
    showToast(`「${date} ${track} ${raceNumber}R」のレース情報を検索中...`);

    try {
      const query = new URLSearchParams({
        date,
        track,
        raceNumber,
      });
      const response = await fetch(`/api/scrape?${query.toString()}`);
      if (!response.ok) {
        const errJson = await response.json().catch(() => ({}));
        throw new Error(errJson.error || "取得に失敗しました");
      }

      const data = await response.json();
      applyFetchedRaceData(data);
    } catch (err: unknown) {
      console.warn("Fetch by conditions failed:", err);
      const msg =
        err instanceof Error
          ? err.message
          : "レース情報が見つかりませんでした。開催日やレース番号をご確認ください。";
      showToast(msg);
    } finally {
      setIsFetching(false);
    }
  };

  // Handle URL fetch (or fallback to conditions if URL is empty)
  const handleFetchRaceInfo = async () => {
    if (!urlInput.trim()) {
      if (date && track && raceNumber) {
        await handleFetchByConditions();
        return;
      }
      showToast("レースURLまたはIDを入力するか、日付・開催場・レース番号を選択してください");
      return;
    }

    setIsFetching(true);
    showToast("レース情報を検索中...");

    try {
      const response = await fetch(
        `/api/scrape?url=${encodeURIComponent(urlInput.trim())}`,
      );
      if (!response.ok) {
        const errJson = await response.json().catch(() => ({}));
        throw new Error(errJson.error || "取得に失敗しました");
      }

      const data = await response.json();
      applyFetchedRaceData(data, urlInput.trim());
      setUrlInput("");
    } catch (err: unknown) {
      console.warn("Fetch by URL failed:", err);
      const msg = err instanceof Error ? err.message : "URLからの取得に失敗しました";
      showToast(msg);
    } finally {
      setIsFetching(false);
    }
  };

  const formatHorseEntry = (horse: ScrapedHorse) =>
    horse.jockey
      ? `${horse.umaban} ${horse.horseName} (${horse.jockey})`
      : `${horse.umaban} ${horse.horseName}`;

  const doesTokenMatchHorse = (token: string, horse: ScrapedHorse) => {
    const trimmed = token.trim();
    if (!trimmed) return false;
    if (trimmed === formatHorseEntry(horse)) return true;
    const parts = trimmed.split(/\s+/);
    const tokenNum = parts[0];
    const tokenName = parts[1];
    return (
      tokenNum === String(horse.umaban) ||
      (Boolean(horse.horseName) && tokenName === horse.horseName)
    );
  };

  // Helper: Check if a horse is already selected as a specific prediction mark
  const isHorseMarked = (horse: ScrapedHorse, markType: MarkType) => {
    const markValues: Record<MarkType, string> = {
      honmei,
      taiko,
      anago,
      renge,
      hoshi,
      check,
    };
    const val = markValues[markType];
    if (!val) return false;

    const tokens = val
      .split(/[,、]\s*/)
      .map((x) => x.trim())
      .filter(Boolean);
    return tokens.some((token) => doesTokenMatchHorse(token, horse));
  };

  // Helper: Get the single prediction mark assigned to a horse (if any)
  const getHorseSelectedMark = (horse: ScrapedHorse): MarkType | null => {
    for (const def of MARK_DEFINITIONS) {
      if (isHorseMarked(horse, def.key)) {
        return def.key;
      }
    }
    return null;
  };

  // Helper: Retrieve a matching prediction mark for a result horse number and name
  const getHorseMark = (
    horseNum: string,
    horseName: string,
    prediction: {
      honmei: string;
      taiko: string;
      anago: string;
      renge: string;
      hoshi?: string;
      check?: string;
    },
  ) => {
    const cleanNum = horseNum.trim();
    const cleanName = horseName.trim();

    const matches = (val?: string) => {
      if (!val) return false;
      const tokens = val.split(/[,、]\s*/).map((x) => x.trim());
      return tokens.some((token) => {
        const parts = token.split(/\s+/);
        const tokenNum = parts[0];
        const tokenName = parts[1];
        return (
          (Boolean(cleanNum) && tokenNum === cleanNum) ||
          (Boolean(cleanName) && tokenName === cleanName)
        );
      });
    };

    if (matches(prediction.honmei))
      return { symbol: "◎", className: "mark-honmei" };
    if (matches(prediction.taiko))
      return { symbol: "◯", className: "mark-taiko" };
    if (matches(prediction.anago))
      return { symbol: "▲", className: "mark-anago" };
    if (matches(prediction.renge))
      return { symbol: "△", className: "mark-renge" };
    if (matches(prediction.hoshi))
      return { symbol: "☆", className: "mark-hoshi" };
    if (matches(prediction.check))
      return { symbol: "✓", className: "mark-check" };
    return null;
  };

  // Assign a single prediction mark to a horse (removes the horse from any other mark first)
  const handleSelectHorseMark = (
    horse: ScrapedHorse,
    newMark: MarkType | null,
  ) => {
    const formattedVal = formatHorseEntry(horse);
    const currentMark = getHorseSelectedMark(horse);

    const markValues: Record<MarkType, string> = {
      honmei,
      taiko,
      anago,
      renge,
      hoshi,
      check,
    };

    const setters: Record<MarkType, (val: string) => void> = {
      honmei: setHonmei,
      taiko: setTaiko,
      anago: setAnago,
      renge: setRenge,
      hoshi: setHoshi,
      check: setCheck,
    };

    // 1. Remove this horse from all marks first (1 horse = max 1 mark)
    for (const def of MARK_DEFINITIONS) {
      const val = markValues[def.key];
      if (!val) continue;
      const tokens = val
        .split(/[,、]\s*/)
        .map((x) => x.trim())
        .filter(Boolean);
      const filtered = tokens.filter((t) => !doesTokenMatchHorse(t, horse));
      const nextVal = filtered.join(", ");
      if (nextVal !== val && def.key !== newMark) {
        setters[def.key](nextVal);
      }
    }

    setOpenMarkDropdownUmaban(null);

    // 2. If clearing mark (-- selected)
    if (newMark === null) {
      if (currentMark !== null) {
        showToast(`${formattedVal} の印を解除しました`);
      }
      return;
    }

    // 3. Add horse to the newly selected mark
    const targetVal = markValues[newMark];
    const existingTokens = targetVal
      ? targetVal
          .split(/[,、]\s*/)
          .map((x) => x.trim())
          .filter(Boolean)
          .filter((t) => !doesTokenMatchHorse(t, horse))
      : [];
    const updatedVal = [...existingTokens, formattedVal].join(", ");
    setters[newMark](updatedVal);

    const markDef = MARK_DEFINITIONS.find((d) => d.key === newMark);
    if (currentMark !== newMark && markDef) {
      showToast(
        `${markDef.symbol} (${markDef.label}) に ${formattedVal} を設定しました`,
      );
    }
  };

  // Helper: Auto-calculate and update selection string in a specific ticket based on GUI selections
  const updateTicketSelectionFromGui = (
    ticketIndex: number,
    ticketType: string,
    betType: "normal" | "nagashi" | "box",
    sel1: number[],
    sel2: number[],
    sel3: number[],
    nagashiAxisCount?: 1 | 2,
    nagashiOption?: string,
  ) => {
    let resultStr = "";
    const s1 = [...sel1].sort((a, b) => a - b).join(",");
    const s2 = [...sel2].sort((a, b) => a - b).join(",");
    const s3 = [...sel3].sort((a, b) => a - b).join(",");

    const curNagashiAxis = nagashiAxisCount ?? guiNagashiAxisCount;
    const curNagashiOpt = nagashiOption ?? guiNagashiOption;

    if (betType === "box") {
      if (s1) {
        resultStr = `BOX ${s1}`;
      }
    } else if (betType === "nagashi") {
      const normType = normalizeTicketType(ticketType);

      if (normType === "馬単") {
        if (s1 && s2) {
          if (curNagashiOpt === "multi") {
            resultStr = `${s1} - ${s2} (マルチ)`;
          } else if (curNagashiOpt === "2着固定") {
            resultStr = `${s1} - ${s2} (2着固定)`;
          } else {
            resultStr = `${s1} - ${s2}`;
          }
        } else {
          resultStr = s1 || s2;
        }
      } else if (normType === "3連単") {
        if (curNagashiAxis === 2) {
          // 2頭軸: sel1 is axis 1, sel2 is axis 2, sel3 is opponents
          const axisParts: string[] = [];
          if (s1) axisParts.push(s1);
          if (s2) axisParts.push(s2);
          const sAxes = axisParts.join(",");

          if (sAxes && s3) {
            if (curNagashiOpt === "multi") {
              resultStr = `${sAxes} - ${s3} (マルチ)`;
            } else if (curNagashiOpt === "1_3着固定") {
              resultStr = `${sAxes} - ${s3} (1・3着固定)`;
            } else if (curNagashiOpt === "2_3着固定") {
              resultStr = `${sAxes} - ${s3} (2・3着固定)`;
            } else {
              resultStr = `${sAxes} - ${s3} (1・2着固定)`;
            }
          } else {
            resultStr = sAxes || s3;
          }
        } else {
          // 1頭軸: sel1 is axis, sel2 is opponents
          if (s1 && s2) {
            if (curNagashiOpt === "multi") {
              resultStr = `${s1} - ${s2} (マルチ)`;
            } else if (curNagashiOpt === "2着固定") {
              resultStr = `${s1} - ${s2} (2着固定)`;
            } else if (curNagashiOpt === "3着固定") {
              resultStr = `${s1} - ${s2} (3着固定)`;
            } else {
              resultStr = `${s1} - ${s2}`;
            }
          } else {
            resultStr = s1 || s2;
          }
        }
      } else if (normType === "3連複") {
        if (curNagashiAxis === 2) {
          // 2頭軸: sel1 is axis 1, sel2 is axis 2, sel3 is opponents
          const axisParts: string[] = [];
          if (s1) axisParts.push(s1);
          if (s2) axisParts.push(s2);
          const sAxes = axisParts.join(",");
          if (sAxes && s3) {
            resultStr = `${sAxes} - ${s3}`;
          } else {
            resultStr = sAxes || s3;
          }
        } else {
          // 1頭軸
          if (s1 && s2) {
            resultStr = `${s1} - ${s2}`;
          } else {
            resultStr = s1 || s2;
          }
        }
      } else {
        // 枠連, 馬連, ワイド
        if (s1 && s2) {
          resultStr = `${s1} - ${s2}`;
        } else {
          resultStr = s1 || s2;
        }
      }
    } else {
      const parts = [];
      if (s1) parts.push(s1);
      if (s2) parts.push(s2);
      if (s3) parts.push(s3);

      const normType = normalizeTicketType(ticketType);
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
      const requiredSections = targetSizeMap[normType] || 1;

      if (parts.length > 0) {
        resultStr = parts.slice(0, requiredSections).join(" - ");
      }
    }

    handleTicketChange(ticketIndex, "selection", resultStr);
  };

  // Helper: Reverse-parse a wagers ticket selection string to populate the GUI button highlights
  const parseSelectionToGui = (
    ticketType: string,
    selection: string,
    ticketIndex?: number,
  ) => {
    const clean = (selection || "").trim().toUpperCase();

    let betType: "normal" | "nagashi" | "box" = "normal";
    let sel1: number[] = [];
    let sel2: number[] = [];
    let sel3: number[] = [];
    let nagashiAxisCount: 1 | 2 = 1;
    let nagashiOption = "default";

    const normType = normalizeTicketType(ticketType);
    const isWakuRen = normType === "枠連";
    const maxHorseNumber = isWakuRen
      ? 8
      : fetchedHorses.length > 0
        ? Math.max(...fetchedHorses.map((h) => h.umaban), fetchedHorses.length)
        : 18;

    const parseNumbers = (str: string) => {
      return parseNumList(str)
        .map(Number)
        .filter((n) => !isNaN(n) && n > 0 && n <= maxHorseNumber);
    };

    if (clean.includes("BOX") || clean.includes("ボックス")) {
      betType = "box";
      const raw = clean.replace(/BOX|ボックス/gi, "");
      sel1 = parseNumbers(raw);
    } else {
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
        if (
          isMulti ||
          fixType !== "default" ||
          sections.length === 2
        ) {
          betType = "nagashi";
          if (isMulti) {
            nagashiOption = "multi";
          } else if (fixType === "2") {
            nagashiOption = "2着固定";
          } else if (fixType === "3") {
            nagashiOption = "3着固定";
          } else if (fixType === "1_3") {
            nagashiOption = "1_3着固定";
          } else if (fixType === "2_3") {
            nagashiOption = "2_3着固定";
          } else if (fixType === "1_2") {
            nagashiOption = "1_2着固定";
          } else {
            nagashiOption = "1着固定";
          }

          if (sections.length === 2) {
            const axisNums = parseNumbers(sections[0]);
            const oppNums = parseNumbers(sections[1]);

            if (
              (normType === "3連単" || normType === "3連複") &&
              axisNums.length === 2
            ) {
              nagashiAxisCount = 2;
              sel1 = [axisNums[0]];
              sel2 = [axisNums[1]];
              sel3 = oppNums;
              if (nagashiOption === "1着固定" || nagashiOption === "default") {
                nagashiOption = "1_2着固定";
              }
            } else {
              nagashiAxisCount = 1;
              sel1 = axisNums;
              sel2 = oppNums;
            }
          } else {
            // 3 sections typed
            if (normType === "3連単" || normType === "3連複") {
              nagashiAxisCount = 2;
              sel1 = parseNumbers(sections[0]);
              sel2 = parseNumbers(sections[1]);
              sel3 = parseNumbers(sections[2]);
            }
          }
        } else {
          // Formation
          betType = "normal";
          sel1 = parseNumbers(sections[0]);
          if (sections[1]) sel2 = parseNumbers(sections[1]);
          if (sections[2]) sel3 = parseNumbers(sections[2]);
        }
      } else if (clean) {
        sel1 = parseNumbers(clean);
      }
    }

    setGuiBetType(betType);
    setGuiNagashiAxisCount(nagashiAxisCount);
    setGuiNagashiOption(nagashiOption);
    setGuiSelection1(sel1);
    setGuiSelection2(sel2);
    setGuiSelection3(sel3);

    // If ticketIndex is provided, sanitize selection so that out-of-range numbers are removed
    if (ticketIndex !== undefined) {
      const sanitized = sanitizeTicketSelection(
        ticketType,
        selection,
        maxHorseNumber,
      );
      if (sanitized !== selection) {
        handleTicketChange(ticketIndex, "selection", sanitized);
      }
    }
  };

  // Load saved memo into form for editing
  const handleEdit = (memo: MemoData, autoAddTicket = false) => {
    resetTicketGuiState();
    setPreEditViewMode(viewMode);
    setViewMode("list");
    setEditingId(memo.id || null);
    editingIdRef.current = memo.id || null;
    setDate(memo.date);
    setTrack(memo.track);
    setRaceNumber(memo.raceNumber);
    setRaceName(memo.raceName);
    setHonmei(memo.prediction.honmei);
    setTaiko(memo.prediction.taiko);
    setAnago(memo.prediction.anago);
    setRenge(memo.prediction.renge);
    setHoshi(memo.prediction.hoshi || "");
    setCheck(memo.prediction.check || "");
    setOpenMarkDropdownUmaban(null);
    setMemoText(memo.memoText);

    const honmeiNum = memo.prediction.honmei
      ? memo.prediction.honmei.match(/^\s*(\d+)/)?.[1] || ""
      : "";

    const initialTickets =
      memo.tickets && memo.tickets.length > 0
        ? memo.tickets.map((t) => ({
            type: t.type,
            selection: t.selection,
            investment: t.investment,
            payout: t.payout,
            isHit: t.isHit,
          }))
        : autoAddTicket
          ? [
              {
                type: "単勝",
                selection: honmeiNum,
                investment: 100,
                payout: 0,
                isHit: false,
              },
            ]
          : [];

    setTickets(initialTickets);
    setScrapedResults(memo.resultList || []);
    setScrapedPayouts({});
    setNetkeibaUrl(memo.netkeibaUrl || "");

    if (memo.fetchedHorses && memo.fetchedHorses.length > 0) {
      setFetchedHorses(memo.fetchedHorses);
    } else if (memo.resultList && memo.resultList.length > 0) {
      // Fallback for legacy records: restore from resultList (typically 3 finishing horses)
      setFetchedHorses(
        memo.resultList.map((r) => ({
          waku: 1,
          umaban: parseInt(r.horseNumber, 10) || 1,
          horseName: r.horseName,
          jockey: r.jockey,
        })),
      );
    } else {
      setFetchedHorses([]);
    }

    const currentEditId = memo.id;
    if (memo.netkeibaUrl) {
      fetch(`/api/scrape?url=${encodeURIComponent(memo.netkeibaUrl)}`)
        .then((r) => r.json())
        .then((data) => {
          if (
            editingIdRef.current === currentEditId &&
            data &&
            data.payouts &&
            Object.keys(data.payouts).length > 0
          ) {
            setScrapedPayouts(data.payouts);
            if (data.results && data.results.length > 0) {
              setScrapedResults(data.results);
            }
            setTickets((prev) => calculateTicketsPayout(prev, data.payouts));
          }
        })
        .catch((e) =>
          console.warn("Failed to background fetch race payouts:", e),
        );
    }

    window.scrollTo({ top: 0, behavior: "smooth" });
    showToast("記録を編集フォームに読み込みました");
  };

  // Sync / Refresh Race Results and Payouts for a saved memo
  const handleSyncMemoPayouts = async (memo: MemoData, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!memo.netkeibaUrl) {
      showToast("netkeibaのURLが設定されていません");
      return;
    }

    setSyncingMemoId(memo.id || null);
    showToast("最新のレース結果・払戻金を取得中...");

    try {
      const response = await fetch(
        `/api/scrape?url=${encodeURIComponent(memo.netkeibaUrl)}`,
      );
      if (!response.ok) throw new Error("取得に失敗しました");
      const data = await response.json();

      if (!data.payouts || Object.keys(data.payouts).length === 0) {
        showToast("払戻金データがまだ確定していないか、取得できませんでした");
        setSyncingMemoId(null);
        return;
      }

      const recomputedTickets = calculateTicketsPayout(
        memo.tickets,
        data.payouts,
      );
      const totalInvest = recomputedTickets.reduce(
        (sum, t) => sum + getTicketCost(t),
        0,
      );
      const totalPay = recomputedTickets.reduce((sum, t) => sum + t.payout, 0);

      let finalResult: "hit" | "miss" | "pending" = "pending";
      if (totalInvest > 0) {
        if (totalPay > 0) {
          finalResult = "hit";
        } else {
          finalResult = "miss";
        }
      }

      const memoPayload: MemoData = {
        ...memo,
        result: finalResult,
        resultList:
          data.results && data.results.length > 0
            ? data.results
            : memo.resultList,
        tickets: recomputedTickets.map((t) => ({
          type: t.type,
          selection: t.selection,
          investment: t.investment,
          payout: t.payout,
          isHit: t.payout > 0 || (t as any).isHit === true,
        })),
      };

      const res = await saveMemo(memoPayload);
      if (res.success) {
        await refreshMemos();
        showToast("最新の払戻金と的中状況を同期・更新しました！");
      }
    } catch (err) {
      console.error("Error syncing memo payouts:", err);
      showToast("払戻金の取得・同期に失敗しました");
    } finally {
      setSyncingMemoId(null);
    }
  };

  // Reset form fields
  const resetFormFields = (targetDate?: string) => {
    setEditingId(null);
    editingIdRef.current = null;
    setDate(targetDate ?? lastRegisteredDateRef.current);
    setRaceName("");
    setHonmei("");
    setTaiko("");
    setAnago("");
    setRenge("");
    setHoshi("");
    setCheck("");
    setOpenMarkDropdownUmaban(null);
    setMemoText("");
    setTickets([createDefaultTicket()]);
    resetTicketGuiState();
    setFetchedHorses([]);
    setScrapedPayouts({});
    setScrapedResults([]);
    setNetkeibaUrl("");
  };

  // Cancel edit mode
  const handleCancelEdit = () => {
    resetFormFields();

    if (preEditViewMode) {
      setViewMode(preEditViewMode);
      setPreEditViewMode(null);
    }
    showToast("編集をキャンセルしました");
  };

  // Handle Add or Update Memo
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!raceName) {
      showToast("レース名を入力してください");
      return;
    }

    // Filter out tickets that have no selection specified
    const validTickets = tickets.filter(
      (t) => t.selection && t.selection.trim() !== "",
    );

    if (tickets.length > 0 && validTickets.length === 0) {
      showToast(
        "馬券の買い目を入力してください（馬券なしで保存する場合は「馬券をクリア」を押してください）",
      );
      return;
    }

    const calculatedTickets =
      validTickets.length > 0 &&
      scrapedPayouts &&
      Object.keys(scrapedPayouts).length > 0
        ? calculateTicketsPayout(validTickets, scrapedPayouts)
        : validTickets;

    const totalInvest = calculatedTickets.reduce(
      (sum, t) => sum + getTicketCost(t),
      0,
    );
    const totalPay = calculatedTickets.reduce((sum, t) => sum + t.payout, 0);

    let finalResult: "hit" | "miss" | "pending" = "pending";
    if (totalInvest > 0) {
      if (totalPay > 0) {
        finalResult = "hit";
      } else if (
        scrapedResults.length > 0 ||
        (scrapedPayouts && Object.keys(scrapedPayouts).length > 0)
      ) {
        finalResult = "miss";
      }
    }

    const memoPayload: Omit<MemoData, "id"> & { id?: string } = {
      ...(editingId ? { id: editingId } : {}),
      date: date || getTodayDateString(),
      track,
      raceNumber,
      raceName,
      prediction: { honmei, taiko, anago, renge, hoshi, check },
      memoText,
      result: finalResult,
      resultList: scrapedResults,
      netkeibaUrl: netkeibaUrl || undefined,
      fetchedHorses: fetchedHorses.length > 0 ? fetchedHorses : undefined,
      tickets: calculatedTickets.map((t) => ({
        type: t.type,
        selection: t.selection,
        investment: t.investment,
        payout: t.payout,
        isHit: t.payout > 0 || (t as any).isHit === true,
      })),
    };

    const res = await saveMemo(memoPayload);
    if (res.success) {
      const savedDate = memoPayload.date;
      lastRegisteredDateRef.current = savedDate;
      const targetViewMode = preEditViewMode || viewMode;
      if (targetViewMode === "calendar") {
        setSelectedDateStr(savedDate);
        // Safely set calendar month view avoiding timezone shift
        const [y, m] = savedDate.split("-").map(Number);
        setCalendarDate(new Date(y, m - 1, 1));
        setActiveMemoId(editingId || res.id || null);
      } else {
        setActiveMemoId(editingId || res.id || null);
      }

      await refreshMemos();
      showToast(editingId ? "ログを更新しました" : "ログを保存しました");

      // Reset form fields but keep the last registered date
      resetFormFields(savedDate);

      if (preEditViewMode) {
        setViewMode(preEditViewMode);
        setPreEditViewMode(null);
      }
    } else {
      showToast(res.error || "保存に失敗しました");
    }
  };

  // Handle Delete Memo
  const handleDelete = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (window.confirm("このメモを削除してもよろしいですか？")) {
      const res = await deleteMemo(id);
      if (res.success) {
        if (selectedDateStr) {
          const remainingForDay = memos.filter(
            (m) =>
              m.id !== id &&
              normalizeDate(m.date) === normalizeDate(selectedDateStr),
          ).length;
          if (remainingForDay === 0) {
            setSelectedDateStr(null);
          }
        }
        await refreshMemos();
        if (activeMemoId === id) setActiveMemoId(null);
        showToast("メモを削除しました");
      } else {
        showToast(res.error || "削除に失敗しました");
      }
    }
  };

  // --- JSON Export / Import States & Handlers ---
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [importMode, setImportMode] = useState<ImportMode>("merge");
  const [importFileName, setImportFileName] = useState("");
  const [importPayload, setImportPayload] = useState<unknown | null>(null);
  const [importPreview, setImportPreview] = useState<{
    memoCount: number;
    ticketCount: number;
    exportedAt?: string;
  } | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [isImporting, setIsImporting] = useState(false);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const resetImportModalState = () => {
    setImportFileName("");
    setImportPayload(null);
    setImportPreview(null);
    setImportError(null);
    setIsDraggingFile(false);
    setImportMode("merge");
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  const handleCloseImportModal = () => {
    if (isImporting) return;
    setIsImportModalOpen(false);
    resetImportModalState();
  };

  // Close import modal on Escape key
  useEffect(() => {
    if (!isImportModalOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        handleCloseImportModal();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isImportModalOpen, isImporting]);

  const handleExportJson = () => {
    const now = new Date();
    const yyyy = now.getFullYear();
    const mm = String(now.getMonth() + 1).padStart(2, "0");
    const dd = String(now.getDate()).padStart(2, "0");
    const fileName = `keiba-logger-backup-${yyyy}-${mm}-${dd}.json`;

    const exportData = {
      version: 1,
      app: "KeibaLogger",
      exportedAt: now.toISOString(),
      count: memos.length,
      memos,
    };

    const blob = new Blob([JSON.stringify(exportData, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);

    showToast(`${memos.length}件のデータをエクスポートしました`);
  };

  const processImportFile = async (file: File) => {
    setImportError(null);
    setImportFileName(file.name);

    try {
      const text = await file.text();
      const parsed: unknown = JSON.parse(text);

      let rawList: unknown[] = [];
      let exportedAt: string | undefined;

      if (Array.isArray(parsed)) {
        rawList = parsed;
      } else if (
        parsed &&
        typeof parsed === "object" &&
        "memos" in parsed &&
        Array.isArray((parsed as { memos: unknown }).memos)
      ) {
        rawList = (parsed as { memos: unknown[] }).memos;
        if (
          "exportedAt" in parsed &&
          typeof (parsed as { exportedAt: unknown }).exportedAt === "string"
        ) {
          exportedAt = (parsed as { exportedAt: string }).exportedAt;
        }
      } else {
        setImportPayload(null);
        setImportPreview(null);
        setImportError(
          "有効なKeibaLoggerのJSONファイルではありません（memos配列が見つかりません）",
        );
        return;
      }

      let ticketCount = 0;
      for (let i = 0; i < rawList.length; i++) {
        const item = rawList[i];
        if (!item || typeof item !== "object") {
          setImportPayload(null);
          setImportPreview(null);
          setImportError(`${i + 1}件目のデータが不正な形式です`);
          return;
        }
        const rec = item as Record<string, unknown>;
        const date = typeof rec.date === "string" ? rec.date.trim() : "";
        const track = typeof rec.track === "string" ? rec.track.trim() : "";
        const raceNumber =
          typeof rec.raceNumber === "string" || typeof rec.raceNumber === "number"
            ? String(rec.raceNumber).trim()
            : "";

        if (!date || !track || !raceNumber) {
          setImportPayload(null);
          setImportPreview(null);
          setImportError(
            `${i + 1}件目のデータに必須項目（日付・開催場・レース番号）が不足しています`,
          );
          return;
        }
        if (Array.isArray(rec.tickets)) {
          ticketCount += rec.tickets.filter((t) =>
            Boolean(t && typeof t === "object"),
          ).length;
        }
      }

      setImportPayload(parsed);
      setImportPreview({
        memoCount: rawList.length,
        ticketCount,
        exportedAt,
      });
    } catch {
      setImportPayload(null);
      setImportPreview(null);
      setImportError(
        "JSONファイルの解析に失敗しました。ファイル形式を確認してください。",
      );
    }
  };

  const handleExecuteImport = async () => {
    if (!importPayload || !importPreview) return;

    if (
      importMode === "replace" &&
      memos.length > 0 &&
      !window.confirm(
        `現在のデータ（${memos.length}件）をすべて消去して、ファイルの${importPreview.memoCount}件で上書きします。よろしいですか？`,
      )
    ) {
      return;
    }

    setIsImporting(true);
    setImportError(null);
    try {
      const res = await importMemos(importPayload, importMode);
      if (res.success) {
        await refreshMemos();
        if (importMode === "replace") {
          setActiveMemoId(null);
          setSelectedDateStr(null);
          resetFormFields();
        } else if (editingId) {
          resetFormFields();
        }
        setIsImportModalOpen(false);
        resetImportModalState();
        if (importMode === "replace") {
          showToast(`${res.count ?? 0}件のデータを復元しました`);
        } else {
          showToast(
            `インポート完了（新規: ${res.addedCount ?? 0}件 / 更新: ${res.updatedCount ?? 0}件）`,
          );
        }
      } else {
        setImportError(res.error || "インポートに失敗しました");
      }
    } catch {
      setImportError("インポート処理中にエラーが発生しました");
    } finally {
      setIsImporting(false);
    }
  };

  return (
    <div className="container animate-fade-in">
      {/* Toast Notification */}
      {toastMessage && (
        <div className={styles.toast}>
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
          >
            <polyline points="20 6 9 17 4 12" />
          </svg>
          {toastMessage}
        </div>
      )}

      {/* JSON Import Modal */}
      {isImportModalOpen && (
        <div
          className={styles.modalOverlay}
          onClick={handleCloseImportModal}
          role="dialog"
          aria-modal="true"
          aria-labelledby="import-modal-title"
        >
          <div
            className={styles.modalCard}
            onClick={(e) => e.stopPropagation()}
          >
            <div className={styles.modalHeader}>
              <h3 id="import-modal-title" className={styles.modalTitle}>
                <svg
                  width="20"
                  height="20"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="var(--color-emerald)"
                  strokeWidth="2.5"
                >
                  <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                  <polyline points="7 10 12 15 17 10" />
                  <line x1="12" y1="15" x2="12" y2="3" />
                </svg>
                JSONデータのインポート
              </h3>
              <button
                type="button"
                className={styles.modalCloseBtn}
                onClick={handleCloseImportModal}
                aria-label="閉じる"
              >
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.5"
                >
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </div>

            {/* File Dropzone / Picker */}
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              style={{ display: "none" }}
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (file) processImportFile(file);
              }}
            />
            <div
              className={`${styles.dropzone} ${isDraggingFile ? styles.dropzoneActive : ""}`}
              onClick={() => fileInputRef.current?.click()}
              tabIndex={0}
              role="button"
              aria-label="JSONファイルを選択またはドラッグ＆ドロップ"
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  fileInputRef.current?.click();
                }
              }}
              onDragOver={(e) => {
                e.preventDefault();
                setIsDraggingFile(true);
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                  setIsDraggingFile(false);
                }
              }}
              onDrop={(e) => {
                e.preventDefault();
                setIsDraggingFile(false);
                const file = e.dataTransfer.files?.[0];
                if (file) processImportFile(file);
              }}
            >
              <svg
                width="28"
                height="28"
                viewBox="0 0 24 24"
                fill="none"
                stroke="var(--color-emerald)"
                strokeWidth="2"
              >
                <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                <polyline points="14 2 14 8 20 8" />
              </svg>
              <div style={{ fontWeight: 600, fontSize: "0.9rem" }}>
                {importFileName
                  ? `選択中: ${importFileName}`
                  : "クリックまたはドラッグ＆ドロップでJSONファイルを選択"}
              </div>
              <div style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>
                KeibaLoggerからエクスポートした .json ファイルに対応しています
              </div>
            </div>

            {/* Error Alert */}
            {importError && (
              <div
                style={{
                  background: "rgba(244, 63, 94, 0.12)",
                  border: "1px solid rgba(244, 63, 94, 0.35)",
                  color: "var(--color-rose)",
                  padding: "0.75rem 1rem",
                  borderRadius: "8px",
                  fontSize: "0.85rem",
                  fontWeight: 500,
                }}
              >
                ⚠️ {importError}
              </div>
            )}

            {/* File Preview */}
            {importPreview && (
              <div className={styles.importPreviewCard}>
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                  }}
                >
                  <span style={{ color: "var(--text-secondary)" }}>
                    読み込みデータ件数:
                  </span>
                  <strong style={{ color: "var(--color-emerald)" }}>
                    {importPreview.memoCount} レース（馬券{" "}
                    {importPreview.ticketCount} 件）
                  </strong>
                </div>
                {importPreview.exportedAt &&
                  !Number.isNaN(
                    new Date(importPreview.exportedAt).getTime(),
                  ) && (
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        fontSize: "0.78rem",
                      }}
                    >
                      <span style={{ color: "var(--text-muted)" }}>
                        エクスポート日時:
                      </span>
                      <span style={{ color: "var(--text-secondary)" }}>
                        {new Date(importPreview.exportedAt).toLocaleString(
                          "ja-JP",
                        )}
                      </span>
                    </div>
                  )}
              </div>
            )}

            {/* Import Mode Selection */}
            <div>
              <div
                style={{
                  fontSize: "0.82rem",
                  fontWeight: 600,
                  color: "var(--text-secondary)",
                  marginBottom: "0.5rem",
                }}
              >
                インポート方法
              </div>
              <div className={styles.modeSelector}>
                <label
                  className={`${styles.modeOption} ${importMode === "merge" ? styles.modeOptionActive : ""}`}
                >
                  <input
                    type="radio"
                    name="importMode"
                    checked={importMode === "merge"}
                    onChange={() => setImportMode("merge")}
                    style={{
                      marginTop: "3px",
                      accentColor: "var(--color-emerald)",
                    }}
                  />
                  <div>
                    <div style={{ fontWeight: 700, fontSize: "0.88rem" }}>
                      追加・更新（マージ）
                      <span
                        style={{
                          marginLeft: "0.5rem",
                          fontSize: "0.7rem",
                          padding: "0.1rem 0.45rem",
                          borderRadius: "999px",
                          background: "rgba(16, 185, 129, 0.2)",
                          color: "var(--color-emerald)",
                        }}
                      >
                        推奨
                      </span>
                    </div>
                    <div
                      style={{
                        fontSize: "0.76rem",
                        color: "var(--text-secondary)",
                        marginTop: "0.2rem",
                      }}
                    >
                      現在のデータを残したまま追加します。同一IDのデータがある場合は最新の内容で更新します。
                    </div>
                  </div>
                </label>

                <label
                  className={`${styles.modeOption} ${importMode === "replace" ? styles.modeOptionDangerActive : ""}`}
                >
                  <input
                    type="radio"
                    name="importMode"
                    checked={importMode === "replace"}
                    onChange={() => setImportMode("replace")}
                    style={{
                      marginTop: "3px",
                      accentColor: "var(--color-rose)",
                    }}
                  />
                  <div>
                    <div
                      style={{
                        fontWeight: 700,
                        fontSize: "0.88rem",
                        color:
                          importMode === "replace"
                            ? "var(--color-rose)"
                            : "inherit",
                      }}
                    >
                      すべて置換（上書き復元）
                    </div>
                    <div
                      style={{
                        fontSize: "0.76rem",
                        color: "var(--text-secondary)",
                        marginTop: "0.2rem",
                      }}
                    >
                      現在保存されているデータ（{memos.length}
                      件）をすべて削除し、ファイルの内容に完全に置き換えます。
                    </div>
                  </div>
                </label>
              </div>
            </div>

            <div className={styles.modalFooter}>
              <button
                type="button"
                className="btn btn-secondary"
                style={{ padding: "0.55rem 1rem", fontSize: "0.85rem" }}
                onClick={handleCloseImportModal}
                disabled={isImporting}
              >
                キャンセル
              </button>
              <button
                type="button"
                className="btn btn-primary"
                style={{
                  padding: "0.55rem 1.2rem",
                  fontSize: "0.85rem",
                  background:
                    importMode === "replace" ? "var(--grad-rose)" : undefined,
                  opacity: !importPreview || isImporting ? 0.5 : 1,
                  cursor:
                    !importPreview || isImporting ? "not-allowed" : "pointer",
                }}
                disabled={!importPreview || isImporting}
                onClick={handleExecuteImport}
              >
                {isImporting
                  ? "インポート中..."
                  : importMode === "replace"
                    ? "全件置換して復元する"
                    : "インポートを実行"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Dashboard Layout */}
      <div className={styles.dashboard}>
        {/* Header Block */}
        <header className={styles.header}>
          <div className={styles.titleArea}>
            <div>
              <h1>
                <span className="text-gradient">KeibaLogger</span>
                <span className={styles.tagline}>競馬予想＆収支ログ</span>
              </h1>
              <p
                style={{
                  fontSize: "0.85rem",
                  color: "var(--text-muted)",
                  display: "flex",
                  gap: "0.5rem",
                  marginTop: "0.35rem",
                }}
              >
                <span>🗄️ SQLite データベース接続中</span>
                <span>💾 BOX・流し・フォーメーション対応</span>
              </p>
            </div>

            <div className={styles.dataActions}>
              <button
                type="button"
                className={styles.dataActionBtn}
                onClick={handleExportJson}
                disabled={memos.length === 0}
                title={
                  memos.length === 0
                    ? "保存されているデータがありません"
                    : "全データをJSONファイルとして保存します"
                }
              >
                <svg
                  width="15"
                  height="15"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="var(--color-gold)"
                  strokeWidth="2.5"
                >
                  <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                  <polyline points="17 8 12 3 7 8" />
                  <line x1="12" y1="3" x2="12" y2="15" />
                </svg>
                <span>エクスポート (JSON)</span>
              </button>

              <button
                type="button"
                className={styles.dataActionBtn}
                onClick={() => setIsImportModalOpen(true)}
                title="JSONファイルからデータを読み込みます"
              >
                <svg
                  width="15"
                  height="15"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="var(--color-emerald)"
                  strokeWidth="2.5"
                >
                  <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                  <polyline points="7 10 12 15 17 10" />
                  <line x1="12" y1="15" x2="12" y2="3" />
                </svg>
                <span>インポート (JSON)</span>
              </button>
            </div>
          </div>

          {/* Quick Statistics Header & Period Switcher */}
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              flexWrap: "wrap",
              gap: "0.75rem",
              marginBottom: "1rem",
              background: "rgba(255, 255, 255, 0.02)",
              padding: "0.6rem 0.85rem",
              borderRadius: "12px",
              border: "1px solid var(--border-color)",
            }}
          >
            {/* Period Selection Tabs */}
            <div
              style={{
                display: "flex",
                background: "rgba(0, 0, 0, 0.25)",
                padding: "3px",
                borderRadius: "8px",
                border: "1px solid rgba(255, 255, 255, 0.08)",
                gap: "3px",
              }}
            >
              {(
                [
                  { key: "all", label: "全期間" },
                  { key: "week", label: "週別" },
                  { key: "month", label: "月別" },
                  { key: "year", label: "年別" },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  style={{
                    padding: "0.35rem 0.75rem",
                    fontSize: "0.8rem",
                    borderRadius: "6px",
                    border: "none",
                    background:
                      statsPeriod === tab.key
                        ? "var(--color-gold)"
                        : "transparent",
                    color:
                      statsPeriod === tab.key
                        ? "#000000"
                        : "var(--text-secondary)",
                    cursor: "pointer",
                    fontWeight: "700",
                    transition: "all 0.2s ease",
                  }}
                  onClick={() => setStatsPeriod(tab.key)}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {/* Sub-period Navigator (visible when week, month, or year is active) */}
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: "0.4rem",
              }}
            >
              {statsPeriod !== "all" ? (
                <>
                  <button
                    type="button"
                    title="前の期間へ"
                    style={{
                      background: "rgba(255, 255, 255, 0.05)",
                      border: "1px solid var(--border-color)",
                      color: "var(--text-primary)",
                      cursor: "pointer",
                      padding: "0.25rem 0.5rem",
                      borderRadius: "6px",
                      fontWeight: "bold",
                      fontSize: "0.85rem",
                    }}
                    onClick={() => {
                      const nextDate = new Date(statsReferenceDate);
                      if (statsPeriod === "week") {
                        nextDate.setDate(nextDate.getDate() - 7);
                      } else if (statsPeriod === "month") {
                        nextDate.setMonth(nextDate.getMonth() - 1);
                      } else if (statsPeriod === "year") {
                        nextDate.setFullYear(nextDate.getFullYear() - 1);
                      }
                      setStatsReferenceDate(nextDate);
                    }}
                  >
                    &lt;
                  </button>

                  <span
                    style={{
                      fontSize: "0.85rem",
                      fontWeight: "700",
                      color: "var(--color-gold)",
                      padding: "0.2rem 0.5rem",
                      background: "rgba(234, 179, 8, 0.1)",
                      borderRadius: "6px",
                      border: "1px solid rgba(234, 179, 8, 0.2)",
                      minWidth: "120px",
                      textAlign: "center",
                    }}
                  >
                    {statsPeriodLabel}
                  </span>

                  <button
                    type="button"
                    title="次の期間へ"
                    style={{
                      background: "rgba(255, 255, 255, 0.05)",
                      border: "1px solid var(--border-color)",
                      color: "var(--text-primary)",
                      cursor: "pointer",
                      padding: "0.25rem 0.5rem",
                      borderRadius: "6px",
                      fontWeight: "bold",
                      fontSize: "0.85rem",
                    }}
                    onClick={() => {
                      const nextDate = new Date(statsReferenceDate);
                      if (statsPeriod === "week") {
                        nextDate.setDate(nextDate.getDate() + 7);
                      } else if (statsPeriod === "month") {
                        nextDate.setMonth(nextDate.getMonth() + 1);
                      } else if (statsPeriod === "year") {
                        nextDate.setFullYear(nextDate.getFullYear() + 1);
                      }
                      setStatsReferenceDate(nextDate);
                    }}
                  >
                    &gt;
                  </button>

                  <button
                    type="button"
                    title="現在に戻す"
                    style={{
                      background: "rgba(234, 179, 8, 0.15)",
                      border: "1px solid rgba(234, 179, 8, 0.35)",
                      color: "var(--color-gold)",
                      cursor: "pointer",
                      padding: "0.25rem 0.5rem",
                      borderRadius: "6px",
                      fontSize: "0.75rem",
                      fontWeight: "700",
                      marginLeft: "0.25rem",
                    }}
                    onClick={() => setStatsReferenceDate(new Date())}
                  >
                    今
                    {statsPeriod === "week"
                      ? "週"
                      : statsPeriod === "month"
                        ? "月"
                        : "年"}
                  </button>
                </>
              ) : (
                <span
                  style={{
                    fontSize: "0.8rem",
                    color: "var(--text-muted)",
                  }}
                >
                  全期間の集計データを表示中
                </span>
              )}

              <span
                style={{
                  fontSize: "0.75rem",
                  color: "var(--text-muted)",
                  marginLeft: "0.5rem",
                  paddingLeft: "0.5rem",
                  borderLeft: "1px solid var(--border-color)",
                }}
              >
                対象: {filteredStatsMemos.length}レース
              </span>
            </div>
          </div>

          {/* Quick Statistics Panels */}
          <div className={styles.statsGrid}>
            <div className={`${styles.statCard} ${styles.statCardIncome} card`}>
              <div className={styles.statLabel}>
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="var(--color-emerald)"
                  strokeWidth="2.5"
                >
                  <line x1="12" y1="1" x2="12" y2="23" />
                  <path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" />
                </svg>
                {periodLabelMap[statsPeriod].income}
              </div>
              <div
                className={`${styles.statValue} ${totalIncome >= 0 ? styles.incomePositive : styles.incomeNegative}`}
              >
                {totalIncome >= 0 ? "+" : ""}
                {totalIncome.toLocaleString()} 円
              </div>
              <div className={styles.statSub}>
                投資: {totalInvestment.toLocaleString()}円 / 回収:{" "}
                {totalPayout.toLocaleString()}円
              </div>
            </div>

            <div
              className={`${styles.statCard} ${styles.statCardRecovery} card`}
            >
              <div className={styles.statLabel}>
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="var(--color-gold)"
                  strokeWidth="2.5"
                >
                  <path d="M23 6l-9.5 9.5-5-5L1 18" />
                  <polyline points="17 6 23 6 23 12" />
                </svg>
                {periodLabelMap[statsPeriod].recovery}
              </div>
              <div className={`${styles.statValue} text-gold-gradient`}>
                {recoveryRate}%
              </div>
              <div className={styles.statSub}>目標: 100%超え</div>
            </div>

            <div
              className={`${styles.statCard} ${styles.statCardHitRate} card`}
            >
              <div className={styles.statLabel}>
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="var(--color-blue)"
                  strokeWidth="2.5"
                >
                  <circle cx="12" cy="12" r="10" />
                  <circle cx="12" cy="12" r="6" />
                  <circle cx="12" cy="12" r="2" />
                </svg>
                {periodLabelMap[statsPeriod].hit}
              </div>
              <div
                className={styles.statValue}
                style={{ color: "var(--color-blue)" }}
              >
                {hitRate}%
              </div>
              <div className={styles.statSub}>
                的中: {hitRaces}レース / 全 {totalRacesWithResult} レース
              </div>
            </div>
          </div>
        </header>

        {/* Dashboard 2-Column Content */}
        <div className={styles.contentGrid}>
          {/* Left Column: Input Form */}
          <div className="card">
            <h2 className={styles.sectionTitle}>
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="var(--color-emerald)"
                strokeWidth="2.5"
              >
                <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
                <path d="M18.5 2.5a2.121 2.121 0 1 1 3 3L12 15l-4 1 1-4z" />
              </svg>
              予想・結果を記録する
            </h2>

            {/* Smart URL Fetch Input */}
            <div
              className={styles.fetchBox}
              style={{
                display: "flex",
                flexWrap: "wrap",
                gap: "0.75rem",
                alignItems: "center",
                justifyContent: "space-between",
                marginBottom: "1.25rem",
                padding: "0.75rem 1rem",
              }}
            >
              <div
                className={styles.fetchText}
                style={{
                  flex: "1 1 200px",
                }}
              >
                <strong>🌐 レース情報の自動取得 (開催情報 / URL・ID)</strong>
                <div
                  style={{
                    fontSize: "0.7rem",
                    opacity: 0.8,
                    marginTop: "0.15rem",
                  }}
                >
                  日付・場・R番号の指定、またはURL/IDから出走馬や結果・払戻を自動取得できます
                </div>
              </div>
              <div
                style={{
                  display: "flex",
                  gap: "0.4rem",
                  flex: "1 1 300px",
                  alignItems: "center",
                  flexWrap: "wrap",
                }}
              >
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{
                    padding: "0.4rem 0.65rem",
                    fontSize: "0.75rem",
                    borderRadius: "8px",
                    whiteSpace: "nowrap",
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "0.3rem",
                    fontWeight: "600",
                    border: "1px solid var(--color-blue)",
                    color: "var(--color-blue)",
                    backgroundColor: "rgba(59, 130, 246, 0.08)",
                  }}
                  onClick={handleFetchByConditions}
                  disabled={isFetching}
                  title="下のフォームで指定した日付・競馬場・レース番号から情報を検索・取得します"
                >
                  <span>📅 開催情報から取得</span>
                  <span style={{ opacity: 0.8, fontSize: "0.7rem" }}>
                    ({track} {raceNumber}R)
                  </span>
                </button>
                <div
                  style={{
                    display: "flex",
                    gap: "0.25rem",
                    flex: "1 1 180px",
                    minWidth: "160px",
                  }}
                >
                  <input
                    type="text"
                    className="input-control"
                    placeholder="URLまたはレースID"
                    style={{
                      padding: "0.4rem",
                      fontSize: "0.75rem",
                      width: "100%",
                      flexGrow: 1,
                    }}
                    value={urlInput}
                    onChange={(e) => setUrlInput(e.target.value)}
                  />
                  <button
                    type="button"
                    className="btn btn-primary"
                    style={{
                      padding: "0.4rem 0.6rem",
                      fontSize: "0.75rem",
                      borderRadius: "8px",
                      whiteSpace: "nowrap",
                    }}
                    onClick={handleFetchRaceInfo}
                    disabled={isFetching}
                  >
                    {isFetching ? "取得中..." : "取得"}
                  </button>
                </div>
              </div>
            </div>

            {/* Form */}
            <form onSubmit={handleSubmit} noValidate>
              {editingId && (
                <div
                  className={styles.editingBanner}
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    backgroundColor: "rgba(59, 130, 246, 0.15)",
                    border: "1px solid var(--color-blue)",
                    padding: "0.6rem 0.8rem",
                    borderRadius: "8px",
                    marginBottom: "1rem",
                    fontSize: "0.85rem",
                    color: "var(--color-blue)",
                    fontWeight: "600",
                  }}
                >
                  <span>📝 過去のログを編集しています</span>
                  <button
                    type="button"
                    onClick={handleCancelEdit}
                    style={{
                      backgroundColor: "var(--color-rose)",
                      color: "#ffffff",
                      border: "none",
                      padding: "0.25rem 0.5rem",
                      borderRadius: "6px",
                      fontSize: "0.75rem",
                      cursor: "pointer",
                      fontWeight: "normal",
                    }}
                  >
                    キャンセル
                  </button>
                </div>
              )}
              <div className="form-row">
                <div className={styles.formGroup}>
                  <label htmlFor="date-input">日付</label>
                  <input
                    id="date-input"
                    type="date"
                    className="input-control"
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    suppressHydrationWarning
                  />
                </div>
                <div className={styles.formGroup}>
                  <label htmlFor="track-select">開催場</label>
                  <select
                    id="track-select"
                    className="input-control"
                    value={track}
                    onChange={(e) => setTrack(e.target.value)}
                  >
                    <optgroup label="中央競馬 (JRA)">
                      {[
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
                      ].map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </optgroup>
                    <optgroup label="地方競馬 (NAR)">
                      {[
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
                      ].map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </optgroup>
                    <optgroup label="海外・その他">
                      {[
                        "ロンシャン",
                        "デルマー",
                        "サンタアニタ",
                        "メイダン",
                        "シャティン",
                        "海外(他)",
                        "その他",
                      ].map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </optgroup>
                  </select>
                </div>
              </div>

              <div className="form-row">
                <div
                  className={styles.formGroup}
                  style={{ gridColumn: "span 1" }}
                >
                  <label htmlFor="race-number-select">レース番号</label>
                  <select
                    id="race-number-select"
                    className="input-control"
                    value={raceNumber}
                    onChange={(e) => setRaceNumber(e.target.value)}
                  >
                    {Array.from({ length: 12 }, (_, i) => String(i + 1)).map(
                      (n) => (
                        <option key={n} value={n}>
                          {n}R
                        </option>
                      ),
                    )}
                  </select>
                </div>
                <div
                  className={styles.formGroup}
                  style={{ gridColumn: "span 1" }}
                >
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      marginBottom: "0.25rem",
                    }}
                  >
                    <label htmlFor="race-name-input" style={{ margin: 0 }}>
                      レース名
                    </label>
                    <button
                      type="button"
                      style={{
                        background: "none",
                        border: "none",
                        color: "var(--color-blue)",
                        fontSize: "0.75rem",
                        cursor: "pointer",
                        fontWeight: "600",
                        padding: "0",
                        textDecoration: "underline",
                      }}
                      onClick={handleFetchByConditions}
                      disabled={isFetching}
                      title="選択した日付・競馬場・レース番号からレース名・出走馬・結果を自動取得します"
                    >
                      ⚡ 開催情報から自動取得
                    </button>
                  </div>
                  <input
                    id="race-name-input"
                    type="text"
                    className="input-control"
                    placeholder="例: 有馬記念 (G1)"
                    value={raceName}
                    onChange={(e) => setRaceName(e.target.value)}
                    required
                  />
                </div>
              </div>

              <div
                style={{
                  display: "flex",
                  justifyContent: "flex-end",
                  marginTop: "-0.5rem",
                  marginBottom: "0.75rem",
                }}
              >
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{
                    fontSize: "0.75rem",
                    padding: "0.3rem 0.65rem",
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "0.35rem",
                    color: "var(--color-blue)",
                    backgroundColor: "rgba(59, 130, 246, 0.08)",
                    border: "1px solid rgba(59, 130, 246, 0.3)",
                    borderRadius: "6px",
                    cursor: "pointer",
                    fontWeight: "600",
                  }}
                  onClick={handleFetchByConditions}
                  disabled={isFetching}
                >
                  <span>
                    ⚡ {date || "日付"} {track} {raceNumber}R の情報を自動取得
                  </span>
                </button>
              </div>

              {/* Predictions */}
              <div className={styles.formGroup}>
                <label>自分の印・予想</label>
                <div
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    gap: "0.5rem",
                  }}
                >
                  <div className={styles.markInputWrapper}>
                    <span className="mark-badge mark-honmei active">◎</span>
                    <input
                      type="text"
                      className="input-control"
                      placeholder="本命馬名 / 馬番 (例: 15 ドウデュース)"
                      value={honmei}
                      onChange={(e) => setHonmei(e.target.value)}
                    />
                  </div>
                  <div className={styles.markInputWrapper}>
                    <span className="mark-badge mark-taiko active">◯</span>
                    <input
                      type="text"
                      className="input-control"
                      placeholder="対抗馬名 / 馬番 (例: 6 ジャスティンパレス)"
                      value={taiko}
                      onChange={(e) => setTaiko(e.target.value)}
                    />
                  </div>
                  <div className={styles.markInputWrapper}>
                    <span className="mark-badge mark-anago active">▲</span>
                    <input
                      id="anago-input"
                      type="text"
                      className="input-control"
                      placeholder="単穴馬名 / 馬番 (複数可)"
                      value={anago}
                      onChange={(e) => setAnago(e.target.value)}
                    />
                  </div>
                  <div className={styles.markInputWrapper}>
                    <span className="mark-badge mark-renge active">△</span>
                    <input
                      id="renge-input"
                      type="text"
                      className="input-control"
                      placeholder="連下馬名 / 馬番 (複数可)"
                      value={renge}
                      onChange={(e) => setRenge(e.target.value)}
                    />
                  </div>
                  <div className={styles.markInputWrapper}>
                    <span className="mark-badge mark-hoshi active">☆</span>
                    <input
                      id="hoshi-input"
                      type="text"
                      className="input-control"
                      placeholder="星・特注馬名 / 馬番 (複数可)"
                      value={hoshi}
                      onChange={(e) => setHoshi(e.target.value)}
                    />
                  </div>
                  <div className={styles.markInputWrapper}>
                    <span className="mark-badge mark-check active">✓</span>
                    <input
                      id="check-input"
                      type="text"
                      className="input-control"
                      placeholder="チェック・注意馬名 / 馬番 (複数可)"
                      value={check}
                      onChange={(e) => setCheck(e.target.value)}
                    />
                  </div>
                </div>
              </div>

              {/* Fetched Horses List */}
              {fetchedHorses.length > 0 && (
                <div className={styles.fetchedHorsesSection}>
                  <div className={styles.fetchedHorsesTitle}>
                    取得された出走馬 (馬番順・プルダウンで印を選択)
                  </div>
                  <div className={styles.fetchedHorsesList}>
                    {fetchedHorses.map((horse) => {
                      const wakuStyle = WAKU_COLORS[horse.waku] || {
                        bg: "var(--bg-tertiary)",
                        text: "var(--text-primary)",
                        border: "transparent",
                      };
                      const selectedMark = getHorseSelectedMark(horse);
                      const selectedMarkDef = MARK_DEFINITIONS.find(
                        (d) => d.key === selectedMark,
                      );
                      const isDropdownOpen =
                        openMarkDropdownUmaban === horse.umaban;

                      return (
                        <div
                          key={horse.umaban}
                          className={styles.fetchedHorseItem}
                        >
                          <div
                            style={{ display: "flex", alignItems: "center" }}
                          >
                            {/* Waku Badge */}
                            <span
                              style={{
                                display: "inline-flex",
                                alignItems: "center",
                                justifyContent: "center",
                                width: "22px",
                                height: "22px",
                                borderRadius: "4px",
                                fontSize: "0.75rem",
                                fontWeight: "800",
                                backgroundColor: wakuStyle.bg,
                                color: wakuStyle.text,
                                border:
                                  wakuStyle.border !== "transparent"
                                    ? `1px solid ${wakuStyle.border}`
                                    : "none",
                                marginRight: "0.4rem",
                              }}
                            >
                              {horse.waku}
                            </span>
                            {/* Umaban Badge */}
                            <span
                              style={{
                                fontWeight: "700",
                                fontSize: "0.85rem",
                                marginRight: "0.5rem",
                                color: "var(--color-gold)",
                                minWidth: "16px",
                              }}
                            >
                              {horse.umaban}
                            </span>
                            <span className={styles.fetchedHorseName}>
                              {horse.horseName}
                              {horse.jockey && (
                                <span
                                  style={{
                                    fontSize: "0.75rem",
                                    color: "var(--text-secondary)",
                                    marginLeft: "0.25rem",
                                  }}
                                >
                                  ({horse.jockey})
                                </span>
                              )}
                            </span>
                          </div>

                          <div
                            className={styles.markDropdownWrapper}
                            data-mark-dropdown="true"
                          >
                            <button
                              type="button"
                              className={`${styles.markDropdownTrigger} ${selectedMarkDef ? selectedMarkDef.triggerClass : ""}`}
                              onClick={() =>
                                setOpenMarkDropdownUmaban(
                                  isDropdownOpen ? null : horse.umaban,
                                )
                              }
                              aria-haspopup="listbox"
                              aria-expanded={isDropdownOpen}
                              title={`${horse.horseName} の印を選択`}
                            >
                              <span
                                className={styles.markDropdownTriggerSymbol}
                              >
                                {selectedMarkDef ? selectedMarkDef.symbol : "--"}
                              </span>
                              <span className={styles.markDropdownTriggerArrow}>
                                ▾
                              </span>
                            </button>

                            {isDropdownOpen && (
                              <div
                                className={styles.markDropdownMenu}
                                role="listbox"
                              >
                                <button
                                  type="button"
                                  role="option"
                                  aria-selected={selectedMark === null}
                                  className={`${styles.markDropdownOption} ${selectedMark === null ? styles.markDropdownOptionSelected : ""}`}
                                  onClick={() =>
                                    handleSelectHorseMark(horse, null)
                                  }
                                >
                                  <span
                                    className={styles.markDropdownNoneBadge}
                                  >
                                    --
                                  </span>
                                  <span>無印</span>
                                </button>
                                {MARK_DEFINITIONS.map((def) => (
                                  <button
                                    key={def.key}
                                    type="button"
                                    role="option"
                                    aria-selected={selectedMark === def.key}
                                    className={`${styles.markDropdownOption} ${selectedMark === def.key ? styles.markDropdownOptionSelected : ""}`}
                                    onClick={() =>
                                      handleSelectHorseMark(horse, def.key)
                                    }
                                  >
                                    <span
                                      className={`mark-badge ${def.badgeClass} active`}
                                      style={{
                                        width: "22px",
                                        height: "22px",
                                        fontSize: "0.75rem",
                                        flexShrink: 0,
                                      }}
                                    >
                                      {def.symbol}
                                    </span>
                                    <span>{def.label}</span>
                                  </button>
                                ))}
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Scraped Race Results Table */}
              {scrapedResults.length > 0 && (
                <div
                  className={styles.payoutDisplayBox}
                  style={{
                    borderColor: "rgba(16, 185, 129, 0.2)",
                    background: "rgba(16, 185, 129, 0.03)",
                  }}
                >
                  <div
                    className={styles.payoutDisplayTitle}
                    style={{ color: "var(--color-emerald)" }}
                  >
                    <svg
                      width="14"
                      height="14"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.5"
                    >
                      <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
                    </svg>
                    取得された確定結果 (1〜5着)
                  </div>
                  <div
                    style={{
                      display: "flex",
                      gap: "0.5rem",
                      flexWrap: "wrap",
                      fontSize: "0.8rem",
                    }}
                  >
                    {scrapedResults.map((res) => (
                      <div
                        key={res.rank}
                        style={{
                          background: "var(--bg-tertiary)",
                          padding: "0.35rem 0.5rem",
                          borderRadius: "6px",
                          border: "1px solid var(--border-color)",
                          display: "flex",
                          gap: "0.35rem",
                        }}
                      >
                        <span
                          style={{
                            fontWeight: "800",
                            color:
                              res.rank === 1
                                ? "var(--color-gold)"
                                : res.rank === 2
                                  ? "var(--text-secondary)"
                                  : "var(--text-muted)",
                          }}
                        >
                          {res.rank}着
                        </span>
                        <span style={{ fontWeight: "600" }}>
                          {res.horseNumber}
                        </span>
                        <span>{res.horseName}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Scraped Dividends Table */}
              {Object.keys(scrapedPayouts).length > 0 && (
                <div className={styles.payoutDisplayBox}>
                  <div className={styles.payoutDisplayTitle}>
                    <svg
                      width="14"
                      height="14"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.5"
                    >
                      <circle cx="12" cy="12" r="10" />
                      <line x1="12" y1="16" x2="12" y2="12" />
                      <line x1="12" y1="8" x2="12.01" y2="8" />
                    </svg>
                    取得された確定払戻金 (100円あたり)
                  </div>
                  <div className={styles.payoutGrid}>
                    {Object.entries(scrapedPayouts).map(([type, list]) => (
                      <div key={type} className={styles.payoutItem}>
                        <div className={styles.payoutType}>{type}</div>
                        {list.slice(0, 3).map((item, idx) => (
                          <div key={idx} className={styles.payoutDetail}>
                            <span>{item.selection}</span>
                            <span
                              style={{
                                color: "var(--color-gold)",
                                fontWeight: "600",
                              }}
                            >
                              {item.amount.toLocaleString()}円
                            </span>
                          </div>
                        ))}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Dynamic Tickets List */}
              <div style={{ marginTop: "1.25rem" }}>
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    marginBottom: "0.5rem",
                  }}
                >
                  <label
                    style={{
                      fontSize: "0.875rem",
                      fontWeight: "600",
                      color: "var(--text-secondary)",
                    }}
                  >
                    購入馬券 (任意)
                  </label>
                  {tickets.length > 0 && (
                    <button
                      type="button"
                      style={{
                        background: "transparent",
                        border: "none",
                        color: "var(--text-muted)",
                        fontSize: "0.75rem",
                        cursor: "pointer",
                        textDecoration: "underline",
                      }}
                      onClick={() => {
                        setTickets([]);
                        resetTicketGuiState();
                      }}
                    >
                      馬券をクリア (予想のみ保存)
                    </button>
                  )}
                </div>

                <div className={styles.ticketListContainer}>
                  {tickets.length === 0 && (
                    <div
                      style={{
                        padding: "1.2rem",
                        textAlign: "center",
                        background: "rgba(255, 255, 255, 0.02)",
                        borderRadius: "8px",
                        border: "1px dashed var(--border-color)",
                        marginBottom: "0.75rem",
                        color: "var(--text-muted)",
                        fontSize: "0.85rem",
                        display: "flex",
                        flexDirection: "column",
                        alignItems: "center",
                        gap: "0.5rem",
                      }}
                    >
                      <span>
                        📝 馬券は未登録です（予想・メモのみ保存できます）
                      </span>
                      <button
                        type="button"
                        className="btn"
                        style={{
                          marginTop: "0.25rem",
                          padding: "0.4rem 0.85rem",
                          fontSize: "0.8rem",
                          background: "rgba(59, 130, 246, 0.2)",
                          color: "var(--color-blue)",
                          border: "1px solid rgba(59, 130, 246, 0.4)",
                          borderRadius: "6px",
                          cursor: "pointer",
                          fontWeight: "600",
                        }}
                        onClick={handleAddTicket}
                      >
                        ＋ 馬券を追加して入力する
                      </button>
                    </div>
                  )}

                  {tickets.map((ticket, index) => {
                    const expanded = expandTicketSelection(
                      ticket.type,
                      ticket.selection,
                    );
                    const isCombo =
                      expanded.length > 0 && ticket.selection.trim().length > 0;

                    return (
                      <div
                        key={index}
                        style={{
                          display: "flex",
                          flexDirection: "column",
                          gap: "0.25rem",
                          borderBottom: "1px solid var(--border-color)",
                          paddingBottom: "0.75rem",
                          marginBottom: "0.5rem",
                        }}
                      >
                        <div className={styles.ticketRow}>
                          <select
                            className="input-control"
                            style={{ padding: "0.45rem" }}
                            value={ticket.type}
                            onChange={(e) =>
                              handleTicketChange(index, "type", e.target.value)
                            }
                          >
                            {[
                              "単勝",
                              "複勝",
                              "応援馬券",
                              "枠連",
                              "馬連",
                              "馬単",
                              "ワイド",
                              "3連複",
                              "3連単",
                            ].map((t) => (
                              <option key={t} value={t}>
                                {t}
                              </option>
                            ))}
                          </select>

                          <div
                            style={{
                              position: "relative",
                              display: "flex",
                              alignItems: "center",
                              gap: "0.25rem",
                            }}
                          >
                            <div style={{ position: "relative", flex: 1 }}>
                              <input
                                type="text"
                                className="input-control"
                                style={{ padding: "0.45rem", width: "100%" }}
                                placeholder="買い目 (例: BOX 3,5,6)"
                                value={ticket.selection}
                                onChange={(e) =>
                                  handleTicketChange(
                                    index,
                                    "selection",
                                    e.target.value,
                                  )
                                }
                              />
                              {isCombo && (
                                <span
                                  style={{
                                    position: "absolute",
                                    right: "5px",
                                    top: "50%",
                                    transform: "translateY(-50%)",
                                    background: "rgba(59, 130, 246, 0.2)",
                                    color: "var(--color-blue)",
                                    fontSize: "0.65rem",
                                    padding: "0.1rem 0.3rem",
                                    borderRadius: "4px",
                                    fontWeight: "bold",
                                  }}
                                >
                                  {expanded.length}点
                                </span>
                              )}
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                if (activeTicketGuiIndex === index) {
                                  resetTicketGuiState();
                                } else {
                                  setActiveTicketGuiIndex(index);
                                  parseSelectionToGui(
                                    ticket.type,
                                    ticket.selection,
                                    index,
                                  );
                                }
                              }}
                              className="btn"
                              style={{
                                padding: "0.45rem",
                                fontSize: "0.85rem",
                                minWidth: "36px",
                                height: "36px",
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "center",
                                background:
                                  activeTicketGuiIndex === index
                                    ? "var(--grad-primary)"
                                    : "var(--bg-tertiary)",
                                color:
                                  activeTicketGuiIndex === index
                                    ? "#fff"
                                    : "var(--text-primary)",
                                border: "1px solid var(--border-color)",
                                borderRadius: "6px",
                                cursor: "pointer",
                              }}
                              title="GUIでマーク入力"
                            >
                              🎯
                            </button>
                            {(() => {
                              const honmeiNum = honmei
                                ? honmei.match(/^\s*(\d+)/)?.[1]
                                : null;
                              if (!honmeiNum) return null;
                              return (
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleTicketChange(
                                      index,
                                      "selection",
                                      honmeiNum,
                                    )
                                  }
                                  className="btn"
                                  style={{
                                    padding: "0.45rem 0.5rem",
                                    fontSize: "0.75rem",
                                    height: "36px",
                                    display: "flex",
                                    alignItems: "center",
                                    justifyContent: "center",
                                    background: "rgba(239, 68, 68, 0.15)",
                                    color: "var(--color-rose)",
                                    border: "1px solid rgba(239, 68, 68, 0.3)",
                                    borderRadius: "6px",
                                    cursor: "pointer",
                                    fontWeight: "bold",
                                    whiteSpace: "nowrap",
                                  }}
                                  title={`本命◎ (${honmeiNum}番) を買い目に入力`}
                                >
                                  ◎{honmeiNum}
                                </button>
                              );
                            })()}
                          </div>

                          <div
                            style={{
                              position: "relative",
                              display: "flex",
                              alignItems: "center",
                            }}
                          >
                            <input
                              type="number"
                              step="100"
                              min="0"
                              className="input-control"
                              style={{ padding: "0.45rem", width: "100%" }}
                              placeholder="投資額"
                              value={ticket.investment || ""}
                              onChange={(e) =>
                                handleTicketChange(
                                  index,
                                  "investment",
                                  e.target.value,
                                )
                              }
                            />
                            {normalizeTicketType(ticket.type) === "応援馬券" && (
                              <span
                                style={{
                                  position: "absolute",
                                  right: "5px",
                                  background: "rgba(239, 68, 68, 0.2)",
                                  color: "var(--color-rose)",
                                  fontSize: "0.6rem",
                                  padding: "0.1rem 0.25rem",
                                  borderRadius: "4px",
                                  fontWeight: "bold",
                                  whiteSpace: "nowrap",
                                }}
                              >
                                単+複 (計{(ticket.investment || 0).toLocaleString()}円)
                              </span>
                            )}
                          </div>

                          <input
                            type="number"
                            step="100"
                            min="0"
                            className="input-control"
                            style={{ padding: "0.45rem" }}
                            placeholder="払戻額"
                            value={ticket.payout || ""}
                            onChange={(e) =>
                              handleTicketChange(
                                index,
                                "payout",
                                e.target.value,
                              )
                            }
                          />

                          <button
                            type="button"
                            className={styles.removeTicketBtn}
                            onClick={() => handleRemoveTicket(index)}
                            title="この馬券を削除"
                          >
                            <svg
                              width="16"
                              height="16"
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="2"
                            >
                              <polyline points="3 6 5 6 21 6" />
                              <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                            </svg>
                          </button>
                        </div>

                        {/* GUI markup */}
                        {activeTicketGuiIndex === index &&
                          (() => {
                            const normT = normalizeTicketType(ticket.type);

                            // Determine columns to display
                            let columns: string[] = [];
                            if (guiBetType === "box") {
                              columns = ["選択"];
                            } else if (guiBetType === "nagashi") {
                              if (
                                (normT === "3連単" || normT === "3連複") &&
                                guiNagashiAxisCount === 2
                              ) {
                                columns = ["軸1", "軸2", "相手"];
                              } else {
                                columns = ["軸", "相手"];
                              }
                            } else {
                              // normal
                              if (
                                ["単勝", "複勝", "応援馬券"].includes(normT)
                              ) {
                                columns = ["選択"];
                              } else if (
                                ["枠連", "馬連", "馬単", "ワイド"].includes(
                                  normT,
                                )
                              ) {
                                columns = ["1頭目", "2頭目"];
                              } else if (normT === "3連単") {
                                columns = ["1着", "2着", "3着"];
                              } else if (normT === "3連複") {
                                columns = ["1頭目", "2頭目", "3頭目"];
                              } else {
                                columns = ["選択"];
                              }
                            }

                            const isWakuRen = normT === "枠連";
                            const totalHorses = isWakuRen
                              ? 8
                              : fetchedHorses.length > 0
                                ? Math.max(
                                    ...fetchedHorses.map((h) => h.umaban),
                                    fetchedHorses.length,
                                  )
                                : 18;
                            const horseList = Array.from(
                              { length: totalHorses },
                              (_, i) => i + 1,
                            );

                            // Helper: Render individual tap button (36px wide/tall) inside the JRA markcard table row
                            const renderRowButton = (
                              num: number,
                              colType: 1 | 2 | 3,
                            ) => {
                              let selectedList = guiSelection1;
                              let setSelectedList = setGuiSelection1;
                              if (colType === 2) {
                                selectedList = guiSelection2;
                                setSelectedList = setGuiSelection2;
                              } else if (colType === 3) {
                                selectedList = guiSelection3;
                                setSelectedList = setGuiSelection3;
                              }

                              const isSelected = selectedList.includes(num);

                              const handleToggle = () => {
                                let updated: number[];
                                if (guiBetType === "nagashi") {
                                  if (guiNagashiAxisCount === 2) {
                                    // 2-axis: colType 1 (axis1) and colType 2 (axis2) are single-selection
                                    if (colType === 1 || colType === 2) {
                                      updated = selectedList.includes(num)
                                        ? []
                                        : [num];
                                    } else {
                                      // colType 3 (opponent) is multi-selection
                                      updated = selectedList.includes(num)
                                        ? selectedList.filter((x) => x !== num)
                                        : [...selectedList, num];
                                    }
                                  } else {
                                    // 1-axis: colType 1 (axis) is single-selection, colType 2 is multi
                                    if (colType === 1) {
                                      updated = selectedList.includes(num)
                                        ? []
                                        : [num];
                                    } else {
                                      updated = selectedList.includes(num)
                                        ? selectedList.filter((x) => x !== num)
                                        : [...selectedList, num];
                                    }
                                  }
                                } else {
                                  // normal / box: regular multi-selection
                                  if (selectedList.includes(num)) {
                                    updated = selectedList.filter(
                                      (x) => x !== num,
                                    );
                                  } else {
                                    updated = [...selectedList, num];
                                  }
                                }
                                setSelectedList(updated);

                                const s1 =
                                  colType === 1 ? updated : guiSelection1;
                                const s2 =
                                  colType === 2 ? updated : guiSelection2;
                                const s3 =
                                  colType === 3 ? updated : guiSelection3;
                                updateTicketSelectionFromGui(
                                  index,
                                  ticket.type,
                                  guiBetType,
                                  s1,
                                  s2,
                                  s3,
                                  guiNagashiAxisCount,
                                  guiNagashiOption,
                                );
                              };

                              return (
                                <button
                                  type="button"
                                  onClick={handleToggle}
                                  className="btn"
                                  style={{
                                    width: "36px",
                                    height: "36px",
                                    padding: 0,
                                    fontSize: "0.75rem",
                                    borderRadius: "50%",
                                    background: isSelected
                                      ? "var(--grad-primary)"
                                      : "rgba(255, 255, 255, 0.03)",
                                    color: isSelected
                                      ? "#fff"
                                      : "var(--text-secondary)",
                                    border: isSelected
                                      ? "none"
                                      : "1px solid var(--border-color)",
                                    boxShadow: isSelected
                                      ? "0 2px 6px rgba(16,185,129,0.4)"
                                      : "none",
                                    display: "flex",
                                    alignItems: "center",
                                    justifyContent: "center",
                                    fontWeight: "bold",
                                    cursor: "pointer",
                                    flexShrink: 0,
                                  }}
                                >
                                  {isSelected ? "✓" : num}
                                </button>
                              );
                            };

                            return (
                              <div
                                style={{
                                  background: "rgba(17, 24, 39, 0.6)",
                                  border: "1px solid var(--border-color)",
                                  borderRadius: "10px",
                                  padding: "0.75rem",
                                  marginTop: "0.5rem",
                                  display: "flex",
                                  flexDirection: "column",
                                  gap: "0.75rem",
                                }}
                              >
                                {!["単勝", "複勝", "応援馬券"].includes(
                                  ticket.type,
                                ) && (
                                  <div
                                    style={{
                                      display: "flex",
                                      flexDirection: "column",
                                      gap: "0.4rem",
                                    }}
                                  >
                                    <div
                                      style={{
                                        display: "flex",
                                        gap: "0.35rem",
                                        background: "rgba(0,0,0,0.2)",
                                        padding: "0.25rem",
                                        borderRadius: "6px",
                                      }}
                                    >
                                      {[
                                        {
                                          key: "normal",
                                          label: "通常/フォーメーション",
                                        },
                                        { key: "nagashi", label: "軸流し" },
                                        { key: "box", label: "BOX" },
                                      ].map((tab) => (
                                        <button
                                          key={tab.key}
                                          type="button"
                                          onClick={() => {
                                            setGuiBetType(tab.key as "normal" | "nagashi" | "box");
                                            updateTicketSelectionFromGui(
                                              index,
                                              ticket.type,
                                              tab.key as "normal" | "nagashi" | "box",
                                              guiSelection1,
                                              guiSelection2,
                                              guiSelection3,
                                              guiNagashiAxisCount,
                                              guiNagashiOption,
                                            );
                                          }}
                                          className="btn"
                                          style={{
                                            flex: 1,
                                            padding: "0.35rem",
                                            fontSize: "0.7rem",
                                            borderRadius: "4px",
                                            background:
                                              guiBetType === tab.key
                                                ? "var(--grad-primary)"
                                                : "transparent",
                                            color:
                                              guiBetType === tab.key
                                                ? "#fff"
                                                : "var(--text-secondary)",
                                            boxShadow: "none",
                                            border: "none",
                                            cursor: "pointer",
                                          }}
                                        >
                                          {tab.label}
                                        </button>
                                      ))}
                                    </div>

                                    {/* Nagashi Sub-options */}
                                    {guiBetType === "nagashi" && normT === "馬単" && (
                                      <div
                                        style={{
                                          display: "flex",
                                          gap: "0.35rem",
                                          background: "rgba(0,0,0,0.15)",
                                          padding: "0.25rem",
                                          borderRadius: "6px",
                                        }}
                                      >
                                        {[
                                          { key: "1着固定", label: "1着固定" },
                                          { key: "2着固定", label: "2着固定" },
                                          { key: "multi", label: "マルチ" },
                                        ].map((opt) => {
                                          const isSelected =
                                            guiNagashiOption === opt.key ||
                                            (opt.key === "1着固定" &&
                                              (!guiNagashiOption ||
                                                guiNagashiOption === "default"));
                                          return (
                                            <button
                                              key={opt.key}
                                              type="button"
                                              onClick={() => {
                                                setGuiNagashiOption(opt.key);
                                                updateTicketSelectionFromGui(
                                                  index,
                                                  ticket.type,
                                                  guiBetType,
                                                  guiSelection1,
                                                  guiSelection2,
                                                  guiSelection3,
                                                  guiNagashiAxisCount,
                                                  opt.key,
                                                );
                                              }}
                                              className="btn"
                                              style={{
                                                flex: 1,
                                                padding: "0.3rem",
                                                fontSize: "0.68rem",
                                                borderRadius: "4px",
                                                background: isSelected
                                                  ? "var(--grad-primary)"
                                                  : "transparent",
                                                color: isSelected
                                                  ? "#fff"
                                                  : "var(--text-secondary)",
                                                boxShadow: "none",
                                                border: "none",
                                                cursor: "pointer",
                                              }}
                                            >
                                              {opt.label}
                                            </button>
                                          );
                                        })}
                                      </div>
                                    )}

                                    {guiBetType === "nagashi" && normT === "3連複" && (
                                      <div
                                        style={{
                                          display: "flex",
                                          gap: "0.35rem",
                                          background: "rgba(0,0,0,0.15)",
                                          padding: "0.25rem",
                                          borderRadius: "6px",
                                        }}
                                      >
                                        {[
                                          { count: 1 as const, label: "1頭軸" },
                                          { count: 2 as const, label: "2頭軸" },
                                        ].map((opt) => (
                                          <button
                                            key={opt.count}
                                            type="button"
                                            onClick={() => {
                                              setGuiNagashiAxisCount(opt.count);
                                              const s1 = guiSelection1;
                                              let s2 = guiSelection2;
                                              let s3 = guiSelection3;
                                              if (
                                                opt.count === 2 &&
                                                guiSelection3.length === 0 &&
                                                guiSelection2.length > 0
                                              ) {
                                                s3 = guiSelection2;
                                                s2 = [];
                                                setGuiSelection3(s3);
                                                setGuiSelection2(s2);
                                              } else if (
                                                opt.count === 1 &&
                                                guiSelection3.length > 0 &&
                                                guiSelection2.length === 0
                                              ) {
                                                s2 = guiSelection3;
                                                s3 = [];
                                                setGuiSelection2(s2);
                                                setGuiSelection3(s3);
                                              }
                                              updateTicketSelectionFromGui(
                                                index,
                                                ticket.type,
                                                guiBetType,
                                                s1,
                                                s2,
                                                s3,
                                                opt.count,
                                                guiNagashiOption,
                                              );
                                            }}
                                            className="btn"
                                            style={{
                                              flex: 1,
                                              padding: "0.3rem",
                                              fontSize: "0.68rem",
                                              borderRadius: "4px",
                                              background:
                                                guiNagashiAxisCount === opt.count
                                                  ? "var(--grad-primary)"
                                                  : "transparent",
                                              color:
                                                guiNagashiAxisCount === opt.count
                                                  ? "#fff"
                                                  : "var(--text-secondary)",
                                              boxShadow: "none",
                                              border: "none",
                                              cursor: "pointer",
                                            }}
                                          >
                                            {opt.label}
                                          </button>
                                        ))}
                                      </div>
                                    )}

                                    {guiBetType === "nagashi" && normT === "3連単" && (
                                      <div
                                        style={{
                                          display: "flex",
                                          flexDirection: "column",
                                          gap: "0.35rem",
                                        }}
                                      >
                                        {/* 軸数切り替え */}
                                        <div
                                          style={{
                                            display: "flex",
                                            gap: "0.35rem",
                                            background: "rgba(0,0,0,0.15)",
                                            padding: "0.25rem",
                                            borderRadius: "6px",
                                          }}
                                        >
                                          {[
                                            { count: 1 as const, label: "1頭軸" },
                                            { count: 2 as const, label: "2頭軸" },
                                          ].map((opt) => (
                                            <button
                                              key={opt.count}
                                              type="button"
                                              onClick={() => {
                                                setGuiNagashiAxisCount(opt.count);
                                                const defaultOpt =
                                                  opt.count === 1
                                                    ? "1着固定"
                                                    : "1_2着固定";
                                                setGuiNagashiOption(defaultOpt);
                                                const s1 = guiSelection1;
                                                let s2 = guiSelection2;
                                                let s3 = guiSelection3;
                                                if (
                                                  opt.count === 2 &&
                                                  guiSelection3.length === 0 &&
                                                  guiSelection2.length > 0
                                                ) {
                                                  s3 = guiSelection2;
                                                  s2 = [];
                                                  setGuiSelection3(s3);
                                                  setGuiSelection2(s2);
                                                } else if (
                                                  opt.count === 1 &&
                                                  guiSelection3.length > 0 &&
                                                  guiSelection2.length === 0
                                                ) {
                                                  s2 = guiSelection3;
                                                  s3 = [];
                                                  setGuiSelection2(s2);
                                                  setGuiSelection3(s3);
                                                }
                                                updateTicketSelectionFromGui(
                                                  index,
                                                  ticket.type,
                                                  guiBetType,
                                                  s1,
                                                  s2,
                                                  s3,
                                                  opt.count,
                                                  defaultOpt,
                                                );
                                              }}
                                              className="btn"
                                              style={{
                                                flex: 1,
                                                padding: "0.3rem",
                                                fontSize: "0.68rem",
                                                borderRadius: "4px",
                                                background:
                                                  guiNagashiAxisCount === opt.count
                                                    ? "var(--grad-primary)"
                                                    : "transparent",
                                                color:
                                                  guiNagashiAxisCount === opt.count
                                                    ? "#fff"
                                                    : "var(--text-secondary)",
                                                boxShadow: "none",
                                                border: "none",
                                                cursor: "pointer",
                                              }}
                                            >
                                              {opt.label}
                                            </button>
                                          ))}
                                        </div>

                                        {/* 着固定 / マルチ切り替え */}
                                        <div
                                          style={{
                                            display: "flex",
                                            gap: "0.25rem",
                                            background: "rgba(0,0,0,0.15)",
                                            padding: "0.25rem",
                                            borderRadius: "6px",
                                          }}
                                        >
                                          {(guiNagashiAxisCount === 1
                                            ? [
                                                { key: "1着固定", label: "1着固定" },
                                                { key: "2着固定", label: "2着固定" },
                                                { key: "3着固定", label: "3着固定" },
                                                { key: "multi", label: "マルチ" },
                                              ]
                                            : [
                                                { key: "1_2着固定", label: "1・2着固定" },
                                                { key: "1_3着固定", label: "1・3着固定" },
                                                { key: "2_3着固定", label: "2・3着固定" },
                                                { key: "multi", label: "マルチ" },
                                              ]
                                          ).map((opt) => {
                                            const isSelected =
                                              guiNagashiOption === opt.key ||
                                              ((opt.key === "1着固定" ||
                                                opt.key === "1_2着固定") &&
                                                (!guiNagashiOption ||
                                                  guiNagashiOption === "default"));
                                            return (
                                              <button
                                                key={opt.key}
                                                type="button"
                                                onClick={() => {
                                                  setGuiNagashiOption(opt.key);
                                                  updateTicketSelectionFromGui(
                                                    index,
                                                    ticket.type,
                                                    guiBetType,
                                                    guiSelection1,
                                                    guiSelection2,
                                                    guiSelection3,
                                                    guiNagashiAxisCount,
                                                    opt.key,
                                                  );
                                                }}
                                                className="btn"
                                                style={{
                                                  flex: 1,
                                                  padding: "0.3rem",
                                                  fontSize: "0.68rem",
                                                  borderRadius: "4px",
                                                  background: isSelected
                                                    ? "var(--grad-primary)"
                                                    : "transparent",
                                                  color: isSelected
                                                    ? "#fff"
                                                    : "var(--text-secondary)",
                                                  boxShadow: "none",
                                                  border: "none",
                                                  cursor: "pointer",
                                                  whiteSpace: "nowrap",
                                                }}
                                              >
                                                {opt.label}
                                              </button>
                                            );
                                          })}
                                        </div>
                                      </div>
                                    )}
                                  </div>
                                )}

                                {/* JRA-style Markcard selector table */}
                                <div
                                  style={{
                                    display: "flex",
                                    flexDirection: "column",
                                    gap: "0.25rem",
                                    maxHeight: "350px",
                                    overflowY: "auto",
                                    background: "rgba(0, 0, 0, 0.2)",
                                    borderRadius: "8px",
                                    padding: "0.4rem",
                                  }}
                                >
                                  {/* Header */}
                                  <div
                                    style={{
                                      display: "flex",
                                      alignItems: "center",
                                      padding: "0.3rem 0.5rem",
                                      borderBottom:
                                        "1px solid rgba(255, 255, 255, 0.08)",
                                      fontSize: "0.7rem",
                                      fontWeight: "bold",
                                      color: "var(--text-secondary)",
                                    }}
                                  >
                                    <div style={{ flex: 1 }}>馬名/予想印</div>
                                    <div
                                      style={{
                                        display: "flex",
                                        gap: "0.5rem",
                                        justifyContent: "flex-end",
                                      }}
                                    >
                                      {columns.map((col, idx) => (
                                        <div
                                          key={idx}
                                          style={{
                                            width: "36px",
                                            textAlign: "center",
                                          }}
                                        >
                                          {col}
                                        </div>
                                      ))}
                                    </div>
                                  </div>

                                  {/* Horse Rows */}
                                  {horseList.map((num) => {
                                    const scrapedHorse = fetchedHorses.find(
                                      (h) => h.umaban === num,
                                    );
                                    let horseName = "";
                                    let waku = num;
                                    let wakuStyle = WAKU_COLORS[waku] || {
                                      bg: "var(--bg-tertiary)",
                                      text: "var(--text-primary)",
                                    };
                                    const myMarks: React.ReactNode[] = [];

                                    if (isWakuRen) {
                                      const horsesInWaku = fetchedHorses.filter(
                                        (h) => h.waku === num,
                                      );
                                      if (horsesInWaku.length > 0) {
                                        horseName = horsesInWaku
                                          .map(
                                            (h) =>
                                              `[${h.umaban}] ${h.horseName}`,
                                          )
                                          .join(", ");
                                      } else {
                                        horseName = `${num}枠`;
                                      }

                                      for (const h of horsesInWaku) {
                                        const mark = getHorseMark(
                                          h.umaban.toString(),
                                          h.horseName,
                                          {
                                            honmei,
                                            taiko,
                                            anago,
                                            renge,
                                            hoshi,
                                            check,
                                          },
                                        );
                                        if (mark) {
                                          myMarks.push(
                                            <span
                                              key={h.umaban}
                                              className={`mark-badge ${mark.className} active`}
                                              style={{
                                                display: "inline-flex",
                                                alignItems: "center",
                                                justifyContent: "center",
                                                width: "16px",
                                                height: "16px",
                                                borderRadius: "50%",
                                                fontSize: "0.6rem",
                                                fontWeight: "bold",
                                                flexShrink: 0,
                                              }}
                                              title={`${h.horseName} の印`}
                                            >
                                              {mark.symbol}
                                            </span>,
                                          );
                                        }
                                      }
                                    } else {
                                      horseName = scrapedHorse
                                        ? scrapedHorse.horseName
                                        : `馬番 ${num}`;
                                      waku = scrapedHorse
                                        ? scrapedHorse.waku
                                        : num <= 8
                                          ? num
                                          : Math.min(8, Math.ceil(num / 2));
                                      wakuStyle = WAKU_COLORS[waku] || {
                                        bg: "var(--bg-tertiary)",
                                        text: "var(--text-primary)",
                                      };

                                      const myMark = getHorseMark(
                                        num.toString(),
                                        scrapedHorse
                                          ? scrapedHorse.horseName
                                          : "",
                                        {
                                          honmei,
                                          taiko,
                                          anago,
                                          renge,
                                          hoshi,
                                          check,
                                        },
                                      );
                                      if (myMark) {
                                        myMarks.push(
                                          <span
                                            key="single"
                                            className={`mark-badge ${myMark.className} active`}
                                            style={{
                                              display: "inline-flex",
                                              alignItems: "center",
                                              justifyContent: "center",
                                              width: "16px",
                                              height: "16px",
                                              borderRadius: "50%",
                                              fontSize: "0.6rem",
                                              fontWeight: "bold",
                                              flexShrink: 0,
                                            }}
                                          >
                                            {myMark.symbol}
                                          </span>,
                                        );
                                      }
                                    }

                                    return (
                                      <div
                                        key={num}
                                        style={{
                                          display: "flex",
                                          alignItems: "center",
                                          padding: "0.4rem 0.5rem",
                                          borderBottom:
                                            "1px solid rgba(255, 255, 255, 0.03)",
                                          gap: "0.5rem",
                                        }}
                                      >
                                        {/* Info */}
                                        <div
                                          style={{
                                            flex: 1,
                                            display: "flex",
                                            alignItems: "center",
                                            gap: "0.4rem",
                                            minWidth: 0,
                                          }}
                                        >
                                          <span
                                            style={{
                                              display: "inline-flex",
                                              alignItems: "center",
                                              justifyContent: "center",
                                              width: "20px",
                                              height: "20px",
                                              borderRadius: "4px",
                                              fontSize: "0.7rem",
                                              fontWeight: "bold",
                                              background: wakuStyle.bg,
                                              color: wakuStyle.text,
                                              border: `1px solid ${wakuStyle.border || "transparent"}`,
                                              flexShrink: 0,
                                            }}
                                          >
                                            {num}
                                          </span>

                                          <span
                                            style={{
                                              fontSize: "0.8rem",
                                              fontWeight: "600",
                                              whiteSpace: "nowrap",
                                              overflow: "hidden",
                                              textOverflow: "ellipsis",
                                              color:
                                                isWakuRen || scrapedHorse
                                                  ? "var(--text-primary)"
                                                  : "var(--text-muted)",
                                            }}
                                          >
                                            {horseName}
                                          </span>

                                          {myMarks.length > 0 && (
                                            <div
                                              style={{
                                                display: "flex",
                                                gap: "0.15rem",
                                              }}
                                            >
                                              {myMarks}
                                            </div>
                                          )}
                                        </div>

                                        {/* Select Columns */}
                                        <div
                                          style={{
                                            display: "flex",
                                            gap: "0.5rem",
                                            justifyContent: "flex-end",
                                            flexShrink: 0,
                                          }}
                                        >
                                          {columns.length === 1 &&
                                            renderRowButton(num, 1)}
                                          {columns.length === 2 && (
                                            <>
                                              {renderRowButton(num, 1)}
                                              {renderRowButton(num, 2)}
                                            </>
                                          )}
                                          {columns.length === 3 && (
                                            <>
                                              {renderRowButton(num, 1)}
                                              {renderRowButton(num, 2)}
                                              {renderRowButton(num, 3)}
                                            </>
                                          )}
                                        </div>
                                      </div>
                                    );
                                  })}
                                </div>
                              </div>
                            );
                          })()}
                      </div>
                    );
                  })}

                  <div className={styles.ticketBtnGroup}>
                    <button
                      type="button"
                      className={`${styles.btn} ${styles.addTicketBtn}`}
                      onClick={handleAddTicket}
                    >
                      <svg
                        width="14"
                        height="14"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.5"
                      >
                        <line x1="12" y1="5" x2="12" y2="19" />
                        <line x1="5" y1="12" x2="19" y2="12" />
                      </svg>
                      馬券を追加
                    </button>

                    {Object.keys(scrapedPayouts).length > 0 && (
                      <button
                        type="button"
                        className={`${styles.btn} ${styles.autoCalcBtn}`}
                        onClick={handleAutoCalculatePayouts}
                      >
                        <svg
                          width="14"
                          height="14"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.5"
                        >
                          <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
                          <polyline points="22 4 12 14.01 9 11.01" />
                        </svg>
                        払戻金を自動計算
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* Text Memo */}
              <div className={styles.formGroup} style={{ marginTop: "1rem" }}>
                <label htmlFor="memo-textarea">予想根拠・振り返りメモ</label>
                <textarea
                  id="memo-textarea"
                  className="input-control"
                  rows={3}
                  placeholder="馬場状態や展開予想、レース後の振り返りをメモ..."
                  value={memoText}
                  onChange={(e) => setMemoText(e.target.value)}
                  style={{ resize: "vertical" }}
                />
              </div>

              <button
                type="submit"
                className="btn btn-primary btn-glow"
                style={{ width: "100%", marginTop: "0.5rem" }}
              >
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.5"
                >
                  <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z" />
                  <polyline points="17 21 17 13 7 13 7 21" />
                  <polyline points="7 3 7 8 15 8" />
                </svg>
                {editingId ? "変更を保存する" : "ログを保存する"}
              </button>
            </form>
          </div>

          {/* Right Column: Logs List */}
          <div className={`${styles.historyCard} card`}>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                marginBottom: "1rem",
                flexWrap: "wrap",
                gap: "0.5rem",
                borderBottom: "1px solid var(--border-color)",
                paddingBottom: "0.75rem",
              }}
            >
              <h2 className={styles.sectionTitle} style={{ margin: 0 }}>
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="var(--color-gold)"
                  strokeWidth="2.5"
                >
                  <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                  <polyline points="14 2 14 8 20 8" />
                  <line x1="16" y1="13" x2="8" y2="13" />
                  <line x1="16" y1="17" x2="8" y2="17" />
                  <polyline points="10 9 9 9 8 9" />
                </svg>
                ログ履歴 ({memos.length}件)
                <button
                  type="button"
                  title="データを再読み込み"
                  style={{
                    background: "rgba(255, 255, 255, 0.05)",
                    border: "1px solid var(--border-color)",
                    color: "var(--text-secondary)",
                    cursor: "pointer",
                    padding: "0.25rem 0.45rem",
                    borderRadius: "6px",
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "0.25rem",
                    marginLeft: "0.5rem",
                    fontSize: "0.7rem",
                    verticalAlign: "middle",
                  }}
                  onClick={async () => {
                    await refreshMemos();
                    showToast("ログ履歴を再読み込みしました");
                  }}
                >
                  <svg
                    width="12"
                    height="12"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.5"
                  >
                    <polyline points="23 4 23 10 17 10" />
                    <polyline points="1 20 1 14 7 14" />
                    <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15" />
                  </svg>
                  <span>更新</span>
                </button>
              </h2>

              {/* View Toggle Tabs */}
              <div
                style={{
                  display: "flex",
                  background: "rgba(255, 255, 255, 0.03)",
                  padding: "2px",
                  borderRadius: "8px",
                  border: "1px solid var(--border-color)",
                }}
              >
                <button
                  type="button"
                  style={{
                    padding: "0.35rem 0.75rem",
                    fontSize: "0.75rem",
                    borderRadius: "6px",
                    border: "none",
                    background:
                      viewMode === "list" ? "var(--color-blue)" : "transparent",
                    color:
                      viewMode === "list" ? "#ffffff" : "var(--text-secondary)",
                    cursor: "pointer",
                    fontWeight: "600",
                    transition: "all 0.2s ease",
                  }}
                  onClick={() => setViewMode("list")}
                >
                  リスト
                </button>
                <button
                  type="button"
                  style={{
                    padding: "0.35rem 0.75rem",
                    fontSize: "0.75rem",
                    borderRadius: "6px",
                    border: "none",
                    background:
                      viewMode === "calendar"
                        ? "var(--color-blue)"
                        : "transparent",
                    color:
                      viewMode === "calendar"
                        ? "#ffffff"
                        : "var(--text-secondary)",
                    cursor: "pointer",
                    fontWeight: "600",
                    transition: "all 0.2s ease",
                  }}
                  onClick={() => {
                    setViewMode("calendar");
                    setSelectedDateStr(null);
                  }}
                >
                  カレンダー
                </button>
                <button
                  type="button"
                  style={{
                    padding: "0.35rem 0.75rem",
                    fontSize: "0.75rem",
                    borderRadius: "6px",
                    border: "none",
                    background:
                      viewMode === "analytics"
                        ? "var(--color-blue)"
                        : "transparent",
                    color:
                      viewMode === "analytics"
                        ? "#ffffff"
                        : "var(--text-secondary)",
                    cursor: "pointer",
                    fontWeight: "600",
                    transition: "all 0.2s ease",
                    display: "flex",
                    alignItems: "center",
                    gap: "0.25rem",
                  }}
                  onClick={() => setViewMode("analytics")}
                >
                  <span>📊 分析</span>
                </button>
              </div>
            </div>

            <div className={styles.scrollArea}>
              {viewMode === "calendar" && (
                <div className={styles.calendarContainer}>
                  {/* Calendar Navigation */}
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      marginBottom: "1rem",
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        const newDate = new Date(
                          calendarDate.getFullYear(),
                          calendarDate.getMonth() - 1,
                          1,
                        );
                        setCalendarDate(newDate);
                      }}
                      style={{
                        background: "rgba(255, 255, 255, 0.03)",
                        border: "1px solid var(--border-color)",
                        color: "var(--text-primary)",
                        borderRadius: "6px",
                        width: "30px",
                        height: "30px",
                        cursor: "pointer",
                      }}
                    >
                      &lt;
                    </button>
                    <span style={{ fontWeight: "700", fontSize: "0.95rem" }}>
                      {calendarDate.getFullYear()}年{" "}
                      {calendarDate.getMonth() + 1}月
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        const newDate = new Date(
                          calendarDate.getFullYear(),
                          calendarDate.getMonth() + 1,
                          1,
                        );
                        setCalendarDate(newDate);
                      }}
                      style={{
                        background: "rgba(255, 255, 255, 0.03)",
                        border: "1px solid var(--border-color)",
                        color: "var(--text-primary)",
                        borderRadius: "6px",
                        width: "30px",
                        height: "30px",
                        cursor: "pointer",
                      }}
                    >
                      &gt;
                    </button>
                  </div>

                  {/* Day-of-week headers */}
                  <div
                    className={styles.calendarGrid}
                    style={{
                      textAlign: "center",
                      fontSize: "0.7rem",
                      fontWeight: "600",
                      color: "var(--text-secondary)",
                      marginBottom: "0.5rem",
                    }}
                  >
                    {["日", "月", "火", "水", "木", "金", "土"].map(
                      (day, idx) => (
                        <div
                          key={day}
                          style={{
                            color:
                              idx === 0
                                ? "var(--color-rose)"
                                : idx === 6
                                  ? "var(--color-blue)"
                                  : "inherit",
                          }}
                        >
                          {day}
                        </div>
                      ),
                    )}
                  </div>

                  {/* Days grid */}
                  <div className={styles.calendarGrid}>
                    {getCalendarDays(
                      calendarDate.getFullYear(),
                      calendarDate.getMonth(),
                    ).map((day) => {
                      const dayMemos = memos.filter(
                        (m) => normalizeDate(m.date) === day.dateStr,
                      );

                      let dayInvest = 0;
                      let dayPayout = 0;
                      let hasHit = false;
                      for (const m of dayMemos) {
                        dayInvest += m.tickets.reduce(
                          (sum, t) => sum + getTicketCost(t),
                          0,
                        );
                        dayPayout += m.tickets.reduce(
                          (sum, t) => sum + t.payout,
                          0,
                        );
                        if (m.result === "hit") hasHit = true;
                      }
                      const dayDiff = dayPayout - dayInvest;
                      const hasRecords = dayMemos.length > 0;

                      const isSelected =
                        selectedDateStr !== null &&
                        normalizeDate(selectedDateStr) === day.dateStr;
                      const isToday =
                        day.dateStr === getTodayDateString();

                      return (
                        <div
                          key={day.dateStr}
                          onClick={() => {
                            if (hasRecords) {
                              const nextSelected = isSelected
                                ? null
                                : day.dateStr;
                              setSelectedDateStr(nextSelected);
                              if (nextSelected) {
                                if (dayMemos.length > 0 && dayMemos[0].id) {
                                  setActiveMemoId(dayMemos[0].id);
                                }
                              } else {
                                setActiveMemoId(null);
                              }
                            }
                          }}
                          className={styles.calendarCell}
                          style={{
                            background: isSelected
                              ? "rgba(59, 130, 246, 0.15)"
                              : day.isCurrentMonth
                                ? "rgba(255, 255, 255, 0.02)"
                                : "rgba(255, 255, 255, 0.005)",
                            border: isSelected
                              ? "1px solid var(--color-blue)"
                              : isToday
                                ? "1px solid var(--color-gold)"
                                : "1px solid var(--border-color)",
                            cursor: hasRecords ? "pointer" : "default",
                            opacity: day.isCurrentMonth ? 1 : 0.4,
                          }}
                        >
                          <div
                            className={styles.calendarDayNum}
                            style={{
                              color: isToday
                                ? "var(--color-gold)"
                                : "var(--text-primary)",
                            }}
                          >
                            {day.dayNum}
                            {hasHit && (
                              <span
                                style={{
                                  marginLeft: "2px",
                                  fontSize: "0.65rem",
                                }}
                              >
                                🎯
                              </span>
                            )}
                          </div>

                          {hasRecords && (
                            <div
                              className={styles.calendarIncome}
                              style={{
                                color:
                                  dayDiff > 0
                                    ? "var(--color-emerald)"
                                    : dayDiff < 0
                                      ? "var(--color-rose)"
                                      : "var(--text-secondary)",
                              }}
                            >
                              {dayDiff > 0 ? "+" : ""}
                              {dayDiff.toLocaleString()}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Analytics View */}
              {viewMode === "analytics" ? (
                <div className={styles.analyticsContainer}>
                  {/* Analytics Sub Navigation Tabs */}
                  <div className={styles.analyticsHeader}>
                    <div className={styles.analyticsSubNav}>
                      <button
                        type="button"
                        className={`${styles.analyticsSubBtn} ${analyticsTab === "track" ? styles.analyticsSubBtnActive : ""}`}
                        onClick={() => setAnalyticsTab("track")}
                      >
                        <span>🏟️</span> コース・競馬場
                      </button>
                      <button
                        type="button"
                        className={`${styles.analyticsSubBtn} ${analyticsTab === "jockey" ? styles.analyticsSubBtnActive : ""}`}
                        onClick={() => setAnalyticsTab("jockey")}
                      >
                        <span>🏇</span> 騎手 (本命◎)
                      </button>
                      <button
                        type="button"
                        className={`${styles.analyticsSubBtn} ${analyticsTab === "ticketType" ? styles.analyticsSubBtnActive : ""}`}
                        onClick={() => setAnalyticsTab("ticketType")}
                      >
                        <span>🎫</span> 券種別
                      </button>
                      <button
                        type="button"
                        className={`${styles.analyticsSubBtn} ${analyticsTab === "grade" ? styles.analyticsSubBtnActive : ""}`}
                        onClick={() => setAnalyticsTab("grade")}
                      >
                        <span>🏆</span> グレード別
                      </button>
                      <button
                        type="button"
                        className={`${styles.analyticsSubBtn} ${analyticsTab === "prediction" ? styles.analyticsSubBtnActive : ""}`}
                        onClick={() => setAnalyticsTab("prediction")}
                      >
                        <span>🎯</span> 予想印別
                      </button>
                    </div>

                    <div className={styles.analyticsControls}>
                      <div style={{ color: "var(--text-secondary)", fontSize: "0.75rem", display: "flex", alignItems: "center", gap: "0.35rem" }}>
                        <span>📊 集計期間: </span>
                        <strong style={{ color: "var(--color-blue)" }}>{statsPeriodLabel}</strong>
                        <span>({filteredStatsMemos.length}レース)</span>
                      </div>

                      {analyticsTab !== "prediction" && (
                        <div className={styles.analyticsSortGroup}>
                          <span style={{ color: "var(--text-muted)", fontSize: "0.7rem", marginRight: "0.2rem" }}>
                            並び替え:
                          </span>
                          <button
                            type="button"
                            className={`${styles.analyticsSortBtn} ${analyticsSortBy === "recoveryRate" ? styles.analyticsSortBtnActive : ""}`}
                            onClick={() => setAnalyticsSortBy("recoveryRate")}
                          >
                            📈 回収率順
                          </button>
                          <button
                            type="button"
                            className={`${styles.analyticsSortBtn} ${analyticsSortBy === "races" ? styles.analyticsSortBtnActive : ""}`}
                            onClick={() => setAnalyticsSortBy("races")}
                          >
                            🔢 {analyticsTab === "ticketType" ? "購入点数順" : "レース数順"}
                          </button>
                          <button
                            type="button"
                            className={`${styles.analyticsSortBtn} ${analyticsSortBy === "income" ? styles.analyticsSortBtnActive : ""}`}
                            onClick={() => setAnalyticsSortBy("income")}
                          >
                            💰 収支順
                          </button>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* 1. Track / Course Stats */}
                  {analyticsTab === "track" && (
                    <div className={styles.analyticsTableWrapper}>
                      {analyticsData.trackList.length === 0 ? (
                        <div style={{ padding: "2rem", textAlign: "center", color: "var(--text-muted)", fontSize: "0.85rem" }}>
                          該当する期間のレース記録がありません。
                        </div>
                      ) : (
                        <table className={styles.analyticsTable}>
                          <thead>
                            <tr>
                              <th>競馬場・コース</th>
                              <th style={{ textAlign: "right" }}>レース数</th>
                              <th style={{ textAlign: "right" }}>的中 (率)</th>
                              <th style={{ textAlign: "right" }}>投資額</th>
                              <th style={{ textAlign: "right" }}>払戻額</th>
                              <th style={{ textAlign: "right" }}>収支</th>
                              <th style={{ textAlign: "right" }}>回収率</th>
                            </tr>
                          </thead>
                          <tbody>
                            {analyticsData.trackList.map((item) => {
                              const isProfitable = item.income > 0;
                              const isLoss = item.income < 0;
                              const badgeClass = item.recoveryRate >= 100 ? styles.rateBadgeHigh : item.recoveryRate >= 75 ? styles.rateBadgeMedium : styles.rateBadgeLow;
                              return (
                                <tr key={item.track}>
                                  <td style={{ fontWeight: 600 }}>{item.track}</td>
                                  <td style={{ textAlign: "right", fontFamily: "var(--font-outfit)" }}>{item.races}R</td>
                                  <td style={{ textAlign: "right", fontFamily: "var(--font-outfit)" }}>
                                    {item.hits} ({item.hitRate}%)
                                  </td>
                                  <td style={{ textAlign: "right", fontFamily: "var(--font-outfit)" }}>
                                    {item.invest.toLocaleString()}円
                                  </td>
                                  <td style={{ textAlign: "right", fontFamily: "var(--font-outfit)" }}>
                                    {item.payout.toLocaleString()}円
                                  </td>
                                  <td style={{
                                    textAlign: "right",
                                    fontWeight: 700,
                                    fontFamily: "var(--font-outfit)",
                                    color: isProfitable ? "var(--color-emerald)" : isLoss ? "var(--color-rose)" : "var(--text-secondary)"
                                  }}>
                                    {item.income > 0 ? `+${item.income.toLocaleString()}` : `${item.income.toLocaleString()}`}円
                                  </td>
                                  <td style={{ textAlign: "right" }}>
                                    <span className={`${styles.rateBadge} ${badgeClass}`}>
                                      {item.recoveryRate}%
                                    </span>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      )}
                    </div>
                  )}

                  {/* 2. Jockey Stats */}
                  {analyticsTab === "jockey" && (
                    <div className={styles.analyticsTableWrapper}>
                      {analyticsData.jockeyList.length === 0 ? (
                        <div style={{ padding: "2rem", textAlign: "center", color: "var(--text-muted)", fontSize: "0.85rem" }}>
                          本命◎に騎手情報が含まれるレース記録がありません。
                          <div style={{ fontSize: "0.75rem", marginTop: "0.5rem", color: "var(--text-secondary)" }}>
                            ※ netkeibaから出走表を取得するか、本命に「1(川田)」のように入力すると集計されます。
                          </div>
                        </div>
                      ) : (
                        <table className={styles.analyticsTable}>
                          <thead>
                            <tr>
                              <th>騎手名 (本命◎)</th>
                              <th style={{ textAlign: "right" }}>レース数</th>
                              <th style={{ textAlign: "right" }}>的中 (率)</th>
                              <th style={{ textAlign: "right" }}>勝率 (1着)</th>
                              <th style={{ textAlign: "right" }}>連対率 (1-2着)</th>
                              <th style={{ textAlign: "right" }}>複勝率 (1-3着)</th>
                              <th style={{ textAlign: "right" }}>投資額</th>
                              <th style={{ textAlign: "right" }}>払戻額</th>
                              <th style={{ textAlign: "right" }}>収支</th>
                              <th style={{ textAlign: "right" }}>回収率</th>
                            </tr>
                          </thead>
                          <tbody>
                            {analyticsData.jockeyList.map((item) => {
                              const isProfitable = item.income > 0;
                              const isLoss = item.income < 0;
                              const badgeClass = item.recoveryRate >= 100 ? styles.rateBadgeHigh : item.recoveryRate >= 75 ? styles.rateBadgeMedium : styles.rateBadgeLow;
                              return (
                                <tr key={item.jockey}>
                                  <td style={{ fontWeight: 600 }}>{item.jockey}</td>
                                  <td style={{ textAlign: "right", fontFamily: "var(--font-outfit)" }}>{item.races}R</td>
                                  <td style={{ textAlign: "right", fontFamily: "var(--font-outfit)" }}>
                                    {item.hits} ({item.hitRate}%)
                                  </td>
                                  <td style={{ textAlign: "right", fontFamily: "var(--font-outfit)" }}>
                                    {item.winRate}% ({item.wins})
                                  </td>
                                  <td style={{ textAlign: "right", fontFamily: "var(--font-outfit)" }}>
                                    {item.top2Rate}% ({item.top2})
                                  </td>
                                  <td style={{ textAlign: "right", fontFamily: "var(--font-outfit)" }}>
                                    {item.top3Rate}% ({item.top3})
                                  </td>
                                  <td style={{ textAlign: "right", fontFamily: "var(--font-outfit)" }}>
                                    {item.invest.toLocaleString()}円
                                  </td>
                                  <td style={{ textAlign: "right", fontFamily: "var(--font-outfit)" }}>
                                    {item.payout.toLocaleString()}円
                                  </td>
                                  <td style={{
                                    textAlign: "right",
                                    fontWeight: 700,
                                    fontFamily: "var(--font-outfit)",
                                    color: isProfitable ? "var(--color-emerald)" : isLoss ? "var(--color-rose)" : "var(--text-secondary)"
                                  }}>
                                    {item.income > 0 ? `+${item.income.toLocaleString()}` : `${item.income.toLocaleString()}`}円
                                  </td>
                                  <td style={{ textAlign: "right" }}>
                                    <span className={`${styles.rateBadge} ${badgeClass}`}>
                                      {item.recoveryRate}%
                                    </span>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      )}
                    </div>
                  )}

                  {/* 3. Ticket Type Stats */}
                  {analyticsTab === "ticketType" && (
                    <div className={styles.analyticsTableWrapper}>
                      {analyticsData.typeList.length === 0 ? (
                        <div style={{ padding: "2rem", textAlign: "center", color: "var(--text-muted)", fontSize: "0.85rem" }}>
                          該当する期間の馬券記録がありません。
                        </div>
                      ) : (
                        <table className={styles.analyticsTable}>
                          <thead>
                            <tr>
                              <th>券種</th>
                              <th style={{ textAlign: "right" }}>購入点数</th>
                              <th style={{ textAlign: "right" }}>的中数 (的中率)</th>
                              <th style={{ textAlign: "right" }}>投資額</th>
                              <th style={{ textAlign: "right" }}>払戻額</th>
                              <th style={{ textAlign: "right" }}>収支</th>
                              <th style={{ textAlign: "right" }}>回収率</th>
                            </tr>
                          </thead>
                          <tbody>
                            {analyticsData.typeList.map((item) => {
                              const isProfitable = item.income > 0;
                              const isLoss = item.income < 0;
                              const badgeClass = item.recoveryRate >= 100 ? styles.rateBadgeHigh : item.recoveryRate >= 75 ? styles.rateBadgeMedium : styles.rateBadgeLow;
                              return (
                                <tr key={item.type}>
                                  <td style={{ fontWeight: 600 }}>{item.type}</td>
                                  <td style={{ textAlign: "right", fontFamily: "var(--font-outfit)" }}>{item.count}点</td>
                                  <td style={{ textAlign: "right", fontFamily: "var(--font-outfit)" }}>
                                    {item.hits} ({item.hitRate}%)
                                  </td>
                                  <td style={{ textAlign: "right", fontFamily: "var(--font-outfit)" }}>
                                    {item.invest.toLocaleString()}円
                                  </td>
                                  <td style={{ textAlign: "right", fontFamily: "var(--font-outfit)" }}>
                                    {item.payout.toLocaleString()}円
                                  </td>
                                  <td style={{
                                    textAlign: "right",
                                    fontWeight: 700,
                                    fontFamily: "var(--font-outfit)",
                                    color: isProfitable ? "var(--color-emerald)" : isLoss ? "var(--color-rose)" : "var(--text-secondary)"
                                  }}>
                                    {item.income > 0 ? `+${item.income.toLocaleString()}` : `${item.income.toLocaleString()}`}円
                                  </td>
                                  <td style={{ textAlign: "right" }}>
                                    <span className={`${styles.rateBadge} ${badgeClass}`}>
                                      {item.recoveryRate}%
                                    </span>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      )}
                    </div>
                  )}

                  {/* 4. Grade Stats */}
                  {analyticsTab === "grade" && (
                    <div className={styles.analyticsTableWrapper}>
                      {analyticsData.gradeList.length === 0 ? (
                        <div style={{ padding: "2rem", textAlign: "center", color: "var(--text-muted)", fontSize: "0.85rem" }}>
                          該当する期間のレース記録がありません。
                        </div>
                      ) : (
                        <table className={styles.analyticsTable}>
                          <thead>
                            <tr>
                              <th>グレード・クラス</th>
                              <th style={{ textAlign: "right" }}>レース数</th>
                              <th style={{ textAlign: "right" }}>的中 (率)</th>
                              <th style={{ textAlign: "right" }}>投資額</th>
                              <th style={{ textAlign: "right" }}>払戻額</th>
                              <th style={{ textAlign: "right" }}>収支</th>
                              <th style={{ textAlign: "right" }}>回収率</th>
                            </tr>
                          </thead>
                          <tbody>
                            {analyticsData.gradeList.map((item) => {
                              const isProfitable = item.income > 0;
                              const isLoss = item.income < 0;
                              const badgeClass = item.recoveryRate >= 100 ? styles.rateBadgeHigh : item.recoveryRate >= 75 ? styles.rateBadgeMedium : styles.rateBadgeLow;
                              return (
                                <tr key={item.grade}>
                                  <td style={{ fontWeight: 600 }}>{item.grade}</td>
                                  <td style={{ textAlign: "right", fontFamily: "var(--font-outfit)" }}>{item.races}R</td>
                                  <td style={{ textAlign: "right", fontFamily: "var(--font-outfit)" }}>
                                    {item.hits} ({item.hitRate}%)
                                  </td>
                                  <td style={{ textAlign: "right", fontFamily: "var(--font-outfit)" }}>
                                    {item.invest.toLocaleString()}円
                                  </td>
                                  <td style={{ textAlign: "right", fontFamily: "var(--font-outfit)" }}>
                                    {item.payout.toLocaleString()}円
                                  </td>
                                  <td style={{
                                    textAlign: "right",
                                    fontWeight: 700,
                                    fontFamily: "var(--font-outfit)",
                                    color: isProfitable ? "var(--color-emerald)" : isLoss ? "var(--color-rose)" : "var(--text-secondary)"
                                  }}>
                                    {item.income > 0 ? `+${item.income.toLocaleString()}` : `${item.income.toLocaleString()}`}円
                                  </td>
                                  <td style={{ textAlign: "right" }}>
                                    <span className={`${styles.rateBadge} ${badgeClass}`}>
                                      {item.recoveryRate}%
                                    </span>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      )}
                    </div>
                  )}

                  {/* 5. Prediction Marks Stats */}
                  {analyticsTab === "prediction" && (
                    <div className={styles.analyticsTableWrapper}>
                      <table className={styles.analyticsTable}>
                        <thead>
                          <tr>
                            <th>予想印</th>
                            <th style={{ textAlign: "right" }}>指名数</th>
                            <th style={{ textAlign: "right" }}>1着</th>
                            <th style={{ textAlign: "right" }}>2着</th>
                            <th style={{ textAlign: "right" }}>3着</th>
                            <th style={{ textAlign: "right" }}>着外</th>
                            <th style={{ textAlign: "right" }}>勝率</th>
                            <th style={{ textAlign: "right" }}>連対率</th>
                            <th style={{ textAlign: "right" }}>複勝率</th>
                          </tr>
                        </thead>
                        <tbody>
                          {analyticsData.predictionList.map((item) => {
                            return (
                              <tr key={item.mark}>
                                <td style={{ fontWeight: 700 }}>{item.mark}</td>
                                <td style={{ textAlign: "right", fontFamily: "var(--font-outfit)" }}>{item.count}頭</td>
                                <td style={{ textAlign: "right", fontFamily: "var(--font-outfit)", color: "var(--color-gold)", fontWeight: 600 }}>{item.win}</td>
                                <td style={{ textAlign: "right", fontFamily: "var(--font-outfit)", color: "var(--color-blue)", fontWeight: 600 }}>{item.top2 - item.win}</td>
                                <td style={{ textAlign: "right", fontFamily: "var(--font-outfit)", color: "var(--color-emerald)", fontWeight: 600 }}>{item.top3 - item.top2}</td>
                                <td style={{ textAlign: "right", fontFamily: "var(--font-outfit)", color: "var(--text-muted)" }}>{item.out}</td>
                                <td style={{ textAlign: "right", fontFamily: "var(--font-outfit)", fontWeight: 600 }}>{item.winRate}%</td>
                                <td style={{ textAlign: "right", fontFamily: "var(--font-outfit)", fontWeight: 600 }}>{item.top2Rate}%</td>
                                <td style={{ textAlign: "right" }}>
                                  <span className={`${styles.rateBadge} ${item.top3Rate >= 50 ? styles.rateBadgeHigh : item.top3Rate >= 30 ? styles.rateBadgeMedium : styles.rateBadgeNeutral}`}>
                                    {item.top3Rate}%
                                  </span>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                      <div style={{ padding: "0.75rem 1rem", fontSize: "0.75rem", color: "var(--text-muted)", borderTop: "1px solid var(--border-color)" }}>
                        💡 レース結果（着順データ）が保存または同期されているレースの予想印を集計しています。
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <>
                  {/* Title helper for calendar-filtered logs view */}
                  {viewMode === "calendar" && selectedDateStr && (
                    <div
                      style={{
                        fontSize: "0.85rem",
                        fontWeight: "700",
                        marginBottom: "0.75rem",
                        color: "var(--color-blue)",
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                      }}
                    >
                      <span>
                        📅 {selectedDateStr} の記録 (
                        {
                          memos.filter(
                            (m) =>
                              normalizeDate(m.date) ===
                              normalizeDate(selectedDateStr),
                          ).length
                        }
                        件)
                      </span>
                      <button
                        type="button"
                        onClick={() => setSelectedDateStr(null)}
                        style={{
                          background: "none",
                          border: "none",
                          color: "var(--text-secondary)",
                          fontSize: "0.7rem",
                          cursor: "pointer",
                        }}
                      >
                        選択解除
                      </button>
                    </div>
                  )}

                  {viewMode === "calendar" && !selectedDateStr && (
                    <div
                      style={{
                        textAlign: "center",
                        padding: "1.5rem 1rem",
                        color: "var(--text-muted)",
                        fontSize: "0.8rem",
                        border: "1px dashed var(--border-color)",
                        borderRadius: "8px",
                        background: "rgba(255, 255, 255, 0.01)",
                      }}
                    >
                      <p>
                        📅
                        カレンダーの日付を選択すると、その日のログがここに表示されます。
                      </p>
                    </div>
                  )}

                  {displayedMemos.length > 0 && (
                    <div className={styles.logSortBar}>
                      <div className={styles.logSortGroup}>
                        <span className={styles.logSortLabel}>並び替え:</span>
                        {LOG_SORT_OPTIONS.map((opt) => {
                          const isActive = logSortBy === opt.key;
                          const arrow = isActive
                            ? logSortOrder === "desc"
                              ? " ↓"
                              : " ↑"
                            : "";
                          return (
                            <button
                              key={opt.key}
                              type="button"
                              className={`${styles.analyticsSortBtn} ${isActive ? styles.analyticsSortBtnActive : ""}`}
                              onClick={() => handleLogSortChange(opt.key)}
                              title={
                                isActive
                                  ? "クリックで昇順・降順を切り替え"
                                  : `${opt.label}で並び替え`
                              }
                            >
                              {opt.label}
                              {arrow}
                            </button>
                          );
                        })}
                      </div>

                      <button
                        type="button"
                        className={`${styles.analyticsSortBtn} ${styles.logSortOrderBtn}`}
                        onClick={() =>
                          setLogSortOrder((prev) =>
                            prev === "desc" ? "asc" : "desc",
                          )
                        }
                        title="昇順・降順を切り替え"
                      >
                        <span>
                          {logSortOrder === "desc"
                            ? logSortBy === "date" || logSortBy === "created"
                              ? "↓ 新しい順"
                              : "↓ 高い順"
                            : logSortBy === "date" || logSortBy === "created"
                              ? "↑ 古い順"
                              : "↑ 低い順"}
                        </span>
                      </button>
                    </div>
                  )}

              {memos.length === 0 ? (
                <div className={styles.noMemos}>
                  <p>まだ記録はありません。</p>
                  <p style={{ fontSize: "0.8rem", marginTop: "0.5rem" }}>
                    左のフォームから最初の予想や収支を保存してください。
                  </p>
                </div>
              ) : (
                displayedMemos.map((memo) => {
                    if (!memo.id) return null;

                    // Aggregate totals for this memo (accounting for Support wagers)
                    const totalInvest = memo.tickets.reduce(
                      (sum, t) => sum + getTicketCost(t),
                      0,
                    );
                    const totalPay = memo.tickets.reduce(
                      (sum, t) => sum + t.payout,
                      0,
                    );
                    const diff = totalPay - totalInvest;

                    const isPending = memo.result === "pending";
                    const isHit = memo.result === "hit";

                    return (
                      <div key={memo.id} className={styles.memoItem}>
                        {/* Summary Row */}
                        <div
                          className={styles.memoHeader}
                          onClick={() => toggleDetail(memo.id!)}
                        >
                          <div className={styles.memoInfo}>
                            <div className={styles.raceMeta}>
                              <span>{memo.date}</span>
                              <span className={styles.raceTrackBadge}>
                                {memo.track} {memo.raceNumber}R
                              </span>
                            </div>
                            <div className={styles.raceTitle}>
                              {memo.raceName}
                              {isHit && (
                                <span style={{ fontSize: "0.9rem" }}>🎯</span>
                              )}
                            </div>
                          </div>

                          <div className={styles.memoIncome}>
                            <div
                              className={`
                            ${styles.incomeValue} 
                            ${
                              memo.tickets.length === 0
                                ? styles.incomeZero
                                : isPending
                                  ? styles.incomeZero
                                  : diff > 0
                                    ? styles.incomePositive
                                    : diff < 0
                                      ? styles.incomeNegative
                                      : styles.incomeZero
                            }
                          `}
                            >
                              {memo.tickets.length === 0
                                ? "予想のみ"
                                : isPending
                                  ? "結果待ち"
                                  : `${diff >= 0 ? "+" : ""}${diff.toLocaleString()}円`}
                            </div>
                            <span className={styles.ticketTypeBadge}>
                              {memo.tickets.length > 0
                                ? `${memo.tickets[0].type}他 ${memo.tickets.length}件`
                                : "馬券未登録"}
                            </span>
                          </div>
                        </div>

                        {/* Detail Expand Area */}
                        {activeMemoId === memo.id && (
                          <div className={styles.memoDetail}>
                            {/* netkeiba Link */}
                            {memo.netkeibaUrl && (
                              <div
                                style={{
                                  marginBottom: "0.75rem",
                                  display: "flex",
                                }}
                              >
                                <a
                                  href={memo.netkeibaUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  style={{
                                    display: "inline-flex",
                                    alignItems: "center",
                                    gap: "0.35rem",
                                    fontSize: "0.75rem",
                                    color: "var(--color-gold)",
                                    textDecoration: "none",
                                    fontWeight: "600",
                                    background: "rgba(234, 179, 8, 0.08)",
                                    padding: "0.3rem 0.6rem",
                                    borderRadius: "6px",
                                    border: "1px solid rgba(234, 179, 8, 0.25)",
                                    transition: "all 0.2s ease",
                                  }}
                                  onMouseEnter={(e) => {
                                    e.currentTarget.style.background =
                                      "rgba(234, 179, 8, 0.15)";
                                  }}
                                  onMouseLeave={(e) => {
                                    e.currentTarget.style.background =
                                      "rgba(234, 179, 8, 0.08)";
                                  }}
                                >
                                  <span>netkeibaでレースを見る</span>
                                  <svg
                                    width="12"
                                    height="12"
                                    viewBox="0 0 24 24"
                                    fill="none"
                                    stroke="currentColor"
                                    strokeWidth="2.5"
                                  >
                                    <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
                                    <polyline points="15 3 21 3 21 9" />
                                    <line x1="10" y1="14" x2="21" y2="3" />
                                  </svg>
                                </a>
                              </div>
                            )}

                            {/* Prediction Badges */}
                            <div className={styles.predictionsBox}>
                              <div className={styles.predItem}>
                                <span
                                  className="mark-badge mark-honmei active"
                                  style={{
                                    width: "22px",
                                    height: "22px",
                                    fontSize: "0.75rem",
                                  }}
                                >
                                  ◎
                                </span>
                                <span className={styles.predText}>
                                  {memo.prediction.honmei || "無印"}
                                </span>
                              </div>
                              <div className={styles.predItem}>
                                <span
                                  className="mark-badge mark-taiko active"
                                  style={{
                                    width: "22px",
                                    height: "22px",
                                    fontSize: "0.75rem",
                                  }}
                                >
                                  ◯
                                </span>
                                <span className={styles.predText}>
                                  {memo.prediction.taiko || "無印"}
                                </span>
                              </div>
                              <div className={styles.predItem}>
                                <span
                                  className="mark-badge mark-anago active"
                                  style={{
                                    width: "22px",
                                    height: "22px",
                                    fontSize: "0.75rem",
                                  }}
                                >
                                  ▲
                                </span>
                                <span className={styles.predText}>
                                  {memo.prediction.anago || "無印"}
                                </span>
                              </div>
                              <div className={styles.predItem}>
                                <span
                                  className="mark-badge mark-renge active"
                                  style={{
                                    width: "22px",
                                    height: "22px",
                                    fontSize: "0.75rem",
                                  }}
                                >
                                  △
                                </span>
                                <span className={styles.predText}>
                                  {memo.prediction.renge || "無印"}
                                </span>
                              </div>
                              <div className={styles.predItem}>
                                <span
                                  className="mark-badge mark-hoshi active"
                                  style={{
                                    width: "22px",
                                    height: "22px",
                                    fontSize: "0.75rem",
                                  }}
                                >
                                  ☆
                                </span>
                                <span className={styles.predText}>
                                  {memo.prediction.hoshi || "無印"}
                                </span>
                              </div>
                              <div className={styles.predItem}>
                                <span
                                  className="mark-badge mark-check active"
                                  style={{
                                    width: "22px",
                                    height: "22px",
                                    fontSize: "0.75rem",
                                  }}
                                >
                                  ✓
                                </span>
                                <span className={styles.predText}>
                                  {memo.prediction.check || "無印"}
                                </span>
                              </div>
                            </div>

                            {/* Saved Race Results (Finishing positions) */}
                            {memo.resultList && memo.resultList.length > 0 && (
                              <div>
                                <div
                                  style={{
                                    fontSize: "0.8rem",
                                    fontWeight: "600",
                                    color: "var(--text-secondary)",
                                    marginBottom: "0.35rem",
                                  }}
                                >
                                  確定結果 (着順)
                                </div>
                                <div
                                  style={{
                                    display: "flex",
                                    gap: "0.4rem",
                                    flexWrap: "wrap",
                                    fontSize: "0.75rem",
                                    marginBottom: "0.5rem",
                                  }}
                                >
                                  {memo.resultList.map((res) => (
                                    <div
                                      key={res.rank}
                                      style={{
                                        background: "rgba(255, 255, 255, 0.02)",
                                        padding: "0.25rem 0.5rem",
                                        borderRadius: "6px",
                                        border: "1px solid var(--border-color)",
                                        display: "flex",
                                        gap: "0.35rem",
                                      }}
                                    >
                                      <span
                                        style={{
                                          fontWeight: "800",
                                          color:
                                            res.rank === 1
                                              ? "var(--color-gold)"
                                              : res.rank === 2
                                                ? "var(--text-secondary)"
                                                : "var(--text-muted)",
                                        }}
                                      >
                                        {res.rank}着
                                      </span>
                                      <span style={{ fontWeight: "600" }}>
                                        {res.horseNumber}
                                      </span>
                                      <span>
                                        {res.horseName}
                                        {res.jockey && (
                                          <span
                                            style={{
                                              fontSize: "0.75rem",
                                              color: "var(--text-secondary)",
                                              marginLeft: "0.25rem",
                                            }}
                                          >
                                            ({res.jockey})
                                          </span>
                                        )}
                                        {(() => {
                                          const mark = getHorseMark(
                                            res.horseNumber,
                                            res.horseName,
                                            memo.prediction,
                                          );
                                          if (!mark) return null;
                                          return (
                                            <span
                                              className={`mark-badge ${mark.className} active`}
                                              style={{
                                                display: "inline-flex",
                                                alignItems: "center",
                                                justifyContent: "center",
                                                width: "16px",
                                                height: "16px",
                                                borderRadius: "50%",
                                                fontSize: "0.6rem",
                                                marginLeft: "0.3rem",
                                                verticalAlign: "middle",
                                                fontWeight: "bold",
                                              }}
                                            >
                                              {mark.symbol}
                                            </span>
                                          );
                                        })()}
                                      </span>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            )}

                            {/* Purchased Tickets Detail Table or Empty Placeholder */}
                            {memo.tickets.length > 0 ? (
                              <div style={{ marginTop: "0.25rem" }}>
                                <div
                                  style={{
                                    fontSize: "0.8rem",
                                    fontWeight: "600",
                                    color: "var(--text-secondary)",
                                    marginBottom: "0.25rem",
                                  }}
                                >
                                  購入した馬券
                                </div>
                                <div
                                  style={{
                                    overflowX: "auto",
                                    width: "100%",
                                    WebkitOverflowScrolling: "touch",
                                    borderRadius: "8px",
                                    border: "1px solid var(--border-color)",
                                    marginTop: "0.5rem",
                                  }}
                                >
                                  <table
                                    className={styles.logTicketsTable}
                                    style={{
                                      minWidth: "430px",
                                      width: "100%",
                                      marginTop: 0,
                                      border: "none",
                                    }}
                                  >
                                    <thead>
                                      <tr>
                                        <th>式別</th>
                                        <th>買い目</th>
                                        <th>投資額</th>
                                        <th>払戻額</th>
                                        <th>結果</th>
                                      </tr>
                                    </thead>
                                    <tbody>
                                      {memo.tickets.map((t, idx) => {
                                        const actualCost = getTicketCost(t);
                                        const expanded = expandTicketSelection(
                                          t.type,
                                          t.selection,
                                        );

                                        return (
                                          <tr key={idx}>
                                            <td>{t.type}</td>
                                            <td
                                              style={{
                                                fontFamily:
                                                  "var(--font-outfit), sans-serif",
                                                fontWeight: "600",
                                              }}
                                            >
                                              {t.selection}
                                              {expanded.length > 1 && (
                                                <span
                                                  style={{
                                                    fontSize: "0.7rem",
                                                    color: "var(--color-blue)",
                                                    fontWeight: "bold",
                                                    marginLeft: "0.25rem",
                                                  }}
                                                >
                                                  ({expanded.length}点)
                                                </span>
                                              )}
                                            </td>
                                            <td>
                                              {actualCost.toLocaleString()}円
                                              {normalizeTicketType(t.type) ===
                                                "応援馬券" &&
                                                (() => {
                                                  const horseCount = Math.max(
                                                    1,
                                                    expanded.length,
                                                  );
                                                  const perBet = Math.round(
                                                    t.investment /
                                                      (horseCount * 2),
                                                  );
                                                  return (
                                                    <span
                                                      style={{
                                                        fontSize: "0.7rem",
                                                        opacity: 0.6,
                                                        marginLeft: "0.2rem",
                                                      }}
                                                    >
                                                      ({horseCount > 1 ? "各" : ""}
                                                      単
                                                      {perBet.toLocaleString()}
                                                      円 / 複
                                                      {perBet.toLocaleString()}
                                                      円)
                                                    </span>
                                                  );
                                                })()}
                                            </td>
                                            <td>
                                              {isPending
                                                ? "-"
                                                : `${t.payout.toLocaleString()}円`}
                                            </td>
                                            <td
                                              style={{
                                                fontWeight: "bold",
                                                color: isPending
                                                  ? "var(--text-secondary)"
                                                  : t.payout > 0
                                                    ? "var(--color-emerald)"
                                                    : actualCost > 0 &&
                                                        t.payout === 0
                                                      ? "var(--color-rose)"
                                                      : "var(--text-secondary)",
                                              }}
                                            >
                                              {isPending
                                                ? "結果待ち ⏳"
                                                : t.payout > 0
                                                  ? "的中 🎯"
                                                  : actualCost > 0 &&
                                                      t.payout === 0
                                                    ? "不的中 💸"
                                                    : "返還/未確定"}
                                            </td>
                                          </tr>
                                        );
                                      })}
                                    </tbody>
                                  </table>
                                </div>
                              </div>
                            ) : (
                              <div
                                style={{
                                  marginTop: "0.5rem",
                                  padding: "0.75rem 1rem",
                                  background: "rgba(255, 255, 255, 0.02)",
                                  borderRadius: "8px",
                                  border: "1px dashed var(--border-color)",
                                  fontSize: "0.8rem",
                                  color: "var(--text-muted)",
                                  display: "flex",
                                  alignItems: "center",
                                  justifyContent: "space-between",
                                  flexWrap: "wrap",
                                  gap: "0.5rem",
                                }}
                              >
                                <span>
                                  📝 馬券は未登録です（予想・メモのみ）
                                </span>
                                <button
                                  type="button"
                                  className="btn"
                                  style={{
                                    padding: "0.25rem 0.6rem",
                                    fontSize: "0.75rem",
                                    background: "rgba(59, 130, 246, 0.15)",
                                    color: "var(--color-blue)",
                                    border: "1px solid rgba(59, 130, 246, 0.3)",
                                    borderRadius: "4px",
                                    cursor: "pointer",
                                  }}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleEdit(memo, true);
                                  }}
                                >
                                  ＋ 馬券を追加して編集
                                </button>
                              </div>
                            )}

                            {/* Notes */}
                            {memo.memoText && (
                              <div className={styles.memoTextBox}>
                                <div className={styles.memoTextTitle}>
                                  考察・メモ
                                </div>
                                <div className={styles.memoTextContent}>
                                  {memo.memoText}
                                </div>
                              </div>
                            )}

                            {/* Footer details */}
                            <div className={styles.detailFooter}>
                              <div className={styles.detailStats}>
                                <span>
                                  総投資: {totalInvest.toLocaleString()}円
                                </span>
                                <span>
                                  総払戻:{" "}
                                  {isPending
                                    ? "未確定"
                                    : `${totalPay.toLocaleString()}円`}
                                </span>
                              </div>
                              <div
                                style={{
                                  display: "flex",
                                  gap: "0.5rem",
                                  alignItems: "center",
                                }}
                              >
                                {memo.netkeibaUrl && (
                                  <button
                                    type="button"
                                    className={styles.deleteBtn}
                                    style={{
                                      backgroundColor:
                                        "rgba(16, 185, 129, 0.15)",
                                      color: "var(--color-emerald)",
                                      opacity:
                                        syncingMemoId === memo.id ? 0.6 : 1,
                                    }}
                                    disabled={syncingMemoId === memo.id}
                                    onClick={(e) =>
                                      handleSyncMemoPayouts(memo, e)
                                    }
                                  >
                                    {syncingMemoId === memo.id
                                      ? "同期中..."
                                      : "結果・払戻を再同期"}
                                  </button>
                                )}
                                <button
                                  type="button"
                                  className={styles.deleteBtn}
                                  style={{
                                    backgroundColor:
                                      "rgba(59, 130, 246, 0.15)",
                                    color: "var(--color-blue)",
                                  }}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleEdit(memo, memo.tickets.length === 0);
                                  }}
                                >
                                  編集
                                </button>
                                <button
                                  className={styles.deleteBtn}
                                  onClick={(e) => handleDelete(memo.id!, e)}
                                >
                                  削除
                                </button>
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })
              )}
                </>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
