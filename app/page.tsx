import { HomeScreen } from "@/components/home/HomeScreen";

function first(v: string | string[] | undefined): string | undefined {
    return Array.isArray(v) ? v[0] : v;
}

export default async function HomePage({
    searchParams,
}: {
    searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
    const params = await searchParams;
    const subject = first(params.subject);
    return (
        <div className="min-h-dvh">
            <HomeScreen
                initialMode={subject === "elective" || subject === "career" ? subject : undefined}
                demo={first(params.demo)}
            />
        </div>
    );
}
