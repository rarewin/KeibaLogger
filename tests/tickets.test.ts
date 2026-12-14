import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  calculateTicketsPayout,
  expandTicketSelection,
  sanitizeTicketSelection,
} from "../src/lib/tickets";

describe("expandTicketSelection - 買い目展開テスト", () => {
  describe("馬単", () => {
    it("1着固定", () => {
      assert.deepEqual(expandTicketSelection("馬単", "1 - 2,3"), [
        "1-2",
        "1-3",
      ]);
    });
    it("2着固定", () => {
      assert.deepEqual(expandTicketSelection("馬単", "1 - 2,3 (2着固定)"), [
        "2-1",
        "3-1",
      ]);
    });
    it("マルチ", () => {
      assert.deepEqual(expandTicketSelection("馬単", "1 - 2,3 (マルチ)"), [
        "1-2",
        "2-1",
        "1-3",
        "3-1",
      ]);
    });
  });

  describe("3連単 1頭軸", () => {
    it("1着固定 (相手3頭 -> 6点)", () => {
      const res = expandTicketSelection("3連単", "1 - 2,3,4");
      assert.equal(res.length, 6);
      assert.deepEqual(res, [
        "1-2-3",
        "1-3-2",
        "1-2-4",
        "1-4-2",
        "1-3-4",
        "1-4-3",
      ]);
    });
    it("2着固定 (相手3頭 -> 6点)", () => {
      const res = expandTicketSelection("3連単", "1 - 2,3,4 (2着固定)");
      assert.equal(res.length, 6);
      assert.deepEqual(res, [
        "2-1-3",
        "3-1-2",
        "2-1-4",
        "4-1-2",
        "3-1-4",
        "4-1-3",
      ]);
    });
    it("3着固定 (相手3頭 -> 6点)", () => {
      const res = expandTicketSelection("3連単", "1 - 2,3,4 (3着固定)");
      assert.equal(res.length, 6);
      assert.deepEqual(res, [
        "2-3-1",
        "3-2-1",
        "2-4-1",
        "4-2-1",
        "3-4-1",
        "4-3-1",
      ]);
    });
    it("マルチ (相手3頭 -> 18点)", () => {
      const res = expandTicketSelection("3連単", "1 - 2,3,4 (マルチ)");
      assert.equal(res.length, 18);
    });
  });

  describe("3連単 2頭軸", () => {
    it("1・2着固定 (相手3頭 -> 3点)", () => {
      assert.deepEqual(
        expandTicketSelection("3連単", "1,2 - 3,4,5 (1・2着固定)"),
        ["1-2-3", "1-2-4", "1-2-5"],
      );
    });
    it("1・3着固定 (相手3頭 -> 3点)", () => {
      assert.deepEqual(
        expandTicketSelection("3連単", "1,2 - 3,4,5 (1・3着固定)"),
        ["1-3-2", "1-4-2", "1-5-2"],
      );
    });
    it("2・3着固定 (相手3頭 -> 3点)", () => {
      assert.deepEqual(
        expandTicketSelection("3連単", "1,2 - 3,4,5 (2・3着固定)"),
        ["3-1-2", "4-1-2", "5-1-2"],
      );
    });
    it("マルチ (相手3頭 -> 18点)", () => {
      const res = expandTicketSelection("3連単", "1,2 - 3,4,5 (マルチ)");
      assert.equal(res.length, 18);
    });
    it("同一馬番指定のエッジケース (1,1 - 2,3 -> 空配列)", () => {
      assert.deepEqual(
        expandTicketSelection("3連単", "1,1 - 2,3 (1・2着固定)"),
        [],
      );
    });
  });

  describe("3連複 2頭軸", () => {
    it("相手3頭 -> 3点", () => {
      assert.deepEqual(expandTicketSelection("3連複", "1,2 - 3,4,5"), [
        "1-2-3",
        "1-2-4",
        "1-2-5",
      ]);
    });
    it("同一馬番指定のエッジケース (1,1 - 2,3 -> 空配列)", () => {
      assert.deepEqual(expandTicketSelection("3連複", "1,1 - 2,3"), []);
    });
  });

  describe("20〜24頭立て海外レース対応 (sanitizeTicketSelection / calculateTicketsPayout)", () => {
    it("20〜24番を含む買い目が maxNumber=24 で保持され、超過分は除去される", () => {
      assert.equal(
        sanitizeTicketSelection("3連複", "1, 18, 20, 24, 25", 24),
        "1,18,20,24",
      );
      assert.equal(sanitizeTicketSelection("枠連", "1, 8, 9", 24), "1,8");
    });

    it("JRA海外7券種の払戻金から20頭超馬番・BOX・流し・応援馬券・枠連なしを正しく計算する", () => {
      const overseasPayouts = {
        単勝: [{ selection: "20", amount: 1250 }],
        複勝: [
          { selection: "20", amount: 340 },
          { selection: "1", amount: 180 },
          { selection: "24", amount: 910 },
        ],
        馬連: [{ selection: "1-20", amount: 3200 }],
        ワイド: [
          { selection: "1-20", amount: 1120 },
          { selection: "20-24", amount: 4500 },
          { selection: "1-24", amount: 2100 },
        ],
        馬単: [{ selection: "20-1", amount: 6400 }],
        "3連複": [{ selection: "1-20-24", amount: 28900 }],
        "3連単": [{ selection: "20-1-24", amount: 195400 }],
      };

      const evaluated = calculateTicketsPayout(
        [
          {
            type: "単勝",
            selection: "20",
            investment: 500,
            payout: 0,
            isHit: false,
          },
          {
            type: "馬連",
            selection: "BOX 1,20,24",
            investment: 300,
            payout: 0,
            isHit: false,
          },
          {
            type: "ワイド",
            selection: "20 - 1,24",
            investment: 400,
            payout: 0,
            isHit: false,
          },
          {
            type: "3連単",
            selection: "20 - 1,24 (1着固定)",
            investment: 200,
            payout: 0,
            isHit: false,
          },
          {
            type: "応援馬券",
            selection: "20",
            investment: 200,
            payout: 0,
            isHit: false,
          },
          {
            type: "枠連",
            selection: "1-8",
            investment: 100,
            payout: 0,
            isHit: false,
          },
        ],
        overseasPayouts,
      );

      assert.deepEqual(evaluated[0], {
        type: "単勝",
        selection: "20",
        investment: 500,
        payout: 6250,
        isHit: true,
      });
      assert.deepEqual(evaluated[1], {
        type: "馬連",
        selection: "BOX 1,20,24",
        investment: 300,
        payout: 3200,
        isHit: true,
      });
      assert.deepEqual(evaluated[2], {
        type: "ワイド",
        selection: "20 - 1,24",
        investment: 400,
        payout: 200 * 11.2 + 200 * 45,
        isHit: true,
      });
      assert.deepEqual(evaluated[3], {
        type: "3連単",
        selection: "20 - 1,24 (1着固定)",
        investment: 200,
        payout: 195400,
        isHit: true,
      });
      assert.deepEqual(evaluated[4], {
        type: "応援馬券",
        selection: "20",
        investment: 200,
        payout: 1250 + 340,
        isHit: true,
      });
      assert.deepEqual(evaluated[5], {
        type: "枠連",
        selection: "1-8",
        investment: 100,
        payout: 0,
        isHit: false,
      });
    });
  });
});
