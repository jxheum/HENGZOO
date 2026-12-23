import { Fragment } from "react";
import type { RichText as RichTextValue } from "@/lib/types";

/**
 * 문제 속 글을 그린다. `<u>…</u>` 만 밑줄로 바꾸고 나머지는 전부 글자 그대로 둔다.
 * (HTML 로 해석하지 않으므로 다른 태그가 들어와도 글자로 보인다.)
 */
export function RichText({ text }: { text: RichTextValue }) {
    const parts: React.ReactNode[] = [];
    const re = /<u>([\s\S]*?)<\/u>/g;
    let last = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
        if (m.index > last) parts.push(...keepTogether(text.slice(last, m.index), `t${last}`));
        parts.push(<u key={`u${m.index}`}>{keepTogether(m[1], `u${m.index}`)}</u>);
        last = m.index + m[0].length;
    }
    if (last < text.length) parts.push(...keepTogether(text.slice(last), `t${last}`));
    return <>{parts}</>;
}

/** "<보기>" 가 줄 끝에서 "<보기" / ">" 로 갈라지지 않게 한 덩어리로 묶는다. */
function keepTogether(text: string, keyBase: string): React.ReactNode[] {
    return text.split(/([<〈]\s?보\s?기\s?[>〉])/).map((piece, i) =>
        i % 2 === 1 ? (
            <span key={`${keyBase}-${i}`} className="whitespace-nowrap">
                {piece}
            </span>
        ) : (
            <Fragment key={`${keyBase}-${i}`}>{piece}</Fragment>
        ),
    );
}
