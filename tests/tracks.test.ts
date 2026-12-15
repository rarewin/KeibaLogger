import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildNetkeibaUrl,
  extractRaceIdFromInput,
  getTrackSearchAliases,
  isNarTarget,
  isNarTrackCode,
  isOverseasRace,
  isOverseasRaceId,
  isOverseasTrackName,
  normalizeTrackName,
  resolveTrackCode,
} from "../src/lib/tracks";

describe("tracks - 海外・国内 race_id と開催場判定", () => {
  describe("extractRaceIdFromInput", () => {
    it("JRA/NAR の12桁数字IDをURLおよびID単体から抽出できる", () => {
      assert.equal(
        extractRaceIdFromInput(
          "https://race.netkeiba.com/race/result.html?race_id=202505021211&rf=race_submenu",
        ),
        "202505021211",
      );
      assert.equal(
        extractRaceIdFromInput("https://db.netkeiba.com/race/202544122909/"),
        "202544122909",
      );
      assert.equal(extractRaceIdFromInput("202505021211"), "202505021211");
    });

    it("海外レースの英数字12文字ID（大文字・小文字混在含む）を抽出できる", () => {
      const ids = [
        "2026H1020108",
        "2025H1020108",
        "2025C8020104",
        "2025C8020105",
        "2025J0010102",
        "2025P0022203",
        "2025FP010103",
        "2025C4010101",
        "2025A4a02210",
        "2025G4a00407",
        "2025A0a00806",
      ];
      for (const id of ids) {
        assert.equal(extractRaceIdFromInput(id), id);
        assert.equal(
          extractRaceIdFromInput(
            `https://race.netkeiba.com/race/shutuba.html?race_id=${id}`,
          ),
          id,
        );
        assert.equal(
          extractRaceIdFromInput(`https://db.netkeiba.com/race/${id}/`),
          id,
        );
      }
    });

    it("不正な文字列は null を返す", () => {
      assert.equal(extractRaceIdFromInput(""), null);
      assert.equal(extractRaceIdFromInput("2025"), null);
      assert.equal(extractRaceIdFromInput("https://example.com/"), null);
    });
  });

  describe("isNarTarget / isNarTrackCode / buildNetkeibaUrl", () => {
    it("英字を含む海外場コードを NAR と誤判定しない", () => {
      const overseasIds = [
        "2026H1020108",
        "2025C8020105",
        "2025J0010102",
        "2025P0022203",
        "2025FP010103",
        "2025C4010101",
        "2025A4a02210",
        "2025G4a00407",
        "2025A0a00806",
      ];
      for (const id of overseasIds) {
        assert.equal(isNarTrackCode(id.substring(4, 6)), false);
        assert.equal(isNarTarget("", id), false);
        assert.equal(isOverseasRaceId(id), true);
        assert.equal(
          buildNetkeibaUrl(id, "result"),
          `https://race.netkeiba.com/race/result.html?race_id=${id}`,
        );
      }
    });

    it("JRA と NAR の判定が従来通り維持される", () => {
      assert.equal(isNarTarget("", "202505021211"), false);
      assert.equal(isOverseasRaceId("202505021211"), false);
      assert.equal(
        buildNetkeibaUrl("202505021211", "shutuba"),
        "https://race.netkeiba.com/race/shutuba.html?race_id=202505021211",
      );

      assert.equal(isNarTarget("", "202544122909"), true);
      assert.equal(isOverseasRaceId("202544122909"), false);
      assert.equal(
        buildNetkeibaUrl("202544122909", "result"),
        "https://nar.netkeiba.com/race/result.html?race_id=202544122909",
      );
    });
  });

  describe("開催場名正規化・コード解決・別名", () => {
    it("別名から場コードと検索用別名リストを取得できる", () => {
      assert.equal(resolveTrackCode("ロンシャン"), "C8");
      assert.equal(resolveTrackCode("パリロンシャン"), "C8");
      assert.ok(getTrackSearchAliases("ロンシャン").includes("パリロンシャン"));

      assert.equal(resolveTrackCode("サンタアニタ"), "F3");
      assert.ok(
        getTrackSearchAliases("サンタアニタ").includes("サンタアニタパーク"),
      );

      assert.equal(resolveTrackCode("シャティン"), "H1");
      assert.equal(resolveTrackCode("メイダン"), "J0");
      assert.equal(resolveTrackCode("キングアブドゥルアジーズ"), "P0");
      assert.equal(resolveTrackCode("デルマー"), "FP");
      assert.equal(resolveTrackCode("アスコット"), "A0");
      assert.equal(resolveTrackCode("フレミントン"), "G4");
    });

    it("国内帯広・ばんえい正規化と海外開催場判定が正しく動く", () => {
      assert.equal(normalizeTrackName("帯広(ば)"), "ばんえい帯広");
      assert.equal(normalizeTrackName("東京競馬場"), "東京");
      assert.ok(getTrackSearchAliases("ばんえい帯広").includes("帯広(ば)"));

      assert.equal(isOverseasTrackName("東京"), false);
      assert.equal(isOverseasTrackName("大井"), false);
      assert.equal(isOverseasTrackName("ばんえい帯広"), false);
      assert.equal(isOverseasTrackName("パリロンシャン"), true);
      assert.equal(isOverseasTrackName("ロンシャン"), true);
      assert.equal(isOverseasTrackName("フレミントン"), true);
      assert.equal(isOverseasRace(null, "シャティン"), true);
      assert.equal(isOverseasRace("2026H1020108", "東京"), true);
    });
  });
});
