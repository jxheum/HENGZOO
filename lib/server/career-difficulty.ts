const criteria = {
    하: "핵심 개념 하나를 뚜렷한 단서 하나로 확인한다. 추가 추론 없이 답을 고를 수 있게 한다.",
    중하: "익숙한 짧은 사례에 교과서의 기준 하나를 직접 적용하게 한다.",
    중: "실제 수능의 표준 수준으로, 자료에서 핵심 조건을 찾아 유사한 개념을 구별하게 한다.",
    중상: "수능 표준보다 한 단계 더 추론하게 한다. 자료 속 두 조건을 함께 적용해야 정답을 결정할 수 있게 한다.",
    상: "서로 다른 두 개념을 연결해 조건별 결과를 추론하게 한다. 한 조건을 놓치면 고르게 될 그럴듯한 오답을 포함한다.",
};

// Interleave levels so shorter sets can use a prefix and parallel retries keep the same target.
const sequence = [
    "중", "중상", "중하", "하", "중",
    "상", "중상", "중", "중상", "중하",
    "중", "하", "중상", "상", "중",
    "중하", "중상", "중", "중상", "하",
    "중", "중상", "중하", "중", "상",
] as const satisfies readonly (keyof typeof criteria)[];

export function careerDifficulty(index: number) {
    return sequence[index % sequence.length];
}

export function difficultyInstruction(index: number) {
    const level = careerDifficulty(index);
    return [
        "세트 전체는 실제 직업탐구 수능보다 약간 어렵게 설계하되, 이번 문항은 아래 지정 난이도에 맞춘다.",
        `지정 난이도 [${level}] — ${criteria[level]}`,
        "교과서 범위 안에서 판단 단계와 조건의 수로 난이도를 조절한다. 긴 지문이나 모호한 표현으로 어렵게 만들지 않는다.",
        "plan에 풀이에 필요한 판단 단계와 지정 난이도에 맞는 이유를 간단히 적고, 문제와 선지에는 난이도를 표시하지 않는다.",
    ].join("\n");
}
