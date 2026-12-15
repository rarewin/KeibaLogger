import assert from "node:assert/strict";
import { describe, it } from "node:test";
import iconv from "iconv-lite";
import {
  decodeHtmlBuffer,
  extractHorsesWithDetails,
  extractPayouts,
  extractRaceMetaFromTitle,
  extractResults,
  findRaceIdInDbListHtml,
  shiftDateString,
} from "../src/lib/netkeiba-parser";

describe("netkeiba-parser - 海外・国内 HTML パース", () => {
  describe("decodeHtmlBuffer", () => {
    it("Content-Type および meta charset により EUC-JP / UTF-8 を正しくデコードする", () => {
      const text = "パリロンシャン 凱旋門賞";
      const eucBuf = iconv.encode(
        `<html><head><meta charset="euc-jp"></head><body>${text}</body></html>`,
        "euc-jp",
      );
      assert.ok(decodeHtmlBuffer(eucBuf).includes(text));
      assert.ok(
        decodeHtmlBuffer(
          iconv.encode(text, "euc-jp"),
          "text/html; charset=EUC-JP",
        ).includes(text),
      );

      const utf8Buf = Buffer.from(
        `<html><head><meta charset="UTF-8"></head><body>${text}</body></html>`,
        "utf-8",
      );
      assert.ok(
        decodeHtmlBuffer(utf8Buf, "text/html; charset=UTF-8").includes(text),
      );
    });
  });

  describe("extractHorsesWithDetails", () => {
    it("海外 shutuba.html で全馬 Waku1 でもゲート番を正しく取得し waku=0 とする", () => {
      const html = `
        <table>
          <tr class="Header">
            <th class="Waku"><small><b>ゲ<span>｜</span>ト</b></small></th>
            <th class="Umaban">馬番</th>
            <th class="HorseInfo">馬名</th>
          </tr>
          <tr class="HorseList" id="tr_9">
            <td class="Waku1 Txt_C"><span>1</span></td>
            <td class="Umaban9 Txt_C">9</td>
            <td class="HorseInfo"><span class="HorseName"><a title="キジサナ">キジサナ</a></span></td>
            <td class="Jockey"><a href="#">C.スミヨン</a></td>
          </tr>
          <tr class="HorseList" id="tr_20">
            <td class="Waku1 Txt_C wakuban_off"><span>20</span></td>
            <td class="Umaban20 Txt_C">20</td>
            <td class="HorseInfo"><span class="HorseName"><span class="HorseNameSpan">Al Ghadeer</span></span></td>
            <td class="Jockey">C.デムーロ</td>
          </tr>
        </table>
      `;
      const horses = extractHorsesWithDetails(html, { isOverseas: true });
      assert.equal(horses.length, 2);
      assert.deepEqual(horses[0], {
        waku: 0,
        gate: 1,
        umaban: 9,
        horseName: "キジサナ",
        jockey: "C.スミヨン",
      });
      assert.deepEqual(horses[1], {
        waku: 0,
        gate: 20,
        umaban: 20,
        horseName: "Al Ghadeer",
        jockey: "C.デムーロ",
      });
    });

    it("海外 result.html フォールバックで Num Waku(ゲート番) と Num Txt_C(馬番) を混同せず HorseNameSpan も取得する", () => {
      const html = `
        <table>
          <tr class="FirstDisplay HorseList">
            <td class="Result_Num"><div class="Rank">1</div></td>
            <td class="Num Waku"><div>12</div></td>
            <td class="Num Txt_C"><div>11</div></td>
            <td class="Horse_Info"><span class="Horse_Name"><span class="HorseNameSpan">Al Ghadeer</span></span></td>
            <td class="Jockey"><a href="#">C.スミヨン</a></td>
          </tr>
          <tr class="HorseList">
            <td class="Result_Num"><div class="Rank">2</div></td>
            <td class="Num Waku"><div></div></td>
            <td class="Num Txt_C"><div>3</div></td>
            <td class="Horse_Info"><span class="Horse_Name"><a title="シンエンペラー">シンエンペラー</a></span></td>
            <td class="Jockey">坂井瑠星</td>
          </tr>
        </table>
      `;
      const horses = extractHorsesWithDetails(html);
      assert.equal(horses.length, 2);
      assert.equal("gate" in horses[0], false);
      assert.deepEqual(horses[0], {
        waku: 0,
        umaban: 3,
        horseName: "シンエンペラー",
        jockey: "坂井瑠星",
      });
      assert.deepEqual(horses[1], {
        waku: 0,
        gate: 12,
        umaban: 11,
        horseName: "Al Ghadeer",
        jockey: "C.スミヨン",
      });
    });

    it("既存 JRA / NAR の shutuba.html で枠番・馬番が従来通り取得できる", () => {
      const jraHtml = `
        <table>
          <tr class="HorseList" id="tr_13">
            <td class="Waku7 Txt_C"><span>7</span></td>
            <td class="Umaban13 Txt_C">13</td>
            <td class="HorseInfo"><span class="HorseName"><a title="クロワデュノール">クロワデュノール</a></span></td>
            <td class="Jockey"><a href="#">北村友一</a></td>
          </tr>
        </table>
      `;
      assert.deepEqual(extractHorsesWithDetails(jraHtml), [
        {
          waku: 7,
          umaban: 13,
          horseName: "クロワデュノール",
          jockey: "北村友一",
        },
      ]);
    });

    it("国内 shutuba.html で枠順未確定（waku=0）でも gate プロパティは付与されない", () => {
      const preDrawJraHtml = `
        <table>
          <tr class="HorseList" id="tr_1">
            <td class="Waku Txt_C"><span></span></td>
            <td class="Umaban1 Txt_C">1</td>
            <td class="HorseInfo"><span class="HorseName"><a title="テストホース">テストホース</a></span></td>
          </tr>
        </table>
      `;
      const horses = extractHorsesWithDetails(preDrawJraHtml);
      assert.equal(horses.length, 1);
      assert.equal(horses[0].waku, 0);
      assert.equal("gate" in horses[0], false);
    });
  });

  describe("extractResults", () => {
    it("海外 result.html でゲート番(Num Waku)ではなく馬番(Num Txt_C)を正しく取得する", () => {
      const html = `
        <table>
          <tr class="FirstDisplay HorseList">
            <td class="Result_Num"><div class="Rank">1</div></td>
            <td class="Num Waku"><div>12</div></td>
            <td class="Num Txt_C"><div>11</div></td>
            <td class="Horse_Info"><span class="Horse_Name"><a title="ロマンチックウォリアー">ロマンチックウォリアー</a></span></td>
            <td class="Jockey"><a href="#">Ｊ．マクドナルド</a></td>
          </tr>
          <tr class="HorseList">
            <td class="Result_Num"><div class="Rank">2</div></td>
            <td class="Num Waku"><div>3</div></td>
            <td class="Num Txt_C"><div>1</div></td>
            <td class="Horse_Info"><span class="Horse_Name"><span class="HorseNameSpan">Bellagio Opera</span></span></td>
            <td class="Jockey">横山和生</td>
          </tr>
        </table>
      `;
      const results = extractResults(html);
      assert.deepEqual(results, [
        {
          rank: 1,
          horseNumber: "11",
          horseName: "ロマンチックウォリアー",
          jockey: "Ｊ．マクドナルド",
        },
        {
          rank: 2,
          horseNumber: "1",
          horseName: "Bellagio Opera",
          jockey: "横山和生",
        },
      ]);
    });

    it("JRA(Num Waku7 + Num Txt_C) および NAR(Num Waku5 + Num Waku) で回帰しない", () => {
      const jraHtml = `
        <table>
          <tr class="FirstDisplay HorseList">
            <td class="Result_Num"><div class="Rank">1</div></td>
            <td class="Num Waku7"><div>7</div></td>
            <td class="Num Txt_C"><div>13</div></td>
            <td class="Horse_Info"><span class="Horse_Name"><a title="クロワデュノール">クロワデュノール</a></span></td>
          </tr>
        </table>
      `;
      assert.deepEqual(extractResults(jraHtml), [
        {
          rank: 1,
          horseNumber: "13",
          horseName: "クロワデュノール",
          jockey: undefined,
        },
      ]);

      const narHtml = `
        <table>
          <tr>
            <td class="Result_Num"><div class="Rank">1</div></td>
            <td class="Num Waku5"><div>5</div></td>
            <td class="Num Waku"><div>10</div></td>
            <td class="Horse_Info"><span class="Horse_Name"><a title="ディクテオン">ディクテオン</a></span></td>
            <td class="Horse_Info Txt_C">セ7</td>
          </tr>
        </table>
      `;
      assert.deepEqual(extractResults(narHtml), [
        {
          rank: 1,
          horseNumber: "10",
          horseName: "ディクテオン",
          jockey: undefined,
        },
      ]);
    });
  });

  describe("extractPayouts", () => {
    it("JRA 海外発売7券種（枠連なし）の払戻テーブルをパースできる", () => {
      const html = `
        <table class="Payout_Detail_Table">
          <tr class="Tansho">
            <th>単勝</th>
            <td class="Result"><div><span>11</span></div><div><span></span></div><div><span></span></div></td>
            <td class="Payout"><span>4,730円</span></td>
          </tr>
          <tr class="Fukusho">
            <th>複勝</th>
            <td class="Result"><div><span>11</span></div><div><span></span></div><div><span>1</span></div><div><span>3</span></div></td>
            <td class="Payout"><span>840円<br />200円<br />820円</span></td>
          </tr>
          <tr class="Umaren">
            <th>馬連</th>
            <td class="Result"><ul><li><span>1</span></li><li><span>11</span></li><li></li></ul></td>
            <td class="Payout"><span>11,980円</span></td>
          </tr>
          <tr class="Wide">
            <th>ワイド</th>
            <td class="Result"><ul><li><span>1</span></li><li><span>11</span></li><li></li></ul><ul><li><span>3</span></li><li><span>11</span></li></ul><ul><li><span>1</span></li><li><span>3</span></li></ul></td>
            <td class="Payout"><span>3,930円<br />4,770円<br />2,550円</span></td>
          </tr>
          <tr class="Umatan">
            <th>馬単</th>
            <td class="Result"><ul><li><span>11</span></li><li><span>1</span></li><li></li></ul></td>
            <td class="Payout"><span>28,240円</span></td>
          </tr>
          <tr class="Fuku3">
            <th>3連複</th>
            <td class="Result"><ul><li><span>1</span></li><li><span>3</span></li><li><span>11</span></li></ul></td>
            <td class="Payout"><span>49,000円</span></td>
          </tr>
          <tr class="Tan3">
            <th>3連単</th>
            <td class="Result"><ul><li><span>11</span></li><li><span>1</span></li><li><span>3</span></li></ul></td>
            <td class="Payout"><span>541,550円</span></td>
          </tr>
        </table>
      `;
      const payouts = extractPayouts(html);
      assert.equal(payouts["枠連"], undefined);
      assert.deepEqual(payouts["単勝"], [{ selection: "11", amount: 4730 }]);
      assert.deepEqual(payouts["複勝"], [
        { selection: "11", amount: 840 },
        { selection: "1", amount: 200 },
        { selection: "3", amount: 820 },
      ]);
      assert.deepEqual(payouts["馬連"], [{ selection: "1-11", amount: 11980 }]);
      assert.deepEqual(payouts["ワイド"], [
        { selection: "1-11", amount: 3930 },
        { selection: "3-11", amount: 4770 },
        { selection: "1-3", amount: 2550 },
      ]);
      assert.deepEqual(payouts["馬単"], [{ selection: "11-1", amount: 28240 }]);
      assert.deepEqual(payouts["3連複"], [
        { selection: "1-3-11", amount: 49000 },
      ]);
      assert.deepEqual(payouts["3連単"], [
        { selection: "11-1-3", amount: 541550 },
      ]);
    });
  });

  describe("findRaceIdInDbListHtml / shiftDateString / extractRaceMetaFromTitle", () => {
    it("db.netkeiba.com の開催リストから英数字12文字IDを場コードまたは別名ヘッダーで解決できる", () => {
      const dbHtml = `
        <dl class="race_top_hold_list">
          <dt class="race_top_hold_data"><p>パリロンシャン</p></dt>
          <dd><ul>
            <li><dl class="race_top_data_info fc"><dt>4R</dt><dd><a href="https://db.netkeiba.com/race/2025C8020104/">アラビアンWC</a></dd></dl></li>
            <li><dl class="race_top_data_info fc"><dt>5R</dt><dd><a href="https://db.netkeiba.com/race/2025C8020105/">凱旋門賞</a></dd></dl></li>
          </ul></dd>
        </dl>
        <dl class="race_top_hold_list">
          <dt class="race_top_hold_data"><p>フレミントン</p></dt>
          <dd><ul>
            <li><dl class="race_top_data_info fc"><dt>7R</dt><dd><a href="https://db.netkeiba.com/race/2025G4a00407/">メルボルンC</a></dd></dl></li>
          </ul></dd>
        </dl>
      `;

      assert.equal(
        findRaceIdInDbListHtml(dbHtml, {
          year: "2025",
          trackCode: "C8",
          trackAliases: ["パリロンシャン", "ロンシャン"],
          raceNum: 5,
        }),
        "2025C8020105",
      );

      assert.equal(
        findRaceIdInDbListHtml(dbHtml, {
          year: "2025",
          trackCode: undefined,
          trackAliases: ["パリロンシャン", "ロンシャン"],
          raceNum: 5,
        }),
        "2025C8020105",
      );

      assert.equal(
        findRaceIdInDbListHtml(dbHtml, {
          year: "2025",
          trackCode: "G4",
          trackAliases: ["フレミントン"],
          raceNum: 7,
        }),
        "2025G4a00407",
      );
    });

    it("札幌(地方) で JRA の札幌セクションへ誤マッチせず、<li> 境界を跨いで次のレースを誤取得しない", () => {
      const dbHtml = `
        <dl class="race_top_hold_list">
          <dt class="race_top_hold_data"><p>札幌</p></dt>
          <dd><ul>
            <li><dl class="race_top_data_info fc"><dt>1R</dt><dd><a href="https://db.netkeiba.com/race/202501010101/">JRA札幌1R</a></dd></dl></li>
          </ul></dd>
        </dl>
        <dl class="race_top_hold_list">
          <dt class="race_top_hold_data"><p>パリロンシャン</p></dt>
          <dd><ul>
            <li><dl class="race_top_data_info fc"><dt>4R</dt><dd>リンクなし</dd></dl></li>
            <li><dl class="race_top_data_info fc"><dt>5R</dt><dd><a href="https://db.netkeiba.com/race/2025C8020105/">凱旋門賞</a></dd></dl></li>
          </ul></dd>
        </dl>
      `;

      assert.equal(
        findRaceIdInDbListHtml(dbHtml, {
          year: "2025",
          trackCode: undefined,
          trackAliases: ["札幌(地方)"],
          raceNum: 1,
        }),
        null,
      );

      assert.equal(
        findRaceIdInDbListHtml(dbHtml, {
          year: "2025",
          trackCode: undefined,
          trackAliases: ["パリロンシャン"],
          raceNum: 4,
        }),
        null,
      );
    });

    it("shiftDateString が年跨ぎ・月跨ぎを含めて前後1日シフトできる", () => {
      assert.equal(shiftDateString("20251102", -1), "20251101");
      assert.equal(shiftDateString("20250101", -1), "20241231");
      assert.equal(shiftDateString("20251231", 1), "20260101");
    });

    it("extractRaceMetaFromTitle が海外レースのタイトルを正しく解析する", () => {
      assert.deepEqual(
        extractRaceMetaFromTitle(
          "香港カップ(G1) 結果・払戻 | 2026年12月13日 シャティン8R レース情報(海外競馬) - netkeiba",
        ),
        { date: "2026-12-13", track: "シャティン", raceNumber: "8" },
      );
    });
  });
});
