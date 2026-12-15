import dns from "node:dns";
import http from "node:http";
import https from "node:https";
import { type NextRequest, NextResponse } from "next/server";
import {
  decodeHtmlBuffer,
  extractHorsesWithDetails,
  extractPayouts,
  extractRaceMetaFromTitle,
  extractResults,
  extractTitle,
  findRaceIdInDbListHtml,
  findRaceIdInRaceListSubHtml,
  type HorseDetail,
  type PayoutItem,
  type RaceResultItem,
  shiftDateString,
} from "@/lib/netkeiba-parser";
import {
  ALL_TRACKS,
  buildNetkeibaUrl,
  extractRaceIdFromInput,
  getTrackSearchAliases,
  isNarTarget,
  isNarTrackCode,
  isOverseasRace,
  isOverseasTrackName,
  JRA_TRACKS,
  normalizeTrackName,
  resolveTrackCode,
} from "@/lib/tracks";

// Fast DNS resolver that avoids stalling if the primary OS nameserver is unresponsive
const fastResolver = new dns.promises.Resolver({ timeout: 1500, tries: 1 });
try {
  const currentServers = dns.getServers();
  const preferredServers = ["1.1.1.1", "8.8.8.8"];
  const merged = [
    ...preferredServers,
    ...currentServers.filter((s) => !preferredServers.includes(s)),
  ];
  fastResolver.setServers(merged);
} catch {
  // Ignore resolver initialization errors and fall back to OS lookup
}

function customDnsLookup(
  hostname: string,
  options:
    | dns.LookupOptions
    | ((
        err: NodeJS.ErrnoException | null,
        address: string | dns.LookupAddress[],
        family?: number,
      ) => void),
  callback?: (
    err: NodeJS.ErrnoException | null,
    address: string | dns.LookupAddress[],
    family?: number,
  ) => void,
) {
  const cb = typeof options === "function" ? options : callback;
  if (!cb) return;
  const opts: dns.LookupOptions =
    typeof options === "function" ? {} : options || {};

  fastResolver
    .resolve4(hostname)
    .then((addresses) => {
      if (!addresses || addresses.length === 0) {
        dns.lookup(
          hostname,
          opts,
          cb as (
            err: NodeJS.ErrnoException | null,
            address: string | dns.LookupAddress[],
            family: number,
          ) => void,
        );
        return;
      }
      if (opts.all) {
        cb(
          null,
          addresses.map((address) => ({ address, family: 4 })),
        );
      } else {
        cb(null, addresses[0], 4);
      }
    })
    .catch(() => {
      dns.lookup(
        hostname,
        opts,
        cb as (
          err: NodeJS.ErrnoException | null,
          address: string | dns.LookupAddress[],
          family: number,
        ) => void,
      );
    });
}

async function fetchHttpBuffer(
  urlStr: string,
  timeoutMs = 8000,
  redirectCount = 0,
): Promise<{
  ok: boolean;
  status: number;
  headers: http.IncomingHttpHeaders;
  buffer: Buffer;
}> {
  if (redirectCount > 5) {
    throw new Error("Too many redirects");
  }

  return new Promise((resolve, reject) => {
    const parsedUrl = new URL(urlStr);
    const client = parsedUrl.protocol === "https:" ? https : http;

    const req = client.get(
      parsedUrl,
      {
        lookup: customDnsLookup as unknown as typeof dns.lookup,
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
          Accept:
            "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
          "Accept-Language": "ja,en-US;q=0.9,en;q=0.8",
        },
        timeout: timeoutMs,
      },
      (res) => {
        const statusCode = res.statusCode || 0;
        if (statusCode >= 300 && statusCode < 400 && res.headers.location) {
          const nextUrl = new URL(res.headers.location, urlStr).toString();
          res.resume();
          fetchHttpBuffer(nextUrl, timeoutMs, redirectCount + 1).then(
            resolve,
            reject,
          );
          return;
        }

        const chunks: Buffer[] = [];
        res.on("data", (chunk: Buffer) => chunks.push(chunk));
        res.on("end", () => {
          resolve({
            ok: statusCode >= 200 && statusCode < 300,
            status: statusCode,
            headers: res.headers,
            buffer: Buffer.concat(chunks),
          });
        });
      },
    );

    req.on("timeout", () => {
      req.destroy(
        new Error(`Request timed out after ${timeoutMs}ms: ${urlStr}`),
      );
    });
    req.on("error", reject);
  });
}

interface ResolvedRace {
  raceId: string;
  isNar: boolean;
  url: string;
  track: string;
  raceNumber: string;
  date: string;
}

function formatYyyymmddToIso(yyyymmdd: string): string {
  if (yyyymmdd.length !== 8) return yyyymmdd;
  return `${yyyymmdd.substring(0, 4)}-${yyyymmdd.substring(4, 6)}-${yyyymmdd.substring(6, 8)}`;
}

function buildResolvedRace(
  raceId: string,
  fallbackTrack: string,
  raceNum: number,
  yyyymmdd: string,
): ResolvedRace {
  const isNar = isNarTarget("", raceId);
  const foundTrackCode = raceId.substring(4, 6);
  return {
    raceId,
    isNar,
    url: buildNetkeibaUrl(raceId, "result"),
    track: ALL_TRACKS[foundTrackCode] || fallbackTrack,
    raceNumber: String(raceNum),
    date: formatYyyymmddToIso(yyyymmdd),
  };
}

// Helper: Resolve race ID from date (YYYY-MM-DD), track name, and race number
async function resolveRaceId(
  dateStr: string,
  trackName: string,
  raceNumberStr: string,
): Promise<ResolvedRace | null> {
  const yyyymmdd = dateStr.replace(/[-/]/g, "").trim();
  if (yyyymmdd.length !== 8) return null;
  const year = yyyymmdd.substring(0, 4);
  const mmdd = yyyymmdd.substring(4, 8);
  const raceNum = parseInt(raceNumberStr, 10);
  if (Number.isNaN(raceNum) || raceNum < 1 || raceNum > 20) return null;
  const raceNumPadded = String(raceNum).padStart(2, "0");

  const normalizedTrack = normalizeTrackName(trackName);
  const trackCode = resolveTrackCode(normalizedTrack);
  const trackAliases = getTrackSearchAliases(normalizedTrack);
  const isKnownJra = Boolean(trackCode && JRA_TRACKS[trackCode]);
  const isKnownNar = Boolean(trackCode && isNarTrackCode(trackCode));
  const isKnownOverseas =
    !isKnownJra && !isKnownNar && isOverseasTrackName(normalizedTrack);

  // 1. If it's a known NAR track, construct predictable NAR race ID
  if (isKnownNar && trackCode) {
    const narId = `${year}${trackCode}${mmdd}${raceNumPadded}`;
    return buildResolvedRace(narId, normalizedTrack, raceNum, yyyymmdd);
  }

  // 2. Query race.netkeiba.com/top/race_list_sub.html?kaisai_date=YYYYMMDD (skip for known overseas tracks)
  if (!isKnownOverseas) {
    try {
      const subUrl = `https://race.netkeiba.com/top/race_list_sub.html?kaisai_date=${yyyymmdd}`;
      const res = await fetchHttpBuffer(subUrl, 8000);
      if (res.ok) {
        const html = decodeHtmlBuffer(res.buffer, res.headers["content-type"]);
        const foundId = findRaceIdInRaceListSubHtml(html, {
          year,
          trackCode,
          trackAliases,
          raceNum,
        });
        if (foundId) {
          return buildResolvedRace(foundId, normalizedTrack, raceNum, yyyymmdd);
        }
      }
    } catch {
      // continue to db.netkeiba
    }
  }

  // 3. Query db.netkeiba.com/race/list/YYYYMMDD/ (JRA/NAR/Overseas archive)
  // Overseas races can differ by +/- 1 day between local race date and JRA betting date
  const candidateDates =
    isKnownOverseas || !trackCode
      ? [yyyymmdd, shiftDateString(yyyymmdd, -1), shiftDateString(yyyymmdd, 1)]
      : [yyyymmdd];

  for (const targetDate of candidateDates) {
    try {
      const dbUrl = `https://db.netkeiba.com/race/list/${targetDate}/`;
      const res = await fetchHttpBuffer(dbUrl, 8000);
      if (!res.ok) continue;

      const html = decodeHtmlBuffer(res.buffer, res.headers["content-type"]);
      const foundId = findRaceIdInDbListHtml(html, {
        year: targetDate.substring(0, 4),
        trackCode,
        trackAliases,
        raceNum,
      });
      if (foundId) {
        return buildResolvedRace(foundId, normalizedTrack, raceNum, targetDate);
      }
    } catch {
      // continue to next date candidate
    }
  }

  return null;
}

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  let target = searchParams.get("url") || "";
  const paramDate = searchParams.get("date") || "";
  const paramTrack = searchParams.get("track") || "";
  const paramRaceNumber = searchParams.get("raceNumber") || "";

  let resolvedTrack = paramTrack;
  let resolvedRaceNumber = paramRaceNumber;
  let resolvedDate = paramDate;

  // If no direct URL/ID is given, attempt to resolve from date, track, and raceNumber
  if (!target && paramDate && paramTrack && paramRaceNumber) {
    const resolved = await resolveRaceId(
      paramDate,
      paramTrack,
      paramRaceNumber,
    );
    if (resolved) {
      target = resolved.url;
      resolvedTrack = resolved.track;
      resolvedRaceNumber = resolved.raceNumber;
      if (resolved.date) resolvedDate = resolved.date;
    } else {
      return NextResponse.json(
        {
          error: `「${paramDate} ${paramTrack} ${paramRaceNumber}R」のレース情報が見つかりませんでした。開催日や開催場をご確認ください。`,
        },
        { status: 404 },
      );
    }
  }

  if (!target) {
    return NextResponse.json(
      { error: "URLまたは日付・開催場・レース番号を指定してください" },
      { status: 400 },
    );
  }

  const raceId = extractRaceIdFromInput(target);
  const isNar = isNarTarget(target, raceId);
  const isOverseas = isOverseasRace(raceId, resolvedTrack);

  let scrapedData: {
    success: boolean;
    source: string;
    url: string;
    date: string;
    track: string;
    raceNumber: string;
    raceName: string;
    isOverseas: boolean;
    horses: HorseDetail[];
    payouts?: Record<string, PayoutItem[]>;
    results?: RaceResultItem[];
  } | null = null;

  try {
    let shutubaHtml = "";
    let resultHtml = "";

    // When raceId is known, fetch both entries and results in parallel:
    // shutuba.html provides the complete, authoritative runner list (avoiding partial lists during race flash updates)
    // result.html provides payouts and official finishing order (if already run)
    if (raceId) {
      const shutubaUrl = buildNetkeibaUrl(raceId, "shutuba");
      const resultUrl = buildNetkeibaUrl(raceId, "result");

      const [shutubaRes, resultRes] = await Promise.allSettled([
        fetchHttpBuffer(shutubaUrl, 8000),
        fetchHttpBuffer(resultUrl, 8000),
      ]);

      if (shutubaRes.status === "fulfilled" && shutubaRes.value.ok) {
        shutubaHtml = decodeHtmlBuffer(
          shutubaRes.value.buffer,
          shutubaRes.value.headers["content-type"],
        );
      }
      if (resultRes.status === "fulfilled" && resultRes.value.ok) {
        resultHtml = decodeHtmlBuffer(
          resultRes.value.buffer,
          resultRes.value.headers["content-type"],
        );
      }
    } else {
      const res = await fetchHttpBuffer(target, 8000);
      if (res.ok) {
        const html = decodeHtmlBuffer(res.buffer, res.headers["content-type"]);
        if (target.includes("shutuba")) {
          shutubaHtml = html;
        } else {
          resultHtml = html;
        }
      }
    }

    // Extract horses: Prioritize shutuba.html (complete entry list), fallback to resultHtml
    const horsesFromShutuba = shutubaHtml
      ? extractHorsesWithDetails(shutubaHtml, { isOverseas })
      : [];
    const horsesFromResult = resultHtml
      ? extractHorsesWithDetails(resultHtml, { isOverseas })
      : [];

    const resultHorseMap = new Map(horsesFromResult.map((h) => [h.umaban, h]));
    const horses =
      horsesFromShutuba.length >= horsesFromResult.length
        ? horsesFromShutuba.map((h) => {
            const fromRes = resultHorseMap.get(h.umaban);
            if (!fromRes) return h;
            return {
              ...h,
              gate: h.gate ?? fromRes.gate,
              jockey: h.jockey || fromRes.jockey,
            };
          })
        : horsesFromResult;

    const payouts = resultHtml ? extractPayouts(resultHtml) : {};
    const resultsList = resultHtml ? extractResults(resultHtml) : [];

    const titleHtml = shutubaHtml || resultHtml;
    const title = extractTitle(titleHtml);
    const hasResultsOrPayouts =
      Object.keys(payouts).length > 0 || resultsList.length > 0;

    if (
      title &&
      (title.includes("出馬表") ||
        title.includes("結果") ||
        title.includes("レース") ||
        title.includes("netkeiba"))
    ) {
      const raceName = title
        .split("|")[0]
        .replace("出馬表", "")
        .replace("結果・払戻", "")
        .replace("結果", "")
        .replace("払戻", "")
        .trim();
      let track = resolvedTrack || (isNar ? "大井" : "東京");
      let raceNumber = resolvedRaceNumber || "11";
      let dateVal = resolvedDate || new Date().toISOString().split("T")[0];
      const meta = extractRaceMetaFromTitle(title);

      if (meta) {
        track = meta.track;
        raceNumber = meta.raceNumber;
        dateVal = meta.date;
      } else if (raceId) {
        const trackCode = raceId.substring(4, 6);
        track =
          resolvedTrack || ALL_TRACKS[trackCode] || (isNar ? "大井" : "東京");
        raceNumber =
          resolvedRaceNumber ||
          parseInt(raceId.substring(10, 12), 10).toString();
        const yyyy = raceId.substring(0, 4);
        if (resolvedDate) {
          dateVal = resolvedDate;
        } else if (isNar) {
          const mm = raceId.substring(6, 8);
          const dd = raceId.substring(8, 10);
          dateVal = `${yyyy}-${mm}-${dd}`;
        } else {
          const today = new Date();
          const mm = String(today.getMonth() + 1).padStart(2, "0");
          const dd = String(today.getDate()).padStart(2, "0");
          dateVal = `${yyyy}-${mm}-${dd}`;
        }
      }

      const detectedOverseas =
        isOverseas ||
        title.includes("海外競馬") ||
        horses.some((h) => h.gate !== undefined);

      if (horses.length > 0) {
        scrapedData = {
          success: true,
          source: hasResultsOrPayouts
            ? isNar
              ? "scraped-nar-result"
              : "scraped-netkeiba-result"
            : isNar
              ? "scraped-nar-entries"
              : "scraped-netkeiba-entries",
          url: raceId
            ? buildNetkeibaUrl(
                raceId,
                hasResultsOrPayouts ? "result" : "shutuba",
              )
            : target,
          date: dateVal,
          track,
          raceNumber,
          raceName,
          isOverseas: detectedOverseas,
          horses,
          payouts: Object.keys(payouts).length > 0 ? payouts : undefined,
          results: resultsList.length > 0 ? resultsList : undefined,
        };
      }
    }
  } catch (e) {
    console.warn("Real-time scraping failed:", e);
  }

  if (scrapedData) {
    return NextResponse.json(scrapedData);
  }

  return NextResponse.json(
    {
      error:
        "レース情報の取得に失敗しました。開催日・開催場・レース番号またはURLをご確認ください。",
    },
    { status: 404 },
  );
}
