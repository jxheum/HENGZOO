import type { Metadata, Viewport } from "next";
import { Noto_Serif_KR } from "next/font/google";
import "pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css";
import "./globals.css";

// 문제지·조문에 쓰는 명조. 한글은 구글이 잘게 나눠 주므로 미리 받지 않는다.
const myeongjo = Noto_Serif_KR({
    weight: ["400", "600"],
    subsets: ["latin"],
    preload: false,
    display: "swap",
    variable: "--font-myeongjo",
});

export const metadata: Metadata = {
    title: "행ZOO",
    description: "교과서·법령 근거 기반 문제 분석",
};

export const viewport: Viewport = {
    width: "device-width",
    initialScale: 1,
    themeColor: "#ffffff",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
    return (
        <html lang="ko" className={myeongjo.variable}>
            <body>{children}</body>
        </html>
    );
}
