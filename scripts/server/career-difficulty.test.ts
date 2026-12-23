import assert from "node:assert/strict";
import test from "node:test";
import { MAX_COUNT } from "../../lib/generation";
import { careerDifficulty, difficultyInstruction } from "../../lib/server/career-difficulty";

test("직업탐구 25문항의 난이도 배분과 짧은 세트의 비율", () => {
    const targets = { 하: 3, 중하: 4, 중: 8, 중상: 7, 상: 3 };
    const counts = { 하: 0, 중하: 0, 중: 0, 중상: 0, 상: 0 };
    for (let i = 0; i < MAX_COUNT; i++) {
        const level = careerDifficulty(i);
        counts[level]++;
        assert.ok(difficultyInstruction(i).includes(`지정 난이도 [${level}]`));
        for (const key of Object.keys(targets) as (keyof typeof targets)[]) {
            const expected = targets[key] * (i + 1) / MAX_COUNT;
            assert.ok(Math.abs(counts[key] - expected) < 1, `${i + 1}문항, ${key}`);
        }
    }
    assert.deepEqual(counts, targets);
});
