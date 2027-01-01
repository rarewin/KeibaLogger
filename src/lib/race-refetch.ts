import { calculateTicketsPayout } from "./tickets";
import { buildNetkeibaUrl, extractRaceIdFromInput } from "./tracks";

export interface RefetchHorse {
  waku: number;
  gate?: number;
  umaban: number;
  horseName: string;
  jockey?: string;
}

export interface RefetchRaceResult {
  rank: number;
  horseNumber: string;
  horseName: string;
  jockey?: string;
}

export interface RefetchTicket {
  id?: string;
  type: string;
  selection: string;
  investment: number;
  payout: number;
  isHit: boolean;
}

export interface PredictionMarks {
  honmei: string;
  taiko: string;
  anago: string;
  renge: string;
  hoshi: string;
  check: string;
}

export type ScrapedPayoutMap = Record<
  string,
  { selection: string; amount: number }[]
>;

export interface ScrapedRacePayload {
  date?: string;
  track?: string;
  raceNumber?: string;
  raceName?: string;
  isOverseas?: boolean;
  horses?: RefetchHorse[];
  payouts?: ScrapedPayoutMap;
  results?: RefetchRaceResult[];
  url?: string;
}

export interface FormRaceState {
  isEditing: boolean;
  date: string;
  track: string;
  raceNumber: string;
  raceName: string;
  isOverseas: boolean;
  netkeibaUrl: string;
  prediction: PredictionMarks;
  tickets: RefetchTicket[];
  fetchedHorses: RefetchHorse[];
  scrapedResults: RefetchRaceResult[];
  scrapedPayouts: ScrapedPayoutMap;
}

export interface MergedFormRaceResult {
  date: string;
  track: string;
  raceNumber: string;
  raceName: string;
  isOverseas: boolean;
  netkeibaUrl: string;
  prediction: PredictionMarks;
  tickets: RefetchTicket[];
  fetchedHorses: RefetchHorse[];
  scrapedResults: RefetchRaceResult[];
  scrapedPayouts: ScrapedPayoutMap;
  payoutsRecalculated: boolean;
  toastMessage: string;
}

export interface SyncableMemo {
  date: string;
  track: string;
  raceNumber: string;
  raceName: string;
  prediction: PredictionMarks;
  memoText: string;
  result: "hit" | "miss" | "pending";
  resultList?: RefetchRaceResult[];
  netkeibaUrl?: string;
  fetchedHorses?: RefetchHorse[];
  tickets: RefetchTicket[];
}

export interface MergedSyncedMemoResult<T extends SyncableMemo> {
  memoPayload: T;
  shouldSave: boolean;
  toastMessage: string;
  updatedFields: {
    payouts: boolean;
    netkeibaUrl: boolean;
    fetchedHorses: boolean;
    resultList: boolean;
  };
}

const EMPTY_PREDICTION: PredictionMarks = {
  honmei: "",
  taiko: "",
  anago: "",
  renge: "",
  hoshi: "",
  check: "",
};

export function normalizeDate(dateStr: string): string {
  if (!dateStr) return "";
  const clean = dateStr
    .trim()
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
}

export function resolveNetkeibaUrl(
  scrapedUrl?: string,
  fallbackUrl?: string,
  existingUrl?: string,
): string {
  const candidate =
    scrapedUrl?.trim() || fallbackUrl?.trim() || existingUrl?.trim() || "";
  if (!candidate) return "";
  if (!candidate.startsWith("http")) {
    const extractedId = extractRaceIdFromInput(candidate);
    if (extractedId) {
      return buildNetkeibaUrl(extractedId, "result");
    }
  }
  return candidate;
}

export function mergeComplementedHorses(
  currentHorses: readonly RefetchHorse[] | undefined,
  incomingHorses: readonly RefetchHorse[] | undefined,
  options?: { forceWhenUnsaved?: boolean },
): { horses: RefetchHorse[]; updated: boolean } {
  const current = [...(currentHorses || [])];
  const incoming = [...(incomingHorses || [])].sort(
    (a, b) => a.umaban - b.umaban,
  );

  const shouldUpdate =
    incoming.length > 0 &&
    (current.length === 0 ||
      incoming.length > current.length ||
      (Boolean(options?.forceWhenUnsaved) &&
        incoming.length >= current.length));

  if (shouldUpdate) {
    return { horses: incoming, updated: true };
  }

  if (incoming.length > 0 && incoming.length === current.length) {
    const currentByUmaban = new Map(current.map((h) => [h.umaban, h]));
    const hasMissingFieldUpdate = incoming.some((inc) => {
      const cur = currentByUmaban.get(inc.umaban);
      if (!cur) return false;
      const jockeyFilled = !cur.jockey?.trim() && Boolean(inc.jockey?.trim());
      const gateFilled = cur.gate === undefined && inc.gate !== undefined;
      return jockeyFilled || gateFilled;
    });

    if (hasMissingFieldUpdate) {
      const incomingByUmaban = new Map(incoming.map((h) => [h.umaban, h]));
      const merged = [...current]
        .sort((a, b) => a.umaban - b.umaban)
        .map((cur) => {
          const inc = incomingByUmaban.get(cur.umaban);
          if (!inc) return cur;
          return {
            ...cur,
            jockey: inc.jockey?.trim() ? inc.jockey : cur.jockey,
            gate: inc.gate ?? cur.gate,
          };
        });
      return { horses: merged, updated: true };
    }
  }

  return { horses: current, updated: false };
}

export function mergeFetchedRaceDataForForm(
  state: FormRaceState,
  data: ScrapedRacePayload,
  fallbackUrl: string | undefined,
  defaultTicket: RefetchTicket,
): MergedFormRaceResult {
  const date = data.date || state.date;
  const track = data.track || state.track;
  const raceNumber = data.raceNumber || state.raceNumber;
  const raceName = data.raceName || state.raceName;

  const sortedIncomingHorses = [...(data.horses || [])].sort(
    (a, b) => a.umaban - b.umaban,
  );
  const hasPayouts = Boolean(
    data.payouts && Object.keys(data.payouts).length > 0,
  );
  const hasResults = Boolean(data.results && data.results.length > 0);
  const rawRaceLabel = `${data.track || ""} ${data.raceNumber ? `${data.raceNumber}R ` : ""}${data.raceName || ""}`;
  const raceLabel = rawRaceLabel.trim();

  if (!state.isEditing) {
    const toastMessage = hasResults
      ? `「${rawRaceLabel}」の情報、結果、払戻金を自動取得しました！`
      : `「${rawRaceLabel}」の出走馬情報を取得しました！`;

    return {
      date,
      track,
      raceNumber,
      raceName,
      isOverseas: Boolean(data.isOverseas),
      netkeibaUrl: resolveNetkeibaUrl(data.url, fallbackUrl),
      prediction: { ...EMPTY_PREDICTION },
      tickets: [defaultTicket],
      fetchedHorses: sortedIncomingHorses,
      scrapedPayouts: hasPayouts ? (data.payouts as ScrapedPayoutMap) : {},
      scrapedResults: hasResults ? (data.results as RefetchRaceResult[]) : [],
      payoutsRecalculated: false,
      toastMessage,
    };
  }

  const hasValidTickets = state.tickets.some((t) => t.selection.trim() !== "");
  const payoutsRecalculated = hasPayouts && hasValidTickets;
  const tickets = payoutsRecalculated
    ? calculateTicketsPayout(state.tickets, data.payouts as ScrapedPayoutMap)
    : state.tickets;

  const toastMessage = payoutsRecalculated
    ? `「${raceLabel}」の馬券・予想印を保持してレース情報を再取得し、払戻金を再計算しました`
    : `「${raceLabel}」の馬券・予想印を保持してレース情報を再取得しました`;

  return {
    date,
    track,
    raceNumber,
    raceName,
    isOverseas:
      typeof data.isOverseas === "boolean" ? data.isOverseas : state.isOverseas,
    netkeibaUrl: resolveNetkeibaUrl(data.url, fallbackUrl, state.netkeibaUrl),
    prediction: { ...state.prediction },
    tickets,
    fetchedHorses:
      sortedIncomingHorses.length > 0
        ? sortedIncomingHorses
        : state.fetchedHorses,
    scrapedPayouts: hasPayouts
      ? (data.payouts as ScrapedPayoutMap)
      : state.scrapedPayouts,
    scrapedResults: hasResults
      ? (data.results as RefetchRaceResult[])
      : state.scrapedResults,
    payoutsRecalculated,
    toastMessage,
  };
}

export function buildScrapeUrlForMemo(memo: {
  netkeibaUrl?: string;
  date?: string;
  track?: string;
  raceNumber?: string;
}): string | null {
  const trimmedUrl = memo.netkeibaUrl?.trim();
  if (trimmedUrl) {
    return `/api/scrape?url=${encodeURIComponent(trimmedUrl)}`;
  }

  const date = memo.date?.trim();
  const track = memo.track?.trim();
  const raceNumber = memo.raceNumber?.trim();
  if (date && track && raceNumber) {
    const query = new URLSearchParams({
      date: normalizeDate(date),
      track,
      raceNumber,
    });
    return `/api/scrape?${query.toString()}`;
  }

  return null;
}

export function canSyncMemo(memo: {
  netkeibaUrl?: string;
  date?: string;
  track?: string;
  raceNumber?: string;
}): boolean {
  return buildScrapeUrlForMemo(memo) !== null;
}

export function mergeSyncedMemoData<T extends SyncableMemo>(
  memo: T,
  data: ScrapedRacePayload,
): MergedSyncedMemoResult<T> {
  const hasPayouts = Boolean(
    data.payouts && Object.keys(data.payouts).length > 0,
  );

  let nextTickets: RefetchTicket[];
  let nextResult: "hit" | "miss" | "pending";
  if (hasPayouts) {
    const recomputed = calculateTicketsPayout(
      memo.tickets,
      data.payouts as ScrapedPayoutMap,
    );
    nextTickets = recomputed.map((t) => ({
      type: t.type,
      selection: t.selection,
      investment: t.investment,
      payout: t.payout,
      isHit: t.payout > 0 || t.isHit === true,
    }));
    const totalInvest = nextTickets.reduce((sum, t) => sum + t.investment, 0);
    const totalPay = nextTickets.reduce((sum, t) => sum + t.payout, 0);
    nextResult = totalInvest > 0 ? (totalPay > 0 ? "hit" : "miss") : "pending";
  } else {
    nextTickets = memo.tickets;
    nextResult = memo.result;
  }

  const hadUrl = Boolean(memo.netkeibaUrl?.trim());
  const resolvedIncomingUrl = resolveNetkeibaUrl(data.url);
  const urlComplemented = !hadUrl && Boolean(resolvedIncomingUrl);
  const nextNetkeibaUrl = hadUrl
    ? memo.netkeibaUrl
    : resolvedIncomingUrl || undefined;

  const mergedHorses = mergeComplementedHorses(memo.fetchedHorses, data.horses);
  const horsesComplemented = mergedHorses.updated;
  const nextFetchedHorses =
    mergedHorses.horses.length > 0 ? mergedHorses.horses : undefined;

  const incomingResults =
    data.results && data.results.length > 0 ? data.results : [];
  const existingResults = memo.resultList || [];
  const resultsUpdated =
    incomingResults.length > 0 &&
    JSON.stringify(incomingResults) !== JSON.stringify(existingResults);
  const nextResultList =
    incomingResults.length > 0 ? incomingResults : memo.resultList;

  const memoPayload: T = {
    ...memo,
    result: nextResult,
    resultList: nextResultList,
    netkeibaUrl: nextNetkeibaUrl,
    fetchedHorses: nextFetchedHorses,
    tickets: nextTickets,
  };

  let shouldSave = false;
  let toastMessage = "";

  if (hasPayouts) {
    shouldSave = true;
    toastMessage =
      urlComplemented || horsesComplemented
        ? "最新の払戻金・的中状況と不足データを同期・補完しました！"
        : "最新の払戻金と的中状況を同期・更新しました！";
  } else if (urlComplemented || horsesComplemented || resultsUpdated) {
    shouldSave = true;
    const items: string[] = [];
    if (urlComplemented) items.push("URL");
    if (horsesComplemented) items.push("全出走馬");
    if (resultsUpdated) items.push("着順結果");
    toastMessage = `払戻金は未確定ですが、レース情報（${items.join("・")}）を補完しました`;
  } else {
    shouldSave = false;
    toastMessage = "払戻金データがまだ確定していないか、取得できませんでした";
  }

  return {
    memoPayload,
    shouldSave,
    toastMessage,
    updatedFields: {
      payouts: hasPayouts,
      netkeibaUrl: urlComplemented,
      fetchedHorses: horsesComplemented,
      resultList: resultsUpdated,
    },
  };
}
