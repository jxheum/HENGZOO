/** 분석 화면에서 지금 무엇을 눌렀는지. 오른쪽 패널은 이것만 보고 그린다. */
export type Selection =
    | { kind: "choice"; no: number }
    | { kind: "item"; materialId: string; label: string }
    | { kind: "material"; materialId: string }
    | { kind: "revision" }
    | { kind: "answer" };

export function selectionKey(s: Selection | null): string {
    if (!s) return "";
    switch (s.kind) {
        case "choice":
            return `choice:${s.no}`;
        case "item":
            return `item:${s.materialId}:${s.label}`;
        case "material":
            return `material:${s.materialId}`;
        default:
            return s.kind;
    }
}

export function sameSelection(a: Selection | null, b: Selection | null): boolean {
    return selectionKey(a) === selectionKey(b);
}
