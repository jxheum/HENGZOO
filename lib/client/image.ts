/** 올리기 전에 사진을 줄인다. 긴 변 2200px, JPEG. 실패하면 원본을 그대로 쓴다. */
const MAX_SIDE = 2200;
const SKIP_BELOW = 1_500_000; // 이보다 작으면 손대지 않는다

export async function shrinkPhoto(file: Blob): Promise<Blob> {
    if (file.size < SKIP_BELOW || typeof createImageBitmap !== "function") return file;
    try {
        const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
        const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
        const w = Math.round(bitmap.width * scale);
        const h = Math.round(bitmap.height * scale);
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        if (!ctx) return file;
        ctx.fillStyle = "#fff";
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(bitmap, 0, 0, w, h);
        bitmap.close();
        const out = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.9));
        return out && out.size < file.size ? new File([out], "problem.jpg", { type: "image/jpeg" }) : file;
    } catch {
        return file;
    }
}

export const MAX_PHOTO_BYTES = 20 * 1024 * 1024;

export function photoProblem(file: Blob): string | null {
    if (!file.type.startsWith("image/")) return "사진 파일만 올릴 수 있어요.";
    if (file.size > MAX_PHOTO_BYTES) return "사진이 너무 커요. 20MB 이하로 올려 주세요.";
    return null;
}
