// Independent parallel calls share a plan by slot, even when their source pages overlap.
const formats = ["두 사람의 대화", "항목별 비교표", "짧은 사례문", "질문과 답변", "활동 기록"];
const tasks = ["개념 추론", "근거가 맞는 진술을 <보기>에서 조합", "오류와 수정 방안 판단", "조건 변경에 따른 결과 예측", "빈칸에 알맞은 내용 선택"];

export function questionStyle(index: number) {
    const format = formats[index % formats.length];
    const task = tasks[(index + Math.floor(index / formats.length)) % tasks.length];
    return `세트의 ${index + 1}번. 제시 자료는 ${format}, 평가 방식은 ‘${task}’이다. 교과서 근거와 지정 난이도를 우선하고 자료 형식에 맞게 발문과 선지를 구성한다.`;
}
