import catalog from "./career-catalog.json";
export const careerExams = [...catalog]
    .reverse()
    .sort((a, b) => Number(b.id === "2610_고2") - Number(a.id === "2610_고2"));
export const defaultReferences = ["curriculum", ...careerExams.map((e) => e.id)];
export const careerSubject = (subject: string) =>
    ["성공적인직업생활", "성직"].includes(subject.replace(/\s/g, ""));
