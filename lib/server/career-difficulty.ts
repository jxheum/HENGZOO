const criteria = {
    하: "뚜렷한 단서 하나로 기본 개념을 확인한다. 추가 추론 없이 바로 답할 수 있게 한다.",
    중하: "익숙한 짧은 사례에 교과서 기준 하나를 직접 적용하게 한다.",
    중: "실제 수능의 표준 수준으로, 자료에서 핵심 조건을 찾아 유사한 개념을 구별하게 한다.",
    중상: "관련된 두 조건을 함께 적용해 한 단계 더 추론하게 한다.",
    상: "두 개념을 연결해 조건별 결과를 추론하게 한다. 조건 하나를 놓쳤을 때의 결과를 오답으로 쓴다.",
};

// Each slot keeps its level, points and character budget across parallel calls and retries.
type Slot = readonly [keyof typeof criteria, 1.5 | 2 | 2.5, number];
const sequence: readonly Slot[] = [
    ["하", 1.5, 320], ["중하", 1.5, 360], ["중", 2, 410], ["중", 2, 410], ["중상", 2.5, 480],
    ["하", 1.5, 320], ["중하", 1.5, 360], ["중", 2, 410], ["중상", 2.5, 520], ["중", 2, 410],
    ["상", 2.5, 550], ["하", 1.5, 320], ["중하", 1.5, 360], ["중", 2, 410], ["중", 2.5, 410],
    ["중상", 2.5, 520], ["하", 1.5, 320], ["중하", 2, 360], ["중", 2, 410], ["중", 2, 410],
    ["하", 1.5, 320], ["중상", 2.5, 520], ["중하", 2, 360], ["중", 2.5, 410], ["상", 2.5, 550],
];

// Standalone practice keeps the standard level.
export function careerSlot(index?: number) {
    const [level, points, limit] = index == null ? (["중", 2, 410] as const) : sequence[index % sequence.length];
    return { level, points, limit };
}

export function difficultyInstruction(index?: number) {
    const { level, points, limit } = careerSlot(index);
    return [
        "25문항 40분 기준으로 전체 평균 370~410자를 목표로 한다. 수능보다 약간 어려운 추론은 중상·상 문항에 집중한다.",
        `지정 난이도 [${level}] — ${criteria[level]}`,
        `배점은 points에 ${points}를 넣고 발문에는 쓰지 않는다. 발문·자료·보기·선지 전체 공백 제외 ${limit - 20}자 내외, 최대 ${limit}자.`,
        "표의 모든 칸과 대화도 분량에 포함한다. 불필요한 배경, 긴 선지, 중복 설명을 줄이고 모호한 표현은 피한다.",
        "plan에 판단 단계와 지정 난이도에 맞는 이유를 적고, 문제와 선지에는 난이도를 표시하지 않는다.",
    ].join("\n");
}
