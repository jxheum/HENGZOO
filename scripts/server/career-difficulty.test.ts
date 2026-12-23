import assert from "node:assert/strict";
import test from "node:test";
import { CareerSet, questionLength } from "../../lib/server/career-set";
import { getToc } from "../../lib/server/data";
import { toProblem } from "../../lib/server/problem";
import type { Problem } from "../../lib/types";
import { MAX_COUNT } from "../../lib/generation";
import { careerSlot, difficultyInstruction } from "../../lib/server/career-difficulty";

test("직업탐구 25문항의 난이도 배분과 짧은 세트의 비율", () => {
    const targets = { 하: 5, 중하: 5, 중: 9, 중상: 4, 상: 2 };
    const counts = { 하: 0, 중하: 0, 중: 0, 중상: 0, 상: 0 };
    for (let i = 0; i < MAX_COUNT; i++) {
        const { level } = careerSlot(i);
        counts[level]++;
        assert.ok(difficultyInstruction(i).includes(`지정 난이도 [${level}]`));
        for (const key of Object.keys(targets) as (keyof typeof targets)[]) {
            const expected = targets[key] * (i + 1) / MAX_COUNT;
            assert.ok(Math.abs(counts[key] - expected) < 1, `${i + 1}문항, ${key}`);
        }
    }
    assert.deepEqual(counts, targets);
});

const slots = Array.from({ length: MAX_COUNT }, (_, i) => careerSlot(i));

test("초반은 빠르게 풀고 25문항은 50점, 긴 문항은 최대 5개", () => {
    assert.deepEqual(careerSlot(), { level: "중", points: 2, limit: 410 });
    assert.deepEqual(slots.slice(0, 3).map(s => s.level), ["하", "중하", "중"]);
    assert.deepEqual([1.5, 2, 2.5].map(p => slots.filter(s => s.points === p).length), [8, 9, 8]);
    assert.equal(slots.reduce((sum, s) => sum + s.points, 0), 50);
    assert.equal(slots.filter(s => s.limit >= 500).length, 5);
    const target = slots.reduce((sum, s) => sum + s.limit - 20, 0) / MAX_COUNT;
    assert.ok(target >= 370 && target + 20 <= 410);
});

test("전체 범위에서 소단원 중복 방지, 선택 범위 안에서 순환", () => {
    const toc = getToc();
    const set = new CareerSet();
    const topics = slots.map(() => set.chooseUnit(toc));
    assert.equal(new Set(topics).size, MAX_COUNT);
    const narrow = new CareerSet();
    const ids = slots.map(() => narrow.chooseUnit(toc, "4-2"));
    assert.ok(ids.every(id => id?.startsWith("4-2-")));
    assert.equal(new Set(ids.slice(0, 2)).size, 2);
});

function sample(stem: string): Problem {
    return { id:"p", source:{type:"generated"}, stem, materials:[], choices:[] };
}

test("검사 실패 후 재시도와 세트 간 격리", () => {
    const set = new CareerSet();
    const long = sample("가".repeat(500));
    assert.match(set.accept(0, long, "협력형")!, /길었다/);
    assert.equal(set.accept(0, sample("사례"), "협력형"), undefined);
    assert.match(set.accept(1, sample("다른 사례"), "협력 형")!, /이미/);
    assert.match(set.accept(1, long, "안전")!, /길었다/);
    assert.equal(set.accept(8, long, "안전"), undefined);
    assert.match(set.accept(10, long, "다른 개념")!, /이미/);
    assert.equal(new CareerSet().accept(8, long, "안전"), undefined);
});

test("소수 배점과 밑줄, 표, 보기, 선지를 포함한 분량 계산", async () => {
    const p = await toProblem({
        stem:"1. <u>발문</u> [1.5점]", points:null, choices:["① 예", "② 아니요"],
        materials:[{label:"보기", blocks:[
            {kind:"table",caption:null,headers:["가","나"],rows:[["다","라"]]},
            {kind:"items",items:[{label:"ㄱ",text:"내용"}]},
        ]}],
    }, {type:"upload"});
    assert.equal(p.points,1.5);
    assert.equal(p.stem,"<u>발문</u>");
    assert.equal(questionLength(p), "발문<보기>가나다라ㄱ.내용예아니요".length);
});
