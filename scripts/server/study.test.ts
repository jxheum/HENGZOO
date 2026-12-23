import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createRequire } from "node:module";
import {
    backupStudy,
    getProblems,
    getSets,
    importStudy,
    moveQuestions,
    nameFolder,
    putProblemSet,
    removeFolder,
    saveAnalysis,
    toggleStar,
} from "@/lib/client/storage";
import type { Analysis, Problem } from "@/lib/types";

test("desktop records survive restart, folder changes and problem ID replacement", (t) => {
    const store = createRequire(import.meta.url)("../../desktop/store.cjs");
    const dir = mkdtempSync(join(tmpdir(), "hengzoo-test-"));
    t.after(() => {
        Reflect.deleteProperty(globalThis, "window");
        rmSync(dir, { recursive: true, force: true });
    });
    const io = store(dir);
    Object.defineProperty(globalThis, "window", {
        configurable: true,
        value: { hengzoo: { read: io, write: io } },
    });
    const picture = "data:image/jpeg;base64," + "a".repeat(125000);
    function make(id: string): Problem {
        return {
            id,
            stem: "question",
            source: { type: "generated" },
            choices: [],
            materials:
                id === "0-0" ? [{ id: "m", blocks: [{ kind: "image", src: picture, alt: "fixture" }] }] : [],
        };
    }
    for (let i = 0; i < 10; i++) {
        putProblemSet(
            {
                id: "set-" + i,
                bookId: "bk-test",
                subject: "test",
                bookTitle: "test",
                rangeLabel: "",
                request: { count: 5 },
            },
            Array.from({ length: 5 }, (_, j) => make(i + "-" + j)),
        );
    }
    const folder = nameFolder("과제")!;
    assert.equal(nameFolder("과제"), null);
    moveQuestions(["p:1-0", "b:exam"], folder);
    toggleStar("p:1-0");
    saveAnalysis("1-0", make("new"), {} as Analysis);
    const reopened = store(dir);
    assert.equal(reopened("../other", "[]"), false);
    const saved = JSON.parse(reopened("hangzoo:problems:v1"));
    assert.equal(saved.items.length, 50);
    assert.equal(saved.items.find((i: Problem) => i.id === "0-0").problem.materials[0].blocks[0].src, picture);
    const data = JSON.parse(backupStudy());
    assert.equal(data.folders.locations["p:new"], folder);
    assert.ok(data.folders.stars["p:new"]);
    importStudy(JSON.stringify(data));
    removeFolder(folder);
    assert.deepEqual(JSON.parse(backupStudy()).folders.locations, {});
    assert.equal(getProblems().items.length, 50);
    assert.equal(getSets().sets.length, 10);
    assert.throws(() => importStudy("{}"));
});
