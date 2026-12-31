import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildScrapeUrlForMemo,
  canSyncMemo,
  type FormRaceState,
  mergeComplementedHorses,
  mergeFetchedRaceDataForForm,
  mergeSyncedMemoData,
  normalizeDate,
  type RefetchHorse,
  type RefetchRaceResult,
  type RefetchTicket,
  type SyncableMemo,
} from "../src/lib/race-refetch";

const makeHorses = (count: number, reverse = false): RefetchHorse[] => {
  const list = Array.from({ length: count }, (_, idx) => {
    const umaban = idx + 1;
    return {
      waku: Math.min(8, Math.ceil(umaban / 2)),
      umaban,
      horseName: `ホース${umaban}`,
      jockey: `騎手${umaban}`,
    };
  });
  return reverse ? [...list].reverse() : list;
};

const sampleResults: RefetchRaceResult[] = [
  { rank: 1, horseNumber: "15", horseName: "ドウデュース", jockey: "武豊" },
  {
    rank: 2,
    horseNumber: "6",
    horseName: "ジャスティンパレス",
    jockey: "ルメール",
  },
  {
    rank: 3,
    horseNumber: "4",
    horseName: "ベラジオオペラ",
    jockey: "横山和生",
  },
];

const samplePayouts = {
  単勝: [{ selection: "15", amount: 230 }],
  "3連複": [{ selection: "4-6-15", amount: 3700 }],
};

const defaultTicket: RefetchTicket = {
  type: "単勝",
  selection: "",
  investment: 100,
  payout: 0,
  isHit: false,
};

const baseFormState = (
  overrides: Partial<FormRaceState> = {},
): FormRaceState => ({
  isEditing: false,
  date: "2026-06-28",
  track: "阪神",
  raceNumber: "11",
  raceName: "宝塚記念 (G1)",
  isOverseas: false,
  netkeibaUrl:
    "https://race.netkeiba.com/race/result.html?race_id=202609030811",
  prediction: {
    honmei: "15 ドウデュース (武豊)",
    taiko: "6 ジャスティンパレス (ルメール)",
    anago: "4 ベラジオオペラ",
    renge: "3 ソールオリエンス",
    hoshi: "1 リバティアイランド",
    check: "2 イクイノックス",
  },
  tickets: [
    {
      type: "単勝",
      selection: "15",
      investment: 1000,
      payout: 0,
      isHit: false,
    },
    {
      type: "3連複",
      selection: "4-6-15",
      investment: 500,
      payout: 0,
      isHit: false,
    },
  ],
  fetchedHorses: makeHorses(3),
  scrapedResults: [sampleResults[0]],
  scrapedPayouts: {},
  ...overrides,
});

const baseMemo = (overrides: Partial<SyncableMemo> = {}): SyncableMemo => ({
  date: "2026-06-28",
  track: "阪神",
  raceNumber: "11",
  raceName: "宝塚記念 (G1)",
  prediction: {
    honmei: "15 ドウデュース (武豊)",
    taiko: "6 ジャスティンパレス (ルメール)",
    anago: "4 ベラジオオペラ",
    renge: "3 ソールオリエンス",
    hoshi: "1 リバティアイランド",
    check: "2 イクイノックス",
  },
  memoText: "外差し決着を想定。",
  result: "pending",
  resultList: [sampleResults[0]],
  netkeibaUrl: undefined,
  fetchedHorses: makeHorses(3),
  tickets: [
    {
      type: "単勝",
      selection: "15",
      investment: 1000,
      payout: 0,
      isHit: false,
    },
    {
      type: "3連複",
      selection: "4-6-15",
      investment: 500,
      payout: 0,
      isHit: false,
    },
  ],
  ...overrides,
});

describe("mergeFetchedRaceDataForForm", () => {
  it("新規登録時(isEditing: false)は予想印・馬券をリセットし、レース情報を反映する", () => {
    const state = baseFormState({ isEditing: false });
    const merged = mergeFetchedRaceDataForForm(
      state,
      {
        date: "2026-07-05",
        track: "東京",
        raceNumber: "10",
        raceName: "七夕賞",
        isOverseas: true,
        horses: makeHorses(16, true),
        results: sampleResults,
        payouts: samplePayouts,
      },
      "202605030810",
      defaultTicket,
    );

    assert.equal(merged.date, "2026-07-05");
    assert.equal(merged.track, "東京");
    assert.equal(merged.raceNumber, "10");
    assert.equal(merged.raceName, "七夕賞");
    assert.equal(merged.isOverseas, true);
    assert.deepEqual(merged.prediction, {
      honmei: "",
      taiko: "",
      anago: "",
      renge: "",
      hoshi: "",
      check: "",
    });
    assert.deepEqual(merged.tickets, [defaultTicket]);
    assert.equal(merged.fetchedHorses.length, 16);
    assert.equal(merged.fetchedHorses[0].umaban, 1);
    assert.equal(merged.fetchedHorses[15].umaban, 16);
    assert.deepEqual(merged.scrapedResults, sampleResults);
    assert.deepEqual(merged.scrapedPayouts, samplePayouts);
    assert.equal(
      merged.netkeibaUrl,
      "https://race.netkeiba.com/race/result.html?race_id=202605030810",
    );
    assert.equal(merged.payoutsRecalculated, false);
    assert.match(merged.toastMessage, /自動取得しました/);
  });

  it("編集中(isEditing: true)は予想印6種と既存馬券を保持し、払戻金があれば再計算する", () => {
    const state = baseFormState({ isEditing: true, netkeibaUrl: "" });
    const merged = mergeFetchedRaceDataForForm(
      state,
      {
        date: "2026-06-28",
        track: "阪神",
        raceNumber: "11",
        raceName: "宝塚記念(G1)",
        isOverseas: false,
        horses: makeHorses(18, true),
        results: sampleResults,
        payouts: samplePayouts,
        url: "https://race.netkeiba.com/race/result.html?race_id=202609030811",
      },
      undefined,
      defaultTicket,
    );

    assert.deepEqual(merged.prediction, state.prediction);
    assert.equal(merged.raceName, "宝塚記念(G1)");
    assert.equal(merged.fetchedHorses.length, 18);
    assert.equal(merged.fetchedHorses[0].umaban, 1);
    assert.deepEqual(merged.scrapedResults, sampleResults);
    assert.deepEqual(merged.scrapedPayouts, samplePayouts);
    assert.equal(
      merged.netkeibaUrl,
      "https://race.netkeiba.com/race/result.html?race_id=202609030811",
    );
    assert.equal(merged.payoutsRecalculated, true);
    assert.deepEqual(merged.tickets, [
      {
        type: "単勝",
        selection: "15",
        investment: 1000,
        payout: 2300,
        isHit: true,
      },
      {
        type: "3連複",
        selection: "4-6-15",
        investment: 500,
        payout: 18500,
        isHit: true,
      },
    ]);
    assert.match(merged.toastMessage, /馬券・予想印を保持/);
    assert.match(merged.toastMessage, /払戻金を再計算/);
  });

  it("編集中で払戻金未確定の場合は既存馬券・既存着順・既存URLを保持する", () => {
    const existingTickets: RefetchTicket[] = [
      {
        type: "単勝",
        selection: "15",
        investment: 1000,
        payout: 2300,
        isHit: true,
      },
    ];
    const state = baseFormState({
      isEditing: true,
      tickets: existingTickets,
      scrapedResults: sampleResults,
    });
    const merged = mergeFetchedRaceDataForForm(
      state,
      {
        track: "阪神",
        raceNumber: "11",
        raceName: "宝塚記念 (G1)",
        horses: makeHorses(16),
        url: "",
      },
      undefined,
      defaultTicket,
    );

    assert.deepEqual(merged.prediction, state.prediction);
    assert.deepEqual(merged.tickets, existingTickets);
    assert.deepEqual(merged.scrapedResults, sampleResults);
    assert.equal(merged.netkeibaUrl, state.netkeibaUrl);
    assert.equal(merged.fetchedHorses.length, 16);
    assert.equal(merged.payoutsRecalculated, false);
    assert.match(merged.toastMessage, /馬券・予想印を保持/);
    assert.doesNotMatch(merged.toastMessage, /再計算/);
  });

  it("編集中で空チケットのみの場合は払戻金があっても再計算扱いにしない", () => {
    const emptyTickets: RefetchTicket[] = [
      {
        type: "単勝",
        selection: "   ",
        investment: 100,
        payout: 0,
        isHit: false,
      },
    ];
    const state = baseFormState({
      isEditing: true,
      tickets: emptyTickets,
    });
    const merged = mergeFetchedRaceDataForForm(
      state,
      {
        track: "阪神",
        raceNumber: "11",
        raceName: "宝塚記念 (G1)",
        horses: makeHorses(18),
        results: sampleResults,
        payouts: samplePayouts,
      },
      undefined,
      defaultTicket,
    );

    assert.equal(merged.payoutsRecalculated, false);
    assert.deepEqual(merged.tickets, emptyTickets);
    assert.match(merged.toastMessage, /馬券・予想印を保持/);
    assert.doesNotMatch(merged.toastMessage, /再計算/);
  });
});

describe("mergeComplementedHorses", () => {
  it("fetchedHorsesが空のときは全出走馬を馬番昇順で補完する", () => {
    const incoming = makeHorses(16, true);
    const res = mergeComplementedHorses([], incoming);
    assert.equal(res.updated, true);
    assert.equal(res.horses.length, 16);
    assert.equal(res.horses[0].umaban, 1);
    assert.equal(incoming[0].umaban, 16);
  });

  it("fetchedHorsesが3頭のみ(歯抜け)のときは16頭で補完する", () => {
    const res = mergeComplementedHorses(makeHorses(3), makeHorses(16));
    assert.equal(res.updated, true);
    assert.equal(res.horses.length, 16);
  });

  it("既に同数以上が保存済みの場合は上書きしない", () => {
    const current = makeHorses(16);
    const res = mergeComplementedHorses(current, makeHorses(16));
    assert.equal(res.updated, false);
    assert.equal(res.horses.length, 16);

    const fewer = mergeComplementedHorses(current, makeHorses(3));
    assert.equal(fewer.updated, false);
    assert.equal(fewer.horses.length, 16);
  });

  it("forceWhenUnsaved指定時は同数でも正規の取得馬リストで補完する", () => {
    const fallback = [
      { waku: 1, umaban: 15, horseName: "ドウデュース" },
      { waku: 1, umaban: 6, horseName: "ジャスティンパレス" },
      { waku: 1, umaban: 4, horseName: "ベラジオオペラ" },
    ];
    const normalized = [
      { waku: 2, umaban: 4, horseName: "ベラジオオペラ", jockey: "横山和生" },
      {
        waku: 3,
        umaban: 6,
        horseName: "ジャスティンパレス",
        jockey: "ルメール",
      },
      { waku: 8, umaban: 15, horseName: "ドウデュース", jockey: "武豊" },
    ];
    const res = mergeComplementedHorses(fallback, normalized, {
      forceWhenUnsaved: true,
    });
    assert.equal(res.updated, true);
    assert.deepEqual(res.horses, normalized);
  });

  it("同頭数でもjockeyやgateが欠落している場合は既存値を落とさず補完する", () => {
    const current: RefetchHorse[] = [
      { waku: 0, umaban: 1, horseName: "馬A", jockey: "既存騎手" },
      { waku: 0, umaban: 2, horseName: "馬B" },
    ];
    const incoming: RefetchHorse[] = [
      { waku: 0, gate: 4, umaban: 2, horseName: "馬B", jockey: "補完騎手" },
      { waku: 0, gate: 7, umaban: 1, horseName: "馬A" },
    ];
    const res = mergeComplementedHorses(current, incoming);
    assert.equal(res.updated, true);
    assert.deepEqual(res.horses, [
      { waku: 0, gate: 7, umaban: 1, horseName: "馬A", jockey: "既存騎手" },
      { waku: 0, gate: 4, umaban: 2, horseName: "馬B", jockey: "補完騎手" },
    ]);
  });
});

describe("buildScrapeUrlForMemo / canSyncMemo", () => {
  it("netkeibaUrlがある場合はurlパラメータを使う", () => {
    const url =
      "https://race.netkeiba.com/race/result.html?race_id=202609030811";
    const memo = { netkeibaUrl: url, date: "", track: "", raceNumber: "" };
    assert.equal(canSyncMemo(memo), true);
    assert.equal(
      buildScrapeUrlForMemo(memo),
      `/api/scrape?url=${encodeURIComponent(url)}`,
    );
  });

  it("netkeibaUrlがない過去データでも開催情報が揃っていれば検索クエリを組み立てる", () => {
    const slashMemo = { date: "2025/5/4", track: "京都", raceNumber: "11" };
    assert.equal(canSyncMemo(slashMemo), true);
    assert.equal(
      buildScrapeUrlForMemo(slashMemo),
      "/api/scrape?date=2025-05-04&track=%E4%BA%AC%E9%83%BD&raceNumber=11",
    );

    const jpMemo = { date: "2025年5月4日", track: "東京", raceNumber: "12" };
    assert.equal(
      buildScrapeUrlForMemo(jpMemo),
      "/api/scrape?date=2025-05-04&track=%E6%9D%B1%E4%BA%AC&raceNumber=12",
    );
  });

  it("URLも開催情報も不足している場合は同期不可", () => {
    const incomplete = { netkeibaUrl: "", date: "2025-05-04", track: "京都" };
    assert.equal(canSyncMemo(incomplete), false);
    assert.equal(buildScrapeUrlForMemo(incomplete), null);
  });
});

describe("mergeSyncedMemoData", () => {
  it("歯抜けデータ＋払戻金ありで馬券・印・メモを保持しつつ不足項目を補完して的中再計算する", () => {
    const memo = baseMemo({
      netkeibaUrl: undefined,
      fetchedHorses: makeHorses(3),
      resultList: [sampleResults[0]],
    });
    const synced = mergeSyncedMemoData(memo, {
      url: "https://race.netkeiba.com/race/result.html?race_id=202609030811",
      horses: makeHorses(18, true),
      results: sampleResults,
      payouts: samplePayouts,
    });

    assert.equal(synced.shouldSave, true);
    assert.deepEqual(synced.updatedFields, {
      payouts: true,
      netkeibaUrl: true,
      fetchedHorses: true,
      resultList: true,
    });
    assert.equal(synced.memoPayload.result, "hit");
    assert.equal(
      synced.memoPayload.netkeibaUrl,
      "https://race.netkeiba.com/race/result.html?race_id=202609030811",
    );
    assert.equal(synced.memoPayload.fetchedHorses?.length, 18);
    assert.deepEqual(synced.memoPayload.resultList, sampleResults);
    assert.deepEqual(synced.memoPayload.prediction, memo.prediction);
    assert.equal(synced.memoPayload.memoText, memo.memoText);
    assert.deepEqual(synced.memoPayload.tickets, [
      {
        type: "単勝",
        selection: "15",
        investment: 1000,
        payout: 2300,
        isHit: true,
      },
      {
        type: "3連複",
        selection: "4-6-15",
        investment: 500,
        payout: 18500,
        isHit: true,
      },
    ]);
    assert.match(synced.toastMessage, /不足データを同期・補完/);
  });

  it("払戻金が未確定でもURL・出走馬・着順のいずれかが補完できれば保存対象にする", () => {
    const memo = baseMemo({
      netkeibaUrl: undefined,
      fetchedHorses: [],
      resultList: [],
      result: "pending",
    });
    const synced = mergeSyncedMemoData(memo, {
      url: "https://race.netkeiba.com/race/shutuba.html?race_id=202609030811",
      horses: makeHorses(16),
      results: [],
    });

    assert.equal(synced.shouldSave, true);
    assert.deepEqual(synced.updatedFields, {
      payouts: false,
      netkeibaUrl: true,
      fetchedHorses: true,
      resultList: false,
    });
    assert.equal(synced.memoPayload.result, "pending");
    assert.deepEqual(synced.memoPayload.tickets, memo.tickets);
    assert.deepEqual(synced.memoPayload.prediction, memo.prediction);
    assert.equal(synced.memoPayload.memoText, memo.memoText);
    assert.equal(synced.memoPayload.fetchedHorses?.length, 16);
    assert.match(synced.toastMessage, /URL・全出走馬/);
  });

  it("払戻金未確定かつ新規補完項目もない場合は保存しない", () => {
    const existingUrl =
      "https://race.netkeiba.com/race/result.html?race_id=202609030811";
    const memo = baseMemo({
      netkeibaUrl: existingUrl,
      fetchedHorses: makeHorses(16),
      resultList: sampleResults,
    });
    const synced = mergeSyncedMemoData(memo, {
      url: "https://race.netkeiba.com/race/shutuba.html?race_id=202609030811",
      horses: makeHorses(16),
      results: sampleResults,
    });

    assert.equal(synced.shouldSave, false);
    assert.equal(synced.memoPayload.netkeibaUrl, existingUrl);
    assert.deepEqual(synced.updatedFields, {
      payouts: false,
      netkeibaUrl: false,
      fetchedHorses: false,
      resultList: false,
    });
  });

  it("既存のnetkeibaUrlがある場合は上書きせず保持する", () => {
    const existingUrl =
      "https://race.netkeiba.com/race/shutuba.html?race_id=202609030811";
    const memo = baseMemo({
      netkeibaUrl: existingUrl,
      fetchedHorses: makeHorses(16),
      resultList: sampleResults,
    });
    const synced = mergeSyncedMemoData(memo, {
      url: "https://race.netkeiba.com/race/result.html?race_id=202609030811",
      horses: makeHorses(16),
      results: sampleResults,
      payouts: samplePayouts,
    });

    assert.equal(synced.shouldSave, true);
    assert.equal(synced.updatedFields.netkeibaUrl, false);
    assert.equal(synced.memoPayload.netkeibaUrl, existingUrl);
    assert.equal(synced.memoPayload.fetchedHorses?.length, 16);
  });
});

describe("normalizeDate", () => {
  it("空文字・スラッシュ・日本語表記・既存ISO形式・不定形文字列を正しく処理する", () => {
    assert.equal(normalizeDate(""), "");
    assert.equal(normalizeDate("2025/5/4"), "2025-05-04");
    assert.equal(normalizeDate("2025年5月4日"), "2025-05-04");
    assert.equal(normalizeDate("2025-05-04"), "2025-05-04");
    assert.equal(normalizeDate("unknown"), "unknown");
  });
});
