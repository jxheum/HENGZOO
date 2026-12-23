import { GenerationDock } from "@/components/layout/GenerationDock";
import type { Metadata, Viewport } from "next";
import "@fontsource/noto-serif-kr/400.css";
import "@fontsource/noto-serif-kr/600.css";
import "pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css";
import "./globals.css";

export const metadata: Metadata = {
    title: "문제은행.ZOO",
    icons: { icon: { url: "/zoo.svg", type: "image/svg+xml" } },
    description: "교과서·법령 근거 기반 문제 분석",
};

export const viewport: Viewport = {
    width: "device-width",
    initialScale: 1,
    themeColor: "#ffffff",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
    return (
        <html lang="ko" suppressHydrationWarning>
            <head><script dangerouslySetInnerHTML={{__html:`
                (() => {
                    const query = matchMedia("(prefers-color-scheme: dark)");
                    const apply = () => {
                        const mode = document.cookie.match(/(?:^|; *)hz-theme=(light|dark|system)/)?.[1] || "system";
                        const root = document.documentElement;
                        root.dataset.mode = mode;
                        root.dataset.theme = mode === "system" ? (query.matches ? "dark" : "light") : mode;
                        window.hengzoo?.theme?.(mode);
                    };
                    query.addEventListener("change", apply);
                    addEventListener("theme-change", apply);
                    apply();
                })();
            `}}/></head>
            <body>
                {children}
                <GenerationDock />
            </body>
        </html>
    );
}
