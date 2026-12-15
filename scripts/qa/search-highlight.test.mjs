import { test } from "node:test";
import assert from "node:assert/strict";
import { highlightParts } from "../../src/lib/format.ts";

const hits = (text, query) => highlightParts(text, query).filter(x => x.hit).map(x => x.text);

test("highlights literal punctuation without treating it as regex", () => {
  assert.deepEqual(hits("C, C++ and C#; 😉", "C++ 😉"), ["C++", "😉"]);
  assert.deepEqual(hits("labels[3]", "[3]"), ["[3]"]);
  assert.deepEqual(hits("flags: --version -1", "--version -1"), ["--version", "-1"]);
});

test("preserves original Persian text while matching alternate letters and half-spaces", () => {
  const text = "گزارش كاری و یک فایل‌جدید";
  assert.deepEqual(hits(text, "کاری \"فايل جدید\""), ["كاری", "فایل‌جدید"]);
  assert.equal(highlightParts(text, "فايل").map(x => x.text).join(""), text);
});

test("does not mark excluded words or excluded phrases", () => {
  assert.deepEqual(hits("apple red berry citrus", "apple !citrus -\"red berry\""), ["apple"]);
});
