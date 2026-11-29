import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { expandTicketSelection } from "../src/lib/tickets";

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
});
