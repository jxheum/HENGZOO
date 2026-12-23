import type { NextConfig } from "next";

const nextConfig: NextConfig = {
    // 개발 중 화면 왼쪽 아래에 뜨는 Next 표시를 끈다(시연·캡처 때 가리지 않게).
    serverExternalPackages: ["@napi-rs/keyring"],
    devIndicators: false,
    // dev 서버를 두 개 띄울 때(예: 3000번과 미리보기 3005번) 빌드 폴더가 겹치면
    // 서로의 파일을 지워 ChunkLoadError 가 난다. 두 번째 서버는 NEXT_DIST_DIR 로 폴더를 따로 준다.
    distDir: process.env.NEXT_DIST_DIR || ".next",
};

export default nextConfig;
